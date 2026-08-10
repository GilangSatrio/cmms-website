<?php

namespace App\Services;

use App\Models\File;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class FileService
{
    /**
     * MIME types allowed for upload (Requirement 10.1).
     * Validated against the actual MIME type, not just the extension.
     */
    private const ALLOWED_MIME_TYPES = [
        'image/jpeg',
        'image/png',
        'image/gif',
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];

    /**
     * Maximum allowed file size in bytes: 20 MB (Requirement 10.3).
     */
    private const MAX_SIZE_BYTES = 20 * 1024 * 1024;

    public function __construct(private readonly AuditLogger $auditLogger) {}

    /**
     * Validate, store, and record a file upload.
     *
     * Validates the MIME type against the allowlist and enforces the 20 MB
     * size limit before storing the file outside the web root. A UUID4-based
     * stored_name prevents enumeration attacks (Requirement 10.7). An audit
     * log entry is written after a successful upload.
     *
     * @param  UploadedFile  $file          The uploaded file from the request.
     * @param  string        $fileableType  Polymorphic parent type ('Asset', 'WorkOrder').
     * @param  int           $fileableId    ID of the parent record.
     * @param  int           $userId        The authenticated user performing the upload.
     * @return File                         The persisted File model instance.
     *
     * @throws ValidationException  When the MIME type is disallowed or the file exceeds 20 MB.
     */
    public function upload(
        UploadedFile $file,
        string $fileableType,
        int $fileableId,
        int $userId
    ): File {
        // Validate MIME type by inspecting the actual file content (Requirement 10.2).
        $mimeType = $file->getMimeType();
        if (!in_array($mimeType, self::ALLOWED_MIME_TYPES, true)) {
            throw ValidationException::withMessages([
                'file' => [
                    'The file type is not allowed. Accepted types: JPEG, PNG, GIF, PDF, DOCX.',
                ],
            ]);
        }

        // Validate file size (Requirement 10.3 / 10.4).
        if ($file->getSize() > self::MAX_SIZE_BYTES) {
            throw ValidationException::withMessages([
                'file' => ['The file must not exceed 20 MB.'],
            ]);
        }

        // Generate a UUID4-based filename to prevent enumeration (Requirement 10.7).
        // Preserve the original extension for MIME-type transparency on download.
        $extension  = $file->getClientOriginalExtension();
        $storedName = Str::uuid()->toString() . ($extension ? '.' . $extension : '');

        // Store to storage/app/uploads/{fileableType}/ (outside web root — Requirement 10.5).
        // The 'uploads' disk root is storage_path('app/uploads') (see config/filesystems.php).
        $directory = strtolower($fileableType);
        $file->storeAs($directory, $storedName, 'uploads');

        // Persist the file record.
        $fileRecord = File::create([
            'fileable_type' => $fileableType,
            'fileable_id'   => $fileableId,
            'original_name' => $file->getClientOriginalName(),
            'stored_name'   => $storedName,
            'mime_type'     => $mimeType,
            'size_bytes'    => $file->getSize(),
            'uploaded_by'   => $userId,
            'created_at'    => now(),
        ]);

        // Write audit log entry.
        $this->auditLogger->log(
            'file.uploaded',
            $userId,
            $fileableType,
            $fileableId,
            null,
            [
                'file_id'       => $fileRecord->id,
                'original_name' => $fileRecord->original_name,
                'mime_type'     => $mimeType,
                'size_bytes'    => $fileRecord->size_bytes,
            ]
        );

        return $fileRecord;
    }

    /**
     * Delete a file record and its physical file from storage.
     *
     * Removes the stored file from the 'uploads' disk and deletes the
     * database record. An audit log entry is written after deletion.
     *
     * @param  File  $file    The File model instance to delete.
     * @param  int   $userId  The authenticated user performing the deletion.
     * @return void
     */
    public function delete(File $file, int $userId): void
    {
        $directory  = strtolower($file->fileable_type);
        $storagePath = $directory . '/' . $file->stored_name;

        // Remove the physical file from the uploads disk.
        if (Storage::disk('uploads')->exists($storagePath)) {
            Storage::disk('uploads')->delete($storagePath);
        }

        // Capture details before deletion for the audit log.
        $auditData = [
            'file_id'        => $file->id,
            'original_name'  => $file->original_name,
            'fileable_type'  => $file->fileable_type,
            'fileable_id'    => $file->fileable_id,
        ];

        $file->delete();

        // Write audit log entry.
        $this->auditLogger->log(
            'file.deleted',
            $userId,
            $auditData['fileable_type'],
            $auditData['fileable_id'],
            $auditData,
            null
        );
    }

    /**
     * Retrieve the absolute storage path for a file.
     *
     * Used by the download endpoint to stream the file to the client.
     *
     * @param  File  $file
     * @return string  Full path on the local filesystem.
     */
    public function getStoragePath(File $file): string
    {
        $directory = strtolower($file->fileable_type);
        return Storage::disk('uploads')->path($directory . '/' . $file->stored_name);
    }
}
