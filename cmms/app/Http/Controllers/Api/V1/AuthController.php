<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AuthService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    public function __construct(private readonly AuthService $authService)
    {
    }

    /**
     * POST /api/v1/auth/login
     * Authenticate user and create a session.
     */
    public function login(Request $request): JsonResponse
    {
        $request->validate([
            'email'    => ['required', 'email', 'max:255'],
            'password' => ['required', 'string', 'max:255'],
        ]);

        try {
            $result = $this->authService->login(
                $request->input('email'),
                $request->input('password')
            );
        } catch (ValidationException $e) {
            return response()->json([
                'message' => $e->getMessage(),
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json([
            'message' => 'Login successful.',
            'user'    => $result['user'],
        ], 200);
    }

    /**
     * POST /api/v1/auth/logout
     * Destroy the current session.
     */
    public function logout(Request $request): JsonResponse
    {
        $this->authService->logout();

        return response()->json(['message' => 'Logged out successfully.'], 200);
    }

    /**
     * GET /api/v1/auth/me
     * Return the current authenticated user's profile.
     */
    public function me(Request $request): JsonResponse
    {
        $user = Auth::user();

        return response()->json(
            $user->only(['id', 'name', 'email', 'role']),
            200
        );
    }
}
