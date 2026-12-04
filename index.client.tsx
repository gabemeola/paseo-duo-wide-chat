import type { PluginClientContext } from "@getpaseo/plugin/client";
import { WideChatProbe } from "./client/probe";
import { StatusScreen } from "./client/status-screen";

export default function contribute(client: PluginClientContext) {
  const removeProbe = client.addSidebarHeaderItem({
    id: "wide-chat",
    title: "Wide chat on iPhone Duo",
    Component: WideChatProbe,
  });
  const removeStatus = client.addSettingsScreen({
    id: "status",
    title: "Status",
    icon: "Smartphone",
    Component: StatusScreen,
  });
  return () => {
    removeProbe();
    removeStatus();
  };
}
