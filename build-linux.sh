#!/usr/bin/env bash
set -euo pipefail

# Quick Cut Studio (Vantech Studios) - MX Linux / Debian Build-Skript (Tauri v2)
# Baut ein natives .deb-Paket (nutzt System-ffmpeg & -nodejs -> klein & ohne /usr/bin-Konflikte)
# sowie ein portables .AppImage.
#
# Optionen:
#   --skip-deps       Ueberspringt die automatische apt-Installation
#   --deb-only        Baut nur das .deb-Paket
#   --appimage-only   Baut nur das .AppImage

SKIP_DEPS=0
BUNDLES="deb,appimage"

for arg in "$@"; do
  case "$arg" in
    --skip-deps) SKIP_DEPS=1 ;;
    --deb-only) BUNDLES="deb" ;;
    --appimage-only) BUNDLES="appimage" ;;
    -h|--help)
      sed -n '4,11p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unbekannte Option: $arg" >&2
      exit 1
      ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TAURI_DIR="$ROOT_DIR/desktop-tauri"
SRC_TAURI_DIR="$TAURI_DIR/src-tauri"
RESOURCES_DIR="$SRC_TAURI_DIR/resources"
ICONS_DIR="$SRC_TAURI_DIR/icons"
LINUX_CONFIG="$SRC_TAURI_DIR/tauri.linux.conf.json"

step() {
  printf "\n\033[1;35m[%s] %s\033[0m\n" "$1" "$2"
}
info() {
  printf "    -> %s\n" "$1"
}
ok() {
  printf "    \033[0;32mOK:\033[0m %s\n" "$1"
}

echo "========================================================="
echo "  Vantech Studios Quick Cut Studio - MX Linux / Debian"
echo "========================================================="

mkdir -p "$RESOURCES_DIR" "$ICONS_DIR"

# 1. Systempakete (Debian / MX Linux)
step "1/5" "Systemabhaengigkeiten pruefen (WebKit2GTK, GTK3, FFmpeg, Node.js)"
if [[ "$SKIP_DEPS" -eq 0 ]]; then
  if command -v apt-get >/dev/null 2>&1; then
    APT_PKGS=(
      build-essential
      curl
      wget
      file
      pkg-config
      libssl-dev
      libgtk-3-dev
      libglib2.0-dev
      libayatana-appindicator3-dev
      librsvg2-dev
      librsvg2-bin
      libwebkit2gtk-4.1-dev
      libjavascriptcoregtk-4.1-dev
      libsoup-3.0-dev
      patchelf
      ffmpeg
    )
    info "Installiere benoetigte apt-Pakete (erfordert sudo)..."
    sudo apt-get update
    sudo apt-get install -y "${APT_PKGS[@]}"
    ok "apt-Pakete bereit."
  else
    info "Hinweis: apt-get nicht gefunden – bitte stelle alle Tauri-/FFmpeg-Abhaengigkeiten manuell sicher."
  fi
else
  info "Uebersprungen (--skip-deps)."
fi

# Node.js >= 18 pruefen (MX Linux 23 liefert teils aelteres Node in Debian Bookworm)
if ! command -v node >/dev/null 2>&1; then
  echo "FEHLER: Node.js wurde nicht gefunden. Bitte installiere Node.js LTS (>= 18), z.B. via NodeSource oder nvm." >&2
  exit 1
fi
NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "$NODE_MAJOR" -lt 18 ]]; then
  echo "FEHLER: Node.js $NODE_MAJOR gefunden, benoetigt wird mindestens Node.js 18 (besser 20/22 LTS)." >&2
  exit 1
fi
ok "Node.js $(node -v) gefunden."

# Rust (rustup) pruefen / installieren
if [[ -f "$HOME/.cargo/env" ]]; then
  # shellcheck disable=SC1090
  source "$HOME/.cargo/env"
fi
if ! command -v cargo >/dev/null 2>&1; then
  info "Rust (rustup) fehlt – installiere automatisch..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  # shellcheck disable=SC1090
  source "$HOME/.cargo/env"
