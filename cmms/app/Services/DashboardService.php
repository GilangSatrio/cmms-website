<?php

namespace App\Services;

use App\Models\Part;
use App\Models\PMSchedule;
use App\Models\WorkOrder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class DashboardService
{
    /**
     * Cache TTL in seconds.
     */
    private const CACHE_TTL = 60;

    /**
     * Return all 5 KPI counts, each cached individually for 60 seconds.
     *
     * @return array{
     *     open_work_orders: int,
     *     overdue_work_orders: int,
     *     completed_this_month: int,
     *     active_pm_schedules: int,
     *     low_stock_parts: int
     * }
     */
    public function getKpis(): array
    {
        return [
            'open_work_orders'     => $this->getOpenWorkOrdersCount(),
            'overdue_work_orders'  => $this->getOverdueWorkOrdersCount(),
            'completed_this_month' => $this->getCompletedThisMonthCount(),
            'active_pm_schedules'  => $this->getActivePmSchedulesCount(),
            'low_stock_parts'      => $this->getLowStockPartsCount(),
        ];
    }

    /**
     * Total work orders with status 'open' or 'in_progress' or 'pending_parts'
     * (i.e. not yet completed or closed).
     */
    public function getOpenWorkOrdersCount(): int
    {
        return Cache::remember('dashboard.kpi.open_work_orders', self::CACHE_TTL, function () {
            return (int) WorkOrder::whereNotIn('status', ['completed', 'closed'])
                ->count();
        });
    }

    /**
     * Work orders that are flagged as overdue (is_overdue = 1) and not yet
     * completed or closed.
     */
    public function getOverdueWorkOrdersCount(): int
    {
        return Cache::remember('dashboard.kpi.overdue_work_orders', self::CACHE_TTL, function () {
            return (int) WorkOrder::where('is_overdue', true)
                ->whereNotIn('status', ['completed', 'closed'])
                ->count();
        });
    }

    /**
     * Work orders with status 'completed' whose completed_at falls within the
     * current calendar month.
     */
    public function getCompletedThisMonthCount(): int
    {
        return Cache::remember('dashboard.kpi.completed_this_month', self::CACHE_TTL, function () {
            return (int) WorkOrder::where('status', 'completed')
                ->whereYear('completed_at', now()->year)
                ->whereMonth('completed_at', now()->month)
                ->count();
        });
    }

    /**
     * PM schedules that are currently active (is_active = 1).
     */
    public function getActivePmSchedulesCount(): int
    {
        return Cache::remember('dashboard.kpi.active_pm_schedules', self::CACHE_TTL, function () {
            return (int) PMSchedule::where('is_active', true)
                ->count();
        });
    }

    /**
     * Parts where current_stock <= minimum_stock_level (low stock condition).
     * Only considers active parts.
     */
    public function getLowStockPartsCount(): int
    {
        return Cache::remember('dashboard.kpi.low_stock_parts', self::CACHE_TTL, function () {
            return (int) Part::where('is_active', true)
                ->whereColumn('current_stock', '<=', 'minimum_stock_level')
                ->count();
        });
    }

    /**
     * Return work-order completion counts grouped by day for the last 30 days.
     *
     * Uses the indexed `completed_at` column and groups by DATE(completed_at)
     * so the chart always has a full 30-day window (days with zero completions
     * are omitted — the frontend fills gaps).
     *
     * @return Collection<int, object{date: string, count: int}>
     */
    public function getTrends(): Collection
    {
        $since = now()->subDays(29)->startOfDay();

        return WorkOrder::where('status', 'completed')
            ->where('completed_at', '>=', $since)
            ->selectRaw('DATE(completed_at) as date, COUNT(*) as count')
            ->groupByRaw('DATE(completed_at)')
            ->orderByRaw('DATE(completed_at)')
            ->get(['date', 'count']);
    }

    /**
     * Return the 10 most recently updated work orders.
     *
     * Eager-loads the related asset and assigned technician so the dashboard
     * can display names without extra queries.
     *
     * @return Collection<int, WorkOrder>
     */
    public function getRecentWorkOrders(): Collection
    {
        return WorkOrder::with(['asset', 'assignedTo'])
            ->select(['id', 'title', 'status', 'priority', 'asset_id', 'assigned_to', 'updated_at'])
            ->orderByDesc('updated_at')
            ->limit(10)
            ->get();
    }

    /**
     * Return PM schedules whose next_due_date falls within the next 7 days.
     *
     * Eager-loads the related asset so the dashboard can display asset names.
     *
     * @return Collection<int, PMSchedule>
     */
    public function getUpcomingPm(): Collection
    {
        return PMSchedule::with('asset')
            ->active()
            ->dueWithinDays(7)
            ->orderBy('next_due_date')
            ->get(['id', 'name', 'asset_id', 'next_due_date', 'frequency_type', 'assigned_to']);
    }
}
