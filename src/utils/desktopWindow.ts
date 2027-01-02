/**
 * Native Tauri v2 window controls helper.
 * Uses window.__TAURI_INTERNALS__ directly so the web build stays zero-dependency.
 */

interface TauriInternals {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternals['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return typeof win.__TAURI_INTERNALS__?.invoke === 'function'
    ? win.__TAURI_INTERNALS__.invoke.bind(win.__TAURI_INTERNALS__)
    : null;
}

export function isDesktopApp(): boolean {
  return getTauriInvoke() !== null;
}

export async function windowMinimize(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('plugin:window|minimize');
  } catch {
    // ignore outside Tauri runtime
  }
}

export async function windowToggleMaximize(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('plugin:window|toggle_maximize');
  } catch {
    // ignore outside Tauri runtime
  }
}

export async function windowClose(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('plugin:window|close');
  } catch {
    // ignore outside Tauri runtime
  }
}

export async function windowForceClose(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('force_close_window');
  } catch {
    try {
      await invoke('plugin:window|close');
    } catch {
      // ignore outside Tauri runtime
    }
  }
}

export async function windowStartDragging(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  try {
    await invoke('plugin:window|start_dragging');
  } catch {
    // ignore outside Tauri runtime
  }
}

export async function windowIsMaximized(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    return Boolean(await invoke<boolean>('plugin:window|is_maximized'));
  } catch {
    return false;
  }
}

export async function windowSetFullscreen(fullscreen: boolean): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    await invoke('plugin:window|set_fullscreen', { value: fullscreen });
    return true;
  } catch {
    return false;
  }
}

export async function windowIsFullscreen(): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  try {
    return Boolean(await invoke<boolean>('plugin:window|is_fullscreen'));
  } catch {
    return false;
  }
}
