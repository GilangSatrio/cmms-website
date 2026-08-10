<?php

namespace App\Observers;

use App\Models\Part;
use App\Services\AuditLogger;
use App\Services\DashboardCacheInvalidator;
use Illuminate\Support\Facades\Auth;

class PartObserver
{
    public function __construct(
        private readonly AuditLogger $auditLogger,
        private readonly DashboardCacheInvalidator $cacheInvalidator,
    ) {}

    /**
     * Handle the Part "created" event.
     */
    public function created(Part $part): void
    {
        $this->auditLogger->log(
            'part.created',
            Auth::id(),
            'Part',
            $part->id,
            null,
            $part->getAttributes()
        );

        // A new part may affect the low-stock KPI if it starts below minimum.
        $this->cacheInvalidator->invalidatePartKpis();
    }

    /**
     * Handle the Part "updated" event.
     *
     * Distinguishes between a deactivation (is_active changed from true to false)
     * and a general update. Invalidates the low-stock KPI cache when stock
     * levels or the active flag change.
     */
    public function updated(Part $part): void
    {
        $original = $part->getOriginal();
        $changes  = $part->getChanges();

        // Remove Eloquent-managed timestamps from the diff
        unset($changes['updated_at']);

        if (empty($changes)) {
            return;
        }

        // Determine event type: deactivation vs general update
        $isDeactivation = isset($changes['is_active'])
            && ! $changes['is_active']
            && ($original['is_active'] ?? false);

        $eventType = $isDeactivation ? 'part.deactivated' : 'part.updated';

        // Build before/after snapshots limited to changed fields
        $oldValues = array_intersect_key($original, $changes);
        $newValues = $changes;

        $this->auditLogger->log(
            $eventType,
            Auth::id(),
            'Part',
            $part->id,
            $oldValues,
            $newValues
        );

        // Invalidate the low-stock KPI cache when stock levels or active flag change.
        $stockAffected = isset($changes['current_stock'])
            || isset($changes['minimum_stock_level'])
            || isset($changes['is_active']);

        if ($stockAffected) {
            $this->cacheInvalidator->invalidatePartKpis();
        }
    }
}
