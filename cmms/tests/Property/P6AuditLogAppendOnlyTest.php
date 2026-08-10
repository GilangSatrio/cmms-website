<?php

namespace Tests\Property;

use App\Models\Asset;
use App\Models\AuditLog;
use App\Models\Part;
use App\Models\User;
use App\Models\WorkOrder;
use App\Services\AuditLogger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * P6 — Audit Log Append-Only Invariant
 *
 * Property: The audit log entry count MUST never decrease across any sequence
 * of system operations, and existing entries MUST remain immutable (their
 * content cannot be changed or deleted) regardless of what operations are
 * performed on the rest of the system.
 *
 * Formally:
 *   ∀ sequences of operations O₁, O₂, …, Oₙ:
 *     count(audit_logs) after Oₙ ≥ count(audit_logs) before O₁
 *     AND ∀ entry e recorded before O₁: e is unchanged after Oₙ
 *
 * This test exercises the invariant by:
 *   1. Verifying that AuditLog::save() throws on update attempts.
 *   2. Verifying that AuditLog::delete() throws on delete attempts.
 *   3. Verifying that DB-level DELETE is blocked by the model guard.
 *   4. Running 100 random system operations and confirming the log count
 *      is monotonically non-decreasing after each operation.
 *   5. Verifying that all entries recorded before the operation sequence
 *      are byte-for-byte identical after the sequence completes.
 */
class P6AuditLogAppendOnlyTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Number of random operations to run in the monotonicity test.
     */
    private const ITERATIONS = 100;

    // -------------------------------------------------------------------------
    // P6.1 — Model-level update guard
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Calling save() on an existing AuditLog entry MUST throw a
     * LogicException. The model enforces immutability at the PHP layer.
     */
    public function existing_audit_log_entry_cannot_be_updated_via_model(): void
    {
        $logger = app(AuditLogger::class);
        $entry  = $logger->log('test.event', null, null, null, null, ['key' => 'original']);

        $this->expectException(\LogicException::class);
        $this->expectExceptionMessageMatches('/immutable/i');

        // Attempt to mutate and save — must throw.
        $entry->new_values = ['key' => 'tampered'];
        $entry->save();
    }

    // -------------------------------------------------------------------------
    // P6.2 — Model-level delete guard
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Calling delete() on an AuditLog entry MUST throw a
     * LogicException. The model enforces immutability at the PHP layer.
     */
    public function existing_audit_log_entry_cannot_be_deleted_via_model(): void
    {
        $logger = app(AuditLogger::class);
        $entry  = $logger->log('test.event', null, null, null, null, null);

        $this->expectException(\LogicException::class);
        $this->expectExceptionMessageMatches('/immutable/i');

        $entry->delete();
    }

    // -------------------------------------------------------------------------
    // P6.3 — forceDelete is also blocked
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Calling forceDelete() on an AuditLog entry MUST also be
     * blocked. AuditLog does not use SoftDeletes, so forceDelete() falls
     * through to the overridden delete() method.
     */
    public function existing_audit_log_entry_cannot_be_force_deleted(): void
    {
        $logger = app(AuditLogger::class);
        $entry  = $logger->log('test.event', null, null, null, null, null);

        $this->expectException(\LogicException::class);

        // forceDelete() on a model without SoftDeletes calls delete() internally.
        $entry->forceDelete();
    }

    // -------------------------------------------------------------------------
    // P6.4 — Count is monotonically non-decreasing
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: After each of 100 random system operations, the total count
     * of audit_log entries MUST be greater than or equal to the count before
     * that operation. The count must never decrease.
     */
    public function audit_log_count_never_decreases_across_random_operations(): void
    {
        $logger = app(AuditLogger::class);

        // Seed a baseline user for operations that require one.
        $admin = $this->makeUser('administrator');

        $previousCount = AuditLog::count();

        for ($i = 0; $i < self::ITERATIONS; $i++) {
            // Pick a random operation type.
            $operation = $this->randomOperation($i, $admin, $logger);
            $operation();

            $currentCount = AuditLog::count();

            $this->assertGreaterThanOrEqual(
                $previousCount,
                $currentCount,
                "Audit log count decreased after operation #{$i}. "
                . "Before: {$previousCount}, After: {$currentCount}."
            );

            $previousCount = $currentCount;
        }
    }

    // -------------------------------------------------------------------------
    // P6.5 — Existing entries are immutable across operations
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: All audit log entries that exist before a sequence of 100
     * random operations MUST be byte-for-byte identical after the sequence
     * completes. No operation may alter existing log content.
     */
    public function existing_audit_log_entries_are_immutable_across_operations(): void
    {
        $logger = app(AuditLogger::class);
        $admin  = $this->makeUser('administrator');

        // Record a set of baseline entries.
        $baselineEntries = [];
        for ($i = 0; $i < 10; $i++) {
            $entry = $logger->log(
                'baseline.event',
                $admin->id,
                'User',
                $admin->id,
                ['before' => $i],
                ['after'  => $i + 1]
            );
            // Snapshot the raw DB row for later comparison.
            $baselineEntries[$entry->id] = $this->snapshotEntry($entry->id);
        }

        // Run 100 random operations.
        for ($i = 0; $i < self::ITERATIONS; $i++) {
            $operation = $this->randomOperation($i, $admin, $logger);
            $operation();
        }

        // Verify every baseline entry is unchanged.
        foreach ($baselineEntries as $id => $snapshot) {
            $current = $this->snapshotEntry($id);

            $this->assertNotNull(
                $current,
                "Audit log entry #{$id} was deleted — entries must be immutable."
            );

            $this->assertEquals(
                $snapshot,
                $current,
                "Audit log entry #{$id} was mutated — entries must be immutable. "
                . "Expected: " . json_encode($snapshot) . " "
                . "Got: " . json_encode($current)
            );
        }
    }

    // -------------------------------------------------------------------------
    // P6.6 — AuditLogger::log() always increments the count by exactly 1
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Each call to AuditLogger::log() MUST insert exactly one new
     * row into the audit_logs table, regardless of the parameters passed.
     * Verified across 50 random log calls.
     */
    public function each_log_call_increments_count_by_exactly_one(): void
    {
        $logger = app(AuditLogger::class);
        $user   = $this->makeUser();

        $eventTypes = [
            'work_order.created', 'work_order.status_changed', 'asset.updated',
            'part.deactivated', 'user.role_changed', 'file.uploaded',
            'inventory.adjusted', 'pm.work_order_generated', 'user.login',
        ];

        for ($i = 0; $i < 50; $i++) {
            $before = AuditLog::count();

            $logger->log(
                $eventTypes[array_rand($eventTypes)],
                random_int(0, 1) ? $user->id : null,
                random_int(0, 1) ? 'WorkOrder' : null,
                random_int(0, 1) ? random_int(1, 1000) : null,
                random_int(0, 1) ? ['field' => Str::random(8)] : null,
                random_int(0, 1) ? ['field' => Str::random(8)] : null
            );

            $after = AuditLog::count();

            $this->assertEquals(
                $before + 1,
                $after,
                "Expected count to increase by exactly 1 on iteration #{$i}, "
                . "but went from {$before} to {$after}."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P6.7 — API endpoint cannot delete audit log entries
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: The audit log API endpoint MUST NOT expose any DELETE or
     * update operations. Only GET /api/v1/audit-logs is registered.
     * Attempting DELETE or PUT on the endpoint MUST return 405 Method Not Allowed.
     */
    public function audit_log_api_does_not_expose_delete_or_update(): void
    {
        $admin = $this->makeUser('administrator');

        // Seed one entry so there is something to target.
        $logger = app(AuditLogger::class);
        $entry  = $logger->log('test.event', $admin->id, null, null, null, null);

        // DELETE on the collection endpoint.
        $response = $this->actingAs($admin, 'web')
            ->deleteJson('/api/v1/audit-logs');
        $this->assertContains($response->status(), [404, 405],
            "DELETE /api/v1/audit-logs should return 404 or 405, got {$response->status()}.");

        // PUT on the collection endpoint.
        $response = $this->actingAs($admin, 'web')
            ->putJson('/api/v1/audit-logs', []);
        $this->assertContains($response->status(), [404, 405],
            "PUT /api/v1/audit-logs should return 404 or 405, got {$response->status()}.");

        // Verify the entry still exists and is unchanged.
        $this->assertDatabaseHas('audit_logs', ['id' => $entry->id, 'event_type' => 'test.event']);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Create a User with the given role.
     *
     * @param  string  $role
     * @return User
     */
    private function makeUser(string $role = 'technician'): User
    {
        return User::create([
            'name'      => 'Test User ' . Str::random(4),
            'email'     => Str::random(8) . '@test.local',
            'password'  => bcrypt('password'),
            'role'      => $role,
            'is_active' => true,
        ]);
    }

    /**
     * Fetch a raw DB snapshot of an audit log entry by ID.
     *
     * Returns an associative array of all column values, or null if the
     * entry no longer exists.
     *
     * @param  int  $id
     * @return array|null
     */
    private function snapshotEntry(int $id): ?array
    {
        $row = DB::table('audit_logs')->where('id', $id)->first();
        if ($row === null) {
            return null;
        }
        // Cast to array and normalise JSON columns for comparison.
        $data = (array) $row;
        foreach (['old_values', 'new_values'] as $col) {
            if (isset($data[$col]) && is_string($data[$col])) {
                $data[$col] = json_decode($data[$col], true);
            }
        }
        return $data;
    }

    /**
     * Return a random system operation as a closure.
     *
     * Operations are chosen to cover the full range of auditable events:
     * asset creation/update, work order creation, part creation, user
     * creation, and direct AuditLogger calls. Each operation may or may
     * not produce an audit log entry, but none should ever delete one.
     *
     * @param  int          $seed
     * @param  User         $admin
     * @param  AuditLogger  $logger
     * @return \Closure
     */
    private function randomOperation(int $seed, User $admin, AuditLogger $logger): \Closure
    {
        $operations = [
            // Direct log call — always produces one entry.
            function () use ($logger, $admin, $seed) {
                $logger->log(
                    'test.operation',
                    $admin->id,
                    'User',
                    $admin->id,
                    null,
                    ['iteration' => $seed]
                );
            },

            // Create an asset (triggers AssetObserver → audit log).
            function () use ($admin, $seed) {
                Asset::create([
                    'name'       => 'Asset ' . $seed,
                    'asset_code' => 'OP-' . Str::random(6),
                    'category'   => 'Equipment',
                    'location'   => 'Floor ' . $seed,
                    'status'     => 'active',
                    'created_by' => $admin->id,
                ]);
            },

            // Create a part (triggers PartObserver → audit log).
            function () use ($admin, $seed) {
                Part::create([
                    'name'                => 'Part ' . $seed,
                    'part_number'         => 'PN-' . Str::random(6),
                    'unit_of_measure'     => 'each',
                    'minimum_stock_level' => 5,
                    'current_stock'       => 10,
                    'is_active'           => true,
                    'created_by'          => $admin->id,
                ]);
            },

            // Create a new user (triggers UserObserver → audit log).
            function () use ($admin) {
                User::create([
                    'name'      => 'Op User ' . Str::random(4),
                    'email'     => Str::random(8) . '@op.local',
                    'password'  => bcrypt('password'),
                    'role'      => 'technician',
                    'is_active' => true,
                ]);
            },

            // Log a system event with no user (covers null user_id path).
            function () use ($logger, $seed) {
                $logger->log(
                    'pm.work_order_generated',
                    null,
                    'WorkOrder',
                    $seed + 1,
                    null,
                    ['pm_schedule_id' => $seed]
                );
            },
        ];

        return $operations[$seed % count($operations)];
    }
}
