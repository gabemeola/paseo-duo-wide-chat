# Wide chat on iPhone Duo

A [Paseo](https://github.com/getpaseo/paseo) plugin that gives the chat the full width of the iPhone Duo cover screen.

Since Paseo v0.16.0, the cover screen keeps a column on the right for the iOS clock and status icons. The workspace buttons (tab count, `…` and Explorer) sit in that column, and the chat ends before it. With this plugin, the chat looks as it did in v0.15.0:

- The workspace buttons sit in the header.
- The chat and composer use the full width.
- The clock overlaps the top-right corner of the chat.

Only the chat changes. Settings, the sidebar's close button and other screens still leave room for the clock column. Unfolded layouts stay as they are.

iPhone Duo simulator, cover screen, Paseo v0.19.1:

| Chat without the plugin | Chat with the plugin | Settings with the plugin |
| --- | --- | --- |
| <img src="docs/chat-without-plugin.png" width="233" alt="Chat ending before the clock column, with the workspace buttons in the column"> | <img src="docs/chat-with-plugin.png" width="233" alt="Chat at full width, with the workspace buttons in the header"> | <img src="docs/settings-with-plugin.png" width="233" alt="Appearance settings still clearing the clock column"> |

| Header menu with the plugin | Settings → Sidebar | Plugin status |
| --- | --- | --- |
| <img src="docs/header-menu.png" width="233" alt="Workspace actions menu opened from the header button"> | <img src="docs/sidebar-setting.png" width="233" alt="Sidebar settings with the Wide chat on iPhone Duo switch"> | <img src="docs/status.png" width="233" alt="Plugin page showing the status Working"> |

I first asked for this in [discussion #10015](https://github.com/getpaseo/paseo/discussions/10015) and sent [PR #11237](https://github.com/getpaseo/paseo/pull/11237) to add it as a setting. Paseo takes features through discussions, not pull requests, so the PR was closed and this plugin does the same job in the meantime.

## Install

Plugins must be on for your daemon (`"pluginsEnabled": true` in its `config.json`, then `paseo reload`). Then:

```bash
paseo plugin install github:gabemeola/paseo-duo-wide-chat
```

Open Paseo on the phone and allow the plugin when asked.

## Turn it off

Hide **Wide chat on iPhone Duo** in **Settings → Sidebar**. The column comes back straight away. Show it again to turn the plugin back on.

## Status

The **Status** section on the plugin's page (**Settings → Plugins → Wide chat on iPhone Duo**) shows whether it's working:

| Status      | Meaning                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------- |
| Not running | No chat has been opened since the app started, or the sidebar item is hidden.             |
| Starting    | Looking for Paseo's window layout. It retries for 30 seconds.                             |
| Working     | It found Paseo's window layout and widens the chat on the cover screen.                    |
| Stopped     | Something didn't match this Paseo version. The reason is shown, and the layout is restored. |

Settings screens don't show the sidebar, so the plugin pauses while you're there. **Working** means it ran on a chat earlier in this session.

## How it works

Paseo has no plugin API for this, so the plugin reaches into React's tree. Some future Paseo release will break it. When that happens, it puts Paseo's normal layout back and reports **Stopped**.

1. The plugin adds an invisible sidebar item. On iOS the compact sidebar stays mounted, so the item runs while the app is open.
2. From that item's view, it walks up React's tree to:
   - `WindowLayoutProvider`, which holds the window geometry iOS reports, in `useState`;
   - React Navigation's container, which says which screen is showing.
3. On a workspace screen in a compact layout, it sets that state to a copy of the geometry without the trailing vertical bar. Paseo then lays out as if iOS reported no bar. On any other screen it sets the original back.

The plugin stops when:

- it can't find both targets within 30 seconds;
- Paseo doesn't render a layout change the plugin made;
- Paseo undoes the plugin's change more than 20 times in 5 seconds;
- any step throws.

## Checking a new Paseo release

No simulator needed:

```bash
check/run.sh          # latest Paseo release
check/run.sh v0.20.0  # a specific tag, branch or commit
```

The script clones Paseo into `.cache/paseo` and does two things:

1. It lists what changed since the last validated release (`check/baseline`) in the code the plugin depends on (`check/watched-paths`), plus the React, React Native and React Navigation versions. If nothing there changed, the plugin will very likely still work.
2. It runs `check/duo-wide-chat.browser.test.tsx` inside that checkout, in Chromium. The test renders Paseo's real iOS `WindowLayoutProvider`, `WindowLayoutSurface` and `WindowLayoutActions` under a real React Navigation container. Only the native geometry probe is stubbed. The plugin's own code then has to:
   - widen the workspace screen;
   - put the column back on Settings;
   - keep up when a fold or rotation sends new geometry;
   - turn off cleanly;
   - leave wide layouts alone;
   - do nothing when Paseo's layout provider is missing.

The first run installs Paseo's dependencies and downloads Chromium, which takes a few minutes. Everything goes under `.cache/`, including the browser, so your shared Playwright cache isn't touched. After that a run takes about 10 seconds. GitHub Actions runs the check weekly against the latest release, on every push, and on demand with a chosen Paseo ref.

When a release passes, put its tag in `check/baseline`.

What the check doesn't cover:

- React Native's internal fiber handle on native views. The browser uses react-dom's.
- Whether the compact sidebar still stays mounted on iOS. `_layout.tsx` is a watched path.

After a Paseo update, check the Status section on the phone to confirm.

## Development

```bash
npm install
npm run typecheck
```

To try changes, install the directory on a development daemon, not the one you use day to day:

```bash
paseo plugin install "$PWD" --host localhost:6768
paseo plugin reload duo-wide-chat --host localhost:6768
```
