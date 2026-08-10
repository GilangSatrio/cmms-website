<?php

namespace App\Services\Invariants;

use App\Models\InventoryTransaction;
use App\Models\Part;

/**
 * Encodes and enforces the P5 Inventory Atomicity Invariant.
 *
 * ## P5 Invariant (from design.md)
 *
 * **Property**: For any part usage transaction on a work order, either both
 * the `inventory_transactions` record and the `parts.current_stock` update
 * are committed, or neither is.
 *
 * ```
 * ∀ usage ∈ PartUsage:
 *   (txn_recorded(usage) ∧ stock_deducted(usage))
 *   ∨ (¬txn_recorded(usage) ∧ ¬stock_deducted(usage))
 * ```
 *
 * This invariant is enforced at the service layer (InventoryService) by
 * wrapping both the `InventoryTransaction` INSERT and the `Part.current_stock`
 * UPDATE inside a single `DB::transaction()` call. InnoDB's ACID guarantees
 * ensure that if either operation fails (e.g., a mid-transaction exception,
 * deadlock, or connection loss), the entire unit of work is rolled back,
 * leaving the database in a consistent state.
 *
 * ## Violation Scenarios
 *
 * A P5 violation occurs when the database is left in one of two inconsistent
 * half-applied states:
 *
 * 1. **Transaction recorded, stock NOT deducted**: An `inventory_transactions`
 *    row exists for the usage, but `parts.current_stock` was not decremented.
 *    This means the ledger shows a deduction that never actually happened —
 *    the physical stock count is higher than the recorded count.
 *
 * 2. **Stock deducted, transaction NOT recorded**: `parts.current_stock` was
 *    decremented, but no `inventory_transactions` row was created. This means
 *    stock disappeared without a traceable audit record — the physical count
 *    is lower than the ledger shows.
 *
 * ## Relationship to Requirement 16.3
 *
 * Requirement 16.3 states: "THE Inventory_Manager SHALL use database
 * transactions to ensure that stock deductions and Work_Order part-usage
 * records are committed atomically; IF either operation fails, THEN THE
 * Inventory_Manager SHALL roll back both operations."
 *
 * This class provides the formal verification logic for that requirement.
 *
 * ## Usage
 *
 * ```php
 * // Point-in-time consistency check for a specific part/transaction pair
 * $isConsistent = InventoryAtomicityInvariant::check($partId, $transactionId);
 *
 * // Snapshot-based atomicity analysis (for simulation / property testing)
 * $before = ['stock' => 100, 'transaction_count' => 5];
 * $after  = ['stock' => 90,  'transaction_count' => 6];
 * $result = InventoryAtomicityInvariant::verifyAtomicPair($before, $after);
 * // $result['is_atomic'] === true  (both changed together — committed atomically)
 *
 * // Human-readable violation description
 * $description = InventoryAtomicityInvariant::describeAtomicityViolation(
 *     $before, $after, expectedDelta: 10
 * );
 * ```
 *
 * @see \App\Services\InventoryService::recordPartUsage()
 * @see https://github.com/your-org/cmms — design.md § "Correctness Properties (P5)"
 */
