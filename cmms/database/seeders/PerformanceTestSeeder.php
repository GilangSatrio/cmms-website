<?php

namespace Database\Seeders;

use App\Models\Asset;
use App\Models\Part;
use App\Models\PMSchedule;
use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/**
 * PerformanceTestSeeder
 *
 * Seeds a large dataset for performance benchmarking of the dashboard KPI
 * endpoint against Requirement 15.1 (< 3 s at 50,000 work orders) and
 * Requirement 7.2 (dashboard loads within 3 seconds).
 *
 * Dataset:
 *   - 5 users  (1 admin, 2 supervisors, 2 technicians)
 *   - 100 assets
 *   - 50 parts  (mix of low-stock and adequate-stock)
 *   - 20 PM schedules
 *   - 50,000 work orders  (chunked inserts of 1,000 rows each)
 *
 * Usage:
 *   php artisan db:seed --class=PerformanceTestSeeder
 *
 * WARNING: This seeder is intended for a dedicated performance / staging
 * database only. Do NOT run it against production.
 */
class PerformanceTestSeeder extends Seeder
{
    /** Number of work orders to insert. */
    private const WORK_ORDER_COUNT = 50_000;

    /** Rows per INSERT batch (balances memory vs. round-trips). */
    private const CHUNK_SIZE = 1_000;

    // -------------------------------------------------------------------------
    // Entry point
    // -------------------------------------------------------------------------

    public function run(): void
    {
        $this->command->info('PerformanceTestSeeder: starting…');

        DB::disableQueryLog();

        $users  = $this->seedUsers();
        $assets = $this->seedAssets($users['admin']);
        $this->seedParts($users['admin']);
        $this->seedPmSchedules($users, $assets);
        $this->seedWorkOrders($users, $assets);

        $this->command->info('PerformanceTestSeeder: done.');
    }

    // -------------------------------------------------------------------------
    // Users
    // -------------------------------------------------------------------------

    /**
     * @return array{admin: User, supervisors: User[], technicians: User[]}
     */
    private function seedUsers(): array
    {
        $this->command->info('  Seeding users…');

        $password = Hash::make('password');

        $admin = User::firstOrCreate(
            ['email' => 'perf-admin@cmms.local'],
            [
                'name'      => 'Perf Admin',
                'password'  => $password,
                'role'      => 'administrator',
                'is_active' => true,
            ]
        );

        $supervisors = [];
        for ($i = 1; $i <= 2; $i++) {
            $supervisors[] = User::firstOrCreate(
                ['email' => "perf-supervisor{$i}@cmms.local"],
                [
                    'name'      => "Perf Supervisor {$i}",
                    'password'  => $password,
                    'role'      => 'supervisor',
                    'is_active' => true,
                ]
            );
        }

        $technicians = [];
        for ($i = 1; $i <= 2; $i++) {
            $technicians[] = User::firstOrCreate(
                ['email' => "perf-technician{$i}@cmms.local"],
                [
                    'name'      => "Perf Technician {$i}",
                    'password'  => $password,
                    'role'      => 'technician',
                    'is_active' => true,
                ]
            );
        }

        return compact('admin', 'supervisors', 'technicians');
    }

    // -------------------------------------------------------------------------
    // Assets
    // -------------------------------------------------------------------------

