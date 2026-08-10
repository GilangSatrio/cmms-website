#!/usr/bin/env bash
# =============================================================================
# check-sql-injection.sh
#
# CI check for potential SQL injection via string interpolation in raw DB calls.
# Implements Requirement 13.2 and Task 16.4.
#
# Scans PHP files for patterns that suggest user input is being interpolated
# directly into raw SQL strings rather than using parameterized bindings.
#
# Exit codes:
#   0 — No violations found
#   1 — One or more violations found (CI should fail)
#
# Usage:
#   bash scripts/check-sql-injection.sh
#   bash scripts/check-sql-injection.sh app/Services/
# =============================================================================

set -euo pipefail

SEARCH_DIR="${1:-app/}"
VIOLATIONS=0

echo "=== SQL Injection CI Check ==="
echo "Scanning: ${SEARCH_DIR}"
echo ""

# ── Pattern 1: DB::statement() with string interpolation ─────────────────────
# Matches: DB::statement("... $variable ...") or DB::statement('...' . $var . '...')
echo "[1/4] Checking DB::statement() with string interpolation..."
if grep -rn --include="*.php" \
    -E 'DB::statement\s*\(\s*"[^"]*\$[a-zA-Z_]' \
    "${SEARCH_DIR}" 2>/dev/null; then
    echo "  ✗ VIOLATION: DB::statement() with interpolated variable found."
    VIOLATIONS=$((VIOLATIONS + 1))
else
    echo "  ✓ No violations."
fi

# ── Pattern 2: DB::unprepared() — always a red flag ──────────────────────────
echo ""
echo "[2/4] Checking for DB::unprepared() usage..."
if grep -rn --include="*.php" \
    -E 'DB::unprepared\s*\(' \
    "${SEARCH_DIR}" 2>/dev/null; then
    echo "  ✗ VIOLATION: DB::unprepared() found. Use parameterized queries instead."
    VIOLATIONS=$((VIOLATIONS + 1))
else
    echo "  ✓ No violations."
fi

# ── Pattern 3: DB::select/insert/update/delete with interpolated strings ─────
# Matches: DB::select("SELECT ... $userInput ...") — first arg is a double-quoted
# string containing a PHP variable (not a binding placeholder).
echo ""
echo "[3/4] Checking DB::select/insert/update/delete with interpolated strings..."
if grep -rn --include="*.php" \
    -E 'DB::(select|insert|update|delete)\s*\(\s*"[^"]*\$[a-zA-Z_]' \
    "${SEARCH_DIR}" 2>/dev/null; then
    echo "  ✗ VIOLATION: Raw DB method with interpolated variable found."
    echo "    Use parameterized bindings: DB::select(\$sql, \$bindings)"
    VIOLATIONS=$((VIOLATIONS + 1))
else
    echo "  ✓ No violations."
fi

# ── Pattern 4: whereRaw / havingRaw / orderByRaw with interpolation ───────────
# Matches: ->whereRaw("column = $var") — interpolation in raw Eloquent clauses.
echo ""
echo "[4/4] Checking whereRaw/havingRaw/orderByRaw with string interpolation..."
if grep -rn --include="*.php" \
    -E '->(whereRaw|havingRaw|orderByRaw|groupByRaw|selectRaw)\s*\(\s*"[^"]*\$[a-zA-Z_]' \
    "${SEARCH_DIR}" 2>/dev/null; then
    echo "  ✗ VIOLATION: Raw Eloquent clause with interpolated variable found."
    echo "    Use bindings array: ->whereRaw('col = ?', [\$value])"
    VIOLATIONS=$((VIOLATIONS + 1))
else
    echo "  ✓ No violations."
fi

# ── Summary ───────────────────────────────────────────────────────────────────
echo ""
echo "=== Summary ==="
if [ "${VIOLATIONS}" -eq 0 ]; then
    echo "✓ All checks passed. No SQL injection risks detected."
    exit 0
else
    echo "✗ ${VIOLATIONS} check(s) failed. Review the violations above."
    echo "  All user-supplied values must use parameterized bindings (\$bindings array or ? placeholders)."
    exit 1
fi
