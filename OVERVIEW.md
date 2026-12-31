Gives the chat the full width of the iPhone Duo cover screen.

Since Paseo 0.16, the cover screen keeps a column on the right for the iOS clock and status icons. The workspace buttons (tab count, `…` and Explorer) sit in that column, and the chat ends before it. With this plugin, the chat goes back to how Paseo 0.15 laid it out. The workspace buttons move to the header, and the chat and composer use the full width. The composer goes from 349 to 433 points wide. The clock sits over the top-right corner of the chat, and text scrolls past it.

The chat and New workspace headers stop short of the clock and camera. The workspace list opened over them stays wide. The filter and host buttons and the usage bar fit to the left of the clock. The bottom controls stay in place. Settings and other screens keep Paseo's iPhone Duo layout, with their buttons in the clock column. Unfolded layouts stay as they are, and nothing changes on other phones, tablets, Android, web or desktop.

## Keep the Plugins group expanded

Paseo 0.23 lists plugin items in a **Plugins** group in the workspace list, and collapsing that group unloads them. The plugin runs from an invisible item in that group, so **collapsing Plugins turns the plugin off**, and the group looks the same open or collapsed. If the chat goes back to the narrow layout, open the workspace list and tap **Plugins** to expand it.

## Turning it on and off

The plugin adds an invisible item to the sidebar that takes up no space. It's listed as **Wide chat on iPhone Duo** in **Settings → Sidebar**. Hide it there to turn the plugin off, and the column comes back straight away. Show it again to turn the plugin back on.

The plugin's page in **Settings → Plugins** has a **Status** section showing Not running, Starting, Working, or Stopped with the reason. If it says Not running after you've opened a chat, check that the Plugins group is expanded.

## Limitations

Paseo has no plugin API for this, so the plugin edits Paseo's internal layout state from inside the app. A Paseo update will probably break it at some point. When that happens, it puts the normal layout back and shows **Stopped** with the reason. After updating Paseo, check the Status section.

Requires Paseo 0.23 or later. Tested on Paseo 0.23.

## Data and permissions

The plugin runs only in the Paseo app. It has no server code, makes no network requests, stores nothing, and reads no workspace, agent or account data.
