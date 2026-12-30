#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent, Url};

const STUDIO_PORT: u16 = 3000;

struct BackendState(Mutex<Option<Child>>);

fn first_existing(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.exists()).cloned()
}

fn wait_for_port(port: u16, timeout: Duration) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(120)).is_ok() {
            return true;
        }
        thread::sleep(Duration::from_millis(60));
    }
    false
}

fn spawn_local_backend(app: &tauri::App) -> Option<Child> {
    #[cfg(target_os = "windows")]
    use std::os::windows::process::CommandExt;

    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let resource_dir = app.path().resource_dir().ok();
    let data_dir = app
        .path()
        .app_local_data_dir()
        .ok()
        .map(|d| d.join("quickcut-data"));

    // Resolve bundled node sidecar (placed next to exe by Tauri externalBin)
    let mut node_candidates = Vec::new();
    if let Some(ref dir) = exe_dir {
        node_candidates.push(dir.join("node.exe"));
        node_candidates.push(dir.join("node"));
    }
    if let Some(ref dir) = resource_dir {
        node_candidates.push(dir.join("binaries").join("node.exe"));
        node_candidates.push(dir.join("binaries").join("node"));
    }
    let node_bin = first_existing(&node_candidates).unwrap_or_else(|| PathBuf::from("node"));

    // Resolve bundled server.cjs & dist/
    let mut server_candidates = Vec::new();
    let mut dist_candidates = Vec::new();
    if let Some(ref dir) = resource_dir {
        server_candidates.push(dir.join("resources").join("server.cjs"));
        server_candidates.push(dir.join("server.cjs"));
        dist_candidates.push(dir.join("resources").join("dist"));
        dist_candidates.push(dir.join("dist"));
    }
    if let Some(ref dir) = exe_dir {
        server_candidates.push(dir.join("resources").join("server.cjs"));
        dist_candidates.push(dir.join("resources").join("dist"));
    }

    let mut cmd = Command::new(node_bin);

    if let Some(server_script) = first_existing(&server_candidates) {
        cmd.arg(&server_script);
        if let Some(parent) = server_script.parent() {
            cmd.current_dir(parent);
        }
    } else {
        // Fallback for local dev runs without pre-bundled server.cjs
        cmd.arg("server.ts");
    }

    cmd.env("NODE_ENV", "production")
        .env("PORT", STUDIO_PORT.to_string());

    if let Some(ref dist_dir) = first_existing(&dist_candidates) {
        cmd.env("QUICKCUT_DIST_DIR", dist_dir);
    }

    if let Some(ref dir) = data_dir {
        let _ = std::fs::create_dir_all(dir);
        cmd.env("QUICKCUT_DATA_DIR", dir);
    }

    // Ensure bundled ffmpeg / ffprobe are resolved first via PATH
    let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let mut path_prefixes = Vec::new();
    if let Some(ref dir) = exe_dir {
        path_prefixes.push(dir.display().to_string());
    }
    if let Some(ref dir) = resource_dir {
        let bin_dir = dir.join("binaries");
        if bin_dir.exists() {
            path_prefixes.push(bin_dir.display().to_string());
        }
    }
    if !path_prefixes.is_empty() {
        let existing_path = std::env::var("PATH").unwrap_or_default();
        let combined = if existing_path.is_empty() {
            path_prefixes.join(sep)
        } else {
            format!("{}{}{}", path_prefixes.join(sep), sep, existing_path)
        };
        cmd.env("PATH", combined);
    }

    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    cmd.spawn().ok()
}

fn main() {
    let app = tauri::Builder::default()
        .manage(BackendState(Mutex::new(None)))
        .setup(|app| {
            // Avoid spawning a second backend if dev server already runs on port 3000
            let already_running = wait_for_port(STUDIO_PORT, Duration::from_millis(200));
            if !already_running {
                if let Some(child) = spawn_local_backend(app) {
                    if let Ok(mut guard) = app.state::<BackendState>().0.lock() {
                        *guard = Some(child);
                    }
                    let _ = wait_for_port(STUDIO_PORT, Duration::from_secs(10));
                }
            }

            if let Some(window) = app.get_webview_window("main") {
                if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{}", STUDIO_PORT)) {
                    let _ = window.navigate(url);
                }
                let _ = window.show();
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Fehler beim Starten von Quick Cut Studio");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            if let Ok(mut guard) = app_handle.state::<BackendState>().0.lock() {
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    });
}
