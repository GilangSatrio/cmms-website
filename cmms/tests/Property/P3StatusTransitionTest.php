<?php

namespace Tests\Property;

use App\Models\Asset;
use App\Models\User;
use App\Models\WorkOrder;
use App\Services\WorkOrderService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * P3 — Work Order Status Transition Invariant
 *
 * Property: A work order status transition from state S₁ to state S₂ MUST
 * succeed if and only if (S₁, S₂) is in the allowed transition set. All
 * other (S₁, S₂) pairs MUST be rejected with a ValidationException.
 *
 * The 7 allowed transitions (from design.md and WorkOrderService):
 *   1. open          → in_progress
 *   2. open          → pending_parts
 *   3. in_progress   → pending_parts
 *   4. in_progress   → completed
 *   5. pending_parts → in_progress
 *   6. pending_parts → completed
 *   7. completed     → closed
 *
 * Formally:
 *   ∀ (from, to) ∈ Status × Status:
 *     (from, to) ∈ ALLOWED_TRANSITIONS ↔ updateStatus(from, to) succeeds
 *
 * Validates: Requirement 4 AC 4.3 (status transitions);
 * also referenced in task 7.3 (ValidateStatusTransition logic).
 */
class P3StatusTransitionTest extends PropertyTestCase
{
    use RefreshDatabase;

    /**
     * All valid work order statuses.
     */
    private const STATUSES = ['open', 'in_progress', 'pending_parts', 'completed', 'closed'];

    /**
     * The 7 allowed (from → to) transitions.
     * This mirrors WorkOrderService::ALLOWED_TRANSITIONS exactly.
     */
    private const ALLOWED_TRANSITIONS = [
        ['open',          'in_progress'],
        ['open',          'pending_parts'],
        ['in_progress',   'pending_parts'],
        ['in_progress',   'completed'],
        ['pending_parts', 'in_progress'],
        ['pending_parts', 'completed'],
        ['completed',     'closed'],
    ];

    // -------------------------------------------------------------------------
    // P3.1 — All 7 allowed transitions succeed
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every one of the 7 allowed transitions MUST succeed when the
     * work order is in the correct starting state and all required fields are
     * provided (labor hours + completion note for 'completed').
     *
     * Validates: Requirement 4 AC 4.3
     */
    public function all_allowed_transitions_succeed(): void
    {
        $service = app(WorkOrderService::class);
        $user    = $this->makeUser('supervisor');

        foreach (self::ALLOWED_TRANSITIONS as [$from, $to]) {
            $workOrder = $this->makeWorkOrderInStatus($from, $user);

            $extra = [];
            if ($to === 'completed') {
                $extra = [
                    'actual_labor_hours' => 2.5,
                    'completion_note'    => 'Work completed successfully.',
                ];
            }

            try {
                $updated = $service->updateStatus($workOrder->id, $to, $user->id, $extra);

                $this->assertEquals(
                    $to,
                    $updated->status,
                    "Allowed transition [{$from} → {$to}] should succeed and set status to '{$to}', "
                    . "but status is '{$updated->status}'."
                );
            } catch (ValidationException $e) {
                $this->fail(
                    "Allowed transition [{$from} → {$to}] threw a ValidationException "
                    . "but should have succeeded. Error: " . json_encode($e->errors())
                );
            }
        }
    }

