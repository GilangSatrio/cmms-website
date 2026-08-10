# Design Document: CMMS Website

## Overview

The CMMS (Computerized Maintenance Management System) is a web application that enables maintenance teams to manage assets, schedule and track work orders, control spare parts inventory, and generate maintenance reports. The system serves four user roles — Technician, Supervisor, Administrator, and a read-only Operator — with strict role-based access control enforced at every API endpoint.

### Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, Tailwind CSS 3.x, Vanilla JavaScript (ES Modules) |
| Backend | PHP 8.2+ with Laravel 11 Framework |
| Database | MySQL 8.0 / MariaDB 10.6+ |
| Web Server | Apache 2.4 / Nginx 1.24 |
| File Storage | Local filesystem (outside web root) |
| Session Storage | Server-side PHP sessions (database-backed) |

Laravel is chosen over native PHP because it provides a mature ORM (Eloquent), built-in CSRF protection, a migration system, a queue system for notifications, and a well-established MVC structure — all of which directly satisfy requirements across authentication, security, data integrity, and scalability.

### Key Design Goals

1. **Security-first**: CSRF protection, parameterized queries, HttpOnly/Secure cookies, input sanitization, and rate limiting are built into every layer.
2. **Role enforcement at the API layer**: Frontend navigation is a convenience; all access decisions are made server-side.
3. **Auditability**: Every significant state change is recorded in an append-only audit log.
4. **Extensibility**: The modular MVC structure and RESTful API allow future modules (IoT, SCADA, predictive maintenance) to be added without rewriting core code.
5. **Performance**: Database indexes, pagination, lazy loading, and query optimization keep response times within stated SLA limits.

---

## Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser (Client)                         │
│  HTML5 + Tailwind CSS + Vanilla JS (ES Modules)                 │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────────┐  │
│  │Dashboard │ │WorkOrders│ │ Assets   │ │ Inventory / PM   │  │
│  └──────────┘ └──────────┘ └──────────┘ └──────────────────┘  │
└───────────────────────────┬─────────────────────────────────────┘
                            │ HTTPS / JSON REST API
                            │ (CSRF token in X-XSRF-TOKEN header)
