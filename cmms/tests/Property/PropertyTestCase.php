<?php

namespace Tests\Property;

use PHPUnit\Framework\AssertionFailedError;
use Tests\TestCase;

/**
 * PropertyTestCase — Lightweight Property-Based Testing Base Class
 *
 * Provides a `forAll()` helper that runs a property (callable) against
 * randomly generated inputs for a configurable number of iterations.
 *
 * When a property fails, the failing example is captured and re-thrown
 * with a descriptive message so the developer can reproduce the failure.
 *
 * Usage:
 *
 *   class MyPropertyTest extends PropertyTestCase
 *   {
 *       public function test_string_length_is_non_negative(): void
 *       {
 *           $this->forAll(
 *               fn() => Generators::randomString(0, 100),
 *               function (string $s): void {
 *                   $this->assertGreaterThanOrEqual(0, strlen($s));
 *               }
 *           );
 *       }
 *   }
 *
 * The generator callable receives no arguments and returns a single value.
 * The property callable receives the generated value and should use PHPUnit
 * assertions to verify the invariant.
 */
abstract class PropertyTestCase extends TestCase
{
    /**
     * Default number of iterations when none is specified.
     */
    protected const DEFAULT_ITERATIONS = 1000;

    /**
     * Run a property check across many randomly generated inputs.
     *
     * @template T
     *
     * @param  callable(): T  $generator  Produces a random input value each call.
     * @param  callable(T): void  $property  Asserts the invariant for the given input.
     * @param  int  $iterations  How many random inputs to test (default: 1000).
     *
     * @throws AssertionFailedError  When the property fails, re-thrown with the
     *                               failing example embedded in the message.
     */
    protected function forAll(
        callable $generator,
        callable $property,
        int $iterations = self::DEFAULT_ITERATIONS
    ): void {
        if ($iterations < 1) {
            throw new \InvalidArgumentException(
                "Iterations must be at least 1, got {$iterations}."
            );
        }

        for ($i = 0; $i < $iterations; $i++) {
            $input = $generator();

            try {
                $property($input);
            } catch (AssertionFailedError $e) {
                $serialized = $this->serializeInput($input);

                throw new AssertionFailedError(
                    "Property failed on iteration #{$i} with input: {$serialized}\n"
                    . "Original failure: " . $e->getMessage(),
                    0,
                    $e
                );
            } catch (\Throwable $e) {
                $serialized = $this->serializeInput($input);

                throw new AssertionFailedError(
                    "Property threw an unexpected exception on iteration #{$i} "
                    . "with input: {$serialized}\n"
                    . get_class($e) . ': ' . $e->getMessage(),
                    0,
                    $e
                );
            }
        }
    }

    /**
     * Run a property check across many randomly generated pairs of inputs.
     *
     * Useful when the property requires two independent random values
     * (e.g., testing a binary operation or a relationship between two inputs).
     *
     * @template A
     * @template B
     *
     * @param  callable(): A  $generatorA  Produces the first random input.
     * @param  callable(): B  $generatorB  Produces the second random input.
     * @param  callable(A, B): void  $property  Asserts the invariant.
     * @param  int  $iterations
     *
     * @throws AssertionFailedError
     */
    protected function forAll2(
        callable $generatorA,
        callable $generatorB,
        callable $property,
        int $iterations = self::DEFAULT_ITERATIONS
    ): void {
        $this->forAll(
            fn() => [$generatorA(), $generatorB()],
            fn(array $pair) => $property($pair[0], $pair[1]),
            $iterations
        );
    }

    /**
     * Run a property check across many randomly generated triples of inputs.
     *
     * @template A
     * @template B
     * @template C
     *
     * @param  callable(): A  $generatorA
     * @param  callable(): B  $generatorB
     * @param  callable(): C  $generatorC
     * @param  callable(A, B, C): void  $property
     * @param  int  $iterations
     *
     * @throws AssertionFailedError
     */
    protected function forAll3(
        callable $generatorA,
        callable $generatorB,
        callable $generatorC,
        callable $property,
        int $iterations = self::DEFAULT_ITERATIONS
    ): void {
        $this->forAll(
            fn() => [$generatorA(), $generatorB(), $generatorC()],
            fn(array $triple) => $property($triple[0], $triple[1], $triple[2]),
            $iterations
        );
    }

    /**
     * Serialize an arbitrary input value to a human-readable string for
     * inclusion in failure messages.
     *
     * @param  mixed  $input
     * @return string
     */
    private function serializeInput(mixed $input): string
    {
        if (is_string($input)) {
            return '"' . addslashes($input) . '"';
        }

        if (is_bool($input)) {
            return $input ? 'true' : 'false';
        }

        if (is_null($input)) {
            return 'null';
        }

        if (is_scalar($input)) {
            return (string) $input;
        }

        $encoded = json_encode($input, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);

        if ($encoded === false) {
            return print_r($input, true);
        }

        // Truncate very large inputs to keep failure messages readable.
        if (strlen($encoded) > 2000) {
            return substr($encoded, 0, 2000) . '... [truncated]';
        }

        return $encoded;
    }
}
