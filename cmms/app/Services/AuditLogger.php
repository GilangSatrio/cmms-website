<?php

namespace App\Services;

use App\Models\AuditLog;
use Illuminate\Support\Facades\Request;

class AuditLogger
{
    /**
     * Record an audit log entry.
     *
     * IP address and user-agent are captured automatically from the current
     * HTTP request when not explicitly provided. This covers all web-request
     * contexts (controllers, observers, jobs triggered synchronously).
     *
     * @param  string       $eventType      e.g. 'work_order.created'
     * @param  int|null     $userId         The acting user (null for system events).
     * @param  string|null  $auditableType  Polymorphic model class name, e.g. 'WorkOrder'.
     * @param  int|null     $auditableId    Primary key of the auditable record.
     * @param  array|null   $oldValues      Before-state snapshot (changed fields only).
     * @param  array|null   $newValues      After-state snapshot (changed fields only).
     * @param  string|null  $ipAddress      Override; defaults to the current request IP.
     * @param  string|null  $userAgent      Override; defaults to the current request UA.
     * @return AuditLog
     */
    public function log(
        string $eventType,
        ?int $userId,
        ?string $auditableType,
        ?int $auditableId,
        ?array $oldValues = null,
        ?array $newValues = null,
        ?string $ipAddress = null,
        ?string $userAgent = null
    ): AuditLog {
        // Auto-capture request context when running inside an HTTP request.
        if ($ipAddress === null && app()->runningInConsole() === false) {
            $ipAddress = Request::ip();
        }

        if ($userAgent === null && app()->runningInConsole() === false) {
            $userAgent = substr((string) Request::userAgent(), 0, 500);
        }

        return AuditLog::create([
            'user_id'        => $userId,
            'event_type'     => $eventType,
            'auditable_type' => $auditableType,
            'auditable_id'   => $auditableId,
            'old_values'     => $oldValues,
            'new_values'     => $newValues,
            'ip_address'     => $ipAddress,
            'user_agent'     => $userAgent,
            'created_at'     => now(),
        ]);
    }
}
