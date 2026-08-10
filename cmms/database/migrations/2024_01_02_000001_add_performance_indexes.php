<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Performance Optimization Migration
 *
 * Adds covering/composite indexes identified in the design document to
 * support the most frequent query patterns:
 *
 * notifications: (user_id, is_read, created_at) — covers the unread-count
 *   query and the notification list query without a separate sort pass.
 *
 * files: (fileable_type, fileable_id, id) — covers polymorphic eager-load
 *   queries that also need the PK for ordering.
 *
 * audit_logs: (auditable_type, auditable_id, created_at) — covers the
 *   per-record audit history query with its ORDER BY created_at DESC.
 *
 * work_orders: (assigned_to, status) and (asset_id, status) — covers the
 *   two most common dashboard/list filter combinations.
 *
 * inventory_transactions: (part_id, created_at) — covers the transaction
 *   history list ordered by date.
 *
 * Note: The base composite indexes ((user_id, is_read), (fileable_type,
 * fileable_id), (auditable_type, auditable_id)) were already created in
 * the original table migrations. This migration adds the extended covering
 * variants and the additional query-pattern indexes.
 */
return new class extends Migration
{
    public function up(): void
    {
        // ── notifications ────────────────────────────────────────────────────
        // Covering index for: SELECT COUNT(*) WHERE user_id=? AND is_read=0
        // and for the notification list ordered by created_at DESC.
        Schema::table('notifications', function (Blueprint $table) {
            $table->index(
                ['user_id', 'is_read', 'created_at'],
                'notifications_user_read_created_idx'
            );
        });

        // ── files ────────────────────────────────────────────────────────────
        // Covering index for polymorphic eager-load + ordering by id.
        Schema::table('files', function (Blueprint $table) {
            $table->index(
                ['fileable_type', 'fileable_id', 'id'],
                'files_fileable_id_idx'
            );
        });

        // ── audit_logs ───────────────────────────────────────────────────────
        // Covering index for per-record audit history with date ordering.
        Schema::table('audit_logs', function (Blueprint $table) {
            $table->index(
                ['auditable_type', 'auditable_id', 'created_at'],
                'audit_logs_auditable_created_idx'
            );
        });

        // ── work_orders ──────────────────────────────────────────────────────
        // Covers: WHERE assigned_to=? AND status=? (technician work list)
        Schema::table('work_orders', function (Blueprint $table) {
            $table->index(
                ['assigned_to', 'status'],
                'work_orders_assigned_status_idx'
            );
            // Covers: WHERE asset_id=? AND status=? (asset maintenance history)
            $table->index(
                ['asset_id', 'status'],
                'work_orders_asset_status_idx'
            );
            // Covers: WHERE status NOT IN (...) AND due_date < ? AND is_overdue=0
            // used by MarkOverdueWorkOrders command.
            $table->index(
                ['is_overdue', 'due_date', 'status'],
                'work_orders_overdue_due_status_idx'
            );
        });

        // ── inventory_transactions ───────────────────────────────────────────
        // Covers: WHERE part_id=? ORDER BY created_at DESC (transaction history)
        Schema::table('inventory_transactions', function (Blueprint $table) {
            $table->index(
                ['part_id', 'created_at'],
                'inventory_transactions_part_created_idx'
            );
        });
    }

    public function down(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            $table->dropIndex('notifications_user_read_created_idx');
        });

        Schema::table('files', function (Blueprint $table) {
            $table->dropIndex('files_fileable_id_idx');
        });

        Schema::table('audit_logs', function (Blueprint $table) {
            $table->dropIndex('audit_logs_auditable_created_idx');
        });

        Schema::table('work_orders', function (Blueprint $table) {
            $table->dropIndex('work_orders_assigned_status_idx');
            $table->dropIndex('work_orders_asset_status_idx');
            $table->dropIndex('work_orders_overdue_due_status_idx');
        });

        Schema::table('inventory_transactions', function (Blueprint $table) {
            $table->dropIndex('inventory_transactions_part_created_idx');
        });
    }
};
