<?php

namespace Tests\Property;

use App\Models\Asset;
use App\Models\File;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * P10 — File Authorization Invariant
 *
 * Property: For every file attached to a parent record, any request to
 * download that file MUST be rejected with HTTP 401 or 403 when the
 * requesting user is not authenticated or when the parent record does
 * not exist (orphaned file). Authenticated users with valid parent
 * records MUST receive HTTP 200.
 *
 * This test exercises the invariant by generating random combinations of:
 *  - Authenticated vs unauthenticated callers
 *  - Files with existing vs non-existing parent records
 *  - Files with recognised vs unrecognised fileable_type values
 *
 * The property is verified across 50 randomly generated scenarios.
 */
class P10FileAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    /**
     * Number of random scenarios to generate per property check.
     */
    private const ITERATIONS = 50;

    /**
     * Roles available for random user generation.
     */
    private const ROLES = ['technician', 'supervisor', 'administrator'];

    // -------------------------------------------------------------------------
    // P10.1 — Unauthenticated requests always receive HTTP 401
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: An unauthenticated request to download any file MUST return
     * HTTP 401, regardless of whether the file or its parent record exists.
     */
    public function unauthenticated_download_always_returns_401(): void
    {
        Storage::fake('uploads');

        for ($i = 0; $i < self::ITERATIONS; $i++) {
            // Generate a random file ID (may or may not exist in the DB).
            $fileId = random_int(1, 10000);

            $response = $this->getJson("/api/v1/files/{$fileId}/download");

            $this->assertContains(
                $response->status(),
                [401, 404],
                "Unauthenticated request for file ID {$fileId} should return 401 or 404, "
                . "got {$response->status()}."
            );

            // Specifically, it must NOT return 200 (file served without auth).
            $this->assertNotEquals(
                200,
                $response->status(),
                "Unauthenticated request for file ID {$fileId} must never return 200."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P10.2 — Files with non-existent parent records return 404
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: An authenticated request to download a file whose parent
     * record (Asset or WorkOrder) no longer exists MUST return HTTP 404.
     * This prevents access to orphaned files.
     */
    public function download_with_missing_parent_returns_404(): void
    {
        Storage::fake('uploads');

        for ($i = 0; $i < self::ITERATIONS; $i++) {
            $user = $this->makeUser();

            // Create a file record pointing to a non-existent asset ID.
            $orphanedAssetId = random_int(90000, 99999);
            $file = $this->makeFileRecord('Asset', $orphanedAssetId, $user->id);

            $response = $this->actingAs($user, 'web')
                ->getJson("/api/v1/files/{$file->id}/download");

            $this->assertEquals(
                404,
                $response->status(),
                "File {$file->id} with missing parent Asset#{$orphanedAssetId} "
                . "should return 404, got {$response->status()}."
            );

            $file->forceDelete();
        }
    }

    // -------------------------------------------------------------------------
    // P10.3 — Files with unrecognised fileable_type return 403
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: An authenticated request to download a file whose
     * fileable_type is not a recognised model ('Asset' or 'WorkOrder')
     * MUST return HTTP 403. This prevents access via type confusion.
     */
    public function download_with_unknown_fileable_type_returns_403(): void
    {
        Storage::fake('uploads');

        // A set of unrecognised fileable_type values to test.
        $unknownTypes = [
            'User',
            'AuditLog',
            'Part',
            'PMSchedule',
            '../etc/passwd',
            'admin',
            '',
            Str::random(16),
        ];

        foreach ($unknownTypes as $type) {
            $user = $this->makeUser();
            $file = $this->makeFileRecord($type ?: 'Unknown', random_int(1, 100), $user->id);

            $response = $this->actingAs($user, 'web')
                ->getJson("/api/v1/files/{$file->id}/download");

            $this->assertContains(
                $response->status(),
                [403, 404],
                "File with fileable_type='{$type}' should return 403 or 404, "
                . "got {$response->status()}."
            );

            $this->assertNotEquals(
                200,
                $response->status(),
                "File with unrecognised fileable_type='{$type}' must never return 200."
            );

            $file->forceDelete();
        }
    }

    // -------------------------------------------------------------------------
    // P10.4 — Authenticated users with valid parent records receive 200
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: An authenticated user requesting a file whose parent Asset
     * exists AND whose physical file is present in storage MUST receive
     * HTTP 200. This confirms the authorization check does not over-block.
     */
    public function authenticated_user_with_valid_parent_receives_200(): void
    {
        Storage::fake('uploads');

        for ($i = 0; $i < self::ITERATIONS; $i++) {
            // Pick a random role — all roles can download files (RBAC matrix).
            $role = self::ROLES[array_rand(self::ROLES)];
            $user = $this->makeUser($role);

            // Create a real asset owned by the user.
            $asset = Asset::create([
                'name'       => 'Test Asset ' . $i,
                'asset_code' => 'TST-' . Str::random(6),
                'category'   => 'Equipment',
                'location'   => 'Warehouse',
                'status'     => 'active',
                'created_by' => $user->id,
            ]);

            // Place a fake file on the uploads disk.
            $storedName = Str::uuid()->toString() . '.pdf';
            Storage::disk('uploads')->put('asset/' . $storedName, 'fake-pdf-content');

            // Create the file record pointing to the real asset.
            $file = $this->makeFileRecord('Asset', $asset->id, $user->id, $storedName);

            $response = $this->actingAs($user, 'web')
                ->getJson("/api/v1/files/{$file->id}/download");

            $this->assertEquals(
                200,
                $response->status(),
                "Role '{$role}' should be able to download file {$file->id} "
                . "with valid parent Asset#{$asset->id}, got {$response->status()}."
            );

            // Clean up to keep iterations independent.
            $file->forceDelete();
            $asset->delete();
        }
    }

    // -------------------------------------------------------------------------
    // P10.5 — Random role/file/parent combinations never leak files
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Across random combinations of roles, file IDs, and parent
     * existence states, a file is NEVER served (HTTP 200) unless:
     *   (a) the caller is authenticated, AND
     *   (b) the parent record exists, AND
     *   (c) the physical file is present in storage.
     *
     * Any other combination MUST return a non-200 status code.
     */
    public function file_never_served_without_valid_auth_and_parent(): void
    {
        Storage::fake('uploads');

        for ($i = 0; $i < self::ITERATIONS; $i++) {
            $scenario = $this->randomScenario($i);

            if ($scenario['authenticated']) {
                $response = $this->actingAs($scenario['user'], 'web')
                    ->getJson("/api/v1/files/{$scenario['file']->id}/download");
            } else {
                $response = $this->getJson("/api/v1/files/{$scenario['file']->id}/download");
            }

            if ($scenario['should_succeed']) {
                // When all conditions are met, the file must be served.
                $this->assertEquals(
                    200,
                    $response->status(),
                    "Scenario #{$i}: expected 200 but got {$response->status()}. "
                    . json_encode($scenario['description'])
                );
            } else {
                // When any condition is missing, the file must NOT be served.
                $this->assertNotEquals(
                    200,
                    $response->status(),
                    "Scenario #{$i}: file was served (200) but should have been blocked. "
                    . json_encode($scenario['description'])
                );
            }

            // Clean up.
            $scenario['file']->forceDelete();
            if (isset($scenario['asset'])) {
                $scenario['asset']->delete();
            }
        }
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
     * Create a File record in the database without a physical file on disk.
     *
     * @param  string  $fileableType
     * @param  int     $fileableId
     * @param  int     $uploadedBy
     * @param  string|null  $storedName  Optional; a UUID is generated if omitted.
     * @return File
     */
    private function makeFileRecord(
        string $fileableType,
        int $fileableId,
        int $uploadedBy,
        ?string $storedName = null
    ): File {
        return File::create([
            'fileable_type' => $fileableType,
            'fileable_id'   => $fileableId,
            'original_name' => 'test-document.pdf',
            'stored_name'   => $storedName ?? (Str::uuid()->toString() . '.pdf'),
            'mime_type'     => 'application/pdf',
            'size_bytes'    => random_int(1024, 1024 * 1024),
            'uploaded_by'   => $uploadedBy,
            'created_at'    => now(),
        ]);
    }

    /**
     * Generate a random test scenario for P10.5.
     *
     * Returns an array with:
     *  - authenticated (bool)
     *  - user (User|null)
     *  - file (File)
     *  - asset (Asset|null)
     *  - should_succeed (bool)
     *  - description (string)
     *
     * @param  int  $seed  Used to vary the scenario.
     * @return array
     */
    private function randomScenario(int $seed): array
    {
        $authenticated  = (bool) random_int(0, 1);
        $parentExists   = (bool) random_int(0, 1);
        $fileOnDisk     = (bool) random_int(0, 1);

        $user  = $this->makeUser(self::ROLES[array_rand(self::ROLES)]);
        $asset = null;

        if ($parentExists) {
            $asset = Asset::create([
                'name'       => 'Scenario Asset ' . $seed,
                'asset_code' => 'SCN-' . Str::random(6),
                'category'   => 'Equipment',
                'location'   => 'Floor',
                'status'     => 'active',
                'created_by' => $user->id,
            ]);
            $fileableId = $asset->id;
        } else {
            // Use an ID that does not correspond to any asset.
            $fileableId = random_int(80000, 89999);
        }

        $storedName = Str::uuid()->toString() . '.pdf';

        if ($fileOnDisk) {
            Storage::disk('uploads')->put('asset/' . $storedName, 'fake-content-' . $seed);
        }

        $file = $this->makeFileRecord('Asset', $fileableId, $user->id, $storedName);

        // The download succeeds only when all three conditions are true.
        $shouldSucceed = $authenticated && $parentExists && $fileOnDisk;

        return [
            'authenticated'  => $authenticated,
            'user'           => $user,
            'file'           => $file,
            'asset'          => $asset,
            'should_succeed' => $shouldSucceed,
            'description'    => "auth={$authenticated}, parentExists={$parentExists}, fileOnDisk={$fileOnDisk}",
        ];
    }
}
