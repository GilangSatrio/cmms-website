<?php

namespace App\Services;

use App\Models\PMChecklistItem;
use App\Models\PMSchedule;
use App\Services\DashboardCacheInvalidator;
use Carbon\Carbon;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;

class PMScheduleService
{
    public function __construct(
        private readonly DashboardCacheInvalidator $cacheInvalidator,
    ) {}
    /**
     * Return a paginated list of PM schedules with eager-loaded relationships,
     * optionally filtered.
     *
     * Supported filters: asset_id, is_active
     */
    public function list(array $filters = []): LengthAwarePaginator
    {
        // Eager-load all relationships accessed in list views to prevent N+1 queries.
        // 'asset'        — asset name/code shown in the PM schedule row
        // 'assignedTo'   — technician name shown in the PM schedule row
        // 'checklistItems' — checklist displayed inline in the schedule detail
        $query = PMSchedule::with(['asset:id,name,asset_code', 'assignedTo:id,name', 'checklistItems']);

        if (isset($filters['asset_id']) && $filters['asset_id'] !== '') {
            $query->where('asset_id', $filters['asset_id']);
        }

        if (isset($filters['is_active']) && $filters['is_active'] !== '') {
            $query->where('is_active', (bool) $filters['is_active']);
        }

        return $query->orderByDesc('created_at')->paginate(50);
    }

    /**
     * Create a new PM schedule and its checklist items inside a DB transaction.
     *
     * Optionally creates checklist items if 'checklist_items' key is present in $data.
     * Each checklist item should be an array with 'description' and optional 'sort_order'.
     */
    public function create(array $data, int $userId): PMSchedule
    {
        return DB::transaction(function () use ($data, $userId) {
            $checklistItems = $data['checklist_items'] ?? [];
            unset($data['checklist_items']);

            $data['created_by'] = $userId;
            $data['is_active']  = $data['is_active'] ?? true;

            $schedule = PMSchedule::create($data);

            foreach ($checklistItems as $index => $item) {
                PMChecklistItem::create([
                    'pm_schedule_id' => $schedule->id,
                    'description'    => $item['description'],
                    'sort_order'     => $item['sort_order'] ?? $index,
                ]);
            }

            // A new active PM schedule affects the active_pm_schedules KPI.
            $this->cacheInvalidator->invalidatePmScheduleKpis();

            return $schedule->load(['asset', 'assignedTo', 'checklistItems']);
        });
    }

    /**
     * Update an existing PM schedule and sync its checklist items inside a DB transaction.
     *
     * If 'checklist_items' is present in $data, the existing items are deleted
     * and replaced with the new set.
     */
    public function update(PMSchedule $schedule, array $data): PMSchedule
    {
        return DB::transaction(function () use ($schedule, $data) {
            $checklistItems = null;
            if (array_key_exists('checklist_items', $data)) {
                $checklistItems = $data['checklist_items'];
                unset($data['checklist_items']);
            }

            $schedule->update($data);

            if ($checklistItems !== null) {
                // Sync: delete existing and re-insert
                $schedule->checklistItems()->delete();

                foreach ($checklistItems as $index => $item) {
                    PMChecklistItem::create([
                        'pm_schedule_id' => $schedule->id,
                        'description'    => $item['description'],
                        'sort_order'     => $item['sort_order'] ?? $index,
                    ]);
                }
            }

            // If is_active was changed, the active_pm_schedules KPI is affected.
            if (array_key_exists('is_active', $data)) {
                $this->cacheInvalidator->invalidatePmScheduleKpis();
            }

            return $schedule->fresh(['asset', 'assignedTo', 'checklistItems']);
        });
    }

    /**
     * Deactivate a PM schedule by setting is_active = false.
     */
    public function deactivate(PMSchedule $schedule): void
    {
        $schedule->update(['is_active' => false]);

        // Deactivating a schedule reduces the active_pm_schedules KPI count.
        $this->cacheInvalidator->invalidatePmScheduleKpis();
    }

    /**
     * Return active PM schedules with next_due_date within the next $days days,
     * ordered by next_due_date ascending.
     */
    public function getCalendar(int $days = 30): Collection
    {
        return PMSchedule::with(['asset', 'assignedTo'])
            ->where('is_active', true)
            ->whereBetween('next_due_date', [
                Carbon::today()->toDateString(),
                Carbon::today()->addDays($days)->toDateString(),
            ])
            ->orderBy('next_due_date')
            ->get();
    }

    /**
     * Calculate the next due date based on frequency type and current due date.
     *
     * @param  string      $frequencyType   daily|weekly|monthly|quarterly|annually|custom
     * @param  int|null    $frequencyDays   Used when $frequencyType = 'custom'
     * @param  string      $currentDue      The current next_due_date as a Y-m-d string
     * @return string                       The next due date as a Y-m-d string
     */
    public function calculateNextDue(string $frequencyType, ?int $frequencyDays, string $currentDue): string
    {
        $date = Carbon::parse($currentDue);

        $next = match ($frequencyType) {
            'daily'     => $date->copy()->addDay(),
            'weekly'    => $date->copy()->addWeek(),
            'monthly'   => $date->copy()->addMonth(),
            'quarterly' => $date->copy()->addMonths(3),
            'annually'  => $date->copy()->addYear(),
            'custom'    => $date->copy()->addDays((int) $frequencyDays),
            default     => $date->copy()->addDay(),
        };

        return $next->format('Y-m-d');
    }
}
