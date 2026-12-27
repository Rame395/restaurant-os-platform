#!/usr/bin/env bash
set -euo pipefail

# Automated compressed PostgreSQL backup for control-plane + tenant databases.
# Usage:
#   CONTROL_DATABASE_URL="..." DEFAULT_TENANT_DATABASE_URL="..." ./scripts/backup-dbs.sh
# Optional:
#   BACKUP_ROOT=/var/backups/shabankyo RETENTION_DAYS=30 TENANT_DATABASE_URLS="url1,url2"

BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/shabankyo}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date -u +%Y-%m-%d_%H%M%S)"
TARGET_DIR="${BACKUP_ROOT}/${STAMP}"

: "${CONTROL_DATABASE_URL:?CONTROL_DATABASE_URL must be set}"

mkdir -p "${TARGET_DIR}"

echo "[$(date -u +%FT%TZ)] Backing up control database..."
pg_dump "${CONTROL_DATABASE_URL}" -Fc -f "${TARGET_DIR}/restaurant_control.dump"

if [[ -n "${DEFAULT_TENANT_DATABASE_URL:-}" ]]; then
  echo "[$(date -u +%FT%TZ)] Backing up default tenant database..."
  pg_dump "${DEFAULT_TENANT_DATABASE_URL}" -Fc -f "${TARGET_DIR}/tenant_default.dump"
fi

if [[ -n "${TENANT_DATABASE_URLS:-}" ]]; then
  IFS=',' read -ra URLS <<< "${TENANT_DATABASE_URLS}"
  IDX=1
  for URL in "${URLS[@]}"; do
    TRIMMED="$(echo "${URL}" | xargs)"
    if [[ -n "${TRIMMED}" ]]; then
      echo "[$(date -u +%FT%TZ)] Backing up tenant database #${IDX}..."
      pg_dump "${TRIMMED}" -Fc -f "${TARGET_DIR}/tenant_${IDX}.dump"
      IDX=$((IDX + 1))
    fi
  done
fi

echo "[$(date -u +%FT%TZ)] Pruning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_ROOT}" -maxdepth 1 -type d -mtime "+${RETENTION_DAYS}" -exec rm -rf {} +

echo "[$(date -u +%FT%TZ)] Backup finished in ${TARGET_DIR}"
