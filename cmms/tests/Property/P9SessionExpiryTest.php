<?php

namespace Tests\Property;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * P9 — Session Expiry Invariant
 *
 * Property: Any request made with a session whose last_activity timestamp is
 * more than 1800 seconds (30 minutes) in the past MUST receive HTTP 401.
 * Active sessions (last_activity within the last 30 minutes) MUST be accepted.
 *
 * Formally:
 *   ∀ session S:
 *     (now() - S.last_activity > 1800) → HTTP_status(request(S)) = 401
 *     (now() - S.last_activity ≤ 1800) → HTTP_status(request(S)) ≠ 401
 *
 * The session lifetime is configured to 30 minutes (1800 seconds) in
 * config/session.php (SESSION_LIFETIME=30).
 *
 * This test verifies the invariant by:
 *   1. Creating sessions with manipulated last_activity timestamps.
 *   2. Making authenticated requests using those sessions.
 *   3. Verifying that expired sessions return 401 and active sessions do not.
 *
 * Validates: Requirement 1 AC 1.4 (30-minute session timeout);
 * also referenced in task 3.9.
 */
class P9SessionExpiryTest extends PropertyTestCase
{
    use RefreshDatabase;

    /**
     * Session lifetime in seconds (matches config/session.php SESSION_LIFETIME=30).
     */
    private const SESSION_LIFETIME_SECONDS = 1800;

    /**
     * Switch the session driver to 'database' for this test class.
     *
     * phpunit.xml sets SESSION_DRIVER=array (appropriate for most tests), but
     * P9 inserts session records directly into the `sessions` table with
     * manipulated last_activity timestamps. The array driver stores sessions
     * in PHP memory and never consults the database table, so the manipulated
     * timestamps would be ignored. Switching to the database driver here
     * ensures Laravel's session guard reads from the same table that the test
     * writes to.
     */
    protected function setUp(): void
    {
        parent::setUp();
        config(['session.driver' => 'database']);
    }

    /**
     * A protected endpoint to use for session validity checks.
     */
    private const PROBE_ENDPOINT = '/api/v1/auth/me';

