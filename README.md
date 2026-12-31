<img src="design/icon/duo.png" width="64" alt="">

# Wide chat on iPhone Duo

A [Paseo](https://github.com/getpaseo/paseo) plugin that gives the chat the full width of the iPhone Duo cover screen.

<img src="design/covers/before-after.png" alt="The same chat on the iPhone Duo cover screen without and with the plugin. The composer is 349 points wide in Paseo and 433 points wide with Wide chat.">

Since Paseo v0.16.0, the cover screen keeps a column on the right for the iOS clock and status icons. The workspace buttons (tab count, `…` and Explorer) sit in that column, and the chat ends before it. With this plugin, the chat looks as it did in v0.15.0:

- The workspace buttons sit in the header.
- The chat and composer use the full width. The composer goes from 349 to 433 points wide.
- The clock overlaps the top-right corner of the chat.

The chat and New workspace headers stop short of the clock and camera. The workspace list opened over them stays wide. The filter and host buttons and the usage bar fit to the left of the clock. The bottom controls stay in place. Settings and other screens keep Paseo's iPhone Duo layout, with their buttons in the clock column. Unfolded layouts stay as they are.

Requires Paseo 0.23 or later. For older Paseo versions, install `v1.2.0` (tested on 0.19 and 0.21) with `--ref v1.2.0`.

## Screenshots

iPhone Duo simulator, cover screen, Paseo 0.19:

| Chat without the plugin | Chat with the plugin | Settings with the plugin |
| --- | --- | --- |
| <img src="docs/chat-without-plugin.png" width="233" alt="Chat ending before the clock column, with the workspace buttons in the column"> | <img src="docs/chat-with-plugin.png" width="233" alt="Chat at full width, with the workspace buttons in the header"> | <img src="docs/settings-with-plugin.png" width="233" alt="Appearance settings still leaving room for the clock column"> |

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

## Keep the Plugins group expanded

Paseo 0.23 lists plugin items in a **Plugins** group in the workspace list, and collapsing that group unloads them. The plugin runs from an invisible item in that group, so **collapsing Plugins turns the plugin off**, and the group looks the same open or collapsed. If the chat goes back to the narrow layout, open the workspace list and tap **Plugins** to expand it.

## Turn it off

Hide **Wide chat on iPhone Duo** in **Settings → Sidebar**. The column comes back straight away. Show it again to turn the plugin back on.

## Status

The **Status** section on the plugin's page (**Settings → Plugins → Wide chat on iPhone Duo**) shows whether it's working:

| Status      | Meaning                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------- |
| Not running | No chat has been opened since the app started, the Plugins group is collapsed, or the sidebar item is hidden. |
| Starting    | Looking for Paseo's window layout. It retries for 30 seconds.                             |
| Working     | It found Paseo's window layout and widens the chat on the cover screen.                    |
| Stopped     | Something didn't match this Paseo version. The reason is shown, and the layout is restored. |

Settings screens don't show the sidebar, so the plugin pauses while you're there. **Working** means it ran on a chat earlier in this session, and ends with what it saw on the last chat: whether the layout was compact, the vertical bar iOS reported, and whether the chat was widened.

## How it works

Paseo has no plugin API for this, so the plugin reaches into React's tree. Some future Paseo release will break it. When that happens, it puts Paseo's normal layout back and reports **Stopped**.

1. The plugin adds an invisible sidebar item. On iOS the compact sidebar stays mounted, so the item runs while the app is open, unless the Plugins group is collapsed.
2. From that item's view, it walks up React's tree to:
   - the component that holds the window geometry iOS reports, in `useState`: `AtomicNativeViewportProvider`, a few levels above `WindowLayoutContext`;
   - React Navigation's container, which says which screen is showing.
3. On a workspace or New workspace screen in a compact layout, it sets that state to a copy of the geometry without the trailing vertical bar and with no right safe-area inset, since Paseo pads every screen by it. Paseo then lays out as if iOS reported no clock column. The copy also shortens the top bar to end where the column starts and reports a system top just below the top bar. Paseo sees a top band, as on the unfolded screen, and headers stop short of the column. The band has no height and the column's occlusions are left out: the phone sidebar would otherwise start below the band, leaving a gap as tall as the clock and status icons. On any other screen it sets the original back.

The workspace list stays wide throughout a swipe. The plugin finds the row containing `sidebar-phone-logo` and `sidebar-phone-top-capsule` and gives it the same right margin as the chat header. If `sidebar-usage` appears just below it, the plugin applies that margin to the usage strip too. Paseo then sizes the meters to fit. If those identifiers change, the chat still widens but the affected controls may overlap the clock again.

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

1. It lists what changed since the last validated release (`check/baseline`) in the code the plugin depends on (`check/watched-paths`), plus the React, React Native and React Navigation versions. If nothing there changed, the plugin almost certainly still works.
2. It runs the tests in `check/` inside that checkout, in Chromium. They render Paseo's native viewport provider and `WindowLayoutSurface` under a React Navigation container. The tests simulate iOS geometry. The sidebar test uses Paseo's phone header with stand-ins for the menus, plugin host, usage settings and native style updates. The plugin's own code then has to:
   - widen the workspace and New workspace screens, with headers clear of the clock column;
   - fit the sidebar controls and usage meters beside the clock as the column changes width and remove the margin when Plugins collapses;
   - keep the layout unchanged while the list opens and closes, using Paseo's real shell layout and mobile panels providers;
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

## Icon and gallery images

The registry listing uses `design/icon/duo.png` and the three images in `design/covers/`, in this order:

| 1 | 2 | 3 |
| --- | --- | --- |
| <img src="design/covers/before-after.png" width="300" alt="Before and after, with the composer widths"> | <img src="design/covers/header-buttons.png" width="300" alt="Tabs, menu and Explorer back in the header"> | <img src="design/covers/turn-off.png" width="300" alt="Turn Wide chat off in Settings, Sidebar"> |

The icon is drawn by hand in `design/icon/duo.svg`: the cover screen's outline, the clock column and the chat running across it. After editing it, export the PNG:

```bash
rsvg-convert -w 512 -h 512 design/icon/duo.svg -o design/icon/duo.png
```

The covers are built from the screenshots in `docs/`:

```bash
python3 design/covers/build.py
```

It needs macOS and Google Chrome. The top of `build.py` lists the design choices: Paseo's own colors, New York for headlines, the cover screen's real corner radii, and the measured composer widths. Retake the screenshots before changing those numbers.

The screenshots come from Paseo's mock agent, edited to play one complete turn, so the conversation is scripted.
