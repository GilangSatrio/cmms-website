<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * ForceHttps Middleware
 *
 * Redirects all HTTP requests to HTTPS in non-local environments.
 * Also sets the Strict-Transport-Security (HSTS) header on HTTPS responses
 * to instruct browsers to always use HTTPS for this origin.
 *
 * Implements Requirement 13.6: HTTPS enforcement in production deployments.
 *
 * Registration: applied globally via bootstrap/app.php for non-local APP_ENV.
 */
class ForceHttps
{
    /**
     * Handle an incoming request.
     *
     * In non-local environments, redirect plain HTTP requests to their HTTPS
     * equivalent with a 301 permanent redirect. HTTPS requests pass through
     * and receive an HSTS header.
     */
    public function handle(Request $request, Closure $next): Response
    {
        // Only enforce HTTPS outside of local development.
        if (app()->environment('local')) {
            return $next($request);
        }

        // Redirect HTTP → HTTPS with a permanent redirect.
        if (! $request->secure()) {
            return redirect()->secure($request->getRequestUri(), 301);
        }

        /** @var Response $response */
        $response = $next($request);

        // Add HSTS header: max-age 1 year, include subdomains.
        // This tells browsers to always use HTTPS for this domain.
        $response->headers->set(
            'Strict-Transport-Security',
            'max-age=31536000; includeSubDomains'
        );

        return $response;
    }
}
