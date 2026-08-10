<?php

namespace Tests\Property;

use App\Models\Asset;
use App\Models\Part;
use App\Models\PMSchedule;
use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * P2 — RBAC Enforcement Invariant
 *
 * Property: For every API endpoint that restricts access to specific roles,
 * any request made by a user whose role is NOT in the allowed set MUST
 * receive HTTP 403 (Forbidden). Authenticated users with the correct role
 * MUST NOT receive 403.
 *
 * Formally:
 *   ∀ endpoint E with allowed_roles R, ∀ user U with role r ∉ R:
 *     HTTP_status(request(U, E)) = 403
 *
 * This test covers all 40+ API endpoints defined in routes/api.php and
 * verifies the RBAC permission matrix from design.md.
 *
 * Validates: Requirement 2 (Role-Based Access Control), specifically:
 *   - AC 2.2: RBAC_System verifies role before granting/denying access
 *   - AC 2.3: Returns HTTP 403 for disallowed roles
 *   - AC 2.6: Enforced on every API endpoint, not only frontend navigation
 */
class P2RbacEnforcementTest extends TestCase
{
    use RefreshDatabase;

    // -------------------------------------------------------------------------
    // Endpoint definitions
    // -------------------------------------------------------------------------

    /**
     * Endpoints restricted to Administrator only.
     * Technician and Supervisor must receive 403.
     *
     * @return array<string, array{method: string, uri: string, body: array}>
     */
    private function adminOnlyEndpoints(): array
    {
        return [
            'GET /users'              => ['method' => 'getJson',    'uri' => '/api/v1/users',                  'body' => []],
            'POST /users'             => ['method' => 'postJson',   'uri' => '/api/v1/users',                  'body' => $this->userPayload()],
            'GET /users/{id}'         => ['method' => 'getJson',    'uri' => '/api/v1/users/99999',            'body' => []],
            'PUT /users/{id}'         => ['method' => 'putJson',    'uri' => '/api/v1/users/99999',            'body' => []],
            'PATCH /users/{id}/deact' => ['method' => 'patchJson',  'uri' => '/api/v1/users/99999/deactivate', 'body' => []],
            'GET /audit-logs'         => ['method' => 'getJson',    'uri' => '/api/v1/audit-logs',             'body' => []],
        ];
    }

    /**
     * Endpoints restricted to Administrator and Supervisor.
     * Technician must receive 403.
     *
     * @return array<string, array{method: string, uri: string, body: array}>
     */
    private function adminSupervisorOnlyEndpoints(): array
    {
        return [
            'POST /assets'                  => ['method' => 'postJson',  'uri' => '/api/v1/assets',                  'body' => $this->assetPayload()],
            'PUT /assets/{id}'              => ['method' => 'putJson',   'uri' => '/api/v1/assets/99999',            'body' => []],
            'PATCH /assets/{id}/deactivate' => ['method' => 'patchJson', 'uri' => '/api/v1/assets/99999/deactivate', 'body' => []],
            'POST /assets/{id}/files'       => ['method' => 'postJson',  'uri' => '/api/v1/assets/99999/files',      'body' => []],
            'POST /work-orders'             => ['method' => 'postJson',  'uri' => '/api/v1/work-orders',             'body' => $this->workOrderPayload()],
            'PUT /work-orders/{id}'         => ['method' => 'putJson',   'uri' => '/api/v1/work-orders/99999',       'body' => []],
            'POST /pm-schedules'            => ['method' => 'postJson',  'uri' => '/api/v1/pm-schedules',            'body' => $this->pmSchedulePayload()],
            'PUT /pm-schedules/{id}'        => ['method' => 'putJson',   'uri' => '/api/v1/pm-schedules/99999',      'body' => []],
            'PATCH /pm-schedules/{id}/deact'=> ['method' => 'patchJson', 'uri' => '/api/v1/pm-schedules/99999/deactivate', 'body' => []],
            'POST /parts'                   => ['method' => 'postJson',  'uri' => '/api/v1/parts',                   'body' => $this->partPayload()],
            'PUT /parts/{id}'               => ['method' => 'putJson',   'uri' => '/api/v1/parts/99999',             'body' => []],
            'PATCH /parts/{id}/deactivate'  => ['method' => 'patchJson', 'uri' => '/api/v1/parts/99999/deactivate',  'body' => []],
            'POST /parts/{id}/adjust'       => ['method' => 'postJson',  'uri' => '/api/v1/parts/99999/adjust',      'body' => ['quantity' => 5, 'reason_code' => 'test']],
            'GET /reports/work-orders'      => ['method' => 'getJson',   'uri' => '/api/v1/reports/work-orders',     'body' => []],
            'GET /reports/asset-history'    => ['method' => 'getJson',   'uri' => '/api/v1/reports/asset-history',   'body' => []],
            'GET /reports/pm-compliance'    => ['method' => 'getJson',   'uri' => '/api/v1/reports/pm-compliance',   'body' => []],
            'GET /reports/inventory'        => ['method' => 'getJson',   'uri' => '/api/v1/reports/inventory',       'body' => []],
            'GET /reports/technician-perf'  => ['method' => 'getJson',   'uri' => '/api/v1/reports/technician-performance', 'body' => []],
            'POST /reports/{type}/export'   => ['method' => 'postJson',  'uri' => '/api/v1/reports/work-orders/export', 'body' => []],
            'DELETE /files/{id}'            => ['method' => 'deleteJson','uri' => '/api/v1/files/99999',             'body' => []],
        ];
    }

