import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import i18n from "i18next";
import { I18nextProvider } from "react-i18next";
import { en } from "@pi-desktop/i18n";
import { IPC } from "@pi-desktop/shared";
import { TaskDock } from "../../apps/desktop/src/components/TaskDock";
import { AskToolCard } from "../../apps/desktop/src/components/AskToolCard";
import { useAppStore } from "../../apps/desktop/src/stores/app-store";
import type { BackgroundTaskOutput, BackgroundTaskSummary } from "../../apps/desktop/src/lib/api";

const listeners = new Set<() => void>();
const requests: string[] = [];
const stopRequests: string[] = [];
const pending = new Map<string, (value: BackgroundTaskOutput) => void>();
let tasks: BackgroundTaskSummary[] = [];
let revision = 0;
let deferOutput = false;
let rejectStop = false;
let cancellation: { id: string; fail: () => void } | undefined;
let root: Root | undefined;

function assert(value: unknown, label: string): asserts value {
  if (!value) throw new Error(label);
}

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
async function until(predicate: () => boolean, label: string) {
  const deadline = performance.now() + 5_000;
  while (!predicate()) {
    assert(performance.now() < deadline, label);
    await frame();
  }
}

function output(id: string): BackgroundTaskOutput {
  return {
    id, state: "running", truncated: true,
    stdout: `${"*".repeat(256 * 1024 - 100)}\n${id}: output revision ${revision}`,
    stderr: "*".repeat(256 * 1024),
  };
}

