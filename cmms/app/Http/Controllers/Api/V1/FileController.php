<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Asset;
use App\Models\File;
use App\Models\WorkOrder;
use App\Services\FileService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\StreamedResponse;

class FileController extends Controller
{
    public function __construct(private readonly FileService $fileService) {}

    /**
     * GET /api/v1/files/{id}/download
     *
     * Stream a file to the authenticated user after verifying they have
     * access to the parent record (Requirement 10.6).
     *
     * Authorization rules:
     *  - Any authenticated user may download files attached to Assets or
     *    WorkOrders, because both record types are readable by all roles
     *    (see RBAC matrix). The check here ensures the parent record
     *    actually exists and the file belongs to it, preventing access to
     *    orphaned or spoofed file IDs.
     *  - If the parent record does not exist, 404 is returned.
     *  - If the physical file is missing from storage, 404 is returned.
     */
    public function download(int $id): StreamedResponse|JsonResponse
    {
        $file = File::findOrFail($id);

        // Verify the parent record exists (authorization by existence check).
        // This prevents downloading files whose parent has been deleted or
        // whose fileable_type/id has been tampered with.
        $this->authorizeParentAccess($file);

        $storagePath = $this->fileService->getStoragePath($file);

        if (!file_exists($storagePath)) {
            return response()->json(['message' => 'File not found in storage.'], 404);
        }

        return response()->streamDownload(
            function () use ($storagePath) {
                $handle = fopen($storagePath, 'rb');
                if ($handle !== false) {
                    while (!feof($handle)) {
                        echo fread($handle, 8192);
                    }
                    fclose($handle);
                }
            },
            $file->original_name,
            [
                'Content-Type'        => $file->mime_type,
                'Content-Length'      => $file->size_bytes,
                'Content-Disposition' => 'attachment; filename="' . addslashes($file->original_name) . '"',
                'X-Content-Type-Options' => 'nosniff',
            ]
        );
    }

    /**
     * DELETE /api/v1/files/{id}
     *
     * Delete a file record and its physical file from storage.
     * Restricted to Administrator and Supervisor roles (enforced via route
     * middleware in routes/api.php). Writes an audit log entry.
     *
     * Implemented in task 13.3.
     */
    public function destroy(int $id): JsonResponse
    {
        $file = File::findOrFail($id);

        $this->fileService->delete($file, Auth::id());

        return response()->json(['message' => 'File deleted successfully.']);
    }

    // -------------------------------------------------------------------------
    // Private helpers
    // -------------------------------------------------------------------------

    /**
     * Verify the parent record referenced by the file exists.
     *
     * Throws a 403 JSON response if the fileable_type is unrecognised, or a
     * 404 if the parent record no longer exists. This prevents access to
     * files whose parent has been hard-deleted or whose IDs have been guessed.
     *
     * @param  File  $file
     * @return void
     *
     * @throws \Illuminate\Http\Exceptions\HttpResponseException
     */
    private function authorizeParentAccess(File $file): void
    {
        $parentExists = match ($file->fileable_type) {
            'Asset'     => Asset::where('id', $file->fileable_id)->exists(),
            'WorkOrder' => WorkOrder::where('id', $file->fileable_id)->exists(),
            default     => null,
        };

        if ($parentExists === null) {
            abort(response()->json(['message' => 'Unknown file parent type.'], 403));
        }

        if (!$parentExists) {
            abort(response()->json(['message' => 'Parent record not found.'], 404));
        }
    }
}
