<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class PMChecklistItem extends Model
{
    use HasFactory;

    protected $table = 'pm_checklist_items';

    protected $fillable = [
        'pm_schedule_id',
        'description',
        'sort_order',
    ];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
        ];
    }

    // -------------------------------------------------------------------------
    // Relationships
    // -------------------------------------------------------------------------

    /**
     * The PM schedule this checklist item belongs to.
     */
    public function pmSchedule()
    {
        return $this->belongsTo(PMSchedule::class);
    }
}
