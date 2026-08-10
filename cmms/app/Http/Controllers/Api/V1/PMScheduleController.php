<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\SanitizesInput;
use App\Services\PMScheduleService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PMScheduleController extends Controller
{
    use SanitizesInput;
    public function __construct(private readonly PMScheduleService $pmScheduleService) {}

    /**
     * GET /api/v1/pm-schedules
     *
     * List PM schedules, filterable by asset_id and is_active.
     */
    public function index(Request $request): JsonResponse
    {
        $filters = $request->only(['asset_id', 'is_active']);
        $paginator = $this->pmScheduleService->list($filters);

        return response()->json($paginator);
    }

    /**
     * POST /api/v1/pm-schedules
     *
     * Create a new PM schedule.
     */
    public function store(Request $request): JsonResponse
    {
        $input = $this->sanitizeTextFields($request->all(), ['name', 'task_description']);
        // Sanitize nested checklist item descriptions
        if (isset($input['checklist_items']) && is_array($input['checklist_items'])) {
            foreach ($input['checklist_items'] as $i => $item) {
                if (isset($item['description'])) {
                    $input['checklist_items'][$i]['description'] = strip_tags(trim($item['description']));
                }
            }
        }

        $validated = validator($input, [
            'name'             => ['required', 'string', 'max:255'],
            'asset_id'         => ['required', 'integer', 'exists:assets,id'],
            'frequency_type'   => ['required', Rule::in(['daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom'])],
            'frequency_days'   => ['nullable', 'integer', 'min:1', 'required_if:frequency_type,custom'],
            'task_description' => ['required', 'string'],
            'assigned_to'      => ['required', 'integer', 'exists:users,id'],
            'next_due_date'    => ['required', 'date'],
            'is_active'        => ['sometimes', 'boolean'],
            'checklist_items'  => ['sometimes', 'array'],
            'checklist_items.*.description' => ['required_with:checklist_items', 'string', 'max:500'],
            'checklist_items.*.sort_order'  => ['sometimes', 'integer', 'min:0'],
        ])->validate();

        $userId   = $request->user()->id ?? 0;
        $schedule = $this->pmScheduleService->create($validated, $userId);

        return response()->json(['data' => $schedule], 201);
    }

    /**
     * GET /api/v1/pm-schedules/{id}
     *
     * Return a single PM schedule with its checklist items.
     */
    public function show(int $id): JsonResponse
    {
        $schedule = \App\Models\PMSchedule::with(['asset', 'assignedTo', 'checklistItems'])
            ->findOrFail($id);

        return response()->json(['data' => $schedule]);
    }

    /**
     * PUT /api/v1/pm-schedules/{id}
     *
     * Update an existing PM schedule.
     */
    public function update(Request $request, int $id): JsonResponse
    {
        $schedule = \App\Models\PMSchedule::findOrFail($id);

        $input = $this->sanitizeTextFields($request->all(), ['name', 'task_description']);
        if (isset($input['checklist_items']) && is_array($input['checklist_items'])) {
            foreach ($input['checklist_items'] as $i => $item) {
                if (isset($item['description'])) {
                    $input['checklist_items'][$i]['description'] = strip_tags(trim($item['description']));
                }
            }
        }

        $validated = validator($input, [
            'name'             => ['sometimes', 'string', 'max:255'],
            'asset_id'         => ['sometimes', 'integer', 'exists:assets,id'],
            'frequency_type'   => ['sometimes', Rule::in(['daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom'])],
            'frequency_days'   => ['nullable', 'integer', 'min:1'],
            'task_description' => ['sometimes', 'string'],
            'assigned_to'      => ['sometimes', 'integer', 'exists:users,id'],
            'next_due_date'    => ['sometimes', 'date'],
            'is_active'        => ['sometimes', 'boolean'],
            'checklist_items'  => ['sometimes', 'array'],
            'checklist_items.*.description' => ['required_with:checklist_items', 'string', 'max:500'],
            'checklist_items.*.sort_order'  => ['sometimes', 'integer', 'min:0'],
        ])->validate();

        $updated = $this->pmScheduleService->update($schedule, $validated);

        return response()->json(['data' => $updated]);
    }

    /**
     * PATCH /api/v1/pm-schedules/{id}/deactivate
     *
     * Deactivate a PM schedule.
     */
    public function deactivate(int $id): JsonResponse
    {
        $schedule = \App\Models\PMSchedule::findOrFail($id);
        $this->pmScheduleService->deactivate($schedule);

        return response()->json(['message' => 'PM schedule deactivated successfully.']);
    }

    /**
     * GET /api/v1/pm-schedules/calendar
     *
     * Return upcoming PM tasks for the next 30 days (or custom $days).
     */
    public function calendar(Request $request): JsonResponse
    {
        $days     = (int) $request->query('days', 30);
        $days     = max(1, min($days, 365)); // clamp between 1 and 365
        $calendar = $this->pmScheduleService->getCalendar($days);

        return response()->json(['data' => $calendar]);
    }
}
