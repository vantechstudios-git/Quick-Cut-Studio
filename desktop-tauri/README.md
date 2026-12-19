# Quick Cut Studio — Desktop-Build (Tauri v2)

Dieses Verzeichnis enthält das schlanke **Tauri v2 (Rust)**-Desktop-Gerüst für Vantech Quick Cut Studio.
Es nutzt den nativen System-WebView (WebView2 unter Windows, WebKit unter macOS/Linux) statt eines gebündelten Chromium-Browsers — typischerweise **unter 100 MB RAM** und **blitzschneller Start**.

## Voraussetzungen auf dem PC
1. **Rust** (`https://rustup.rs`)
2. **Node.js 20+**
3. **FFmpeg & FFprobe** (als Sidecar-Binaries für Hardware-Encoder `NVENC` / `AMF` / `QSV` / `VideoToolbox`)

## Sidecar-Binaries ablegen
Platziere die plattformspezifischen Binaries in `desktop-tauri/src-tauri/binaries/`:
- Windows: `ffmpeg-x86_64-pc-windows-msvc.exe` und `ffprobe-x86_64-pc-windows-msvc.exe`
- macOS (Apple Silicon): `ffmpeg-aarch64-apple-darwin` und `ffprobe-aarch64-apple-darwin`
- Linux: `ffmpeg-x86_64-unknown-linux-gnu` und `ffprobe-x86_64-unknown-linux-gnu`

## Desktop-App bauen
```bash
# 1. Web-Frontend produktiv bauen (im Projekt-Hauptordner)
npm install
npm run build

# 2. Tauri CLI installieren (einmalig)
cargo install tauri-cli --version "^2"

# 3. Release-Binary / Installer erstellen
cd desktop-tauri
cargo tauri build
```

Hinweis für Windows: Für `main.rs` kann `server.ts` vorab mit `esbuild`/`tsx` nach `server.mjs` kompiliert werden (`node server.mjs`), damit im fertigen Release kein TypeScript-Loader nötig ist.

## Enthaltene Performance-Features in Quick Cut Studio
- **WebGL2-GPU-Shader-Compositor:** Farbfilter, Vignette und Übergänge laufen direkt auf der GPU (mit automatischem Canvas2D-Fallback).
- **720p All-Intra Proxy-Cache:** Per Klick auf *All-I Proxy* (oder automatisch beim Import in den Einstellungen) erzeugt FFmpeg eine `-g 1` MP4-Kopie mit HTTP-Range-Seeking für verzögerungsfreies Scrubbing.
- **Timeline Viewport-Culling:** Offscreen-Clips, Pop-ups, Untertitel und Skalen-Ticks außerhalb des sichtbaren Scrollbereichs werden ausgeblendet; Wellenformen werden gecacht.
- **Lean Release-Profil:** `opt-level = "s"`, LTO, Strip und `panic = "abort"` halten die `.exe` / `.AppImage` / `.dmg` minimal.
