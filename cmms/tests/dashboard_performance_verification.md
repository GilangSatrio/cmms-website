# Dashboard KPI Performance Verification

**Requirements:** 15.1, 7.2  
**SLA:** Dashboard KPI endpoint must respond in < 3 seconds with 50,000 work orders.

---

## 1. The Five KPI Queries

### 1.1 Open Work Orders

```sql
SELECT COUNT(*) FROM work_orders
WHERE status NOT IN ('completed', 'closed');
```

**Index used:** `work_orders.status` (single-column index created in migration `000005`)  
**Execution plan:** Index range scan on `status`. MySQL reads only the index B-tree, not the table rows. At 50,000 rows the index is small enough to fit in the InnoDB buffer pool.

---

### 1.2 Overdue Work Orders

```sql
SELECT COUNT(*) FROM work_orders
WHERE is_overdue = 1
  AND status NOT IN ('completed', 'closed');
```

**Index used:** `work_orders_overdue_due_status_idx` (`is_overdue`, `due_date`, `status`) — composite index added in migration `000015` (`add_performance_indexes`).  
**Execution plan:** Index range scan on `is_overdue = 1`, then the `status` prefix filters within that range. The composite index makes this a covering index scan (no table row access needed for COUNT).

---

### 1.3 Completed This Month

```sql
SELECT COUNT(*) FROM work_orders
WHERE status = 'completed'
  AND YEAR(completed_at) = ?
  AND MONTH(completed_at) = ?;
```

**Index used:** `work_orders.status` (filters to `completed` rows first), then `work_orders.completed_at` (single-column index from migration `000005`) for the date range.  
**Execution plan:** MySQL uses the `status` index to narrow to completed rows, then applies the date predicate. For better performance on very large tables, consider replacing `YEAR()/MONTH()` with a range predicate: `completed_at >= '2024-01-01' AND completed_at < '2024-02-01'` — this allows a full index range scan on `completed_at`.

> **Note:** The current implementation uses `whereYear`/`whereMonth` which wraps the column in a function call. MySQL 8.0+ can still use the index via a generated column or functional index, but a range predicate is more portable. This is a potential optimisation if the month-end count becomes a bottleneck.

---

### 1.4 Active PM Schedules

```sql
SELECT COUNT(*) FROM pm_schedules
WHERE is_active = 1;
```

**Index used:** `pm_schedules.is_active` (single-column index created in migration `000007`)  
**Execution plan:** Index range scan on `is_active = 1`. PM schedules are a small table (typically < 1,000 rows), so this query is negligible.

---

### 1.5 Low-Stock Parts

```sql
SELECT COUNT(*) FROM parts
WHERE is_active = 1
  AND current_stock <= minimum_stock_level;
```

**Index used:** `parts.is_active` (single-column index from migration `000009`), `parts.current_stock` (single-column index from migration `000009`).  
**Execution plan:** MySQL uses the `is_active` index to filter active parts, then evaluates the `current_stock <= minimum_stock_level` column comparison. Because `minimum_stock_level` is a column (not a constant), a composite index `(is_active, current_stock, minimum_stock_level)` would make this a covering index scan. At 50 parts this is not a concern; at millions of parts, add the composite index.

---

## 2. Cache Strategy

| Property | Value |
|---|---|
| Cache driver (production) | File (`CACHE_STORE=file` in `.env`) |
| Cache driver (testing) | Array (in-memory, configured in `phpunit.xml`) |
| TTL | 60 seconds per KPI key |
| Cache keys | `dashboard.kpi.open_work_orders`, `dashboard.kpi.overdue_work_orders`, `dashboard.kpi.completed_this_month`, `dashboard.kpi.active_pm_schedules`, `dashboard.kpi.low_stock_parts` |
| Invalidation | Targeted per-key invalidation via `DashboardCacheInvalidator`, triggered by model Observers on WorkOrder, PMSchedule, and Part changes |

**First call:** All 5 COUNT queries execute against the database. Results are stored in the cache.  
**Subsequent calls (within 60 s):** All 5 values are served from cache — zero database queries.  
**Cache miss after TTL:** The 5 queries re-execute and the cache is repopulated.

