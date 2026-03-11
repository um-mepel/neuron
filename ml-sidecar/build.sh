#!/bin/bash
# Build the ML sidecar as a standalone binary using PyInstaller.
# The output binary is placed in src-tauri/binaries/ with the correct
# platform-specific naming that Tauri expects.

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"

# Detect platform triple
ARCH=$(uname -m)
OS=$(uname -s | tr '[:upper:]' '[:lower:]')

case "$OS" in
    darwin)
        case "$ARCH" in
            arm64) TRIPLE="aarch64-apple-darwin" ;;
            x86_64) TRIPLE="x86_64-apple-darwin" ;;
        esac
        ;;
    linux)
        case "$ARCH" in
            aarch64) TRIPLE="aarch64-unknown-linux-gnu" ;;
            x86_64) TRIPLE="x86_64-unknown-linux-gnu" ;;
        esac
        ;;
esac

if [ -z "$TRIPLE" ]; then
    echo "Unsupported platform: $OS $ARCH"
    exit 1
fi

echo "Building ML sidecar for $TRIPLE..."

cd "$SCRIPT_DIR"

pip install -e ".[build]" 2>/dev/null || pip install pyinstaller

pyinstaller \
    --onefile \
    --name "ml-sidecar-$TRIPLE" \
    --distpath "$PROJECT_ROOT/src-tauri/binaries" \
    --clean \
    --noconfirm \
    main.py

echo "Built: src-tauri/binaries/ml-sidecar-$TRIPLE"
echo "Don't forget to update tauri.conf.json externalBin to include 'binaries/ml-sidecar'"
