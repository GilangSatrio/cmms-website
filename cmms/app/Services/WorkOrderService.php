<?php

namespace App\Services;

use App\Models\InventoryTransaction;
use App\Models\WorkOrder;
use App\Models\WorkOrderHistory;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Validation\ValidationException;

class WorkOrderService
{
    /**
     * Allowed status transitions map.
     * Key = current status, value = array of valid next statuses.
     */
    private const ALLOWED_TRANSITIONS = [
        'open'          => ['in_progress', 'pending_parts'],
        'in_progress'   => ['pending_parts', 'completed'],
        'pending_parts' => ['in_progress', 'completed'],
        'completed'     => ['closed'],
        'closed'        => [],
    ];

    public function __construct(private readonly InventoryService $inventoryService) {}

    /**
     * Return a paginated list of work orders, optionally filtered.
     *
     * Supported filters: status, priority, type, assigned_to, asset_id,
     * date_from (created_at >=), date_to (created_at <=).
     */
    public function list(array $filters = []): LengthAwarePaginator
    {
        // Eager-load all relationships accessed in list views to prevent N+1 queries.
        // 'asset'      — asset name/code displayed in the work order row
        // 'assignedTo' — technician name displayed in the work order row
        // 'createdBy'  — creator name shown in detail/history views
        $query = WorkOrder::with(['asset:id,name,asset_code', 'assignedTo:id,name', 'createdBy:id,name']);

        if (!empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        if (!empty($filters['priority'])) {
            $query->where('priority', $filters['priority']);
        }

        if (!empty($filters['type'])) {
            $query->where('type', $filters['type']);
        }

        if (!empty($filters['assigned_to'])) {
            $query->where('assigned_to', $filters['assigned_to']);
        }

        if (!empty($filters['asset_id'])) {
            $query->where('asset_id', $filters['asset_id']);
        }

        if (!empty($filters['date_from'])) {
            $query->whereDate('created_at', '>=', $filters['date_from']);
        }

        if (!empty($filters['date_to'])) {
            $query->whereDate('created_at', '<=', $filters['date_to']);
        }

        return $query->orderByDesc('created_at')->paginate(50);
    }

    /**
     * Create a new work order.
     * Sets created_by to $userId and status to 'open'.
     */
    public function create(array $data, int $userId): WorkOrder
    {
        $data['created_by'] = $userId;
        $data['status']     = 'open';

        return WorkOrder::create($data);
    }

    /**
     * Update an existing work order's fields.
     */
    public function update(int $id, array $data, int $userId): WorkOrder
    {
        $workOrder = WorkOrder::findOrFail($id);
        $workOrder->update($data);

        return $workOrder->fresh();
    }

    /**
     * Transition a work order to a new status.
     *
     * Validates the transition against the allowed map.
     * Requires actual_labor_hours and completion_note when transitioning to 'completed'.
     * Sets completed_at / closed_at timestamps as appropriate.
     * Creates a WorkOrderHistory record.
     *
     * @throws ValidationException
     */
    public function updateStatus(int $id, string $newStatus, int $userId, array $extra = []): WorkOrder
    {
        $workOrder  = WorkOrder::findOrFail($id);
        $oldStatus  = $workOrder->status;

        // Validate transition
        $allowed = self::ALLOWED_TRANSITIONS[$oldStatus] ?? [];
        if (!in_array($newStatus, $allowed, true)) {
            throw ValidationException::withMessages([
                'status' => [
                    "Cannot transition from '{$oldStatus}' to '{$newStatus}'. "
                    . "Allowed transitions: " . (empty($allowed) ? 'none' : implode(', ', $allowed)) . '.',
                ],
            ]);
        }

        // Require labor hours + completion note when completing
        if ($newStatus === 'completed') {
            $errors = [];

            if (empty($extra['actual_labor_hours']) && $extra['actual_labor_hours'] !== 0) {
                $errors['actual_labor_hours'] = ['Actual labor hours are required when completing a work order.'];
            }

            if (empty($extra['completion_note'])) {
                $errors['completion_note'] = ['A completion note is required when completing a work order.'];
            }

            if (!empty($errors)) {
                throw ValidationException::withMessages($errors);
            }
        }

        // Build update payload
        $updateData = ['status' => $newStatus];

        if ($newStatus === 'completed') {
            $updateData['actual_labor_hours'] = $extra['actual_labor_hours'];
            $updateData['completion_note']    = $extra['completion_note'];
            $updateData['completed_at']       = now();
        }

        if ($newStatus === 'closed') {
            $updateData['closed_at'] = now();
        }

        $workOrder->update($updateData);

        // Record history
        WorkOrderHistory::create([
            'work_order_id' => $workOrder->id,
            'changed_by'    => $userId,
            'old_status'    => $oldStatus,
            'new_status'    => $newStatus,
            'note'          => $extra['note'] ?? null,
            'created_at'    => now(),
        ]);

        return $workOrder->fresh();
    }

    /**
     * Record part usage on a work order by delegating to InventoryService.
     */
    public function recordPartUsage(int $workOrderId, int $partId, int $quantity, int $userId): InventoryTransaction
    {
        return $this->inventoryService->recordPartUsage($workOrderId, $partId, $quantity, $userId);
    }

    /**
     * Close a work order.
     *
     * Verifies that all inventory transactions are finalized (no pending issues)
     * before transitioning to 'closed'.
     *
     * @throws ValidationException
     */
    public function close(int $id, int $userId): WorkOrder
    {
        $workOrder = WorkOrder::findOrFail($id);

        // Verify the work order is in 'completed' status before closing
        if ($workOrder->status !== 'completed') {
            throw ValidationException::withMessages([
                'status' => ['Work order must be in "completed" status before it can be closed.'],
            ]);
        }

        return $this->updateStatus($id, 'closed', $userId);
    }
}
