#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/worldcup}"
ZIP_FILE="${ZIP_FILE:-$APP_DIR/worldcup-deploy.zip}"

cd "$APP_DIR"

if [ ! -f "$ZIP_FILE" ]; then
  echo "Cannot find $ZIP_FILE"
  exit 1
fi

unzip -o "$ZIP_FILE" -d "$APP_DIR"

node --check app.js
node --check server.js

if command -v pm2 >/dev/null 2>&1; then
  if pm2 describe worldcup >/dev/null 2>&1; then
    pm2 restart worldcup
  else
    pm2 start server.js --name worldcup
  fi
  pm2 save
else
  echo "pm2 not found. Run: npm start"
fi

echo "Deployed worldcup app."
