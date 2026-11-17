---
name: develop-windows-packaging
description: Automatically use for requests to package PI-Desktop's develop branch, generic installer/repackage requests when develop is the active target or current branch, and resuming that packaging task. No explicit skill invocation or Windows/NSIS wording is required. Explicit other branches, platforms, or public releases take precedence.
---

# Develop Windows Packaging

Deliver a local Windows installer through the shortest verified path. This
skill does not authorize publishing, installation, signing credentials, or
additional source changes. Apply the repository's commit authorization rules.

## Automatic selection

Resolve the target from the latest explicit user request, then the active
packaging task, then the current checkout. An explicit different branch,
non-Windows platform, or public release request overrides a develop checkout;
use the matching workflow instead. Selection remains model-driven, not a Git
hook. Only actual installer-packaging requests enter this workflow; skill
editing, packaging discussions, ordinary builds, and cleanup-only requests do
not start packaging.

## Sources of truth

Read the [repository policy](../../../AGENTS.md), the **Local Windows develop
packages** section of the [release runbook](../../../docs/spec/06-delivery/06-release-runbook.md),
and the [desktop package scripts](../../../apps/desktop/package.json) once.
They own workflow, command names, build flags, targets, and versioning.

## Operating limits

- Start execution once the source revision, output root, compatible environment,
  and required checks are known. Further investigation must address a named gap.
- Prefer repository commands and existing verification scripts. A routine package
  is not a request to create a new packaging framework or saved helper scripts.
- Plan one build, one package, and one verification pass. Repeat only the failed
  or invalidated step; unchanged successful results remain evidence.
- Separate compiler/packager elapsed time from agent planning and tool overhead
  in progress reports. Send updates at phase changes or genuine blockers.

## Workflow

### 1. Freeze the request

Inspect Git status and the requested source revision. If asked to commit all
changes, review eligible files, preserve ignored local settings/caches, and
commit only with authorization. Preserve unrelated work. Follow repository
policy for the dedicated branch/worktree and local `develop` integration;
never use local `main` as an integration scratchpad.

Set a persistent release root outside a disposable worktree, normally the
primary checkout's `apps/desktop/release`. Record the small set of temporary
paths this request will own. An installer request defaults to x64 NSIS only.

**Done:** source revision, delivery scope, output root, and cleanup boundary
are explicit; no unresolved interpretation prevents execution.

### 2. Prepare the environment once

Reuse compatible host tools, dependencies, Electron, package stores, and Cargo
caches. Install/rebuild dependencies only for a demonstrated missing or
incompatible environment, recording that reason. Keep mutable test state in
the request workspace or session scratch directory.

Use [environment exceptions](references/environment.md) only when the normal
command is actually blocked; do not explore every workaround in advance.

**Done:** required tools and compatible dependencies are usable.

### 3. Build incrementally

Use the desktop package's existing `build:deps`, `build:host-release`,
`bundle:runtime`, and `build` scripts in dependency order. Independent Rust and
JS work may run concurrently. Use one background job per independent chain and
wait on those jobs, rather than repeatedly polling logs.

Reuse prior outputs/checks only when source, lockfile, toolchain, target,
features, flags, and embedded metadata inputs match. Otherwise build the
invalidated layer once. Cargo release builds retain the repository's static
MSVC CRT configuration. With an external Cargo target directory, place the
validated host snapshot at the path expected by desktop `extraResources`.
Freeze a request-owned binary copy before packaging from a shared target cache.

Choose validation by the changed surface. A packaging-only request does not
imply a full cross-platform test run, live-provider test, or `verify:ui:*` run.

**Done:** required outputs exist for the chosen source, and applicable checks
pass; build logs remain available until delivery is recorded.

### 4. Package using the existing entry point

Run `node scripts/build-develop-windows.mjs $releaseRoot` from the request
worktree after the normal builds. Use its automatic version reservation and
`build-info.json`; keep source versions unchanged. Reserve portable/ZIP,
remote publishing, and installation for explicit requests.

**Done:** the NSIS installer exists and its provenance names the chosen commit.

### 5. Verify once and finish

Check the installer hash against `build-info.json`, packaged version/source
identity, and required app/host assets and architecture. Run the existing
[packaged boot probe](../../../scripts/e2e-electron-boot.mjs) against the unpacked
application with a throwaway data directory. Additional archive/ASAR audits are
for packaging changes, missing assets, or an observed mismatch, not the default
for every rebuild. Diagnose a verifier/caller failure before blaming the app;
fixing a read-only verifier does not invalidate an unchanged installer.

Record results once, then clean request-owned scripts, logs, extraction/test
directories, and merged task worktrees/branches. Remove unpacked staging only
after verification when it is not part of the requested handoff. Preserve user
inputs, shared caches, other tasks, installers, version reservation directories,
`build-info.json`, and verification evidence already delivered to the user.
Unlink directory links rather than traversing their external targets.

**Done:** required checks pass, provenance/evidence are retained, and owned
intermediates are removed. Report the commit, installer link, checks actually
run, unsigned/signed status, and any genuine blocker. Stop; do not add another
review or validation cycle without a changed input or concrete failure.
