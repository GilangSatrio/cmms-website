<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

class AuthService
{
    public function __construct(private readonly AuditLogger $auditLogger) {}

    /**
     * Attempt to authenticate a user.
     *
     * Records a 'user.login' audit log entry on success.
     *
     * @throws ValidationException if credentials are invalid or account is deactivated
     * @return array{user: array{id: int, name: string, email: string, role: string}}
     */
    public function login(string $email, string $password): array
    {
        $user = User::where('email', $email)->first();

        if (! $user) {
            throw ValidationException::withMessages([
                'email' => ['The provided credentials are incorrect.'],
            ]);
        }

        if (! $user->is_active) {
            throw ValidationException::withMessages([
                'email' => ['Account is deactivated.'],
            ]);
        }

        if (! password_verify($password, $user->password)) {
            throw ValidationException::withMessages([
                'email' => ['The provided credentials are incorrect.'],
            ]);
        }

        Auth::login($user);
        request()->session()->regenerate();

        // Audit: record successful login (Requirement 12.1).
        $this->auditLogger->log(
            'user.login',
            $user->id,
            'User',
            $user->id,
            null,
            ['email' => $user->email, 'role' => $user->role]
        );

        return [
            'user' => $user->only(['id', 'name', 'email', 'role']),
        ];
    }

    /**
     * Destroy the current session.
     *
     * Records a 'user.logout' audit log entry before invalidating the session.
     */
    public function logout(): void
    {
        $user = Auth::user();

        if ($user) {
            // Audit: record logout before the session is destroyed (Requirement 12.1).
            $this->auditLogger->log(
                'user.logout',
                $user->id,
                'User',
                $user->id,
                null,
                null
            );
        }

        Auth::logout();
        request()->session()->invalidate();
        request()->session()->regenerateToken();
    }

    /**
     * Return the currently authenticated user, or null.
     */
    public function getCurrentUser(): ?User
    {
        return Auth::user();
    }
}
