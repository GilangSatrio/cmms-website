<?php

namespace Tests\Property;

/**
 * Generators — Static helpers for producing random test inputs.
 *
 * All methods return a single randomly generated value of the described type.
 * They are designed to be passed as generator callables to
 * `PropertyTestCase::forAll()`:
 *
 *   $this->forAll(
 *       fn() => Generators::randomString(1, 255),
 *       fn(string $s) => $this->assertLessThanOrEqual(255, strlen($s))
 *   );
 *
 * For sequences, pass the element generator as a callable:
 *
 *   $this->forAll(
 *       fn() => Generators::randomSequence(fn() => Generators::randomInt(1, 100), 1, 10),
 *       fn(array $seq) => $this->assertNotEmpty($seq)
 *   );
 */
final class Generators
{
    /**
     * The printable ASCII character range used by randomString().
     * Covers space (0x20) through tilde (0x7E), excluding control characters.
     */
    private const ASCII_MIN = 0x20;
    private const ASCII_MAX = 0x7E;

    /**
     * Prevent instantiation — this is a static utility class.
     */
    private function __construct() {}

    // -------------------------------------------------------------------------
    // Primitive generators
    // -------------------------------------------------------------------------

    /**
     * Generate a random string of printable ASCII characters.
     *
     * The length is chosen uniformly at random in [$minLen, $maxLen].
     * Characters are drawn from the printable ASCII range (0x20–0x7E),
     * which covers letters, digits, punctuation, and spaces.
     *
     * @param  int  $minLen  Minimum string length (inclusive, ≥ 0).
     * @param  int  $maxLen  Maximum string length (inclusive, ≥ $minLen).
     * @return string
     *
     * @throws \InvalidArgumentException  If constraints are violated.
     */
    public static function randomString(int $minLen = 0, int $maxLen = 255): string
    {
        self::assertRange($minLen, $maxLen, 'randomString');

        $length = random_int($minLen, $maxLen);
        $result = '';

        for ($i = 0; $i < $length; $i++) {
            $result .= chr(random_int(self::ASCII_MIN, self::ASCII_MAX));
        }

        return $result;
    }

    /**
     * Generate a random string containing only alphanumeric characters
     * (a-z, A-Z, 0-9).
     *
     * Useful for generating identifiers, codes, and slugs.
     *
     * @param  int  $minLen
     * @param  int  $maxLen
     * @return string
     */
    public static function randomAlphanumeric(int $minLen = 1, int $maxLen = 64): string
    {
        self::assertRange($minLen, $maxLen, 'randomAlphanumeric');

        $chars  = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        $length = random_int($minLen, $maxLen);
        $result = '';

        for ($i = 0; $i < $length; $i++) {
            $result .= $chars[random_int(0, strlen($chars) - 1)];
        }

        return $result;
    }

    /**
     * Generate a random integer in the closed interval [$min, $max].
     *
     * @param  int  $min  Lower bound (inclusive).
     * @param  int  $max  Upper bound (inclusive, ≥ $min).
     * @return int
     *
     * @throws \InvalidArgumentException  If $min > $max.
     */
    public static function randomInt(int $min = PHP_INT_MIN, int $max = PHP_INT_MAX): int
    {
        if ($min > $max) {
            throw new \InvalidArgumentException(
                "randomInt: \$min ({$min}) must be ≤ \$max ({$max})."
            );
        }

        return random_int($min, $max);
    }

    /**
     * Generate a random non-negative integer in [0, $max].
     *
     * Convenience wrapper around randomInt() for cases where negative
     * values are not meaningful (e.g., stock quantities, counts).
     *
     * @param  int  $max  Upper bound (inclusive, ≥ 0).
     * @return int
     */
    public static function randomNonNegativeInt(int $max = 10000): int
    {
        return self::randomInt(0, $max);
    }

    /**
     * Generate a random positive integer in [1, $max].
     *
     * @param  int  $max  Upper bound (inclusive, ≥ 1).
     * @return int
     */
    public static function randomPositiveInt(int $max = 10000): int
    {
        return self::randomInt(1, $max);
    }

    /**
     * Generate a random boolean value.
     *
     * @return bool
     */
    public static function randomBool(): bool
    {
        return (bool) random_int(0, 1);
    }

