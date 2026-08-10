<?php

namespace Tests\Property;

use App\Models\Asset;
use App\Models\Part;
use App\Models\User;
use App\Services\AssetService;
use App\Services\InventoryService;
use App\Services\UserService;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * P7 — Unique Constraint Invariant
 *
 * Property: For any set of concurrent or sequential insert attempts sharing
 * the same unique key (asset_code, part_number, or user email), EXACTLY ONE
 * insert MUST succeed and all subsequent attempts with the same key MUST be
 * rejected.
 *
 * Formally:
 *   ∀ key K, ∀ insert_attempts A₁, A₂, …, Aₙ where ∀i: key(Aᵢ) = K:
 *     count(succeeded(A₁, …, Aₙ)) = 1
 *
 * This invariant is enforced at two layers:
 *   1. Database level: UNIQUE constraints on asset_code, part_number, email.
 *   2. Service level: explicit uniqueness checks before INSERT.
 *
 * Validates: Requirement 16 AC 16.1 (unique constraints at DB level);
 * Requirement 3 AC 3.4 (asset_code uniqueness);
 * Requirement 6 AC 6.1 (part_number uniqueness);
 * Requirement 11 AC 11.5 (email uniqueness);
 * also referenced in task 6.7.
 */
class P7UniqueConstraintsTest extends PropertyTestCase
{
    use RefreshDatabase;

