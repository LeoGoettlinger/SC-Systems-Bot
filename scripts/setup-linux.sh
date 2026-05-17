#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "=== SC-Systems Bot Setup (Linux) ==="
if ! command -v node >/dev/null; then
  echo "Install Node.js 20+ first: https://nodejs.org"
  exit 1
fi
npm install
if [ ! -f .env ]; then cp .env.example .env; echo "Created .env – add DISCORD_TOKEN"; fi
mkdir -p logs data servers
node scripts/first-run-check.js
cat > start.sh <<'EOF'
#!/bin/bash
cd "$(dirname "$0")"
node src/index.js >> logs/stdout.log 2>&1
EOF
chmod +x start.sh
echo ""
echo "Optional autostart with pm2:"
echo "  npm i -g pm2 && pm2 start src/index.js --name sc-systems-bot"
echo ""
echo "Start now: npm start"
