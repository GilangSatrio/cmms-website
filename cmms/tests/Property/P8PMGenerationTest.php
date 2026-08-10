<?php

namespace Tests\Property;

use App\Console\Commands\GeneratePMWorkOrders;
use App\Models\Asset;
use App\Models\PMSchedule;
use App\Models\User;
use App\Models\WorkOrder;
use App\Services\PMScheduleService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * P8 — PM Schedule Generation Invariant
 *
 * Property: When the PM work order generator runs for a schedule whose
 * next_due_date ≤ today, it MUST:
 *   1. Create EXACTLY ONE new work order for that schedule.
 *   2. Advance next_due_date by the correct interval for the schedule's
 *      frequency type.
 *   3. Set last_generated_at to the current timestamp.
 *
 * Formally:
 *   ∀ schedule S with S.is_active = true ∧ S.next_due_date ≤ today:
 *     after generate():
 *       count(WorkOrders where pm_schedule_id = S.id) = count_before + 1
 *       ∧ S.next_due_date = calculateNextDue(S.frequency_type, S.frequency_days, S.next_due_date_before)
 *       ∧ S.last_generated_at ≈ now()
 *
 * The 6 frequency types and their expected advances:
 *   daily     → +1 day
 *   weekly    → +7 days
 *   monthly   → +1 month
 *   quarterly → +3 months
 *   annually  → +1 year
 *   custom    → +frequency_days days
 *
 * Validates: Requirement 5 AC 5.2 (auto-generate WO on trigger date);
 * also referenced in task 8.8.
 */
class P8PMGenerationTest extends PropertyTestCase
{
    use RefreshDatabase;

    /**
     * All 6 frequency types and their expected Carbon advance methods.
     */
    private const FREQUENCY_CASES = [
        ['type' => 'daily',     'days' => null, 'label' => '+1 day'],
        ['type' => 'weekly',    'days' => null, 'label' => '+7 days'],
        ['type' => 'monthly',   'days' => null, 'label' => '+1 month'],
        ['type' => 'quarterly', 'days' => null, 'label' => '+3 months'],
        ['type' => 'annually',  'days' => null, 'label' => '+1 year'],
        ['type' => 'custom',    'days' => 14,   'label' => '+14 days (custom)'],
        ['type' => 'custom',    'days' => 30,   'label' => '+30 days (custom)'],
        ['type' => 'custom',    'days' => 90,   'label' => '+90 days (custom)'],
    ];

    // -------------------------------------------------------------------------
    // P8.1 — calculateNextDue() advances correctly for all 6 frequency types
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: PMScheduleService::calculateNextDue() MUST return the correct
     * next date for every frequency type, for any valid starting date.
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function calculate_next_due_advances_correctly_for_all_frequency_types(): void
    {
        $service = app(PMScheduleService::class);

        $this->forAll(
            fn() => Generators::randomDate('2020-01-01', '2028-12-31'),
            function (string $currentDue) use ($service): void {
                $date = Carbon::parse($currentDue);

                foreach (self::FREQUENCY_CASES as $case) {
                    $result = $service->calculateNextDue(
                        $case['type'],
                        $case['days'],
                        $currentDue
                    );

                    $expected = $this->expectedNextDue($date->copy(), $case['type'], $case['days']);

                    $this->assertEquals(
                        $expected,
                        $result,
                        "calculateNextDue('{$case['type']}', {$case['days']}, '{$currentDue}') "
                        . "should return '{$expected}' ({$case['label']}), got '{$result}'."
                    );
                }
            },
            200
        );
    }