    /**
     * Endpoints accessible by all authenticated roles (Technician, Supervisor, Administrator).
     * None of these should return 403 for any authenticated role.
     *
     * @return array<string, array{method: string, uri: string, body: array}>
     */
    private function allRolesEndpoints(): array
    {
        return [
            'POST /auth/logout'                  => ['method' => 'postJson',  'uri' => '/api/v1/auth/logout',                    'body' => []],
            'GET /auth/me'                       => ['method' => 'getJson',   'uri' => '/api/v1/auth/me',                        'body' => []],
            'PUT /users/profile'                 => ['method' => 'putJson',   'uri' => '/api/v1/users/profile',                  'body' => ['name' => 'Test']],
            'PUT /users/password'                => ['method' => 'putJson',   'uri' => '/api/v1/users/password',                 'body' => ['current_password' => 'x', 'password' => 'y', 'password_confirmation' => 'y']],
            'GET /assets'                        => ['method' => 'getJson',   'uri' => '/api/v1/assets',                         'body' => []],
            'GET /assets/{id}'                   => ['method' => 'getJson',   'uri' => '/api/v1/assets/99999',                   'body' => []],
            'GET /assets/{id}/history'           => ['method' => 'getJson',   'uri' => '/api/v1/assets/99999/history',           'body' => []],
            'GET /work-orders'                   => ['method' => 'getJson',   'uri' => '/api/v1/work-orders',                    'body' => []],
            'GET /work-orders/{id}'              => ['method' => 'getJson',   'uri' => '/api/v1/work-orders/99999',              'body' => []],
            'GET /work-orders/{id}/history'      => ['method' => 'getJson',   'uri' => '/api/v1/work-orders/99999/history',      'body' => []],
            'POST /work-orders/{id}/files'       => ['method' => 'postJson',  'uri' => '/api/v1/work-orders/99999/files',        'body' => []],
            'PATCH /work-orders/{id}/status'     => ['method' => 'patchJson', 'uri' => '/api/v1/work-orders/99999/status',       'body' => ['status' => 'in_progress']],
            'POST /work-orders/{id}/parts'       => ['method' => 'postJson',  'uri' => '/api/v1/work-orders/99999/parts',        'body' => ['part_id' => 1, 'quantity' => 1]],
            'GET /pm-schedules'                  => ['method' => 'getJson',   'uri' => '/api/v1/pm-schedules',                   'body' => []],
            'GET /pm-schedules/calendar'         => ['method' => 'getJson',   'uri' => '/api/v1/pm-schedules/calendar',          'body' => []],
            'GET /pm-schedules/{id}'             => ['method' => 'getJson',   'uri' => '/api/v1/pm-schedules/99999',             'body' => []],
            'GET /parts'                         => ['method' => 'getJson',   'uri' => '/api/v1/parts',                          'body' => []],
            'GET /parts/{id}'                    => ['method' => 'getJson',   'uri' => '/api/v1/parts/99999',                    'body' => []],
            'GET /parts/{id}/transactions'       => ['method' => 'getJson',   'uri' => '/api/v1/parts/99999/transactions',       'body' => []],
            'GET /notifications'                 => ['method' => 'getJson',   'uri' => '/api/v1/notifications',                  'body' => []],
            'GET /notifications/unread-count'    => ['method' => 'getJson',   'uri' => '/api/v1/notifications/unread-count',     'body' => []],
            'PATCH /notifications/read-all'      => ['method' => 'patchJson', 'uri' => '/api/v1/notifications/read-all',         'body' => []],
            'PATCH /notifications/{id}/read'     => ['method' => 'patchJson', 'uri' => '/api/v1/notifications/99999/read',       'body' => []],
            'GET /dashboard/kpis'                => ['method' => 'getJson',   'uri' => '/api/v1/dashboard/kpis',                 'body' => []],
            'GET /dashboard/trends'              => ['method' => 'getJson',   'uri' => '/api/v1/dashboard/trends',               'body' => []],
            'GET /dashboard/recent-work-orders'  => ['method' => 'getJson',   'uri' => '/api/v1/dashboard/recent-work-orders',   'body' => []],
            'GET /dashboard/upcoming-pm'         => ['method' => 'getJson',   'uri' => '/api/v1/dashboard/upcoming-pm',          'body' => []],
            'GET /files/{id}/download'           => ['method' => 'getJson',   'uri' => '/api/v1/files/99999/download',           'body' => []],
        ];
    }

