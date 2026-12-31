// Runs inside a Paseo checkout (check/run.sh copies it to packages/app/src/__duo-wide-chat__/).
// Opens and closes the workspace list with Paseo's own shell: the native viewport provider, the
// shell layout solved from the panel store the way the app's AppShellLayoutProvider does it, the
// mobile panels provider and its real slide, and the list as a MobilePanelOverlay with the
// plugin's probe inside, like the phone sidebar. Only the native geometry probe is stubbed.
// Needs Paseo 0.23 or later.
import React, { act, useMemo, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  NavigationContainer,
  StackRouter,
  createNavigatorFactory,
  useNavigationBuilder,
} from "@react-navigation/native";
import { Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { afterEach, expect, it, vi } from "vitest";
import { useCloseAgentListGesture } from "@/mobile-panels/gestures";
import { MobilePanelOverlay } from "@/mobile-panels/presentation";
import { MobilePanelsProvider, useSettledMobilePanel } from "@/mobile-panels/provider";
import { NativeViewportProviderView } from "@/shell-layout/native-viewport-provider";
import { mobilePanelTargetToShellOverlay, ShellLayoutProvider } from "@/shell-layout/provider";
import type { ShellIntent } from "@/shell-layout/types";
import { usePanelStore } from "@/stores/panel-store";
import { selectPresentedMobilePanel } from "@/stores/panel-store/state";
import { WindowLayoutSurface, useVerticalBarUse } from "@/window-layout";
import { WideChatProbe } from "./client/probe";

vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const BAR = 84;
const insets = { top: 0, left: 0, right: BAR, bottom: 0 };
const fill = { flex: 1 };
const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

const native = { emit: null as null | ((geometry: object) => void) };

function GeometryProbe(props: { onGeometryChange: (event: never) => void }) {
  native.emit = (geometry) => props.onGeometryChange({ nativeEvent: geometry } as never);
  return null;
}

/** The geometry iOS reports on the Duo cover screen. */
function geometry() {
  const { innerWidth: width, innerHeight: height } = window;
  return {
    bounds: { x: 0, y: 0, width, height },
    verticalBarEdge: "trailing",
    verticalBar: { x: width - 44, y: 100, width: 44, height: 300 },
    topBar: { x: 0, y: 26, width, height: 44 },
    safeAreaInsets: { top: 0, left: 0, bottom: 0, right: BAR },
    occlusions: [{ x: width - BAR, y: 0, width: BAR, height: 150 }],
    divisions: [],
  };
}

const COMPACT_INTENT: ShellIntent = {
  chromeEnabled: true,
  focusMode: false,
  leadingWantedDocked: false,
  leadingPreferredWidth: 320,
  trailingWantedOpen: false,
  trailingPreferredWidth: 320,
  trailingMinWidth: 240,
  centerMinWidth: 0,
  activeOverlay: "none",
  floatingHeaderEligible: true,
  hasTopLeftWindowControls: false,
  leadingUsageItemShown: false,
  leadingMounted: true,
  consumesWideTopInset: false,
};

/** Solves the shell from the panel store, as the app's AppShellLayoutProvider does. */
function Shell({ children }: { children: ReactNode }) {
  const target = usePanelStore(selectPresentedMobilePanel);
  const intent = useMemo(
    () => ({ ...COMPACT_INTENT, activeOverlay: mobilePanelTargetToShellOverlay(target) }),
    [target],
  );
  return <ShellLayoutProvider intent={intent}>{children}</ShellLayoutProvider>;
}

function TestNavigator(props: { initialRouteName: string; children: ReactNode }) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, props);
  return (
    <NavigationContent>{descriptors[state.routes[state.index].key].render()}</NavigationContent>
  );
}

const Stack = createNavigatorFactory(TestNavigator as any)() as any;

function Workspace() {
  const barUse = useVerticalBarUse("center");
  return (
    <Text testID="screen" dataSet={{ bar: barUse === "nothing" ? "no" : "yes" }}>
      Chat
    </Text>
  );
}

function WorkspaceList() {
  const { gesture } = useCloseAgentListGesture(true);
  return (
    <MobilePanelOverlay panel="agent-list" presentation="overlay" closeGesture={gesture}>
      <View style={fill}>
        <WideChatProbe layout={{ compact: true, platform: "ios" }} />
      </View>
    </MobilePanelOverlay>
  );
}

