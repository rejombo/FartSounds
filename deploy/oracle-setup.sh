#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "  FartSounds — Oracle Free VPS Setup"
echo "=========================================="

# 1. Install Docker + Compose plugin if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "[1/5] Installing Docker..."
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker "$USER" || true
else
  echo "[1/5] Docker already installed."
fi

# 2. Open firewall ports 80/443 (Ubuntu Oracle Cloud images often block them in iptables)
echo "[2/5] Opening ports 80 and 443..."
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 80/tcp || true
  sudo ufw allow 443/tcp || true
  sudo ufw allow 443/udp || true
fi
if command -v iptables >/dev/null 2>&1; then
  sudo iptables -C INPUT -p tcp --dport 80 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport 80 -j ACCEPT || true
  sudo iptables -C INPUT -p tcp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport 443 -j ACCEPT || true
fi

# 3. Determine domain (auto-fallback to <PUBLIC_IP>.sslip.io for zero-DNS instant HTTPS)
DOMAIN_INPUT="${1:-}"
if [ -z "$DOMAIN_INPUT" ]; then
  PUBLIC_IP="$(curl -fsSL https://api.ipify.org || hostname -I | awk '{print $1}')"
  DOMAIN_INPUT="${PUBLIC_IP}.sslip.io"
  echo "[3/5] No custom domain passed — using instant HTTPS domain: ${DOMAIN_INPUT}"
else
  echo "[3/5] Using custom domain: ${DOMAIN_INPUT}"
fi

# 4. Generate .env if missing
if [ ! -f .env ]; then
  echo "[4/5] Generating .env with secure random secrets..."
  JWT_SECRET="$(openssl rand -base64 48 | tr -d '\n/+=')"
  PG_PASS="$(openssl rand -hex 18)"
  cat > .env <<EOF
APP_NAME=FartSounds
ENV=production
DEBUG=false
DOMAIN=${DOMAIN_INPUT}
JWT_SECRET=${JWT_SECRET}
INVITE_CODE=FARTSOUNDS
POSTGRES_PASSWORD=${PG_PASS}
REDIS_URL=redis://redis:6379/0
USE_ARQ_WORKER=true
STORAGE_BACKEND=local
STORAGE_PATH=/storage
USE_X_ACCEL_REDIRECT=true
X_ACCEL_PREFIX=/_protected_audio
AUDIO_FORMAT=m4a
AUDIO_BITRATE=160k
FFMPEG_LOUDNORM=false
CORS_ORIGINS=https://${DOMAIN_INPUT}
EOF
else
  echo "[4/5] Existing .env found — keeping it."
  grep -q "^DOMAIN=" .env || echo "DOMAIN=${DOMAIN_INPUT}" >> .env
fi

# 5. Build & launch with Caddy automatic HTTPS
echo "[5/5] Building and starting FartSounds stack..."
sudo docker compose -f docker-compose.yml -f deploy/docker-compose.oracle.yml up --build -d

echo ""
echo "=========================================="
echo "  FartSounds is LIVE!"
echo "  URL:         https://${DOMAIN_INPUT}"
echo "  Invite code: $(grep '^INVITE_CODE=' .env | cut -d= -f2)"
echo "=========================================="
echo "Note: Also open TCP ports 80 & 443 in Oracle Cloud Console -> VCN -> Security List."
