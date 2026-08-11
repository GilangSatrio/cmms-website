<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__ . '/../routes/web.php',
        api: __DIR__ . '/../routes/api.php',
        commands: __DIR__ . '/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware) {
        // Enforce HTTPS in non-local environments (Requirement 13.6).
        // ForceHttps runs on every request before any other middleware.
        $middleware->prepend(\App\Http\Middleware\ForceHttps::class);

        // API routes need session support so session-based authentication
        // can work correctly. The route file continues to apply auth where needed.
        $middleware->api(prepend: [
            \Illuminate\Session\Middleware\StartSession::class,
            \Illuminate\View\Middleware\ShareErrorsFromSession::class,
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
