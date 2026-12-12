// Paseo has no plugin API for the iPhone Duo vertical bar, so this reaches into React's tree:
//
// - Paseo keeps the window geometry iOS reports in useState and provides that same object through
//   WindowLayoutContext. In 0.19 the state lived in WindowLayoutProvider
//   (window-layout/index.ios.tsx); from 0.21 it lives in AtomicNativeViewportProvider
//   (shell-layout/native-viewport-provider.tsx), a few components above the context provider. Publishing a copy without the
//   trailing vertical bar makes Paseo lay out as if iOS reported none: workspace buttons in the
//   header and no side padding.
// - React Navigation's container tells us whether a workspace (chat) screen is showing. Other
//   screens get the original geometry, so they keep clearing the bar.
//
// Every step can fail on a future Paseo or React Native release. When one does, the engine
// restores the original geometry, stops, and reports why on the status screen.
import type { Context } from "react";

export interface Geometry {
  verticalBarEdge: string;
  verticalBar: unknown;
  divisions: unknown;
}

interface Route {
  params?: Record<string, unknown>;
}

export interface Navigation {
  getCurrentRoute(): Route | undefined;
  addListener(event: "state", listener: () => void): () => void;
}

interface Fiber {
  return: Fiber | null;
  type: unknown;
  memoizedProps: { value?: unknown } | null;
  memoizedState: Hook | null;
}

interface Hook {
  queue: HookQueue | null;
  next: Hook | null;
}

interface HookQueue {
  dispatch?: unknown;
  lastRenderedState?: unknown;
}

export interface Targets {
  /** The geometry state's hook queue. A different queue means Paseo rebuilt its layout. */
  queue: object;
  context: Context<Geometry | null>;
  read(): Geometry;
  publish(geometry: Geometry): void;
  navigation: Navigation;
}

/**
 * Settings screens render without the sidebar, so the probe is unmounted whenever the status screen
 * shows. "working" therefore means the targets were found this session, not that a chat is wide.
 */
export type Status =
  | { kind: "idle" }
  | { kind: "searching" }
  | { kind: "working" }
  | { kind: "stopped"; reason: string };

/**
 * How long Paseo gets to render a published geometry, per attempt. The first render can be slow
 * while the app starts on a phone, and Paseo can rebuild its layout state, so each miss searches
 * again and waits longer before the engine gives up.
 */
const APPLY_WAITS_MS = [1500, 3000, 6000];
/** More publishes than this within PUBLISH_WINDOW_MS means Paseo keeps undoing the change. */
const MAX_PUBLISHES = 20;
const PUBLISH_WINDOW_MS = 5000;

let targets: Targets | null = null;
let probeNode: unknown = null;
let probes = 0;
let compact = false;
let onWorkspace = false;
let original: Geometry | null = null;
let stopReason: string | null = null;
let foundThisSession = false;
let publishTimes: number[] = [];
const withoutBar = new WeakSet<Geometry>();

let status: Status = { kind: "idle" };
const listeners = new Set<() => void>();

export function getStatus(): Status {
  return status;
}

export function subscribeStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function updateStatus() {
  let next: Status;
  if (stopReason) next = { kind: "stopped", reason: stopReason };
  else if (probes > 0 && !targets) next = { kind: "searching" };
  else if (targets || foundThisSession) next = { kind: "working" };
  else next = { kind: "idle" };
  if (JSON.stringify(next) === JSON.stringify(status)) return;
  status = next;
  for (const listener of listeners) listener();
}

/** The window geometry iOS reports. Paseo's viewport snapshot has the same bar fields but no `bounds`. */
function isGeometry(value: unknown): value is Geometry {
  return (
    typeof value === "object" &&
    value !== null &&
    "bounds" in value &&
    "verticalBarEdge" in value &&
    "divisions" in value
  );
}

function isNavigation(value: unknown): value is Navigation {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<Navigation>;
  return (
    typeof candidate.getCurrentRoute === "function" && typeof candidate.addListener === "function"
  );
}

/** React Native keeps the fiber on the view; react-dom (web, browser tests) on a keyed property. */
function fiberOf(node: unknown): Fiber | null {
  if (typeof node !== "object" || node === null) return null;
  const record = node as Record<string, unknown>;
  const handle = record.__internalInstanceHandle;
  if (handle) return handle as Fiber;
  const key = Object.keys(record).find((name) => name.startsWith("__reactFiber$"));
  return key ? (record[key] as Fiber) : null;
}

// Closures here capture function parameters only: Hermes gave a closure over a loop-body `const`
// in findTargets the wrong binding.
function geometryState(context: Context<Geometry | null>, queue: HookQueue) {
  const dispatch = queue.dispatch as (geometry: Geometry) => void;
  return {
    queue,
    context,
    read: () => queue.lastRenderedState as Geometry,
    publish: (geometry: Geometry) => dispatch(geometry),
  };
}

/** How many components above the context provider to search for the state that feeds it. */
const STATE_SEARCH_DEPTH = 12;

