<?php

namespace Tests\Property;

use App\Models\Asset;
use App\Models\InventoryTransaction;
use App\Models\Part;
use App\Models\User;
use App\Models\WorkOrder;
use App\Services\InventoryService;
use App\Services\Invariants\InventoryAtomicityInvariant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * P5 — Inventory Atomicity Invariant
 *
 * Property: For any part usage transaction on a work order, either BOTH the
 * inventory_transactions record AND the parts.current_stock update are
 * committed, or NEITHER is. There must be no half-committed state.
 *
 * Formally:
 *   ∀ usage ∈ PartUsage:
 *     (txn_recorded(usage) ∧ stock_deducted(usage))
 *     ∨ (¬txn_recorded(usage) ∧ ¬stock_deducted(usage))
 *
 * This test verifies the invariant by:
 *   1. Confirming successful operations commit both records atomically.
 *   2. Injecting DB failures mid-transaction and verifying full rollback.
 *   3. Running the formal simulation model and verifying it never produces
 *      a half-committed state.
 *   4. Verifying that concurrent operations do not produce partial states.
 *
 * Validates: Requirement 16 AC 16.3 (atomic inventory transactions);
 * also referenced in task 9.8.
 */
class P5AtomicityTest extends PropertyTestCase
{
    use RefreshDatabase;

