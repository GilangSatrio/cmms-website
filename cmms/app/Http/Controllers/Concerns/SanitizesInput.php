<?php

namespace App\Http\Controllers\Concerns;

/**
 * Trait SanitizesInput
 *
 * Provides a helper method to sanitize text inputs before validation.
 * Implements Requirement 13.4: server-side input sanitization.
 */
trait SanitizesInput
{
    /**
     * Sanitize text fields in the request data.
     *
     * Applies strip_tags() and trim() to the specified fields.
     *
     * @param  array<string, mixed>  $data   The request data array.
     * @param  array<string>         $fields The field names to sanitize.
     * @return array<string, mixed>          The sanitized data array.
     */
    protected function sanitizeTextFields(array $data, array $fields): array
    {
        foreach ($fields as $field) {
            if (isset($data[$field]) && is_string($data[$field])) {
                $data[$field] = strip_tags(trim($data[$field]));
            }
        }

        return $data;
    }
}

