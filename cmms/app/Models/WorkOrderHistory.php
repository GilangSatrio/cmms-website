<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class WorkOrderHistory extends Model
{
    /**
     * Disable both timestamps; we manage created_at manually.
     */
    public $timestamps = false;

    protected $fillable = [
        'work_order_id',
        'changed_by',
        'old_status',
        'new_status',
        'note',
        'created_at',
    ];

    protected function casts(): array
    {
        return [
            'created_at' => 'datetime',
        ];
    }

    public function workOrder()
    {
        return $this->belongsTo(WorkOrder::class);
    }

    public function changedBy()
    {
        return $this->belongsTo(User::class, 'changed_by');
    }
}
