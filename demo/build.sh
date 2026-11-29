set -e
cd /home/claude/bolokhata/mobile && rm -rf /tmp/bk-demo-web && EXPO_OFFLINE=1 CI=1 EXPO_PUBLIC_DEMO=1 EXPO_PUBLIC_API_URL=https://demo.bolokhata.app timeout 500 npx expo export --platform web --output-dir /tmp/bk-demo-web > /tmp/exp.log 2>&1 || (tail -20 /tmp/exp.log; exit 1)
cd ../demo && npx esbuild src/main.js --bundle --format=iife --platform=browser --target=es2020 --minify \
  --alias:better-sqlite3=./src/shims/better-sqlite3.js --alias:node:crypto=./src/shims/crypto.js \
  --alias:node:fs=./src/shims/empty.js --alias:node:path=./src/shims/empty.js --alias:node:child_process=./src/shims/empty.js \
  --alias:ffmpeg-static=./src/shims/empty.js --alias:node-cron=./src/shims/empty.js --alias:dotenv/config=./src/shims/empty.js \
  --alias:fs=./src/shims/empty.js --alias:path=./src/shims/empty.js --alias:crypto=./src/shims/crypto.js \
  --inject:./src/shims/buffer.js --define:process.env='{"NODE_ENV":"production"}' --outfile=dist/backend.js --log-level=warning
python3 build-html.py