    /**
     * @return Asset[]
     */
    private function seedAssets(User $createdBy): array
    {
        $this->command->info('  Seeding 100 assets…');

        $categories = ['Machinery', 'Electrical', 'HVAC', 'Plumbing', 'Safety'];
        $locations  = ['Building A', 'Building B', 'Plant Floor', 'Warehouse', 'Roof'];
        $statuses   = ['active', 'active', 'active', 'inactive', 'under_maintenance'];

        $assets = [];
        $rows   = [];
        $now    = now()->toDateTimeString();

        for ($i = 1; $i <= 100; $i++) {
            $rows[] = [
                'name'       => "Perf Asset {$i}",
                'asset_code' => sprintf('PERF-ASSET-%04d', $i),
                'category'   => $categories[($i - 1) % count($categories)],
                'location'   => $locations[($i - 1) % count($locations)],
                'status'     => $statuses[($i - 1) % count($statuses)],
                'created_by' => $createdBy->id,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        DB::table('assets')->insert($rows);

        // Reload as Eloquent models so we have IDs.
        return Asset::where('asset_code', 'like', 'PERF-ASSET-%')
            ->orderBy('id')
            ->get()
            ->all();
    }

    // -------------------------------------------------------------------------
    // Parts
    // -------------------------------------------------------------------------

    private function seedParts(User $createdBy): void
    {
        $this->command->info('  Seeding 50 parts…');

        $units = ['each', 'box', 'litre', 'kg', 'metre'];
        $rows  = [];
        $now   = now()->toDateTimeString();

        for ($i = 1; $i <= 50; $i++) {
            // Every 3rd part is low-stock (current_stock <= minimum_stock_level).
            $minStock     = 10;
            $currentStock = ($i % 3 === 0) ? random_int(0, $minStock) : random_int($minStock + 1, 100);

            $rows[] = [
                'name'                => "Perf Part {$i}",
                'part_number'         => sprintf('PERF-PART-%04d', $i),
                'unit_of_measure'     => $units[($i - 1) % count($units)],
                'minimum_stock_level' => $minStock,
                'current_stock'       => $currentStock,
                'is_active'           => true,
                'created_by'          => $createdBy->id,
                'created_at'          => $now,
                'updated_at'          => $now,
            ];
        }

        DB::table('parts')->insert($rows);
    }

    // -------------------------------------------------------------------------
    // PM Schedules
    // -------------------------------------------------------------------------

    /**
     * @param array{admin: User, supervisors: User[], technicians: User[]} $users
     * @param Asset[] $assets
     */
    private function seedPmSchedules(array $users, array $assets): void
    {
        $this->command->info('  Seeding 20 PM schedules…');

        $frequencyTypes = PMSchedule::FREQUENCY_TYPES;
        $rows           = [];
        $now            = now()->toDateTimeString();

        for ($i = 1; $i <= 20; $i++) {
            $frequencyType = $frequencyTypes[($i - 1) % count($frequencyTypes)];
            $rows[]        = [
                'name'             => "Perf PM Schedule {$i}",
                'asset_id'         => $assets[($i - 1) % count($assets)]->id,
                'frequency_type'   => $frequencyType,
                'frequency_days'   => $frequencyType === 'custom' ? 45 : null,
                'task_description' => "Routine maintenance task {$i} for performance testing.",
                'assigned_to'      => $users['technicians'][($i - 1) % count($users['technicians'])]->id,
                'next_due_date'    => now()->addDays(random_int(1, 90))->toDateString(),
                'is_active'        => true,
                'created_by'       => $users['admin']->id,
                'created_at'       => $now,
                'updated_at'       => $now,
            ];
        }

        DB::table('pm_schedules')->insert($rows);
    }

    // -------------------------------------------------------------------------
    // Work Orders (50,000 rows in 1,000-row chunks)
    // -------------------------------------------------------------------------

    /**
     * @param array{admin: User, supervisors: User[], technicians: User[]} $users
     * @param Asset[] $assets
     */
    private function seedWorkOrders(array $users, array $assets): void
    {
        $this->command->info('  Seeding ' . number_format(self::WORK_ORDER_COUNT) . ' work orders in chunks of ' . self::CHUNK_SIZE . '…');

        $statuses    = ['open', 'in_progress', 'pending_parts', 'completed', 'closed'];
        $priorities  = ['low', 'medium', 'high', 'critical'];
        $types       = ['corrective', 'preventive', 'inspection'];
        $allUserIds  = array_merge(
            [$users['admin']->id],
            array_map(fn (User $u) => $u->id, $users['supervisors']),
            array_map(fn (User $u) => $u->id, $users['technicians'])
        );
        $assetIds    = array_map(fn (Asset $a) => $a->id, $assets);
        $assetCount  = count($assetIds);
        $userCount   = count($allUserIds);
        $now         = now()->toDateTimeString();

        $chunks    = (int) ceil(self::WORK_ORDER_COUNT / self::CHUNK_SIZE);
        $inserted  = 0;

        for ($chunk = 0; $chunk < $chunks; $chunk++) {
            $rows       = [];
            $batchSize  = min(self::CHUNK_SIZE, self::WORK_ORDER_COUNT - $inserted);

            for ($j = 0; $j < $batchSize; $j++) {
                $idx        = $inserted + $j;
                $status     = $statuses[$idx % count($statuses)];
                $isOverdue  = ($status !== 'completed' && $status !== 'closed') && ($idx % 7 === 0);
                $dueDate    = now()->subDays(random_int(0, 365))->toDateString();

                // completed_at is only set for completed/closed work orders.
                $completedAt = null;
                if ($status === 'completed' || $status === 'closed') {
                    $completedAt = now()
                        ->startOfMonth()
                        ->addDays(random_int(0, (int) now()->day))
                        ->toDateTimeString();
                }

                $rows[] = [
                    'title'       => "Perf Work Order {$idx}",
                    'asset_id'    => $assetIds[$idx % $assetCount],
                    'priority'    => $priorities[$idx % count($priorities)],
                    'type'        => $types[$idx % count($types)],
                    'status'      => $status,
                    'assigned_to' => $allUserIds[$idx % $userCount],
                    'created_by'  => $allUserIds[$idx % $userCount],
                    'due_date'    => $dueDate,
                    'is_overdue'  => $isOverdue ? 1 : 0,
                    'completed_at' => $completedAt,
                    'created_at'  => $now,
                    'updated_at'  => $now,
                ];
            }

            DB::table('work_orders')->insert($rows);
            $inserted += $batchSize;

            if ($inserted % 10_000 === 0 || $inserted === self::WORK_ORDER_COUNT) {
                $this->command->info("    Inserted {$inserted} / " . self::WORK_ORDER_COUNT . ' work orders…');
            }
        }
    }
}
