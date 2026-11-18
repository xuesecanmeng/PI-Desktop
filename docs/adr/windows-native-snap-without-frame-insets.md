# ADR: Restore Windows snapping without Electron frame insets

- Status: Accepted
- Date: 2026-11-13
- Related: ADR 0317, ADR 0325, issue #2330

## Context

With `thickFrame: false`, the pinned Electron drops `WS_THICKFRAME` and
`WS_CAPTION`, excluding the window from native keyboard and titlebar-drag
snapping. The original fix restored these HWND bits without opting into
Electron's frame insets. The inset-free fixture did not exercise the opaque
thick-frame main window that ADR 0317 and ADR 0325 now describe.

## Decision

Keep the main window opaque with `frame: false` and `thickFrame: true` so
Electron/Chromium owns fullscreen and maximized restore. Reuse the private
Main-to-Host RPC `window.enableNativeSnap` to ensure `WS_THICKFRAME | WS_CAPTION`
is present without changing bounds or unrelated styles. `WS_CAPTION` avoids
the maximized DWM overshoot observed in the original `WS_THICKFRAME`-only
fixture. On Windows 11 the RPC requests `DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE`;
Windows 10's unsupported-attribute `E_INVALIDARG` is tolerated, while other
native failures remain errors. The RPC does not add a custom window region
or change the corner policy.

Host validates the decimal HWND and requested owner PID against Main's
injected PID and the live HWND owner, sharing validation with the corner RPC.
The caller cannot supply a style mask. Renderer, preload, plugins, and remote
clients gain no raw HWND or additional channel.

Main awaits the initial application before first show and refreshes on show,
focus/blur, restore, maximize, unmaximize, and after native fullscreen exit
settles. It skips active fullscreen, cancels queued work on close, and logs
failures without blocking startup. Electron still enforces native resize and
the half-tile minimum width; no key interception or renderer snap path is added.

## Consequences

- Requalify keyboard and titlebar-drag snapping, maximized work-area bounds,
  and edge pixels on the built thick-frame app. The DWM border hint is not a
  guarantee of inset-free client geometry. Ignore invisible resize margins
  when measuring the visible frame.
- The [independent replay](../project/windows-native-snap-replay.md) records
  the original `thickFrame: false` fixture and its baseline. Its passing pixel
  and geometry evidence does not qualify the thick-frame app.
- The custom maximize button still needs separate `HTMAXBUTTON` integration
  for hover Snap Layouts. Requalify native behavior on Electron upgrades.

## Alternatives

- Keep `thickFrame: false` in the app and restore only the HWND styles: keeps
  the inset-free layout, but loses the required Electron fullscreen and
  maximized restore behavior.
- Intercept keys or implement snapping in the renderer: rejected because the
  OS owns native snapping.