    // -------------------------------------------------------------------------
    // P3.2 — All disallowed transitions are rejected
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every (from, to) pair NOT in the allowed set MUST be rejected
     * with a ValidationException. No disallowed transition may silently succeed.
     *
     * Validates: Requirement 4 AC 4.3
     */
    public function all_disallowed_transitions_are_rejected(): void
    {
        $service = app(WorkOrderService::class);
        $user    = $this->makeUser('supervisor');

        $allowedSet = array_map(
            fn($pair) => $pair[0] . '→' . $pair[1],
            self::ALLOWED_TRANSITIONS
        );

        foreach (self::STATUSES as $from) {
            foreach (self::STATUSES as $to) {
                $key = $from . '→' . $to;

                if (in_array($key, $allowedSet, true)) {
                    // Skip allowed transitions — tested in P3.1.
                    continue;
                }

                $workOrder = $this->makeWorkOrderInStatus($from, $user);

                $extra = [];
                if ($to === 'completed') {
                    // Provide required fields even for disallowed transitions so the
                    // test isolates the transition guard, not the completion guard.
                    $extra = [
                        'actual_labor_hours' => 1.0,
                        'completion_note'    => 'Test note.',
                    ];
                }

                $threw = false;
                try {
                    $service->updateStatus($workOrder->id, $to, $user->id, $extra);
                } catch (ValidationException $e) {
                    $threw = true;
                    // Verify the error is about the status field.
                    $this->assertArrayHasKey(
                        'status',
                        $e->errors(),
                        "Disallowed transition [{$from} → {$to}] threw ValidationException "
                        . "but the error was not on the 'status' field. Errors: "
                        . json_encode($e->errors())
                    );
                }

                $this->assertTrue(
                    $threw,
                    "Disallowed transition [{$from} → {$to}] should have thrown a "
                    . "ValidationException but succeeded silently."
                );
            }
        }
    }