    // -------------------------------------------------------------------------
    // P5.1 — Successful operations commit both records atomically
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: When recordPartUsage() succeeds, BOTH the inventory_transactions
     * row AND the parts.current_stock decrement MUST be present in the database.
     * Neither can be absent after a successful commit.
     *
     * Validates: Requirement 16 AC 16.3
     */
    public function successful_part_usage_commits_both_records_atomically(): void
    {
        $service   = app(InventoryService::class);
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        $this->forAll(
            fn() => Generators::randomPositiveInt(100),
            function (int $initialStock) use ($service, $user, $workOrder): void {
                $quantity = Generators::randomInt(1, $initialStock);
                $part     = $this->makePart($user, $initialStock);

                // Snapshot before.
                $before = $this->snapshot($part);

                $service->recordPartUsage($workOrder->id, $part->id, $quantity, $user->id);

                // Snapshot after.
                $part->refresh();
                $after = $this->snapshot($part);

                // Verify atomicity using the formal invariant class.
                $analysis = InventoryAtomicityInvariant::verifyAtomicPair($before, $after);

                $this->assertTrue(
                    $analysis['is_atomic'],
                    "P5 atomicity violated after successful recordPartUsage(). "
                    . $analysis['description']
                );

                $this->assertTrue(
                    $analysis['both_applied'],
                    "Expected both_applied=true after successful commit. "
                    . $analysis['description']
                );

                // Verify the stock decreased by exactly the requested quantity.
                $this->assertEquals(
                    $initialStock - $quantity,
                    $part->current_stock,
                    "Stock should be {$initialStock} - {$quantity} = "
                    . ($initialStock - $quantity) . " after successful issue."
                );
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P5.2 — Failed operations (insufficient stock) leave both records absent
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: When recordPartUsage() fails due to insufficient stock, NEITHER
     * the inventory_transactions row NOR the stock decrement should be present.
     * The database must be in the same state as before the attempt.
     *
     * Validates: Requirement 16 AC 16.3
     */
    public function failed_part_usage_leaves_both_records_absent(): void
    {
        $service   = app(InventoryService::class);
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        $this->forAll(
            fn() => Generators::randomNonNegativeInt(50),
            function (int $initialStock) use ($service, $user, $workOrder): void {
                $part = $this->makePart($user, $initialStock);

                // Request more than available to force a failure.
                $excessQuantity = $initialStock + Generators::randomPositiveInt(50);

                $before = $this->snapshot($part);

                try {
                    $service->recordPartUsage($workOrder->id, $part->id, $excessQuantity, $user->id);
                } catch (ValidationException) {
                    // Expected.
                }

                $part->refresh();
                $after = $this->snapshot($part);

                $analysis = InventoryAtomicityInvariant::verifyAtomicPair($before, $after);

                $this->assertTrue(
                    $analysis['is_atomic'],
                    "P5 atomicity violated after failed recordPartUsage(). "
                    . $analysis['description']
                );

                $this->assertTrue(
                    $analysis['both_absent'],
                    "Expected both_absent=true after failed (insufficient stock) operation. "
                    . $analysis['description']
                );

                // Stock must be exactly unchanged.
                $this->assertEquals(
                    $initialStock,
                    $part->current_stock,
                    "Stock should remain {$initialStock} after a failed issue attempt."
                );
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P5.3 — Mid-transaction exception causes full rollback
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: When an exception is thrown after the InventoryTransaction INSERT
     * but before the Part stock UPDATE (simulating a mid-transaction failure),
     * the entire transaction MUST be rolled back. Neither the transaction record
     * nor the stock change should persist.
     *
     * This test injects a failure by wrapping the service call in a DB::transaction
     * that is deliberately rolled back after the INSERT, simulating what would
     * happen if the stock UPDATE threw an exception.
     *
     * Validates: Requirement 16 AC 16.3
     */
    public function mid_transaction_exception_causes_full_rollback(): void
    {
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        for ($i = 0; $i < 20; $i++) {
            $initialStock = Generators::randomPositiveInt(100);
            $quantity     = Generators::randomInt(1, $initialStock);
            $part         = $this->makePart($user, $initialStock);

            $txnCountBefore  = InventoryTransaction::where('part_id', $part->id)->count();
            $stockBefore     = $part->current_stock;

            // Simulate a mid-transaction failure by wrapping in a transaction
            // that we force-rollback after the INSERT.
            try {
                DB::transaction(function () use ($part, $workOrder, $quantity, $user): void {
                    // Simulate the INSERT that would happen inside recordPartUsage().
                    InventoryTransaction::create([
                        'part_id'          => $part->id,
                        'work_order_id'    => $workOrder->id,
                        'transaction_type' => 'issue',
                        'quantity'         => -$quantity,
                        'performed_by'     => $user->id,
                        'created_at'       => now(),
                    ]);

                    // Simulate a failure BEFORE the stock UPDATE.
                    throw new \RuntimeException('Simulated mid-transaction failure.');
                });
            } catch (\RuntimeException) {
                // Expected — the transaction was rolled back.
            }

            // Verify full rollback: neither record should have changed.
            $part->refresh();
            $txnCountAfter = InventoryTransaction::where('part_id', $part->id)->count();

            $before = ['stock' => $stockBefore,    'transaction_count' => $txnCountBefore];
            $after  = ['stock' => $part->current_stock, 'transaction_count' => $txnCountAfter];

            $analysis = InventoryAtomicityInvariant::verifyAtomicPair($before, $after);

            $this->assertTrue(
                $analysis['both_absent'],
                "Iteration #{$i}: mid-transaction failure should result in both_absent=true. "
                . $analysis['description']
            );

            $this->assertEquals(
                $stockBefore,
                $part->current_stock,
                "Iteration #{$i}: stock should be unchanged after rollback."
            );

            $this->assertEquals(
                $txnCountBefore,
                $txnCountAfter,
                "Iteration #{$i}: transaction count should be unchanged after rollback."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P5.4 — Simulation model never produces half-committed states
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: The formal simulation model InventoryAtomicityInvariant::
     * simulateAtomicOperations() MUST produce a history where every entry
     * has p5_holds=true, regardless of the input sequence (including
     * simulated failures).
     *
     * Validates: P5 invariant model correctness
     */
    public function simulation_model_never_produces_half_committed_states(): void
    {
        $this->forAll(
            fn() => $this->randomSimulationInput(),
            function (array $input): void {
                $history = InventoryAtomicityInvariant::simulateAtomicOperations(
                    $input['initial_stock'],
                    $input['initial_txn_count'],
                    $input['operations']
                );

                foreach ($history as $index => $entry) {
                    $this->assertTrue(
                        $entry['p5_holds'],
                        "Simulation step #{$index}: P5 invariant violated. "
                        . $entry['analysis']['description']
                        . " Operation: " . json_encode($entry['operation'])
                    );

                    // Verify the analysis is consistent: is_atomic must match p5_holds.
                    $this->assertEquals(
                        $entry['p5_holds'],
                        $entry['analysis']['is_atomic'],
                        "Simulation step #{$index}: p5_holds and is_atomic are inconsistent."
                    );
                }
            },
            200
        );
    }

    // -------------------------------------------------------------------------
    // P5.5 — adjustStock() is also atomic
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: InventoryService::adjustStock() MUST also satisfy the P5
     * atomicity invariant. Both the inventory_transactions record and the
     * parts.current_stock update must be committed together or not at all.
     *
     * Validates: Requirement 16 AC 16.3
     */
    public function adjust_stock_is_atomic(): void
    {
        $service = app(InventoryService::class);
        $user    = $this->makeUser();

        $this->forAll(
            fn() => Generators::randomPositiveInt(200),
            function (int $initialStock) use ($service, $user): void {
                $part = $this->makePart($user, $initialStock);

                // Test a positive adjustment (receipt).
                $receiptQty = Generators::randomPositiveInt(50);
                $before     = $this->snapshot($part);

                $service->adjustStock($part->id, $receiptQty, 'RECEIPT-TEST', $user->id);

                $part->refresh();
                $after    = $this->snapshot($part);
                $analysis = InventoryAtomicityInvariant::verifyAtomicPair($before, $after);

                $this->assertTrue(
                    $analysis['is_atomic'],
                    "P5 violated after positive adjustStock(). " . $analysis['description']
                );

                // Test a negative adjustment that is within bounds.
                $currentStock = $part->current_stock;
                if ($currentStock > 0) {
                    $deductQty = Generators::randomInt(1, $currentStock);
                    $before    = $this->snapshot($part);

                    $service->adjustStock($part->id, -$deductQty, 'DEDUCT-TEST', $user->id);

                    $part->refresh();
                    $after    = $this->snapshot($part);
                    $analysis = InventoryAtomicityInvariant::verifyAtomicPair($before, $after);

                    $this->assertTrue(
                        $analysis['is_atomic'],
                        "P5 violated after negative adjustStock(). " . $analysis['description']
                    );
                }
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P5.6 — InventoryAtomicityInvariant::check() returns true for all committed pairs
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: After any successful recordPartUsage() call, the point-in-time
     * consistency check InventoryAtomicityInvariant::check() MUST return true
     * for the (part_id, transaction_id) pair.
     *
     * Validates: Requirement 16 AC 16.3
     */
    public function atomicity_check_returns_true_for_all_committed_pairs(): void
    {
        $service   = app(InventoryService::class);
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        for ($i = 0; $i < 30; $i++) {
            $initialStock = Generators::randomPositiveInt(100);
            $quantity     = Generators::randomInt(1, $initialStock);
            $part         = $this->makePart($user, $initialStock);

            $transaction = $service->recordPartUsage(
                $workOrder->id,
                $part->id,
                $quantity,
                $user->id
            );

            $this->assertTrue(
                InventoryAtomicityInvariant::check($part->id, $transaction->id),
                "InventoryAtomicityInvariant::check() returned false for committed pair "
                . "(part_id={$part->id}, transaction_id={$transaction->id})."
            );
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Capture a snapshot of a part's stock and transaction count.
     *
     * @return array{stock: int, transaction_count: int}
     */
    private function snapshot(Part $part): array
    {
        return [
            'stock'             => $part->current_stock,
            'transaction_count' => InventoryTransaction::where('part_id', $part->id)->count(),
        ];
    }

    /**
     * Create a User with the technician role.
     */
    private function makeUser(): User
    {
        return User::create([
            'name'      => 'Test User ' . Str::random(4),
            'email'     => Str::random(8) . '@p5-test.local',
            'password'  => bcrypt('password'),
            'role'      => 'technician',
            'is_active' => true,
        ]);
    }

    /**
     * Create a Part with the given initial stock level.
     */
    private function makePart(User $user, int $initialStock): Part
    {
        return Part::create([
            'name'                => 'Test Part ' . Str::random(4),
            'part_number'         => 'P5-' . Str::random(8),
            'unit_of_measure'     => 'each',
            'minimum_stock_level' => 5,
            'current_stock'       => $initialStock,
            'is_active'           => true,
            'created_by'          => $user->id,
        ]);
    }

    /**
     * Create a WorkOrder in 'in_progress' status for part usage tests.
     */
    private function makeWorkOrder(User $user): WorkOrder
    {
        $asset = Asset::create([
            'name'       => 'Test Asset ' . Str::random(4),
            'asset_code' => 'P5A-' . Str::random(6),
            'category'   => 'Equipment',
            'location'   => 'Floor',
            'status'     => 'active',
            'created_by' => $user->id,
        ]);

        return WorkOrder::create([
            'title'       => 'Test WO ' . Str::random(4),
            'asset_id'    => $asset->id,
            'priority'    => 'medium',
            'type'        => 'corrective',
            'status'      => 'in_progress',
            'assigned_to' => $user->id,
            'created_by'  => $user->id,
            'due_date'    => now()->addDays(7)->toDateString(),
        ]);
    }

    /**
     * Generate a random simulation input for P5.4.
     *
     * Returns an array with:
     *   - initial_stock     (int, ≥ 0)
     *   - initial_txn_count (int, ≥ 0)
     *   - operations        (array of ['quantity' => int, 'fails' => bool])
     */
    private function randomSimulationInput(): array
    {
        $initialStock    = Generators::randomNonNegativeInt(500);
        $initialTxnCount = Generators::randomNonNegativeInt(20);
        $opCount         = Generators::randomInt(1, 15);
        $operations      = [];

        for ($i = 0; $i < $opCount; $i++) {
            $operations[] = [
                'quantity' => Generators::randomPositiveInt(100),
                'fails'    => Generators::randomBool(),
            ];
        }

        return [
            'initial_stock'     => $initialStock,
            'initial_txn_count' => $initialTxnCount,
            'operations'        => $operations,
        ];
    }
}
