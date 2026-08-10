<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdateAssetRequest extends FormRequest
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
        foreach (['name', 'asset_code', 'category', 'location', 'description'] as $field) {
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
        $assetId = $this->route('id');

        return [
            'name'        => ['sometimes', 'required', 'string', 'max:255'],
            'asset_code'  => ['sometimes', 'required', 'string', 'max:100', "unique:assets,asset_code,{$assetId}"],
            'category'    => ['sometimes', 'required', 'string', 'max:100'],
            'location'    => ['sometimes', 'required', 'string', 'max:255'],
            'status'      => ['sometimes', 'required', 'in:active,inactive,under_maintenance'],
            'description' => ['nullable', 'string', 'max:5000'],
        ];
    }
}
