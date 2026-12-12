// Runs inside a Paseo checkout (check/run.sh copies it to packages/app/src/__duo-wide-chat__/).
// Paseo's real native viewport provider, WindowLayoutSurface and WindowLayoutActions render in
// Chromium under a real React Navigation container; only the native geometry probe is stubbed.
// The plugin's own probe component then has to find and drive them, as it does in the app.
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
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, expect, it, vi } from "vitest";
import { NativeViewportProviderView } from "@/shell-layout/native-viewport-provider";
import { WindowLayoutActions, WindowLayoutActionsHost, WindowLayoutSurface } from "@/window-layout";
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
    <NativeViewportProviderView probeComponent={GeometryProbe}>{children}</NativeViewportProviderView>
  );
}

const BAR = 84;
const insets = { top: 0, left: 0, right: BAR, bottom: 0 };
const fill = { flex: 1 };

function geometry(edge: "trailing" | "none") {
  const { innerWidth: width, innerHeight: height } = window;
  return {
    bounds: { x: 0, y: 0, width, height },
    verticalBarEdge: edge,
    verticalBar: edge === "trailing" ? { x: width - 44, y: 100, width: 44, height: 300 } : null,
    occlusions: [],
    divisions: [],
  };
}

function TestNavigator(props: { initialRouteName: string; children: ReactNode }) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, props);
  return <NavigationContent>{descriptors[state.routes[state.index].key].render()}</NavigationContent>;
}
// oxlint-disable-next-line typescript/no-explicit-any -- a test navigator needs no typed params.
const Stack = createNavigatorFactory(TestNavigator as any)() as any;

function Workspace() {
  return (
    <>
      <Text testID="screen">Chat</Text>
      <WindowLayoutActions active>
        <Text>Explorer</Text>
      </WindowLayoutActions>
    </>
  );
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

async function render(options: RenderOptions = {}) {
  const { probe = true, compact = true, provider = true, providerKey = "a" } = options;
  const surface = (
    <PortalProvider>
      <WindowLayoutActionsHost />
      <WindowLayoutSurface compact={compact} style={fill}>
        <Stack.Navigator initialRouteName="workspace">
          <Stack.Screen name="workspace" component={Workspace} initialParams={{ workspaceId: "w1" }} />
          <Stack.Screen name="settings" component={Settings} />
        </Stack.Navigator>
        {probe ? <WideChatProbe layout={{ compact, platform: "ios" }} /> : null}
      </WindowLayoutSurface>
    </PortalProvider>
  );
  await act(async () =>
    root.render(
      <NavigationContainer ref={navigation}>
        <SafeAreaInsetsContext.Provider value={insets}>
          {provider ? <WindowLayoutProvider key={providerKey}>{surface}</WindowLayoutProvider> : surface}
        </SafeAreaInsetsContext.Provider>
      </NavigationContainer>,
    ),
  );
}

async function emit(edge: "trailing" | "none") {
  await act(async () => native.emit?.(geometry(edge)));
}

async function go(route: "workspace" | "settings") {
  await act(async () => navigation.navigate(route as never));
}

/** The screen's padding against the bar, and whether the workspace buttons sit in the bar. */
function layout() {
  const screen = container.querySelector('[data-testid="screen"]');
  const surface = screen?.parentElement;
  return {
    padding: surface ? getComputedStyle(surface).paddingRight : null,
    barButtons: document.querySelectorAll('[data-testid="workspace-vertical-actions"]').length,
  };
}

const NORMAL = { padding: `${BAR}px`, barButtons: 1 };
const WIDE = { padding: "0px", barButtons: 0 };

afterEach(async () => {
  await act(async () => root.render(null));
  native.emit = null;
});

it("widens the compact workspace screen and restores the bar elsewhere", async () => {
  // The sidebar mounts before iOS reports geometry, so the plugin has to find it on a retry.
  await render();
  await emit("trailing");
  await expect.poll(layout, { timeout: 5000 }).toEqual(WIDE);
  expect(getStatus().kind).toBe("working");

  await go("settings");
  await expect.poll(layout).toEqual({ padding: `${BAR}px`, barButtons: 0 });
  expect(getStatus().kind).toBe("working");

  await go("workspace");
  await expect.poll(layout).toEqual(WIDE);

  // A fold or rotation publishes fresh native geometry with the bar again.
  await emit("trailing");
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
  expect(layout()).toEqual(NORMAL);
});

it("does nothing, without errors, when Paseo's window layout is missing", async () => {
  await render({ provider: false });
  await new Promise((resolve) => setTimeout(resolve, 2500));
  expect(getStatus().kind).toBe("searching");
  expect(layout()).toEqual({ padding: "0px", barButtons: 0 });
});
