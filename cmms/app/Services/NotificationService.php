<?php

namespace App\Services;

use App\Models\Notification;

class NotificationService
{
    /**
     * Create and persist a new notification for a user.
     */
    public function send(
        int $userId,
        string $type,
        string $title,
        string $message,
        ?string $relatedType = null,
        ?int $relatedId = null
    ): Notification {
        return Notification::create([
            'user_id'      => $userId,
            'type'         => $type,
            'title'        => $title,
            'message'      => $message,
            'related_type' => $relatedType,
            'related_id'   => $relatedId,
            'is_read'      => false,
            'created_at'   => now(),
        ]);
    }

    /**
     * Mark a single notification as read.
     *
     * Only marks the notification if it belongs to the given user,
     * preventing users from marking other users' notifications.
     *
     * @return bool True if found and updated, false if not found.
     */
    public function markAsRead(int $notificationId, int $userId): bool
    {
        $notification = Notification::where('id', $notificationId)
            ->where('user_id', $userId)
            ->first();

        if (! $notification) {
            return false;
        }

        $notification->is_read = true;
        $notification->read_at = now();
        $notification->save();

        return true;
    }

    /**
     * Mark all unread notifications for a user as read.
     *
     * @return int The number of records updated.
     */
    public function markAllAsRead(int $userId): int
    {
        return Notification::forUser($userId)
            ->unread()
            ->update([
                'is_read' => true,
                'read_at' => now(),
            ]);
    }

    /**
     * Get the count of unread notifications for a user.
     */
    public function getUnreadCount(int $userId): int
    {
        return Notification::forUser($userId)
            ->unread()
            ->count();
    }
}