┌───────────────────────────▼─────────────────────────────────────┐
│                    Laravel Application (PHP 8.2)                 │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────────────────┐ │
│  │  Middleware │  │  Controllers │  │  Service Layer         │ │
│  │  - Auth     │  │  - API/v1/*  │  │  - WorkOrderService    │ │
│  │  - RBAC     │  │              │  │  - PMSchedulerService  │ │
│  │  - CSRF     │  │              │  │  - NotificationService │ │
│  │  - RateLimit│  │              │  │  - ReportService       │ │
│  └─────────────┘  └──────────────┘  └────────────────────────┘ │
│  ┌─────────────────────────────────────────────────────────────┐ │
│  │  Eloquent Models (ORM)                                      │ │
│  │  User | Asset | WorkOrder | PMSchedule | Part | Notification│ │
│  │  AuditLog | File | InventoryTransaction | WorkOrderPart     │ │
│  └─────────────────────────────────────────────────────────────┘ │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────────┐ │
│  │  Queue Worker│  │  Scheduler   │  │  File Storage          │ │
│  │  (Notifications│ │  (PM trigger)│  │  (outside web root)   │ │
│  └──────────────┘  └──────────────┘  └────────────────────────┘ │
└───────────────────────────┬─────────────────────────────────────┘
                            │ PDO / Eloquent
┌───────────────────────────▼─────────────────────────────────────┐
│                    MySQL 8.0 / MariaDB 10.6                      │
│  InnoDB engine, UTF8MB4 charset, foreign key constraints         │
└─────────────────────────────────────────────────────────────────┘
```

### Request Lifecycle

1. Browser sends HTTPS request with session cookie and CSRF token.
2. Laravel's `VerifyCsrfToken` middleware validates the token on state-changing requests.
3. `Authenticate` middleware checks for a valid session; unauthenticated requests are redirected to `/login`.
4. `CheckRole` middleware verifies the user's role against the required permission for the route.
5. The Controller delegates business logic to a Service class.
6. The Service interacts with Eloquent Models and dispatches queue jobs (notifications, audit logs).
7. The Controller returns a JSON response.
8. The browser's JS module updates the DOM.

### Deployment Architecture

```
Internet → Nginx (TLS termination, static assets) → PHP-FPM (Laravel)
                                                   → MySQL
                                                   → Queue Worker (php artisan queue:work)
                                                   → Scheduler (cron: php artisan schedule:run)
```

---

## Components and Interfaces

### Backend Module Structure

Each functional domain is a Laravel module under `app/`:

| Module | Controller | Service | Model(s) |
|---|---|---|---|
| Authentication | `AuthController` | `AuthService` | `User` |
| User Management | `UserController` | `UserService` | `User` |
| Asset Management | `AssetController` | `AssetService` | `Asset`, `File` |
| Work Order | `WorkOrderController` | `WorkOrderService` | `WorkOrder`, `WorkOrderHistory`, `WorkOrderPart`, `File` |
| PM Scheduling | `PMScheduleController` | `PMScheduleService` | `PMSchedule`, `PMChecklistItem` |
| Inventory | `PartController` | `InventoryService` | `Part`, `InventoryTransaction` |
| Notifications | `NotificationController` | `NotificationService` | `Notification` |
| Reports | `ReportController` | `ReportService` | (reads multiple models) |
| Audit Log | `AuditLogController` | `AuditLogger` | `AuditLog` |
| Dashboard | `DashboardController` | `DashboardService` | (aggregates) |
| File Management | `FileController` | `FileService` | `File` |

### Frontend Module Structure

Vanilla JS ES Modules under `public/js/`:

| Module | Responsibility |
|---|---|
| `app.js` | Bootstrap, router initialization, dark mode, auth state |
| `api.js` | Centralized `fetch` wrapper (CSRF header, error handling, JSON parsing) |
| `router.js` | Client-side hash/history routing, page transitions |
| `auth.js` | Login/logout forms, session state |
| `dashboard.js` | KPI widgets, charts (Chart.js), recent work orders |
| `workOrders.js` | Work order list, create/edit forms, status transitions |
| `assets.js` | Asset list, create/edit forms, history view |
| `pm.js` | PM schedule list, calendar view, checklist editor |
| `inventory.js` | Parts list, stock adjustment form, transaction history |
| `reports.js` | Report filter form, result table, PDF export |
| `notifications.js` | Notification badge, panel, mark-as-read |
| `users.js` | User list, create/edit forms (admin only) |
| `auditLog.js` | Audit log search and filter (admin only) |
| `ui.js` | Shared UI helpers: modals, toasts, pagination, form validation |

### API Endpoint Map

All API routes are prefixed `/api/v1/` and require authentication unless noted.

#### Authentication
| Method | Endpoint | Role | Description |
|---|---|---|---|
| POST | `/api/v1/auth/login` | Public | Authenticate user, create session |
| POST | `/api/v1/auth/logout` | Any | Destroy session |
| GET | `/api/v1/auth/me` | Any | Return current user profile |

#### Users
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/users` | Admin | List all users (paginated) |
| POST | `/api/v1/users` | Admin | Create user |
| GET | `/api/v1/users/{id}` | Admin | Get user detail |
| PUT | `/api/v1/users/{id}` | Admin | Update user |
| PATCH | `/api/v1/users/{id}/deactivate` | Admin | Deactivate user |
| PUT | `/api/v1/users/profile` | Any | Update own profile |
| PUT | `/api/v1/users/password` | Any | Change own password |

#### Assets
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/assets` | Any | List assets (paginated, filterable) |
| POST | `/api/v1/assets` | Admin, Supervisor | Create asset |
| GET | `/api/v1/assets/{id}` | Any | Get asset detail |
| PUT | `/api/v1/assets/{id}` | Admin, Supervisor | Update asset |
| PATCH | `/api/v1/assets/{id}/deactivate` | Admin, Supervisor | Deactivate asset |
| GET | `/api/v1/assets/{id}/history` | Any | Get work order history for asset |
| POST | `/api/v1/assets/{id}/files` | Admin, Supervisor | Attach file to asset |

#### Work Orders
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/work-orders` | Any | List work orders (paginated, filterable) |
| POST | `/api/v1/work-orders` | Admin, Supervisor | Create work order |
| GET | `/api/v1/work-orders/{id}` | Any | Get work order detail |
| PUT | `/api/v1/work-orders/{id}` | Admin, Supervisor | Update work order |
| PATCH | `/api/v1/work-orders/{id}/status` | Admin, Supervisor, Technician | Update status |
| POST | `/api/v1/work-orders/{id}/files` | Any | Attach file |
| POST | `/api/v1/work-orders/{id}/parts` | Technician, Supervisor, Admin | Record part usage |
| GET | `/api/v1/work-orders/{id}/history` | Any | Get status history |

#### PM Schedules
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/pm-schedules` | Any | List PM schedules |
| POST | `/api/v1/pm-schedules` | Admin, Supervisor | Create PM schedule |
| GET | `/api/v1/pm-schedules/{id}` | Any | Get PM schedule detail |
| PUT | `/api/v1/pm-schedules/{id}` | Admin, Supervisor | Update PM schedule |
| PATCH | `/api/v1/pm-schedules/{id}/deactivate` | Admin, Supervisor | Deactivate schedule |
| GET | `/api/v1/pm-schedules/calendar` | Any | Get upcoming PM tasks (next 30 days) |

#### Inventory / Parts
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/parts` | Any | List parts (paginated, filterable) |
| POST | `/api/v1/parts` | Admin, Supervisor | Create part |
| GET | `/api/v1/parts/{id}` | Any | Get part detail |
| PUT | `/api/v1/parts/{id}` | Admin, Supervisor | Update part |
| PATCH | `/api/v1/parts/{id}/deactivate` | Admin, Supervisor | Deactivate part |
| POST | `/api/v1/parts/{id}/adjust` | Admin, Supervisor | Stock adjustment |
| GET | `/api/v1/parts/{id}/transactions` | Any | Transaction history |

#### Notifications
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/notifications` | Any | List notifications for current user |
| PATCH | `/api/v1/notifications/{id}/read` | Any | Mark notification as read |
| PATCH | `/api/v1/notifications/read-all` | Any | Mark all as read |
| GET | `/api/v1/notifications/unread-count` | Any | Get unread badge count |

#### Dashboard
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/dashboard/kpis` | Any | KPI summary data |
| GET | `/api/v1/dashboard/trends` | Any | Work order completion trend (30 days) |
| GET | `/api/v1/dashboard/recent-work-orders` | Any | 10 most recently updated work orders |
| GET | `/api/v1/dashboard/upcoming-pm` | Any | PM tasks due in next 7 days |

#### Reports
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/reports/work-orders` | Supervisor, Admin | Work order summary report |
| GET | `/api/v1/reports/asset-history` | Supervisor, Admin | Asset maintenance history |
| GET | `/api/v1/reports/pm-compliance` | Supervisor, Admin | PM compliance rate |
| GET | `/api/v1/reports/inventory` | Supervisor, Admin | Inventory consumption |
| GET | `/api/v1/reports/technician-performance` | Supervisor, Admin | Technician performance |
| POST | `/api/v1/reports/{type}/export` | Supervisor, Admin | Export report to PDF |

#### Audit Log
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/audit-logs` | Admin | Search/filter audit log entries |

#### Files
| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/api/v1/files/{id}/download` | Any (authorized) | Download file (auth-gated) |
| DELETE | `/api/v1/files/{id}` | Admin, Supervisor | Delete file record |

### RBAC Permission Matrix

| Feature / Action | Technician | Supervisor | Administrator |
|---|---|---|---|
| Login / Logout | ✓ | ✓ | ✓ |
| View Dashboard | ✓ | ✓ | ✓ |
| View Assets | ✓ | ✓ | ✓ |
| Create / Edit Assets | ✗ | ✓ | ✓ |
| Deactivate Assets | ✗ | ✓ | ✓ |
| View Work Orders | ✓ | ✓ | ✓ |
| Create Work Orders | ✗ | ✓ | ✓ |
| Edit Work Orders | ✗ | ✓ | ✓ |
| Update WO Status | ✓ (own) | ✓ | ✓ |
| Complete WO (labor hours) | ✓ (own) | ✓ | ✓ |
| View PM Schedules | ✓ | ✓ | ✓ |
| Create / Edit PM Schedules | ✗ | ✓ | ✓ |
| View Inventory | ✓ | ✓ | ✓ |
| Create / Edit Parts | ✗ | ✓ | ✓ |
| Record Part Usage on WO | ✓ | ✓ | ✓ |
| Stock Adjustment | ✗ | ✓ | ✓ |
| View Reports | ✗ | ✓ | ✓ |
| Export Reports | ✗ | ✓ | ✓ |
| View Notifications (own) | ✓ | ✓ | ✓ |
| Upload Files | ✓ | ✓ | ✓ |
| Download Files | ✓ | ✓ | ✓ |
| Manage Users | ✗ | ✗ | ✓ |
| View Audit Log | ✗ | ✗ | ✓ |
| Change User Roles | ✗ | ✗ | ✓ |

---

## Data Models

### Entity Relationship Overview

```
User ──< WorkOrder >── Asset
User ──< PMSchedule >── Asset
PMSchedule ──< PMChecklistItem
WorkOrder ──< WorkOrderHistory
WorkOrder ──< WorkOrderPart >── Part
WorkOrder ──< File
Asset ──< File
Part ──< InventoryTransaction
User ──< Notification
AuditLog >── User
```

### Database Schema

#### `users`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| name | VARCHAR(255) | NOT NULL | |
| email | VARCHAR(255) | NOT NULL, UNIQUE | |
| password | VARCHAR(255) | NOT NULL | bcrypt hash |
| role | ENUM('technician','supervisor','administrator') | NOT NULL | |
| is_active | TINYINT(1) | NOT NULL, DEFAULT 1 | |
| remember_token | VARCHAR(100) | NULL | |
| created_at | TIMESTAMP | NOT NULL | |
| updated_at | TIMESTAMP | NOT NULL | |

Indexes: `email` (UNIQUE), `role`, `is_active`

#### `sessions`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | VARCHAR(255) | PK | Laravel session ID |
| user_id | BIGINT UNSIGNED | NULL, FK → users.id | |
| ip_address | VARCHAR(45) | NULL | |
| user_agent | TEXT | NULL | |
| payload | LONGTEXT | NOT NULL | |
| last_activity | INT | NOT NULL | Unix timestamp |

Indexes: `user_id`, `last_activity`

#### `assets`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| name | VARCHAR(255) | NOT NULL | |
| asset_code | VARCHAR(100) | NOT NULL, UNIQUE | |
| category | VARCHAR(100) | NOT NULL | |
| location | VARCHAR(255) | NOT NULL | |
| status | ENUM('active','inactive','under_maintenance') | NOT NULL, DEFAULT 'active' | |
| description | TEXT | NULL | |
| created_by | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| updated_by | BIGINT UNSIGNED | NULL, FK → users.id | |
| created_at | TIMESTAMP | NOT NULL | |
| updated_at | TIMESTAMP | NOT NULL | |

Indexes: `asset_code` (UNIQUE), `category`, `location`, `status`, `created_by`

#### `work_orders`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| title | VARCHAR(255) | NOT NULL | |
| asset_id | BIGINT UNSIGNED | NOT NULL, FK → assets.id | |
| priority | ENUM('low','medium','high','critical') | NOT NULL | |
| type | ENUM('corrective','preventive','inspection') | NOT NULL | |
| status | ENUM('open','in_progress','pending_parts','completed','closed') | NOT NULL, DEFAULT 'open' | |
| assigned_to | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| created_by | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| due_date | DATE | NOT NULL | |
| is_overdue | TINYINT(1) | NOT NULL, DEFAULT 0 | |
| pm_schedule_id | BIGINT UNSIGNED | NULL, FK → pm_schedules.id | Set when auto-generated |
| actual_labor_hours | DECIMAL(6,2) | NULL | Required on completion |
| completion_note | TEXT | NULL | Required on completion |
| completed_at | TIMESTAMP | NULL | |
| closed_at | TIMESTAMP | NULL | |
| created_at | TIMESTAMP | NOT NULL | |
| updated_at | TIMESTAMP | NOT NULL | |

Indexes: `asset_id`, `assigned_to`, `created_by`, `status`, `priority`, `type`, `due_date`, `is_overdue`, `pm_schedule_id`

#### `work_order_histories`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| work_order_id | BIGINT UNSIGNED | NOT NULL, FK → work_orders.id | |
| changed_by | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| old_status | ENUM(...) | NULL | |
| new_status | ENUM(...) | NOT NULL | |
| note | TEXT | NULL | |
| created_at | TIMESTAMP | NOT NULL | |

Indexes: `work_order_id`, `changed_by`

#### `pm_schedules`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| name | VARCHAR(255) | NOT NULL | |
| asset_id | BIGINT UNSIGNED | NOT NULL, FK → assets.id | |
| frequency_type | ENUM('daily','weekly','monthly','quarterly','annually','custom') | NOT NULL | |
| frequency_days | INT UNSIGNED | NULL | Used when frequency_type = 'custom' |
| task_description | TEXT | NOT NULL | |
| assigned_to | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| next_due_date | DATE | NOT NULL | |
| last_generated_at | TIMESTAMP | NULL | |
| is_active | TINYINT(1) | NOT NULL, DEFAULT 1 | |
| created_by | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| created_at | TIMESTAMP | NOT NULL | |
| updated_at | TIMESTAMP | NOT NULL | |

Indexes: `asset_id`, `assigned_to`, `next_due_date`, `is_active`

#### `pm_checklist_items`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| pm_schedule_id | BIGINT UNSIGNED | NOT NULL, FK → pm_schedules.id | |
| description | VARCHAR(500) | NOT NULL | |
| sort_order | INT UNSIGNED | NOT NULL, DEFAULT 0 | |
| created_at | TIMESTAMP | NOT NULL | |
| updated_at | TIMESTAMP | NOT NULL | |

Indexes: `pm_schedule_id`

#### `parts`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| name | VARCHAR(255) | NOT NULL | |
| part_number | VARCHAR(100) | NOT NULL, UNIQUE | |
| unit_of_measure | VARCHAR(50) | NOT NULL | |
| minimum_stock_level | INT UNSIGNED | NOT NULL, DEFAULT 0 | |
| current_stock | INT UNSIGNED | NOT NULL, DEFAULT 0 | |
| is_active | TINYINT(1) | NOT NULL, DEFAULT 1 | |
| created_by | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| created_at | TIMESTAMP | NOT NULL | |
| updated_at | TIMESTAMP | NOT NULL | |

Indexes: `part_number` (UNIQUE), `is_active`, `current_stock`

#### `inventory_transactions`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| part_id | BIGINT UNSIGNED | NOT NULL, FK → parts.id | |
| work_order_id | BIGINT UNSIGNED | NULL, FK → work_orders.id | NULL for adjustments |
| transaction_type | ENUM('receipt','issue','adjustment') | NOT NULL | |
| quantity | INT | NOT NULL | Negative for issues/deductions |
| reason_code | VARCHAR(100) | NULL | Required for adjustments |
| performed_by | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| created_at | TIMESTAMP | NOT NULL | |

Indexes: `part_id`, `work_order_id`, `performed_by`, `transaction_type`, `created_at`

#### `notifications`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| user_id | BIGINT UNSIGNED | NOT NULL, FK → users.id | Recipient |
| type | VARCHAR(100) | NOT NULL | e.g., 'work_order.assigned' |
| title | VARCHAR(255) | NOT NULL | |
| message | TEXT | NOT NULL | |
| related_type | VARCHAR(100) | NULL | Polymorphic: 'WorkOrder', 'Part', etc. |
| related_id | BIGINT UNSIGNED | NULL | |
| is_read | TINYINT(1) | NOT NULL, DEFAULT 0 | |
| read_at | TIMESTAMP | NULL | |
| created_at | TIMESTAMP | NOT NULL | |

Indexes: `user_id`, `is_read`, `created_at`, `related_type`+`related_id`

#### `files`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| fileable_type | VARCHAR(100) | NOT NULL | Polymorphic: 'Asset', 'WorkOrder' |
| fileable_id | BIGINT UNSIGNED | NOT NULL | |
| original_name | VARCHAR(255) | NOT NULL | |
| stored_name | VARCHAR(255) | NOT NULL, UNIQUE | UUID-based filename |
| mime_type | VARCHAR(100) | NOT NULL | |
| size_bytes | INT UNSIGNED | NOT NULL | |
| uploaded_by | BIGINT UNSIGNED | NOT NULL, FK → users.id | |
| created_at | TIMESTAMP | NOT NULL | |

Indexes: `fileable_type`+`fileable_id` (composite), `uploaded_by`

#### `audit_logs`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| user_id | BIGINT UNSIGNED | NULL, FK → users.id | NULL for system events |
| event_type | VARCHAR(100) | NOT NULL | e.g., 'work_order.created' |
| auditable_type | VARCHAR(100) | NULL | Polymorphic |
| auditable_id | BIGINT UNSIGNED | NULL | |
| old_values | JSON | NULL | Before snapshot |
| new_values | JSON | NULL | After snapshot |
| ip_address | VARCHAR(45) | NULL | |
| user_agent | VARCHAR(500) | NULL | |
| created_at | TIMESTAMP | NOT NULL | |

Indexes: `user_id`, `event_type`, `created_at`, `auditable_type`+`auditable_id`

Note: No UPDATE or DELETE permissions are granted on `audit_logs` to any application database user. The application DB user has INSERT and SELECT only on this table.

#### `login_attempts`
| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | BIGINT UNSIGNED | PK, AUTO_INCREMENT | |
| ip_address | VARCHAR(45) | NOT NULL | |
| attempted_at | TIMESTAMP | NOT NULL | |
| succeeded | TINYINT(1) | NOT NULL, DEFAULT 0 | |

Indexes: `ip_address`, `attempted_at`

---

## Folder Structure

### Backend (Laravel)

```
cmms/
├── app/
│   ├── Console/
│   │   └── Commands/
│   │       ├── GeneratePMWorkOrders.php      # Scheduled: checks pm_schedules.next_due_date
│   │       └── MarkOverdueWorkOrders.php     # Scheduled: sets is_overdue = 1
│   ├── Exceptions/
│   │   └── Handler.php                       # Global error handler, logs to storage/logs/
│   ├── Http/
│   │   ├── Controllers/
│   │   │   └── Api/V1/
│   │   │       ├── AuthController.php
│   │   │       ├── UserController.php
│   │   │       ├── AssetController.php
│   │   │       ├── WorkOrderController.php
│   │   │       ├── PMScheduleController.php
│   │   │       ├── PartController.php
│   │   │       ├── NotificationController.php
│   │   │       ├── DashboardController.php
│   │   │       ├── ReportController.php
│   │   │       ├── AuditLogController.php
│   │   │       └── FileController.php
│   │   ├── Middleware/
│   │   │   ├── Authenticate.php              # Session check → 401
│   │   │   ├── CheckRole.php                 # RBAC enforcement → 403
│   │   │   ├── VerifyCsrfToken.php           # Laravel built-in
│   │   │   └── ThrottleLoginAttempts.php     # 5 attempts / 10 min → 15 min block
│   │   └── Requests/                         # Form Request validation classes
│   │       ├── StoreAssetRequest.php
│   │       ├── StoreWorkOrderRequest.php
│   │       ├── UpdateWorkOrderStatusRequest.php
│   │       ├── StorePartRequest.php
│   │       ├── StockAdjustmentRequest.php
│   │       └── ...
│   ├── Models/
│   │   ├── User.php
│   │   ├── Asset.php
│   │   ├── WorkOrder.php
│   │   ├── WorkOrderHistory.php
│   │   ├── WorkOrderPart.php
│   │   ├── PMSchedule.php
│   │   ├── PMChecklistItem.php
│   │   ├── Part.php
│   │   ├── InventoryTransaction.php
│   │   ├── Notification.php
│   │   ├── File.php
│   │   ├── AuditLog.php
│   │   └── LoginAttempt.php
│   ├── Services/
│   │   ├── AuthService.php
│   │   ├── UserService.php
│   │   ├── AssetService.php
│   │   ├── WorkOrderService.php
│   │   ├── PMScheduleService.php
│   │   ├── InventoryService.php
│   │   ├── NotificationService.php
│   │   ├── ReportService.php
│   │   ├── FileService.php
│   │   └── DashboardService.php
│   ├── Jobs/
│   │   ├── SendWorkOrderNotification.php
│   │   ├── SendLowStockNotification.php
│   │   └── SendOverdueNotification.php
│   └── Observers/
│       ├── WorkOrderObserver.php             # Triggers audit log + notifications
│       ├── AssetObserver.php
│       ├── PartObserver.php
│       └── UserObserver.php
├── database/
│   ├── migrations/                           # One file per table, ordered
│   └── seeders/
│       ├── DatabaseSeeder.php
│       └── AdminUserSeeder.php               # Seeds default admin account
├── routes/
│   ├── api.php                               # All /api/v1/* routes
│   └── web.php                               # Single catch-all → SPA shell
├── storage/
│   ├── app/
│   │   └── uploads/                          # Uploaded files (outside web root)
│   └── logs/
│       └── laravel.log
├── public/                                   # Web root (only this is served)
│   ├── index.php
│   ├── css/
│   │   └── app.css                           # Tailwind compiled output
│   └── js/
│       └── (frontend modules — see below)
├── config/
│   ├── auth.php
│   ├── session.php                           # driver: database, lifetime: 30
│   └── filesystems.php                       # local disk pointing to storage/app/uploads
├── .env                                      # Environment variables (not committed)
└── README.md
```

### Frontend (public/js/)

```
public/
├── index.html                                # SPA shell: nav, sidebar, main content area
├── css/
│   └── app.css                               # Tailwind output (generated by build)
└── js/
    ├── app.js                                # Entry point: init router, dark mode, auth check
    ├── api.js                                # fetch() wrapper with CSRF, auth, error handling
    ├── router.js                             # Hash-based router, maps routes to page modules
    ├── auth.js                               # Login page, logout handler
    ├── dashboard.js                          # KPI cards, Chart.js trend chart, recent WOs
    ├── assets.js                             # Asset list, create/edit modal, history panel
    ├── workOrders.js                         # WO list, create/edit form, status transition
    ├── pm.js                                 # PM schedule list, calendar, checklist editor
    ├── inventory.js                          # Parts list, stock adjustment, transaction log
    ├── reports.js                            # Report filter form, result table, PDF export
    ├── notifications.js                      # Notification panel, badge, polling
    ├── users.js                              # User management (admin only)
    ├── auditLog.js                           # Audit log viewer (admin only)
    └── ui.js                                 # Shared: modal, toast, pagination, validation
```

---

## Key Algorithms and Data Flows

### 1. PM Schedule Auto-Generation

The `GeneratePMWorkOrders` artisan command runs every hour via Laravel Scheduler (`schedule:run` cron).

```
Algorithm: GeneratePMWorkOrders
─────────────────────────────────────────────────────────────────
1. Query: SELECT * FROM pm_schedules
          WHERE is_active = 1
            AND next_due_date <= CURDATE()

2. FOR EACH schedule s:
   a. BEGIN TRANSACTION
   b. INSERT INTO work_orders (
        title        = s.name,
        asset_id     = s.asset_id,
        priority     = 'medium',
        type         = 'preventive',
        status       = 'open',
        assigned_to  = s.assigned_to,
        created_by   = 0 (system),
        due_date     = s.next_due_date,
        pm_schedule_id = s.id
      )
   c. Copy pm_checklist_items for s.id into work_order_checklist_items
   d. UPDATE pm_schedules SET
        next_due_date     = calculateNextDue(s.frequency_type, s.frequency_days, s.next_due_date),
        last_generated_at = NOW()
      WHERE id = s.id
   e. COMMIT
   f. Dispatch: SendWorkOrderNotification job (assigned_to, supervisor)
   g. Write AuditLog entry: event_type = 'pm.work_order_generated'

calculateNextDue(frequency_type, frequency_days, current_due):
  daily     → current_due + 1 day
  weekly    → current_due + 7 days
  monthly   → current_due + 1 month
  quarterly → current_due + 3 months
  annually  → current_due + 1 year
  custom    → current_due + frequency_days days
```

### 2. Overdue Work Order Detection

The `MarkOverdueWorkOrders` command runs daily at 00:05 via Scheduler.

```
Algorithm: MarkOverdueWorkOrders
─────────────────────────────────────────────────────────────────
1. UPDATE work_orders
   SET is_overdue = 1
   WHERE due_date < CURDATE()
     AND status NOT IN ('completed', 'closed')
     AND is_overdue = 0

2. SELECT work_orders just updated (is_overdue changed to 1)

3. FOR EACH overdue work order wo:
   a. Dispatch: SendOverdueNotification job (wo.created_by = supervisor)
   b. Write AuditLog entry: event_type = 'work_order.overdue'
```

### 3. Inventory Transaction (Atomic Stock Deduction)

```
Algorithm: RecordPartUsage(work_order_id, part_id, quantity)
─────────────────────────────────────────────────────────────────
1. BEGIN TRANSACTION (InnoDB)
2. SELECT current_stock FROM parts WHERE id = part_id FOR UPDATE
   (row-level lock prevents race conditions)
3. IF current_stock < quantity:
   ROLLBACK
   RETURN error: "Insufficient stock"
4. INSERT INTO inventory_transactions (
     part_id, work_order_id, transaction_type='issue',
     quantity = -quantity, performed_by = current_user_id
   )
5. UPDATE parts SET current_stock = current_stock - quantity
   WHERE id = part_id
6. COMMIT
7. IF parts.current_stock <= parts.minimum_stock_level:
   Dispatch: SendLowStockNotification job
```

### 4. Notification Polling (Frontend)

Since real-time WebSocket is optional, the default implementation uses short polling:

```
Algorithm: NotificationPoller (notifications.js)
─────────────────────────────────────────────────────────────────
1. On page load: fetch GET /api/v1/notifications/unread-count
   → Update badge in navbar

2. setInterval(pollNotifications, 30_000)  // every 30 seconds

3. pollNotifications():
   a. fetch GET /api/v1/notifications/unread-count
   b. IF count > previous_count:
      - Animate badge
      - Show toast: "You have N new notifications"
      - Update previous_count
   c. Update badge number

4. On notification panel open:
   fetch GET /api/v1/notifications?per_page=20
   → Render list with timestamps
   → On item click: PATCH /api/v1/notifications/{id}/read
                    → Navigate to related record
```

### 5. Work Order Status Transition Validation

```
Algorithm: ValidateStatusTransition(current_status, new_status)
─────────────────────────────────────────────────────────────────
Allowed transitions:
  open           → in_progress
  in_progress    → pending_parts
  in_progress    → completed   (requires labor_hours + completion_note)
  pending_parts  → in_progress
  pending_parts  → completed   (requires labor_hours + completion_note)
  completed      → closed      (requires all inventory transactions finalized)
  Any status     → open        (re-open, Admin/Supervisor only)

IF transition not in allowed set → RETURN 422 Unprocessable Entity
IF new_status = 'completed' AND (labor_hours IS NULL OR completion_note IS NULL):
  → RETURN 422: "Labor hours and completion note are required"
IF new_status = 'closed':
  → Verify no pending inventory transactions for this work order
  → IF pending exist → RETURN 422: "Finalize all part transactions before closing"
```

### 6. File Upload Flow

```
Algorithm: HandleFileUpload(file, fileable_type, fileable_id)
─────────────────────────────────────────────────────────────────
1. Validate MIME type against allowlist:
   ['image/jpeg', 'image/png', 'image/gif', 'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
   → Reject with 422 if not in list

2. Validate file size ≤ 20 MB (20 * 1024 * 1024 bytes)
   → Reject with 422 if exceeded

3. Generate stored_name = UUID4() + original_extension
   (e.g., "a3f2c1d0-...-.pdf")

4. Store file to: storage/app/uploads/{fileable_type}/{stored_name}
   (Laravel Storage::disk('local') — outside public web root)

5. INSERT INTO files (
     fileable_type, fileable_id, original_name,
     stored_name, mime_type, size_bytes, uploaded_by
   )

6. Write AuditLog entry: event_type = 'file.uploaded'

File Download:
1. Verify user is authenticated
2. Verify user has access to the parent record (asset or work order)
3. Stream file from storage/app/uploads/ with Content-Disposition: attachment
   (never expose stored_name in URL; use files.id only)
```

---

## Frontend Page Layouts

### Shell Layout (index.html)

```
┌─────────────────────────────────────────────────────────────────┐
│ TOPBAR: [☰ Menu] [CMMS Logo] ─────── [🔔 Badge] [👤 User ▾]   │
│         (mobile: hamburger)           (notifications) (profile)  │
├──────────────┬──────────────────────────────────────────────────┤
│              │                                                   │
│  SIDEBAR     │  MAIN CONTENT AREA                               │
│  (hidden on  │  (router renders page modules here)              │
│   mobile,    │                                                   │
│   drawer)    │                                                   │
│              │                                                   │
│  • Dashboard │                                                   │
│  • Assets    │                                                   │
│  • Work      │                                                   │
│    Orders    │                                                   │
│  • PM        │                                                   │
│  • Inventory │                                                   │
│  • Reports   │                                                   │
│  • Users*    │                                                   │
│  • Audit*    │                                                   │
│  (* admin)   │                                                   │
│              │                                                   │
└──────────────┴──────────────────────────────────────────────────┘
```

### Dashboard Page

```
┌─────────────────────────────────────────────────────────────────┐
│  KPI CARDS (grid: 2 cols mobile / 3 cols tablet / 5 cols desktop)│
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌───────┐ │
│  │Open WOs  │ │Overdue   │ │Completed │ │Active PM │ │Low    │ │
│  │  [42]    │ │  [7]     │ │  [18]    │ │  [23]    │ │Stock  │ │
│  │          │ │ ⚠ red    │ │ ✓ green  │ │          │ │ [3]   │ │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘ └───────┘ │
├─────────────────────────────────────────────────────────────────┤
│  TREND CHART (Chart.js bar chart — WO completions last 30 days) │
│  [                                                             ] │
├──────────────────────────────┬──────────────────────────────────┤
│  RECENT WORK ORDERS (top 10) │  UPCOMING PM (next 7 days)       │
│  Title | Asset | Status | Pri│  Asset | Schedule | Due Date     │
│  ──────────────────────────  │  ──────────────────────────────  │
│  ...                         │  ...                             │
└──────────────────────────────┴──────────────────────────────────┘
```

### Work Order List Page

```
┌─────────────────────────────────────────────────────────────────┐
│  [+ New Work Order]                    [🔍 Search...]           │
├─────────────────────────────────────────────────────────────────┤
│  FILTERS: Status ▾  Priority ▾  Type ▾  Technician ▾  Date ▾   │
├─────────────────────────────────────────────────────────────────┤
│  TABLE (lazy-loaded, paginated 50/page)                         │
│  ID | Title | Asset | Priority | Status | Assigned | Due | ⋮   │
│  ── | ───── | ───── | ──────── | ────── | ──────── | ─── | ─   │
│  (status badges: color-coded; overdue rows: red background)     │
├─────────────────────────────────────────────────────────────────┤
│  Pagination: ← 1 2 3 ... →                                      │
└─────────────────────────────────────────────────────────────────┘
```

### Work Order Detail / Edit (Modal or Slide-over)

```
┌─────────────────────────────────────────────────────────────────┐
│  WO #1042 — Replace Pump Seal                    [Edit] [Close] │
├─────────────────────────────────────────────────────────────────┤
│  Asset: Pump P-101  │  Priority: HIGH  │  Status: IN PROGRESS   │
│  Assigned: J. Smith │  Due: 2026-05-15 │  Type: Corrective      │
├─────────────────────────────────────────────────────────────────┤
│  TABS: [Details] [Checklist] [Parts Used] [Files] [History]     │
├─────────────────────────────────────────────────────────────────┤
│  (tab content rendered here)                                    │
├─────────────────────────────────────────────────────────────────┤
│  STATUS TRANSITION: [Mark In Progress ▶]  (role-gated buttons)  │
└─────────────────────────────────────────────────────────────────┘
```

---

## Security Implementation Details

### CSRF Protection

Laravel's `VerifyCsrfToken` middleware is active on all state-changing routes. The frontend `api.js` module reads the `XSRF-TOKEN` cookie (set by Laravel) and sends it as the `X-XSRF-TOKEN` request header on every `POST`, `PUT`, `PATCH`, and `DELETE` call.

```javascript
// api.js — CSRF header injection
function getCsrfToken() {
  return document.cookie
    .split('; ')
    .find(row => row.startsWith('XSRF-TOKEN='))
    ?.split('=')[1];
}

async function apiFetch(method, url, body = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'X-XSRF-TOKEN': decodeURIComponent(getCsrfToken() ?? ''),
  };
  const response = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : null, credentials: 'same-origin' });
  if (response.status === 401) { window.location.href = '/login'; return; }
  if (!response.ok) throw await response.json();
  return response.json();
}
```

### XSS Prevention

All user-supplied content is escaped before DOM insertion. The `ui.js` module provides a `sanitize()` helper used everywhere:

```javascript
// ui.js
function sanitize(str) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(String(str ?? '')));
  return div.innerHTML;
}
// Usage: element.innerHTML = sanitize(userInput)  ← safe
// Never: element.innerHTML = userInput            ← unsafe
```

### Session Configuration (config/session.php)

```php
'driver'          => 'database',
'lifetime'        => 30,          // minutes of inactivity
'expire_on_close' => false,
'encrypt'         => true,
'cookie'          => 'cmms_session',
'secure'          => env('SESSION_SECURE_COOKIE', true),
'http_only'       => true,
'same_site'       => 'strict',
```

### Rate Limiting (ThrottleLoginAttempts middleware)

```php
// Checks login_attempts table
// If >= 5 failed attempts from same IP in last 10 minutes → 429 response
// Block expires after 15 minutes from the 5th failed attempt
// On successful login: clear failed attempts for that IP
```

### SQL Injection Prevention

All database queries use Laravel's Eloquent ORM or Query Builder with parameter binding. Raw queries are forbidden. Form Request classes validate and cast all inputs before they reach the service layer.

---

## Performance Optimization Strategies

### Database

1. **Indexes**: All FK columns indexed. Frequently filtered columns (`status`, `priority`, `due_date`, `is_overdue`, `created_at`) have individual indexes on `work_orders`. Composite index on `(user_id, is_read)` on `notifications` for badge count queries.
2. **Pagination**: All list endpoints return max 50 records. Cursor-based pagination used for audit logs (large datasets).
3. **Dashboard query optimization**: `DashboardService` runs 5 targeted COUNT queries with indexed WHERE clauses rather than loading full datasets. Results are cached in Laravel's cache (file driver, 60-second TTL) to handle concurrent dashboard loads.
4. **Eager loading**: Eloquent `with()` used on all list queries to prevent N+1 problems (e.g., `WorkOrder::with(['asset', 'assignedTo'])`).

### Frontend

1. **Lazy loading tables**: `workOrders.js`, `assets.js`, `inventory.js` use Intersection Observer API to load the next page of rows when the user scrolls near the bottom.
2. **Image lazy loading**: All `<img>` tags use `loading="lazy"` attribute.
3. **Debounced search**: Search inputs debounce API calls by 300ms to avoid excessive requests while typing.
4. **Chart.js loaded on demand**: `dashboard.js` dynamically imports Chart.js only when the dashboard page is active.

---

## Dark Mode Implementation

Dark mode is toggled by adding/removing the `dark` class on `<html>`. Tailwind's `darkMode: 'class'` configuration enables `dark:` variant utilities throughout.

```javascript
// app.js — dark mode initialization
const prefersDark = localStorage.getItem('darkMode') === 'true'
  || (!localStorage.getItem('darkMode') && window.matchMedia('(prefers-color-scheme: dark)').matches);

if (prefersDark) document.documentElement.classList.add('dark');

document.getElementById('darkModeToggle').addEventListener('click', () => {
  const isDark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('darkMode', isDark);
});
```

Tailwind config:

```javascript
// tailwind.config.js
module.exports = {
  darkMode: 'class',
  content: ['./public/**/*.html', './public/js/**/*.js'],
  theme: {
    extend: {
      colors: {
        // Industrial palette
        primary:   { DEFAULT: '#1e40af', dark: '#3b82f6' },
        surface:   { DEFAULT: '#f8fafc', dark: '#1e293b' },
        card:      { DEFAULT: '#ffffff', dark: '#0f172a' },
      }
    }
  }
}
```

---

## Correctness Properties (Property-Based Testing)

These properties define the formal correctness invariants that the system must satisfy. They are validated using a PHP PBT library (e.g., `eris/eris`) or equivalent test harness.

### P1: Password Storage Invariant
**Property**: For any plaintext password `p`, the stored hash `h = bcrypt(p, cost=12)` satisfies `password_verify(p, h) === true` and `h !== p`.
```
∀ p ∈ String: stored(p) ≠ p ∧ verify(p, stored(p)) = true
```

### P2: RBAC Enforcement Invariant
**Property**: For any API endpoint `e` with required role `r`, a request from a user with role `u` where `u ∉ allowedRoles(e)` always returns HTTP 403.
```
∀ e ∈ Endpoints, u ∈ Roles: u ∉ allowedRoles(e) → response(e, u).status = 403
```

### P3: Work Order Status Transition Invariant
**Property**: The set of reachable statuses from any given status is exactly the defined allowed transitions. No transition outside the allowed set can succeed.
```
∀ wo ∈ WorkOrders, s_new ∈ Statuses:
  s_new ∉ allowedTransitions(wo.status) → transition(wo, s_new).success = false
