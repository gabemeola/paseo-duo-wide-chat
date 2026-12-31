// Runs inside a Paseo checkout (check/run.sh copies it to packages/app/src/__duo-wide-chat__/).
// Opens and closes the workspace list with Paseo's own shell: the native viewport provider, the
// shell layout solved from the panel store the way the app's AppShellLayoutProvider does it, the
// mobile panels provider and its real slide, and the list as a MobilePanelOverlay with the
// plugin's probe inside. For the header check we mount Paseo's PhoneListTopView and Plugins
// group with stand-ins for the menus, plugin host and native view methods.
// The list's width follows the geometry and Paseo slides it by that width, so the layout must
// not change while the list is on screen. Needs Paseo 0.23 or later.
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
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { PhoneListTopView } from "@/components/sidebar/phone";
import { useSidebarCollapsedSectionsStore } from "@/stores/sidebar-collapsed-sections-store";
import { useCloseAgentListGesture } from "@/mobile-panels/gestures";
import { MobilePanelOverlay } from "@/mobile-panels/presentation";
import { MobilePanelsProvider, useSettledMobilePanel } from "@/mobile-panels/provider";
import { NativeViewportProviderView } from "@/shell-layout/native-viewport-provider";
import { mobilePanelTargetToShellOverlay, ShellLayoutProvider } from "@/shell-layout/provider";
import type { ShellIntent } from "@/shell-layout/types";
import type { PluginSidebarNavItem } from "@/sidebar-nav";
import { usePanelStore } from "@/stores/panel-store";
import { selectPresentedMobilePanel } from "@/stores/panel-store/state";
import { UsageItemButton } from "@/usage/sidebar-item";
import type { UsageSidebarItemState } from "@/usage/pinned";
import { WindowLayoutSurface, useVerticalBarUse } from "@/window-layout";
import { WideChatProbe } from "./client/probe";

vi.stubGlobal("React", React);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

let showUsage = false;
const usage: UsageSidebarItemState = {
  kind: "summary",
  complete: true,
  sources: [{
    key: "account",
    icon: null,
    tag: null,
    hasError: false,
    values: ["5h", "wk"].map((key) => ({
      key,
      label: `Usage ${key}`,
      valueText: "98%",
      shortLabel: key,
      compactLabel: key,
      meter: { percent: 98, tone: "default" },
    })),
  }],
};

vi.mock(import("@/usage"), async (original) => ({
  ...(await original()),
  useUsageInSidebar: () => ({ inSidebar: showUsage, setInSidebar: vi.fn() }),
  UsageSidebarItem: () => (
    <UsageItemButton label="Usage" state={usage} errorLabel="Error" onPress={vi.fn()} />
  ),
}));
vi.mock(import("@/plugins/sidebar-items"), async (original) => ({
  ...(await original()),
  PluginSidebarItem: () => <WideChatProbe layout={{ compact: true, platform: "ios" }} />,
}));
vi.mock(import("@/components/sidebar/display-preferences/menu"), async (original) => ({
  ...(await original()),
  SidebarDisplayPreferencesMenu: () => <View style={{ width: 40 }} />,
}));
vi.mock(import("@/components/sidebar/phone/internal/floating-controls"), async (original) => ({
  ...(await original()),
  PhoneHostsButton: () => <View style={{ width: 40 }} />,
}));