class InventoryAtomicityInvariant
{
    /**
     * Check that a specific InventoryTransaction and its corresponding Part
     * stock change are in a consistent (atomic) state.
     *
     * This method verifies the P5 invariant for a single recorded transaction:
     * if the transaction row exists, the Part's current stock must reflect the
     * deduction encoded in that transaction's quantity. If the transaction row
     * does not exist, this method returns true (absence of a transaction is
     * itself a consistent state — it means the operation was never attempted
     * or was fully rolled back).
     *
     * ### What "consistent" means here
     *
     * For an `issue` transaction with quantity `q` (stored as `-q`):
     *   - The transaction row exists in `inventory_transactions`.
     *   - The Part's `current_stock` is consistent with having applied that
     *     deduction (i.e., the stock is not higher than it would be if the
     *     transaction had never been applied).
     *
     * Because this is a point-in-time check without a before-snapshot, the
     * method can only verify that the transaction record exists and that the
     * Part record also exists and is loadable. A full atomicity check
     * (comparing before/after snapshots) requires `verifyAtomicPair()`.
     *
     * @param  int  $partId         The ID of the Part whose stock is being checked.
     * @param  int  $transactionId  The ID of the InventoryTransaction to verify.
     * @return bool True when both records exist and are mutually consistent
     *              (invariant holds), or when the transaction does not exist
     *              (no operation was recorded — also consistent). False when
     *              the transaction exists but the Part record cannot be loaded,
     *              indicating a referential integrity violation.
     */
    public static function check(int $partId, int $transactionId): bool
    {
        $transaction = InventoryTransaction::find($transactionId);

        // If no transaction record exists, the operation was either never
        // attempted or was fully rolled back. Both are consistent states.
        if ($transaction === null) {
            return true;
        }

        // The transaction exists. Verify that the Part record it references
        // also exists and matches the expected part_id. A missing Part record
        // would indicate a referential integrity violation (the transaction
        // references a part that no longer exists or was never created).
        $part = Part::find($partId);

        if ($part === null) {
            // Transaction exists but the referenced Part does not — this is a
            // referential integrity violation, not strictly a P5 atomicity
            // violation, but it indicates an inconsistent database state.
            return false;
        }

        // Verify the transaction's part_id matches the provided $partId.
        // A mismatch means the caller passed mismatched IDs.
        if ((int) $transaction->part_id !== $partId) {
            return false;
        }

        // Both records exist and are mutually referencing each other correctly.
        // The P5 invariant holds for this pair at this point in time.
        return true;
    }

    /**
     * Analyse a before/after state snapshot to determine whether a part usage
     * operation was applied atomically.
     *
     * This is the core verification method for the P5 property. It takes two
     * snapshots of the inventory state — one captured immediately before an
     * operation and one captured immediately after — and determines whether
     * the observed changes are consistent with atomic application.
     *
     * ### Snapshot format
     *
     * Both `$beforeState` and `$afterState` are associative arrays with:
     *   - `stock`             (int) — the Part's `current_stock` value
     *   - `transaction_count` (int) — the number of `inventory_transactions`
     *                                  rows for this Part
     *
     * ### Atomicity analysis
     *
     * The method classifies the transition into one of four cases:
     *
     * | stock changed | txn count changed | Classification          |
     * |:---:|:---:|:---|
     * | No  | No  | **Both absent** — nothing happened (rolled back or not attempted) |
     * | Yes | Yes | **Both applied** — committed atomically (P5 satisfied)            |
     * | Yes | No  | **Violation** — stock changed but no transaction recorded          |
     * | No  | Yes | **Violation** — transaction recorded but stock unchanged           |
     *
     * ### Return value
     *
     * Returns an associative array with the following keys:
     *   - `is_atomic`    (bool)   — true when the pair is in a consistent state
     *                               (either both applied or both absent)
     *   - `both_applied` (bool)   — true when both stock and transaction count changed
     *   - `both_absent`  (bool)   — true when neither stock nor transaction count changed
     *   - `violation`    (bool)   — true when exactly one of the two changed
     *   - `description`  (string) — human-readable summary of the analysis result
     *
     * @param  array{stock: int, transaction_count: int}  $beforeState  Snapshot before the operation.
     * @param  array{stock: int, transaction_count: int}  $afterState   Snapshot after the operation.
     * @return array{is_atomic: bool, both_applied: bool, both_absent: bool, violation: bool, description: string}
     */
    public static function verifyAtomicPair(array $beforeState, array $afterState): array
    {
        $stockChanged = ($afterState['stock'] !== $beforeState['stock']);
        $txnCountChanged = ($afterState['transaction_count'] !== $beforeState['transaction_count']);

        $bothApplied = $stockChanged && $txnCountChanged;
        $bothAbsent  = !$stockChanged && !$txnCountChanged;
        $violation   = $stockChanged !== $txnCountChanged; // XOR: exactly one changed
        $isAtomic    = $bothApplied || $bothAbsent;

        if ($bothApplied) {
            $stockDelta = $beforeState['stock'] - $afterState['stock'];
            $txnDelta   = $afterState['transaction_count'] - $beforeState['transaction_count'];
            $description = sprintf(
                'P5 invariant satisfied (both applied): stock decreased by %d unit(s) '
                . 'and %d new transaction record(s) were created atomically.',
                $stockDelta,
                $txnDelta
            );
        } elseif ($bothAbsent) {
            $description = 'P5 invariant satisfied (both absent): neither the stock level '
                . 'nor the transaction count changed — the operation was either not '
                . 'attempted or was fully rolled back.';
        } elseif ($stockChanged && !$txnCountChanged) {
            $stockDelta  = $beforeState['stock'] - $afterState['stock'];
            $description = sprintf(
                'P5 VIOLATION (stock deducted, no transaction recorded): '
                . 'stock decreased by %d unit(s) but no new inventory_transactions '
                . 'row was created. The deduction has no audit trail.',
                $stockDelta
            );
        } else {
            // !$stockChanged && $txnCountChanged
            $txnDelta    = $afterState['transaction_count'] - $beforeState['transaction_count'];
            $description = sprintf(
                'P5 VIOLATION (transaction recorded, stock not deducted): '
                . '%d new inventory_transactions row(s) were created but '
                . 'parts.current_stock was not updated. The ledger shows a '
                . 'deduction that was never applied to the physical stock count.',
                $txnDelta
            );
        }

        return [
            'is_atomic'    => $isAtomic,
            'both_applied' => $bothApplied,
            'both_absent'  => $bothAbsent,
            'violation'    => $violation,
            'description'  => $description,
        ];
    }

