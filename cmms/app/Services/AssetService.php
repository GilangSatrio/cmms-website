<?php

namespace App\Services;

use App\Models\Asset;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Validation\ValidationException;

class AssetService
{
    /**
     * Return a paginated list of assets, optionally filtered.
     *
     * Supported filters:
     *   name       — partial match (LIKE)
     *   asset_code — partial match (LIKE)
     *   category   — exact match
     *   location   — exact match
     *   status     — exact match
     *
     * @param  array  $filters
     * @return LengthAwarePaginator
     */
    public function list(array $filters = []): LengthAwarePaginator
    {
        // Eager-load all relationships accessed in list views to prevent N+1 queries.
        // 'createdBy' — creator name shown in the asset row
        // 'updatedBy' — last editor name shown in the asset detail panel
        $query = Asset::query()->with(['createdBy:id,name', 'updatedBy:id,name']);

        if (!empty($filters['name'])) {
            $query->where('name', 'like', '%' . $filters['name'] . '%');
        }

        if (!empty($filters['asset_code'])) {
            $query->where('asset_code', 'like', '%' . $filters['asset_code'] . '%');
        }

        if (!empty($filters['category'])) {
            $query->where('category', $filters['category']);
        }

        if (!empty($filters['location'])) {
            $query->where('location', $filters['location']);
        }

        if (!empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        return $query->orderBy('created_at', 'desc')->paginate(50);
    }

    /**
     * Create a new asset.
     *
     * Throws a ValidationException if the asset_code is already in use.
     *
     * @param  array  $data
     * @param  int    $userId  The authenticated user creating the asset.
     * @return Asset
     *
     * @throws ValidationException
     */
    public function create(array $data, int $userId): Asset
    {
        $this->assertUniqueAssetCode($data['asset_code'] ?? '');

        return Asset::create(array_merge($data, [
            'created_by' => $userId,
        ]));
    }

    /**
     * Update an existing asset.
     *
     * Throws a ValidationException if the new asset_code is already used by
     * a different asset.
     *
     * @param  int    $id
     * @param  array  $data
     * @param  int    $userId  The authenticated user performing the update.
     * @return Asset
     *
     * @throws ValidationException
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     */
    public function update(int $id, array $data, int $userId): Asset
    {
        $asset = Asset::findOrFail($id);

        if (!empty($data['asset_code']) && $data['asset_code'] !== $asset->asset_code) {
            $this->assertUniqueAssetCode($data['asset_code'], $id);
        }

        $asset->update(array_merge($data, [
            'updated_by' => $userId,
        ]));

        return $asset->fresh();
    }

    /**
     * Deactivate an asset by setting its status to 'inactive'.
     *
     * @param  int  $id
     * @param  int  $userId  The authenticated user performing the deactivation.
     * @return void
     *
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     */
    public function deactivate(int $id, int $userId): void
    {
        $asset = Asset::findOrFail($id);

        $asset->update([
            'status'     => 'inactive',
            'updated_by' => $userId,
        ]);
    }

    /**
     * Return the work order history for an asset, ordered newest first.
     *
     * @param  int  $id
     * @return Collection
     *
     * @throws \Illuminate\Database\Eloquent\ModelNotFoundException
     */
    public function getHistory(int $id): Collection
    {
        $asset = Asset::findOrFail($id);

        return $asset->workOrders()
            ->select(['id', 'title', 'status', 'priority', 'type', 'assigned_to', 'created_at'])
            ->with('assignedTo:id,name')
            ->orderBy('created_at', 'desc')
            ->get();
    }

    // -------------------------------------------------------------------------
    // Private helpers
    // -------------------------------------------------------------------------

    /**
     * Assert that the given asset_code is not already in use.
     *
     * @param  string   $code
     * @param  int|null $excludeId  Exclude this asset ID from the uniqueness check (for updates).
     *
     * @throws ValidationException
     */
    private function assertUniqueAssetCode(string $code, ?int $excludeId = null): void
    {
        $query = Asset::where('asset_code', $code);

        if ($excludeId !== null) {
            $query->where('id', '!=', $excludeId);
        }

        if ($query->exists()) {
            throw ValidationException::withMessages([
                'asset_code' => ['The asset code has already been taken.'],
            ]);
        }
    }
}
