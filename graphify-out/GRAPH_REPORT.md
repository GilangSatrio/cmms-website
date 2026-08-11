# Graph Report - .  (2026-08-11)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1090 nodes · 2437 edges · 79 communities (67 shown, 12 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 128 edges (avg confidence: 0.76)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- sanitize
- WorkOrder
- AuditLogger
- app.js
- composer.json
- workOrders.js
- SendWorkOrderNotification
- inventory.js
- Illuminate\Foundation\Http\FormRequest
- ui.js
- Asset
- Part
- Generators
- Closure
- reports.js
- Illuminate\Http\JsonResponse
- User
- Illuminate\Database\Eloquent\Model
- AssetController
- FileService
- package.json
- P2RbacEnforcementTest
- Asset.php
- P5AtomicityTest
- Illuminate\Foundation\Testing\RefreshDatabase
- PerformanceTestSeeder
- dashboard.js
- ReportController
- cmms/composer.json
- scripts
- P4NonNegativeStockTest
- DashboardPerformanceTest
- P9SessionExpiryTest
- P3StatusTransitionTest
- require-dev
- PropertyTestCase
- P7UniqueConstraintsTest
- SmokeTest
- config
- Handler
- WorkOrderController
- require
- psr-4
- post-create-project-cmd
- check-sql-injection.sh

## God Nodes (most connected - your core abstractions)
1. `sanitize()` - 76 edges
2. `User` - 69 edges
3. `WorkOrder` - 60 edges
4. `Generators` - 51 edges
5. `Part` - 37 edges
6. `Asset` - 35 edges
7. `AuditLogger` - 33 edges
8. `can()` - 29 edges
9. `showToast()` - 27 edges
10. `PMSchedule` - 24 edges

## Surprising Connections (you probably didn't know these)
- `keywords` --extends--> `maintenance`  [EXTRACTED]
  cmms/composer.json → composer.json
- `post-autoload-dump` --extends--> `Illuminate\\Foundation\\ComposerScripts::postAutoloadDump`  [EXTRACTED]
  cmms/composer.json → composer.json
- `post-autoload-dump` --extends--> `@php artisan package:discover --ansi`  [EXTRACTED]
  cmms/composer.json → composer.json
- `post-update-cmd` --extends--> `@php artisan vendor:publish --tag=laravel-assets --ansi --force`  [EXTRACTED]
  cmms/composer.json → composer.json