    /**
     * Generate a random float in the half-open interval [$min, $max).
     *
     * @param  float  $min
     * @param  float  $max
     * @return float
     *
     * @throws \InvalidArgumentException  If $min ≥ $max.
     */
    public static function randomFloat(float $min = 0.0, float $max = 1.0): float
    {
        if ($min >= $max) {
            throw new \InvalidArgumentException(
                "randomFloat: \$min ({$min}) must be < \$max ({$max})."
            );
        }

        return $min + (lcg_value() * ($max - $min));
    }

    // -------------------------------------------------------------------------
    // Enum / set generators
    // -------------------------------------------------------------------------

    /**
     * Pick a uniformly random value from the provided array.
     *
     * Works with any array of values: strings, integers, objects, or
     * PHP 8.1 backed enum cases.
     *
     * @template T
     *
     * @param  T[]  $values  Non-empty array of possible values.
     * @return T
     *
     * @throws \InvalidArgumentException  If $values is empty.
     */
    public static function randomEnum(array $values): mixed
    {
        if (empty($values)) {
            throw new \InvalidArgumentException(
                'randomEnum: $values array must not be empty.'
            );
        }

        return $values[array_rand($values)];
    }

    /**
     * Pick a random subset of values from the provided array.
     *
     * The subset size is chosen uniformly at random in [$minCount, $maxCount].
     * The returned array preserves the original values but the order is random.
     *
     * @template T
     *
     * @param  T[]  $values
     * @param  int  $minCount  Minimum subset size (inclusive, ≥ 0).
     * @param  int  $maxCount  Maximum subset size (inclusive, ≤ count($values)).
     * @return T[]
     */
    public static function randomSubset(array $values, int $minCount = 0, int $maxCount = -1): array
    {
        if ($maxCount < 0) {
            $maxCount = count($values);
        }

        self::assertRange($minCount, $maxCount, 'randomSubset');

        $count  = random_int($minCount, min($maxCount, count($values)));
        $keys   = array_rand($values, max(1, $count));

        if (!is_array($keys)) {
            $keys = [$keys];
        }

        return array_map(fn($k) => $values[$k], $keys);
    }

    // -------------------------------------------------------------------------
    // Sequence / collection generators
    // -------------------------------------------------------------------------

    /**
     * Generate a random array of values produced by the given element generator.
     *
     * The array length is chosen uniformly at random in [$minLen, $maxLen].
     * Each element is produced by calling $generator() independently.
     *
     * @template T
     *
     * @param  callable(): T  $generator  Called once per element.
     * @param  int  $minLen  Minimum array length (inclusive, ≥ 0).
     * @param  int  $maxLen  Maximum array length (inclusive, ≥ $minLen).
     * @return T[]
     *
     * @throws \InvalidArgumentException  If constraints are violated.
     */
    public static function randomSequence(
        callable $generator,
        int $minLen = 0,
        int $maxLen = 20
    ): array {
        self::assertRange($minLen, $maxLen, 'randomSequence');

        $length = random_int($minLen, $maxLen);
        $result = [];

        for ($i = 0; $i < $length; $i++) {
            $result[] = $generator();
        }

        return $result;
    }

    /**
     * Generate a non-empty random array (length ≥ 1).
     *
     * Convenience wrapper around randomSequence() for cases where an
     * empty array would be meaningless.
     *
     * @template T
     *
     * @param  callable(): T  $generator
     * @param  int  $maxLen
     * @return T[]
     */
    public static function randomNonEmptySequence(callable $generator, int $maxLen = 20): array
    {
        return self::randomSequence($generator, 1, $maxLen);
    }

    // -------------------------------------------------------------------------
    // Domain-specific generators (CMMS)
    // -------------------------------------------------------------------------

    /**
     * Generate a random work order status string.
     *
     * Values match the ENUM defined in the work_orders migration.
     *
     * @return string
     */
    public static function randomWorkOrderStatus(): string
    {
        return self::randomEnum(['open', 'in_progress', 'pending_parts', 'completed', 'closed']);
    }

    /**
     * Generate a random work order priority string.
     *
     * @return string
     */
    public static function randomWorkOrderPriority(): string
    {
        return self::randomEnum(['low', 'medium', 'high', 'critical']);
    }

    /**
     * Generate a random work order type string.
     *
     * @return string
     */
    public static function randomWorkOrderType(): string
    {
        return self::randomEnum(['corrective', 'preventive', 'inspection']);
    }

    /**
     * Generate a random user role string.
     *
     * Values match the ENUM defined in the users migration.
     *
     * @return string
     */
    public static function randomUserRole(): string
    {
        return self::randomEnum(['technician', 'supervisor', 'administrator']);
    }

