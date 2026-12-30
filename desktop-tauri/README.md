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

## Ein-Klick-Build für MX Linux / Debian (`.deb` & `.AppImage`)
Auf MX Linux (Debian-Basis) im Projekt-Hauptordner ausführen:

```bash
chmod +x build-linux.sh
./build-linux.sh
```

Optionale Flags: `--deb-only`, `--appimage-only`, `--skip-deps`.

Das Skript nutzt `desktop-tauri/src-tauri/tauri.linux.conf.json`, wodurch das `.deb`-Paket **System-`ffmpeg` und System-`nodejs`** verwendet (keine `/usr/bin`-Paketkonflikte und deutlich kleinerer Installer). Vorausgesetzt wird Node.js **>= 18** (20/22 LTS empfohlen).

Installation des fertigen Pakets:

```bash
sudo apt install ./desktop-tauri/src-tauri/target/release/bundle/deb/*.deb
```

### Linux-Pakete (`.deb` & `.flatpak`) nur von Windows aus bauen
Tauri (WebKit2GTK) und `flatpak-builder` lassen sich nicht direkt auf Windows cross-compilen. Zwei einfache Wege ohne eigenen Linux-PC:

1. **GitHub Actions (empfohlen, kostenlos):** Repo auf GitHub pushen → Tab **Actions** → **Build Linux (.deb & .flatpak)** → **Run workflow**. Der Workflow (`.github/workflows/build-linux.yml`) baut das `.deb` nativ auf **Debian Bookworm** (passend für **MX Linux 23**) sowie ein eigenständiges **`.flatpak`-Bundle** (inkl. Node.js, FFmpeg & FFprobe) zum Download als Artifact.
2. **Lokal per WSL2:** Debian in WSL2 installieren (`wsl --install -d Debian`) und im Projektordner `./build-linux.sh --deb-only` ausführen.

Installation des Flatpak-Bundles auf MX Linux / anderen Distros:

```bash
flatpak install --user ./QuickCutStudio-x86_64.flatpak
flatpak run com.vantech.quickcut
```


