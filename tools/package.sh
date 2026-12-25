#!/usr/bin/env bash
# Put the release files, module.json and the zip, in dist/.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
stage=$(mktemp -d)
cp -r module/. LICENSE.txt "$stage"
cp module/module.json dist/module.json
(cd "$stage" && zip -qr module.zip . -x '*/LOCK' '*/LOG' '*/LOG.old')
mv "$stage/module.zip" dist/fist-dossier-generator.zip
