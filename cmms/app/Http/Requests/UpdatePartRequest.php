<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdatePartRequest extends FormRequest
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
        foreach (['name', 'part_number', 'unit_of_measure'] as $field) {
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
        $partId = $this->route('id');

        return [
            'name'                => ['sometimes', 'required', 'string', 'max:255'],
            'part_number'         => ['sometimes', 'required', 'string', 'max:100', "unique:parts,part_number,{$partId}"],
            'unit_of_measure'     => ['sometimes', 'required', 'string', 'max:50'],
            'minimum_stock_level' => ['sometimes', 'required', 'integer', 'min:0'],
            'current_stock'       => ['sometimes', 'required', 'integer', 'min:0'],
            'is_active'           => ['sometimes', 'boolean'],
        ];
    }
}
