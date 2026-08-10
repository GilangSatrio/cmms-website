<?php

namespace App\Console\Commands;

use App\Jobs\SendWorkOrderNotification;
use App\Models\PMSchedule;
use App\Models\User;
use App\Models\WorkOrder;
use App\Services\AuditLogger;
use App\Services\PMScheduleService;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class GeneratePMWorkOrders extends Command
{
    /**
     * The name and signature of the console command.
     */
    protected $signature = 'cmms:generate-pm-work-orders';

    /**
     * The console command description.
     */
    protected $description = 'Generate work orders for PM schedules due today or earlier';

    /**
     * Execute the console command.
     */
    public function handle(PMScheduleService $pmScheduleService, AuditLogger $auditLogger): int
    {
        $today = Carbon::today();

        // Resolve a system user ID for created_by (FK constraint requires a valid user).
        // Use the first active administrator as the system actor.
        $systemUserId = User::where('role', 'administrator')
            ->where('is_active', true)
            ->value('id');

        if ($systemUserId === null) {
            $this->error('No active administrator found. Cannot generate PM work orders (created_by FK requires a valid user).');
            return Command::FAILURE;
        }

        // 1. Query active PM schedules with next_due_date <= today
        $schedules = PMSchedule::with(['checklistItems'])
            ->where('is_active', true)
            ->whereDate('next_due_date', '<=', $today)
            ->get();

        if ($schedules->isEmpty()) {
            $this->info('No PM schedules due today or earlier. Nothing to generate.');
            return Command::SUCCESS;
        }

        $generated = 0;
        $failed    = 0;

        foreach ($schedules as $schedule) {
            try {
                DB::transaction(function () use ($schedule, $pmScheduleService, $auditLogger, $systemUserId, &$generated) {
                    // a. INSERT work order
                    $workOrder = WorkOrder::create([
                        'title'          => $schedule->name,
                        'asset_id'       => $schedule->asset_id,
                        'priority'       => 'medium',
                        'type'           => 'preventive',
                        'status'         => 'open',
                        'assigned_to'    => $schedule->assigned_to,
                        'created_by'     => $systemUserId, // system-generated; uses admin as actor
                        'due_date'       => $schedule->next_due_date,
                        'pm_schedule_id' => $schedule->id,
                    ]);

                    // b. Copy pm_checklist_items into the work order.
                    //    No separate work_order_checklist_items table exists in the schema.
                    //    Checklist items are accessible via the pm_schedule_id relationship.
                    //    If checklist items exist, embed them in the completion_note field
                    //    so technicians can see the checklist when working the order.
                    if ($schedule->checklistItems->isNotEmpty()) {
                        $checklistText = "Checklist:\n" . $schedule->checklistItems
                            ->sortBy('sort_order')
                            ->map(fn ($item) => "- {$item->description}")
                            ->implode("\n");

                        $workOrder->update(['completion_note' => $checklistText]);
                    }

                    // c. UPDATE pm_schedules: advance next_due_date and set last_generated_at
                    $nextDue = $pmScheduleService->calculateNextDue(
                        $schedule->frequency_type,
                        $schedule->frequency_days,
                        Carbon::parse($schedule->next_due_date)->toDateString()
                    );

                    $schedule->update([
                        'next_due_date'     => $nextDue,
                        'last_generated_at' => now(),
                    ]);

                    // d. Dispatch notification job (notifies assigned_to and supervisor)
                    SendWorkOrderNotification::dispatch($workOrder, 'work_order.created');

                    // e. Write audit log entry via AuditLogger service
                    $auditLogger->log(
                        eventType:     'pm.work_order_generated',
                        userId:        null, // system event — no authenticated user
                        auditableType: 'WorkOrder',
                        auditableId:   $workOrder->id,
                        oldValues:     null,
                        newValues:     [
                            'work_order_id'  => $workOrder->id,
                            'pm_schedule_id' => $schedule->id,
                            'title'          => $workOrder->title,
                            'asset_id'       => $workOrder->asset_id,
                            'assigned_to'    => $workOrder->assigned_to,
                            'due_date'       => $workOrder->due_date?->toDateString(),
                            'next_due_date'  => $nextDue,
                        ],
                        ipAddress:     null,
                        userAgent:     'scheduler/cmms:generate-pm-work-orders',
                    );

                    $generated++;
                });
            } catch (\Throwable $e) {
                $failed++;
                $this->error(
                    "Failed to generate work order for PM schedule #{$schedule->id} " .
                    "({$schedule->name}): {$e->getMessage()}"
                );
            }
        }

        $this->info("Generated {$generated} work order(s) from PM schedules.");

        if ($failed > 0) {
            $this->warn("{$failed} PM schedule(s) failed to generate work orders. Check the log for details.");
            return Command::FAILURE;
        }

        return Command::SUCCESS;
    }
}
