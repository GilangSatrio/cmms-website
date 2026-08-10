<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Concerns\SanitizesInput;
use App\Http\Requests\StoreWorkOrderRequest;
use App\Http\Requests\UpdateWorkOrderStatusRequest;
use App\Models\WorkOrder;
use App\Services\FileService;
use App\Services\WorkOrderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

class WorkOrderController extends Controller
{
    use SanitizesInput;
    public function __construct(
        private readonly WorkOrderService $workOrderService,
        private readonly FileService $fileService,
    ) {}

    /**
     * GET /api/v1/work-orders
     * List work orders with optional filters.
     */
    public function index(Request $request): JsonResponse
    {
        $filters = $request->only([
            'status',
            'priority',
            'type',
            'assigned_to',
            'asset_id',
            'date_from',
            'date_to',
        ]);

        $paginator = $this->workOrderService->list($filters);

        return response()->json($paginator);
    }

    /**
     * POST /api/v1/work-orders
     * Create a new work order.
     */
    public function store(StoreWorkOrderRequest $request): JsonResponse
    {
        $workOrder = $this->workOrderService->create(
            $request->validated(),
            Auth::id()
        );

        return response()->json(['data' => $workOrder->load(['asset', 'assignedTo', 'createdBy'])], 201);
    }

    /**
     * GET /api/v1/work-orders/{id}
     * Get a single work order with all relationships.
     */
    public function show(int $id): JsonResponse
    {
        $workOrder = WorkOrder::with([
            'asset',
            'assignedTo',
            'createdBy',
            'histories.changedBy',
            'files',
            'inventoryTransactions.part',
            'inventoryTransactions.performedBy',
            'pmSchedule',
        ])->findOrFail($id);

        return response()->json(['data' => $workOrder]);
    }

    /**
     * PUT /api/v1/work-orders/{id}
     * Update a work order's fields.
     */
    public function update(Request $request, int $id): JsonResponse
    {
        $input = $this->sanitizeTextFields($request->all(), ['title']);

        $validated = validator($input, [
            'title'       => ['sometimes', 'string', 'max:255'],
            'asset_id'    => ['sometimes', 'integer', 'exists:assets,id'],
            'priority'    => ['sometimes', 'in:low,medium,high,critical'],
            'type'        => ['sometimes', 'in:corrective,preventive,inspection'],
            'assigned_to' => ['sometimes', 'integer', 'exists:users,id'],
            'due_date'    => ['sometimes', 'date'],
        ])->validate();

        $workOrder = $this->workOrderService->update($id, $validated, Auth::id());

        return response()->json(['data' => $workOrder->load(['asset', 'assignedTo', 'createdBy'])]);
    }

    /**
     * PATCH /api/v1/work-orders/{id}/status
     * Transition a work order to a new status.
     */
    public function updateStatus(UpdateWorkOrderStatusRequest $request, int $id): JsonResponse
    {
        try {
            $validated = $request->validated();
            $extra     = array_filter([
                'actual_labor_hours' => $validated['actual_labor_hours'] ?? null,
                'completion_note'    => $validated['completion_note'] ?? null,
                'note'               => $validated['note'] ?? null,
            ], fn ($v) => $v !== null);

            $workOrder = $this->workOrderService->updateStatus(
                $id,
                $validated['status'],
                Auth::id(),
                $extra
            );

            return response()->json(['data' => $workOrder->load(['asset', 'assignedTo'])]);
        } catch (ValidationException $e) {
            return response()->json(['errors' => $e->errors()], 422);
        }
    }

    /**
     * POST /api/v1/work-orders/{id}/files
     * Attach a file to a work order.
     */
    public function attachFile(Request $request, int $id): JsonResponse
    {
        // Ensure the work order exists before attempting the upload.
        WorkOrder::findOrFail($id);

        $request->validate([
            'file' => ['required', 'file', 'max:20480'],
        ]);

        try {
            $file = $this->fileService->upload(
                $request->file('file'),
                'WorkOrder',
                $id,
                Auth::id()
            );
        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $file], 201);
    }

    /**
     * POST /api/v1/work-orders/{id}/parts
     * Record part usage against a work order.
     */
    public function recordPartUsage(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'part_id'  => ['required', 'integer', 'exists:parts,id'],
            'quantity' => ['required', 'integer', 'min:1'],
        ]);

        try {
            $transaction = $this->workOrderService->recordPartUsage(
                $id,
                $validated['part_id'],
                $validated['quantity'],
                Auth::id()
            );

            return response()->json(['data' => $transaction->load(['part', 'performedBy'])], 201);
        } catch (ValidationException $e) {
            return response()->json(['errors' => $e->errors()], 422);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    /**
     * GET /api/v1/work-orders/{id}/history
     * Get the status change history for a work order.
     */
    public function history(int $id): JsonResponse
    {
        $workOrder = WorkOrder::findOrFail($id);

        $history = $workOrder->histories()
            ->with('changedBy')
            ->orderByDesc('created_at')
            ->get();

        return response()->json(['data' => $history]);
    }
}