    // -------------------------------------------------------------------------
    // P8.2 — Generator creates exactly one work order per due schedule
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Running GeneratePMWorkOrders MUST create exactly one work order
     * for each active schedule with next_due_date ≤ today.
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function generator_creates_exactly_one_work_order_per_due_schedule(): void
    {
        $admin = $this->makeUser('administrator');

        foreach (self::FREQUENCY_CASES as $case) {
            // Create a schedule due today.
            $schedule = $this->makeSchedule($admin, $case['type'], $case['days'], today()->toDateString());

            $woBefore = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

            $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

            $woAfter = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

            $this->assertEquals(
                $woBefore + 1,
                $woAfter,
                "Frequency '{$case['type']}' ({$case['label']}): expected exactly 1 new work order, "
                . "but count went from {$woBefore} to {$woAfter}."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P8.3 — Generator advances next_due_date correctly for all frequency types
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: After GeneratePMWorkOrders runs, each schedule's next_due_date
     * MUST be advanced by the correct interval for its frequency type.
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function generator_advances_next_due_date_correctly_for_all_frequency_types(): void
    {
        $admin = $this->makeUser('administrator');

        foreach (self::FREQUENCY_CASES as $case) {
            $dueDateBefore = today()->toDateString();
            $schedule      = $this->makeSchedule($admin, $case['type'], $case['days'], $dueDateBefore);

            $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

            $schedule->refresh();

            $expectedNextDue = $this->expectedNextDue(
                Carbon::parse($dueDateBefore),
                $case['type'],
                $case['days']
            );

            $this->assertEquals(
                $expectedNextDue,
                $schedule->next_due_date->toDateString(),
                "Frequency '{$case['type']}' ({$case['label']}): next_due_date should be "
                . "'{$expectedNextDue}', got '{$schedule->next_due_date->toDateString()}'."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P8.4 — Generator sets last_generated_at on each run
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: After GeneratePMWorkOrders runs, each processed schedule's
     * last_generated_at MUST be set to a timestamp within the last 60 seconds.
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function generator_sets_last_generated_at_on_each_run(): void
    {
        $admin    = $this->makeUser('administrator');
        $schedule = $this->makeSchedule($admin, 'daily', null, today()->toDateString());

        $this->assertNull(
            $schedule->last_generated_at,
            "last_generated_at should be null before the first run."
        );

        $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

        $schedule->refresh();

        $this->assertNotNull(
            $schedule->last_generated_at,
            "last_generated_at should be set after the generator runs."
        );

        $this->assertLessThanOrEqual(
            60,
            now()->diffInSeconds($schedule->last_generated_at),
            "last_generated_at should be within 60 seconds of now."
        );
    }

    // -------------------------------------------------------------------------
    // P8.5 — Generator does not create work orders for future schedules
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: GeneratePMWorkOrders MUST NOT create work orders for schedules
     * whose next_due_date is in the future (> today).
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function generator_does_not_create_work_orders_for_future_schedules(): void
    {
        $admin = $this->makeUser('administrator');

        // Create a schedule due tomorrow.
        $schedule = $this->makeSchedule($admin, 'daily', null, today()->addDay()->toDateString());

        $woBefore = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

        $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

        $woAfter = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

        $this->assertEquals(
            $woBefore,
            $woAfter,
            "Generator should NOT create a work order for a schedule due tomorrow."
        );

        // next_due_date should be unchanged.
        $schedule->refresh();
        $this->assertEquals(
            today()->addDay()->toDateString(),
            $schedule->next_due_date->toDateString(),
            "next_due_date should be unchanged for a future schedule."
        );
    }

    // -------------------------------------------------------------------------
    // P8.6 — Generator does not create work orders for inactive schedules
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: GeneratePMWorkOrders MUST NOT create work orders for schedules
     * that are inactive (is_active = false), even if their next_due_date ≤ today.
     *
     * Validates: Requirement 5 AC 5.5
     */
    public function generator_does_not_create_work_orders_for_inactive_schedules(): void
    {
        $admin = $this->makeUser('administrator');

        // Create an inactive schedule due today.
        $schedule = $this->makeSchedule($admin, 'daily', null, today()->toDateString(), false);

        $woBefore = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

        $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

        $woAfter = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

        $this->assertEquals(
            $woBefore,
            $woAfter,
            "Generator should NOT create a work order for an inactive schedule."
        );
    }

    // -------------------------------------------------------------------------
    // P8.7 — Running generator twice does not double-create work orders
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Running GeneratePMWorkOrders twice in a row MUST NOT create
     * two work orders for the same schedule. After the first run, next_due_date
     * is advanced to the future, so the second run should skip the schedule.
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function running_generator_twice_does_not_double_create_work_orders(): void
    {
        $admin    = $this->makeUser('administrator');
        $schedule = $this->makeSchedule($admin, 'monthly', null, today()->toDateString());

        // First run.
        $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

        $woAfterFirst = WorkOrder::where('pm_schedule_id', $schedule->id)->count();
        $this->assertEquals(1, $woAfterFirst, "First run should create exactly 1 work order.");

        // Second run — next_due_date is now in the future, so no new WO.
        $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

        $woAfterSecond = WorkOrder::where('pm_schedule_id', $schedule->id)->count();
        $this->assertEquals(
            1,
            $woAfterSecond,
            "Second run should NOT create another work order (next_due_date is in the future)."
        );
    }

    // -------------------------------------------------------------------------
    // P8.8 — Generative: random due dates in the past always trigger generation
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: For any schedule with next_due_date in the past (≤ today),
     * the generator MUST create exactly one work order per run.
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function past_due_schedules_always_trigger_generation(): void
    {
        $admin = $this->makeUser('administrator');

        $this->forAll(
            fn() => Generators::randomDate('2020-01-01', today()->toDateString()),
            function (string $pastDate) use ($admin): void {
                $schedule = $this->makeSchedule($admin, 'daily', null, $pastDate);

                $woBefore = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

                $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

                $woAfter = WorkOrder::where('pm_schedule_id', $schedule->id)->count();

                $this->assertEquals(
                    $woBefore + 1,
                    $woAfter,
                    "Schedule with past due date '{$pastDate}' should generate exactly 1 WO."
                );

                // Clean up for the next iteration.
                WorkOrder::where('pm_schedule_id', $schedule->id)->delete();
                $schedule->delete();
            },
            20
        );
    }

    // -------------------------------------------------------------------------
    // P8.9 — Generated work order has correct attributes
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: The work order created by the generator MUST have:
     *   - type = 'preventive'
     *   - status = 'open'
     *   - asset_id matching the schedule's asset_id
     *   - assigned_to matching the schedule's assigned_to
     *   - pm_schedule_id matching the schedule's id
     *   - due_date matching the schedule's original next_due_date
     *
     * Validates: Requirement 5 AC 5.2
     */
    public function generated_work_order_has_correct_attributes(): void
    {
        $admin    = $this->makeUser('administrator');
        $dueDateBefore = today()->toDateString();
        $schedule = $this->makeSchedule($admin, 'weekly', null, $dueDateBefore);

        $this->artisan('cmms:generate-pm-work-orders')->assertSuccessful();

        $workOrder = WorkOrder::where('pm_schedule_id', $schedule->id)->latest()->first();

        $this->assertNotNull($workOrder, "A work order should have been created.");
        $this->assertEquals('preventive', $workOrder->type,        "WO type must be 'preventive'.");
        $this->assertEquals('open',       $workOrder->status,      "WO status must be 'open'.");
        $this->assertEquals($schedule->asset_id,    $workOrder->asset_id,    "WO asset_id must match schedule.");
        $this->assertEquals($schedule->assigned_to, $workOrder->assigned_to, "WO assigned_to must match schedule.");
        $this->assertEquals($schedule->id,          $workOrder->pm_schedule_id, "WO pm_schedule_id must match schedule.");
        $this->assertEquals($dueDateBefore,         $workOrder->due_date->toDateString(), "WO due_date must match original next_due_date.");
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Compute the expected next due date for a given frequency type and starting date.
     */
    private function expectedNextDue(Carbon $date, string $frequencyType, ?int $frequencyDays): string
    {
        return match ($frequencyType) {
            'daily'     => $date->addDay()->toDateString(),
            'weekly'    => $date->addWeek()->toDateString(),
            'monthly'   => $date->addMonth()->toDateString(),
            'quarterly' => $date->addMonths(3)->toDateString(),
            'annually'  => $date->addYear()->toDateString(),
            'custom'    => $date->addDays((int) $frequencyDays)->toDateString(),
            default     => $date->addDay()->toDateString(),
        };
    }

    /**
     * Create a User with the given role.
     */
    private function makeUser(string $role = 'administrator'): User
    {
        return User::create([
            'name'      => 'Test User ' . Str::random(4),
            'email'     => Str::random(8) . '@p8-test.local',
            'password'  => bcrypt('password'),
            'role'      => $role,
            'is_active' => true,
        ]);
    }

    /**
     * Create a PM schedule with the given frequency type and next_due_date.
     */
    private function makeSchedule(
        User $user,
        string $frequencyType,
        ?int $frequencyDays,
        string $nextDueDate,
        bool $isActive = true
    ): PMSchedule {
        $asset = Asset::create([
            'name'       => 'PM Asset ' . Str::random(4),
            'asset_code' => 'PM-' . Str::random(6),
            'category'   => 'Equipment',
            'location'   => 'Floor',
            'status'     => 'active',
            'created_by' => $user->id,
        ]);

        return PMSchedule::create([
            'name'             => 'Test PM ' . Str::random(4),
            'asset_id'         => $asset->id,
            'frequency_type'   => $frequencyType,
            'frequency_days'   => $frequencyDays,
            'task_description' => 'Routine inspection',
            'assigned_to'      => $user->id,
            'next_due_date'    => $nextDueDate,
            'is_active'        => $isActive,
            'created_by'       => $user->id,
        ]);
    }
}
