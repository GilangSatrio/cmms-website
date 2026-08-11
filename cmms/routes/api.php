<?php

use App\Http\Controllers\Api\V1\AssetController;
use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\FileController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\PartController;
use App\Http\Controllers\Api\V1\PMScheduleController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\UserController;
use App\Http\Controllers\Api\V1\WorkOrderController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes — /api/v1/
|--------------------------------------------------------------------------
*/

Route::prefix('v1')->group(function () {

    // ── Authentication (public) ──────────────────────────────────────────
    Route::post('/auth/login', [AuthController::class, 'login'])
        ->middleware('throttle.login')
        ->withoutMiddleware(\App\Http\Middleware\Authenticate::class)
        ->withoutMiddleware(\Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class);

    // ── Authenticated routes ─────────────────────────────────────────────
    Route::middleware(\App\Http\Middleware\Authenticate::class)->group(function () {

        Route::post('/auth/logout', [AuthController::class, 'logout']);
        Route::get('/auth/me', [AuthController::class, 'me']);

        // ── Users ────────────────────────────────────────────────────────
        Route::middleware('role:administrator')->group(function () {
            Route::get('/users', [UserController::class, 'index']);
            Route::post('/users', [UserController::class, 'store']);
            Route::get('/users/{id}', [UserController::class, 'show']);
            Route::put('/users/{id}', [UserController::class, 'update']);
            Route::patch('/users/{id}/deactivate', [UserController::class, 'deactivate']);
        });
        Route::put('/users/profile', [UserController::class, 'updateProfile']);
        Route::put('/users/password', [UserController::class, 'changePassword']);

        // ── Assets ───────────────────────────────────────────────────────
        Route::get('/assets', [AssetController::class, 'index']);
        Route::get('/assets/{id}', [AssetController::class, 'show']);
        Route::get('/assets/{id}/history', [AssetController::class, 'history']);
        Route::middleware('role:administrator,supervisor')->group(function () {
            Route::post('/assets', [AssetController::class, 'store']);
            Route::put('/assets/{id}', [AssetController::class, 'update']);
            Route::patch('/assets/{id}/deactivate', [AssetController::class, 'deactivate']);
            Route::post('/assets/{id}/files', [AssetController::class, 'attachFile']);
        });

        // ── Work Orders ──────────────────────────────────────────────────
        Route::get('/work-orders', [WorkOrderController::class, 'index']);
        Route::get('/work-orders/{id}', [WorkOrderController::class, 'show']);
        Route::get('/work-orders/{id}/history', [WorkOrderController::class, 'history']);
        Route::post('/work-orders/{id}/files', [WorkOrderController::class, 'attachFile']);
        Route::patch('/work-orders/{id}/status', [WorkOrderController::class, 'updateStatus']);
        Route::post('/work-orders/{id}/parts', [WorkOrderController::class, 'recordPartUsage']);
        Route::middleware('role:administrator,supervisor')->group(function () {
            Route::post('/work-orders', [WorkOrderController::class, 'store']);
            Route::put('/work-orders/{id}', [WorkOrderController::class, 'update']);
        });

        // ── PM Schedules ─────────────────────────────────────────────────
        Route::get('/pm-schedules', [PMScheduleController::class, 'index']);
        Route::get('/pm-schedules/calendar', [PMScheduleController::class, 'calendar']);
        Route::get('/pm-schedules/{id}', [PMScheduleController::class, 'show']);
        Route::middleware('role:administrator,supervisor')->group(function () {
            Route::post('/pm-schedules', [PMScheduleController::class, 'store']);
            Route::put('/pm-schedules/{id}', [PMScheduleController::class, 'update']);
            Route::patch('/pm-schedules/{id}/deactivate', [PMScheduleController::class, 'deactivate']);
        });

        // ── Inventory / Parts ────────────────────────────────────────────
        Route::get('/parts', [PartController::class, 'index']);
        Route::get('/parts/{id}', [PartController::class, 'show']);
        Route::get('/parts/{id}/transactions', [PartController::class, 'transactions']);
        Route::post('/parts/{id}/adjust', [PartController::class, 'adjustStock'])
            ->middleware('role:administrator,supervisor');
        Route::middleware('role:administrator,supervisor')->group(function () {
            Route::post('/parts', [PartController::class, 'store']);
            Route::put('/parts/{id}', [PartController::class, 'update']);
            Route::patch('/parts/{id}/deactivate', [PartController::class, 'deactivate']);
        });

        // ── Notifications ────────────────────────────────────────────────
        Route::get('/notifications', [NotificationController::class, 'index']);
        Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount']);
        Route::patch('/notifications/read-all', [NotificationController::class, 'markAllRead']);
        Route::patch('/notifications/{id}/read', [NotificationController::class, 'markRead']);

        // ── Dashboard ────────────────────────────────────────────────────
        Route::get('/dashboard/kpis', [DashboardController::class, 'kpis']);
        Route::get('/dashboard/trends', [DashboardController::class, 'trends']);
        Route::get('/dashboard/recent-work-orders', [DashboardController::class, 'recentWorkOrders']);
        Route::get('/dashboard/upcoming-pm', [DashboardController::class, 'upcomingPm']);

        // ── Reports ──────────────────────────────────────────────────────
        Route::middleware('role:administrator,supervisor')->group(function () {
            Route::get('/reports/work-orders', [ReportController::class, 'workOrders']);
            Route::get('/reports/asset-history', [ReportController::class, 'assetHistory']);
            Route::get('/reports/pm-compliance', [ReportController::class, 'pmCompliance']);
            Route::get('/reports/inventory', [ReportController::class, 'inventory']);
            Route::get('/reports/technician-performance', [ReportController::class, 'technicianPerformance']);
            Route::post('/reports/{type}/export', [ReportController::class, 'export']);
        });

        // ── Audit Log ────────────────────────────────────────────────────
        Route::get('/audit-logs', [AuditLogController::class, 'index'])
            ->middleware('role:administrator');

        // ── Files ────────────────────────────────────────────────────────
        Route::get('/files/{id}/download', [FileController::class, 'download']);
        Route::delete('/files/{id}', [FileController::class, 'destroy'])
            ->middleware('role:administrator,supervisor');
    });
});
