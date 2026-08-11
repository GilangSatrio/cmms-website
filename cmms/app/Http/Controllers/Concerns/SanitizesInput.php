<?php

namespace App\Http\Controllers\Concerns;

/**
 * Trait SanitizesInput
 *
 * Provides helper methods to sanitize text inputs before validation.
 * Implements Requirement 13.4: server-side input sanitization.
 */
trait SanitizesInput
{
    /**
     * Sanitize text fields in the request data.
     *
     * Applies strip_tags() and trim() to the specified fields.
     * Supports both flat fields (name) and nested wildcard paths (checklist_items.*.description).
     *
     * @param  array<string, mixed>  $data   The request data array.
     * @param  array<string>         $fields The field names to sanitize.
     * @return array<string, mixed>          The sanitized data array.
     */
    protected function sanitizeTextFields(array $data, array $fields): array
    {
        foreach ($fields as $field) {
            if (str_contains($field, '*')) {
                $this->sanitizeNestedTextFields($data, $field);
                continue;
            }

            if (isset($data[$field]) && is_string($data[$field])) {
                $data[$field] = $this->sanitizeStringValue($data[$field]);
            }
        }

        return $data;
    }

    /**
     * Sanitize a single string value.
     */
    protected function sanitizeStringValue(string $value): string
    {
        return strip_tags(trim($value));
    }

    /**
     * Recursively sanitize nested fields using wildcard notation such as checklist_items.*.description.
     */
    protected function sanitizeNestedTextFields(array &$data, string $pattern): void
    {
        $segments = explode('.', $pattern);
        $this->sanitizeNestedValue($data, $segments, 0);
    }

    /**
     * Walk the input tree and sanitize matching leaf nodes.
     *
     * @param  array<int|string, mixed>  $data
     * @param  array<int, string>        $segments
     * @param  int                       $index
     */
    protected function sanitizeNestedValue(array &$data, array $segments, int $index): void
    {
        if ($index >= count($segments)) {
            return;
        }

        $segment = $segments[$index];

        if ($segment === '*') {
            foreach ($data as &$item) {
                if (is_array($item)) {
                    $this->sanitizeNestedValue($item, $segments, $index + 1);
                }
            }

            return;
        }

        if (!array_key_exists($segment, $data)) {
            return;
        }

        $current = $data[$segment];

        if ($index === count($segments) - 1) {
            if (is_string($current)) {
                $data[$segment] = $this->sanitizeStringValue($current);
            }

            return;
        }

        if (is_array($current)) {
            $this->sanitizeNestedValue($current, $segments, $index + 1);
            $data[$segment] = $current;
        }
    }
}
