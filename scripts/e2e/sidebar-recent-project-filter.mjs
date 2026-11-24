import { STARTUP_GUIDE_VERSION } from "../../apps/desktop/src/features/startup/app-overlay-model.ts";
import { STARTUP_GUIDE_STORAGE_KEY } from "../../apps/desktop/src/features/startup/app-overlay-preferences.ts";

export async function checkRecentProjectFilter({ cdp, waitFor, seed }) {
  const projectId = seed.historySessionIds[0];
  const pinId = seed.pinnedSessionIds[0];
  const temporaryId = "e2e-state-standalone";
  const recent = '[data-sidebar-session-section="temporary"]';
  const loadMore = `${recent} [data-action="recent-sessions-load-more"]`;
  const toggle = '[role="switch"][aria-label="Show project conversations in Recent"]';
  const preferences = {
    sessionMeta: { [pinId]: { pinned: true } },
    projectMeta: {},
    openProjectPaths: seed.keys,
    sessionView: { sort: "recent", archived: false },
  };
  const completedGuide = JSON.stringify({ completedVersion: STARTUP_GUIDE_VERSION });
  await cdp.evaluate(`(async () => {
    localStorage.setItem(${JSON.stringify(STARTUP_GUIDE_STORAGE_KEY)}, ${JSON.stringify(completedGuide)});
    const api = window.piDesktop;
    const saved = await api.invoke(api.channels.invoke.sidebarPreferencesSet, ${JSON.stringify(preferences)});
    if (!saved?.ok) throw new Error(saved?.error?.message ?? 'Failed to seed isolated sidebar preferences');
  })()`);
  await cdp.send("Page.enable");
  await cdp.send("Page.reload", {});

  const read = () => cdp.evaluate(`(() => {
    const rows = (selector) => Array.from(document.querySelectorAll(selector + ' [data-sidebar-session-row]'),
      (row) => row.getAttribute('data-sidebar-session-row'));
    return {
      ready: !document.querySelector('.startup-splash'),
      recent: rows(${JSON.stringify(recent)}),
      projects: rows('.sidebar-session-groups'),
      pinned: rows('[data-sidebar-session-section=pinned]'),
      loadMore: Boolean(document.querySelector(${JSON.stringify(loadMore)})),
    };
  })()`);
  const waitForRows = (includeProjects, label) => waitFor(async () => {
    const state = await read();
    return state.ready && state.projects.includes(projectId) && state.pinned.includes(pinId) && (includeProjects
      ? state.recent.includes(projectId) && state.recent.includes(temporaryId)
      : state.recent.length === 1 && state.recent[0] === temporaryId && !state.loadMore);
  }, label, 12_000);
  const click = (selector) => waitFor(() => cdp.evaluate(`(() => {
    const button = document.querySelector(${JSON.stringify(selector)});
    if (!button || button.disabled) return false;
    button.scrollIntoView({ block: 'nearest' });
    const { x, y, width, height } = button.getBoundingClientRect();
    if (!button.contains(document.elementFromPoint(x + width / 2, y + height / 2))) return false;
    button.click();
    return true;
  })()`), `visible control: ${selector}`, 12_000);
  const expectSwitch = (checked) => waitFor(
    () => cdp.evaluate(`document.querySelector(${JSON.stringify(toggle)})?.getAttribute('aria-checked') === '${checked}'`),
    `Recent project switch is ${checked ? "on" : "off"}`, 12_000,
  );
  const openSettings = () => click('.sidebar [data-nav="settings"]');
  const closeSettings = () => click('[data-nav="close-settings"]');

  await waitForRows(true, "default mixed Recent and separate Project and Pinned lists");
  await click(loadMore);
  await waitFor(async () => (await read()).recent.length === 17, "another page of mixed Recent", 12_000);
  await openSettings();
  await expectSwitch(true);
  await click(toggle);
  await expectSwitch(false);
  await closeSettings();
  await waitForRows(false, "Recent only shows the temporary chat after turning off project conversations");
  await cdp.send("Page.reload", {});
  await waitForRows(false, "temporary-only Recent restored from disk after reload");
  await openSettings();
  await expectSwitch(false);
  await click(toggle);
  await expectSwitch(true);
  await closeSettings();
  await waitForRows(true, "turning the switch back on restores mixed Recent");
}