fi
ok "Rust $(rustc --version) bereit."

# 2. Frontend installieren & bauen
step "2/5" "Frontend-Abhaengigkeiten installieren & Produktions-Build erstellen"
cd "$ROOT_DIR"
npm install --no-audit --no-fund
npm run build
ok "Frontend nach dist/ gebaut."

# 3. Frontend + server.ts in Tauri-Ressourcen buendeln
step "3/5" "Backend (server.ts) buendeln und dist/ als Ressource verpacken"
rm -rf "$RESOURCES_DIR/dist"
cp -r "$ROOT_DIR/dist" "$RESOURCES_DIR/dist"
npx --yes esbuild server.ts \
  --bundle \
  --platform=node \
  --format=cjs \
  --outfile="$RESOURCES_DIR/server.cjs" \
  --external:vite
ok "resources/server.cjs & resources/dist/ bereit."

# 4. App-Icons erzeugen (falls icons/128x128.png fehlt)
step "4/5" "Vantech Studios QC App-Icons pruefen / erzeugen"
if [[ ! -f "$ICONS_DIR/128x128.png" || ! -f "$ICONS_DIR/icon.ico" ]]; then
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT
  SVG_FILE="$TMP_DIR/qc-icon.svg"
  PNG_FILE="$TMP_DIR/qc-icon-512.png"
  cat > "$SVG_FILE" <<'EOF'
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1d1d29"/>
      <stop offset="100%" stop-color="#0b0b10"/>
    </linearGradient>
  </defs>
  <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#bg)" stroke="rgba(255,255,255,0.15)" stroke-width="3"/>
  <text x="256" y="295" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="184" fill="#f4f4f8">QC</text>
  <circle cx="404" cy="116" r="46" fill="#f43f5e" fill-opacity="0.34"/>
  <circle cx="404" cy="116" r="28" fill="#f43f5e"/>
</svg>
EOF
  if command -v rsvg-convert >/dev/null 2>&1; then
    rsvg-convert -w 512 -h 512 "$SVG_FILE" -o "$PNG_FILE"
  elif command -v convert >/dev/null 2>&1; then
    convert -background none -resize 512x512 "$SVG_FILE" "$PNG_FILE"
  else
    echo "FEHLER: Weder rsvg-convert noch ImageMagick gefunden, um das App-Icon zu erzeugen." >&2
    exit 1
  fi
  cd "$TAURI_DIR"
  npx --yes @tauri-apps/cli@2 icon "$PNG_FILE" --output "$ICONS_DIR"
  ok "Icon-Set erstellt."
else
  ok "Icon-Set bereits vorhanden."
fi

# 5. Linux-Pakete bauen (.deb / .AppImage)
step "5/5" "MX Linux / Debian Paket bauen ($BUNDLES)"
cd "$TAURI_DIR"
export NO_STRIP="${NO_STRIP:-true}"
if [[ ! -e /dev/fuse ]]; then
  export APPIMAGE_EXTRACT_AND_RUN=1
fi

npx --yes @tauri-apps/cli@2 build \
  --config "$LINUX_CONFIG" \
  --bundles "$BUNDLES"

BUNDLE_DIR="$SRC_TAURI_DIR/target/release/bundle"
echo ""
echo "========================================================="
echo "  FERTIG! Linux-Pakete wurden erstellt:"
echo "========================================================="
if [[ -d "$BUNDLE_DIR" ]]; then
  find "$BUNDLE_DIR" -maxdepth 3 -type f \( -name '*.deb' -o -name '*.AppImage' \) -exec ls -lh {} +
else
  echo "  Ausgabeordner: $BUNDLE_DIR"
fi
echo ""
echo "Installation (.deb) auf MX Linux:"
echo "  sudo apt install ./desktop-tauri/src-tauri/target/release/bundle/deb/*.deb"
echo ""
echo "Tipp bei leerem Fenster unter bestimmten GPU-Treibern (Xfce/Mesa/Nvidia):"
echo "  WEBKIT_DISABLE_DMABUF_RENDERER=1 vantech-quick-cut"
