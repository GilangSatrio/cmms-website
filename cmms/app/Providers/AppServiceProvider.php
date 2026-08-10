<?php

namespace App\Providers;

use App\Models\Asset;
use App\Models\Part;
use App\Models\User;
use App\Models\WorkOrder;
use App\Observers\AssetObserver;
use App\Observers\PartObserver;
use App\Observers\UserObserver;
use App\Observers\WorkOrderObserver;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        User::observe(UserObserver::class);
        Asset::observe(AssetObserver::class);
        WorkOrder::observe(WorkOrderObserver::class);
        Part::observe(PartObserver::class);

        // In local/development environments, enable strict mode so Eloquent
        // throws exceptions for lazy-loaded relationships (N+1 detection) and
        // accessing non-existent attributes. This surfaces any missed eager
        // loads before they reach production.
        // Laravel Debugbar (barryvdh/laravel-debugbar, dev dependency) also
        // provides a query panel in the browser toolbar for visual N+1 inspection.
        if ($this->app->environment('local')) {
            Model::preventLazyLoading();
        }
    }
}
