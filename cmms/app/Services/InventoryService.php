<?php

namespace App\Services;

use App\Jobs\SendLowStockNotification;
use App\Models\InventoryTransaction;
use App\Models\Part;
use App\Services\Invariants\InventoryNonNegativeInvariant;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class InventoryService
{
    public function __construct(private readonly AuditLogger $auditLogger) {}
    /**
     * Record part usage against a work order using an atomic transaction.
     *
     * Uses SELECT FOR UPDATE to lock the part row, preventing race conditions
     * when multiple technicians record usage concurrently.
     *
     * @param  int  $workOrderId
     * @param  int  $partId
     * @param  int  $quantity     Must be a positive integer.
     * @param  int  $userId       The authenticated user performing the action.
     * @return InventoryTransaction
     *
     * @throws ValidationException  When current_stock < quantity.
     * @throws \Throwable           Re-throws any unexpected DB exception after rollback.
     */
    public function recordPartUsage(int $workOrderId, int $partId, int $quantity, int $userId): InventoryTransaction
    {
        return DB::transaction(function () use ($workOrderId, $partId, $quantity, $userId): InventoryTransaction {
            // Lock the part row for the duration of this transaction to prevent
            // concurrent stock deductions from racing past the stock check.
            $part = Part::lockForUpdate()->findOrFail($partId);

            if ($part->current_stock < $quantity) {
                throw ValidationException::withMessages([
                    'quantity' => ['Insufficient stock'],
                ]);
            }

            // P4 invariant: verify issuing this quantity would not bring stock below zero.
            // InventoryNonNegativeInvariant::wouldViolate() provides the same guard expressed
            // as the formal P4 property (current_stock - quantity >= 0).
            if (InventoryNonNegativeInvariant::wouldViolate($part, $quantity)) {
                throw ValidationException::withMessages([
                    'quantity' => ['Stock cannot go below zero'],
                ]);
            }

            // Insert the issue transaction; quantity is stored as a negative value.
            $transaction = InventoryTransaction::create([
                'part_id'          => $partId,
                'work_order_id'    => $workOrderId,
                'transaction_type' => 'issue',
                'quantity'         => -$quantity,
                'performed_by'     => $userId,
                'created_at'       => now(),
            ]);

            // Decrement the part's stock level.
            $part->decrement('current_stock', $quantity);

            // Reload to get the updated stock value for the low-stock check.
            $part->refresh();

            if ($part->current_stock <= $part->minimum_stock_level) {
                SendLowStockNotification::dispatch($part);
            }

            return $transaction;
        });
    }

    /**
     * Adjust the stock level of a part (receipt or deduction) with an audit trail.
     *
     * Uses SELECT FOR UPDATE to lock the part row, preventing race conditions
     * when concurrent adjustments are submitted.
     *
     * @param  int    $partId
     * @param  int    $quantity     Positive for receipts, negative for deductions.
     * @param  string $reasonCode   Required non-empty reason for the adjustment.
     * @param  int    $userId       The authenticated user performing the action.
     * @return InventoryTransaction
     *
     * @throws ValidationException  When reason_code is empty or stock would go below zero.
     * @throws \Throwable           Re-throws any unexpected DB exception after rollback.
     */
    public function adjustStock(int $partId, int $quantity, string $reasonCode, int $userId): InventoryTransaction
    {
        if (trim($reasonCode) === '') {
            throw ValidationException::withMessages([
                'reason_code' => ['The reason code is required.'],
            ]);
        }

        // Capture the stock value before the transaction so we can include it
        // in the audit log entry after the transaction commits.
        $oldStock = Part::findOrFail($partId)->current_stock;

        $transaction = DB::transaction(function () use ($partId, $quantity, $reasonCode, $userId): InventoryTransaction {
            // Lock the part row for the duration of this transaction to prevent
            // concurrent stock changes from racing past the stock check.
            $part = Part::lockForUpdate()->findOrFail($partId);

            // For stock reductions (negative quantity), ensure stock won't go below zero.
            // P4 invariant: InventoryNonNegativeInvariant::wouldViolate() encodes the formal
            // property that current_stock must remain >= 0 after any transaction.
            if ($quantity < 0 && InventoryNonNegativeInvariant::wouldViolate($part, abs($quantity))) {
                throw ValidationException::withMessages([
                    'quantity' => ['Stock cannot go below zero'],
                ]);
            }

            // Insert the adjustment transaction; quantity is stored as provided
            // (positive for receipts, negative for deductions).
            $transaction = InventoryTransaction::create([
                'part_id'          => $partId,
                'work_order_id'    => null,
                'transaction_type' => 'adjustment',
                'quantity'         => $quantity,
                'reason_code'      => $reasonCode,
                'performed_by'     => $userId,
                'created_at'       => now(),
            ]);

            // Increment or decrement the part's stock level by the signed quantity.
            if ($quantity >= 0) {
                $part->increment('current_stock', $quantity);
            } else {
                $part->decrement('current_stock', abs($quantity));
            }

            // Reload to get the updated stock value for the low-stock check.
            $part->refresh();

            return $transaction;
        });

        // After the transaction commits, check if a low-stock notification is needed.
        // We reload the part outside the transaction to get the committed stock value.
        $part = Part::findOrFail($partId);
        if ($part->current_stock <= $part->minimum_stock_level) {
            SendLowStockNotification::dispatch($part);
        }

        $this->auditLogger->log(
            'inventory.adjustment',
            Auth::id(),
            'Part',
            $partId,
            ['current_stock' => $oldStock],
            ['current_stock' => $part->current_stock, 'quantity' => $quantity, 'reason_code' => $reasonCode]
        );

        return $transaction;
    }

    /**
     * Create a new part.
     *
     * @param  array  $data
     * @param  int    $userId  The authenticated user creating the part.
     * @return Part
     */
    public function create(array $data, int $userId): Part
    {
        return Part::create(array_merge($data, [
            'created_by' => $userId,
            'is_active'  => true,
        ]));
    }

    /**
     * Update an existing part.
     *
     * Throws a ValidationException if the new part_number is already used by
     * a different part.
     *
     * @param  int    $partId
     * @param  array  $data
     * @param  int    $userId  The authenticated user performing the update.
     * @return Part
     *
     * @throws ValidationException
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     */
    public function update(int $partId, array $data, int $userId): Part
    {
        $part = Part::findOrFail($partId);

        if (!empty($data['part_number']) && $data['part_number'] !== $part->part_number) {
            $exists = Part::where('part_number', $data['part_number'])
                ->where('id', '!=', $partId)
                ->exists();

            if ($exists) {
                throw ValidationException::withMessages([
                    'part_number' => ['The part number has already been taken.'],
                ]);
            }
        }

        $part->update($data);

        return $part->fresh();
    }

    /**
     * Deactivate a part by setting is_active to false.
     *
     * @param  int  $partId
     * @param  int  $userId  The authenticated user performing the deactivation.
     * @return Part
     *
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     */
    public function deactivate(int $partId, int $userId): Part
    {
        $part = Part::findOrFail($partId);

        $part->update(['is_active' => false]);

        return $part->fresh();
    }

    /**
     * Return a paginated list of parts with optional filters and eager-loaded
     * createdBy relationship.
     *
     * Supported filters:
     *   name         — LIKE search on part name
     *   part_number  — LIKE search on part_number
     *   is_active    — exact boolean match
     *   low_stock    — when truthy, returns only parts where current_stock <= minimum_stock_level
     *
     * @param  array  $filters
     * @return LengthAwarePaginator
     */
    public function list(array $filters = []): LengthAwarePaginator
    {
        // Eager-load relationships accessed in the parts list view to prevent N+1 queries.
        // 'createdBy' — creator name shown in the part detail panel.
        // Column-constrained to avoid loading password hashes and other sensitive fields.
        $query = Part::with(['createdBy:id,name']);

        if (!empty($filters['name'])) {
            $query->where('name', 'like', '%' . $filters['name'] . '%');
        }

        if (!empty($filters['part_number'])) {
            $query->where('part_number', 'like', '%' . $filters['part_number'] . '%');
        }

        if (isset($filters['is_active'])) {
            $query->where('is_active', (bool) $filters['is_active']);
        }

        if (!empty($filters['low_stock'])) {
            $query->whereColumn('current_stock', '<=', 'minimum_stock_level');
        }

        return $query->orderBy('name')->paginate(50);
    }

    /**
     * Return a paginated transaction history for a part with eager-loaded
     * relationships (part, workOrder, performedBy).
     *
     * Supported filters:
     *   transaction_type — exact match ('receipt', 'issue', 'adjustment')
     *   date_from        — created_at >= (inclusive)
     *   date_to          — created_at <= (inclusive)
     *
     * @param  int    $partId
     * @param  array  $filters
     * @return LengthAwarePaginator
     */
    public function getTransactionHistory(int $partId, array $filters = []): LengthAwarePaginator
    {
        // Ensure the part exists before querying its transactions.
        Part::findOrFail($partId);

        $query = InventoryTransaction::with([
                // Column-constrained eager loads prevent N+1 queries and avoid
                // loading unnecessary data (e.g. password hashes from users).
                'part:id,name,part_number,unit_of_measure',
                'workOrder:id,title,status',
                'performedBy:id,name',
            ])
            ->where('part_id', $partId);

        if (!empty($filters['transaction_type'])) {
            $query->where('transaction_type', $filters['transaction_type']);
        }

        if (!empty($filters['date_from'])) {
            $query->whereDate('created_at', '>=', $filters['date_from']);
        }

        if (!empty($filters['date_to'])) {
            $query->whereDate('created_at', '<=', $filters['date_to']);
        }

        return $query->orderByDesc('created_at')->paginate(50);
    }
}
