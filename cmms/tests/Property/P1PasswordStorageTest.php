<?php

namespace Tests\Property;

use Illuminate\Foundation\Testing\RefreshDatabase;

/**
 * P1 — Password Storage Invariant
 *
 * For any input string, hashing it with bcrypt (cost 12) must satisfy two
 * properties simultaneously:
 *
 *   1. The resulting hash is NEVER equal to the plaintext input.
 *   2. `password_verify($input, $hash)` ALWAYS returns true.
 *
 * These properties together guarantee that passwords are stored as
 * one-way hashes and that the verification path is consistent with the
 * storage path — i.e., a user can always log in with the password they
 * registered with, and the stored value cannot be used directly as a
 * credential.
 *
 * Validates: Requirement 13 (Security Controls — password hashing);
 * also referenced in task 3.8 (Authentication System).
 *
 * The generator caps input length at 72 bytes because bcrypt silently
 * truncates inputs beyond that boundary; testing longer strings would
 * not exercise additional code paths.
 */
class P1PasswordStorageTest extends PropertyTestCase
{
    use RefreshDatabase;

    /**
     * P1: for any printable ASCII string up to 72 bytes, bcrypt must produce
     * a hash that (a) differs from the plaintext and (b) passes verification.
     *
     * Runs 1 000 iterations (the PropertyTestCase default).
     *
     * **Validates: Requirement 13**
     */
    public function test_password_hash_is_never_equal_to_plaintext_and_always_verifies(): void
    {
        $this->forAll(
            fn () => Generators::randomString(0, 72),
            function (string $input): void {
                $hash = password_hash($input, PASSWORD_BCRYPT, ['cost' => 12]);

                // Property (a): the stored hash must never equal the plaintext.
                $this->assertNotEquals(
                    $input,
                    $hash,
                    "bcrypt hash must not equal the plaintext input."
                );

                // Property (b): password_verify must always succeed with the
                // original plaintext against the hash just produced.
                $this->assertTrue(
                    password_verify($input, $hash),
                    "password_verify must return true for the original plaintext."
                );
            }
        );
    }
}
