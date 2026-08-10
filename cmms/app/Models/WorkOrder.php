<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class WorkOrder extends Model
{
    use HasFactory;

    protected $fillable = [
        'title',
        'asset_id',
        'priority',
        'type',
        'status',
        'assigned_to',
        'created_by',
        'due_date',
        'is_overdue',
        'pm_schedule_id',
        'actual_labor_hours',
        'completion_note',
        'completed_at',
        'closed_at',
    ];

    protected function casts(): array
    {
        return [
            'due_date'           => 'date',
            'completed_at'       => 'datetime',
            'closed_at'          => 'datetime',
            'is_overdue'         => 'boolean',
            'actual_labor_hours' => 'decimal:2',
        ];
    }

    public function asset()
    {
        return $this->belongsTo(Asset::class);
    }

    public function assignedTo()
    {
        return $this->belongsTo(User::class, 'assigned_to');
    }

    public function createdBy()
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function pmSchedule()
    {
        return $this->belongsTo(PMSchedule::class);
    }

    public function histories()
    {
        return $this->hasMany(WorkOrderHistory::class);
    }

    public function files()
    {
        return $this->morphMany(File::class, 'fileable');
    }

    public function inventoryTransactions()
    {
        return $this->hasMany(InventoryTransaction::class);
    }
}
