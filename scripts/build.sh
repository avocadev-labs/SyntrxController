#!/bin/sh
# Builds the syntrx-midi helper into device/bin (swiftc directly: SwiftPM is broken on this CLT install).
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/device/bin"
swiftc -O -warnings-as-errors "$ROOT"/helper/Sources/*.swift -o "$ROOT/device/bin/syntrx-midi"
codesign -s - --force "$ROOT/device/bin/syntrx-midi" >/dev/null 2>&1
echo "built device/bin/syntrx-midi"
