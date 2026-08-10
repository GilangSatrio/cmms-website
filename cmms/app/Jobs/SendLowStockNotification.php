<?php

namespace App\Jobs;

use App\Models\Part;
use App\Models\User;
use App\Services\NotificationService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class SendLowStockNotification implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public function __construct(
        public readonly Part $part,
    ) {}

    public function handle(NotificationService $notificationService): void
    {
        $part = $this->part;

        $recipients = User::whereIn('role', ['supervisor', 'administrator'])
            ->where('is_active', true)
            ->get();

        foreach ($recipients as $user) {
            $notificationService->send(
                $user->id,
                'inventory.low_stock',
                "Low Stock Alert: {$part->name}",
                "Part '{$part->name}' (#{$part->part_number}) stock is {$part->current_stock} {$part->unit_of_measure}, at or below minimum level of {$part->minimum_stock_level}.",
                'Part',
                $part->id
            );
        }
    }
}