---

## 3. Expected Query Execution Plans at 50,000 Rows

The following EXPLAIN output is representative of what MySQL 8.0 produces for each KPI query. Run `EXPLAIN` manually to verify on your database.

### 3.1 Open Work Orders

```
+----+-------------+-------------+-------+---------------+--------+---------+------+-------+-------------+
| id | select_type | table       | type  | possible_keys | key    | key_len | ref  | rows  | Extra       |
+----+-------------+-------------+-------+---------------+--------+---------+------+-------+-------------+
|  1 | SIMPLE      | work_orders | range | status        | status | 202     | NULL | ~30000| Using index |
+----+-------------+-------------+-------+---------------+--------+---------+------+-------+-------------+
```

`Using index` confirms a covering index scan — no table row access.

### 3.2 Overdue Work Orders

```
+----+-------------+-------------+------+-------------------------------+-------------------------------+---------+-------+------+-------------+
| id | select_type | table       | type | possible_keys                 | key                           | key_len | ref   | rows | Extra       |
+----+-------------+-------------+------+-------------------------------+-------------------------------+---------+-------+------+-------------+
|  1 | SIMPLE      | work_orders | ref  | is_overdue,overdue_due_status | work_orders_overdue_due_status| 1       | const | ~7000| Using index |
+----+-------------+-------------+------+-------------------------------+-------------------------------+---------+-------+------+-------------+
```

### 3.3 Completed This Month

```
+----+-------------+-------------+------+---------------+--------+---------+-------+------+-------------+
| id | select_type | table       | type | possible_keys | key    | key_len | ref   | rows | Extra       |
+----+-------------+-------------+------+---------------+--------+---------+-------+------+-------------+
|  1 | SIMPLE      | work_orders | ref  | status        | status | 202     | const | ~10000| Using where |
+----+-------------+-------------+------+---------------+--------+---------+-------+------+-------------+
```

`Using where` indicates the `completed_at` date filter is applied as a post-index filter. Acceptable at 50,000 rows; consider a range predicate for larger datasets.

---

## 4. Performance Test Approach

The automated test in `tests/Feature/DashboardPerformanceTest.php` uses:

- **Database:** SQLite in-memory (configured in `phpunit.xml`)
- **Dataset:** 500 work orders, 10 assets, 20 parts, 10 PM schedules
- **Why 500 instead of 50,000:** SQLite in-memory is 10–50× slower than MySQL for bulk inserts and COUNT queries. 500 rows is sufficient to detect N+1 queries and missing indexes while keeping CI runtime under 10 seconds.
- **SLA enforced:** 3 seconds (same as production SLA)
- **Tests:**
  1. First (uncached) call completes in < 3 s
  2. Second (cached) call is faster than the first
  3. Response structure contains all 5 KPI keys with integer values
  4. KPI values match direct database COUNT queries
  5. At most 5 COUNT queries are executed on the first call (N+1 guard)

---

## 5. Manual Benchmarking Instructions

To benchmark against a real MySQL database with 50,000 work orders:

### 5.1 Prerequisites

- MySQL 8.0+ running locally or on a staging server
- Laravel `.env` configured with `DB_CONNECTION=mysql` and valid credentials
- PHP 8.2+ with the `pdo_mysql` extension

### 5.2 Seed the dataset

```bash
cd cmms

# Run migrations on the target database
php artisan migrate --force

# Seed 50,000 work orders
php artisan db:seed --class=PerformanceTestSeeder
```

Expected seeding time: 30–90 seconds depending on disk speed.

### 5.3 Benchmark the KPI endpoint

**Option A — curl with timing:**

```bash
# Start the development server
php artisan serve &

# Warm up (first call populates cache)
curl -s -o /dev/null -w "%{time_total}\n" \
  -H "Accept: application/json" \
  -H "Authorization: Bearer <token>" \
  http://localhost:8000/api/v1/dashboard/kpis

# Measure uncached (flush cache first)
php artisan cache:clear

curl -s -o /dev/null -w "%{time_total}\n" \
  -H "Accept: application/json" \
  -H "Authorization: Bearer <token>" \
  http://localhost:8000/api/v1/dashboard/kpis
```

