<?php

namespace App\Jobs;

use App\Models\User;
use App\Models\WorkOrder;
use App\Services\NotificationService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

class SendOverdueNotification implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /**
     * Create a new job instance.
     *
     * @param WorkOrder $workOrder  The overdue work order.
     */
    public function __construct(
        public readonly WorkOrder $workOrder,
    ) {}

    /**
     * Execute the job.
     */
    public function handle(NotificationService $notificationService): void
    {
        $workOrder = $this->workOrder;

        $recipientIds = array_unique(array_filter([
            $workOrder->created_by,
            $workOrder->assigned_to,
        ]));

        foreach ($recipientIds as $userId) {
            $notificationService->send(
                $userId,
                'work_order.overdue',
                "Overdue Work Order: {$workOrder->title}",
                "Work order '{$workOrder->title}' was due on {$workOrder->due_date->format('Y-m-d')} and is now overdue.",
                'WorkOrder',
                $workOrder->id
            );
        }

        if ($this->shouldSendEmail()) {
            $subject = "Overdue Work Order: {$workOrder->title}";
            $body    = "Work order '{$workOrder->title}' was due on {$workOrder->due_date->format('Y-m-d')} and is now overdue.";
            $this->sendEmailToRecipients($recipientIds, $subject, $body);
        }
    }

    /**
     * Determine whether email delivery should be attempted based on the
     * configured mail driver.  Returns false for the two "null" drivers used
     * in development and testing ('log' and 'array').
     */
    private function shouldSendEmail(): bool
    {
        $driver = config('mail.default', 'log');
        return ! in_array($driver, ['log', 'array'], true);
    }

    /**
     * Send a plain-text email to each user in the given list.
     * Delivery failures are logged as warnings and do not fail the job.
     *
     * @param array<int> $userIds
     */
    private function sendEmailToRecipients(array $userIds, string $subject, string $body): void
    {
        $users = User::whereIn('id', $userIds)->get();
        foreach ($users as $user) {
            try {
                Mail::raw($body, function ($message) use ($user, $subject) {
                    $message->to($user->email, $user->name)->subject($subject);
                });
            } catch (\Throwable $e) {
                // Log but do not fail the job if email delivery fails
                Log::warning(
                    '[SendOverdueNotification] Email delivery failed',
                    ['user_id' => $user->id, 'error' => $e->getMessage()]
                );
            }
        }
    }
}
