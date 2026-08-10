<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('parts', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('part_number', 100)->unique();
            $table->string('unit_of_measure', 50);
            $table->unsignedInteger('minimum_stock_level')->default(0);
            $table->unsignedInteger('current_stock')->default(0);
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by')->constrained('users');
            $table->timestamps();

            $table->index('is_active');
            $table->index('current_stock');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('parts');
    }
};
