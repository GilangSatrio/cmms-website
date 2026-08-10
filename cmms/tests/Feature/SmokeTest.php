<?php

namespace Tests\Feature;

use App\Models\Asset;
use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * End-to-end smoke tests covering the full CMMS workflow for each role.
 *
 * Covers: login → dashboard → create asset → create work order →
 *         update status → complete with labor hours → close
 *
 * Roles tested: administrator, supervisor, technician
 */
class SmokeTest extends TestCase
{
    use RefreshDatabase;

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Create a user with the given role, bypassing the hashed-password cast
     * so we can authenticate with a known plain-text password.
     */
    private function createUser(string $role): User
    {
        return User::create([
            'name'      => ucfirst($role) . ' User',
            'email'     => $role . '@example.com',
            'password'  => Hash::make('password'),
            'role'      => $role,
            'is_active' => true,
        ]);
    }

    /**
     * Create an asset directly in the database (used by technician tests
     * where the technician cannot create assets via the API).
     */
    private function createAssetDirectly(User $createdBy): Asset
    {
        return Asset::create([
            'name'       => 'Smoke Test Asset',
            'asset_code' => 'SMOKE-ASSET-' . uniqid(),
            'category'   => 'Equipment',
            'location'   => 'Building A',
            'status'     => 'active',
            'created_by' => $createdBy->id,
        ]);
    }

    /**
     * Create a work order directly in the database (used by technician tests
     * where the technician cannot create work orders via the API).
     */
    private function createWorkOrderDirectly(Asset $asset, User $assignedTo, User $createdBy): WorkOrder
    {
        return WorkOrder::create([
            'title'       => 'Smoke Test Work Order',
            'asset_id'    => $asset->id,
            'priority'    => 'medium',
            'type'        => 'corrective',
            'assigned_to' => $assignedTo->id,
            'created_by'  => $createdBy->id,
            'status'      => 'open',
            'due_date'    => now()->addDays(30)->toDateString(),
        ]);
    }

    // -------------------------------------------------------------------------
    // Administrator full workflow
    // -------------------------------------------------------------------------

