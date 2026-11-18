# ADR 0262: Chat File References Complete in Main and Open in the File View

- **Status**: Accepted
- **Date**: 2026-09-14
- **Related**: [ADR 0104](0104-plugin-contributed-work-panel-views.md) ·
  [ADR 0124](0124-temporary-session-scratch-workspace.md) ·
  [ADR 0163](0163-transcript-file-reference-chips.md) ·
  [ADR 0241](0241-vendored-updatable-file-view-plugin.md) ·
  [04-ux/09-interaction-patterns](../spec/04-ux/09-interaction-patterns.md)

## Context

ADR 0163 trusted the reference as written, so a shorthand such as
`openimage.js` could open an empty panel rather than resolve the named file.
The click also always chose the host `file:` tab, even when the bundled
`pi.file-manager` view could edit the file.

## Decision

1. **Complete in Electron main** via `fs.resolveRef`. Use a real exact path or
   an attachment hash first. Otherwise search the owning project's roots, the
   session scratch store, and attachments in that order, applying the files
   panel's ignores. A shorthand must match the supplied suffix uniquely within
   the first matching root; an ambiguous or missing match opens nothing.
   [Local user-file access](user-local-file-access.md) also admits exact external
   files and directories for explicit desktop user actions, without widening
   shorthand search, plugin permissions, or remote Host access.
2. **Honor the destination preference.** The built-in project file destination
   uses `pi.file-manager`; positioned references and files outside its root use
   the host file viewer. System mode uses the associated app or file manager.
   HTML follows the same rules; browser choices remain explicit in Open with.
   See [configurable file opening](configurable-file-opening.md). An explicit
   built-in click may enable or reload the bundled view, but never grants
   `ui.view` or changes project scope. If unavailable, show the host file tab
   and a notice.
3. **Pass an opaque `location`** through the contributed view entry URL's
   `piViewOpen` query and `view:open` event. A location received before the first
   `did-finish-load` restarts the load; a loaded view is not navigated and an
   equal location is a no-op. There is no new plugin API or permission.
4. **Presentation stays with the view.** The bundled file manager opens the
   requested path, expands ancestors, and collapses its list for a host request.
   A host-picked path does not grant the plugin wider filesystem scope. Its
   bundled bytes follow the re-sync procedure in ADR 0241.

## Consequences

The transcript resolves the intended path or reports no match. The user's chosen
viewer is respected, with host fallback when the bundled view cannot start.
`fs.resolveRef` is the renderer-facing completion channel; `fs/open` remains
available for explicit native opening.

## Alternatives

- Resolve in the renderer: rejected; it lacks the owning session's scratch root.
- Add `ui.openView` or always reload the view: unnecessary, and reloading a
  running view would lose its state.
- Widen plugin filesystem scope: rejected; a user file click is not a new grant.
