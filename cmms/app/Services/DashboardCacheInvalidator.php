<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;

/**
 * DashboardCacheInvalidator
 *
 * Centralises the logic for invalidating dashboard KPI cache entries.
 * Called from model Observers whenever a change could affect a KPI value.
 *
 * Cache keys mirror those used in DashboardService::getKpis():
 *   dashboard.kpi.open_work_orders
 *   dashboard.kpi.overdue_work_orders
 *   dashboard.kpi.completed_this_month
 *   dashboard.kpi.active_pm_schedules
 *   dashboard.kpi.low_stock_parts
 *
 * Using targeted per-key invalidation (rather than a blanket cache flush)
 * ensures that unrelated KPIs remain cached while only the affected ones
 * are recomputed on the next request.
 */
class DashboardCacheInvalidator
{
    /**
     * Invalidate all KPI cache entries that are affected by a work order change.
     *
     * Called on WorkOrder created, updated (status/is_overdue change), or deleted.
     */
    public function invalidateWorkOrderKpis(): void
    {
        Cache::forget('dashboard.kpi.open_work_orders');
        Cache::forget('dashboard.kpi.overdue_work_orders');
        Cache::forget('dashboard.kpi.completed_this_month');
    }

    /**
     * Invalidate the active PM schedules KPI cache entry.
     *
     * Called on PMSchedule created, updated (is_active change), or deleted.
     */
    public function invalidatePmScheduleKpis(): void
    {
        Cache::forget('dashboard.kpi.active_pm_schedules');
    }

    /**
     * Invalidate the low-stock parts KPI cache entry.
     *
     * Called on Part updated (current_stock or minimum_stock_level change),
     * created, or deactivated.
     */
    public function invalidatePartKpis(): void
    {
        Cache::forget('dashboard.kpi.low_stock_parts');
    }

    /**
     * Invalidate all dashboard KPI cache entries at once.
     *
     * Use sparingly — prefer targeted invalidation methods above.
     */
    public function invalidateAll(): void
    {
        Cache::forget('dashboard.kpi.open_work_orders');
        Cache::forget('dashboard.kpi.overdue_work_orders');
        Cache::forget('dashboard.kpi.completed_this_month');
        Cache::forget('dashboard.kpi.active_pm_schedules');
        Cache::forget('dashboard.kpi.low_stock_parts');
    }
}
