// Paseo has no plugin API for the iPhone Duo vertical bar, so this reaches into React's tree:
//
// - Paseo keeps the window geometry iOS reports in useState and provides that same object through
//   WindowLayoutContext. In 0.19 the state lived in WindowLayoutProvider
//   (window-layout/index.ios.tsx); from 0.21 it lives in AtomicNativeViewportProvider
//   (shell-layout/native-viewport-provider.tsx), a few components above the context provider.
//   Publishing a copy without the trailing vertical bar makes Paseo lay out as if iOS reported
//   none: workspace buttons in the header. From 0.23 Paseo always pads by the horizontal safe
//   area, so the copy also zeroes the right inset. It keeps the top inset Paseo resolved for the
//   real geometry, and where that's the top bar's start (0.23) it reports the clock column as a
//   top band, so headers stop short of the clock and camera like they do on the inner screen.
// - React Navigation's container tells us whether a chat (a workspace or New workspace) is
//   showing. Other screens get the original geometry, so they keep using the bar.
// - From 0.23, Paseo's mobile panel stores say which phone panel is opening and which has
//   finished sliding in. The workspace list gets the original geometry too. It switches as the
//   list starts opening, while the list is still off screen, and back once it has fully closed:
//   the list's width follows the geometry, and changing it while the list is on screen shifts
//   the list sideways for a moment.
//
// Every step can fail on a future Paseo or React Native release. When one does, the engine
// restores the original geometry, stops, and reports why on the status screen.
import type { Context } from "react";

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Geometry {
  bounds: Rect;
  verticalBarEdge: string;
  verticalBar: unknown;
  divisions: unknown;
  /** Where a top bar rests, sent from Paseo 0.21. */
  topBar?: Rect | null;
  /** System regions such as the clock and status icons, sent from Paseo 0.21. */
  occlusions?: Rect[];
  /** The system insets, sent with the geometry from Paseo 0.21. */
  safeAreaInsets?: Insets | null;
}

/** Paseo's resolved viewport (0.21+). `windowLayout` is the geometry it was computed from. */
export interface Viewport {
  safeArea: Insets;
  windowLayout?: Geometry | null;
}

interface Route {
  name?: string;
  params?: Record<string, unknown>;
}

/** A zustand store, as Paseo's mobile panel stores are (0.23+). */
export interface Store<State = unknown> {
  getState(): State;
  subscribe(listener: () => void): () => void;
}

/** Which phone panel has finished sliding in. */
export type PanelStore = Store<{ target?: unknown }>;
/** Which phone panel is opening or open: set as a swipe or slide starts. */
export type OpeningStore = Store<unknown>;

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
  viewport: Context<Viewport | null> | null;
  panels: PanelStore | null;
  opening: OpeningStore | null;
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
/** The workspace list has finished sliding in. */
let listOpen = false;
/** The workspace list has started opening. */
let listOpening = false;
/** The workspace list has finished opening and hasn't finished closing. */
let listSettled = false;
/** What the engine saw on the last chat, for the status screen. */
let lastChat: string | null = null;
/** The settled panel Paseo last reported, for the status screen. */
let settledTarget: unknown = null;
/** The top inset Paseo resolved for the original geometry, from its viewport. */
let originalTop: number | null = null;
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

function isViewport(value: unknown): value is Viewport {
  return (
    typeof value === "object" &&
    value !== null &&
    "windowLayout" in value &&
    "safeArea" in value &&
    "fontScale" in value
  );
}

function isStore(value: unknown): value is Store {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<Store>;
  return typeof candidate.getState === "function" && typeof candidate.subscribe === "function";
}

function isPanelStore(value: unknown): value is PanelStore {
  if (!isStore(value)) return false;
  const state = value.getState();
  return typeof state === "object" && state !== null && "target" in state && "revision" in state;
}

