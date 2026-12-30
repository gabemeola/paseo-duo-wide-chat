// Runs inside a Paseo checkout (check/run.sh copies it to packages/app/src/__duo-wide-chat__/).
// Paseo's real native viewport provider and WindowLayoutSurface render in Chromium under a real
// React Navigation container, and screens ask Paseo's own useVerticalBarUse where their buttons
// go, and Paseo's settled panel store says when the workspace list has finished sliding. Only
// the native geometry probe is stubbed. The plugin's own probe component then has to find and drive
// them, as it does in the app. Needs Paseo 0.23 or later.
import React, { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { PortalProvider } from "@gorhom/portal";
import {
  NavigationContainer,
  StackRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from "@react-navigation/native";
import { Text } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { afterEach, expect, it, vi } from "vitest";
import { createSettledPanelStore, SettledPanelContext } from "@/mobile-panels/settled-panel";
import { NativeViewportProviderView } from "@/shell-layout/native-viewport-provider";
import { WindowChromeProvider, WindowChromeSafeArea } from "@/utils/desktop-window";
import { WindowLayoutSurface, useVerticalBarUse } from "@/window-layout";
import { getStatus } from "./client/engine";
import { WideChatProbe } from "./client/probe";

vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const native = { emit: null as null | ((geometry: object) => void) };

/** Stands in for the PaseoWindowLayout native view, which reports window geometry on iOS. */
function GeometryProbe(props: { onGeometryChange: (event: never) => void }) {
  native.emit = (geometry) => props.onGeometryChange({ nativeEvent: geometry } as never);
  return null;
}

function WindowLayoutProvider({ children }: { children: ReactNode }) {
  return (
    <NativeViewportProviderView probeComponent={GeometryProbe}>
      {children}
    </NativeViewportProviderView>
  );
}

const BAR = 84;
/** Where the top bar rests on the Duo cover screen; Paseo uses it as the top inset there. */
const TOP_BAR_Y = 26;
const insets = { top: 0, left: 0, right: BAR, bottom: 0 };
const fill = { flex: 1 };

/** The geometry iOS reports on the Duo cover screen, including the system insets (0.21+). */
function geometry(edge: "trailing" | "none") {
  const { innerWidth: width, innerHeight: height } = window;
  return {
    bounds: { x: 0, y: 0, width, height },
    verticalBarEdge: edge,
    verticalBar: edge === "trailing" ? { x: width - 44, y: 100, width: 44, height: 300 } : null,
    topBar: { x: 0, y: TOP_BAR_Y, width, height: 44 },
    safeAreaInsets: {
      top: 0,
      left: 0,
      bottom: 0,
      right: edge === "trailing" ? BAR : 0,
    },
    // The clock and status icons in the column, margins included.
    occlusions: [{ x: width - BAR, y: 0, width: BAR, height: 150 }],
    divisions: [],
  };
}

function TestNavigator(props: { initialRouteName: string; children: ReactNode }) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, props);
  return (
    <NavigationContent>{descriptors[state.routes[state.index].key].render()}</NavigationContent>
  );
}
// oxlint-disable-next-line typescript/no-explicit-any -- a test navigator needs no typed params.
const Stack = createNavigatorFactory(TestNavigator as any)() as any;

/**
 * A screen that reports what its header would read: whether its buttons go in the bar and its
 * top inset. Next to it, Paseo's window chrome safe areas as headers use them (inline, keeping
 * clear of the top-right corner) and as the phone sidebar does (a gap below it).
 */
function Screen({ label }: { label: string }) {
  const barUse = useVerticalBarUse("center");
  const { top } = useSafeAreaInsets();
  return (
    <>
      <Text
        testID="screen"
        dataSet={{ bar: barUse === "nothing" ? "no" : "yes", top: String(top) }}
      >
        {label}
      </Text>
      <WindowChromeSafeArea placement="inline" testID="header-row" />
      <WindowChromeSafeArea placement="below" testID="sidebar-gap" />
    </>
  );
}

function Workspace() {
  return <Screen label="Chat" />;
}

function NewWorkspace() {
  return <Screen label="New workspace" />;
}

function Settings() {
  return <Text testID="screen">Settings</Text>;
}

const navigation = createNavigationContainerRef();
const container = document.createElement("div");
container.style.height = "100vh";
document.body.appendChild(container);
const root = createRoot(container);

interface RenderOptions {
  probe?: boolean;
  compact?: boolean;
  provider?: boolean;
  /** A new key remounts Paseo's layout provider and everything under it. */
  providerKey?: string;
}

let panels = createSettledPanelStore({ target: "agent", revision: 0 });

/** Paseo sets the settled panel once a slide has finished. */
async function settle(target: "agent" | "agent-list") {
  await act(async () => panels.setState({ target, revision: panels.getState().revision + 1 }));
}

