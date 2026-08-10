<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class ThrottleLoginAttempts
{
    /**
     * Maximum failed attempts before blocking.
     */
    private const MAX_ATTEMPTS = 5;

    /**
     * Window in minutes to count attempts.
     */
    private const WINDOW_MINUTES = 10;

    /**
     * Block duration in minutes after exceeding max attempts.
     */
    private const BLOCK_MINUTES = 15;

    /**
     * Handle an incoming request.
     *
     * Records each login attempt in the login_attempts table and blocks
     * IPs that have exceeded the failure threshold within the time window.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $ip          = $request->ip();
        $windowStart = now()->subMinutes(self::WINDOW_MINUTES);

        // Count failed attempts from this IP in the last 10 minutes
        $failedCount = DB::table('login_attempts')
            ->where('ip_address', $ip)
            ->where('succeeded', 0)
            ->where('attempted_at', '>=', $windowStart)
            ->count();

        if ($failedCount >= self::MAX_ATTEMPTS) {
            return response()->json([
                'message'     => 'Too many login attempts. Please try again in ' . self::BLOCK_MINUTES . ' minutes.',
                'retry_after' => self::BLOCK_MINUTES * 60,
            ], 429);
        }

        // Record this attempt (succeeded=false initially)
        DB::table('login_attempts')->insert([
            'ip_address'   => $ip,
            'attempted_at' => now(),
            'succeeded'    => false,
        ]);

        $response = $next($request);

        // If login succeeded (2xx response), mark the last attempt as succeeded
        if ($response->getStatusCode() >= 200 && $response->getStatusCode() < 300) {
            DB::table('login_attempts')
                ->where('ip_address', $ip)
                ->orderByDesc('attempted_at')
                ->limit(1)
                ->update(['succeeded' => true]);
        }

        return $response;
    }
}
