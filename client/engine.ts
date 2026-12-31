// Paseo has no plugin API for the iPhone Duo vertical bar, so this reaches into React's tree:
//
// - Paseo keeps the window geometry iOS reports in useState in AtomicNativeViewportProvider
//   (shell-layout/native-viewport-provider.tsx) and provides that same object through
//   WindowLayoutContext, a few components below. On a chat the plugin publishes a copy that
//   makes Paseo lay out as if the cover screen had no clock column: no vertical bar (buttons go
//   in the header) and no right inset (Paseo pads every screen by it). The column becomes a top
//   band instead, so headers stop short of the clock.
// - React Navigation's container tells us whether a chat (a workspace or New workspace) is
//   showing. Other screens get the original geometry, so they keep using the clock column.
//
// The workspace list opened over a chat stays wide. Its width follows the geometry, and Paseo
// moves it by that width while it slides or is swiped, so switching layouts under it can't be
// made smooth.
//
// Every step can fail on a future Paseo or React Native release. When one does, the engine
// restores the original geometry, stops, and reports why on the status screen.
import type { Context } from "react";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Geometry {
  bounds: Rect;
  verticalBarEdge: string;
  verticalBar: unknown;
  divisions: unknown;
  /** Where a top bar rests. */
  topBar?: Rect | null;
  /** System regions such as the clock and status icons. */
  occlusions?: Rect[];
  /** The system insets: on the cover screen, the clock column on the right. */
  safeAreaInsets?: Insets | null;
}

interface Route {
  name?: string;
  params?: Record<string, unknown>;
}

export interface Navigation {
  getCurrentRoute(): Route | undefined;
  addListener(event: "state", listener: () => void): () => void;
}

interface Fiber {
  return: Fiber | null;
  type: unknown;
  memoizedProps: { value?: unknown; testID?: string; "data-testid"?: string } | null;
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
  | { kind: "working"; lastChat: string | null }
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
let onChat = false;
/** What the engine saw on the last chat, for the status screen. */
let lastChat: string | null = null;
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
  else if (targets || foundThisSession) next = { kind: "working", lastChat };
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
  const wanted = compact && onChat && hasBar;
  if (onChat) {
    const bar = original.verticalBar == null ? "no frame" : "with frame";
    lastChat = `compact ${compact ? "yes" : "no"}, bar ${original.verticalBarEdge} (${bar}), wide ${wanted ? "yes" : "no"}`;
  }
  if (wanted && !withoutBar.has(current)) {
    const next = withoutClockColumn(original);
    withoutBar.add(next);
    publish(next);
  } else if (!wanted && withoutBar.has(current)) {
    publish(original);
  }
}

/**
 * The geometry without the clock column. Beside a vertical bar with no system top inset, Paseo
 * starts the header at the top bar. Without a bar it does that only for a top band: a system top
 * below the top bar's start. The band ends where the column starts, and Paseo keeps headers
 * clear of everything past its end.
 *
 * In 0.23 the sidebar reserves the band's full height above the list. Keep the width for
 * chat headers, but omit the height and adjacent occlusions to avoid that gap.
 */
function withoutClockColumn(original: Geometry): Geometry {
  const next: Geometry = { ...original, verticalBarEdge: "none", verticalBar: null };
  const insets = original.safeAreaInsets;
  if (!insets) return next;
  next.safeAreaInsets = { ...insets, right: 0 };
  const bar = original.topBar;
  if (bar && insets.top === 0 && bar.y > 0) {
    const end = Math.min(bar.x + bar.width, original.bounds.width - insets.right);
    next.topBar = { ...bar, width: end - bar.x, height: 0 };
    next.occlusions = original.occlusions?.filter(
      (frame) => frame.x + frame.width <= end || frame.y >= bar.y + bar.height,
    );
    next.safeAreaInsets.top = bar.y + 1;
  }
  return next;
}

// React Native 0.86 exposes these view relationships on native refs. The plugin SDK's
// React Native types predate them.
interface NativeView {
  parentElement?: NativeView | null;
  firstElementChild?: NativeView | null;
  lastElementChild?: NativeView | null;
  nextElementSibling?: NativeView | null;
  setNativeProps?(props: { style: { marginRight: number } }): void;
}

function viewId(view: NativeView | null | undefined) {
  const props = fiberOf(view)?.memoizedProps;
  return props?.testID ?? props?.["data-testid"];
}

/** PhoneListTopView puts the logo and controls in its first row, above the Plugins group. */
function sidebarHeader(view: NativeView | null) {
  for (let depth = 0; view && depth < 16; depth++, view = view.parentElement ?? null) {
    const row = view.firstElementChild?.firstElementChild;
    if (
      viewId(row?.firstElementChild) === "sidebar-phone-logo" &&
      viewId(row?.lastElementChild) === "sidebar-phone-top-capsule"
    ) {
      return row;
    }
  }
}

/** Give the logo row and optional usage strip the same clearance as the chat header. */
export function insetSidebarControls(geometry: Geometry | null) {
  if (!geometry?.topBar || !withoutBar.has(geometry)) return;
  const { x, width } = geometry.topBar;
  const marginRight = Math.ceil(geometry.bounds.width - x - width);
  if (!(marginRight > 0 && marginRight < geometry.bounds.width)) return;

  let restore: (() => void) | undefined;
  guard(() => {
    const row = sidebarHeader(probeNode as NativeView | null);
    if (!row?.setNativeProps) return;
    // Inset the strip around the full-width usage button so Paseo can refit its meters.
    // When Usage is hidden, the next sibling is the Plugins group instead.
    const strip = row.parentElement?.nextElementSibling;
    const rows = [row];
    if (strip && viewId(strip.firstElementChild?.firstElementChild) === "sidebar-usage") {
      rows.push(strip);
    }
    const setMargin = (value: number) => {
      for (const target of rows) target.setNativeProps?.({ style: { marginRight: value } });
    };
    setMargin(marginRight);
    restore = () => setMargin(0);
  });
  return restore;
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
    onChat = false;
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
    const route = navigation.getCurrentRoute();
    onChat = typeof route?.params?.workspaceId === "string" || route?.name === "new";
    reconcile();
  });
}
