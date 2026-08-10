<?php

use Illuminate\Support\Facades\Schedule;

/*
|--------------------------------------------------------------------------
| Console Routes (Laravel 11 Scheduler)
|--------------------------------------------------------------------------
*/

// Generate PM work orders every hour
Schedule::command('cmms:generate-pm-work-orders')->hourly();

// Mark overdue work orders daily at 00:05
Schedule::command('cmms:mark-overdue-work-orders')->dailyAt('00:05');
