<?php

namespace App\Services\Invariants;

use App\Models\Part;

/**
 * Encodes and enforces the P4 Inventory Non-Negative Stock Invariant.
 *
 * ## P4 Invariant (from design.md)
 *
 * **Property**: After any sequence of inventory transactions, `current_stock`
 * is always ≥ 0.
 *
 * ```
 * ∀ part ∈ Parts, txn_sequence ∈ Transactions*:
 *   apply(part, txn_sequence).current_stock ≥ 0
 * ```
 *
 * This invariant must hold regardless of the transaction type:
 *   - **receipt**    — positive quantity, always increases stock (safe)
 *   - **issue**      — negative quantity, decreases stock (must be guarded)
 *   - **adjustment** — signed quantity, positive or negative (negative must be guarded)
 *
 * The invariant is enforced at the service layer (InventoryService) using
 * SELECT FOR UPDATE row-level locking inside a database transaction, so that
 * concurrent operations cannot race past the stock check.
 *
 * ## Usage
 *
 * ```php
 * // Check that a part's current stock satisfies the invariant
 * if (!InventoryNonNegativeInvariant::check($part)) {
 *     // Data integrity violation — stock is already negative
 * }
 *
 * // Check before issuing stock
 * if (InventoryNonNegativeInvariant::wouldViolate($part, $quantityToIssue)) {
 *     throw ValidationException::withMessages(['quantity' => ['Insufficient stock']]);
 * }
 *
 * // Simulate a sequence of operations to verify the invariant holds throughout
 * $history = InventoryNonNegativeInvariant::generateTransactionSequence(100, [
 *     ['type' => 'issue',      'quantity' => 30],
 *     ['type' => 'receipt',    'quantity' => 50],
 *     ['type' => 'adjustment', 'quantity' => -20],
 *     ['type' => 'issue',      'quantity' => 200], // rejected — would go negative
 * ]);
 * ```
 *
 * @see \App\Services\InventoryService
 * @see https://github.com/your-org/cmms — design.md § "Correctness Properties (P4)"
 */
class InventoryNonNegativeInvariant
{
    /**
     * Check that a Part's current stock satisfies the P4 invariant (stock ≥ 0).
     *
     * This is a point-in-time check on the persisted model value. It does NOT
     * acquire a database lock; use it for validation or monitoring, not as a
     * concurrency guard.
     *
     * @param  Part  $part  The part whose stock level is being checked.
     * @return bool  True when current_stock ≥ 0 (invariant holds), false otherwise.
     */
    public static function check(Part $part): bool
    {
        return $part->current_stock >= 0;
    }

    /**
     * Determine whether issuing `$quantity` units from `$part` would violate P4.
     *
     * Returns true when the issue would bring stock below zero, meaning the
     * operation must be rejected to preserve the invariant.
     *
     * Only positive `$quantity` values represent a meaningful issue amount.
     * A zero or negative `$quantity` is treated as not violating the invariant
     * (a zero-quantity issue has no effect; a negative value would actually
     * increase stock, which is a receipt, not an issue).
     *
     * @param  Part  $part      The part from which stock would be issued.
     * @param  int   $quantity  The number of units to issue (should be positive).
     * @return bool  True when issuing would bring stock below 0 (violation),
     *               false when the operation is safe.
     */
    public static function wouldViolate(Part $part, int $quantity): bool
    {
        if ($quantity <= 0) {
            // Non-positive issue quantities do not reduce stock below zero.
            return false;
        }

        return ($part->current_stock - $quantity) < 0;
    }

    /**
     * Simulate a sequence of inventory operations and return the stock history.
     *
     * This method models the P4 invariant by applying each operation in order
     * and tracking the resulting stock level after each step. Operations that
     * would bring stock below zero are **rejected** (skipped) rather than
     * applied, preserving the invariant throughout the entire sequence.
     *
     * This is the core of the property-based test logic for P4: given any
     * arbitrary sequence of operations, the returned history must never contain
     * a stock value below zero.
     *
     * ### Operation format
     *
     * Each element of `$operations` is an associative array with:
     *   - `type`     (string) — `'receipt'`, `'issue'`, or `'adjustment'`
     *   - `quantity` (int)    — the signed or unsigned quantity for the operation
     *
     * For `'receipt'` transactions, `quantity` is treated as positive (stock
     * increases). For `'issue'` transactions, `quantity` is treated as the
     * number of units consumed (stock decreases by `abs(quantity)`). For
     * `'adjustment'` transactions, `quantity` is applied as-is (positive
     * increases stock, negative decreases it).
     *
     * ### Return value
     *
     * Returns an array of result records, one per operation, each containing:
     *   - `operation` (array)  — the original operation array
     *   - `stock_before` (int) — stock level before this operation
     *   - `stock_after`  (int) — stock level after this operation (or same as
     *                            `stock_before` if the operation was rejected)
     *   - `applied`      (bool) — whether the operation was applied or rejected
     *   - `rejected_reason` (string|null) — reason for rejection, or null
     *
     * ### Invariant guarantee
     *
     * For all entries in the returned history:
     * ```
     * assert($entry['stock_after'] >= 0);  // P4 invariant always holds
     * ```
     *
     * @param  int    $initialStock  Starting stock level (must be ≥ 0).
     * @param  array  $operations    Sequence of operations to simulate.
     * @return array  Stock history with one entry per operation.
     *
     * @throws \InvalidArgumentException  When $initialStock is negative.
     */
    public static function generateTransactionSequence(int $initialStock, array $operations): array
    {
        if ($initialStock < 0) {
            throw new \InvalidArgumentException(
                'Initial stock must be >= 0 to satisfy the P4 invariant. Got: ' . $initialStock
            );
        }

        $currentStock = $initialStock;
        $history = [];

        foreach ($operations as $operation) {
            $type     = $operation['type']     ?? 'adjustment';
            $quantity = (int) ($operation['quantity'] ?? 0);

            $stockBefore = $currentStock;
            $delta       = self::computeDelta($type, $quantity);
            $newStock    = $currentStock + $delta;

            if ($newStock < 0) {
                // Reject the operation to preserve the P4 invariant.
                $history[] = [
                    'operation'       => $operation,
                    'stock_before'    => $stockBefore,
                    'stock_after'     => $stockBefore, // unchanged
                    'applied'         => false,
                    'rejected_reason' => sprintf(
                        'Operation would reduce stock to %d (below zero). '
                        . 'P4 invariant requires current_stock >= 0.',
                        $newStock
                    ),
                ];
            } else {
                $currentStock = $newStock;

                $history[] = [
                    'operation'       => $operation,
                    'stock_before'    => $stockBefore,
                    'stock_after'     => $currentStock,
                    'applied'         => true,
                    'rejected_reason' => null,
                ];
            }
        }

        return $history;
    }

    /**
     * Compute the signed stock delta for a given transaction type and quantity.
     *
     * - `receipt`    → +abs(quantity)  (always increases stock)
     * - `issue`      → -abs(quantity)  (always decreases stock)
     * - `adjustment` → quantity as-is  (caller controls sign)
     *
     * @param  string  $type      Transaction type: 'receipt', 'issue', or 'adjustment'.
     * @param  int     $quantity  The quantity value from the operation.
     * @return int     The signed delta to apply to current stock.
     */
    private static function computeDelta(string $type, int $quantity): int
    {
        return match ($type) {
            'receipt'    => abs($quantity),
            'issue'      => -abs($quantity),
            'adjustment' => $quantity,
            default      => $quantity,
        };
    }
}
