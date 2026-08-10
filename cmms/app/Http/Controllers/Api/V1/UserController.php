<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\SanitizesInput;
use App\Models\User;
use App\Services\UserService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class UserController extends Controller
{
    use SanitizesInput;
    public function __construct(private readonly UserService $userService)
    {
    }

    // -------------------------------------------------------------------------
    // GET /api/v1/users
    // -------------------------------------------------------------------------

    /**
     * Return a paginated list of users.
     * Supports optional query parameters: role, is_active.
     */
    public function index(Request $request): JsonResponse
    {
        $filters = array_filter([
            'role'      => $request->query('role'),
            'is_active' => $request->has('is_active')
                ? filter_var($request->query('is_active'), FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE)
                : null,
        ], fn ($v) => $v !== null);

        $paginator = $this->userService->list($filters);

        return response()->json($paginator);
    }

    // -------------------------------------------------------------------------
    // POST /api/v1/users
    // -------------------------------------------------------------------------

    /**
     * Create a new user account.
     */
    public function store(Request $request): JsonResponse
    {
        $input = $this->sanitizeTextFields($request->all(), ['name', 'email']);

        $validated = validator($input, [
            'name'      => ['required', 'string', 'max:255'],
            'email'     => ['required', 'email', 'max:255'],
            'password'  => ['required', 'string', 'min:8'],
            'role'      => ['required', Rule::in(['technician', 'supervisor', 'administrator'])],
            'is_active' => ['sometimes', 'boolean'],
        ])->validate();

        try {
            $user = $this->userService->create($validated);
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $user], 201);
    }

    // -------------------------------------------------------------------------
    // GET /api/v1/users/{id}
    // -------------------------------------------------------------------------

    /**
     * Return a single user by ID.
     */
    public function show(int $id): JsonResponse
    {
        $user = User::findOrFail($id);

        return response()->json(['data' => $user]);
    }

    // -------------------------------------------------------------------------
    // PUT /api/v1/users/{id}
    // -------------------------------------------------------------------------

    /**
     * Update an existing user account.
     */
    public function update(Request $request, int $id): JsonResponse
    {
        $input = $this->sanitizeTextFields($request->all(), ['name', 'email']);

        $validated = validator($input, [
            'name'      => ['sometimes', 'string', 'max:255'],
            'email'     => ['sometimes', 'email', 'max:255'],
            'role'      => ['sometimes', Rule::in(['technician', 'supervisor', 'administrator'])],
            'is_active' => ['sometimes', 'boolean'],
        ])->validate();

        try {
            $user = $this->userService->update($id, $validated);
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $user]);
    }

    // -------------------------------------------------------------------------
    // PATCH /api/v1/users/{id}/deactivate
    // -------------------------------------------------------------------------

    /**
     * Deactivate a user account and invalidate all their sessions.
     */
    public function deactivate(int $id): JsonResponse
    {
        $this->userService->deactivate($id);

        return response()->json(['message' => 'User deactivated successfully.']);
    }

    // -------------------------------------------------------------------------
    // PUT /api/v1/users/profile
    // -------------------------------------------------------------------------

    /**
     * Update the authenticated user's own profile (name and/or email).
     */
    public function updateProfile(Request $request): JsonResponse
    {
        $input = $this->sanitizeTextFields($request->all(), ['name', 'email']);

        $validated = validator($input, [
            'name'  => ['sometimes', 'string', 'max:255'],
            'email' => ['sometimes', 'email', 'max:255'],
        ])->validate();

        try {
            $user = $this->userService->updateProfile(Auth::id(), $validated);
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $user]);
    }

    // -------------------------------------------------------------------------
    // PUT /api/v1/users/password
    // -------------------------------------------------------------------------

    /**
     * Change the authenticated user's own password.
     */
    public function changePassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'new_password'     => ['required', 'string', 'min:8'],
        ]);

        try {
            $this->userService->changePassword(
                Auth::id(),
                $validated['current_password'],
                $validated['new_password']
            );
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['message' => 'Password changed successfully.']);
    }
}
