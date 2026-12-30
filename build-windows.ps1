#requires -Version 5.1
<#
  Quick Cut Studio (Vantech Studios) - Zentrales Windows-Installer-Build-Skript
  Holt automatisch alle benoetigten Abhaengigkeiten (Node.js, Rust, FFmpeg, FFprobe,
  portable Node-Runtime, App-Icons), buendelt Frontend + Backend und baut den
  fertigen Windows-Installer (.exe NSIS & .msi) mit eigener frameless Titelleiste.
#>

param(
  [switch]$SkipOpenFolder,
  [switch]$ForceRedownload,
  [switch]$ExeOnly
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RootDir      = Split-Path -Parent $MyInvocation.MyCommand.Path
$TauriDir     = Join-Path $RootDir 'desktop-tauri'
$SrcTauriDir  = Join-Path $TauriDir 'src-tauri'
$BinariesDir  = Join-Path $SrcTauriDir 'binaries'
$ResourcesDir = Join-Path $SrcTauriDir 'resources'
$IconsDir     = Join-Path $SrcTauriDir 'icons'
$TempDir      = Join-Path $env:TEMP ('quickcut-build-' + [guid]::NewGuid().ToString('N').Substring(0, 8))

function Write-Step([string]$Index, [string]$Text) {
  Write-Host ""
  Write-Host "[$Index] $Text" -ForegroundColor Magenta
}

function Write-Info([string]$Text) {
  Write-Host "    -> $Text" -ForegroundColor Gray
}

function Write-Ok([string]$Text) {
  Write-Host "    OK: $Text" -ForegroundColor Green
}

function Refresh-EnvPath {
  $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath    = [Environment]::GetEnvironmentVariable('Path', 'User')
  $cargoBin    = Join-Path $env:USERPROFILE '.cargo\bin'
  $env:Path    = "$cargoBin;$env:Path;$machinePath;$userPath"
}

function Ensure-Command([string]$CmdName, [string]$WingetId, [string]$Label) {
  Refresh-EnvPath
  if (Get-Command $CmdName -ErrorAction SilentlyContinue) {
    Write-Ok "$Label ist bereits installiert."
    return
  }

  if (-not (Get-Command 'winget' -ErrorAction SilentlyContinue)) {
    throw "$Label wurde nicht gefunden und 'winget' ist nicht verfuegbar. Bitte installiere $Label manuell und starte das Skript erneut."
  }

  Write-Info "$Label fehlt - wird ueber winget installiert ($WingetId)..."
  & winget install -e --id $WingetId --accept-source-agreements --accept-package-agreements
  if ($LASTEXITCODE -ne 0) {
    throw "Installation von $Label fehlgeschlagen (Exit-Code $LASTEXITCODE)."
  }

  Refresh-EnvPath
  if (-not (Get-Command $CmdName -ErrorAction SilentlyContinue)) {
    throw "$Label wurde installiert, ist aber noch nicht im PATH. Bitte schliesse dieses Fenster und starte build-windows.bat erneut."
  }
  Write-Ok "$Label installiert."
}

function Download-File([string]$Url, [string]$Destination) {
  Write-Info "Lade herunter: $Url"
  Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing
  if (-not (Test-Path $Destination) -or (Get-Item $Destination).Length -lt 1024) {
    throw "Download unvollstaendig oder leer: $Url"
  }
}

function New-VantechIconPng([string]$OutputPath) {
  Add-Type -AssemblyName System.Drawing
  $size = 512
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $g.Clear([System.Drawing.Color]::Transparent)

  # Rounded obsidian tile
  $radius = 112
  $rect = New-Object System.Drawing.Rectangle 16, 16, 480, 480
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $radius * 2
  $path.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
  $path.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
  $path.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
  $path.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
  $path.CloseFigure()

  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point 0, 0),
    (New-Object System.Drawing.Point 512, 512),
    [System.Drawing.Color]::FromArgb(255, 29, 29, 41),
    [System.Drawing.Color]::FromArgb(255, 11, 11, 16)
  )
  $g.FillPath($bgBrush, $path)

  # Subtle top inner highlight
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(38, 255, 255, 255), 3)
  $g.DrawPath($pen, $path)

  # Crisp QC monogram
  $fontFamily = New-Object System.Drawing.FontFamily 'Segoe UI'
  $font = New-Object System.Drawing.Font($fontFamily, 178, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 244, 244, 248))
  $textRect = New-Object System.Drawing.RectangleF 16, 20, 480, 480
  $g.DrawString('QC', $font, $textBrush, $textRect, $sf)

  # Signature Studio-Rose accent dot
  $glowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(88, 244, 63, 94))
  $g.FillEllipse($glowBrush, 358, 70, 92, 92)
  $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 244, 63, 94))
  $g.FillEllipse($dotBrush, 376, 88, 56, 56)

  $bmp.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $dotBrush.Dispose()
  $glowBrush.Dispose()
  $textBrush.Dispose()
  $sf.Dispose()
  $font.Dispose()
  $fontFamily.Dispose()
  $pen.Dispose()
  $bgBrush.Dispose()
  $path.Dispose()
  $g.Dispose()
  $bmp.Dispose()
}