/** The layout on screen just before each slide finished, as "<settled panel>: <layout>". */
const atSettle: string[] = [];

function SettleRecorder() {
  const { target } = useSettledMobilePanel();
  const last = useRef(target);
  if (target !== last.current) {
    last.current = target;
    // Rendering, so the DOM still shows the last commit: the screen before Paseo settled.
    atSettle.push(`${target}: ${layout()}`);
  }
  return null;
}

const container = document.createElement("div");
container.style.height = "100vh";
document.body.appendChild(container);
const root = createRoot(container);
const initialPanels = usePanelStore.getState();

async function render() {
  usePanelStore.setState({ mobilePanel: { target: "agent", revision: 0 } });
  await act(async () =>
    root.render(
      <GestureHandlerRootView style={FILL}>
        <NavigationContainer>
          <SafeAreaInsetsContext.Provider value={insets}>
            <NativeViewportProviderView probeComponent={GeometryProbe}>
              <Shell>
                <MobilePanelsProvider>
                  <SettleRecorder />
                  <WindowLayoutSurface compact style={fill}>
                    <Stack.Navigator initialRouteName="workspace">
                      <Stack.Screen
                        name="workspace"
                        component={Workspace}
                        initialParams={{ workspaceId: "w1" }}
                      />
                    </Stack.Navigator>
                    <WorkspaceList />
                  </WindowLayoutSurface>
                </MobilePanelsProvider>
              </Shell>
            </NativeViewportProviderView>
          </SafeAreaInsetsContext.Provider>
        </NavigationContainer>
      </GestureHandlerRootView>,
    ),
  );
  await act(async () => native.emit?.(geometry()));
}

/** "wide" when the chat has the full width and its buttons in the header; "duo" otherwise. */
function layout() {
  const screen = container.querySelector<HTMLElement>('[data-testid="screen"]');
  let padding = 0;
  for (let node = screen?.parentElement; node && node !== container; node = node.parentElement) {
    padding = Math.max(padding, parseFloat(getComputedStyle(node).paddingRight) || 0);
  }
  if (padding === 0 && screen?.dataset.bar === "no") return "wide";
  if (padding === BAR && screen?.dataset.bar === "yes") return "duo";
  return `mixed: padding ${padding}, bar ${screen?.dataset.bar}`;
}

async function panels(action: () => void) {
  await act(async () => action());
}

/** The workspace list slides for 220ms; this is well past it. */
const SETTLED = { timeout: 3000 };

afterEach(async () => {
  await act(async () => root.render(null));
  native.emit = null;
  usePanelStore.setState(initialPanels, true);
  atSettle.length = 0;
});

const lastSettle = () => atSettle.at(-1);

it("slides the list in with Paseo's layout, and widens the chat once the list has closed", async () => {
  await render();
  await expect.poll(layout, { timeout: 5000 }).toBe("wide");

  for (let round = 0; round < 2; round += 1) {
    await panels(() => usePanelStore.getState().showMobileAgentList());
    // Switched as the list started opening, so nothing changes once it's open.
    await expect.poll(lastSettle, SETTLED).toBe("agent-list: duo");
    expect(layout()).toBe("duo");

    await panels(() => usePanelStore.getState().showMobileAgent());
    expect(layout()).toBe("duo");
    // Still Paseo's layout until the list has slid away.
    await expect.poll(lastSettle, SETTLED).toBe("agent: duo");
    await expect.poll(layout, SETTLED).toBe("wide");
  }
});

it("widens the chat after picking a workspace from the list", async () => {
  await render();
  await expect.poll(layout, { timeout: 5000 }).toBe("wide");

  for (let round = 0; round < 2; round += 1) {
    await panels(() => usePanelStore.getState().showMobileAgentList());
    await expect.poll(lastSettle, SETTLED).toBe("agent-list: duo");
    await panels(() => usePanelStore.getState().closeWorkspaceSidebar());
    await expect.poll(lastSettle, SETTLED).toBe("agent: duo");
    await expect.poll(layout, SETTLED).toBe("wide");
  }
});

it("follows the list when it snaps open without sliding", async () => {
  await render();
  await expect.poll(layout, { timeout: 5000 }).toBe("wide");
  await panels(() => usePanelStore.getState().snapMobileAgentList());
  await expect.poll(layout, SETTLED).toBe("duo");
  await panels(() => usePanelStore.getState().showMobileAgent());
  await expect.poll(layout, SETTLED).toBe("wide");
});
