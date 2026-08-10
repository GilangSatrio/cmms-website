<?php

namespace Tests\Feature;

use App\Models\Asset;
use App\Models\Part;
use App\Models\PMSchedule;
use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * DashboardPerformanceTest
 *
 * Validates Requirement 15.1 and 7.2: the dashboard KPI endpoint must respond
 * in under 3 seconds even with a large dataset.
 *
 * SQLite in-memory is used for CI (configured in phpunit.xml). Because SQLite
 * is significantly slower than MySQL for bulk inserts and COUNT queries, the
 * test dataset is capped at 500 work orders. The 3-second SLA is still
 * verified — if the implementation has an N+1 query or a full table scan the
 * test will catch it even at this scale.
 *
 * For a production-representative benchmark against 50,000 rows, run the
 * PerformanceTestSeeder against a real MySQL database and use the manual
 * benchmarking instructions in tests/dashboard_performance_verification.md.
 *
 * Validates: Requirements 15.1, 7.2
 */
class DashboardPerformanceTest extends TestCase
{
    use RefreshDatabase;

    /** Number of work orders to seed for the performance test. */
    private const WORK_ORDER_COUNT = 500;

    /** Maximum acceptable response time in seconds (SLA). */
    private const MAX_RESPONSE_TIME_SECONDS = 3.0;

    private User $admin;
    private array $assetIds = [];

    // -------------------------------------------------------------------------
    // Setup
    // -------------------------------------------------------------------------

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::create([
            'name'      => 'Perf Admin',
            'email'     => 'perf-admin@example.com',
            'password'  => Hash::make('password'),
            'role'      => 'administrator',
            'is_active' => true,
        ]);