    /**
     * Return a human-readable description of any P5 atomicity violation
     * detected between two state snapshots.
     *
     * This method extends `verifyAtomicPair()` by incorporating the
     * `$expectedDelta` — the number of stock units that were supposed to be
     * deducted — to produce a more precise diagnostic message when a violation
     * is detected.
     *
     * If no violation is detected, the method returns a confirmation message
     * stating that the P5 invariant holds.
     *
     * ### Parameters
     *
     * - `$beforeState`    — snapshot before the operation (same format as `verifyAtomicPair`)
     * - `$afterState`     — snapshot after the operation (same format as `verifyAtomicPair`)
     * - `$expectedDelta`  — the positive number of stock units the operation was
     *                       supposed to deduct (e.g., the `quantity` argument passed
     *                       to `InventoryService::recordPartUsage()`)
     *
     * ### Violation types described
     *
     * 1. **Half-committed (stock deducted, no transaction)**: The stock was
     *    decremented but the `inventory_transactions` INSERT was never committed.
     *    This leaves the system with untracked stock consumption.
     *
     * 2. **Half-committed (transaction recorded, stock unchanged)**: The
     *    `inventory_transactions` row was inserted but the `parts.current_stock`
     *    UPDATE was never committed. This leaves the ledger showing a deduction
     *    that did not actually reduce the available stock.
     *
     * 3. **Wrong delta applied**: Both records changed, but the actual stock
     *    change does not match the expected delta. This may indicate a partial
     *    application or a concurrent modification.
     *
     * @param  array{stock: int, transaction_count: int}  $beforeState    Snapshot before the operation.
     * @param  array{stock: int, transaction_count: int}  $afterState     Snapshot after the operation.
     * @param  int                                         $expectedDelta  Expected stock deduction (positive integer).
     * @return string  Human-readable description of the atomicity analysis.
     *                 Returns a "no violation" message when the invariant holds.
     */
    public static function describeAtomicityViolation(
        array $beforeState,
        array $afterState,
        int $expectedDelta
    ): string {
        $analysis = self::verifyAtomicPair($beforeState, $afterState);

        if ($analysis['both_absent']) {
            return sprintf(
                'No violation detected (both absent): the operation that was expected to '
                . 'deduct %d unit(s) of stock was either not attempted or was fully rolled '
                . 'back. Both parts.current_stock and inventory_transactions are unchanged. '
                . 'P5 invariant holds.',
                $expectedDelta
            );
        }

        if ($analysis['both_applied']) {
            $actualDelta = $beforeState['stock'] - $afterState['stock'];

            if ($actualDelta === $expectedDelta) {
                return sprintf(
                    'No violation detected (both applied correctly): stock was deducted by '
                    . '%d unit(s) and a corresponding inventory_transactions record was '
                    . 'created in the same atomic transaction. P5 invariant holds.',
                    $expectedDelta
                );
            }

            // Both changed, but the delta is unexpected — possible concurrent modification.
            return sprintf(
                'Unexpected delta detected (both applied, but wrong amount): '
                . 'stock changed by %d unit(s) (expected %d) and a transaction record was '
                . 'created. This may indicate a concurrent modification or a logic error. '
                . 'Expected: stock_before(%d) - %d = %d; Actual: stock_after = %d. '
                . 'P5 atomicity holds (both records changed together), but the magnitude '
                . 'of the change does not match the requested operation.',
                $actualDelta,
                $expectedDelta,
                $beforeState['stock'],
                $expectedDelta,
                $beforeState['stock'] - $expectedDelta,
                $afterState['stock']
            );
        }

        // A genuine P5 violation: exactly one of the two changed.
        if ($afterState['stock'] !== $beforeState['stock'] && $afterState['transaction_count'] === $beforeState['transaction_count']) {
            $actualDelta = $beforeState['stock'] - $afterState['stock'];
            return sprintf(
                'P5 ATOMICITY VIOLATION — half-committed (stock deducted, no transaction recorded): '
                . 'parts.current_stock decreased by %d unit(s) (from %d to %d), but no new '
                . 'inventory_transactions row was created (count remains %d). '
                . 'The expected deduction of %d unit(s) was applied to the stock level but '
                . 'was NOT recorded in the transaction ledger. '
                . 'This violates Requirement 16.3: both operations must be committed atomically '
                . 'or both must be rolled back. '
                . 'Remediation: restore parts.current_stock to %d (pre-operation value) or '
                . 'insert the missing inventory_transactions record.',
                $actualDelta,
                $beforeState['stock'],
                $afterState['stock'],
                $beforeState['transaction_count'],
                $expectedDelta,
                $beforeState['stock']
            );
        }

        // $afterState['transaction_count'] !== $beforeState['transaction_count'] && $afterState['stock'] === $beforeState['stock']
        $txnDelta = $afterState['transaction_count'] - $beforeState['transaction_count'];
        return sprintf(
            'P5 ATOMICITY VIOLATION — half-committed (transaction recorded, stock not deducted): '
            . '%d new inventory_transactions row(s) were inserted (count: %d → %d), but '
            . 'parts.current_stock was not updated (remains %d). '
            . 'The expected deduction of %d unit(s) was recorded in the transaction ledger '
            . 'but was NOT applied to the stock level. '
            . 'This violates Requirement 16.3: both operations must be committed atomically '
            . 'or both must be rolled back. '
            . 'Remediation: apply the missing stock deduction (set current_stock to %d) or '
            . 'delete the orphaned inventory_transactions record(s).',
            $txnDelta,
            $beforeState['transaction_count'],
            $afterState['transaction_count'],
            $afterState['stock'],
            $expectedDelta,
            $afterState['stock'] - $expectedDelta
        );
    }

