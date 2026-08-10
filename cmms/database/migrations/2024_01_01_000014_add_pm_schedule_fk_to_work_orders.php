<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Add the deferred foreign key constraint from work_orders.pm_schedule_id
     * to pm_schedules.id. This migration runs after pm_schedules table exists.
     */
    public function up(): void
    {
        Schema::table('work_orders', function (Blueprint $table) {
            $table->foreign('pm_schedule_id')
                  ->references('id')
                  ->on('pm_schedules')
                  ->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('work_orders', function (Blueprint $table) {
            $table->dropForeign(['pm_schedule_id']);
        });
    }
};