```

### P4: Inventory Non-Negative Stock Invariant
**Property**: After any sequence of inventory transactions, `current_stock` is always ≥ 0.
```
∀ part ∈ Parts, txn_sequence ∈ Transactions*:
  apply(part, txn_sequence).current_stock ≥ 0
```

### P5: Inventory Atomicity Invariant
**Property**: For any part usage transaction on a work order, either both the `inventory_transactions` record and the `parts.current_stock` update are committed, or neither is.
```
∀ usage ∈ PartUsage:
  (txn_recorded(usage) ∧ stock_deducted(usage)) ∨ (¬txn_recorded(usage) ∧ ¬stock_deducted(usage))
```

### P6: Audit Log Append-Only Invariant
**Property**: The count of audit log entries for any event never decreases over time. No existing entry's content changes.
```
∀ t1 < t2: count(audit_logs, t1) ≤ count(audit_logs, t2)
∀ entry ∈ audit_logs: entry at t1 = entry at t2 (for t1 < t2)
```

### P7: Unique Constraint Invariant
**Property**: No two active records share the same asset_code, part_number, or user email address.
```
∀ a1, a2 ∈ Assets: a1.id ≠ a2.id → a1.asset_code ≠ a2.asset_code
∀ p1, p2 ∈ Parts:  p1.id ≠ p2.id → p1.part_number ≠ p2.part_number
∀ u1, u2 ∈ Users:  u1.id ≠ u2.id → u1.email ≠ u2.email
```

### P8: PM Schedule Generation Invariant
**Property**: For any active PM schedule, after `GeneratePMWorkOrders` runs, `next_due_date` is strictly greater than the previous `next_due_date`, and exactly one new work order exists for that schedule with `type = 'preventive'`.
```
∀ s ∈ PMSchedules (is_active=1, next_due_date ≤ today):
  after_run(s).next_due_date > s.next_due_date
  ∧ count(work_orders where pm_schedule_id = s.id, created today) = 1
