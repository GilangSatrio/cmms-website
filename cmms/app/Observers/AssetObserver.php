<?php

namespace App\Observers;

use App\Models\Asset;
use App\Services\AuditLogger;
use Illuminate\Support\Facades\Auth;

class AssetObserver
{
    public function __construct(private readonly AuditLogger $auditLogger) {}

    /**
     * Handle the Asset "created" event.
     */
    public function created(Asset $asset): void
    {
        $this->auditLogger->log(
            'asset.created',
            Auth::id(),
            'Asset',
            $asset->id,
            null,
            $asset->only(['name', 'asset_code', 'category', 'location', 'status'])
        );
    }

    /**
     * Handle the Asset "updated" event.
     *
     * Distinguishes between a deactivation (status changed to 'inactive')
     * and a general update.
     */
    public function updated(Asset $asset): void
    {
        $original = $asset->getOriginal();
        $changes  = $asset->getChanges();

        // Remove Eloquent-managed timestamps from the diff
        unset($changes['updated_at']);

        if (empty($changes)) {
            return;
        }

        // Determine event type: deactivation vs general update
        $isDeactivation = isset($changes['status']) && $changes['status'] === 'inactive'
            && ($original['status'] ?? null) !== 'inactive';

        $eventType = $isDeactivation ? 'asset.deactivated' : 'asset.updated';

        // Build before/after snapshots limited to changed fields
        $oldValues = array_intersect_key($original, $changes);
        $newValues = $changes;

        $this->auditLogger->log(
            $eventType,
            Auth::id(),
            'Asset',
            $asset->id,
            $oldValues,
            $newValues
        );
    }
}
