#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{DragDropEvent, Manager, RunEvent, Url, WindowEvent};

const STUDIO_PORT: u16 = 3000;

struct BackendState(Mutex<Option<Child>>);
struct ForceCloseState(AtomicBool);

#[tauri::command]
fn force_close_window(app: tauri::AppHandle) {
    app.state::<ForceCloseState>().0.store(true, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.close();
    }
}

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

fn json_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 2);
    out.push('"');
    for ch in input.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    let app = tauri::Builder::default()
        .manage(BackendState(Mutex::new(None)))
        .manage(ForceCloseState(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![force_close_window])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let allow = window
                    .app_handle()
                    .state::<ForceCloseState>()
                    .0
                    .load(Ordering::SeqCst);
                if !allow {
                    api.prevent_close();
                    if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
                        let _ = webview.eval(
                            "window.dispatchEvent(new CustomEvent('qc-close-requested'));",
                        );
                    }
                }
                return;
            }
            if let WindowEvent::DragDrop(drop_event) = event {
                let Some(webview) = window.app_handle().get_webview_window(window.label()) else {
                    return;
                };
                match drop_event {
                    DragDropEvent::Enter { .. } | DragDropEvent::Over { .. } => {
                        let _ = webview.eval(
                            "window.dispatchEvent(new CustomEvent('qc-native-drag',{detail:{phase:'over'}}));",
                        );
                    }
                    DragDropEvent::Leave => {
                        let _ = webview.eval(
                            "window.dispatchEvent(new CustomEvent('qc-native-drag',{detail:{phase:'leave'}}));",
                        );
                    }
                    DragDropEvent::Drop { paths, position } => {
                        let scale = window.scale_factor().unwrap_or(1.0);
                        let x = (position.x / scale).round();
                        let y = (position.y / scale).round();
                        let json_paths = paths
                            .iter()
                            .map(|p| json_escape(&p.to_string_lossy()))
                            .collect::<Vec<_>>()
                            .join(",");
                        let script = format!(
                            "window.dispatchEvent(new CustomEvent('qc-native-drop',{{detail:{{paths:[{}],x:{},y:{}}}}}));",
                            json_paths, x, y
                        );
                        let _ = webview.eval(&script);
                    }
                    _ => {}
                }
            }
        })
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