- `post-root-package-install` --extends--> `@php -r \"file_exists('.env') || copy('.env.example', '.env');\`  [EXTRACTED]
  cmms/composer.json → composer.json

## Import Cycles
- None detected.

## Communities (79 total, 12 thin omitted)

### Community 0 - "sanitize"
Cohesion: 0.06
Nodes (89): can(), activeFilters, appendRows(), buildPageShell(), closeSlideOver(), confirmDeactivate(), deactivateAsset(), detailRow() (+81 more)

### Community 1 - "WorkOrder"
Cohesion: 0.05
Nodes (12): Carbon, PMChecklistItem, PMSchedule, WorkOrder, WorkOrderHistory, DashboardService, PMScheduleService, ReportService (+4 more)

### Community 2 - "AuditLogger"
Cohesion: 0.05
Nodes (10): AuditLog, PartObserver, UserObserver, WorkOrderObserver, AuditLogger, AuthService, DashboardCacheInvalidator, P6AuditLogAppendOnlyTest (+2 more)

### Community 3 - "app.js"
Cohesion: 0.08
Nodes (44): api, getCsrfToken(), request(), applyDarkMode(), init(), initDarkMode(), initSidebarToggle(), logout() (+36 more)

### Community 4 - "composer.json"
Cohesion: 0.04
Nodes (44): cmms, laravel, keywords, pestphp/pest-plugin, php-http/discovery, autoload, autoload-dev, psr-4 (+36 more)

### Community 5 - "workOrders.js"
Cohesion: 0.14
Nodes (40): showToast(), activeFilters, ALLOWED_TRANSITIONS, appendRows(), buildPageShell(), closeSlideOver(), confirmStatusTransition(), detailRow() (+32 more)

### Community 6 - "SendWorkOrderNotification"
Cohesion: 0.11
Nodes (12): SendLowStockNotification, SendOverdueNotification, SendWorkOrderNotification, Notification, NotificationService, Illuminate\Bus\Queueable, Illuminate\Contracts\Queue\ShouldQueue, Illuminate\Foundation\Bus\Dispatchable (+4 more)

### Community 7 - "inventory.js"
Cohesion: 0.15
Nodes (34): activeFilters, appendRows(), buildPageShell(), clearAdjustErrors(), clearFormErrors(), closeAdjustModal(), closeSlideOver(), confirmDeactivate() (+26 more)

### Community 8 - "Illuminate\Foundation\Http\FormRequest"
Cohesion: 0.10
Nodes (5): PartController, StockAdjustmentRequest, StorePartRequest, UpdatePartRequest, Illuminate\Foundation\Http\FormRequest

### Community 9 - "ui.js"
Cohesion: 0.11
Nodes (23): ALLOWED_MIME_TYPES, buildPageList(), confirm(), createSpinner(), FOCUSABLE_SELECTORS, paginate(), renderEmptyState(), setButtonLoading() (+15 more)

### Community 10 - "Asset"
Cohesion: 0.11
Nodes (5): Asset, AssetObserver, AssetService, P10FileAuthorizationTest, Illuminate\Database\Eloquent\Collection

### Community 11 - "Part"
Cohesion: 0.11
Nodes (4): InventoryTransaction, Part, InventoryNonNegativeInvariant, InventoryService

### Community 13 - "Closure"
Cohesion: 0.26
Nodes (6): Closure, Authenticate, CheckRole, ForceHttps, ThrottleLoginAttempts, Symfony\Component\HttpFoundation\Response

### Community 14 - "reports.js"
Cohesion: 0.15
Nodes (25): buildPageShell(), buildTable(), dropdownCache, exportToPdf(), formatCellValue(), formatDateTime(), formatPriority(), formatStatus() (+17 more)

### Community 15 - "Illuminate\Http\JsonResponse"
Cohesion: 0.12
Nodes (10): App\Http\Controllers\Concerns\SanitizesInput, AuditLogController, AuthController, DashboardController, NotificationController, PMScheduleController, UserController, Controller (+2 more)

### Community 16 - "User"
Cohesion: 0.12
Nodes (4): User, UserService, Illuminate\Contracts\Pagination\LengthAwarePaginator, Illuminate\Foundation\Auth\User

### Community 17 - "Illuminate\Database\Eloquent\Model"
Cohesion: 0.13
Nodes (8): Carbon\Carbon, GeneratePMWorkOrders, MarkOverdueWorkOrders, LoginAttempt, Session, WorkOrderPart, Illuminate\Console\Command, Illuminate\Database\Eloquent\Model

### Community 18 - "AssetController"
Cohesion: 0.11
Nodes (3): AssetController, StoreAssetRequest, UpdateAssetRequest

### Community 19 - "FileService"
Cohesion: 0.16
Nodes (5): FileController, File, FileService, Illuminate\Http\UploadedFile, Symfony\Component\HttpFoundation\StreamedResponse

### Community 20 - "package.json"
Cohesion: 0.12
Nodes (16): autoprefixer, chart.js, dependencies, chart.js, devDependencies, autoprefixer, postcss, tailwindcss (+8 more)

### Community 23 - "Asset.php"
Cohesion: 0.28
Nodes (3): AppServiceProvider, Illuminate\Database\Eloquent\Factories\HasFactory, Illuminate\Support\ServiceProvider

### Community 25 - "Illuminate\Foundation\Testing\RefreshDatabase"
Cohesion: 0.23
Nodes (3): TestCase, Illuminate\Foundation\Testing\RefreshDatabase, Illuminate\Foundation\Testing\TestCase

### Community 26 - "PerformanceTestSeeder"
Cohesion: 0.22
Nodes (4): AdminUserSeeder, DatabaseSeeder, PerformanceTestSeeder, Illuminate\Database\Seeder

### Community 27 - "dashboard.js"
Cohesion: 0.27
Nodes (13): buildPageShell(), formatDateTime(), formatPriority(), formatStatus(), init(), loadChartJS(), loadKPIs(), loadRecentWorkOrders() (+5 more)

### Community 29 - "cmms/composer.json"
Cohesion: 0.15
Nodes (12): autoload-dev, psr-4, description, extra, laravel, dont-discover, license, minimum-stability (+4 more)

### Community 30 - "scripts"
Cohesion: 0.21
Nodes (12): scripts, post-autoload-dump, post-root-package-install, post-update-cmd, Illuminate\\Foundation\\ComposerScripts::postAutoloadDump, @php artisan package:discover --ansi, @php artisan vendor:publish --tag=laravel-assets --ansi --force, @php -r \"file_exists('.env') || copy('.env.example', '.env');\ (+4 more)

### Community 35 - "require-dev"
Cohesion: 0.22
Nodes (9): require-dev, barryvdh/laravel-debugbar, fakerphp/faker, giorgiosironi/eris, laravel/pint, laravel/sail, mockery/mockery, nunomaduro/collision (+1 more)

### Community 39 - "config"
Cohesion: 0.29
Nodes (7): pestphp/pest-plugin, php-http/discovery, config, allow-plugins, optimize-autoloader, preferred-install, sort-packages

### Community 40 - "Handler"
Cohesion: 0.40
Nodes (3): Handler, Illuminate\Foundation\Exceptions\Handler, Throwable

### Community 41 - "WorkOrderController"
Cohesion: 0.11
Nodes (3): WorkOrderController, StoreWorkOrderRequest, UpdateWorkOrderStatusRequest

### Community 42 - "require"
Cohesion: 0.33
Nodes (6): require, barryvdh/laravel-dompdf, laravel/framework, laravel/sanctum, laravel/tinker, php

### Community 43 - "psr-4"
Cohesion: 0.40
Nodes (5): autoload, psr-4, App\\, Database\\Factories\\, Database\\Seeders\\

### Community 44 - "post-create-project-cmd"
Cohesion: 0.60
Nodes (5): post-create-project-cmd, @php artisan key:generate --ansi, @php artisan migrate --graceful --ansi, @php -r \"file_exists('database/database.sqlite') || touch('database/database.sqlite');\, post-create-project-cmd

## Knowledge Gaps
- **85 isolated node(s):** `name`, `type`, `description`, `laravel`, `cmms` (+80 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **12 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `WorkOrder` connect `WorkOrder` to `DashboardPerformanceTest`, `AuditLogger`, `P3StatusTransitionTest`, `SendWorkOrderNotification`, `SmokeTest`, `WorkOrderController`, `User`, `Illuminate\Database\Eloquent\Model`, `FileService`, `Asset.php`, `P5AtomicityTest`, `Illuminate\Foundation\Testing\RefreshDatabase`, `P4NonNegativeStockTest`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Why does `User` connect `User` to `DashboardPerformanceTest`, `WorkOrder`, `AuditLogger`, `P3StatusTransitionTest`, `P9SessionExpiryTest`, `P7UniqueConstraintsTest`, `SendWorkOrderNotification`, `SmokeTest`, `Asset`, `Illuminate\Http\JsonResponse`, `Illuminate\Database\Eloquent\Model`, `P2RbacEnforcementTest`, `Asset.php`, `P5AtomicityTest`, `Illuminate\Foundation\Testing\RefreshDatabase`, `PerformanceTestSeeder`, `P4NonNegativeStockTest`?**
  _High betweenness centrality (0.047) - this node is a cross-community bridge._
- **Why does `Generators` connect `Generators` to `WorkOrder`, `P3StatusTransitionTest`, `P9SessionExpiryTest`, `PropertyTestCase`, `P7UniqueConstraintsTest`, `P5AtomicityTest`, `P4NonNegativeStockTest`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._
- **Are the 7 inferred relationships involving `User` (e.g. with `.handle()` and `.show()`) actually correct?**
  _`User` has 7 INFERRED edges - model-reasoned connections that need verification._
- **Are the 24 inferred relationships involving `WorkOrder` (e.g. with `.handle()` and `.handle()`) actually correct?**
  _`WorkOrder` has 24 INFERRED edges - model-reasoned connections that need verification._
- **What connects `name`, `type`, `description` to the rest of the system?**
  _85 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `sanitize` be split into smaller, more focused modules?**
  _Cohesion score 0.05972288580984233 - nodes in this community are weakly interconnected._