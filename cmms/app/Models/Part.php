<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Part extends Model
{
    use HasFactory;

    protected $fillable = [
        'name',
        'part_number',
        'unit_of_measure',
        'minimum_stock_level',
        'current_stock',
        'is_active',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'is_active'           => 'boolean',
            'minimum_stock_level' => 'integer',
            'current_stock'       => 'integer',
        ];
    }

    public function transactions()
    {
        return $this->hasMany(InventoryTransaction::class);
    }

    public function workOrderParts()
    {
        return $this->hasMany(WorkOrderPart::class);
    }

    public function createdBy()
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
