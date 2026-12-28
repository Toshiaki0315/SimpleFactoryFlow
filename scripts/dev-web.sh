#!/bin/bash
# Web 版を作り、ブラウザで開く。もう動いていれば、2つ目は起動せずに、そのページを開く。
set -euo pipefail
cd "$(dirname "$0")/.."

# 番号は vite.config.ts と合わせる
readonly PAGE=http://localhost:1421/

npm run prepare:web
running=$(curl --silent --fail --max-time 5 "$PAGE" || true)
if [[ $running == *"<title>Simple Factory Flow</title>"* ]]; then
  echo "もう動いています。ブラウザで $PAGE を開きます"
  open "$PAGE"
else
  npx vite --mode web --open
fi