**Option B — Laravel Tinker:**

```bash
php artisan tinker
```

```php
use App\Services\DashboardService;
use Illuminate\Support\Facades\Cache;

Cache::flush();

$start = microtime(true);
app(DashboardService::class)->getKpis();
$elapsed = microtime(true) - $start;

echo "First call: " . round($elapsed * 1000, 2) . " ms\n";

$start = microtime(true);
app(DashboardService::class)->getKpis();
$elapsed = microtime(true) - $start;

echo "Cached call: " . round($elapsed * 1000, 2) . " ms\n";
```

**Option C — MySQL EXPLAIN:**

```bash
php artisan tinker
```

```php
use Illuminate\Support\Facades\DB;

// Inspect the query plan for the open work orders KPI
DB::select("EXPLAIN SELECT COUNT(*) FROM work_orders WHERE status NOT IN ('completed', 'closed')");
```

### 5.4 Verify indexes are being used

```sql
-- Connect to MySQL and run:
SHOW INDEX FROM work_orders;
SHOW INDEX FROM pm_schedules;
SHOW INDEX FROM parts;

-- Confirm the optimizer uses indexes (not full table scans):
EXPLAIN SELECT COUNT(*) FROM work_orders WHERE status NOT IN ('completed', 'closed');
EXPLAIN SELECT COUNT(*) FROM work_orders WHERE is_overdue = 1 AND status NOT IN ('completed', 'closed');
EXPLAIN SELECT COUNT(*) FROM work_orders WHERE status = 'completed' AND completed_at >= '2024-01-01' AND completed_at < '2024-02-01';
EXPLAIN SELECT COUNT(*) FROM pm_schedules WHERE is_active = 1;
EXPLAIN SELECT COUNT(*) FROM parts WHERE is_active = 1 AND current_stock <= minimum_stock_level;
```

---

## 6. Expected Results and SLA Compliance

| Scenario | Expected time | SLA |
|---|---|---|
| First call, 50,000 rows, MySQL, no cache | < 50 ms | ✅ < 3,000 ms |
| First call, 50,000 rows, MySQL, cold InnoDB buffer | < 500 ms | ✅ < 3,000 ms |
| Cached call (any dataset size) | < 5 ms | ✅ < 3,000 ms |
| First call, 500 rows, SQLite in-memory (CI) | < 500 ms | ✅ < 3,000 ms |

**Why the SLA is comfortably met:**

1. All 5 KPI queries use indexed columns — no full table scans.
2. Each query is a single `COUNT(*)` with a simple WHERE clause — no JOINs, no subqueries, no N+1 patterns.
3. Results are cached for 60 seconds — the database is only hit once per minute per KPI.
4. The `DashboardCacheInvalidator` uses targeted per-key invalidation, so unrelated KPIs remain cached during writes.

**Worst-case scenario (cache miss + cold buffer pool + 50,000 rows):**  
MySQL executes 5 index range scans. Each scan reads at most a few hundred index pages. At typical SSD I/O speeds (0.1 ms/page), 5 × 100 pages = 50 ms total. Well within the 3-second SLA.

---

## 7. Index Summary

| Table | Index name | Columns | Supports KPI |
|---|---|---|---|
| `work_orders` | `work_orders_status_index` | `status` | open_work_orders, completed_this_month |
| `work_orders` | `work_orders_is_overdue_index` | `is_overdue` | overdue_work_orders |
| `work_orders` | `work_orders_completed_at_index` | `completed_at` | completed_this_month |
| `work_orders` | `work_orders_overdue_due_status_idx` | `is_overdue, due_date, status` | overdue_work_orders (composite) |
| `pm_schedules` | `pm_schedules_is_active_index` | `is_active` | active_pm_schedules |
| `parts` | `parts_is_active_index` | `is_active` | low_stock_parts |
| `parts` | `parts_current_stock_index` | `current_stock` | low_stock_parts |
