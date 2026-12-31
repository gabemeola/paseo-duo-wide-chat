import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  attach,
  geometryChanged,
  giveUp,
  mountProbe,
  panelOpening,
  panelSettled,
  routeChanged,
  setCompact,
  subscribeTargets,
  unmountProbe,
  viewportChanged,
  type Targets,
  type Viewport,
} from "./engine";

// Stand-ins for Paseo versions without these contexts, so the hooks above stay unconditional.
const NoViewport = createContext<Viewport | null>(null);

/** Paseo can mount the sidebar before iOS reports the window geometry, so the search retries. */
const SEARCH_INTERVAL_MS = 1000;
const SEARCH_ATTEMPTS = 30;

/**
 * Renders nothing visible. The compact sidebar stays mounted on iOS, so this sidebar item keeps the
 * engine running while the app is open. Hiding the item in Settings > Sidebar turns the plugin off.
 */
export function WideChatProbe({ layout }: Pick<PluginSidebarItemProps, "layout">) {
  const node = useRef<View>(null);
  const [targets, setTargets] = useState<Targets | null>(null);

  useEffect(() => {
    mountProbe();
    const unsubscribe = subscribeTargets(setTargets);
    return () => {
      unsubscribe();
      unmountProbe();
    };
  }, []);

  useEffect(() => {
    setCompact(layout.compact && layout.platform === "ios");
  }, [layout.compact, layout.platform]);

  useEffect(() => {
    if (targets) return;
    let attempts = 0;
    function search() {
      const found = attach(node.current);
      if (found) setTargets(found);
      return found !== null;
    }
    if (search()) return;
    const timer = setInterval(() => {
      attempts += 1;
      if (search()) clearInterval(timer);
      else if (attempts >= SEARCH_ATTEMPTS) {
        clearInterval(timer);
        giveUp();
      }
    }, SEARCH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [targets]);

  return (
    <View ref={node} pointerEvents="none" style={probeStyle}>
      {targets ? <Watcher targets={targets} /> : null}
    </View>
  );
}

function Watcher({ targets }: { targets: Targets }) {
  const geometry = useContext(targets.context);
  const viewport = useContext(targets.viewport ?? NoViewport);
  // Order matters: the top inset for the real geometry must be known before widening.
  useEffect(() => viewportChanged(viewport), [viewport]);
  useEffect(geometryChanged, [geometry]);
  useEffect(() => {
    const { navigation } = targets;
    routeChanged(navigation);
    return navigation.addListener("state", () => routeChanged(navigation));
  }, [targets]);
  useEffect(() => {
    const { panels } = targets;
    if (!panels) return undefined;
    panelSettled(panels);
    return panels.subscribe(() => panelSettled(panels));
  }, [targets]);
  useEffect(() => {
    const { opening } = targets;
    if (!opening) return undefined;
    panelOpening(opening);
    return opening.subscribe(() => panelOpening(opening));
  }, [targets]);
  return null;
}

// Absolute and transparent, so the sidebar row takes no room and shows nothing.
const probeStyle = { position: "absolute", width: 1, height: 1, opacity: 0 } as const;
