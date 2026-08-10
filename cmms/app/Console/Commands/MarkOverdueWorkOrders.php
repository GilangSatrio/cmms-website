<?php

namespace App\Console\Commands;

use App\Jobs\SendOverdueNotification;
use App\Models\WorkOrder;
use App\Services\AuditLogger;
use App\Services\DashboardCacheInvalidator;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class MarkOverdueWorkOrders extends Command
{
    /**
     * The name and signature of the console command.
     */
    protected $signature = 'cmms:mark-overdue-work-orders';

    /**
     * The console command description.
     */
    protected $description = 'Mark work orders as overdue when past their due date';

    /**
     * Execute the console command.
     */
    public function handle(AuditLogger $auditLogger, DashboardCacheInvalidator $cacheInvalidator): int
    {
        $today = Carbon::today()->toDateString();

        // 1. Bulk UPDATE: set is_overdue = 1 for all qualifying work orders.
        //    This bypasses Eloquent observers, so we must invalidate the dashboard
        //    KPI cache manually after the update.
        $affected = DB::table('work_orders')
            ->where('due_date', '<', $today)
            ->whereNotIn('status', ['completed', 'closed'])
            ->where('is_overdue', 0)
            ->update(['is_overdue' => 1]);

        if ($affected === 0) {
            $this->info('No work orders marked as overdue.');
            return Command::SUCCESS;
        }

        // Invalidate the overdue_work_orders KPI cache since is_overdue flags changed.
        // The bulk UPDATE bypasses Eloquent observers, so we do this explicitly.
        $cacheInvalidator->invalidateWorkOrderKpis();

        // 2. Retrieve the work orders just updated (now is_overdue = 1)
        $overdueWorkOrders = WorkOrder::where('is_overdue', true)
            ->where('due_date', '<', $today)
            ->whereNotIn('status', ['completed', 'closed'])
            ->get();

        // 3. For each newly overdue work order, dispatch notification and write audit log
        foreach ($overdueWorkOrders as $workOrder) {
            try {
                // a. Dispatch overdue notification job (wo.created_by = supervisor)
                SendOverdueNotification::dispatch($workOrder);

                // b. Write audit log entry via AuditLogger service
                $auditLogger->log(
                    eventType:     'work_order.overdue',
                    userId:        null, // system event — no authenticated user
                    auditableType: 'WorkOrder',
                    auditableId:   $workOrder->id,
                    oldValues:     ['is_overdue' => false],
                    newValues:     [
                        'is_overdue' => true,
                        'due_date'   => $workOrder->due_date?->toDateString(),
                        'status'     => $workOrder->status,
                    ],
                    ipAddress:     null,
                    userAgent:     'scheduler/cmms:mark-overdue-work-orders',
                );
            } catch (\Throwable $e) {
                $this->error("Failed to process overdue notification for work order #{$workOrder->id}: {$e->getMessage()}");
            }
        }

        $this->info("Marked {$affected} work order(s) as overdue.");

        return Command::SUCCESS;
    }
}
