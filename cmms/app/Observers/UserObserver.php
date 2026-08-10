<?php

namespace App\Observers;

use App\Models\User;
use App\Services\AuditLogger;
use Illuminate\Support\Facades\Auth;

class UserObserver
{
    public function __construct(private readonly AuditLogger $auditLogger)
    {
    }

    /**
     * Handle the User "created" event.
     * Records an audit log entry with the new user's name, email, and role.
     */
    public function created(User $user): void
    {
        $this->auditLogger->log(
            'user.created',
            Auth::id(),
            'User',
            $user->id,
            null,
            $user->only(['name', 'email', 'role'])
        );
    }

    /**
     * Handle the User "updated" event.
     * Detects role changes and deactivation, logging the appropriate event type.
     */
    public function updated(User $user): void
    {
        $dirty = $user->getDirty();
        $original = $user->getOriginal();

        // Determine the most specific event type
        if (array_key_exists('is_active', $dirty) && ! $user->is_active) {
            // User was deactivated
            $this->auditLogger->log(
                'user.deactivated',
                Auth::id(),
                'User',
                $user->id,
                ['is_active' => true],
                ['is_active' => false]
            );
        } elseif (array_key_exists('role', $dirty)) {
            // Role was changed
            $this->auditLogger->log(
                'user.role_changed',
                Auth::id(),
                'User',
                $user->id,
                ['role' => $original['role']],
                ['role' => $user->role]
            );
        } else {
            // General update
            $oldValues = array_intersect_key($original, $dirty);
            $newValues = array_intersect_key($user->getAttributes(), $dirty);

            // Exclude sensitive fields from the snapshot
            unset($oldValues['password'], $newValues['password']);
            unset($oldValues['remember_token'], $newValues['remember_token']);

            if (! empty($newValues)) {
                $this->auditLogger->log(
                    'user.updated',
                    Auth::id(),
                    'User',
                    $user->id,
                    $oldValues ?: null,
                    $newValues
                );
            }
        }
    }
}
