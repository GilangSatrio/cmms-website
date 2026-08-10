# CMMS — Computerized Maintenance Management System

A Laravel 11 web application for managing assets, work orders, preventive maintenance schedules, and spare parts inventory.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Local Development Setup](#local-development-setup)
3. [`.env` Configuration Reference](#env-configuration-reference)
4. [Database Migrations and Seeding](#database-migrations-and-seeding)
5. [Queue Worker](#queue-worker)
6. [Scheduler](#scheduler)
7. [Deployment](#deployment)
   - [Apache](#apache)
   - [Nginx](#nginx)
   - [Production `.env` and Caching](#production-env-and-caching)
   - [File Permissions](#file-permissions)
8. [Backup Procedure](#backup-procedure)
9. [Running Tests](#running-tests)

---

## Prerequisites

| Requirement | Minimum Version | Notes |
|---|---|---|
| PHP | 8.2 | With extensions: `pdo_mysql`, `mbstring`, `openssl`, `tokenizer`, `xml`, `ctype`, `json`, `bcmath`, `fileinfo` |
| Composer | 2.x | Dependency manager for PHP |
| Node.js | 18+ | Required only to rebuild Tailwind CSS; compiled CSS is already in `public/css/` |
| MySQL | 8.0 | Or MariaDB 10.6+ |
| Apache | 2.4 | Or Nginx 1.24+ |
| Git | any | For cloning the repository |

---

## Local Development Setup

### 1. Clone the repository

```bash
git clone <repository-url>
cd cmms
```

### 2. Install PHP dependencies

```bash
composer install
```

### 3. Create and configure the environment file

```bash
cp .env.example .env
php artisan key:generate
```

### 4. Create the MySQL database and user

```sql
CREATE DATABASE cmms CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'cmms_user'@'localhost' IDENTIFIED BY 'your_strong_password';
GRANT ALL PRIVILEGES ON cmms.* TO 'cmms_user'@'localhost';
FLUSH PRIVILEGES;
```

### 5. Edit `.env` with your database credentials

```dotenv
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=cmms
DB_USERNAME=cmms_user
DB_PASSWORD=your_strong_password
```

### 6. Run migrations and seed the database

```bash
php artisan migrate --seed
```

This runs all 15 migrations and seeds the default administrator account.

### 7. Build frontend assets (optional)

The compiled Tailwind CSS is already committed to `public/css/app.css`. Only rebuild if you modify Tailwind configuration or source CSS:

```bash
npm install
npm run build
```

### 8. Create the storage symlink

```bash
php artisan storage:link
```

### 9. Start the development server

```bash
php artisan serve
```

The application will be available at `http://localhost:8000`.

### Default login

> **Warning:** Change the default password immediately after first login.

| Field | Value |
|---|---|
| Email | `admin@cmms.local` |
| Password | `password` |

---

## `.env` Configuration Reference

### Application

| Variable | Example | Description |
|---|---|---|
| `APP_NAME` | `CMMS` | Application name shown in the UI |
| `APP_ENV` | `local` / `production` | Environment name; controls error reporting behaviour |
| `APP_KEY` | *(generated)* | 32-byte encryption key; generate with `php artisan key:generate` |
| `APP_DEBUG` | `true` / `false` | Set to `false` in production to hide error details |
| `APP_URL` | `https://your-domain.com` | Full base URL including scheme; must use `https://` in production |
| `APP_TIMEZONE` | `UTC` | PHP timezone for the application |
| `BCRYPT_ROUNDS` | `12` | bcrypt cost factor; 12 is the minimum for production |

### Database

| Variable | Example | Description |
|---|---|---|
| `DB_CONNECTION` | `mysql` | Database driver |
| `DB_HOST` | `127.0.0.1` | Database host |
| `DB_PORT` | `3306` | Database port |
| `DB_DATABASE` | `cmms_production` | Database name |
| `DB_USERNAME` | `cmms_user` | Database user |
| `DB_PASSWORD` | *(secret)* | Database password |

### Session

| Variable | Required value (production) | Description |
|---|---|---|
| `SESSION_DRIVER` | `database` | Stores sessions in the `sessions` table |
| `SESSION_LIFETIME` | `30` | Session timeout in minutes |
| `SESSION_ENCRYPT` | `true` | Encrypts session payload at rest |
| `SESSION_SECURE_COOKIE` | `true` | Sends session cookie over HTTPS only |
| `SESSION_HTTP_ONLY` | `true` | Prevents JavaScript access to the session cookie |
| `SESSION_SAME_SITE` | `strict` | Mitigates CSRF via SameSite cookie policy |
| `SESSION_DOMAIN` | `your-domain.com` | Cookie domain; leave `null` for local development |

### Queue and Cache

| Variable | Value | Description |
|---|---|---|
| `QUEUE_CONNECTION` | `database` | Processes jobs via the `jobs` table |
| `CACHE_STORE` | `file` | Stores cache in `storage/framework/cache/` |

### Mail (optional — for email notifications)

| Variable | Example | Description |
|---|---|---|
| `MAIL_MAILER` | `smtp` | Mail transport; use `log` for local development |
| `MAIL_HOST` | `smtp.example.com` | SMTP server hostname |
| `MAIL_PORT` | `587` | SMTP port (587 for TLS, 465 for SSL) |
| `MAIL_USERNAME` | *(your username)* | SMTP authentication username |
| `MAIL_PASSWORD` | *(secret)* | SMTP authentication password |
| `MAIL_ENCRYPTION` | `tls` | Encryption protocol |
| `MAIL_FROM_ADDRESS` | `noreply@your-domain.com` | Sender address for outgoing mail |
| `MAIL_FROM_NAME` | `CMMS` | Sender display name |

---

## Database Migrations and Seeding

### Run all migrations

```bash
php artisan migrate
```

### Seed the default administrator

```bash
php artisan db:seed --class=AdminUserSeeder
```

### Fresh install (destroys all existing data)

```bash
php artisan migrate:fresh --seed
```

> **Warning:** `migrate:fresh` drops all tables and re-runs every migration. Never run this against a production database.

### Migration files

| # | File | Creates |
|---|---|---|
| 1 | `2024_01_01_000001_create_users_table.php` | `users` — application users with roles |
| 2 | `2024_01_01_000002_create_sessions_table.php` | `sessions` — database-backed session storage |
| 3 | `2024_01_01_000003_create_login_attempts_table.php` | `login_attempts` — brute-force throttling records |
| 4 | `2024_01_01_000004_create_assets_table.php` | `assets` — physical equipment and machinery |
| 5 | `2024_01_01_000005_create_work_orders_table.php` | `work_orders` — corrective, preventive, and inspection tasks |
| 6 | `2024_01_01_000006_create_work_order_histories_table.php` | `work_order_histories` — status change audit trail |
| 7 | `2024_01_01_000007_create_pm_schedules_table.php` | `pm_schedules` — preventive maintenance schedules |
| 8 | `2024_01_01_000008_create_pm_checklist_items_table.php` | `pm_checklist_items` — checklist items for PM schedules |
| 9 | `2024_01_01_000009_create_parts_table.php` | `parts` — spare parts with stock levels |
| 10 | `2024_01_01_000010_create_inventory_transactions_table.php` | `inventory_transactions` — receipts, issues, and adjustments |
| 11 | `2024_01_01_000011_create_notifications_table.php` | `notifications` — in-app notification records |
| 12 | `2024_01_01_000012_create_files_table.php` | `files` — metadata for uploaded attachments |
| 13 | `2024_01_01_000013_create_audit_logs_table.php` | `audit_logs` — immutable audit log for all model changes |
| 14 | `2024_01_01_000014_add_pm_schedule_fk_to_work_orders.php` | Adds `pm_schedule_id` foreign key to `work_orders` |
| 15 | `2024_01_02_000001_add_performance_indexes.php` | Adds composite indexes for common query patterns |

---

## Queue Worker

The application uses the `database` queue driver. The queue processes three job types:

- `SendWorkOrderNotification` — notifies assignees when a work order is created or updated
- `SendLowStockNotification` — alerts supervisors when a part falls below its minimum stock level
- `SendOverdueNotification` — notifies relevant users when a work order becomes overdue

### Start the worker manually

```bash
php artisan queue:work --sleep=3 --tries=3
```

### Production: systemd service

Create `/etc/systemd/system/cmms-worker.service`:

```ini
[Unit]
Description=CMMS Queue Worker
After=network.target mysql.service

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/var/www/cmms
ExecStart=/usr/bin/php artisan queue:work --sleep=3 --tries=3 --max-time=3600
Restart=always
RestartSec=5
StandardOutput=append:/var/log/cmms/worker.log
StandardError=append:/var/log/cmms/worker-error.log

[Install]
WantedBy=multi-user.target
```

Enable and start the service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable cmms-worker
sudo systemctl start cmms-worker
sudo systemctl status cmms-worker
```

After deploying new code, restart the worker so it picks up the updated classes:

```bash
sudo systemctl restart cmms-worker
```

---

## Scheduler

The application scheduler runs two commands:

| Command | Schedule | Purpose |
|---|---|---|
| `cmms:generate-pm-work-orders` | Every hour | Creates work orders for PM schedules that are due |
| `cmms:mark-overdue-work-orders` | Daily at 00:05 | Marks open work orders past their due date as overdue |

### Cron entry

Add the following entry to the web server user's crontab (`crontab -u www-data -e`):

```cron
* * * * * cd /var/www/cmms && php artisan schedule:run >> /dev/null 2>&1
```

Replace `/var/www/cmms` with the actual path to the `cmms/` directory on your server.

---

## Deployment

### Apache

Set the `DocumentRoot` to the `public/` subdirectory and enable `mod_rewrite`:

```apache
<VirtualHost *:443>
    ServerName your-domain.com
    DocumentRoot /var/www/cmms/public

    <Directory /var/www/cmms/public>
        AllowOverride All
        Require all granted
    </Directory>

    SSLEngine on
    SSLCertificateFile    /etc/ssl/certs/your-domain.crt
    SSLCertificateKeyFile /etc/ssl/private/your-domain.key

    ErrorLog  ${APACHE_LOG_DIR}/cmms-error.log
    CustomLog ${APACHE_LOG_DIR}/cmms-access.log combined
</VirtualHost>
```

Enable the required modules and restart Apache:

```bash
sudo a2enmod rewrite ssl headers
sudo systemctl restart apache2
```

The `public/.htaccess` file is already included in the repository and handles URL rewriting.

### Nginx

Create `/etc/nginx/sites-available/cmms`:

```nginx
server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;

    root /var/www/cmms/public;
    index index.php;

    ssl_certificate     /etc/ssl/certs/your-domain.crt;
    ssl_certificate_key /etc/ssl/private/your-domain.key;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;

    add_header X-Frame-Options "SAMEORIGIN";
    add_header X-Content-Type-Options "nosniff";
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    charset utf-8;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location = /favicon.ico { access_log off; log_not_found off; }
    location = /robots.txt  { access_log off; log_not_found off; }

    error_page 404 /index.php;

    location ~ \.php$ {
        fastcgi_pass   unix:/var/run/php/php8.2-fpm.sock;
        fastcgi_index  index.php;
        fastcgi_param  SCRIPT_FILENAME $realpath_root$fastcgi_script_name;
        include        fastcgi_params;
    }

    # Deny access to hidden files and directories outside public/
    location ~ /\.(?!well-known).* {
        deny all;
    }

    # Deny direct access to storage and bootstrap/cache
    location ~* ^/(storage|bootstrap/cache) {
        deny all;
    }

    access_log /var/log/nginx/cmms-access.log;
    error_log  /var/log/nginx/cmms-error.log;
}
```

Enable the site and reload Nginx:

```bash
sudo ln -s /etc/nginx/sites-available/cmms /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### Production `.env` and Caching

```bash
# Copy the production template
cp .env.production.example .env

# Fill in all required values, then generate the application key
php artisan key:generate

# Set mandatory production values
# APP_ENV=production
# APP_DEBUG=false
# APP_URL=https://your-domain.com
# SESSION_SECURE_COOKIE=true
# DB_PASSWORD=<strong password>

# Cache configuration and routes for performance
php artisan config:cache
php artisan route:cache

# Run migrations (--force bypasses the production confirmation prompt)
php artisan migrate --force
```

> After any `.env` change, clear and rebuild the cache:
> ```bash
> php artisan config:clear && php artisan config:cache
> ```

### File Permissions

The web server user (typically `www-data` on Debian/Ubuntu or `nginx` on RHEL/CentOS) must be able to write to `storage/` and `bootstrap/cache/`:

```bash
sudo chown -R www-data:www-data /var/www/cmms/storage /var/www/cmms/bootstrap/cache
sudo chmod -R 775 /var/www/cmms/storage /var/www/cmms/bootstrap/cache
```

Uploaded files are stored in `storage/app/uploads/` (outside the web root) and served through the application, never directly by the web server.

---

## Backup Procedure

### Database backup

```bash
mysqldump -u cmms_user -p cmms_production > backup_$(date +%Y%m%d_%H%M%S).sql
```

### Uploaded files backup

```bash
tar -czf uploads_$(date +%Y%m%d).tar.gz /var/www/cmms/storage/app/uploads/
```

### Automated daily backups via cron

Add to root's crontab (`sudo crontab -e`):

```cron
# Daily database backup at 02:00
0 2 * * * mysqldump -u cmms_user -p'your_password' cmms_production > /backups/cmms/db_$(date +\%Y\%m\%d).sql 2>> /var/log/cmms/backup.log

# Daily uploads backup at 02:15
15 2 * * * tar -czf /backups/cmms/uploads_$(date +\%Y\%m\%d).tar.gz /var/www/cmms/storage/app/uploads/ 2>> /var/log/cmms/backup.log

# Retain backups for 30 days
30 2 * * * find /backups/cmms/ -type f -mtime +30 -delete
```

### Restore procedure

**Restore the database:**

```bash
mysql -u cmms_user -p cmms_production < backup_20240101_020000.sql
```

**Restore uploaded files:**

```bash
tar -xzf uploads_20240101.tar.gz -C /
```

**Clear application caches after restore:**

```bash
php artisan config:clear
php artisan cache:clear
```

---

## Running Tests

Tests use SQLite in-memory (configured in `phpunit.xml`) so no separate test database is required.

### Run all tests

```bash
php artisan test
```

### Run a specific test suite

```bash
# Unit tests only
php artisan test --testsuite=Unit

# Feature tests only
php artisan test --testsuite=Feature

# Property-based tests only
php artisan test --testsuite=Property
```

### Run a single test file

```bash
php artisan test tests/Property/P1PasswordStorageTest.php
```

### Property-based tests

The `tests/Property/` directory contains 10 correctness invariants (P1–P10) verified using a custom harness built on top of `eris/eris`. Each test generates hundreds of random inputs and asserts that a named invariant holds for all of them.

| ID | Invariant |
|---|---|
| P1 | Password hash ≠ plaintext; `password_verify` always returns true |
| P2 | Every endpoint returns HTTP 403 for all disallowed roles |
| P3 | Only the 7 allowed work order status transitions succeed |
| P4 | `current_stock` never goes below 0 after any sequence of transactions |
| P5 | Inventory transaction records are either both present or both absent |
| P6 | Audit log count never decreases; existing entries are immutable |
| P7 | Duplicate `asset_code`, `part_number`, and `email` inserts: exactly one succeeds |
| P8 | `next_due_date` advances correctly for all 6 frequency types; exactly one WO per run |
| P9 | Sessions with `last_activity` > 1800 s ago return HTTP 401 |
| P10 | Files are never served without valid authentication and a present parent record |

See `tests/Property/README.md` for full documentation on the test harness and how to write new property tests.
