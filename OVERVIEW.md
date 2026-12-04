Gives the chat the full width of the iPhone Duo cover screen.

Since Paseo 0.16, the cover screen keeps a column on the right for the iOS clock and status icons. The workspace buttons (tab count, `…` and Explorer) sit in that column, and the chat ends before it. With this plugin, the chat looks as it did in Paseo 0.15: the workspace buttons sit in the header, and the chat and composer use the full width. The clock overlaps the top-right corner of the chat, and you scroll past it.

Only the chat changes. Settings, the sidebar and other screens keep clearing the column. Unfolded layouts don't change, and other phones, tablets, Android, web and desktop are unaffected.

## Turning it on and off

The plugin adds an invisible item to the sidebar, listed as **Wide chat on iPhone Duo** in **Settings → Sidebar**. Hide it there to turn the plugin off; the column comes back straight away. Show it again to turn it back on.

The plugin's page in **Settings → Plugins** has a **Status** section: Not running, Starting, Working, or Stopped with the reason.

## Limitations

Paseo has no plugin API for this layout, so the plugin changes the window layout state inside Paseo's app directly. A future Paseo update can stop it from working. When something doesn't match, it restores Paseo's normal layout and shows **Stopped** with the reason. After updating Paseo, check the Status section.

Requires Paseo 0.19 or later. Tested on Paseo 0.19.1 in the iPhone Duo simulator on iOS 27.1.

## Data and permissions

The plugin runs only in the Paseo app. It has no server code, makes no network requests, stores nothing, and reads no workspace, agent or account data.
