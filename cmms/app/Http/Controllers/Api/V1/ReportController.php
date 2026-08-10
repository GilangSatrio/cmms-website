<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\ReportService;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class ReportController extends Controller
{
    public function __construct(private readonly ReportService $reportService)
    {
    }

    /**
     * GET /api/v1/reports/work-orders
     *
     * Query params: date_from, date_to, asset_id, technician_id, type
     */
    public function workOrders(Request $request): JsonResponse
    {
        $filters = $request->only(['date_from', 'date_to', 'asset_id', 'technician_id', 'type']);
        $data    = $this->reportService->workOrderSummary($filters);

        return response()->json(['data' => $data]);
    }

    /**
     * GET /api/v1/reports/asset-history
     *
     * Query params: date_from, date_to, asset_id
     */
    public function assetHistory(Request $request): JsonResponse
    {
        $filters = $request->only(['date_from', 'date_to', 'asset_id']);
        $data    = $this->reportService->assetMaintenanceHistory($filters);

        return response()->json(['data' => $data]);
    }

    /**
     * GET /api/v1/reports/pm-compliance
     *
     * Query params: date_from, date_to, asset_id
     */
    public function pmCompliance(Request $request): JsonResponse
    {
        $filters = $request->only(['date_from', 'date_to', 'asset_id']);
        $data    = $this->reportService->pmComplianceRate($filters);

        return response()->json(['data' => $data]);
    }

    /**
     * GET /api/v1/reports/inventory
     *
     * Query params: date_from, date_to, part_id
     */
    public function inventory(Request $request): JsonResponse
    {
        $filters = $request->only(['date_from', 'date_to', 'part_id']);
        $data    = $this->reportService->inventoryConsumption($filters);

        return response()->json(['data' => $data]);
    }

    /**
     * GET /api/v1/reports/technician-performance
     *
     * Query params: date_from, date_to, technician_id
     */
    public function technicianPerformance(Request $request): JsonResponse
    {
        $filters = $request->only(['date_from', 'date_to', 'technician_id']);
        $data    = $this->reportService->technicianPerformance($filters);

        return response()->json(['data' => $data]);
    }

    /**
     * POST /api/v1/reports/{type}/export
     *
     * Generates a PDF for the given report type and returns it as a download.
     *
     * Valid types: work-orders, asset-history, pm-compliance, inventory,
     *              technician-performance
     *
     * Body params: same filter params as the corresponding GET endpoint.
     */
    public function export(Request $request, string $type): Response|JsonResponse
    {
        $filters = $request->only([
            'date_from', 'date_to',
            'asset_id', 'technician_id', 'part_id', 'type',
        ]);

        switch ($type) {
            case 'work-orders':
                $reportData = $this->reportService->workOrderSummary($filters);
                $title      = 'Work Order Summary Report';
                $html       = $this->buildWorkOrdersHtml($title, $reportData, $filters);
                break;

            case 'asset-history':
                $reportData = $this->reportService->assetMaintenanceHistory($filters);
                $title      = 'Asset Maintenance History Report';
                $html       = $this->buildSimpleTableHtml($title, $reportData, [
                    'asset_code'        => 'Asset Code',
                    'asset_name'        => 'Asset Name',
                    'total_work_orders' => 'Total Work Orders',
                    'total_labor_hours' => 'Total Labor Hours',
                ], $filters);
                break;

            case 'pm-compliance':
                $reportData = $this->reportService->pmComplianceRate($filters);
                $title      = 'PM Compliance Rate Report';
                $html       = $this->buildSimpleTableHtml($title, $reportData, [
                    'asset_name'       => 'Asset Name',
                    'total_pm'         => 'Total PM',
                    'completed_on_time'=> 'Completed On Time',
                    'overdue_count'    => 'Overdue',
                    'compliance_rate'  => 'Compliance Rate (%)',
                ], $filters);
                break;

            case 'inventory':
                $reportData = $this->reportService->inventoryConsumption($filters);
                $title      = 'Inventory Consumption Report';
                $html       = $this->buildSimpleTableHtml($title, $reportData, [
                    'part_number'    => 'Part Number',
                    'part_name'      => 'Part Name',
                    'work_order_id'  => 'Work Order ID',
                    'total_consumed' => 'Total Consumed',
                ], $filters);
                break;

            case 'technician-performance':
                $reportData = $this->reportService->technicianPerformance($filters);
                $title      = 'Technician Performance Report';
                $html       = $this->buildSimpleTableHtml($title, $reportData, [
                    'technician_name'          => 'Technician',
                    'completed_count'          => 'Completed Work Orders',
                    'avg_labor_hours'          => 'Avg Labor Hours',
                    'avg_completion_time_hours'=> 'Avg Completion Time (hrs)',
                ], $filters);
                break;

            default:
                return response()->json([
                    'message' => 'Invalid report type. Valid types: work-orders, asset-history, pm-compliance, inventory, technician-performance.',
                ], 422);
        }

        $filename = $type . '-report-' . now()->format('Y-m-d') . '.pdf';

        $pdf = Pdf::loadHTML($html)->setPaper('a4', 'landscape');

        return $pdf->download($filename);
    }

    // -------------------------------------------------------------------------
    // Private PDF HTML builders
    // -------------------------------------------------------------------------

    /**
     * Build the HTML for the work-orders report, which has multiple sub-tables.
     *
     * @param  string  $title
     * @param  array{by_status: \Illuminate\Support\Collection, by_priority: \Illuminate\Support\Collection, by_type: \Illuminate\Support\Collection, mttr_per_asset: \Illuminate\Support\Collection}  $data
     * @param  array<string, mixed>  $filters
     */
    private function buildWorkOrdersHtml(string $title, array $data, array $filters): string
    {
        $dateRange = $this->formatDateRange($filters);

        $byStatusRows    = $this->renderRows($data['by_status'],    ['status', 'count']);
        $byPriorityRows  = $this->renderRows($data['by_priority'],  ['priority', 'count']);
        $byTypeRows      = $this->renderRows($data['by_type'],      ['type', 'count']);
        $mttrRows        = $this->renderRows($data['mttr_per_asset'], ['asset_code', 'asset_name', 'mttr_hours']);

        return <<<HTML
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font-family: DejaVu Sans, sans-serif; font-size: 11px; color: #222; }
  h1   { font-size: 16px; margin-bottom: 4px; }
  p.subtitle { color: #555; margin-top: 0; margin-bottom: 16px; }
  h2   { font-size: 13px; margin-top: 20px; margin-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th    { background: #2563eb; color: #fff; padding: 6px 8px; text-align: left; }
  td    { padding: 5px 8px; border-bottom: 1px solid #e5e7eb; }
  tr:nth-child(even) td { background: #f9fafb; }
</style>
</head>
<body>
  <h1>{$title}</h1>
  <p class="subtitle">{$dateRange}</p>

  <h2>By Status</h2>
  <table>
    <thead><tr><th>Status</th><th>Count</th></tr></thead>
    <tbody>{$byStatusRows}</tbody>
  </table>

  <h2>By Priority</h2>
  <table>
    <thead><tr><th>Priority</th><th>Count</th></tr></thead>
    <tbody>{$byPriorityRows}</tbody>
  </table>

  <h2>By Type</h2>
  <table>
    <thead><tr><th>Type</th><th>Count</th></tr></thead>
    <tbody>{$byTypeRows}</tbody>
  </table>

  <h2>Mean Time To Repair (MTTR) per Asset</h2>
  <table>
    <thead><tr><th>Asset Code</th><th>Asset Name</th><th>MTTR (hours)</th></tr></thead>
    <tbody>{$mttrRows}</tbody>
  </table>
</body>
</html>
HTML;
    }

    /**
     * Build a generic single-table HTML report.
     *
     * @param  string  $title
     * @param  \Illuminate\Support\Collection<int, object>  $data
     * @param  array<string, string>  $columns  key => label
     * @param  array<string, mixed>   $filters
     */
    private function buildSimpleTableHtml(string $title, $data, array $columns, array $filters): string
    {
        $dateRange = $this->formatDateRange($filters);

        $headerCells = '';
        foreach ($columns as $label) {
            $headerCells .= '<th>' . htmlspecialchars($label) . '</th>';
        }

        $bodyRows = '';
        foreach ($data as $row) {
            $rowArr = (array) $row;
            $bodyRows .= '<tr>';
            foreach (array_keys($columns) as $key) {
                $value     = $rowArr[$key] ?? '';
                $bodyRows .= '<td>' . htmlspecialchars((string) $value) . '</td>';
            }
            $bodyRows .= '</tr>';
        }

        if ($bodyRows === '') {
            $colCount  = count($columns);
            $bodyRows  = "<tr><td colspan=\"{$colCount}\" style=\"text-align:center;color:#888;\">No data available.</td></tr>";
        }

        return <<<HTML
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { font-family: DejaVu Sans, sans-serif; font-size: 11px; color: #222; }
  h1   { font-size: 16px; margin-bottom: 4px; }
  p.subtitle { color: #555; margin-top: 0; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th    { background: #2563eb; color: #fff; padding: 6px 8px; text-align: left; }
  td    { padding: 5px 8px; border-bottom: 1px solid #e5e7eb; }
  tr:nth-child(even) td { background: #f9fafb; }
</style>
</head>
<body>
  <h1>{$title}</h1>
  <p class="subtitle">{$dateRange}</p>
  <table>
    <thead><tr>{$headerCells}</tr></thead>
    <tbody>{$bodyRows}</tbody>
  </table>
</body>
</html>
HTML;
    }

    /**
     * Render a collection of rows as HTML <tr> elements for the given keys.
     *
     * @param  \Illuminate\Support\Collection<int, object>  $rows
     * @param  string[]  $keys
     */
    private function renderRows($rows, array $keys): string
    {
        $html = '';
        foreach ($rows as $row) {
            $rowArr = (array) $row;
            $html  .= '<tr>';
            foreach ($keys as $key) {
                $value  = $rowArr[$key] ?? '';
                $html  .= '<td>' . htmlspecialchars((string) $value) . '</td>';
            }
            $html .= '</tr>';
        }

        if ($html === '') {
            $colCount = count($keys);
            $html     = "<tr><td colspan=\"{$colCount}\" style=\"text-align:center;color:#888;\">No data available.</td></tr>";
        }

        return $html;
    }

    /**
     * Format the date range from filters into a human-readable string.
     *
     * @param  array<string, mixed>  $filters
     */
    private function formatDateRange(array $filters): string
    {
        $from = !empty($filters['date_from']) ? $filters['date_from'] : null;
        $to   = !empty($filters['date_to'])   ? $filters['date_to']   : null;

        if ($from && $to) {
            return "Period: {$from} to {$to}";
        }

        if ($from) {
            return "From: {$from}";
        }

        if ($to) {
            return "Up to: {$to}";
        }

        return 'All dates';
    }
}
