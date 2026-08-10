<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Notification;
use App\Services\NotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class NotificationController extends Controller
{
    public function __construct(
        private readonly NotificationService $notificationService,
    ) {}

    /**
     * GET /api/v1/notifications
     * List notifications for the authenticated user, newest first, paginated.
     */
    public function index(Request $request): JsonResponse
    {
        $userId = Auth::id();

        $paginator = Notification::forUser($userId)
            // Eager-load the polymorphic related record so the frontend can
            // navigate directly to the linked asset/work order without extra
            // round-trips. Column constraints keep the payload lean.
            ->with(['relatedRecord'])
            ->orderByDesc('created_at')
            ->paginate(20);

        return response()->json($paginator);
    }

    /**
     * PATCH /api/v1/notifications/{id}/read
     * Mark a single notification as read.
     */
    public function markRead(int $id): JsonResponse
    {
        $result = $this->notificationService->markAsRead($id, Auth::id());

        if (! $result) {
            return response()->json(['message' => 'Notification not found.'], 404);
        }

        return response()->json(['message' => 'Notification marked as read.']);
    }

    /**
     * PATCH /api/v1/notifications/read-all
     * Mark all notifications as read for the authenticated user.
     */
    public function markAllRead(Request $request): JsonResponse
    {
        $count = $this->notificationService->markAllAsRead(Auth::id());

        return response()->json(['message' => "{$count} notifications marked as read."]);
    }

    /**
     * GET /api/v1/notifications/unread-count
     * Return the unread notification count for the authenticated user.
     */
    public function unreadCount(Request $request): JsonResponse
    {
        $count = $this->notificationService->getUnreadCount(Auth::id());

        return response()->json(['unread_count' => $count]);
    }
}
