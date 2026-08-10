<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class InventoryTransaction extends Model
{
    /**
     * Disable both timestamps; we manage created_at manually.
     */
    public $timestamps = false;

    protected $fillable = [
        'part_id',
        'work_order_id',
        'transaction_type',
        'quantity',
        'reason_code',
        'performed_by',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'created_at' => 'datetime',
            'quantity'   => 'integer',
        ];
    }

    public function part()
    {
        return $this->belongsTo(Part::class);
    }

    public function workOrder()
    {
        return $this->belongsTo(WorkOrder::class);
    }

    public function performedBy()
    {
        return $this->belongsTo(User::class, 'performed_by');
    }
}
