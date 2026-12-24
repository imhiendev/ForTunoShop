#!/usr/bin/env bash
# c:\Users\ADMIN\Downloads\ForTunoShop\scripts\build-macos.sh
# Language: Bash | Runtime: macOS (Xcode CLT + Rust + Node 20+) | Target: Universal macOS .dmg + .zip
set -euo pipefail

cd "$(dirname "$0")/.."

echo "==> [1/4] Checking Rust macOS targets (Apple Silicon + Intel)..."
rustup target add aarch64-apple-darwin x86_64-apple-darwin

echo "==> [2/4] Installing npm dependencies..."
npm ci

echo "==> [3/4] Running Rust tests & building Universal macOS .dmg..."
cargo test --manifest-path src-tauri/Cargo.toml
npx tauri build --target universal-apple-darwin --bundles dmg,app

echo "==> [4/4] Packaging TunoShop-Sniper-macOS-Universal.zip..."
rm -rf release-macos TunoShop-Sniper-macOS-Universal.zip
mkdir -p release-macos/TunoShop-Sniper-macOS
DMG_FILE="$(ls src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg | head -n 1)"
cp "$DMG_FILE" "release-macos/TunoShop-Sniper-macOS/TunoShop-Sniper-Universal.dmg"
cp scripts/README-MACOS.txt "release-macos/TunoShop-Sniper-macOS/README-MACOS.txt"

(cd release-macos && zip -r ../TunoShop-Sniper-macOS-Universal.zip TunoShop-Sniper-macOS)
rm -rf release-macos
ls -lh TunoShop-Sniper-macOS-Universal.zip
