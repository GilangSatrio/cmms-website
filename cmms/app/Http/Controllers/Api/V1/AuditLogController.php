<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditLogController extends Controller
{
    /**
     * GET /api/v1/audit-logs
     *
     * Returns a cursor-paginated, filterable list of audit log entries.
     * Cursor pagination is used instead of offset pagination because the
     * audit_logs table can grow to hundreds of thousands of rows; cursor
     * pagination avoids expensive COUNT(*) queries and maintains consistent
     * performance regardless of dataset size (Requirement 12.4 / 12.5).
     *
     * Query parameters:
     *   user_id         (int)    Filter by the acting user's ID.
     *   event_type      (string) Exact event type or comma-separated list.
     *   date_from       (date)   Inclusive start date (YYYY-MM-DD).
     *   date_to         (date)   Inclusive end date (YYYY-MM-DD).
     *   auditable_type  (string) Polymorphic model name, e.g. 'WorkOrder'.
     *   auditable_id    (int)    Polymorphic record ID (requires auditable_type).
     *   cursor          (string) Opaque cursor token from a previous response.
     *   per_page        (int)    Records per page (default 50, max 100).
     *
     * @param  Request  $request
     * @return JsonResponse
     */
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'user_id'        => ['nullable', 'integer', 'min:1'],
            'event_type'     => ['nullable', 'string', 'max:500'],
            'date_from'      => ['nullable', 'date_format:Y-m-d'],
            'date_to'        => ['nullable', 'date_format:Y-m-d', 'after_or_equal:date_from'],
            'auditable_type' => ['nullable', 'string', 'max:100'],
            'auditable_id'   => ['nullable', 'integer', 'min:1'],
            'per_page'       => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $perPage = (int) $request->input('per_page', 50);

        $query = AuditLog::query()
            ->with(['user:id,name,email'])
            ->scopeForUser($request->integer('user_id') ?: null)
            ->scopeForEventType($request->input('event_type'))
            ->scopeForAuditable(
                $request->input('auditable_type'),
                $request->integer('auditable_id') ?: null
            )
            ->scopeInDateRange(
                $request->input('date_from'),
                $request->input('date_to')
            )
            ->orderByDesc('id'); // Stable cursor ordering by PK

        // Cursor-based pagination: avoids COUNT(*) on large tables.
        $paginated = $query->cursorPaginate($perPage);

        // Transform each entry for the frontend.
        $items = $paginated->getCollection()->map(function (AuditLog $log) {
            return [
                'id'             => $log->id,
                'event_type'     => $log->event_type,
                'user'           => $log->user
                    ? ['id' => $log->user->id, 'name' => $log->user->name, 'email' => $log->user->email]
                    : null,
                'auditable_type' => $log->auditable_type,
                'auditable_id'   => $log->auditable_id,
                'old_values'     => $log->old_values,
                'new_values'     => $log->new_values,
                'ip_address'     => $log->ip_address,
                'created_at'     => $log->created_at?->toIso8601String(),
            ];
        });

        return response()->json([
            'data'          => $items,
            'next_cursor'   => $paginated->nextCursor()?->encode(),
            'prev_cursor'   => $paginated->previousCursor()?->encode(),
            'next_page_url' => $paginated->nextPageUrl(),
            'prev_page_url' => $paginated->previousPageUrl(),
            'per_page'      => $perPage,
        ]);
    }
}
