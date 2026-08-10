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

class SendWorkOrderNotification implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /**
     * Create a new job instance.
     *
     * @param WorkOrder $workOrder  The work order that triggered the event.
     * @param string    $eventType  The event type (e.g. 'work_order.created', 'work_order.status_changed').
     */
    public function __construct(
        public readonly WorkOrder $workOrder,
        public readonly string $eventType,
    ) {}

    /**
     * Execute the job.
     *
     * Sends notifications to the assigned technician and the work order creator
     * via the NotificationService.
     */
    public function handle(NotificationService $notificationService): void
    {
        $workOrder = $this->workOrder;
        $eventType = $this->eventType;

        // Build notification payload
        $title   = $this->buildTitle($eventType, $workOrder);
        $message = $this->buildMessage($eventType, $workOrder);

        $recipientIds = array_unique(array_filter([
            $workOrder->assigned_to,
            $workOrder->created_by,
        ]));

        foreach ($recipientIds as $userId) {
            $notificationService->send(
                $userId,
                $eventType,
                $title,
                $message,
                'WorkOrder',
                $workOrder->id
            );
        }

        if ($this->shouldSendEmail() && $workOrder->priority === 'critical') {
            $this->sendEmailToRecipients($recipientIds, $title, $message);
        }
    }

    /**
     * Build a human-readable notification title for the given event type.
     */
    private function buildTitle(string $eventType, WorkOrder $workOrder): string
    {
        return match ($eventType) {
            'work_order.created'        => "New Work Order: {$workOrder->title}",
            'work_order.status_changed' => "Work Order Status Updated: {$workOrder->title}",
            default                     => "Work Order Update: {$workOrder->title}",
        };
    }

    /**
     * Build a human-readable notification message for the given event type.
     */
    private function buildMessage(string $eventType, WorkOrder $workOrder): string
    {
        return match ($eventType) {
            'work_order.created'        => "A new work order '{$workOrder->title}' has been created with status '{$workOrder->status}'.",
            'work_order.status_changed' => "Work order '{$workOrder->title}' status has changed to '{$workOrder->status}'.",
            default                     => "Work order '{$workOrder->title}' has been updated.",
        };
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
                    '[SendWorkOrderNotification] Email delivery failed',
                    ['user_id' => $user->id, 'error' => $e->getMessage()]
                );
            }
        }
    }
}