/** The state hook holding the exact geometry object `provider` provides, in an ancestor. */
function findGeometryState(provider: Fiber): Omit<Targets, "navigation"> | null {
  const provided = provider.memoizedProps?.value;
  let node = provider.return;
  for (let depth = 0; node && depth < STATE_SEARCH_DEPTH; depth += 1, node = node.return) {
    for (let hook = hookList(node); hook; hook = hook.next) {
      const queue = hook.queue;
      if (queue && typeof queue.dispatch === "function" && queue.lastRenderedState === provided) {
        return geometryState(provider.type as Context<Geometry | null>, queue);
      }
    }
  }
  return null;
}

/** A function component's hooks; host, context and class fibers keep other things here. */
function hookList(node: Fiber): Hook | null {
  const state: unknown = node.memoizedState;
  return typeof state === "object" && state !== null && "next" in state && "queue" in state
    ? (state as Hook)
    : null;
}

function findTargets(fiber: Fiber | null): Targets | null {
  let geometry: Omit<Targets, "navigation"> | null = null;
  let navigation: Navigation | null = null;
  for (let node = fiber; node && !(geometry && navigation); node = node.return) {
    const value = node.memoizedProps?.value;
    if (!navigation && isNavigation(value)) navigation = value;
    if (!geometry && isGeometry(value)) geometry = findGeometryState(node);
  }
  return geometry && navigation ? { ...geometry, navigation } : null;
}

function stop(reason: string) {
  try {
    const current = targets?.read();
    if (targets && original && current && withoutBar.has(current)) targets.publish(original);
  } catch {
    // Nothing left to restore with.
  }
  stopReason = reason;
  updateStatus();
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Runs one engine step; any failure stops the engine instead of reaching Paseo. */
function guard(step: () => void) {
  if (stopReason) return;
  try {
    step();
  } catch (error) {
    stop(`Unexpected error: ${message(error)}`);
  }
  updateStatus();
}

const targetListeners = new Set<(found: Targets) => void>();

/** Calls `listener` when a fresh search finds different targets, so the probe can rewire. */
export function subscribeTargets(listener: (found: Targets) => void): () => void {
  targetListeners.add(listener);
  return () => targetListeners.delete(listener);
}

/** Searches again from the probe. Returns whether Paseo's layout state was rebuilt. */
function refreshTargets(): boolean {
  if (!targets) return false;
  const found = findTargets(fiberOf(probeNode));
  if (!found || (found.queue === targets.queue && found.navigation === targets.navigation)) {
    return false;
  }
  targets = found;
  for (const listener of targetListeners) listener(found);
  return true;
}

function publish(next: Geometry, attempt = 0) {
  if (!targets) return;
  const now = Date.now();
  publishTimes = publishTimes.filter((time) => now - time < PUBLISH_WINDOW_MS);
  publishTimes.push(now);
  if (publishTimes.length > MAX_PUBLISHES) {
    stop("Paseo kept resetting the layout.");
    return;
  }
  const before = targets.read();
  targets.publish(next);
  setTimeout(() => {
    guard(() => {
      if (!targets || targets.read() !== before) return;
      if (refreshTargets()) {
        reconcile();
      } else if (attempt + 1 < APPLY_WAITS_MS.length) {
        publish(next, attempt + 1);
      } else {
        stop("Paseo didn't apply the layout change.");
      }
    });
  }, APPLY_WAITS_MS[attempt]);
}

function reconcile() {
  if (!targets) return;
  const current = targets.read();
  if (!withoutBar.has(current)) original = current;
  if (!original) return;
  const hasBar = original.verticalBarEdge === "trailing" && original.verticalBar != null;
  const wanted = compact && onWorkspace && hasBar;
  if (wanted && !withoutBar.has(current)) {
    const next = { ...original, verticalBarEdge: "none", verticalBar: null };
    withoutBar.add(next);
    publish(next);
  } else if (!wanted && withoutBar.has(current)) {
    publish(original);
  }
}

/** A probe mounted. Starts the engine afresh, so hiding and showing the item retries after a stop. */
export function mountProbe() {
  probes += 1;
  stopReason = null;
  publishTimes = [];
  updateStatus();
}

/** A probe unmounted. The last one restores the original geometry and forgets the targets. */
export function unmountProbe() {
  probes -= 1;
  if (probes > 0) return;
  guard(() => {
    onWorkspace = false;
    reconcile();
  });
  targets = null;
  probeNode = null;
  original = null;
  updateStatus();
}

/** Looks for the targets from a mounted view. Returns them once found. */
export function attach(node: unknown): Targets | null {
  guard(() => {
    probeNode = node;
    if (!targets) targets = findTargets(fiberOf(node));
    if (targets) foundThisSession = true;
  });
  return stopReason ? null : targets;
}

export function giveUp() {
  if (!targets) stop("Couldn't find Paseo's window layout. This Paseo version probably changed how it works.");
}

export function setCompact(value: boolean) {
  guard(() => {
    compact = value;
    reconcile();
  });
}

export function geometryChanged() {
  guard(reconcile);
}

export function routeChanged(navigation: Navigation) {
  guard(() => {
    refreshTargets();
    onWorkspace = typeof navigation.getCurrentRoute()?.params?.workspaceId === "string";
    reconcile();
  });
}