    // -------------------------------------------------------------------------
    // P3.3 — Completing a work order requires labor hours and completion note
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Transitioning to 'completed' MUST be rejected when
     * actual_labor_hours or completion_note is missing, even if the transition
     * is otherwise allowed (in_progress → completed, pending_parts → completed).
     *
     * Validates: Requirement 4 AC 4.7
     */
    public function completing_work_order_requires_labor_hours_and_note(): void
    {
        $service = app(WorkOrderService::class);
        $user    = $this->makeUser('supervisor');

        $completableStatuses = ['in_progress', 'pending_parts'];

        foreach ($completableStatuses as $from) {
            // Missing both fields.
            $wo = $this->makeWorkOrderInStatus($from, $user);
            $this->assertThrowsValidationException(
                fn() => $service->updateStatus($wo->id, 'completed', $user->id, []),
                "Transition [{$from} → completed] with no extra fields should fail."
            );

            // Missing completion_note only.
            $wo = $this->makeWorkOrderInStatus($from, $user);
            $this->assertThrowsValidationException(
                fn() => $service->updateStatus($wo->id, 'completed', $user->id, [
                    'actual_labor_hours' => 2.0,
                ]),
                "Transition [{$from} → completed] with missing completion_note should fail."
            );

            // Missing actual_labor_hours only.
            $wo = $this->makeWorkOrderInStatus($from, $user);
            $this->assertThrowsValidationException(
                fn() => $service->updateStatus($wo->id, 'completed', $user->id, [
                    'completion_note' => 'Done.',
                ]),
                "Transition [{$from} → completed] with missing labor hours should fail."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P3.4 — Generative: random (from, to) pairs respect the transition map
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: For 200 randomly generated (from, to) status pairs, the
     * outcome of updateStatus() MUST match the expected result derived from
     * the allowed transition map: success iff (from, to) is allowed.
     *
     * Validates: Requirement 4 AC 4.3
     */
    public function random_status_pairs_respect_transition_map(): void
    {
        $service = app(WorkOrderService::class);
        $user    = $this->makeUser('supervisor');

        $allowedSet = array_map(
            fn($pair) => $pair[0] . '→' . $pair[1],
            self::ALLOWED_TRANSITIONS
        );

        $this->forAll2(
            fn() => Generators::randomWorkOrderStatus(),
            fn() => Generators::randomWorkOrderStatus(),
            function (string $from, string $to) use ($service, $user, $allowedSet): void {
                $key       = $from . '→' . $to;
                $isAllowed = in_array($key, $allowedSet, true);

                $workOrder = $this->makeWorkOrderInStatus($from, $user);

                $extra = [];
                if ($to === 'completed') {
                    $extra = [
                        'actual_labor_hours' => 1.0,
                        'completion_note'    => 'Generative test completion.',
                    ];
                }

                $succeeded = false;
                try {
                    $service->updateStatus($workOrder->id, $to, $user->id, $extra);
                    $succeeded = true;
                } catch (ValidationException) {
                    $succeeded = false;
                }

                if ($isAllowed) {
                    $this->assertTrue(
                        $succeeded,
                        "Allowed transition [{$from} → {$to}] should succeed but was rejected."
                    );
                } else {
                    $this->assertFalse(
                        $succeeded,
                        "Disallowed transition [{$from} → {$to}] should be rejected but succeeded."
                    );
                }
            },
            200
        );
    }

    // -------------------------------------------------------------------------
    // P3.5 — Closed work orders cannot transition to any status
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: A work order in 'closed' status MUST reject ALL transition
     * attempts. 'closed' is a terminal state with no outgoing transitions.
     *
     * Validates: Requirement 4 AC 4.3
     */
    public function closed_work_orders_reject_all_transitions(): void
    {
        $service = app(WorkOrderService::class);
        $user    = $this->makeUser('supervisor');

        foreach (self::STATUSES as $to) {
            $workOrder = $this->makeWorkOrderInStatus('closed', $user);

            $extra = [];
            if ($to === 'completed') {
                $extra = ['actual_labor_hours' => 1.0, 'completion_note' => 'Test.'];
            }

            $this->assertThrowsValidationException(
                fn() => $service->updateStatus($workOrder->id, $to, $user->id, $extra),
                "Closed work order should reject transition to '{$to}'."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P3.6 — Status history is recorded for every successful transition
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every successful status transition MUST create a
     * WorkOrderHistory record capturing the old status, new status,
     * and the user who made the change.
     *
     * Validates: Requirement 4 AC 4.4
     */
    public function successful_transitions_create_history_records(): void
    {
        $service = app(WorkOrderService::class);
        $user    = $this->makeUser('supervisor');

        foreach (self::ALLOWED_TRANSITIONS as [$from, $to]) {
            $workOrder = $this->makeWorkOrderInStatus($from, $user);

            $extra = [];
            if ($to === 'completed') {
                $extra = ['actual_labor_hours' => 1.5, 'completion_note' => 'Done.'];
            }

            $service->updateStatus($workOrder->id, $to, $user->id, $extra);

            $this->assertDatabaseHas('work_order_histories', [
                'work_order_id' => $workOrder->id,
                'changed_by'    => $user->id,
                'old_status'    => $from,
                'new_status'    => $to,
            ]);
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Create a work order directly in the given status, bypassing the service
     * layer's transition validation. This allows testing transitions from any
     * starting state, including states that cannot be reached via normal flow.
     */
    private function makeWorkOrderInStatus(string $status, User $user): WorkOrder
    {
        $asset = Asset::create([
            'name'       => 'Test Asset ' . Str::random(4),
            'asset_code' => 'WO-' . Str::random(6),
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
            'status'      => $status,
            'assigned_to' => $user->id,
            'created_by'  => $user->id,
            'due_date'    => now()->addDays(7)->toDateString(),
        ]);
    }

    /**
     * Create a User with the given role.
     */
    private function makeUser(string $role = 'supervisor'): User
    {
        return User::create([
            'name'      => 'Test User ' . Str::random(4),
            'email'     => Str::random(8) . '@p3-test.local',
            'password'  => bcrypt('password'),
            'role'      => $role,
            'is_active' => true,
        ]);
    }

    /**
     * Assert that a callable throws a ValidationException.
     */
    private function assertThrowsValidationException(callable $fn, string $message = ''): void
    {
        $threw = false;
        try {
            $fn();
        } catch (ValidationException) {
            $threw = true;
        }

        $this->assertTrue($threw, $message ?: 'Expected a ValidationException to be thrown.');
    }
}
