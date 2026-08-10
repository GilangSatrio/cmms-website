<?php

namespace App\Services;

use App\Models\Asset;
use App\Models\InventoryTransaction;
use App\Models\Part;
use App\Models\User;
use App\Models\WorkOrder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class ReportService
{
    // -------------------------------------------------------------------------
    // 11.1 — Report type methods
    // -------------------------------------------------------------------------

    /**
     * Work Order Summary Report.
     *
     * Returns counts broken down by status, priority, and type for the given
     * date range / filters, plus MTTR per asset for completed work orders.
     *
     * Accepted filter keys:
     *   date_from     (string|null) – inclusive lower bound on created_at
     *   date_to       (string|null) – inclusive upper bound on created_at
     *   asset_id      (int|null)
     *   technician_id (int|null)    – maps to assigned_to
     *   type          (string|null) – corrective | preventive | inspection
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     by_status: Collection,
     *     by_priority: Collection,
     *     by_type: Collection,
     *     mttr_per_asset: Collection
     * }
     */
    public function workOrderSummary(array $filters): array
    {
        $query = $this->baseWorkOrderQuery($filters);

        $byStatus = (clone $query)
            ->selectRaw('status, COUNT(*) as count')
            ->groupBy('status')
            ->orderBy('status')
            ->get();

        $byPriority = (clone $query)
            ->selectRaw('priority, COUNT(*) as count')
            ->groupBy('priority')
            ->orderBy('priority')
            ->get();

        $byType = (clone $query)
            ->selectRaw('type, COUNT(*) as count')
            ->groupBy('type')
            ->orderBy('type')
            ->get();

        $mttrPerAsset = $this->calculateMTTR($filters);

        return [
            'by_status'      => $byStatus,
            'by_priority'    => $byPriority,
            'by_type'        => $byType,
            'mttr_per_asset' => $mttrPerAsset,
        ];
    }

    /**
     * Asset Maintenance History Report.
     *
     * Returns work orders grouped by asset with total count and total labour
     * hours for the given date range.
     *
     * Accepted filter keys:
     *   date_from (string|null)
     *   date_to   (string|null)
     *   asset_id  (int|null)
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, object{
     *     asset_id: int,
     *     asset_name: string,
     *     asset_code: string,
     *     total_work_orders: int,
     *     total_labor_hours: float|null
     * }>
     */
    public function assetMaintenanceHistory(array $filters): Collection
    {
        $query = WorkOrder::query()
            ->join('assets', 'work_orders.asset_id', '=', 'assets.id')
            ->selectRaw(
                'work_orders.asset_id,
                 assets.name        AS asset_name,
                 assets.asset_code  AS asset_code,
                 COUNT(work_orders.id)                    AS total_work_orders,
                 SUM(work_orders.actual_labor_hours)      AS total_labor_hours'
            )
            ->groupBy('work_orders.asset_id', 'assets.name', 'assets.asset_code')
            ->orderBy('assets.name');

        $this->applyDateFilters($query, $filters, 'work_orders.created_at');

        if (!empty($filters['asset_id'])) {
            $query->where('work_orders.asset_id', (int) $filters['asset_id']);
        }

        return $query->get();
    }

    /**
     * PM Compliance Rate Report.
     *
     * Returns the percentage of preventive-maintenance work orders that were
     * completed on time (completed_at <= due_date) versus overdue, grouped by
     * asset.
     *
     * Accepted filter keys:
     *   date_from (string|null)
     *   date_to   (string|null)
     *   asset_id  (int|null)
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, object{
     *     asset_id: int,
     *     asset_name: string,
     *     total_pm: int,
     *     completed_on_time: int,
     *     overdue_count: int,
     *     compliance_rate: float
     * }>
     */
    public function pmComplianceRate(array $filters): Collection
    {
        $query = WorkOrder::query()
            ->join('assets', 'work_orders.asset_id', '=', 'assets.id')
            ->where('work_orders.type', 'preventive')
            ->selectRaw(
                'work_orders.asset_id,
                 assets.name AS asset_name,
                 COUNT(work_orders.id) AS total_pm,
                 SUM(
                     CASE
                         WHEN work_orders.status IN (\'completed\', \'closed\')
                              AND work_orders.completed_at IS NOT NULL
                              AND DATE(work_orders.completed_at) <= work_orders.due_date
                         THEN 1 ELSE 0
                     END
                 ) AS completed_on_time,
                 SUM(
                     CASE
                         WHEN work_orders.is_overdue = 1
                              OR (
                                  work_orders.status NOT IN (\'completed\', \'closed\')
                                  AND work_orders.due_date < CURDATE()
                              )
                         THEN 1 ELSE 0
                     END
                 ) AS overdue_count'
            )
            ->groupBy('work_orders.asset_id', 'assets.name')
            ->orderBy('assets.name');

        $this->applyDateFilters($query, $filters, 'work_orders.created_at');

        if (!empty($filters['asset_id'])) {
            $query->where('work_orders.asset_id', (int) $filters['asset_id']);
        }

        return $query->get()->map(function ($row) {
            $total = (int) $row->total_pm;
            $onTime = (int) $row->completed_on_time;

            $row->compliance_rate = $total > 0
                ? round(($onTime / $total) * 100, 2)
                : 0.0;

            return $row;
        });
    }

    /**
     * Inventory Consumption Report.
     *
     * Returns parts consumed (issued) per work order in the given date range,
     * joining inventory_transactions with parts and work_orders.
     *
     * Accepted filter keys:
     *   date_from (string|null)
     *   date_to   (string|null)
     *   part_id   (int|null)
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, object{
     *     part_id: int,
     *     part_name: string,
     *     part_number: string,
     *     work_order_id: int|null,
     *     total_consumed: int
     * }>
     */
    public function inventoryConsumption(array $filters): Collection
    {
        $query = InventoryTransaction::query()
            ->join('parts', 'inventory_transactions.part_id', '=', 'parts.id')
            ->leftJoin('work_orders', 'inventory_transactions.work_order_id', '=', 'work_orders.id')
            ->where('inventory_transactions.transaction_type', 'issue')
            ->selectRaw(
                'inventory_transactions.part_id,
                 parts.name        AS part_name,
                 parts.part_number AS part_number,
                 inventory_transactions.work_order_id,
                 SUM(ABS(inventory_transactions.quantity)) AS total_consumed'
            )
            ->groupBy(
                'inventory_transactions.part_id',
                'parts.name',
                'parts.part_number',
                'inventory_transactions.work_order_id'
            )
            ->orderBy('parts.name');

        $this->applyDateFilters($query, $filters, 'inventory_transactions.created_at');

        if (!empty($filters['part_id'])) {
            $query->where('inventory_transactions.part_id', (int) $filters['part_id']);
        }

        return $query->get();
    }

    /**
     * Technician Performance Report.
     *
     * Returns, per technician: number of work orders completed, average actual
     * labour hours, and average completion time (created_at → completed_at) in
     * hours.
     *
     * Accepted filter keys:
     *   date_from     (string|null)
     *   date_to       (string|null)
     *   technician_id (int|null)
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, object{
     *     technician_id: int,
     *     technician_name: string,
     *     completed_count: int,
     *     avg_labor_hours: float|null,
     *     avg_completion_time_hours: float|null
     * }>
     */
    public function technicianPerformance(array $filters): Collection
    {
        $query = WorkOrder::query()
            ->join('users', 'work_orders.assigned_to', '=', 'users.id')
            ->whereIn('work_orders.status', ['completed', 'closed'])
            ->whereNotNull('work_orders.completed_at')
            ->selectRaw(
                'work_orders.assigned_to                                    AS technician_id,
                 users.name                                                 AS technician_name,
                 COUNT(work_orders.id)                                      AS completed_count,
                 AVG(work_orders.actual_labor_hours)                        AS avg_labor_hours,
                 AVG(
                     TIMESTAMPDIFF(SECOND, work_orders.created_at, work_orders.completed_at)
                 ) / 3600.0                                                 AS avg_completion_time_hours'
            )
            ->groupBy('work_orders.assigned_to', 'users.name')
            ->orderBy('users.name');

        $this->applyDateFilters($query, $filters, 'work_orders.completed_at');

        if (!empty($filters['technician_id'])) {
            $query->where('work_orders.assigned_to', (int) $filters['technician_id']);
        }

        return $query->get();
    }

    // -------------------------------------------------------------------------
    // 11.2 — MTTR calculation
    // -------------------------------------------------------------------------

    /**
     * Calculate Mean Time To Repair (MTTR) per asset.
     *
     * MTTR = AVG(TIMESTAMPDIFF(SECOND, created_at, completed_at)) / 3600
     * for all completed work orders in the date range.
     *
     * Accepted filter keys:
     *   date_from (string|null) – applied to completed_at
     *   date_to   (string|null) – applied to completed_at
     *   asset_id  (int|null)
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, object{
     *     asset_id: int,
     *     asset_name: string,
     *     asset_code: string,
     *     mttr_hours: float
     * }>
     */
    public function calculateMTTR(array $filters): Collection
    {
        $query = WorkOrder::query()
            ->join('assets', 'work_orders.asset_id', '=', 'assets.id')
            ->whereIn('work_orders.status', ['completed', 'closed'])
            ->whereNotNull('work_orders.completed_at')
            ->selectRaw(
                'work_orders.asset_id,
                 assets.name       AS asset_name,
                 assets.asset_code AS asset_code,
                 AVG(
                     TIMESTAMPDIFF(SECOND, work_orders.created_at, work_orders.completed_at)
                 ) / 3600.0        AS mttr_hours'
            )
            ->groupBy('work_orders.asset_id', 'assets.name', 'assets.asset_code')
            ->orderBy('assets.name');

        // Date filters apply to completed_at for MTTR
        $this->applyDateFilters($query, $filters, 'work_orders.completed_at');

        if (!empty($filters['asset_id'])) {
            $query->where('work_orders.asset_id', (int) $filters['asset_id']);
        }

        return $query->get()->map(function ($row) {
            $row->mttr_hours = $row->mttr_hours !== null
                ? round((float) $row->mttr_hours, 4)
                : 0.0;
            return $row;
        });
    }

    // -------------------------------------------------------------------------
    // 11.3 — MTBF calculation
    // -------------------------------------------------------------------------

    /**
     * Calculate Mean Time Between Failures (MTBF) per asset.
     *
     * MTBF = AVG(interval between consecutive corrective work orders) per asset.
     *
     * The interval is measured as the difference in seconds between the
     * created_at timestamps of consecutive corrective work orders for the same
     * asset, ordered chronologically.  The result is returned in hours.
     *
     * Because MySQL/MariaDB does not support window functions in all supported
     * versions, we use a self-join approach:
     *
     *   For each corrective WO (wo1), find the next corrective WO (wo2) on the
     *   same asset where wo2.created_at > wo1.created_at and no other corrective
     *   WO exists between them.  The interval is wo2.created_at - wo1.created_at.
     *   MTBF = AVG(all such intervals) per asset.
     *
     * Accepted filter keys:
     *   date_from (string|null) – applied to wo1.created_at
     *   date_to   (string|null) – applied to wo1.created_at
     *   asset_id  (int|null)
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, object{
     *     asset_id: int,
     *     asset_name: string,
     *     asset_code: string,
     *     mtbf_hours: float
     * }>
     */
    public function calculateMTBF(array $filters): Collection
    {
        // Build the date-range bindings for the outer query
        $bindings = [];
        $dateFromClause = '';
        $dateToClause   = '';

        if (!empty($filters['date_from'])) {
            $dateFromClause = "AND wo1.created_at >= ?";
            $bindings[]     = $filters['date_from'] . ' 00:00:00';
        }

        if (!empty($filters['date_to'])) {
            $dateToClause = "AND wo1.created_at <= ?";
            $bindings[]   = $filters['date_to'] . ' 23:59:59';
        }

        $assetClause = '';
        if (!empty($filters['asset_id'])) {
            $assetClause = "AND wo1.asset_id = ?";
            $bindings[]  = (int) $filters['asset_id'];
        }

        /*
         * Self-join strategy:
         *
         * wo1  = the "current" failure work order
         * wo2  = the "next" failure work order on the same asset
         *
         * The NOT EXISTS sub-query ensures wo2 is the *immediately* next one
         * (no other corrective WO exists between wo1 and wo2 for the same asset).
         */
        $sql = "
            SELECT
                wo1.asset_id,
                a.name       AS asset_name,
                a.asset_code AS asset_code,
                AVG(
                    TIMESTAMPDIFF(SECOND, wo1.created_at, wo2.created_at)
                ) / 3600.0   AS mtbf_hours
            FROM work_orders wo1
            JOIN work_orders wo2
                ON  wo2.asset_id   = wo1.asset_id
                AND wo2.type       = 'corrective'
                AND wo2.created_at > wo1.created_at
            JOIN assets a
                ON  a.id = wo1.asset_id
            WHERE wo1.type = 'corrective'
              {$dateFromClause}
              {$dateToClause}
              {$assetClause}
              AND NOT EXISTS (
                  SELECT 1
                  FROM work_orders wo3
                  WHERE wo3.asset_id   = wo1.asset_id
                    AND wo3.type       = 'corrective'
                    AND wo3.created_at > wo1.created_at
                    AND wo3.created_at < wo2.created_at
              )
            GROUP BY wo1.asset_id, a.name, a.asset_code
            ORDER BY a.name
        ";

        $rows = DB::select($sql, $bindings);

        return collect($rows)->map(function ($row) {
            $row->mtbf_hours = $row->mtbf_hours !== null
                ? round((float) $row->mtbf_hours, 4)
                : 0.0;
            return $row;
        });
    }

    // -------------------------------------------------------------------------
    // Private helpers
    // -------------------------------------------------------------------------

    /**
     * Return a base WorkOrder query builder with common filters applied.
     *
     * Supported keys: date_from, date_to, asset_id, technician_id, type.
     *
     * @param  array<string, mixed>  $filters
     * @return \Illuminate\Database\Eloquent\Builder<WorkOrder>
     */
    private function baseWorkOrderQuery(array $filters)
    {
        $query = WorkOrder::query();

        $this->applyDateFilters($query, $filters, 'created_at');

        if (!empty($filters['asset_id'])) {
            $query->where('asset_id', (int) $filters['asset_id']);
        }

        if (!empty($filters['technician_id'])) {
            $query->where('assigned_to', (int) $filters['technician_id']);
        }

        if (!empty($filters['type'])) {
            $query->where('type', $filters['type']);
        }

        return $query;
    }

    /**
     * Apply date_from / date_to filters to a query builder on the given column.
     *
     * date_from is treated as the start of the day (00:00:00).
     * date_to   is treated as the end of the day (23:59:59).
     *
     * @param  \Illuminate\Database\Query\Builder|\Illuminate\Database\Eloquent\Builder  $query
     * @param  array<string, mixed>  $filters
     * @param  string  $column
     * @return void
     */
    private function applyDateFilters($query, array $filters, string $column): void
    {
        if (!empty($filters['date_from'])) {
            $query->where($column, '>=', $filters['date_from'] . ' 00:00:00');
        }

        if (!empty($filters['date_to'])) {
            $query->where($column, '<=', $filters['date_to'] . ' 23:59:59');
        }
    }
}