        $this->seedAssets();
        $this->seedParts();
        $this->seedPmSchedules();
        $this->seedWorkOrders();
    }

    // -------------------------------------------------------------------------
    // Tests
    // -------------------------------------------------------------------------

    /**
     * The KPI endpoint must respond in under 3 seconds on the first (uncached)
     * call with a dataset of 500 work orders.
     *
     * Validates: Requirements 15.1, 7.2
     */
    public function test_kpi_endpoint_responds_within_sla_on_first_call(): void
    {
        // Ensure cache is empty so we measure the real query time.
        Cache::flush();

        $start    = microtime(true);
        $response = $this->actingAs($this->admin)->getJson('/api/v1/dashboard/kpis');
        $elapsed  = microtime(true) - $start;

        $response->assertStatus(200);

        $this->assertLessThan(
            self::MAX_RESPONSE_TIME_SECONDS,
            $elapsed,
            sprintf(
                'KPI endpoint took %.3f s on first call (SLA: %.1f s). '
                . 'Check for missing indexes or N+1 queries.',
                $elapsed,
                self::MAX_RESPONSE_TIME_SECONDS
            )
        );
    }

    /**
     * The second (cached) call must be faster than the first call.
     *
     * Validates: Requirements 15.1, 7.2
     */
    public function test_cached_kpi_call_is_faster_than_first_call(): void
    {
        Cache::flush();

        // First call — populates the cache.
        $start1   = microtime(true);
        $this->actingAs($this->admin)->getJson('/api/v1/dashboard/kpis');
        $elapsed1 = microtime(true) - $start1;

        // Second call — should be served from cache.
        $start2   = microtime(true);
        $response = $this->actingAs($this->admin)->getJson('/api/v1/dashboard/kpis');
        $elapsed2 = microtime(true) - $start2;

        $response->assertStatus(200);

        $this->assertLessThan(
            $elapsed1,
            $elapsed2,
            sprintf(
                'Cached call (%.4f s) was not faster than the first call (%.4f s). '
                . 'Verify that Cache::remember() is working correctly.',
                $elapsed2,
                $elapsed1
            )
        );
    }

    /**
     * The KPI response must contain all five expected keys with integer values.
     *
     * Validates: Requirements 15.1, 7.2
     */
    public function test_kpi_response_structure_is_correct(): void
    {
        $response = $this->actingAs($this->admin)->getJson('/api/v1/dashboard/kpis');

        $response->assertStatus(200)
            ->assertJsonStructure([
                'open_work_orders',
                'overdue_work_orders',
                'completed_this_month',
                'active_pm_schedules',
                'low_stock_parts',
            ]);

        $data = $response->json();

        foreach (['open_work_orders', 'overdue_work_orders', 'completed_this_month', 'active_pm_schedules', 'low_stock_parts'] as $key) {
            $this->assertIsInt($data[$key], "KPI '{$key}' must be an integer.");
            $this->assertGreaterThanOrEqual(0, $data[$key], "KPI '{$key}' must be non-negative.");
        }
    }

    /**
     * KPI values must reflect the actual data in the database.
     *
     * Validates: Requirements 15.1, 7.2
     */
    public function test_kpi_values_match_database_counts(): void
    {
        Cache::flush();

        $response = $this->actingAs($this->admin)->getJson('/api/v1/dashboard/kpis');
        $response->assertStatus(200);

        $data = $response->json();

        // open_work_orders: status NOT IN ('completed', 'closed')
        $expectedOpen = WorkOrder::whereNotIn('status', ['completed', 'closed'])->count();
        $this->assertEquals($expectedOpen, $data['open_work_orders'], 'open_work_orders count mismatch');

        // overdue_work_orders: is_overdue = 1 AND status NOT IN ('completed', 'closed')
        $expectedOverdue = WorkOrder::where('is_overdue', true)
            ->whereNotIn('status', ['completed', 'closed'])
            ->count();
        $this->assertEquals($expectedOverdue, $data['overdue_work_orders'], 'overdue_work_orders count mismatch');

        // completed_this_month: status = 'completed' AND completed_at in current month
        $expectedCompleted = WorkOrder::where('status', 'completed')
            ->whereYear('completed_at', now()->year)
            ->whereMonth('completed_at', now()->month)
            ->count();
        $this->assertEquals($expectedCompleted, $data['completed_this_month'], 'completed_this_month count mismatch');

        // active_pm_schedules: is_active = 1
        $expectedPm = PMSchedule::where('is_active', true)->count();
        $this->assertEquals($expectedPm, $data['active_pm_schedules'], 'active_pm_schedules count mismatch');

        // low_stock_parts: is_active = 1 AND current_stock <= minimum_stock_level
        $expectedLowStock = Part::where('is_active', true)
            ->whereColumn('current_stock', '<=', 'minimum_stock_level')
            ->count();
        $this->assertEquals($expectedLowStock, $data['low_stock_parts'], 'low_stock_parts count mismatch');
    }

    /**
     * The KPI endpoint executes exactly 5 database queries (one per KPI) on
     * the first (uncached) call. This guards against N+1 regressions.
     *
     * Validates: Requirements 15.1, 7.2
     */
    public function test_kpi_endpoint_executes_at_most_five_queries_on_first_call(): void
    {
        Cache::flush();
        DB::enableQueryLog();

        $this->actingAs($this->admin)->getJson('/api/v1/dashboard/kpis');

        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        // Filter to only the KPI COUNT queries (exclude auth/session queries).
        $kpiQueries = array_filter($queries, function (array $q) {
            return stripos($q['query'], 'count(*)') !== false
                || stripos($q['query'], 'count(`') !== false;
        });

        $this->assertLessThanOrEqual(
            5,
            count($kpiQueries),
            sprintf(
                'Expected at most 5 COUNT queries for KPIs, got %d. Queries: %s',
                count($kpiQueries),
                json_encode(array_column($kpiQueries, 'query'), JSON_PRETTY_PRINT)
            )
        );
    }

    // -------------------------------------------------------------------------
    // Dataset helpers
    // -------------------------------------------------------------------------

    private function seedAssets(): void
    {
        $now  = now()->toDateTimeString();
        $rows = [];

        for ($i = 1; $i <= 10; $i++) {
            $rows[] = [
                'name'       => "Perf Asset {$i}",
                'asset_code' => "PERF-ASSET-{$i}",
                'category'   => 'Equipment',
                'location'   => 'Building A',
                'status'     => 'active',
                'created_by' => $this->admin->id,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        DB::table('assets')->insert($rows);
        $this->assetIds = DB::table('assets')->pluck('id')->all();
    }

    private function seedParts(): void
    {
        $now  = now()->toDateTimeString();
        $rows = [];

        for ($i = 1; $i <= 20; $i++) {
            // Every 3rd part is low-stock.
            $minStock     = 10;
            $currentStock = ($i % 3 === 0) ? random_int(0, $minStock) : random_int($minStock + 1, 50);

            $rows[] = [
                'name'                => "Perf Part {$i}",
                'part_number'         => "PERF-PART-{$i}",
                'unit_of_measure'     => 'each',
                'minimum_stock_level' => $minStock,
                'current_stock'       => $currentStock,
                'is_active'           => true,
                'created_by'          => $this->admin->id,
                'created_at'          => $now,
                'updated_at'          => $now,
            ];
        }

        DB::table('parts')->insert($rows);
    }

    private function seedPmSchedules(): void
    {
        $now  = now()->toDateTimeString();
        $rows = [];

        for ($i = 1; $i <= 10; $i++) {
            $rows[] = [
                'name'             => "Perf PM {$i}",
                'asset_id'         => $this->assetIds[$i % count($this->assetIds)],
                'frequency_type'   => 'monthly',
                'frequency_days'   => null,
                'task_description' => "Routine PM task {$i}",
                'assigned_to'      => $this->admin->id,
                'next_due_date'    => now()->addDays($i * 3)->toDateString(),
                'is_active'        => true,
                'created_by'       => $this->admin->id,
                'created_at'       => $now,
                'updated_at'       => $now,
            ];
        }

        DB::table('pm_schedules')->insert($rows);
    }

    private function seedWorkOrders(): void
    {
        $statuses   = ['open', 'in_progress', 'pending_parts', 'completed', 'closed'];
        $priorities = ['low', 'medium', 'high', 'critical'];
        $types      = ['corrective', 'preventive', 'inspection'];
        $now        = now()->toDateTimeString();
        $assetCount = count($this->assetIds);

        $chunkSize = 100;
        $inserted  = 0;

        while ($inserted < self::WORK_ORDER_COUNT) {
            $rows      = [];
            $batchSize = min($chunkSize, self::WORK_ORDER_COUNT - $inserted);

            for ($j = 0; $j < $batchSize; $j++) {
                $idx       = $inserted + $j;
                $status    = $statuses[$idx % count($statuses)];
                $isOverdue = ($status !== 'completed' && $status !== 'closed') && ($idx % 7 === 0);

                // completed_at only for completed/closed rows, within the current month.
                $completedAt = null;
                if ($status === 'completed' || $status === 'closed') {
                    $completedAt = now()
                        ->startOfMonth()
                        ->addDays($idx % max(1, (int) now()->day))
                        ->toDateTimeString();
                }

                $rows[] = [
                    'title'        => "Perf WO {$idx}",
                    'asset_id'     => $this->assetIds[$idx % $assetCount],
                    'priority'     => $priorities[$idx % count($priorities)],
                    'type'         => $types[$idx % count($types)],
                    'status'       => $status,
                    'assigned_to'  => $this->admin->id,
                    'created_by'   => $this->admin->id,
                    'due_date'     => now()->subDays($idx % 30)->toDateString(),
                    'is_overdue'   => $isOverdue ? 1 : 0,
                    'completed_at' => $completedAt,
                    'created_at'   => $now,
                    'updated_at'   => $now,
                ];
            }

            DB::table('work_orders')->insert($rows);
            $inserted += $batchSize;
        }
    }
}
