# ADR 0317: Preserve Windows resizing without the native frameless rim

- Status: Accepted
- Date: 2026-09-29
- Related: D635, D637, E2E-167, ADR 0025, ADR 0248, ADR 0325

## Context

Electron 43 paints a visible region on the left, bottom, and right of a
frameless resizable Windows window with the default thick frame, and the renderer
cannot paint into it. Disabling `WS_THICKFRAME` removes the rim and the window
animations, and although the public option description warns about losing edge
dragging, the pinned Electron 43.6 frameless hit test still resizes on native
edges and corners.

## Decision

On all supported Windows versions, create a frameless, opaque main window
(`frame: false`, `transparent: false`) with `thickFrame: true` for native
fullscreen and maximized restore. Electron retains native edge and corner hit
testing; the renderer adds no resize handles or geometry IPC. The nominal
minimum is 800×560 DIP. Cap the height to the current work area and the width
to a native half-screen tile so a narrow or scaled display can still snap the
window. Do not change the native minimum while maximized or fullscreen.

macOS and Linux keep native edge resizing. Work-panel width remains a separate
renderer-owned interaction; the window resize changes only application bounds.
Electron's native `isFullScreen()` state is authoritative on every Windows
main window. Fullscreen toggles go directly through Electron/Chromium, with no
intermediate unmaximize or maximize. State publication and corner updates wait
until Electron's native flags settle. On fullscreen exit, Main publishes the
native state before clamping normal restore bounds to the display `workArea`;
native maximized bounds remain untouched. Fullscreen geometry is never persisted
as normal bounds.

Amended 2026-10-16: Windows builds before 22000 use the native rectangular
window without a `contentView` clip or `setShape()` region. The old region
started at the outer HWND origin using client dimensions, exposing the left
non-client rim and truncating the right/bottom content. Moving it to the client
origin would instead cut off native side/bottom resize targets. A plugin with
`ui.window.appearance` may declare an integer `cornerRadius` from 0 to 24 DIP
alongside its background colours; the selected theme supplies it through the
existing window-appearance IPC, and removing the theme restores the 12 DIP
request. Windows 10 acknowledges that request but keeps native square corners.
Main validates the value and the calling renderer before accepting the request.

On Windows build 22000 and later, ADR 0325 replaces both the visible `setShape()`
curve and the shared content-view clip with the system DWM corner preference.
Zero remains square and any positive radius requests a system-rounded window;
DWM does not promise distinct 12 or 24 DIP radii. This path leaves native corner
hit behavior to Windows. On all supported Windows versions, alpha theme
backgrounds are flattened over the resolved built-in background; they do not
make the main window transparent.

The [native snap controller](windows-native-snap-without-frame-insets.md)
restores the required HWND styles and requests suppression of the Windows 11
DWM outline. Keeping Electron's thick frame does not guarantee inset-free
client geometry. Qualify the actual window with native edge/corner drags,
minimum-size checks, and E2E-167; source checks do not qualify pixels or DPI.

## Alternatives

- Disable the thick frame: may remove the rim, but loses the authoritative
  native fullscreen state and maximized restore path on the pinned runtime.
- Make the window transparent: changes the opaque background and theme
  contract without removing the need to qualify native resizing.
- Use only renderer CSS rounding: leaves the opaque native background visible
  in the corners and cannot change the window's native hit region.
- Pin an older Electron: trades away newer security and runtime fixes for a
  historical rendering behavior.
- Wait for an upstream Electron fix: does not resolve the current UI defect.

## Consequences

- All supported Windows versions prioritize native fullscreen and maximized
  restore over rim removal; native rim, shadow, and animations may return.
- Electron continues to enforce native edge resizing and the minimum size;
  there is no parallel renderer/Main resize path.
- Requalify the actual window's snap geometry, shadow, and animations on
  Windows. Inset-free fixture results are not evidence for this configuration.
- The native shadow remains OS-owned and is not theme-configurable. A CSS
  shadow would need transparent window margin or a companion surface, changing
  window geometry and lifecycle; this decision does not add a shadow setting.
- Windows builds before 22000 use system square corners without application
  clipping. Windows 11 and later use DWM's best-effort
  system curve and native hit behavior; that API does not promise click-through
  in clipped corner pixels. Both paths need the platform checks in E2E-167.
- The Plugin SDK gains one optional, permission-gated appearance property. Old
  manifests remain valid. No host RPC, database schema, or persisted format
  changes.
