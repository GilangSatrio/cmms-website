<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

class CheckRole
{
    /**
     * Handle an incoming request.
     *
     * Verifies the authenticated user's role against the required roles for
     * the route. Returns 401 if no user is authenticated, 403 if the user's
     * role is not in the allowed list.
     *
     * @param  string  ...$roles  One or more allowed role names.
     */
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = Auth::user();

        if ($user === null) {
            return response()->json([
                'message' => 'Unauthenticated.',
            ], 401);
        }

        if (empty($roles) || in_array($user->role, $roles, true)) {
            return $next($request);
        }

        return response()->json([
            'message' => 'Forbidden. Required role: ' . implode(', ', $roles),
        ], 403);
    }
}