    /**
     * Generate a random asset status string.
     *
     * @return string
     */
    public static function randomAssetStatus(): string
    {
        return self::randomEnum(['active', 'inactive', 'under_maintenance']);
    }

    /**
     * Generate a random PM schedule frequency type string.
     *
     * @return string
     */
    public static function randomFrequencyType(): string
    {
        return self::randomEnum(['daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom']);
    }

    /**
     * Generate a random inventory transaction type string.
     *
     * @return string
     */
    public static function randomTransactionType(): string
    {
        return self::randomEnum(['receipt', 'issue', 'adjustment']);
    }

    /**
     * Generate a random valid email address string.
     *
     * The generated address is syntactically valid but not necessarily
     * deliverable. Suitable for seeding test users.
     *
     * @return string
     */
    public static function randomEmail(): string
    {
        $local  = self::randomAlphanumeric(4, 16);
        $domain = self::randomAlphanumeric(3, 10);
        $tld    = self::randomEnum(['com', 'net', 'org', 'io', 'local']);

        return strtolower("{$local}@{$domain}.{$tld}");
    }

    /**
     * Generate a random date string in Y-m-d format within a given range.
     *
     * @param  string  $from  Start date (Y-m-d), defaults to '2020-01-01'.
     * @param  string  $to    End date (Y-m-d), defaults to '2030-12-31'.
     * @return string
     */
    public static function randomDate(
        string $from = '2020-01-01',
        string $to   = '2030-12-31'
    ): string {
        $fromTs = strtotime($from);
        $toTs   = strtotime($to);

        if ($fromTs === false || $toTs === false || $fromTs > $toTs) {
            throw new \InvalidArgumentException(
                "randomDate: invalid date range '{$from}' to '{$to}'."
            );
        }

        $ts = random_int($fromTs, $toTs);

        return date('Y-m-d', $ts);
    }

    /**
     * Generate a random positive decimal value suitable for labor hours.
     *
     * Returns a float in [0.25, 999.99] rounded to 2 decimal places.
     *
     * @return float
     */
    public static function randomLaborHours(): float
    {
        return round(self::randomFloat(0.25, 999.99), 2);
    }

    // -------------------------------------------------------------------------
    // Combinators
    // -------------------------------------------------------------------------

    /**
     * Return a generator that randomly picks one of the provided generators
     * and calls it.
     *
     * Useful for generating values from a union of types.
     *
     * @param  callable[]  $generators  Non-empty array of generator callables.
     * @return callable(): mixed
     */
    public static function oneOf(array $generators): callable
    {
        if (empty($generators)) {
            throw new \InvalidArgumentException('oneOf: $generators must not be empty.');
        }

        return function () use ($generators): mixed {
            $gen = $generators[array_rand($generators)];
            return $gen();
        };
    }

    /**
     * Return a generator that sometimes returns null.
     *
     * With probability $nullProbability the generator returns null;
     * otherwise it delegates to $generator.
     *
     * @template T
     *
     * @param  callable(): T  $generator
     * @param  float  $nullProbability  Probability of returning null (0.0–1.0).
     * @return callable(): T|null
     */
    public static function nullable(callable $generator, float $nullProbability = 0.2): callable
    {
        if ($nullProbability < 0.0 || $nullProbability > 1.0) {
            throw new \InvalidArgumentException(
                "nullable: \$nullProbability must be in [0.0, 1.0], got {$nullProbability}."
            );
        }

        return function () use ($generator, $nullProbability): mixed {
            if (lcg_value() < $nullProbability) {
                return null;
            }
            return $generator();
        };
    }

    // -------------------------------------------------------------------------
    // Internal helpers
    // -------------------------------------------------------------------------

    /**
     * Assert that $min ≤ $max, throwing an InvalidArgumentException otherwise.
     *
     * @param  int     $min
     * @param  int     $max
     * @param  string  $context  Name of the calling method, for error messages.
     */
    private static function assertRange(int $min, int $max, string $context): void
    {
        if ($min < 0) {
            throw new \InvalidArgumentException(
                "{$context}: \$min must be ≥ 0, got {$min}."
            );
        }

        if ($min > $max) {
            throw new \InvalidArgumentException(
                "{$context}: \$min ({$min}) must be ≤ \$max ({$max})."
            );
        }
    }
}