    // -------------------------------------------------------------------------
    // P7.1 — asset_code uniqueness: DB-level constraint
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Attempting to insert two Asset records with the same asset_code
     * MUST result in exactly one success and one failure. The DB-level UNIQUE
     * constraint must prevent the duplicate.
     *
     * Validates: Requirement 16 AC 16.1; Requirement 3 AC 3.4
     */
    public function asset_code_unique_constraint_allows_exactly_one_insert(): void
    {
        $user = $this->makeUser('supervisor');

        $this->forAll(
            fn() => 'ASSET-' . Generators::randomAlphanumeric(4, 8),
            function (string $assetCode) use ($user): void {
                $payload = [
                    'name'       => 'Test Asset',
                    'asset_code' => $assetCode,
                    'category'   => 'Equipment',
                    'location'   => 'Warehouse',
                    'status'     => 'active',
                    'created_by' => $user->id,
                ];

                // First insert must succeed.
                $firstSucceeded = false;
                try {
                    Asset::create($payload);
                    $firstSucceeded = true;
                } catch (QueryException) {
                    // Should not happen on the first insert.
                }

                $this->assertTrue(
                    $firstSucceeded,
                    "First insert with asset_code='{$assetCode}' should succeed."
                );

                // Second insert with the same code must fail.
                $secondSucceeded = false;
                try {
                    Asset::create($payload);
                    $secondSucceeded = true;
                } catch (QueryException) {
                    // Expected — duplicate key violation.
                }

                $this->assertFalse(
                    $secondSucceeded,
                    "Second insert with duplicate asset_code='{$assetCode}' should fail."
                );

                // Exactly one record with this code must exist.
                $count = Asset::where('asset_code', $assetCode)->count();
                $this->assertEquals(
                    1,
                    $count,
                    "Exactly 1 asset with asset_code='{$assetCode}' should exist, found {$count}."
                );

                // Clean up for the next iteration.
                Asset::where('asset_code', $assetCode)->delete();
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P7.2 — asset_code uniqueness: service-layer check
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: AssetService::create() MUST reject a duplicate asset_code with
     * a ValidationException before the DB constraint is even reached. The
     * service layer provides an early, user-friendly error.
     *
     * Validates: Requirement 3 AC 3.4
     */
    public function asset_service_rejects_duplicate_asset_code(): void
    {
        $service = app(AssetService::class);
        $user    = $this->makeUser('supervisor');

        $this->forAll(
            fn() => 'SVC-' . Generators::randomAlphanumeric(4, 8),
            function (string $assetCode) use ($service, $user): void {
                $payload = [
                    'name'     => 'Service Asset',
                    'asset_code' => $assetCode,
                    'category' => 'Equipment',
                    'location' => 'Floor',
                    'status'   => 'active',
                ];

                // First create must succeed.
                $service->create($payload, $user->id);

                // Second create with the same code must throw ValidationException.
                $threw = false;
                try {
                    $service->create($payload, $user->id);
                } catch (ValidationException $e) {
                    $threw = true;
                    $this->assertArrayHasKey(
                        'asset_code',
                        $e->errors(),
                        "ValidationException for duplicate asset_code should have 'asset_code' error key."
                    );
                } catch (QueryException) {
                    // DB constraint also acceptable — the invariant still holds.
                    $threw = true;
                }

                $this->assertTrue(
                    $threw,
                    "Service should reject duplicate asset_code='{$assetCode}'."
                );

                // Exactly one record must exist.
                $count = Asset::where('asset_code', $assetCode)->count();
                $this->assertEquals(
                    1,
                    $count,
                    "Exactly 1 asset with asset_code='{$assetCode}' should exist, found {$count}."
                );

                // Clean up.
                Asset::where('asset_code', $assetCode)->delete();
            },
            30
        );
    }

    // -------------------------------------------------------------------------
    // P7.3 — part_number uniqueness: DB-level constraint
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Attempting to insert two Part records with the same part_number
     * MUST result in exactly one success and one failure.
     *
     * Validates: Requirement 16 AC 16.1; Requirement 6 AC 6.1
     */
    public function part_number_unique_constraint_allows_exactly_one_insert(): void
    {
        $user = $this->makeUser('supervisor');

        $this->forAll(
            fn() => 'PN-' . Generators::randomAlphanumeric(4, 8),
            function (string $partNumber) use ($user): void {
                $payload = [
                    'name'                => 'Test Part',
                    'part_number'         => $partNumber,
                    'unit_of_measure'     => 'each',
                    'minimum_stock_level' => 5,
                    'current_stock'       => 10,
                    'is_active'           => true,
                    'created_by'          => $user->id,
                ];

                // First insert must succeed.
                $firstSucceeded = false;
                try {
                    Part::create($payload);
                    $firstSucceeded = true;
                } catch (QueryException) {
                    // Should not happen on the first insert.
                }

                $this->assertTrue(
                    $firstSucceeded,
                    "First insert with part_number='{$partNumber}' should succeed."
                );

                // Second insert must fail.
                $secondSucceeded = false;
                try {
                    Part::create($payload);
                    $secondSucceeded = true;
                } catch (QueryException) {
                    // Expected.
                }

                $this->assertFalse(
                    $secondSucceeded,
                    "Second insert with duplicate part_number='{$partNumber}' should fail."
                );

                $count = Part::where('part_number', $partNumber)->count();
                $this->assertEquals(
                    1,
                    $count,
                    "Exactly 1 part with part_number='{$partNumber}' should exist, found {$count}."
                );

                Part::where('part_number', $partNumber)->delete();
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P7.4 — part_number uniqueness: service-layer check
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: InventoryService::create() MUST reject a duplicate part_number
     * with a ValidationException or DB exception. Exactly one part with the
     * given part_number must exist after both attempts.
     *
     * Validates: Requirement 6 AC 6.1
     */
    public function inventory_service_rejects_duplicate_part_number(): void
    {
        $service = app(InventoryService::class);
        $user    = $this->makeUser('supervisor');

        $this->forAll(
            fn() => 'SPN-' . Generators::randomAlphanumeric(4, 8),
            function (string $partNumber) use ($service, $user): void {
                $payload = [
                    'name'                => 'Service Part',
                    'part_number'         => $partNumber,
                    'unit_of_measure'     => 'each',
                    'minimum_stock_level' => 5,
                    'current_stock'       => 10,
                ];

                // First create must succeed.
                $service->create($payload, $user->id);

                // Second create must fail.
                $threw = false;
                try {
                    $service->create($payload, $user->id);
                } catch (ValidationException | QueryException) {
                    $threw = true;
                }

                $this->assertTrue(
                    $threw,
                    "Service should reject duplicate part_number='{$partNumber}'."
                );

                $count = Part::where('part_number', $partNumber)->count();
                $this->assertEquals(
                    1,
                    $count,
                    "Exactly 1 part with part_number='{$partNumber}' should exist, found {$count}."
                );

                Part::where('part_number', $partNumber)->delete();
            },
            30
        );
    }

    // -------------------------------------------------------------------------
    // P7.5 — email uniqueness: DB-level constraint
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Attempting to insert two User records with the same email
     * MUST result in exactly one success and one failure.
     *
     * Validates: Requirement 16 AC 16.1; Requirement 11 AC 11.5
     */
    public function email_unique_constraint_allows_exactly_one_insert(): void
    {
        $this->forAll(
            fn() => Generators::randomAlphanumeric(6, 12) . '@unique-test.local',
            function (string $email): void {
                $payload = [
                    'name'      => 'Test User',
                    'email'     => $email,
                    'password'  => bcrypt('password'),
                    'role'      => 'technician',
                    'is_active' => true,
                ];

                // First insert must succeed.
                $firstSucceeded = false;
                try {
                    User::create($payload);
                    $firstSucceeded = true;
                } catch (QueryException) {
                    // Should not happen on the first insert.
                }

                $this->assertTrue(
                    $firstSucceeded,
                    "First insert with email='{$email}' should succeed."
                );

                // Second insert must fail.
                $secondSucceeded = false;
                try {
                    User::create($payload);
                    $secondSucceeded = true;
                } catch (QueryException) {
                    // Expected.
                }

                $this->assertFalse(
                    $secondSucceeded,
                    "Second insert with duplicate email='{$email}' should fail."
                );

                $count = User::where('email', $email)->count();
                $this->assertEquals(
                    1,
                    $count,
                    "Exactly 1 user with email='{$email}' should exist, found {$count}."
                );

                User::where('email', $email)->delete();
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P7.6 — Multiple duplicate attempts: still exactly one record
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Even when N > 2 insert attempts are made with the same unique
     * key, exactly one record must exist in the database. The constraint must
     * hold regardless of how many duplicates are attempted.
     *
     * Validates: Requirement 16 AC 16.1
     */
    public function multiple_duplicate_inserts_still_produce_exactly_one_record(): void
    {
        $user = $this->makeUser('supervisor');

        $this->forAll(
            fn() => [
                'code'     => 'MULTI-' . Generators::randomAlphanumeric(4, 6),
                'attempts' => Generators::randomInt(3, 10),
            ],
            function (array $input) use ($user): void {
                $assetCode = $input['code'];
                $attempts  = $input['attempts'];

                $payload = [
                    'name'       => 'Multi-Insert Asset',
                    'asset_code' => $assetCode,
                    'category'   => 'Equipment',
                    'location'   => 'Floor',
                    'status'     => 'active',
                    'created_by' => $user->id,
                ];

                $successCount = 0;
                for ($i = 0; $i < $attempts; $i++) {
                    try {
                        Asset::create($payload);
                        $successCount++;
                    } catch (QueryException) {
                        // Expected for all but the first.
                    }
                }

                $this->assertEquals(
                    1,
                    $successCount,
                    "Exactly 1 of {$attempts} insert attempts should succeed for "
                    . "asset_code='{$assetCode}', but {$successCount} succeeded."
                );

                $count = Asset::where('asset_code', $assetCode)->count();
                $this->assertEquals(
                    1,
                    $count,
                    "Exactly 1 asset with asset_code='{$assetCode}' should exist, found {$count}."
                );

                Asset::where('asset_code', $assetCode)->delete();
            },
            30
        );
    }

    // -------------------------------------------------------------------------
    // P7.7 — Unique constraint survives update attempts
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Attempting to UPDATE an asset's asset_code to a value already
     * used by another asset MUST be rejected. The uniqueness invariant applies
     * to updates as well as inserts.
     *
     * Validates: Requirement 16 AC 16.1; Requirement 3 AC 3.4
     */
    public function update_to_duplicate_asset_code_is_rejected(): void
    {
        $service = app(AssetService::class);
        $user    = $this->makeUser('supervisor');

        for ($i = 0; $i < 20; $i++) {
            $codeA = 'UPD-A-' . Str::random(6);
            $codeB = 'UPD-B-' . Str::random(6);

            // Create two assets with distinct codes.
            $assetA = $service->create([
                'name' => 'Asset A', 'asset_code' => $codeA,
                'category' => 'Equipment', 'location' => 'Floor', 'status' => 'active',
            ], $user->id);

            $assetB = $service->create([
                'name' => 'Asset B', 'asset_code' => $codeB,
                'category' => 'Equipment', 'location' => 'Floor', 'status' => 'active',
            ], $user->id);

            // Attempt to update Asset B's code to Asset A's code — must fail.
            $threw = false;
            try {
                $service->update($assetB->id, ['asset_code' => $codeA], $user->id);
            } catch (ValidationException $e) {
                $threw = true;
                $this->assertArrayHasKey(
                    'asset_code',
                    $e->errors(),
                    "ValidationException for duplicate asset_code update should have 'asset_code' key."
                );
            } catch (QueryException) {
                $threw = true;
            }

            $this->assertTrue(
                $threw,
                "Updating asset_code to an existing value '{$codeA}' should be rejected."
            );

            // Asset B must still have its original code.
            $assetB->refresh();
            $this->assertEquals(
                $codeB,
                $assetB->asset_code,
                "Asset B's code should remain '{$codeB}' after a rejected update."
            );
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Create a User with the given role.
     */
    private function makeUser(string $role = 'administrator'): User
    {
        return User::create([
            'name'      => 'Test User ' . Str::random(4),
            'email'     => Str::random(8) . '@p7-test.local',
            'password'  => bcrypt('password'),
            'role'      => $role,
            'is_active' => true,
        ]);
    }
}