    /**
     * Administrator can perform the complete CMMS workflow:
     * login → dashboard KPIs → create asset → create work order →
     * open→in_progress → in_progress→completed (with labor hours) → completed→closed
     */
    public function test_administrator_full_workflow(): void
    {
        $admin = $this->createUser('administrator');

        // 1. Dashboard KPIs
        $response = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->getJson('/api/v1/dashboard/kpis');

        $response->assertStatus(200)
            ->assertJsonStructure([
                'open_work_orders',
                'overdue_work_orders',
                'completed_this_month',
                'active_pm_schedules',
                'low_stock_parts',
            ]);

        // 2. Create asset
        $response = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/assets', [
                'name'       => 'Admin Smoke Asset',
                'asset_code' => 'ADMIN-SMOKE-001',
                'category'   => 'Machinery',
                'location'   => 'Plant Floor',
                'status'     => 'active',
            ]);

        $response->assertStatus(201)
            ->assertJsonPath('data.name', 'Admin Smoke Asset')
            ->assertJsonPath('data.asset_code', 'ADMIN-SMOKE-001');

        $assetId = $response->json('data.id');
        $this->assertNotNull($assetId);

        // 3. Create work order
        $response = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/work-orders', [
                'title'       => 'Admin Smoke Work Order',
                'asset_id'    => $assetId,
                'priority'    => 'medium',
                'type'        => 'corrective',
                'assigned_to' => $admin->id,
                'due_date'    => now()->addDays(30)->toDateString(),
            ]);

        $response->assertStatus(201)
            ->assertJsonPath('data.title', 'Admin Smoke Work Order')
            ->assertJsonPath('data.status', 'open');

        $workOrderId = $response->json('data.id');
        $this->assertNotNull($workOrderId);

        // 4. Transition: open → in_progress
        $response = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrderId}/status", [
                'status' => 'in_progress',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'in_progress');

        // 5. Transition: in_progress → completed (with labor hours and completion note)
        $response = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrderId}/status", [
                'status'             => 'completed',
                'actual_labor_hours' => 3.5,
                'completion_note'    => 'Work completed successfully during smoke test.',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'completed');

        // 6. Transition: completed → closed
        $response = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrderId}/status", [
                'status' => 'closed',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'closed');
    }

    // -------------------------------------------------------------------------
    // Supervisor full workflow
    // -------------------------------------------------------------------------

    /**
     * Supervisor can perform the complete CMMS workflow:
     * login → dashboard KPIs → create asset → create work order →
     * open→in_progress → in_progress→completed (with labor hours) → completed→closed
     */
    public function test_supervisor_full_workflow(): void
    {
        $supervisor = $this->createUser('supervisor');

        // 1. Dashboard KPIs
        $response = $this->actingAs($supervisor)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->getJson('/api/v1/dashboard/kpis');

        $response->assertStatus(200)
            ->assertJsonStructure([
                'open_work_orders',
                'overdue_work_orders',
                'completed_this_month',
                'active_pm_schedules',
                'low_stock_parts',
            ]);

        // 2. Create asset
        $response = $this->actingAs($supervisor)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/assets', [
                'name'       => 'Supervisor Smoke Asset',
                'asset_code' => 'SUP-SMOKE-001',
                'category'   => 'Electrical',
                'location'   => 'Substation B',
                'status'     => 'active',
            ]);

        $response->assertStatus(201)
            ->assertJsonPath('data.name', 'Supervisor Smoke Asset')
            ->assertJsonPath('data.asset_code', 'SUP-SMOKE-001');

        $assetId = $response->json('data.id');
        $this->assertNotNull($assetId);

        // 3. Create work order
        $response = $this->actingAs($supervisor)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/work-orders', [
                'title'       => 'Supervisor Smoke Work Order',
                'asset_id'    => $assetId,
                'priority'    => 'high',
                'type'        => 'preventive',
                'assigned_to' => $supervisor->id,
                'due_date'    => now()->addDays(14)->toDateString(),
            ]);

        $response->assertStatus(201)
            ->assertJsonPath('data.title', 'Supervisor Smoke Work Order')
            ->assertJsonPath('data.status', 'open');

        $workOrderId = $response->json('data.id');
        $this->assertNotNull($workOrderId);

        // 4. Transition: open → in_progress
        $response = $this->actingAs($supervisor)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrderId}/status", [
                'status' => 'in_progress',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'in_progress');

        // 5. Transition: in_progress → completed (with labor hours and completion note)
        $response = $this->actingAs($supervisor)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrderId}/status", [
                'status'             => 'completed',
                'actual_labor_hours' => 2.0,
                'completion_note'    => 'Preventive maintenance completed per schedule.',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'completed');

        // 6. Transition: completed → closed
        $response = $this->actingAs($supervisor)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrderId}/status", [
                'status' => 'closed',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'closed');
    }

    // -------------------------------------------------------------------------
    // Technician RBAC and status update workflow
    // -------------------------------------------------------------------------

    /**
     * Technician RBAC and status update workflow:
     * - Can access dashboard KPIs
     * - Cannot create assets (403)
     * - Cannot create work orders (403)
     * - Can update status on an assigned work order (open→in_progress)
     * - Can complete a work order with labor hours (in_progress→completed)
     * - Can transition completed→closed (no role restriction on status endpoint)
     */
    public function test_technician_rbac_and_status_update(): void
    {
        // Create a supervisor to own the asset/WO creation, and a technician
        $supervisor  = $this->createUser('supervisor');
        $technician  = $this->createUser('technician');

        // 1. Dashboard KPIs — technician can access
        $response = $this->actingAs($technician)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->getJson('/api/v1/dashboard/kpis');

        $response->assertStatus(200)
            ->assertJsonStructure([
                'open_work_orders',
                'overdue_work_orders',
                'completed_this_month',
                'active_pm_schedules',
                'low_stock_parts',
            ]);

        // 2. Technician cannot create an asset (403)
        $response = $this->actingAs($technician)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/assets', [
                'name'       => 'Technician Asset Attempt',
                'asset_code' => 'TECH-ASSET-001',
                'category'   => 'Equipment',
                'location'   => 'Warehouse',
                'status'     => 'active',
            ]);

        $response->assertStatus(403);

        // 3. Technician cannot create a work order (403)
        //    First create an asset via supervisor so we have a valid asset_id
        $asset = $this->createAssetDirectly($supervisor);

        $response = $this->actingAs($technician)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/work-orders', [
                'title'       => 'Technician WO Attempt',
                'asset_id'    => $asset->id,
                'priority'    => 'low',
                'type'        => 'corrective',
                'assigned_to' => $technician->id,
                'due_date'    => now()->addDays(7)->toDateString(),
            ]);

        $response->assertStatus(403);

        // 4. Create a work order assigned to the technician (done by supervisor)
        $workOrder = $this->createWorkOrderDirectly($asset, $technician, $supervisor);

        // 5. Technician updates status: open → in_progress
        $response = $this->actingAs($technician)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrder->id}/status", [
                'status' => 'in_progress',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'in_progress');

        // 6. Technician completes the work order with labor hours
        $response = $this->actingAs($technician)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrder->id}/status", [
                'status'             => 'completed',
                'actual_labor_hours' => 1.5,
                'completion_note'    => 'Repair completed by technician.',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'completed');

        // 7. Technician attempts to close the work order.
        //    The PATCH /work-orders/{id}/status route has no role restriction,
        //    so the technician can close (200). This verifies the actual
        //    application behaviour — closing is not role-gated at the route level.
        $response = $this->actingAs($technician)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrder->id}/status", [
                'status' => 'closed',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'closed');
    }

    // -------------------------------------------------------------------------
    // Additional: verify work order history is recorded
    // -------------------------------------------------------------------------

    /**
     * Status transitions are recorded in the work order history.
     */
    public function test_work_order_history_is_recorded_on_status_transitions(): void
    {
        $admin = $this->createUser('administrator');

        // Create asset
        $assetResponse = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/assets', [
                'name'       => 'History Test Asset',
                'asset_code' => 'HIST-001',
                'category'   => 'Mechanical',
                'location'   => 'Workshop',
                'status'     => 'active',
            ]);
        $assetResponse->assertStatus(201);
        $assetId = $assetResponse->json('data.id');

        // Create work order
        $woResponse = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->postJson('/api/v1/work-orders', [
                'title'       => 'History Test WO',
                'asset_id'    => $assetId,
                'priority'    => 'low',
                'type'        => 'inspection',
                'assigned_to' => $admin->id,
                'due_date'    => now()->addDays(10)->toDateString(),
            ]);
        $woResponse->assertStatus(201);
        $workOrderId = $woResponse->json('data.id');

        // Transition to in_progress
        $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->patchJson("/api/v1/work-orders/{$workOrderId}/status", ['status' => 'in_progress'])
            ->assertStatus(200);

        // Fetch history
        $historyResponse = $this->actingAs($admin)
            ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class)
            ->getJson("/api/v1/work-orders/{$workOrderId}/history");

        $historyResponse->assertStatus(200)
            ->assertJsonStructure([
                'data' => [
                    '*' => ['id', 'work_order_id', 'old_status', 'new_status', 'changed_by'],
                ],
            ]);

        $history = $historyResponse->json('data');
        $this->assertNotEmpty($history);

        // The most recent entry should be open → in_progress
        $latestEntry = $history[0];
        $this->assertEquals('open', $latestEntry['old_status']);
        $this->assertEquals('in_progress', $latestEntry['new_status']);
    }
}
