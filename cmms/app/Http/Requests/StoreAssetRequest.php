<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreAssetRequest extends FormRequest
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
            'name'        => $this->input('name') ? strip_tags(trim($this->input('name'))) : null,
            'asset_code'  => $this->input('asset_code') ? strip_tags(trim($this->input('asset_code'))) : null,
            'category'    => $this->input('category') ? strip_tags(trim($this->input('category'))) : null,
            'location'    => $this->input('location') ? strip_tags(trim($this->input('location'))) : null,
            'description' => $this->input('description') ? strip_tags(trim($this->input('description'))) : null,
        ]);
    }

    public function rules(): array
    {
        return [
            'name'        => ['required', 'string', 'max:255'],
            'asset_code'  => ['required', 'string', 'max:100', 'unique:assets,asset_code'],
            'category'    => ['required', 'string', 'max:100'],
            'location'    => ['required', 'string', 'max:255'],
            'status'      => ['required', 'in:active,inactive,under_maintenance'],
            'description' => ['nullable', 'string', 'max:5000'],
        ];
    }
}
