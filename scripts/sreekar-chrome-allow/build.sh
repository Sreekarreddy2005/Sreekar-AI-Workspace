#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "Building sreekar-chrome-allow..."
swiftc -O main.swift -o sreekar-chrome-allow
echo "Built: $SCRIPT_DIR/sreekar-chrome-allow"