/** The opening panel store holds a panel name, or null while every panel is closed. */
function isOpeningStore(value: unknown): value is OpeningStore {
  if (!isStore(value)) return false;
  const state = value.getState();
  return state === null || typeof state === "string";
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
function findGeometryState(provider: Fiber): GeometryState | null {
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

type GeometryState = Omit<Targets, "navigation" | "viewport" | "panels" | "opening">;

/** Walks to the root: the navigation container sits near it, above everything else. */
function findTargets(fiber: Fiber | null): Targets | null {
  let geometry: GeometryState | null = null;
  let navigation: Navigation | null = null;
  let viewport: Context<Viewport | null> | null = null;
  let panels: PanelStore | null = null;
  let opening: OpeningStore | null = null;
  let below: Fiber | null = null;
  for (let node = fiber; node; below = node, node = node.return) {
    const value = node.memoizedProps?.value;
    if (!navigation && isNavigation(value)) navigation = value;
    if (!geometry && isGeometry(value)) geometry = findGeometryState(node);
    if (!viewport && isViewport(value)) viewport = node.type as Context<Viewport | null>;
    if (!panels && isPanelStore(value)) {
      panels = value;
      // Paseo provides the opening panel store directly inside the settled one.
      const inner = below?.memoizedProps?.value;
      if (isOpeningStore(inner)) opening = inner;
    }
  }
  return geometry && navigation ? { ...geometry, navigation, viewport, panels, opening } : null;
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
  const same =
    found &&
    found.queue === targets.queue &&
    found.navigation === targets.navigation &&
    found.panels === targets.panels &&
    found.opening === targets.opening;
  if (!found || same) {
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
  const wanted = compact && onChat && !listOpen && hasBar;
  if (onChat) {
    const bar = original.verticalBar == null ? "no frame" : "with frame";
    lastChat = [
      `compact ${compact ? "yes" : "no"}`,
      `bar ${original.verticalBarEdge} (${bar})`,
      `list ${listOpen ? "open" : "closed"} (opening ${listOpening ? "yes" : "no"}, settled ${String(settledTarget)})`,
      `wide ${wanted ? "yes" : "no"}`,
    ].join(", ");
  }
  if (wanted && !withoutBar.has(current)) {
    const next = withoutTrailingBar(original);
    withoutBar.add(next);
    publish(next);
  } else if (!wanted && withoutBar.has(current)) {
    publish(original);
  }
}

function withoutTrailingBar(original: Geometry): Geometry {
  const next: Geometry = { ...original, verticalBarEdge: "none", verticalBar: null };
  const insets = original.safeAreaInsets;
  if (!insets) return next;
  const top = originalTop ?? insets.top;
  next.safeAreaInsets = { ...insets, right: 0, top };
  const bar = original.topBar;
  if (bar && top === bar.y && top > insets.top) {
    // Paseo starts the header at the top bar beside a vertical bar. Without one it does that only
    // for a top band: a system top below the top bar's start. The band then ends where the clock
    // column starts, and Paseo keeps headers clear of everything past its end. Headers use only
    // the band's width; the phone sidebar leaves a gap of its height, made of the top bar and
    // the clock column's occlusions. So the band has no height and those occlusions go.
    const end = Math.min(bar.x + bar.width, original.bounds.width - insets.right);
    next.topBar = { ...bar, width: end - bar.x, height: 0 };
    next.occlusions = original.occlusions?.filter(
      (frame) => frame.x + frame.width <= end || frame.y >= bar.y + bar.height,
    );
    next.safeAreaInsets.top = bar.y + 1;
  }
  return next;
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
    listOpen = listOpening = listSettled = false;
    reconcile();
  });
  targets = null;
  probeNode = null;
  original = null;
  originalTop = null;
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
  if (!targets)
    stop("Couldn't find Paseo's window layout. This Paseo version probably changed how it works.");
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

/** Paseo's resolved viewport changed. Remembers the top inset it chose for the real geometry. */
export function viewportChanged(viewport: Viewport | null) {
  guard(() => {
    const layout = viewport?.windowLayout;
    if (viewport && layout && !withoutBar.has(layout)) originalTop = viewport.safeArea.top;
  });
}

/** Paseo's settled panel changed: "agent-list" once the workspace list has finished opening. */
export function panelSettled(panels: PanelStore) {
  guard(() => {
    settledTarget = panels.getState().target;
    listSettled = settledTarget === "agent-list";
    listOpen = listOpening || listSettled;
    reconcile();
  });
}

/** Paseo's opening panel changed: "agent-list" from the moment the workspace list starts opening. */
export function panelOpening(opening: OpeningStore) {
  guard(() => {
    listOpening = opening.getState() === "agent-list";
    listOpen = listOpening || listSettled;
    reconcile();
  });
}
