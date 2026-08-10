<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdateWorkOrderStatusRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Sanitize text inputs before validation (Requirement 13.4).
     */
    protected function prepareForValidation(): void
    {
        $fields = [];
        foreach (['completion_note', 'note'] as $field) {
            if ($this->has($field) && $this->input($field) !== null) {
                $fields[$field] = strip_tags(trim($this->input($field)));
            }
        }
        if ($fields) {
            $this->merge($fields);
        }
    }

    public function rules(): array
    {
        return [
            'status'             => ['required', 'in:open,in_progress,pending_parts,completed,closed'],
            'actual_labor_hours' => ['required_if:status,completed', 'nullable', 'numeric', 'min:0', 'max:9999.99'],
            'completion_note'    => ['required_if:status,completed', 'nullable', 'string', 'max:5000'],
            'note'               => ['nullable', 'string', 'max:5000'],
        ];
    }
}
