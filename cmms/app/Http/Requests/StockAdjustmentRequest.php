<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StockAdjustmentRequest extends FormRequest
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
        if ($this->input('reason_code') !== null) {
            $this->merge([
                'reason_code' => strip_tags(trim($this->input('reason_code'))),
            ]);
        }
    }

    public function rules(): array
    {
        return [
            'quantity'    => ['required', 'integer'],
            'reason_code' => ['required', 'string', 'max:100'],
        ];
    }
}