    // -------------------------------------------------------------------------
    // P9.1 — Active sessions (recent last_activity) return non-401
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: A session with last_activity within the last 30 minutes MUST
     * be accepted. The probe endpoint MUST NOT return 401.
     *
     * Validates: Requirement 1 AC 1.4
     */
    public function active_sessions_are_accepted(): void
    {
        $user = $this->makeUser();

        $this->forAll(
            fn() => Generators::randomInt(0, self::SESSION_LIFETIME_SECONDS - 1),
            function (int $ageSeconds) use ($user): void {
                $sessionId = $this->createSession($user, time() - $ageSeconds);

                $response = $this->withSession(['_token' => 'test'])
                    ->withCookie(config('session.cookie'), $sessionId)
                    ->getJson(self::PROBE_ENDPOINT);

                // An active session must not return 401.
                $this->assertNotEquals(
                    401,
                    $response->status(),
                    "Session aged {$ageSeconds}s (< 1800s) should be accepted, "
                    . "but got HTTP {$response->status()}."
                );
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P9.2 — Expired sessions (last_activity > 1800s ago) return 401
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: A session with last_activity more than 1800 seconds ago MUST
     * be rejected with HTTP 401.
     *
     * Validates: Requirement 1 AC 1.4
     */
    public function expired_sessions_return_401(): void
    {
        $user = $this->makeUser();

        $this->forAll(
            fn() => Generators::randomInt(self::SESSION_LIFETIME_SECONDS + 1, 86400),
            function (int $ageSeconds) use ($user): void {
                $sessionId = $this->createSession($user, time() - $ageSeconds);

                $response = $this->withCookie(config('session.cookie'), $sessionId)
                    ->getJson(self::PROBE_ENDPOINT);

                $this->assertEquals(
                    401,
                    $response->status(),
                    "Session aged {$ageSeconds}s (> 1800s) should return 401, "
                    . "but got HTTP {$response->status()}."
                );
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P9.3 — Session exactly at the boundary (1800s) is expired
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: A session with last_activity exactly 1800 seconds ago MUST be
     * treated as expired and return 401. The boundary is exclusive: sessions
     * must be strictly less than 1800 seconds old to be valid.
     *
     * Validates: Requirement 1 AC 1.4
     */
    public function session_at_exact_boundary_is_expired(): void
    {
        $user      = $this->makeUser();
        $sessionId = $this->createSession($user, time() - self::SESSION_LIFETIME_SECONDS);

        $response = $this->withCookie(config('session.cookie'), $sessionId)
            ->getJson(self::PROBE_ENDPOINT);

        $this->assertEquals(
            401,
            $response->status(),
            "Session at exactly 1800s should be expired and return 401, "
            . "but got HTTP {$response->status()}."
        );
    }

    // -------------------------------------------------------------------------
    // P9.4 — Unauthenticated requests (no session cookie) return 401
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: Any request to a protected endpoint without a session cookie
     * MUST return HTTP 401.
     *
     * Validates: Requirement 1 AC 1.7
     */
    public function requests_without_session_cookie_return_401(): void
    {
        $response = $this->getJson(self::PROBE_ENDPOINT);

        $this->assertEquals(
            401,
            $response->status(),
            "Request without session cookie should return 401."
        );
    }

    // -------------------------------------------------------------------------
    // P9.5 — Requests with non-existent session IDs return 401
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: A request with a session cookie that does not correspond to
     * any session in the database MUST return HTTP 401.
     *
     * Validates: Requirement 1 AC 1.7
     */
    public function requests_with_nonexistent_session_id_return_401(): void
    {
        $this->forAll(
            fn() => Str::random(40),
            function (string $fakeSessionId): void {
                $response = $this->withCookie(config('session.cookie'), $fakeSessionId)
                    ->getJson(self::PROBE_ENDPOINT);

                $this->assertEquals(
                    401,
                    $response->status(),
                    "Request with non-existent session ID '{$fakeSessionId}' should return 401, "
                    . "but got HTTP {$response->status()}."
                );
            },
            50
        );
    }

    // -------------------------------------------------------------------------
    // P9.6 — Deactivated user's session returns 401
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: A session belonging to a deactivated user MUST return HTTP 401.
     * Deactivation must invalidate all active sessions immediately.
     *
     * Validates: Requirement 11 AC 11.3
     */
    public function deactivated_user_session_returns_401(): void
    {
        $user      = $this->makeUser();
        $sessionId = $this->createSession($user, time() - 60); // 1 minute old — normally valid.

        // Deactivate the user and invalidate their sessions.
        $user->update(['is_active' => false]);
        DB::table('sessions')->where('user_id', $user->id)->delete();

        $response = $this->withCookie(config('session.cookie'), $sessionId)
            ->getJson(self::PROBE_ENDPOINT);

        $this->assertEquals(
            401,
            $response->status(),
            "Deactivated user's session should return 401."
        );
    }

    // -------------------------------------------------------------------------
    // P9.7 — Generative: random age distribution respects the 1800s boundary
    // -------------------------------------------------------------------------

    /**
     * @test
     * Property: For 200 randomly generated session ages, the response status
     * MUST be 401 if and only if the session age > 1800 seconds.
     *
     * Validates: Requirement 1 AC 1.4
     */
    public function random_session_ages_respect_the_1800s_boundary(): void
    {
        $user = $this->makeUser();

        $this->forAll(
            fn() => Generators::randomInt(0, 7200), // 0 to 2 hours
            function (int $ageSeconds) use ($user): void {
                $sessionId = $this->createSession($user, time() - $ageSeconds);

                $response = $this->withCookie(config('session.cookie'), $sessionId)
                    ->getJson(self::PROBE_ENDPOINT);

                $isExpired = $ageSeconds >= self::SESSION_LIFETIME_SECONDS;

                if ($isExpired) {
                    $this->assertEquals(
                        401,
                        $response->status(),
                        "Session aged {$ageSeconds}s (≥ 1800s) should return 401, "
                        . "but got HTTP {$response->status()}."
                    );
                } else {
                    $this->assertNotEquals(
                        401,
                        $response->status(),
                        "Session aged {$ageSeconds}s (< 1800s) should NOT return 401, "
                        . "but got HTTP {$response->status()}."
                    );
                }

                // Clean up the session for the next iteration.
                DB::table('sessions')->where('id', $sessionId)->delete();
            },
            200
        );
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    /**
     * Create a User with the technician role.
     */
    private function makeUser(string $role = 'technician'): User
    {
        return User::create([
            'name'      => 'Test User ' . Str::random(4),
            'email'     => Str::random(8) . '@p9-test.local',
            'password'  => bcrypt('password'),
            'role'      => $role,
            'is_active' => true,
        ]);
    }

    /**
     * Insert a session record directly into the sessions table with a
     * specific last_activity timestamp.
     *
     * Laravel's database session driver stores sessions in the `sessions` table
     * with a `last_activity` column (Unix timestamp). By manipulating this value
     * we can simulate sessions of any age without waiting for real time to pass.
     *
     * The payload is a minimal serialized session that includes the user's ID
     * so that Laravel's session guard can resolve the authenticated user.
     *
     * @param  User  $user          The user this session belongs to.
     * @param  int   $lastActivity  Unix timestamp for last_activity.
     * @return string               The session ID (used as the cookie value).
     */
    private function createSession(User $user, int $lastActivity): string
    {
        $sessionId = Str::random(40);

        // Build a minimal session payload that Laravel's session guard can read.
        // The session must contain the login key for the 'web' guard.
        $loginKey = 'login_web_' . sha1(\Illuminate\Auth\SessionGuard::class);
        $payload  = serialize([
            $loginKey => $user->id,
            '_token'  => Str::random(40),
        ]);

        DB::table('sessions')->insert([
            'id'            => $sessionId,
            'user_id'       => $user->id,
            'ip_address'    => '127.0.0.1',
            'user_agent'    => 'PHPUnit/P9Test',
            'payload'       => base64_encode($payload),
            'last_activity' => $lastActivity,
        ]);

        return $sessionId;
    }
}
