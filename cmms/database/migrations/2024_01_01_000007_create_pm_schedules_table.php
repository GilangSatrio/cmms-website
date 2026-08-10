<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_schedules', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->foreignId('asset_id')->constrained('assets');
            $table->enum('frequency_type', ['daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom']);
            $table->unsignedInteger('frequency_days')->nullable();
            $table->text('task_description');
            $table->foreignId('assigned_to')->constrained('users');
            $table->date('next_due_date');
            $table->timestamp('last_generated_at')->nullable();
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by')->constrained('users');
            $table->timestamps();

            $table->index('asset_id');
            $table->index('assigned_to');
            $table->index('next_due_date');
            $table->index('is_active');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_schedules');
    }
};
