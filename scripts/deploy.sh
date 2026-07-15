#!/usr/bin/env bash
# =============================================================================
# Deploy Script — Multi-Stage Form Approval SaaS
#
# Usage:
#   ./scripts/deploy.sh [VPS_HOST] [VPS_USER]
#
# Example:
#   ./scripts/deploy.sh 192.168.1.100 deploy
#   ./scripts/deploy.sh  # Uses defaults from env vars
#
# Prerequisites:
#   - SSH key-based authentication to VPS
#   - Docker and Docker Compose installed on VPS
#   - Git repository cloned on VPS at PROJECT_DIR
# =============================================================================

set -euo pipefail

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
VPS_HOST="${1:-${DEPLOY_HOST:-your-vps.example.com}}"
VPS_USER="${2:-${DEPLOY_USER:-deploy}}"
PROJECT_DIR="${DEPLOY_PROJECT_DIR:-/opt/approval-saas}"
HEALTH_URL="${DEPLOY_HEALTH_URL:-http://localhost:4000/api/v1/health}"
MAX_HEALTH_WAIT=30     # seconds to wait for health check
HEALTH_INTERVAL=3      # seconds between health checks
BACKUP_DIR="${PROJECT_DIR}/backups"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
log_info()  { echo -e "${BLUE}[INFO]${NC}  $1"; }
log_ok()    { echo -e "${GREEN}[OK]${NC}    $1"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC}  $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

remote_exec() {
  ssh -o StrictHostKeyChecking=accept-new "${VPS_USER}@${VPS_HOST}" "$@"
}

# ---------------------------------------------------------------------------
# Pre-flight checks
# ---------------------------------------------------------------------------
log_info "🚀 Starting deployment to ${VPS_USER}@${VPS_HOST}"
log_info "📂 Project directory: ${PROJECT_DIR}"

# Test SSH connection
if ! remote_exec "echo 'SSH connection OK'" > /dev/null 2>&1; then
  log_error "Cannot connect to ${VPS_USER}@${VPS_HOST} via SSH"
  exit 1
fi
log_ok "SSH connection verified"

# ---------------------------------------------------------------------------
# Step 1: Pull latest code
# ---------------------------------------------------------------------------
log_info "📥 Pulling latest code from git..."
remote_exec "cd ${PROJECT_DIR} && git fetch --all && git pull origin main"
log_ok "Code updated"

# ---------------------------------------------------------------------------
# Step 2: Pull latest Docker images
# ---------------------------------------------------------------------------
log_info "🐳 Pulling latest Docker images..."
remote_exec "cd ${PROJECT_DIR} && docker compose pull"
log_ok "Docker images pulled"

# ---------------------------------------------------------------------------
# Step 3: Database backup (before migrations)
# ---------------------------------------------------------------------------
log_info "💾 Creating database backup before migration..."
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
remote_exec "
  mkdir -p ${BACKUP_DIR}
  cd ${PROJECT_DIR}
  
  # Get DB credentials from docker compose env
  DB_CONTAINER=\$(docker compose ps -q postgres 2>/dev/null || echo '')
  
  if [ -n \"\$DB_CONTAINER\" ]; then
    docker compose exec -T postgres pg_dump \
      -U \${POSTGRES_USER:-formadmin} \
      -d \${POSTGRES_DB:-form_approval} \
      --format=custom \
      > ${BACKUP_DIR}/backup_${TIMESTAMP}.dump 2>/dev/null && \
      echo 'Backup created: backup_${TIMESTAMP}.dump' || \
      echo 'Warning: Backup failed (DB may not be running yet)'
  else
    echo 'No postgres container running — skipping backup'
  fi
"
log_ok "Database backup step completed"

# ---------------------------------------------------------------------------
# Step 4: Run Prisma migrations
# ---------------------------------------------------------------------------
log_info "🔄 Running Prisma migrations..."
remote_exec "
  cd ${PROJECT_DIR}
  docker compose run --rm backend npx prisma migrate deploy
"
log_ok "Migrations applied"

# ---------------------------------------------------------------------------
# Step 5: Build and start containers
# ---------------------------------------------------------------------------
log_info "🏗️  Building and starting containers..."
# Save current image IDs for rollback
remote_exec "
  cd ${PROJECT_DIR}
  docker compose images -q > /tmp/deploy_previous_images.txt 2>/dev/null || true
"

remote_exec "cd ${PROJECT_DIR} && docker compose up -d --build --remove-orphans"
log_ok "Containers started"

# ---------------------------------------------------------------------------
# Step 6: Health check
# ---------------------------------------------------------------------------
log_info "🏥 Running health checks (max ${MAX_HEALTH_WAIT}s)..."

ELAPSED=0
HEALTHY=false

while [ $ELAPSED -lt $MAX_HEALTH_WAIT ]; do
  HTTP_STATUS=$(remote_exec "curl -s -o /dev/null -w '%{http_code}' ${HEALTH_URL}" 2>/dev/null || echo "000")
  
  if [ "$HTTP_STATUS" = "200" ]; then
    HEALTHY=true
    break
  fi
  
  log_warn "Health check returned ${HTTP_STATUS}, retrying in ${HEALTH_INTERVAL}s... (${ELAPSED}/${MAX_HEALTH_WAIT}s)"
  sleep $HEALTH_INTERVAL
  ELAPSED=$((ELAPSED + HEALTH_INTERVAL))
done

if [ "$HEALTHY" = true ]; then
  log_ok "✅ Health check passed! Application is running."
  
  # Print health response for verification
  log_info "Health response:"
  remote_exec "curl -s ${HEALTH_URL} | python3 -m json.tool 2>/dev/null || curl -s ${HEALTH_URL}"
  
  echo ""
  log_ok "🎉 Deployment completed successfully!"
  exit 0
else
  log_error "❌ Health check failed after ${MAX_HEALTH_WAIT}s!"
  log_warn "Initiating rollback..."
  
  # -------------------------------------------------------------------------
  # Rollback
  # -------------------------------------------------------------------------
  log_info "🔙 Rolling back to previous version..."
  
  remote_exec "
    cd ${PROJECT_DIR}
    
    # Stop current containers
    docker compose down
    
    # Restore from the previous git state
    git checkout HEAD~1
    
    # Restart with previous code
    docker compose up -d --build
    
    echo 'Rollback initiated. Waiting for containers...'
    sleep 10
  "
  
  # Check if rollback is healthy
  ROLLBACK_STATUS=$(remote_exec "curl -s -o /dev/null -w '%{http_code}' ${HEALTH_URL}" 2>/dev/null || echo "000")
  
  if [ "$ROLLBACK_STATUS" = "200" ]; then
    log_warn "Rollback successful — running on previous version."
    log_error "Please investigate the failed deployment and fix before retrying."
  else
    log_error "Rollback also failed! Manual intervention required."
    log_error "Check container logs: ssh ${VPS_USER}@${VPS_HOST} 'cd ${PROJECT_DIR} && docker compose logs --tail=100'"
  fi
  
  exit 1
fi