beforeAll(async () => {
  await page.viewport(458, 678);
});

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
function geometry(right = BAR) {
  const { innerWidth: width, innerHeight: height } = window;
  return {
    bounds: { x: 0, y: 0, width, height },
    verticalBarEdge: "trailing",
    verticalBar: { x: width - 44, y: 100, width: 44, height: 300 },
    topBar: { x: 0, y: 26, width, height: 44 },
    safeAreaInsets: { top: 0, left: 0, bottom: 0, right },
    occlusions: [{ x: width - right, y: 0, width: right, height: 150 }],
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

const sidebarItem: PluginSidebarNavItem = {
  kind: "plugin",
  key: "wide-chat",
  visible: true,
  group: {
    kind: "item",
    key: "wide-chat",
    pluginId: "duo-wide-chat",
    contributionId: "wide-chat",
    title: "Wide chat",
    targets: [],
  },
};

function WorkspaceList({ header }: { header: boolean }) {
  const { gesture } = useCloseAgentListGesture(true);
  const inBar = useVerticalBarUse("leading") === "everything";
  return (
    <MobilePanelOverlay panel="agent-list" presentation="overlay" closeGesture={gesture}>
      <View style={fill}>
        {header ? (
          <PhoneListTopView
            controlsInVerticalBar={inBar}
            plugins={[sidebarItem]}
            actions={{
              closeSidebar: vi.fn(),
              onAddProject: vi.fn(),
              onSettings: vi.fn(),
              onAddHost: vi.fn(),
              onManageHosts: vi.fn(),
              onOpenHostSettings: vi.fn(),
            }}
          />
        ) : (
          <WideChatProbe layout={{ compact: true, platform: "ios" }} />
        )}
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

async function render({ header = false, withUsage = false } = {}) {
  showUsage = withUsage;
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
                    <WorkspaceList header={header} />
                  </WindowLayoutSurface>
                </MobilePanelsProvider>
              </Shell>
            </NativeViewportProviderView>
          </SafeAreaInsetsContext.Provider>
        </NavigationContainer>
      </GestureHandlerRootView>,
    ),
  );
  if (header) {
    // Fabric exposes the committed testID on the instance handle. React Native Web uses
    // data-testid instead. Simulate native style updates on the two header rows.
    const logo = container.querySelector<HTMLElement>('[data-testid="sidebar-phone-logo"]')!;
    const trigger = container.querySelector('[data-testid="sidebar-usage"]');
    for (const row of [logo.parentElement, trigger?.parentElement?.parentElement]) {
      if (!row) continue;
      Object.assign(row, {
        setNativeProps({ style }: { style: { marginRight: number } }) {
          row.style.marginRight = `${style.marginRight}px`;
        },
      });
    }
  }
  await act(async () => native.emit?.(geometry()));
}

/** "wide" when the chat has the full width and its buttons in the header; "duo" otherwise. */
function layout(stockPadding = BAR) {
  const screen = container.querySelector<HTMLElement>('[data-testid="screen"]');
  let padding = 0;
  for (let node = screen?.parentElement; node && node !== container; node = node.parentElement) {
    padding = Math.max(padding, parseFloat(getComputedStyle(node).paddingRight) || 0);
  }
  if (padding === 0 && screen?.dataset.bar === "no") return "wide";
  if (padding === stockPadding && screen?.dataset.bar === "yes") return "duo";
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

it("keeps the sidebar controls left of the clock without narrowing the list", async () => {
  await render({ header: true });
  await expect.poll(layout, { timeout: 5000 }).toBe("wide");
  await panels(() => usePanelStore.getState().showMobileAgentList());
  await expect.poll(lastSettle, SETTLED).toBe("agent-list: wide");
  const logo = container.querySelector<HTMLElement>('[data-testid="sidebar-phone-logo"]')!;
  // Paseo replaces the capsule when it receives a new native layout.
  const controls = () =>
    container.querySelector('[data-testid="sidebar-phone-top-capsule"]')?.getBoundingClientRect();
  const row = logo.parentElement!;
  const list = row.parentElement!;
  const { left, top } = logo.getBoundingClientRect();
  const width = list.getBoundingClientRect().width;
  expect(width).toBe(window.innerWidth);
  const right = controls()!.right;
  expect(right).toBeLessThanOrEqual(list.getBoundingClientRect().right - BAR);
  expect(controls()!.left).toBeGreaterThan(logo.getBoundingClientRect().right);

  await act(async () => native.emit?.(geometry(BAR + 12)));
  await expect.poll(() => controls()?.right).toBe(right - 12);
  expect(list.getBoundingClientRect().width).toBe(width);
  expect(logo.getBoundingClientRect()).toMatchObject({ left, top });

  await act(async () => useSidebarCollapsedSectionsStore.setState({ collapsedPlugins: true }));
  await expect.poll(() => layout(BAR + 12)).toBe("duo");
  expect(getComputedStyle(row).marginRight).toBe("0px");
  await act(async () => useSidebarCollapsedSectionsStore.setState({ collapsedPlugins: false }));
  await expect.poll(layout).toBe("wide");
  expect(logo.getBoundingClientRect().left).toBe(left);
  expect(getComputedStyle(row).marginRight).toBe(`${BAR + 12}px`);
});

it("fits both usage meters and labels beside the clock without shifting their left edge", async () => {
  await render({ header: true, withUsage: true });
  await expect.poll(layout, { timeout: 5000 }).toBe("wide");
  await panels(() => usePanelStore.getState().showMobileAgentList());
  await expect.poll(lastSettle, SETTLED).toBe("agent-list: wide");

  const button = container.querySelector('[data-testid="sidebar-usage"]')!;
  const weekly = () => button.querySelectorAll('[data-testid="sidebar-usage-pinned-value"]')[1];
  await expect.poll(() => weekly()?.textContent).toContain("wk");
  expect(button.querySelectorAll('[data-testid="sidebar-usage-meter"]')).toHaveLength(2);
  const { left, right } = button.getBoundingClientRect();
  expect(right).toBeLessThanOrEqual(window.innerWidth - BAR);
  expect(weekly().getBoundingClientRect().right).toBeLessThanOrEqual(right);

  await act(async () => native.emit?.(geometry(BAR + 12)));
  await expect.poll(() => button.getBoundingClientRect().right).toBe(right - 12);
  expect(button.getBoundingClientRect().left).toBe(left);
  expect(weekly().getBoundingClientRect().right).toBeLessThanOrEqual(right - 12);
  await act(async () => useSidebarCollapsedSectionsStore.setState({ collapsedPlugins: true }));
  expect(getComputedStyle(button.parentElement!.parentElement!).marginRight).toBe("0px");
  await act(async () => useSidebarCollapsedSectionsStore.setState({ collapsedPlugins: false }));
  await expect.poll(() => button.getBoundingClientRect().right).toBe(right - 12);
});

it("keeps the chat and the list wide while the list opens and closes", async () => {
  await render();
  await expect.poll(layout, { timeout: 5000 }).toBe("wide");

  for (let round = 0; round < 2; round += 1) {
    await panels(() => usePanelStore.getState().showMobileAgentList());
    await expect.poll(lastSettle, SETTLED).toBe("agent-list: wide");
    expect(layout()).toBe("wide");

    await panels(() => usePanelStore.getState().showMobileAgent());
    await expect.poll(lastSettle, SETTLED).toBe("agent: wide");
    expect(layout()).toBe("wide");
  }
});

it("keeps the chat wide when picking a workspace from the list", async () => {
  await render();
  await expect.poll(layout, { timeout: 5000 }).toBe("wide");

  for (let round = 0; round < 2; round += 1) {
    await panels(() => usePanelStore.getState().showMobileAgentList());
    await expect.poll(lastSettle, SETTLED).toBe("agent-list: wide");
    await panels(() => usePanelStore.getState().closeWorkspaceSidebar());
    await expect.poll(lastSettle, SETTLED).toBe("agent: wide");
    expect(layout()).toBe("wide");
  }
});
