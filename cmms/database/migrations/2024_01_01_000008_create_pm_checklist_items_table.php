<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_checklist_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('pm_schedule_id')->constrained('pm_schedules')->cascadeOnDelete();
            $table->string('description', 500);
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();

            $table->index('pm_schedule_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_checklist_items');
    }
};