Object.defineProperty(window, "piDesktop", {
  value: {
    invoke: async (channel: string, payload?: { id: string; sessionId?: string }) => {
      const call = async () => {
        if (channel === IPC.invoke.backgroundTasksList) return { tasks: [...tasks], version: revision };
        if (channel === IPC.invoke.backgroundTasksOutput) {
          const id = payload!.id;
          requests.push(id);
          if (deferOutput) return new Promise<BackgroundTaskOutput>((resolve) => pending.set(id, resolve));
          return output(id);
        }
        if (channel === IPC.invoke.backgroundTasksCancelContinuation) {
          return new Promise<never>((_, reject) => {
            cancellation = { id: payload!.id, fail: () => reject(new Error("Fixture cancellation failure")) };
          });
        }
        if (channel === IPC.invoke.backgroundTasksStop) {
          stopRequests.push(payload!.id);
          if (rejectStop) throw new Error("Fixture stop failure");
          tasks = tasks.map((task) => task.id === payload!.id ? { ...task, state: "stopped" } : task);
          for (const listener of listeners) listener();
          return { ok: true, found: true };
        }
        if (channel === IPC.invoke.todosGet) return useAppStore.getState().sessionTodos[payload!.sessionId!] ?? {
          sessionId: payload!.sessionId!, revision: 1, updatedAt: 1, todos: [],
        };
        throw new Error(`Unexpected fixture IPC: ${channel}`);
      };
      return { ok: true, data: await call() };
    },
    on: (channel: string, listener: () => void) => {
      if (channel !== IPC.event.backgroundTasksChanged) return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  },
});

async function mount(count = 10) {
  flushSync(() => root?.unmount());
  pending.clear();
  requests.length = 0;
  stopRequests.length = 0;
  revision = 0;
  deferOutput = false;
  rejectStop = false;
  cancellation = undefined;
  tasks = Array.from({ length: count }, (_, index) => ({
    id: `task-${index}`, sessionId: "fixture",
    command: `node output-fixture.mjs --task=${index} ${"long-command-".repeat(8)}`,
    commandShellId: "bash", state: "running", elapsedMs: 1_000,
  }));
  document.body.innerHTML = '<main id="root"></main>';
  useAppStore.setState({
    activeSessionId: "fixture",
    sessionTodos: {
      fixture: {
        sessionId: "fixture", revision: 1, updatedAt: 1,
        todos: [{ content: "Verify background commands", status: "in_progress", priority: "medium" }],
      },
    },
  });
  root = createRoot(document.getElementById("root")!);
  flushSync(() => root!.render(
    <I18nextProvider i18n={i18n}>
      <div className="composer-dock composer-dock-docked">
        <div className="composer-stack">
          <FixtureTaskDock />
          <AskToolCard request={{
            sessionId: "fixture", requestId: "fixture-ask", toolCallId: "fixture-ask",
            questions: [{ question: "Keep the background commands running?", options: ["Continue", "Stop"] }],
          }} />
          <div className="composer-shell"><textarea aria-label="Fixture message" /></div>
        </div>
      </div>
    </I18nextProvider>,
  ));
  await until(() => document.querySelectorAll(".task-row").length === count, "tasks did not render");
  const tasksTab = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find((tab) => tab.textContent?.trim() === i18n.t("taskDock.tabTasks"));
  flushSync(() => tasksTab?.click());
  const disclosure = document.querySelector<HTMLButtonElement>(".dock-toggle")!;
  if (disclosure.getAttribute("aria-expanded") === "false") flushSync(() => disclosure.click());
  await until(() => document.querySelector<HTMLElement>(".task-list")!.getBoundingClientRect().height > 0,
    "task panel did not expand");
  await until(() => !document.querySelector(".dock-content")!.getAnimations()
    .some((animation) => animation.playState === "running"), "task dock transition did not settle");
}

function FixtureTaskDock() {
  const sessionId = useAppStore((state) => state.activeSessionId);
  return sessionId ? <TaskDock sessionId={sessionId} /> : null;
}

function row(index: number) {
  const element = document.querySelectorAll<HTMLElement>(".task-row")[index];
  assert(element, `task ${index} must be reachable`);
  return element;
}

function click(index: number, label = "Output") {
  if (label === "Output") {
    flushSync(() => row(index).querySelector<HTMLElement>(".task-main")!.click());
    return;
  }
  const button = [...row(index).querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => (button.getAttribute("aria-label") ?? button.textContent)?.trim() === label);
  assert(button, `${label} control is missing`);
  flushSync(() => button.click());
}

async function probe() {
  await i18n.init({ lng: "en", resources: { en: { translation: en } } });
  const results: { name: string; ok: boolean; error?: string }[] = [];
  let responsiveness: { samples: number; eventLoopDelayP95Ms: number; eventLoopDelayMaxMs: number; outputReads: number } | undefined;
  const unhandled: string[] = [];
  const onUnhandled = (event: PromiseRejectionEvent) => {
    event.preventDefault();
    unhandled.push(String(event.reason));
  };
  window.addEventListener("unhandledrejection", onUnhandled);
  const check = async (name: string, run: () => Promise<void>) => {
    const started = performance.now();
    try { await run(); results.push({ name, ok: true }); }
    catch (error) { results.push({ name, ok: false, error: String(error) }); }
    console.log("BACKGROUND_TASK_CASE " + JSON.stringify({ ...results.at(-1), durationMs: Math.round(performance.now() - started) }));
  };

  const select = (sessionId: string | undefined) => {
    flushSync(() => useAppStore.setState({ activeSessionId: sessionId }));
  };
  const mountSessions = async () => {
    await mount(2);
    tasks = tasks.map((task, index) => ({
      ...task, id: `task-${index === 0 ? "A" : "B"}`,
      sessionId: index === 0 ? "A" : "B",
      command: index === 0 ? "node alpha.js" : "node beta.js",
    }));
    select("A");
    for (const listener of listeners) listener();
    await until(() => !!document.querySelector(".task-command")?.textContent?.includes("alpha.js"), "session A task is missing");
  };

  await check("A-B-A navigation scopes rows and discards another session's late output", async () => {
    await mountSessions();
    assert(document.querySelectorAll(".task-row").length === 1, "A must not show B's task");
    deferOutput = true;
    click(0);
    await until(() => pending.has("task-A"), "A output request is missing");
    const resolveA = pending.get("task-A")!;
    select("B");
    assert(document.querySelectorAll(".task-row").length === 1, "B must not show A's task");
    assert(row(0).textContent?.includes("beta.js"), "B must show its own command immediately");
    assert(!document.querySelector("pre"), "A's output must disappear on session switch");
    click(0);
    await until(() => pending.has("task-B"), "B output request is missing");
    resolveA(output("task-A"));
    await frame();
    assert(!document.querySelector("pre")?.textContent?.includes("task-A"), "late A output leaked into B");
    pending.get("task-B")!(output("task-B"));
    await until(() => !!document.querySelector("pre")?.textContent?.includes("task-B"), "B output is missing");
    select("C");
    assert(!document.querySelector(".dock"), "an empty session must not show other sessions' tasks");
    select(undefined);
    assert(!document.querySelector(".dock"), "home without a session must not show tasks");
    select("A");
    await until(() => !!document.querySelector(".task-command")?.textContent?.includes("alpha.js"),
      "returning to A must reload its own task snapshot");
    assert(row(0).textContent?.includes("alpha.js"), "returning to A must restore A's running task");
    assert(tasks.every((task) => task.state === "running") && stopRequests.length === 0,
      "session navigation must never stop a background process");
  });

  await check("Stop and its delayed failure remain owned by the originating session", async () => {
    await mountSessions();
    rejectStop = true;
    click(0, "Stop");
    select("B");
    await frame();
    await frame();
    assert(!document.querySelector('[role="alert"]'), "A Stop failure must not appear in B");
    select("A");
    assert(!!document.querySelector('[role="alert"]'), "A must retain its own retryable Stop failure");
    rejectStop = false;
    click(0, "Stop");
    await until(() => row(0).dataset.state === "stopped", "A Stop retry did not settle");
    assert(stopRequests.every((id) => id === "task-A"), "Stop must address A's task ID");
    assert(tasks.find((task) => task.id === "task-B")?.state === "running", "stopping A must preserve B");
    select("B");
    assert(document.querySelectorAll(".task-row").length === 1 && row(0).dataset.state === "running",
      "B's task must remain running after A stops");
  });

  await check("a late continuation cancellation error stays with its session", async () => {
    await mountSessions();
    tasks = tasks.map(task => task.id === "task-A" ? { ...task, continuation: "pending" } : task);
    for (const listener of listeners) listener();
    const label = i18n.t("backgroundTasks.cancelContinuation");
    await until(() => !!row(0).textContent?.includes(label), "A's cancellation control is missing");
    click(0, label);
    await until(() => cancellation?.id === "task-A", "wrong cancellation request");
    select("B");
    cancellation!.fail();
    await frame();
    assert(!document.querySelector('[role="alert"]'), "A's cancellation error appeared in B");
    select("A");
    await until(() => !!document.querySelector('[role="alert"]'), "A's cancellation error was lost");
    assert(stopRequests.length === 0, "cancelling continuation must not stop the process");
  });

  await check("returning after idle polling cannot revive an expired finished row", async () => {
    const originalNow = Date.now;
    let now = originalNow();
    Date.now = () => now;
    try {
      await mountSessions();
      select("B");
      tasks = tasks.map((task) => ({ ...task, state: "exited", exitCode: 0 }));
      for (const listener of listeners) listener();
      await until(() => row(0).dataset.state === "exited", "terminal snapshot is missing");
      select("C");
      now += 20_000;
      select("A");
      assert(!document.querySelector(".task-row"), "expired A history reappeared after polling stopped");
    } finally {
      Date.now = originalNow;
    }
  });

  await check("Todo and Tasks tabs show one panel and share collapse across sessions", async () => {
    await mount();
    const taskPanel = document.querySelector<HTMLElement>(".task-list")!.closest<HTMLElement>(".dock-panel")!;
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const todoTab = tabs.find((tab) => tab.textContent?.trim() === i18n.t("taskDock.tabTodo"))!;
    assert(!taskPanel.hidden, "Tasks tab must expose task controls");
    flushSync(() => todoTab.click());
    const todoPanel = document.getElementById(todoTab.getAttribute("aria-controls")!);
    assert(todoTab.getAttribute("aria-selected") === "true" && todoPanel && !todoPanel.hidden,
      "Todo tab must expose its own panel");
    const inactiveTasks = document.getElementById(taskPanel.id);
    assert(!inactiveTasks || inactiveTasks.hidden, "Todo tab must hide task controls from display and keyboard navigation");
    flushSync(() => document.querySelector<HTMLButtonElement>(".dock-toggle")!.click());
    select("B");
    select("fixture");
    assert(document.querySelector(".dock-toggle")?.getAttribute("aria-expanded") === "false",
      "switching sessions must preserve the shared collapse choice");
  });

  await check("ten tasks scroll without displacing Todo, Ask, or input", async () => {
    await mount();
    const dock = document.querySelector<HTMLElement>(".dock")!;
    const bar = document.querySelector<HTMLElement>(".task-list")!.closest<HTMLElement>(".dock-panel")!;
    const box = bar.getBoundingClientRect();
    assert(box.height >= 40, `task list must be visible (${box.height}px)`);
    assert(box.height <= 220, `task list is unbounded (${box.height}px)`);
    assert(bar.scrollHeight > bar.clientHeight, "overflowing rows need an internal scrollport");
    assert(getComputedStyle(bar).overflowY === "auto", "task list must be scrollable");
    const header = dock.querySelector(".dock-header")!.getBoundingClientRect();
    const ask = document.querySelector(".asktool-card")!.getBoundingClientRect();
    const input = document.querySelector("textarea")!.getBoundingClientRect();
    assert(header.top >= 0 && header.bottom <= box.top + 1, "shared Todo/task header must remain above the list");
    assert(box.bottom <= ask.top + 1 && ask.bottom <= input.top + 1, "Ask must remain above the input");
    assert(input.bottom <= innerHeight && input.width > 100, "input must remain usable");
    row(9).scrollIntoView({ block: "nearest" });
    click(9);
    await until(() => !!document.querySelector(".task-output")?.textContent?.includes("task-9"), "last task output is unreachable");
  });

  await check("only the selected log refreshes and remains bounded", async () => {
    await mount();
    assert(requests.length === 0, "collapsed logs must not cross IPC");
    click(0);
    await until(() => !!document.querySelector("pre")?.textContent?.includes("revision 0"), "initial output is missing");
    revision = 1;
    await until(() => !!document.querySelector("pre")?.textContent?.includes("revision 1"), "expanded output never refreshed");
    assert(requests.every((id) => id === "task-0"), "unselected output must not be fetched");
    assert(document.querySelector("pre")!.textContent!.length <= 12_010, "rendered output must stay bounded");
  });

  await check("late output cannot replace the newly selected task", async () => {
    await mount();
    deferOutput = true;
    click(0);
    await until(() => pending.has("task-0"), "first output request is missing");
    click(1);
    await until(() => pending.has("task-1"), "second output request is missing");
    pending.get("task-1")!(output("task-1"));
    await until(() => !!document.querySelector("pre")?.textContent?.includes("task-1"), "second output is missing");
    pending.get("task-0")!(output("task-0"));
    await frame();
    await frame();
    assert(document.querySelector("pre")?.textContent?.includes("task-1"), "late first response erased the current output");
  });

  await check("Stop failures are visible and retryable", async () => {
    await mount();
    rejectStop = true;
    click(0, "Stop");
    await until(() => !!document.querySelector('[role="alert"]'), "Stop failure must be visible");
    rejectStop = false;
    click(0, "Stop");
    await until(() => row(0).dataset.state === "stopped", "Stop retry did not settle");
    assert(unhandled.length === 0, `unhandled rejection: ${unhandled.join(", ")}`);
  });

  await check("typing remains responsive with ten tasks and a full output preview", async () => {
    await mount();
    click(0);
    await until(() => !!document.querySelector("pre")?.textContent?.includes("revision 0"), "output is missing");
    const input = document.querySelector("textarea")!;
    input.focus();
    const gaps: number[] = [];
    let previous = performance.now();
    for (let index = 0; index < 120; index++) {
      revision++;
      input.value = `message-${index}`;
      input.dispatchEvent(new InputEvent("input", { bubbles: true, data: String(index) }));
      // A fixed-rate input workload measures event-loop delay independently
      // of compositor frame suppression in an intentionally hidden window.
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
      const now = performance.now();
      gaps.push(Math.max(0, now - previous - 16));
      previous = now;
    }
    gaps.sort((a, b) => a - b);
    responsiveness = {
      samples: gaps.length,
      eventLoopDelayP95Ms: Number(gaps[Math.floor(gaps.length * 0.95)].toFixed(2)),
      eventLoopDelayMaxMs: Number(gaps.at(-1)!.toFixed(2)),
      outputReads: requests.length,
    };
    assert(input.value === "message-119", "typing must remain usable");
    assert(responsiveness.eventLoopDelayP95Ms < 250, "background polling must not stall the renderer");
    assert(requests.every((id) => id === "task-0"), "only the open output may be polled");
  });

  flushSync(() => root?.unmount());
  await frame();
  assert(listeners.size === 0, "unmount must detach the background task listener");
  await mount();
  await frame();
  await frame();
  window.removeEventListener("unhandledrejection", onUnhandled);
  return { viewport: { width: innerWidth, height: innerHeight }, results, responsiveness, ok: results.every((result) => result.ok) };
}

Object.assign(globalThis, { backgroundTasksProbe: probe });
