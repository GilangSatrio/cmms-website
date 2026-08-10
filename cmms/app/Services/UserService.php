<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

class UserService
{
    /**
     * Return a paginated list of users, optionally filtered by role and/or is_active.
     *
     * @param  array{role?: string, is_active?: bool|int}  $filters
     */
    public function list(array $filters = []): LengthAwarePaginator
    {
        // Eager-load relationships accessed in the user list view to prevent N+1 queries.
        // User has no heavy relationships on the list view, but we select only the
        // columns needed so the query stays lean.
        $query = User::query()->select(['id', 'name', 'email', 'role', 'is_active', 'created_at', 'updated_at']);

        if (isset($filters['role'])) {
            $query->where('role', $filters['role']);
        }

        if (isset($filters['is_active'])) {
            $query->where('is_active', (bool) $filters['is_active']);
        }

        return $query->orderBy('name')->paginate(50);
    }

    /**
     * Create a new user account.
     *
     * @param  array{name: string, email: string, password: string, role: string}  $data
     * @throws ValidationException  When the email address is already taken.
     */
    public function create(array $data): User
    {
        // Validate unique email at the service layer
        if (User::where('email', $data['email'])->exists()) {
            throw ValidationException::withMessages([
                'email' => ['The email address is already in use.'],
            ]);
        }

        return User::create([
            'name'      => $data['name'],
            'email'     => $data['email'],
            'password'  => Hash::make($data['password'], ['rounds' => 12]),
            'role'      => $data['role'],
            'is_active' => $data['is_active'] ?? true,
        ]);
    }

    /**
     * Update an existing user account.
     *
     * @param  array{name?: string, email?: string, role?: string, is_active?: bool}  $data
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     * @throws ValidationException  When the new email is already taken by another user.
     */
    public function update(int $id, array $data): User
    {
        $user = User::findOrFail($id);

        // Validate unique email, excluding the current user
        if (isset($data['email']) && $data['email'] !== $user->email) {
            if (User::where('email', $data['email'])->where('id', '!=', $id)->exists()) {
                throw ValidationException::withMessages([
                    'email' => ['The email address is already in use.'],
                ]);
            }
        }

        $user->fill(array_filter($data, fn ($v) => $v !== null));
        $user->save();

        return $user->fresh();
    }

    /**
     * Deactivate a user account and immediately invalidate all their active sessions.
     *
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     */
    public function deactivate(int $id): void
    {
        $user = User::findOrFail($id);

        $user->is_active = false;
        $user->save();

        // Invalidate all active sessions for this user
        DB::table('sessions')->where('user_id', $id)->delete();
    }

    /**
     * Change a user's password after verifying the current password.
     *
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     * @throws ValidationException  When the current password is incorrect.
     */
    public function changePassword(int $id, string $currentPassword, string $newPassword): void
    {
        $user = User::findOrFail($id);

        if (! Hash::check($currentPassword, $user->password)) {
            throw ValidationException::withMessages([
                'current_password' => ['The current password is incorrect.'],
            ]);
        }

        $user->password = Hash::make($newPassword, ['rounds' => 12]);
        $user->save();
    }

    /**
     * Update a user's own profile (name and/or email).
     *
     * @param  array{name?: string, email?: string}  $data
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     * @throws ValidationException  When the new email is already taken by another user.
     */
    public function updateProfile(int $id, array $data): User
    {
        $user = User::findOrFail($id);

        // Validate unique email, excluding the current user
        if (isset($data['email']) && $data['email'] !== $user->email) {
            if (User::where('email', $data['email'])->where('id', '!=', $id)->exists()) {
                throw ValidationException::withMessages([
                    'email' => ['The email address is already in use.'],
                ]);
            }
        }

        $allowed = array_intersect_key($data, array_flip(['name', 'email']));
        $user->fill($allowed);
        $user->save();

        return $user->fresh();
    }
}
