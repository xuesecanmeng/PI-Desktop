# Environment Exceptions

Read only the branch needed to unblock the current step, then return to the
[workflow](../SKILL.md). These are lessons from a local packaging session,
not a checklist to run on every package.

## Launcher or dependencies unavailable

A broken global pnpm launcher does not mean the installed CLI is absent. Locate
an existing compatible `pnpm.mjs` and invoke it with Node. Keep any PATH shim
session-local; do not repair global configuration as part of packaging.

A dependency directory is not proof of compatibility: stale internal `dist`
files can hide missing current exports. Reuse compatible dependencies, but
rebuild internal packages from the selected source when their outputs are stale.
Use a frozen lockfile and the host package store when installation is genuinely
necessary. Do not repeatedly assemble dependency links by trial and error.

## Reusing an installed Electron distribution

If the standard packager would download an already available compatible
Electron, use electron-builder's existing `electronDist` option. Keep the
repository's version reservation/provenance wrapper rather than replacing it.
For the current API, the bounded inline form below reuses that wrapper without
creating a saved temporary packaging script. Set `PI_DESKTOP_RELEASE_ROOT` and
`PI_DESKTOP_ELECTRON_DIST` to the verified release root and Electron directory.
Run from the task worktree; update the call only if the existing API changed.

```powershell
@'
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
if (!process.env.PI_DESKTOP_RELEASE_ROOT ||
    !process.env.PI_DESKTOP_ELECTRON_DIST) {
  throw new Error("Set PI_DESKTOP_RELEASE_ROOT and PI_DESKTOP_ELECTRON_DIST");
}
const require = createRequire(resolve("apps/desktop/package.json"));
const { build } = require("electron-builder");
const { packageDevelopWindows } = await import(
  pathToFileURL(resolve("scripts/build-develop-windows.mjs")).href
);
const info = await packageDevelopWindows({
  outputRoot: process.env.PI_DESKTOP_RELEASE_ROOT,
  build: options => build({ ...options, config: {
    ...options.config, electronDist: process.env.PI_DESKTOP_ELECTRON_DIST,
  } }),
});
console.log(JSON.stringify(info));
'@ | node --input-type=module
```

## Windows paths in verification tools

Filesystem paths, Markdown destinations, file URLs, and ASAR entry names are
separate interfaces. Preserve the separator/encoding required by each API.
For the installed ASAR reader, use native normalized entry paths; replacing
all separators with `/` can produce a false "not found" error on Windows.
Dynamic imports of absolute Windows paths use `pathToFileURL`.

When verification fails, inspect one failing entry and the installed API before
adding more validation code or rebuilding the application. The original
packaging incident required a verifier fix, not another installer build.

## Timing, signatures, and cleanup

Compiler time did not explain the entire slow session: excessive analysis,
helper creation, repeated checks, and tool round trips dominated the overhead.
Keep the short path; do not use this reference as a reason to reproduce them.

A "signing with signtool" log line is not proof of an Authenticode signature.
Report the observed signature status. A local unsigned installer is not a
signed public release.

Keep failed build reservations so the next build cannot reuse their sequence.
For cleanup, validate ownership and containment before deletion, preserve user
pastes and delivered evidence, and remove links without following targets.
