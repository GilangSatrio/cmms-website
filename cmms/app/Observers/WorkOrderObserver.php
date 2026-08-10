<?php

namespace App\Observers;

use App\Jobs\SendWorkOrderNotification;
use App\Models\WorkOrder;
use App\Services\AuditLogger;
use App\Services\DashboardCacheInvalidator;
use Illuminate\Support\Facades\Auth;

class WorkOrderObserver
{
    public function __construct(
        private readonly AuditLogger $auditLogger,
        private readonly DashboardCacheInvalidator $cacheInvalidator,
    ) {}

    /**
     * Handle the WorkOrder "created" event.
     * Logs the creation, dispatches a notification job, and invalidates
     * the dashboard KPI cache (open work orders count changes).
     */
    public function created(WorkOrder $workOrder): void
    {
        $this->auditLogger->log(
            'work_order.created',
            Auth::id(),
            'WorkOrder',
            $workOrder->id,
            null,
            $workOrder->only([
                'title', 'asset_id', 'priority', 'type',
                'status', 'assigned_to', 'due_date',
            ])
        );

        SendWorkOrderNotification::dispatch($workOrder, 'work_order.created');

        // A new open work order affects the open_work_orders KPI.
        $this->cacheInvalidator->invalidateWorkOrderKpis();
    }

    /**
     * Handle the WorkOrder "updated" event.
     * Detects status changes and logs the appropriate event type.
     * Dispatches a notification job on status changes.
     * Invalidates dashboard KPI cache when status or is_overdue changes.
     */
    public function updated(WorkOrder $workOrder): void
    {
        $original = $workOrder->getOriginal();
        $changes  = $workOrder->getChanges();

        // Remove Eloquent-managed timestamps from the diff
        unset($changes['updated_at']);

        if (empty($changes)) {
            return;
        }

        $statusChanged   = isset($changes['status']);
        $overdueChanged  = isset($changes['is_overdue']);

        if ($statusChanged) {
            $this->auditLogger->log(
                'work_order.status_changed',
                Auth::id(),
                'WorkOrder',
                $workOrder->id,
                ['status' => $original['status'] ?? null],
                ['status' => $changes['status']]
            );

            SendWorkOrderNotification::dispatch($workOrder, 'work_order.status_changed');
        } else {
            $oldValues = array_intersect_key($original, $changes);
            $newValues = $changes;

            $this->auditLogger->log(
                'work_order.updated',
                Auth::id(),
                'WorkOrder',
                $workOrder->id,
                $oldValues ?: null,
                $newValues
            );
        }

        // Invalidate KPI cache whenever status or overdue flag changes, as
        // these directly affect the open/overdue/completed KPI counts.
        if ($statusChanged || $overdueChanged) {
            $this->cacheInvalidator->invalidateWorkOrderKpis();
        }
    }
}
