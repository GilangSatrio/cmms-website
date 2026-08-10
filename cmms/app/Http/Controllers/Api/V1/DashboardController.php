<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\DashboardService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function __construct(private readonly DashboardService $dashboardService)
    {
    }

    /**
     * GET /api/v1/dashboard/kpis
     *
     * Returns the five KPI counts for the dashboard summary cards.
     */
    public function kpis(Request $request): JsonResponse
    {
        return response()->json($this->dashboardService->getKpis());
    }

    /**
     * GET /api/v1/dashboard/trends
     *
     * Returns work-order completion counts grouped by day for the last 30 days.
     */
    public function trends(Request $request): JsonResponse
    {
        return response()->json($this->dashboardService->getTrends());
    }

    /**
     * GET /api/v1/dashboard/recent-work-orders
     *
     * Returns the 10 most recently updated work orders with asset and assignee.
     */
    public function recentWorkOrders(Request $request): JsonResponse
    {
        return response()->json($this->dashboardService->getRecentWorkOrders());
    }

    /**
     * GET /api/v1/dashboard/upcoming-pm
     *
     * Returns PM schedules due within the next 7 days with their asset.
     */
    public function upcomingPm(Request $request): JsonResponse
    {
        return response()->json($this->dashboardService->getUpcomingPm());
    }
}