async function render(options: RenderOptions = {}) {
  const { probe = true, compact = true, provider = true, providerKey = "a" } = options;
  const surface = (
    <SettledPanelContext.Provider value={panels}>
      <PortalProvider>
        <WindowLayoutSurface compact={compact} style={fill}>
          <Stack.Navigator initialRouteName="workspace">
            <Stack.Screen
              name="workspace"
              component={Workspace}
              initialParams={{ workspaceId: "w1" }}
            />
            <Stack.Screen name="new" component={NewWorkspace} />
            <Stack.Screen name="settings" component={Settings} />
          </Stack.Navigator>
          {probe ? <WideChatProbe layout={{ compact, platform: "ios" }} /> : null}
        </WindowLayoutSurface>
      </PortalProvider>
    </SettledPanelContext.Provider>
  );
  await act(async () =>
    root.render(
      <NavigationContainer ref={navigation}>
        <SafeAreaInsetsContext.Provider value={insets}>
          {provider ? (
            <WindowLayoutProvider key={providerKey}>
              <WindowChromeProvider>{surface}</WindowChromeProvider>
            </WindowLayoutProvider>
          ) : (
            surface
          )}
        </SafeAreaInsetsContext.Provider>
      </NavigationContainer>,
    ),
  );
}

async function emit(edge: "trailing" | "none") {
  await act(async () => native.emit?.(geometry(edge)));
}

async function go(route: "workspace" | "new" | "settings") {
  await act(async () => navigation.navigate(route as never));
}

/** The screen's padding against the bar, whether its buttons use the bar, and its top inset. */
function layout() {
  const screen = container.querySelector<HTMLElement>('[data-testid="screen"]');
  // WindowLayoutSurface is one of the screen's ancestors; it's the only one that pads.
  let padding = 0;
  for (let node = screen?.parentElement; node && node !== container; node = node.parentElement) {
    padding = Math.max(padding, parseFloat(getComputedStyle(node).paddingRight) || 0);
  }
  return {
    padding: screen ? `${padding}px` : null,
    bar: screen?.dataset.bar ?? null,
    top: screen?.dataset.top ?? null,
    clear: style("header-row")?.paddingRight ?? null,
    gap: style("sidebar-gap")?.height ?? null,
  };
}

function style(testID: string) {
  const node = container.querySelector(`[data-testid="${testID}"]`);
  return node ? getComputedStyle(node) : null;
}

const top = String(TOP_BAR_Y);
const NORMAL = {
  padding: `${BAR}px`,
  bar: "yes",
  top,
  clear: "0px",
  gap: "0px",
};
const WIDE = { padding: "0px", bar: "no", top, clear: `${BAR}px`, gap: "0px" };

afterEach(async () => {
  await act(async () => root.render(null));
  native.emit = null;
  panels = createSettledPanelStore({ target: "agent", revision: 0 });
});

it("widens the compact workspace screen and restores the bar elsewhere", async () => {
  // The sidebar mounts before iOS reports geometry, so the plugin has to find it on a retry.
  await render();
  await emit("trailing");
  await expect.poll(layout, { timeout: 5000 }).toEqual(WIDE);
  expect(getStatus().kind).toBe("working");

  await go("settings");
  await expect.poll(layout).toMatchObject({ padding: `${BAR}px` });
  expect(getStatus().kind).toBe("working");

  await go("new");
  await expect.poll(layout).toEqual(WIDE);

  await go("workspace");
  await expect.poll(layout).toEqual(WIDE);

  // A fold or rotation publishes fresh native geometry with the bar again.
  await emit("trailing");
  await expect.poll(layout).toEqual(WIDE);
});

it("gives the workspace list Paseo's layout once it has finished opening over a chat", async () => {
  await render();
  await emit("trailing");
  await expect.poll(layout, { timeout: 5000 }).toEqual(WIDE);
  await settle("agent-list");
  await expect.poll(layout).toEqual(NORMAL);
  await settle("agent");
  await expect.poll(layout).toEqual(WIDE);
});

it("recovers on its own when Paseo rebuilds its layout", async () => {
  await render();
  await emit("trailing");
  await expect.poll(layout, { timeout: 5000 }).toEqual(WIDE);
  await render({ providerKey: "b" });
  await emit("trailing");
  await expect.poll(layout, { timeout: 5000 }).toEqual(WIDE);
  expect(getStatus().kind).toBe("working");
});

it("restores the bar when the sidebar item is hidden", async () => {
  await render();
  await emit("trailing");
  await expect.poll(layout, { timeout: 5000 }).toEqual(WIDE);
  await render({ probe: false });
  await expect.poll(layout).toEqual(NORMAL);
  expect(getStatus().kind).toBe("working");
});

it("leaves wide layouts alone", async () => {
  await render({ compact: false });
  await emit("trailing");
  await expect.poll(() => getStatus().kind, { timeout: 5000 }).toBe("working");
  expect(layout()).toMatchObject({ padding: `${BAR}px`, bar: "yes" });
});

it("does nothing, without errors, when Paseo's window layout is missing", async () => {
  await render({ provider: false });
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(getStatus().kind).toBe("searching");
  expect(layout()).toMatchObject({ padding: `${BAR}px`, bar: "no" });
});
