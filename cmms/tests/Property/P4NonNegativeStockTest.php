<?php

namespace Tests\Property;

use App\Models\Part;
use App\Models\User;
use App\Models\WorkOrder;
use App\Models\Asset;
use App\Services\InventoryService;
use App\Services\Invariants\InventoryNonNegativeInvariant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * P4 — Inventory Non-Negative Stock Invariant
 *
 * Property: After any sequence of inventory transactions (receipts, issues,
 * adjustments), the current_stock of every Part MUST always be ≥ 0.
 *
 * Formally:
 *   ∀ part ∈ Parts, ∀ txn_sequence ∈ Transactions*:
 *     apply(part, txn_sequence).current_stock ≥ 0
 *
 * This invariant must hold regardless of:
 *   - The order of transactions
 *   - The mix of transaction types (receipt / issue / adjustment)
 *   - The magnitude of individual quantities
 *   - Whether individual transactions are accepted or rejected
 *
 * Validates: Requirement 6 AC 6.7 (prevent stock below zero);
 * Requirement 16 AC 16.3 (atomic transactions);
 * also referenced in task 9.7.
 */
class P4NonNegativeStockTest extends PropertyTestCase
{
    use RefreshDatabase;

    // -------------------------------------------------------------------------
    // P4.1 — Service rejects issues that would bring stock below zero
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: InventoryService::recordPartUsage() MUST throw a
     * ValidationException when the requested quantity exceeds current_stock.
     * The stock level MUST remain unchanged after the rejection.
     *
     * Validates: Requirement 6 AC 6.7
     */
    public function service_rejects_issue_that_would_bring_stock_below_zero(): void
    {
        $service   = app(InventoryService::class);
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        $this->forAll(
            fn() => Generators::randomPositiveInt(100),
            function (int $initialStock) use ($service, $user, $workOrder): void {
                $part = $this->makePart($user, $initialStock);

                // Attempt to issue more than available.
                $excessQuantity = $initialStock + Generators::randomPositiveInt(50);

                $threw = false;
                try {
                    $service->recordPartUsage($workOrder->id, $part->id, $excessQuantity, $user->id);
                } catch (ValidationException) {
                    $threw = true;
                }

                $this->assertTrue(
                    $threw,
                    "Issuing {$excessQuantity} units from a part with stock {$initialStock} "
                    . "should throw ValidationException."
                );

                // Stock must be unchanged after the rejection.
                $part->refresh();
                $this->assertEquals(
                    $initialStock,
                    $part->current_stock,
                    "Stock should remain {$initialStock} after a rejected issue, "
                    . "but is now {$part->current_stock}."
                );

                $this->assertGreaterThanOrEqual(
                    0,
                    $part->current_stock,
                    "P4 invariant violated: stock is {$part->current_stock} after rejected issue."
                );
            },
            100
        );
    }

    // -------------------------------------------------------------------------
    // P4.2 — Service rejects adjustments that would bring stock below zero
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: InventoryService::adjustStock() MUST throw a ValidationException
     * when a negative adjustment would bring stock below zero. The stock level
     * MUST remain unchanged after the rejection.
     *
     * Validates: Requirement 6 AC 6.7
     */
    public function service_rejects_adjustment_that_would_bring_stock_below_zero(): void
    {
        $service = app(InventoryService::class);
        $user    = $this->makeUser();

        $this->forAll(
            fn() => Generators::randomNonNegativeInt(100),
            function (int $initialStock) use ($service, $user): void {
                $part = $this->makePart($user, $initialStock);

                // Attempt a negative adjustment larger than current stock.
                $excessDeduction = -($initialStock + Generators::randomPositiveInt(50));

                $threw = false;
                try {
                    $service->adjustStock($part->id, $excessDeduction, 'TEST-EXCESS', $user->id);
                } catch (ValidationException) {
                    $threw = true;
                }

                $this->assertTrue(
                    $threw,
                    "Adjusting stock by {$excessDeduction} from a part with stock {$initialStock} "
                    . "should throw ValidationException."
                );

                $part->refresh();
                $this->assertGreaterThanOrEqual(
                    0,
                    $part->current_stock,
                    "P4 invariant violated: stock is {$part->current_stock} after rejected adjustment."
                );
            },
            100
        );
    }

