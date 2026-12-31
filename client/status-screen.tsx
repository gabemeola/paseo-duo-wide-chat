import { SettingsCard, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useSyncExternalStore } from "react";
import { getStatus, subscribeStatus, type Status } from "./engine";

const LABELS: Record<Status["kind"], { label: string; hint: string }> = {
  idle: {
    label: "Not running",
    hint: "Open a chat on the cover screen. If it still says this, expand the Plugins group in the workspace list, and show “Wide chat on iPhone Duo” in Settings → Sidebar.",
  },
  searching: {
    label: "Starting",
    hint: "Looking for Paseo's window layout.",
  },
  working: {
    label: "Working",
    hint: "Found Paseo's window layout. The chat uses the full width on the cover screen.",
  },
  stopped: {
    label: "Stopped",
    hint: "",
  },
};

export function StatusScreen() {
  const status = useSyncExternalStore(subscribeStatus, getStatus, getStatus);
  const { label, hint } = LABELS[status.kind];
  return (
    <SettingsSection title="Status">
      <SettingsCard>
        <SettingsRow
          label={label}
          hint={
            status.kind === "stopped"
              ? `${status.reason} Hide and show the sidebar item to retry.`
              : status.kind === "working" && status.lastChat
                ? `${hint} Last chat: ${status.lastChat}.`
                : hint
          }
          testID="duo-wide-chat-status"
        />
      </SettingsCard>
    </SettingsSection>
  );
}