    /**
     * Simulate a series of part usage attempts and verify that the P5 invariant
     * holds across all of them, including simulated mid-transaction failures.
     *
     * This method models the property-based test scenario for P5: given an
     * arbitrary sequence of usage attempts — some of which succeed and some of
     * which fail mid-way — the resulting state must always satisfy the atomicity
     * invariant. Every attempt must result in either:
     *   - **Both committed**: stock decreased AND transaction count increased, or
     *   - **Both rolled back**: stock unchanged AND transaction count unchanged.
     *
     * A "simulated failure" is represented by setting `'fails' => true` in the
     * operation array. When a failure is simulated, neither the stock nor the
     * transaction count should change (both rolled back).
     *
     * ### Operation format
     *
     * Each element of `$operations` is an associative array with:
     *   - `quantity` (int)  — the number of units to deduct (positive integer)
     *   - `fails`    (bool) — when true, the operation is simulated as failing
     *                         mid-transaction (both changes rolled back)
     *
     * ### Return value
     *
     * Returns an array of result records, one per operation, each containing:
     *   - `operation`      (array)  — the original operation array
     *   - `before_state`   (array)  — snapshot before this operation
     *   - `after_state`    (array)  — snapshot after this operation
     *   - `analysis`       (array)  — result of `verifyAtomicPair()`
     *   - `p5_holds`       (bool)   — true when the P5 invariant holds for this step
     *
     * ### Invariant guarantee
     *
     * For all entries in the returned history:
     * ```
     * assert($entry['p5_holds'] === true);  // P5 invariant always holds
     * ```
     *
     * @param  int    $initialStock         Starting stock level (must be ≥ 0).
     * @param  int    $initialTxnCount      Starting transaction count (must be ≥ 0).
     * @param  array  $operations           Sequence of usage attempts to simulate.
     * @return array  Simulation history with one entry per operation.
     *
     * @throws \InvalidArgumentException  When $initialStock or $initialTxnCount is negative.
     */
    public static function simulateAtomicOperations(
        int $initialStock,
        int $initialTxnCount,
        array $operations
    ): array {
        if ($initialStock < 0) {
            throw new \InvalidArgumentException(
                'Initial stock must be >= 0. Got: ' . $initialStock
            );
        }

        if ($initialTxnCount < 0) {
            throw new \InvalidArgumentException(
                'Initial transaction count must be >= 0. Got: ' . $initialTxnCount
            );
        }

        $currentStock    = $initialStock;
        $currentTxnCount = $initialTxnCount;
        $history         = [];

        foreach ($operations as $operation) {
            $quantity = (int) ($operation['quantity'] ?? 0);
            $fails    = (bool) ($operation['fails']    ?? false);

            $beforeState = [
                'stock'             => $currentStock,
                'transaction_count' => $currentTxnCount,
            ];

            if ($fails) {
                // Simulate a mid-transaction failure: both operations are rolled back.
                // Neither the stock nor the transaction count changes.
                $afterState = $beforeState;
            } else {
                // Simulate a successful commit: both operations are applied atomically.
                // Stock decreases by $quantity and transaction count increases by 1.
                // If the quantity would bring stock below zero, treat as a failure
                // (the service layer would have rejected this before the transaction).
                if ($quantity > 0 && $currentStock >= $quantity) {
                    $afterState = [
                        'stock'             => $currentStock - $quantity,
                        'transaction_count' => $currentTxnCount + 1,
                    ];
                } else {
                    // Insufficient stock or zero quantity — treated as a no-op (rolled back).
                    $afterState = $beforeState;
                }
            }

            $analysis = self::verifyAtomicPair($beforeState, $afterState);

            $history[] = [
                'operation'    => $operation,
                'before_state' => $beforeState,
                'after_state'  => $afterState,
                'analysis'     => $analysis,
                'p5_holds'     => $analysis['is_atomic'],
            ];

            // Advance the running state for the next iteration.
            $currentStock    = $afterState['stock'];
            $currentTxnCount = $afterState['transaction_count'];
        }

        return $history;
    }
}