    // -------------------------------------------------------------------------
    // P4.3 — Random sequences of transactions never produce negative stock
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Applying a random sequence of issue, receipt, and adjustment
     * transactions to a part MUST never result in current_stock < 0. Rejected
     * transactions (those that would violate the invariant) must leave the
     * stock unchanged.
     *
     * Validates: Requirement 6 AC 6.7; Requirement 16 AC 16.3
     */
    public function random_transaction_sequences_never_produce_negative_stock(): void
    {
        $service   = app(InventoryService::class);
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        $this->forAll(
            fn() => $this->randomTransactionSequence(),
            function (array $sequence) use ($service, $user, $workOrder): void {
                $initialStock = $sequence['initial_stock'];
                $operations   = $sequence['operations'];

                $part = $this->makePart($user, $initialStock);

                foreach ($operations as $op) {
                    try {
                        if ($op['type'] === 'issue') {
                            $service->recordPartUsage(
                                $workOrder->id,
                                $part->id,
                                $op['quantity'],
                                $user->id
                            );
                        } else {
                            // receipt → positive quantity; adjustment → signed quantity
                            $qty = $op['type'] === 'receipt'
                                ? abs($op['quantity'])
                                : $op['quantity'];

                            $service->adjustStock($part->id, $qty, 'P4-TEST', $user->id);
                        }
                    } catch (ValidationException) {
                        // Rejection is expected for operations that would violate P4.
                        // The invariant check below will confirm stock is still ≥ 0.
                    }

                    // After every operation (accepted or rejected), verify P4.
                    $part->refresh();
                    $this->assertGreaterThanOrEqual(
                        0,
                        $part->current_stock,
                        "P4 invariant violated after {$op['type']} of {$op['quantity']} units. "
                        . "Stock is now {$part->current_stock}."
                    );
                }
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P4.4 — InventoryNonNegativeInvariant::check() always returns true after service ops
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: After any sequence of service-layer operations, the formal
     * invariant checker InventoryNonNegativeInvariant::check() MUST return
     * true for every part that was touched.
     *
     * Validates: Requirement 6 AC 6.7
     */
    public function invariant_checker_always_passes_after_service_operations(): void
    {
        $service   = app(InventoryService::class);
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        for ($i = 0; $i < 50; $i++) {
            $initialStock = Generators::randomNonNegativeInt(200);
            $part         = $this->makePart($user, $initialStock);

            // Apply a random mix of operations.
            $opCount = Generators::randomInt(1, 10);
            for ($j = 0; $j < $opCount; $j++) {
                $type = Generators::randomTransactionType();
                $qty  = Generators::randomPositiveInt(50);

                try {
                    if ($type === 'issue') {
                        $service->recordPartUsage($workOrder->id, $part->id, $qty, $user->id);
                    } elseif ($type === 'receipt') {
                        $service->adjustStock($part->id, $qty, 'RECEIPT', $user->id);
                    } else {
                        // adjustment: randomly positive or negative
                        $signedQty = Generators::randomBool() ? $qty : -$qty;
                        $service->adjustStock($part->id, $signedQty, 'ADJUST', $user->id);
                    }
                } catch (ValidationException) {
                    // Expected for operations that would violate P4.
                }
            }

            $part->refresh();

            $this->assertTrue(
                InventoryNonNegativeInvariant::check($part),
                "InventoryNonNegativeInvariant::check() returned false for part #{$part->id} "
                . "with stock {$part->current_stock} after {$opCount} operations."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P4.5 — Simulation model: InventoryNonNegativeInvariant::generateTransactionSequence()
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: The formal simulation model in InventoryNonNegativeInvariant
     * MUST produce a history where every entry has stock_after ≥ 0, regardless
     * of the input sequence.
     *
     * This tests the invariant class itself, confirming the model is correct
     * before relying on it in other tests.
     *
     * Validates: P4 invariant model correctness
     */
    public function simulation_model_never_produces_negative_stock(): void
    {
        $this->forAll(
            fn() => $this->randomSimulationInput(),
            function (array $input): void {
                $history = InventoryNonNegativeInvariant::generateTransactionSequence(
                    $input['initial_stock'],
                    $input['operations']
                );

                foreach ($history as $index => $entry) {
                    $this->assertGreaterThanOrEqual(
                        0,
                        $entry['stock_after'],
                        "Simulation step #{$index}: stock_after is {$entry['stock_after']} "
                        . "(below zero). Operation: " . json_encode($entry['operation'])
                    );
                }
            },
            200
        );
    }

    // -------------------------------------------------------------------------
    // P4.6 — Zero-quantity issues are rejected or treated as no-ops
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Attempting to issue zero units MUST either be rejected by
     * validation or treated as a no-op. In either case, the stock level MUST
     * remain unchanged.
     *
     * Validates: Requirement 6 AC 6.7
     */
    public function zero_quantity_issue_does_not_change_stock(): void
    {
        $service   = app(InventoryService::class);
        $user      = $this->makeUser();
        $workOrder = $this->makeWorkOrder($user);

        $initialStock = Generators::randomPositiveInt(100);
        $part         = $this->makePart($user, $initialStock);

        try {
            $service->recordPartUsage($workOrder->id, $part->id, 0, $user->id);
        } catch (ValidationException) {
            // Rejection is acceptable.
        }

        $part->refresh();
        $this->assertEquals(
            $initialStock,
            $part->current_stock,
            "Stock should be unchanged after a zero-quantity issue."
        );
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Create a User with the technician role.
     */
    private function makeUser(): User
    {
        return User::create([
            'name'      => 'Test User ' . Str::random(4),
            'email'     => Str::random(8) . '@p4-test.local',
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
            'part_number'         => 'P4-' . Str::random(8),
            'unit_of_measure'     => 'each',
            'minimum_stock_level' => 5,
            'current_stock'       => $initialStock,
            'is_active'           => true,
            'created_by'          => $user->id,
        ]);
    }

    /**
     * Create a WorkOrder in 'open' status for use in part usage tests.
     */
    private function makeWorkOrder(User $user): WorkOrder
    {
        $asset = Asset::create([
            'name'       => 'Test Asset ' . Str::random(4),
            'asset_code' => 'P4A-' . Str::random(6),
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
     * Generate a random transaction sequence for service-layer testing.
     *
     * Returns an array with:
     *   - initial_stock (int)
     *   - operations    (array of ['type' => string, 'quantity' => int])
     */
    private function randomTransactionSequence(): array
    {
        $initialStock = Generators::randomNonNegativeInt(200);
        $opCount      = Generators::randomInt(1, 15);
        $operations   = [];

        for ($i = 0; $i < $opCount; $i++) {
            $type = Generators::randomTransactionType();
            $qty  = Generators::randomPositiveInt(100);

            $operations[] = [
                'type'     => $type,
                'quantity' => $type === 'adjustment'
                    ? (Generators::randomBool() ? $qty : -$qty)
                    : $qty,
            ];
        }

        return [
            'initial_stock' => $initialStock,
            'operations'    => $operations,
        ];
    }

    /**
     * Generate a random input for the simulation model test.
     *
     * Returns an array with:
     *   - initial_stock (int, ≥ 0)
     *   - operations    (array of ['type' => string, 'quantity' => int])
     */
    private function randomSimulationInput(): array
    {
        $initialStock = Generators::randomNonNegativeInt(500);
        $opCount      = Generators::randomInt(1, 20);
        $operations   = [];

        for ($i = 0; $i < $opCount; $i++) {
            $type = Generators::randomTransactionType();
            $qty  = Generators::randomPositiveInt(200);

            $operations[] = [
                'type'     => $type,
                'quantity' => $type === 'adjustment'
                    ? (Generators::randomBool() ? $qty : -$qty)
                    : $qty,
            ];
        }

        return [
            'initial_stock' => $initialStock,
            'operations'    => $operations,
        ];
    }
}
