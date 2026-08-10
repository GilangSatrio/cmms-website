<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware) {
        // Enforce HTTPS in non-local environments (Requirement 13.6).
        // ForceHttps runs on every request before any other middleware.
        $middleware->prepend(\App\Http\Middleware\ForceHttps::class);

        // Add VerifyCsrfToken to the API middleware group so that all
        // state-changing API requests (POST, PUT, PATCH, DELETE) require a
        // valid X-XSRF-TOKEN header (Requirement 13.1).
        $middleware->api(prepend: [
            \Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class,
            \App\Http\Middleware\Authenticate::class,
        ]);

        $middleware->alias([
            'auth'           => \App\Http\Middleware\Authenticate::class,
            'role'           => \App\Http\Middleware\CheckRole::class,
            'throttle.login' => \App\Http\Middleware\ThrottleLoginAttempts::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions) {
        //
    })->create();
