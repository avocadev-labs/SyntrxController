#!/bin/sh
# Full check: syntax/lint (warnings are errors), helper build, unit + virtual-port integration tests, Node tests,
# patcher generation + structural tests. Quiet on success; prints failures.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p build
./scripts/build.sh >/dev/null
swiftc -warnings-as-errors $(ls helper/Sources/*.swift | grep -v main.swift) tests/helper/main.swift -o build/helper-tests
./build/helper-tests
swiftc -O -warnings-as-errors tests/integration/main.swift helper/Sources/MidiMessage.swift helper/Sources/Config.swift -o build/virtual-port-test
./build/virtual-port-test device/bin/syntrx-midi
for f in device/syntrx_node.js device/syntrx_joystick.js device/syntrx_sync.js device/syntrx_keys.js device/syntrx_link.js device/syntrx_strip.js device/lib/*.js tests/node/*.js; do node --check "$f"; done
node --test tests/node/*.test.js 2>&1 | grep -E "^ℹ (pass|fail)|✖" | sed 's/^/node: /'
node --test tests/node/*.test.js >/dev/null 2>&1
python3 -W error -m py_compile device/build_device.py tests/device/test_patcher.py
(cd device && python3 build_device.py >/dev/null)
python3 tests/device/test_patcher.py 2>&1 | tail -1 | sed 's/^/patcher: /'
python3 tests/device/test_patcher.py >/dev/null 2>&1
echo "all checks passed"