try {
  Write-Host "=========================================================" -ForegroundColor DarkGray
  Write-Host "  Vantech Studios Quick Cut Studio - Windows Installer Build" -ForegroundColor White
  Write-Host "=========================================================" -ForegroundColor DarkGray

  New-Item -ItemType Directory -Force -Path $BinariesDir, $ResourcesDir, $IconsDir, $TempDir | Out-Null

  # 1. Voraussetzungen pruefen / installieren
  Write-Step '1/7' 'Systemvoraussetzungen pruefen (Node.js LTS, Rust, C++ Build Tools)'
  Ensure-Command 'node'   'OpenJS.NodeJS.LTS' 'Node.js LTS'
  Ensure-Command 'rustup' 'Rustlang.Rustup'   'Rust (rustup)'

  $RustTarget = 'x86_64-pc-windows-msvc'
  if (Get-Command 'rustc' -ErrorAction SilentlyContinue) {
    $hostLine = (& rustc -vV) | Where-Object { $_ -match '^host:\s*(.+)$' } | Select-Object -First 1
    if ($hostLine -match '^host:\s*(.+)$') {
      $RustTarget = $Matches[1].Trim()
    }
  }
  Write-Ok "Aktives Rust-Target: $RustTarget"

  if (Get-Command 'rustup' -ErrorAction SilentlyContinue) {
    $targets = (& rustup target list --installed) -join "`n"
    if ($targets -notmatch [regex]::Escape($RustTarget)) {
      Write-Info "Installiere Rust-Target $RustTarget..."
      & rustup target add $RustTarget
    }
  }

  if ($RustTarget -like '*-msvc') {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    $hasMsvc = $false
    if (Test-Path $vswhere) {
      $vcPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
      if ($vcPath) { $hasMsvc = $true }
    }
    if (-not $hasMsvc) {
      Write-Host "    HINWEIS: Visual Studio C++ Build Tools wurden nicht automatisch erkannt." -ForegroundColor Yellow
      Write-Host "    Falls der Rust-Build fehlschlaegt, installiere sie mit:" -ForegroundColor Yellow
      Write-Host "    winget install -e --id Microsoft.VisualStudio.2022.BuildTools --override `"--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended`"" -ForegroundColor DarkYellow
    } else {
      Write-Ok 'Visual Studio C++ Build Tools gefunden.'
    }
  }

  # 2. Frontend installieren & bauen
  Write-Step '2/7' 'Frontend-Abhaengigkeiten installieren & Produktions-Build erstellen'
  Push-Location $RootDir
  try {
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm install fehlgeschlagen.' }

    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build fehlgeschlagen.' }
  } finally {
    Pop-Location
  }
  Write-Ok 'Frontend nach dist/ gebaut.'

  # 3. Frontend + Server-Backend in Tauri-Ressourcen buendeln
  Write-Step '3/7' 'Backend (server.ts) buendeln und dist/ als Ressource verpacken'
  $distTarget = Join-Path $ResourcesDir 'dist'
  if (Test-Path $distTarget) {
    Remove-Item -Path $distTarget -Recurse -Force
  }
  Copy-Item -Path (Join-Path $RootDir 'dist') -Destination $distTarget -Recurse -Force

  $serverOut = Join-Path $ResourcesDir 'server.cjs'
  Push-Location $RootDir
  try {
    & npx --yes esbuild server.ts --bundle --platform=node --format=cjs --outfile="$serverOut" --external:vite
    if ($LASTEXITCODE -ne 0) { throw 'esbuild-Buendelung von server.ts fehlgeschlagen.' }
  } finally {
    Pop-Location
  }
  Write-Ok "server.cjs & resources/dist/ bereit."

  # 4. Statische FFmpeg & FFprobe Windows-Sidecars herunterladen
  Write-Step '4/7' 'FFmpeg & FFprobe Sidecars pruefen / herunterladen (inkl. NVENC, AMF, QSV)'
  $ffmpegTarget  = Join-Path $BinariesDir "ffmpeg-$RustTarget.exe"
  $ffprobeTarget = Join-Path $BinariesDir "ffprobe-$RustTarget.exe"

  if (-not $ForceRedownload) {
    if (-not (Test-Path $ffmpegTarget)) {
      $existingFfmpeg = Get-ChildItem -Path $BinariesDir -Filter 'ffmpeg-*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($existingFfmpeg) {
        Write-Info "Uebernehme vorhandenes Sidecar: $($existingFfmpeg.Name) -> ffmpeg-$RustTarget.exe"
        Copy-Item -Path $existingFfmpeg.FullName -Destination $ffmpegTarget -Force
      }
    }
    if (-not (Test-Path $ffprobeTarget)) {
      $existingFfprobe = Get-ChildItem -Path $BinariesDir -Filter 'ffprobe-*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($existingFfprobe) {
        Write-Info "Uebernehme vorhandenes Sidecar: $($existingFfprobe.Name) -> ffprobe-$RustTarget.exe"
        Copy-Item -Path $existingFfprobe.FullName -Destination $ffprobeTarget -Force
      }
    }
  }

  if ($ForceRedownload -or -not (Test-Path $ffmpegTarget) -or -not (Test-Path $ffprobeTarget)) {
    $ffmpegZip = Join-Path $TempDir 'ffmpeg.zip'
    $ffmpegExtract = Join-Path $TempDir 'ffmpeg'
    Download-File 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' $ffmpegZip
    Write-Info 'Entpacke FFmpeg & FFprobe...'
    Expand-Archive -Path $ffmpegZip -DestinationPath $ffmpegExtract -Force
    $foundFfmpeg  = Get-ChildItem -Path $ffmpegExtract -Recurse -Filter 'ffmpeg.exe'  | Select-Object -First 1
    $foundFfprobe = Get-ChildItem -Path $ffmpegExtract -Recurse -Filter 'ffprobe.exe' | Select-Object -First 1
    if (-not $foundFfmpeg -or -not $foundFfprobe) {
      throw 'ffmpeg.exe oder ffprobe.exe wurde im heruntergeladenen Archiv nicht gefunden.'
    }
    Copy-Item -Path $foundFfmpeg.FullName  -Destination $ffmpegTarget  -Force
    Copy-Item -Path $foundFfprobe.FullName -Destination $ffprobeTarget -Force
    Write-Ok "FFmpeg & FFprobe Sidecars ($RustTarget) aktualisiert."
  } else {
    Write-Ok "FFmpeg & FFprobe Sidecars ($RustTarget) bereits vorhanden."
  }

  # 5. Portable Node.js-Runtime als Sidecar herunterladen (Endnutzer braucht kein Node)
  Write-Step '5/7' 'Portable Node.js-Runtime als Sidecar pruefen / herunterladen'
  $nodeTarget = Join-Path $BinariesDir "node-$RustTarget.exe"

  if (-not $ForceRedownload -and -not (Test-Path $nodeTarget)) {
    $existingNode = Get-ChildItem -Path $BinariesDir -Filter 'node-*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($existingNode) {
      Write-Info "Uebernehme vorhandenes Sidecar: $($existingNode.Name) -> node-$RustTarget.exe"
      Copy-Item -Path $existingNode.FullName -Destination $nodeTarget -Force
    }
  }

  if ($ForceRedownload -or -not (Test-Path $nodeTarget)) {
    $nodeVersion = 'v22.14.0'
    try {
      $index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -UseBasicParsing
      $ltsEntry = $index | Where-Object { $_.lts -ne $false } | Select-Object -First 1
      if ($ltsEntry -and $ltsEntry.version) { $nodeVersion = [string]$ltsEntry.version }
    } catch {
      Write-Info "Konnte neueste LTS-Version nicht abfragen, nutze Fallback $nodeVersion."
    }
    $nodeZip = Join-Path $TempDir "node-$nodeVersion.zip"
    $nodeExtract = Join-Path $TempDir 'node'
    Download-File "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip" $nodeZip
    Write-Info "Entpacke node.exe ($nodeVersion)..."
    Expand-Archive -Path $nodeZip -DestinationPath $nodeExtract -Force
    $foundNode = Get-ChildItem -Path $nodeExtract -Recurse -Filter 'node.exe' | Select-Object -First 1
    if (-not $foundNode) {
      throw 'node.exe wurde im heruntergeladenen Archiv nicht gefunden.'
    }
    Copy-Item -Path $foundNode.FullName -Destination $nodeTarget -Force
    Write-Ok "Node.js Sidecar ($nodeVersion, $RustTarget) bereit."
  } else {
    Write-Ok "Node.js Sidecar ($RustTarget) bereits vorhanden."
  }

  # 6. App-Icons erzeugen (falls icon.ico fehlt)
  Write-Step '6/7' 'Vantech Studios QC App-Icons pruefen / erzeugen'
  $iconIco = Join-Path $IconsDir 'icon.ico'
  if ($ForceRedownload -or -not (Test-Path $iconIco)) {
    $sourcePng = Join-Path $TempDir 'qc-icon-512.png'
    Write-Info 'Erzeuge 512x512 Vantech Studios QC Quell-Icon...'
    New-VantechIconPng $sourcePng
    Push-Location $TauriDir
    try {
      & npx --yes @tauri-apps/cli@2 icon "$sourcePng" --output "$IconsDir"
      if ($LASTEXITCODE -ne 0) { throw 'Tauri Icon-Generierung fehlgeschlagen.' }
    } finally {
      Pop-Location
    }
    Write-Ok 'Icon-Set (icon.ico & PNG-Groessen) erstellt.'
  } else {
    Write-Ok 'Icon-Set bereits vorhanden.'
  }

  # 7. Windows-Installer (NSIS .exe oder NSIS .exe & .msi) bauen
  $tauriArgs = @('--yes', '@tauri-apps/cli@2', 'build')
  if ($ExeOnly) {
    $tauriArgs += @('--bundles', 'nsis')
    Write-Step '7/7' 'Windows-Installer (nur NSIS .exe) mit Tauri v2 bauen'
  } else {
    Write-Step '7/7' 'Windows-Installer (NSIS .exe & .msi) mit Tauri v2 bauen'
  }
  Push-Location $TauriDir
  try {
    & npx @tauriArgs
    if ($LASTEXITCODE -ne 0) { throw 'Tauri-Build fehlgeschlagen.' }
  } finally {
    Pop-Location
  }

  $bundleDir = Join-Path $SrcTauriDir 'target\release\bundle'
  Write-Host ""
  Write-Host "=========================================================" -ForegroundColor Green
  Write-Host "  FERTIG! Windows-Installer wurden erstellt:" -ForegroundColor Green
  Write-Host "=========================================================" -ForegroundColor Green
  if (Test-Path $bundleDir) {
    Get-ChildItem -Path $bundleDir -Recurse -Include '*.exe', '*.msi' | ForEach-Object {
      $mb = [math]::Round($_.Length / 1MB, 1)
      Write-Host "  - $($_.FullName) ($mb MB)" -ForegroundColor White
    }
    if (-not $SkipOpenFolder) {
      Start-Process explorer.exe $bundleDir
    }
  } else {
    Write-Host "  Ausgabeordner: $bundleDir" -ForegroundColor White
  }
} finally {
  if (Test-Path $TempDir) {
    Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
