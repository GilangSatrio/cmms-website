<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class AuditLog extends Model
{
    public $timestamps = false;

    /**
     * Disable update and delete to enforce append-only behaviour.
     */
    protected $fillable = [
        'user_id',
        'event_type',
        'auditable_type',
        'auditable_id',
        'old_values',
        'new_values',
        'ip_address',
        'user_agent',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'old_values' => 'array',
            'new_values' => 'array',
            'created_at' => 'datetime',
        ];
    }

    /**
     * Prevent updates — audit logs are append-only.
     */
    public function save(array $options = []): bool
    {
        if (! $this->exists) {
            return parent::save($options);
        }

        throw new \LogicException('Audit log entries are immutable and cannot be updated.');
    }

    /**
     * Prevent deletion — audit logs are append-only.
     */
    public function delete(): bool|null
    {
        throw new \LogicException('Audit log entries are immutable and cannot be deleted.');
    }

    // -------------------------------------------------------------------------
    // Relationships
    // -------------------------------------------------------------------------

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function auditable()
    {
        return $this->morphTo();
    }

    // -------------------------------------------------------------------------
    // Query scopes
    // -------------------------------------------------------------------------

    /**
     * Filter by user ID.
     *
     * @param  Builder  $query
     * @param  int|null  $userId
     * @return Builder
     */
    public function scopeForUser(Builder $query, ?int $userId): Builder
    {
        if ($userId === null) {
            return $query;
        }

        return $query->where('user_id', $userId);
    }

    /**
     * Filter by event type (exact match or comma-separated list).
     *
     * @param  Builder  $query
     * @param  string|null  $eventType
     * @return Builder
     */
    public function scopeForEventType(Builder $query, ?string $eventType): Builder
    {
        if ($eventType === null || $eventType === '') {
            return $query;
        }

        $types = array_filter(array_map('trim', explode(',', $eventType)));

        return count($types) === 1
            ? $query->where('event_type', $types[0])
            : $query->whereIn('event_type', $types);
    }

    /**
     * Filter by auditable type and optional ID.
     *
     * @param  Builder  $query
     * @param  string|null  $auditableType
     * @param  int|null  $auditableId
     * @return Builder
     */
    public function scopeForAuditable(Builder $query, ?string $auditableType, ?int $auditableId): Builder
    {
        if ($auditableType === null || $auditableType === '') {
            return $query;
        }

        $query->where('auditable_type', $auditableType);

        if ($auditableId !== null) {
            $query->where('auditable_id', $auditableId);
        }

        return $query;
    }

    /**
     * Filter by date range (inclusive).
     *
     * @param  Builder  $query
     * @param  string|null  $from  ISO 8601 date string.
     * @param  string|null  $to    ISO 8601 date string.
     * @return Builder
     */
    public function scopeInDateRange(Builder $query, ?string $from, ?string $to): Builder
    {
        if ($from !== null && $from !== '') {
            $query->where('created_at', '>=', $from);
        }

        if ($to !== null && $to !== '') {
            $query->where('created_at', '<=', $to . ' 23:59:59');
        }

        return $query;
    }
}
