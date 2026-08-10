<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StorePartRequest extends FormRequest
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
            'name'            => $this->input('name') ? strip_tags(trim($this->input('name'))) : null,
            'part_number'     => $this->input('part_number') ? strip_tags(trim($this->input('part_number'))) : null,
            'unit_of_measure' => $this->input('unit_of_measure') ? strip_tags(trim($this->input('unit_of_measure'))) : null,
        ]);
    }

    public function rules(): array
    {
        return [
            'name'                => ['required', 'string', 'max:255'],
            'part_number'         => ['required', 'string', 'max:100', 'unique:parts,part_number'],
            'unit_of_measure'     => ['required', 'string', 'max:50'],
            'minimum_stock_level' => ['required', 'integer', 'min:0'],
            'current_stock'       => ['required', 'integer', 'min:0'],
        ];
    }
}
