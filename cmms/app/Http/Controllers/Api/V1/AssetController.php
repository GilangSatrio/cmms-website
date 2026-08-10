<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreAssetRequest;
use App\Http\Requests\UpdateAssetRequest;
use App\Services\AssetService;
use App\Services\FileService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\ValidationException;

class AssetController extends Controller
{
    public function __construct(
        private readonly AssetService $assetService,
        private readonly FileService  $fileService,
    ) {}

    /**
     * GET /api/v1/assets
     *
     * Return a paginated, filterable list of assets.
     * Query params: name, asset_code, category, location, status, page
     */
    public function index(Request $request): JsonResponse
    {
        $filters = $request->only(['name', 'asset_code', 'category', 'location', 'status']);

        $paginator = $this->assetService->list($filters);

        return response()->json($paginator);
    }

    /**
     * POST /api/v1/assets
     *
     * Create a new asset.
     */
    public function store(StoreAssetRequest $request): JsonResponse
    {
        try {
            $asset = $this->assetService->create(
                $request->validated(),
                Auth::id()
            );
        } catch (ValidationException $e) {
            return response()->json([
                'message' => 'The given data was invalid.',
                'errors'  => $e->errors(),
            ], 422);
        }

        return response()->json(['data' => $asset->load('createdBy')], 201);
    }

    /**
     * GET /api/v1/assets/{id}
     *
     * Return a single asset with its relationships.
     */
    public function show(int $id): JsonResponse
    {
        $asset = \App\Models\Asset::with(['createdBy', 'updatedBy', 'files.uploadedBy'])
            ->findOrFail($id);

        return response()->json(['data' => $asset]);
    }

    /**
     * PUT /api/v1/assets/{id}
     *
     * Update an existing asset.
     */
    public function update(UpdateAssetRequest $request, int $id): JsonResponse
    {
        try {
            $asset = $this->assetService->update(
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

        return response()->json(['data' => $asset->load('updatedBy')]);
    }

    /**
     * PATCH /api/v1/assets/{id}/deactivate
     *
     * Deactivate an asset (set status to 'inactive').
     */
    public function deactivate(int $id): JsonResponse
    {
        $this->assetService->deactivate($id, Auth::id());

        return response()->json(['message' => 'Asset deactivated successfully.']);
    }

    /**
     * GET /api/v1/assets/{id}/history
     *
     * Return the work order history for an asset.
     */
    public function history(int $id): JsonResponse
    {
        $history = $this->assetService->getHistory($id);

        return response()->json(['data' => $history]);
    }

    /**
     * POST /api/v1/assets/{id}/files
     *
     * Attach a file to an asset. Delegates to FileService.
     */
    public function attachFile(Request $request, int $id): JsonResponse
    {
        // Ensure the asset exists before attempting the upload
        \App\Models\Asset::findOrFail($id);

        $request->validate([
            'file' => ['required', 'file', 'max:20480'],
        ]);

        $file = $this->fileService->upload(
            $request->file('file'),
            'Asset',
            $id,
            Auth::id()
        );

        return response()->json(['data' => $file], 201);
    }
}
