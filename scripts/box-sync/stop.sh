#!/usr/bin/env bash
D=/workspace/aisitebijia-sync
if [ -f "$D/loop.pid" ] && grep -q loop.sh "/proc/$(cat "$D/loop.pid")/cmdline" 2>/dev/null; then kill "$(cat "$D/loop.pid")" && echo stopped; else echo "not running"; fi
rm -f "$D/loop.pid"
