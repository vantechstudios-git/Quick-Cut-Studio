# Quick Cut Studio — Windows-Installer & Desktop-Build (Tauri v2)

Dieses Verzeichnis enthält das schlanke **Tauri v2 (Rust)**-Desktop-Gerüst für **Vantech Studios Quick Cut Studio** inklusive eigener **frameless Titelleiste** im kompakten Dark-Design (ohne Windows-Standardrahmen) und gebündelter Sidecar-Binaries.

## Ein-Klick-Build für Windows
Starte im Projekt-Hauptordner einfach:

```bat
build-windows.bat
```

oder in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\build-windows.ps1
```

Das zentrale Skript erledigt automatisch alle Schritte:
1. Prüft und installiert bei Bedarf **Node.js LTS** und **Rust (`rustup`)** über `winget`.
2. Installiert Abhängigkeiten (`npm install`) und baut das Produktions-Frontend (`npm run build`).
3. Bündelt `server.ts` zu einer eigenständigen `resources/server.cjs` (per `esbuild`) und kopiert `dist/` nach `resources/dist/`.
4. Lädt automatisch die statischen Windows-Builds von **FFmpeg & FFprobe** (inkl. `NVENC`, `AMF`, `QSV`, `libx264`, `libx265`, `VP9`, `AV1`, `ProRes`) sowie eine portable **Node.js-Runtime** als Sidecars nach `desktop-tauri/src-tauri/binaries/`.
5. Erstellt das **Vantech Studios QC-App-Icon** (`icon.ico` + PNG-Größen), falls noch nicht vorhanden.
6. Baut den fertigen Windows-Installer (`.exe` NSIS & `.msi`) über Tauri v2 und öffnet den Ausgabeordner:
   `desktop-tauri/src-tauri/target/release/bundle/`

> **Hinweis:** Für den ersten Rust-Build auf einem frischen Windows-PC werden zusätzlich die *Visual Studio C++ Build Tools* (MSVC) und *WebView2* benötigt (Windows 10/11 bringt WebView2 bereits vorinstalliert mit).
