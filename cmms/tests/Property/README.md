# Property-Based Tests

This directory contains the property-based tests (PBTs) for the CMMS application.
Each test file verifies a named correctness invariant (P1–P10) that must hold
across all possible inputs, not just the specific examples used in unit tests.

---

## What is property-based testing?

A property-based test defines a *universal statement* about the system:

> "For **all** inputs of this shape, the system must behave in this way."

The test harness generates hundreds or thousands of random inputs and checks
that the statement holds for every one of them. When a failure is found, the
harness reports the exact input that caused it so you can reproduce and fix it.

---

## Harness overview

The harness is implemented as two PHP files in this directory:

| File | Purpose |
|---|---|
| `PropertyTestCase.php` | Base class extending `Tests\TestCase`. Provides `forAll()`, `forAll2()`, and `forAll3()` helpers. |
| `Generators.php` | Static factory methods for producing random values of various types. |

### `PropertyTestCase`

Extend this class instead of `Tests\TestCase` when writing a property test:

```php
use Tests\Property\PropertyTestCase;
use Tests\Property\Generators;

class MyPropertyTest extends PropertyTestCase
{
    public function test_my_invariant(): void
    {
        $this->forAll(
            fn() => Generators::randomString(1, 255),   // generator
            function (string $s): void {                 // property
                $this->assertGreaterThan(0, strlen($s));
            },
            500  // optional: number of iterations (default 1000)
        );
    }
}
```

`forAll(callable $generator, callable $property, int $iterations = 1000)`

- Calls `$generator()` `$iterations` times to produce a random input.
- Passes each input to `$property($input)`.
- If `$property` throws a PHPUnit assertion failure or any other exception,
  `forAll` re-throws it with the failing input embedded in the message.

`forAll2` and `forAll3` work the same way but accept two or three independent
generators and pass the generated values as separate arguments to the property.

### `Generators`

All methods are static and return a single randomly generated value.

#### Primitive generators

| Method | Returns |
|---|---|
| `randomString(int $minLen, int $maxLen)` | Printable ASCII string of random length |
| `randomAlphanumeric(int $minLen, int $maxLen)` | Alphanumeric string (a-z, A-Z, 0-9) |
| `randomInt(int $min, int $max)` | Integer in [$min, $max] |
| `randomNonNegativeInt(int $max)` | Integer in [0, $max] |
| `randomPositiveInt(int $max)` | Integer in [1, $max] |
| `randomBool()` | `true` or `false` |
| `randomFloat(float $min, float $max)` | Float in [$min, $max) |

#### Enum / set generators

| Method | Returns |
|---|---|
| `randomEnum(array $values)` | One element chosen uniformly at random |
| `randomSubset(array $values, int $minCount, int $maxCount)` | Random subset of the array |

#### Sequence generators

| Method | Returns |
|---|---|
| `randomSequence(callable $generator, int $minLen, int $maxLen)` | Array of random length, each element from `$generator()` |
| `randomNonEmptySequence(callable $generator, int $maxLen)` | Same, but length ≥ 1 |

#### CMMS domain generators

| Method | Returns |
|---|---|
| `randomWorkOrderStatus()` | One of: `open`, `in_progress`, `pending_parts`, `completed`, `closed` |
| `randomWorkOrderPriority()` | One of: `low`, `medium`, `high`, `critical` |
| `randomWorkOrderType()` | One of: `corrective`, `preventive`, `inspection` |
| `randomUserRole()` | One of: `technician`, `supervisor`, `administrator` |
| `randomAssetStatus()` | One of: `active`, `inactive`, `under_maintenance` |
| `randomFrequencyType()` | One of: `daily`, `weekly`, `monthly`, `quarterly`, `annually`, `custom` |
| `randomTransactionType()` | One of: `receipt`, `issue`, `adjustment` |
| `randomEmail()` | Syntactically valid email address |
| `randomDate(string $from, string $to)` | Date string in `Y-m-d` format |
| `randomLaborHours()` | Float in [0.25, 999.99] |

#### Combinators

| Method | Returns |
|---|---|
| `oneOf(array $generators)` | A generator callable that randomly picks one of the provided generators |
| `nullable(callable $generator, float $nullProbability)` | A generator callable that returns `null` with the given probability |

---

## Running the property tests

Run all property tests:

```bash
cd cmms
php artisan test --testsuite=Property
```

Run a single property test file:

```bash
cd cmms
php artisan test tests/Property/P1PasswordStorageTest.php
```

Run with verbose output to see iteration counts:

```bash
cd cmms
php artisan test --testsuite=Property --verbose
```

Run via PHPUnit directly (from the `cmms/` directory):

```bash
./vendor/bin/phpunit --testsuite=Property
```

---

## Correctness properties (P1–P10)

| ID | File | Invariant |
|---|---|---|
| P1 | `P1PasswordStorageTest.php` | Password hash ≠ plaintext; `password_verify` always returns true |
| P2 | `P2RbacEnforcementTest.php` | Every endpoint returns HTTP 403 for all disallowed roles |
| P3 | `P3StatusTransitionTest.php` | Only the 7 allowed work order status transitions succeed |
| P4 | `P4NonNegativeStockTest.php` | `current_stock` never goes below 0 after any sequence of transactions |
| P5 | `P5AtomicityTest.php` | Inventory transaction records are either both present or both absent |
| P6 | `P6AuditLogAppendOnlyTest.php` | Audit log count never decreases; existing entries are immutable |
| P7 | `P7UniqueConstraintsTest.php` | Duplicate `asset_code`, `part_number`, and `email` inserts: exactly one succeeds |
| P8 | `P8PmGenerationTest.php` | `next_due_date` advances correctly for all 6 frequency types; exactly one WO per run |
| P9 | `P9SessionExpiryTest.php` | Sessions with `last_activity` > 1800 s ago return HTTP 401 |
| P10 | `P10FileAuthorizationTest.php` | Files are never served without valid authentication and a present parent record |

---

## Writing a new property test

1. Create a new file in `tests/Property/` named after the property (e.g., `P11MyInvariantTest.php`).
2. Extend `PropertyTestCase` (or `Tests\TestCase` if you don't need `forAll()`).
3. Add `use Illuminate\Foundation\Testing\RefreshDatabase;` if the test touches the database.
4. Use `Generators::*` methods to produce random inputs.
5. Call `$this->forAll(generator, property, iterations)` to run the check.
6. Add the new property to the table above.

```php
<?php

namespace Tests\Property;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Property\Generators;
use Tests\Property\PropertyTestCase;

/**
 * P11 — My New Invariant
 *
 * Validates: Requirements X.Y
 */
class P11MyInvariantTest extends PropertyTestCase
{
    use RefreshDatabase;

    /** @test */
    public function my_invariant_holds_for_all_inputs(): void
    {
        $this->forAll(
            fn() => Generators::randomInt(1, 1000),
            function (int $n): void {
                // Assert the invariant for $n.
                $this->assertGreaterThan(0, $n);
            }
        );
    }
}
```

---

## Tips

- **Iteration count**: The default is 1000. Reduce it for slow tests (e.g., tests that hit the database) and increase it for fast pure-function tests.
- **Seed reproducibility**: PHP's `random_int()` is not seedable. If you need reproducible runs, record the failing input from the error message and write a targeted unit test for it.
- **Database tests**: Use `RefreshDatabase` to reset state between test methods. Each `forAll()` iteration runs within the same database transaction unless you explicitly manage transactions.
- **Slow tests**: Property tests that run 1000 database operations can be slow. Use `--testsuite=Property` to run them separately from the fast unit/feature suite in CI.
