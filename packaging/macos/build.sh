#!/bin/bash
set -euo pipefail
[[ "$(uname -s)" == Darwin ]] || { echo "Build on macOS with Xcode Command Line Tools." >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
out="${1:-"$root/dist"}"
mkdir -p "$out"
version=1.1.0
version_flag="-X github.com/PaperCutSoftware/cups-web-interface/internal/version.Version=$version"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
app="$stage/payload/CUPS Web UI.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
# Build the web UI into the server from this checkout.
(cd "$root/web" && npm ci && npm run build)
binary="$app/Contents/MacOS/cups-webui"
for arch in arm64 amd64; do
  (cd "$root" && CGO_ENABLED=0 GOOS=darwin GOARCH="$arch" \
    go build -trimpath -ldflags="-s -w $version_flag" -o "$stage/server-$arch" ./cmd/cups-webui)
done
/usr/bin/lipo -create "$stage/server-arm64" "$stage/server-amd64" -output "$binary"
chmod 0755 "$binary"
cp "$root/LICENSE" "$root/THIRD_PARTY_NOTICES.md" "$here/AppIcon.icns" "$app/Contents/Resources/"
cp "$here/Info.plist" "$app/Contents/"
/usr/bin/plutil -lint "$app/Contents/Info.plist"
for arch in arm64 x86_64; do
  /usr/bin/xcrun clang -target "$arch-apple-macos14.0" -O2 -fblocks \
    "$here/Launcher.c" -o "$stage/launcher-$arch"
done
/usr/bin/lipo -create "$stage/launcher-arm64" "$stage/launcher-x86_64" \
  -output "$app/Contents/MacOS/CUPSWebUILauncher"
/usr/bin/codesign --force --sign - "$binary"
/usr/bin/codesign --force --sign - "$app"
# Build a distinct on-demand app for running directly from USB.
portable="$stage/portable/CUPS Web UI Portable.app"
mkdir -p "$stage/portable"
ditto "$app" "$portable"
# Build only the field-service frontend into a separate universal binary.
(cd "$root/web" && npm run build:portable)
for arch in arm64 amd64; do
  (cd "$root" && CGO_ENABLED=0 GOOS=darwin GOARCH="$arch" \
    go build -tags portable -trimpath -ldflags="-s -w $version_flag" -o "$stage/portable-server-$arch" ./cmd/cups-webui)
done
/usr/bin/lipo -create "$stage/portable-server-arm64" "$stage/portable-server-amd64" -output "$portable/Contents/MacOS/cups-webui"
chmod 0755 "$portable/Contents/MacOS/cups-webui"
/usr/bin/codesign --force --sign - "$portable/Contents/MacOS/cups-webui"
cp "$here/PortableIcon.icns" "$portable/Contents/Resources/AppIcon.icns"
for arch in arm64 x86_64; do
  /usr/bin/xcrun clang -target "$arch-apple-macos14.0" -O2 -fblocks \
    -DPORTABLE_PRESETS=1 '-DAPP_DISPLAY_NAME="CUPS Web UI Portable"' "$here/Launcher.c" -o "$stage/portable-$arch"
done
/usr/bin/lipo -create "$stage/portable-arm64" "$stage/portable-x86_64" \
  -output "$portable/Contents/MacOS/CUPSWebUILauncher"
/usr/bin/plutil -replace CFBundleIdentifier -string app.bytedev.cups-webui.portable "$portable/Contents/Info.plist"
/usr/bin/plutil -replace CFBundleName -string "CUPS Web UI Portable" "$portable/Contents/Info.plist"
/usr/bin/plutil -replace CFBundleDisplayName -string "CUPS Web UI Portable" "$portable/Contents/Info.plist"
# Explicitly opt in to the system's native Aqua/Dark Aqua appearance.
/usr/bin/plutil -insert NSRequiresAquaSystemAppearance -bool false "$portable/Contents/Info.plist"
/usr/bin/codesign --force --sign - "$portable"
/usr/bin/codesign --verify --deep --strict "$portable"
/usr/bin/codesign --verify --deep --strict "$app"
# The bundled server and native bundle must report the same release.
test "$("$app/Contents/MacOS/cups-webui" --version)" = "cups-webui $version"
test "$("$portable/Contents/MacOS/cups-webui" --version)" = "cups-webui $version"
zip="$out/CUPS-Web-UI-$version-Portable-Unsigned.zip"
cp "$here/START-HERE.txt" "$stage/portable/START-HERE.txt"
cp "$root/docs/portable/CUPS-Portable-Quick-Guide.pdf" "$stage/portable/CUPS-Portable-Quick-Guide.pdf"
/usr/bin/ditto -c -k --sequesterRsrc "$stage/portable" "$zip"
pkg="$out/CUPS-Web-UI-$version-Release-Unsigned.pkg"
# One interactive launch, never a login agent or elevated server.
mkdir -p "$stage/scripts"
cp "$here/postinstall" "$stage/scripts/"
chmod 0755 "$stage/scripts/postinstall"
/usr/bin/pkgbuild --root "$stage/payload" --scripts "$stage/scripts" --install-location /Applications \
  --identifier app.bytedev.cups-webui.field-test --version "$version" "$pkg"
/usr/sbin/pkgutil --payload-files "$pkg"
(cd "$out" && /usr/bin/shasum -a 256 "$(basename "$pkg")" "$(basename "$zip")" > SHA256SUMS.txt)
printf '\nBuilt: %s\n' "$pkg" "$zip"