    // -------------------------------------------------------------------------
    // P2.1 — Admin-only endpoints return 403 for Technician and Supervisor
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every endpoint restricted to Administrator MUST return HTTP 403
     * when accessed by a Technician or Supervisor.
     *
     * Validates: Requirement 2 AC 2.3, AC 2.6
     */
    public function admin_only_endpoints_return_403_for_technician_and_supervisor(): void
    {
        $technician = $this->makeUser('technician');
        $supervisor = $this->makeUser('supervisor');

        foreach ($this->adminOnlyEndpoints() as $label => $spec) {
            foreach ([$technician, $supervisor] as $user) {
                $response = $this->actingAs($user, 'web')
                    ->{$spec['method']}($spec['uri'], $spec['body']);

                $this->assertEquals(
                    403,
                    $response->status(),
                    "Endpoint [{$label}] should return 403 for role '{$user->role}', "
                    . "got {$response->status()}."
                );
            }
        }
    }

    // -------------------------------------------------------------------------
    // P2.2 — Admin-only endpoints return 200/422/404 (not 403) for Administrator
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every endpoint restricted to Administrator MUST NOT return 403
     * when accessed by an Administrator. The response may be 200, 404, 422, etc.
     * but never 403 (which would indicate the RBAC check incorrectly blocked
     * a permitted role).
     *
     * Validates: Requirement 2 AC 2.2
     */
    public function admin_only_endpoints_do_not_return_403_for_administrator(): void
    {
        $admin = $this->makeUser('administrator');

        foreach ($this->adminOnlyEndpoints() as $label => $spec) {
            $response = $this->actingAs($admin, 'web')
                ->{$spec['method']}($spec['uri'], $spec['body']);

            $this->assertNotEquals(
                403,
                $response->status(),
                "Endpoint [{$label}] must NOT return 403 for Administrator, "
                . "got {$response->status()}."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P2.3 — Admin+Supervisor endpoints return 403 for Technician
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every endpoint restricted to Administrator and Supervisor MUST
     * return HTTP 403 when accessed by a Technician.
     *
     * Validates: Requirement 2 AC 2.3, AC 2.6
     */
    public function admin_supervisor_endpoints_return_403_for_technician(): void
    {
        $technician = $this->makeUser('technician');

        foreach ($this->adminSupervisorOnlyEndpoints() as $label => $spec) {
            $response = $this->actingAs($technician, 'web')
                ->{$spec['method']}($spec['uri'], $spec['body']);

            $this->assertEquals(
                403,
                $response->status(),
                "Endpoint [{$label}] should return 403 for Technician, "
                . "got {$response->status()}."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P2.4 — Admin+Supervisor endpoints do not return 403 for Admin or Supervisor
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every endpoint restricted to Administrator and Supervisor MUST
     * NOT return 403 when accessed by an Administrator or Supervisor.
     *
     * Validates: Requirement 2 AC 2.2
     */
    public function admin_supervisor_endpoints_do_not_return_403_for_admin_or_supervisor(): void
    {
        $admin      = $this->makeUser('administrator');
        $supervisor = $this->makeUser('supervisor');

        foreach ($this->adminSupervisorOnlyEndpoints() as $label => $spec) {
            foreach ([$admin, $supervisor] as $user) {
                $response = $this->actingAs($user, 'web')
                    ->{$spec['method']}($spec['uri'], $spec['body']);

                $this->assertNotEquals(
                    403,
                    $response->status(),
                    "Endpoint [{$label}] must NOT return 403 for role '{$user->role}', "
                    . "got {$response->status()}."
                );
            }
        }
    }

    // -------------------------------------------------------------------------
    // P2.5 — All-roles endpoints never return 403 for any authenticated role
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Every endpoint accessible to all authenticated roles MUST NOT
     * return 403 for Technician, Supervisor, or Administrator.
     *
     * Validates: Requirement 2 AC 2.2
     */
    public function all_roles_endpoints_never_return_403_for_any_authenticated_role(): void
    {
        $technician = $this->makeUser('technician');
        $supervisor = $this->makeUser('supervisor');
        $admin      = $this->makeUser('administrator');

        foreach ($this->allRolesEndpoints() as $label => $spec) {
            foreach ([$technician, $supervisor, $admin] as $user) {
                $response = $this->actingAs($user, 'web')
                    ->{$spec['method']}($spec['uri'], $spec['body']);

                $this->assertNotEquals(
                    403,
                    $response->status(),
                    "Endpoint [{$label}] must NOT return 403 for role '{$user->role}', "
                    . "got {$response->status()}."
                );
            }
        }
    }

    // -------------------------------------------------------------------------
    // P2.6 — Unauthenticated requests always return 401, never 403
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Any request to a protected endpoint without authentication MUST
     * return HTTP 401 (Unauthenticated), not 403 (Forbidden). The distinction
     * matters: 401 means "who are you?", 403 means "I know who you are but you
     * can't do this."
     *
     * Validates: Requirement 2 AC 2.6; Requirement 1 AC 1.7
     */
    public function unauthenticated_requests_return_401_not_403(): void
    {
        $allEndpoints = array_merge(
            $this->adminOnlyEndpoints(),
            $this->adminSupervisorOnlyEndpoints(),
            $this->allRolesEndpoints()
        );

        foreach ($allEndpoints as $label => $spec) {
            // Skip logout — it's a no-op for unauthenticated users and may return 200.
            if ($spec['uri'] === '/api/v1/auth/logout') {
                continue;
            }

            $response = $this->{$spec['method']}($spec['uri'], $spec['body']);

            $this->assertEquals(
                401,
                $response->status(),
                "Unauthenticated request to [{$label}] should return 401, "
                . "got {$response->status()}."
            );
        }
    }

    // -------------------------------------------------------------------------
    // P2.7 — Random role assignment property (generative)
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: For any randomly generated (role, endpoint) pair where the role
     * is NOT in the endpoint's allowed set, the response MUST be 403.
     *
     * This generative test runs 100 random combinations to catch any edge cases
     * not covered by the exhaustive tests above.
     *
     * Validates: Requirement 2 AC 2.3
     */
    public function random_disallowed_role_endpoint_pairs_always_return_403(): void
    {
        // Map of endpoint label → (method, uri, body, disallowed_roles)
        $restrictedEndpoints = [];

        foreach ($this->adminOnlyEndpoints() as $label => $spec) {
            $restrictedEndpoints[] = array_merge($spec, [
                'label'            => $label,
                'disallowed_roles' => ['technician', 'supervisor'],
            ]);
        }

        foreach ($this->adminSupervisorOnlyEndpoints() as $label => $spec) {
            $restrictedEndpoints[] = array_merge($spec, [
                'label'            => $label,
                'disallowed_roles' => ['technician'],
            ]);
        }

        if (empty($restrictedEndpoints)) {
            $this->markTestSkipped('No restricted endpoints defined.');
        }

        for ($i = 0; $i < 100; $i++) {
            // Pick a random restricted endpoint.
            $endpointSpec = $restrictedEndpoints[array_rand($restrictedEndpoints)];

            // Pick a random disallowed role for that endpoint.
            $role = $endpointSpec['disallowed_roles'][
                array_rand($endpointSpec['disallowed_roles'])
            ];

            $user = $this->makeUser($role);

            $response = $this->actingAs($user, 'web')
                ->{$endpointSpec['method']}($endpointSpec['uri'], $endpointSpec['body']);

            $this->assertEquals(
                403,
                $response->status(),
                "Iteration #{$i}: endpoint [{$endpointSpec['label']}] should return 403 "
                . "for role '{$role}', got {$response->status()}."
            );
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Create a User with the given role.
     */
    private function makeUser(string $role): User
    {
        return User::create([
            'name'      => 'Test ' . ucfirst($role) . ' ' . Str::random(4),
            'email'     => Str::random(8) . '@rbac-test.local',
            'password'  => bcrypt('password'),
            'role'      => $role,
            'is_active' => true,
        ]);
    }

    /** Minimal valid user creation payload. */
    private function userPayload(): array
    {
        return [
            'name'                  => 'New User',
            'email'                 => Str::random(6) . '@example.com',
            'role'                  => 'technician',
            'password'              => 'Password1!',
            'password_confirmation' => 'Password1!',
        ];
    }

    /** Minimal valid asset creation payload. */
    private function assetPayload(): array
    {
        return [
            'name'       => 'Test Asset',
            'asset_code' => 'TST-' . Str::random(4),
            'category'   => 'Equipment',
            'location'   => 'Warehouse',
            'status'     => 'active',
        ];
    }

    /** Minimal valid work order creation payload. */
    private function workOrderPayload(): array
    {
        return [
            'title'       => 'Test Work Order',
            'asset_id'    => 1,
            'priority'    => 'medium',
            'type'        => 'corrective',
            'assigned_to' => 1,
            'due_date'    => now()->addDays(7)->toDateString(),
        ];
    }

    /** Minimal valid PM schedule creation payload. */
    private function pmSchedulePayload(): array
    {
        return [
            'name'             => 'Test PM Schedule',
            'asset_id'         => 1,
            'frequency_type'   => 'monthly',
            'task_description' => 'Monthly inspection',
            'assigned_to'      => 1,
            'next_due_date'    => now()->addMonth()->toDateString(),
        ];
    }

    /** Minimal valid part creation payload. */
    private function partPayload(): array
    {
        return [
            'name'                => 'Test Part',
            'part_number'         => 'PN-' . Str::random(4),
            'unit_of_measure'     => 'each',
            'minimum_stock_level' => 5,
            'current_stock'       => 10,
        ];
    }
}