```

### P9: Session Expiry Invariant
**Property**: Any session with `last_activity` more than 1800 seconds (30 minutes) in the past is treated as invalid and results in a 401 response.
```
∀ session s: (now() - s.last_activity) > 1800 → authenticate(s).status = 401
```

### P10: File Authorization Invariant
**Property**: A file download request from user `u` for file `f` succeeds only if `u` has read access to the parent record (`fileable_type`, `fileable_id`) of `f`.
```
∀ u ∈ Users, f ∈ Files:
  ¬hasAccess(u, f.fileable_type, f.fileable_id) → download(u, f).status ∈ {401, 403}
```

---

## Deployment Configuration

### Apache (.htaccess in public/)

```apache
<IfModule mod_rewrite.c>
    RewriteEngine On
    RewriteBase /
    RewriteCond %{REQUEST_FILENAME} !-f
    RewriteCond %{REQUEST_FILENAME} !-d
    RewriteRule ^ index.php [L]
</IfModule>
```

### Environment Variables (.env — not committed)

```
APP_ENV=production
APP_KEY=base64:...
APP_URL=https://cmms.example.com

DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=cmms_db
DB_USERNAME=cmms_user
DB_PASSWORD=...

SESSION_DRIVER=database
SESSION_LIFETIME=30
SESSION_SECURE_COOKIE=true

QUEUE_CONNECTION=database

MAIL_MAILER=smtp
MAIL_HOST=...
MAIL_PORT=587
MAIL_USERNAME=...
MAIL_PASSWORD=...
MAIL_FROM_ADDRESS=noreply@cmms.example.com

LOG_CHANNEL=daily
LOG_LEVEL=error
```

### Database Backup Procedure

```bash
# Full backup
mysqldump -u cmms_user -p cmms_db \
  --single-transaction \
  --routines \
  --triggers \
  > backup_$(date +%Y%m%d_%H%M%S).sql

# Restore
mysql -u cmms_user -p cmms_db < backup_YYYYMMDD_HHMMSS.sql
```

Recommended: schedule daily backups via cron, retain 30 days, store off-server (S3 or SFTP).
