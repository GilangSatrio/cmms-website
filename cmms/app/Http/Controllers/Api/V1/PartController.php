<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\StockAdjustmentRequest;
use App\Http\Requests\StorePartRequest;
use App\Http\Requests\UpdatePartRequest;
use App\Models\Part;
use App\Services\InventoryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

class PartController extends Controller
{
    public function __construct(
        private readonly InventoryService $inventoryService,
    ) {}

    /**
     * GET /api/v1/parts
     *
     * Return a paginated, filterable list of parts.
     * Query params: name, part_number, is_active, low_stock, page
     */
    public function index(Request $request): JsonResponse
    {
        $filters = $request->only(['name', 'part_number', 'is_active', 'low_stock']);

        $paginator = $this->inventoryService->list($filters);

        return response()->json($paginator);
    }

    /**
     * POST /api/v1/parts
     *
     * Create a new part. Requires Admin or Supervisor role.
     */
    public function store(StorePartRequest $request): JsonResponse
    {
        try {
            $part = $this->inventoryService->create(
                $request->validated(),
                Auth::id()
            );
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $part->load('createdBy')], 201);
    }

    /**
     * GET /api/v1/parts/{id}
     *
     * Return a single part with its relationships.
     */
    public function show(int $id): JsonResponse
    {
        $part = Part::with('createdBy')
            ->findOrFail($id);

        return response()->json(['data' => $part]);
    }

    /**
     * PUT /api/v1/parts/{id}
     *
     * Update an existing part. Requires Admin or Supervisor role.
     */
    public function update(UpdatePartRequest $request, int $id): JsonResponse
    {
        try {
            $part = $this->inventoryService->update(
                $id,
                $request->validated(),
                Auth::id()
            );
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $part->load('createdBy')]);
    }

    /**
     * PATCH /api/v1/parts/{id}/deactivate
     *
     * Deactivate a part (set is_active = false). Requires Admin or Supervisor role.
     */
    public function deactivate(int $id): JsonResponse
    {
        $this->inventoryService->deactivate($id, Auth::id());

        return response()->json(['message' => 'Part deactivated successfully.']);
    }

    /**
     * POST /api/v1/parts/{id}/adjust
     *
     * Record a stock adjustment (receipt or deduction). Requires Admin or Supervisor role.
     */
    public function adjustStock(StockAdjustmentRequest $request, int $id): JsonResponse
    {
        try {
            $transaction = $this->inventoryService->adjustStock(
                $id,
                $request->integer('quantity'),
                $request->string('reason_code')->toString(),
                Auth::id()
            );
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $transaction->load(['part', 'performedBy'])], 201);
    }

    /**
     * GET /api/v1/parts/{id}/transactions
     *
     * Return the paginated transaction history for a part.
     * Query params: transaction_type, date_from, date_to, page
     */
    public function transactions(Request $request, int $id): JsonResponse
    {
        $filters = $request->only(['transaction_type', 'date_from', 'date_to']);

        $paginator = $this->inventoryService->getTransactionHistory($id, $filters);

        return response()->json($paginator);
    }
}
