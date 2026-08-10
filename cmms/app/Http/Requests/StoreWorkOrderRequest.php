<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreWorkOrderRequest extends FormRequest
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
        $this->merge([
            'title' => $this->input('title') ? strip_tags(trim($this->input('title'))) : null,
        ]);
    }

    public function rules(): array
    {
        return [
            'title'       => ['required', 'string', 'max:255'],
            'asset_id'    => ['required', 'integer', 'exists:assets,id'],
            'priority'    => ['required', 'in:low,medium,high,critical'],
            'type'        => ['required', 'in:corrective,preventive,inspection'],
            'assigned_to' => ['required', 'integer', 'exists:users,id'],
            'due_date'    => ['required', 'date', 'after_or_equal:today'],
        ];
    }
}
