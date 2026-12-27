#!/bin/sh
cd "$(dirname "$0")" || exit 1
[ -d .git ] && git pull --ff-only -q 2>/dev/null
exec python3 collabrix.py
