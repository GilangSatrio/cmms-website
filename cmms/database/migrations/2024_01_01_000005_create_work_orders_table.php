<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('work_orders', function (Blueprint $table) {
            $table->id();
            $table->string('title');
            $table->foreignId('asset_id')->constrained('assets');
            $table->enum('priority', ['low', 'medium', 'high', 'critical']);
            $table->enum('type', ['corrective', 'preventive', 'inspection']);
            $table->enum('status', ['open', 'in_progress', 'pending_parts', 'completed', 'closed'])->default('open');
            $table->foreignId('assigned_to')->constrained('users');
            $table->foreignId('created_by')->constrained('users');
            $table->date('due_date');
            $table->boolean('is_overdue')->default(false);
            // FK to pm_schedules added in migration 000014 (after pm_schedules table is created)
            $table->unsignedBigInteger('pm_schedule_id')->nullable();
            $table->decimal('actual_labor_hours', 6, 2)->nullable();
            $table->text('completion_note')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('closed_at')->nullable();
            $table->timestamps();

            $table->index('asset_id');
            $table->index('assigned_to');
            $table->index('created_by');
            $table->index('status');
            $table->index('priority');
            $table->index('type');
            $table->index('due_date');
            $table->index('is_overdue');
            $table->index('pm_schedule_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('work_orders');
    }
};
