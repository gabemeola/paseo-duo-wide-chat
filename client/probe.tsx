import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  attach,
  geometryChanged,
  giveUp,
  insetSidebarControls,
  mountProbe,
  routeChanged,
  setCompact,
  subscribeTargets,
  unmountProbe,
  type Targets,
} from "./engine";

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
  useLayoutEffect(() => insetSidebarControls(geometry), [geometry]);
  useEffect(geometryChanged, [geometry]);
  useEffect(() => {
    const { navigation } = targets;
    routeChanged(navigation);
    return navigation.addListener("state", () => routeChanged(navigation));
  }, [targets]);
  return null;
}

// Absolute and transparent, so the sidebar row takes no room and shows nothing.
const probeStyle = { position: "absolute", width: 1, height: 1, opacity: 0 } as const;
