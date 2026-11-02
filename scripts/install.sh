#!/bin/sh
# Builds everything and installs the device into Live's User Library (Max MIDI Effect folder).
# Override the User Library location with LIVE_USER_LIBRARY=/path/to/User\ Library.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LIB="${LIVE_USER_LIBRARY:-$HOME/Music/Music Production/Samples/User Library}"
DEST="$LIB/Presets/MIDI Effects/Max MIDI Effect/SYNTRX II Controller"
"$ROOT/scripts/build.sh" >/dev/null
(cd "$ROOT/device" && python3 build_device.py >/dev/null)
mkdir -p "$DEST/lib" "$DEST/bin"
cp "$ROOT/device/SYNTRX II Controller.amxd" "$ROOT/device/syntrx_node.js" "$ROOT/device/syntrx_joystick.js" "$ROOT/device/syntrx_sync.js" "$ROOT/device/syntrx_keys.js" "$ROOT/device/syntrx_link.js" "$ROOT/device/syntrx_strip.js" "$DEST/"
cp "$ROOT"/device/lib/*.js "$DEST/lib/"
cp "$ROOT/device/bin/syntrx-midi" "$DEST/bin/"
echo "installed: $DEST"
