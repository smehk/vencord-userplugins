<p align="center">
  <img src=".github/readme/hero.en.svg" width="100%" alt="User plugins for Vencord">
</p>

[Français](README.md) · **English**

Add all the plugins to Vencord with the installer, or download only the ones you want from the [list](#plugins).

<a href="https://github.com/smehk/vencord-userplugins/releases/download/plugins/Plugins-Vencord.exe"><img src=".github/readme/installer.en.svg" width="248" alt="Download the installer"></a>

For Windows, with [Vencord Manager](https://github.com/smehk/vencord-manager-downloads/blob/main/README.en.md) · [See&nbsp;the&nbsp;steps](#installation-and-activation)

## Plugins

Click a plugin’s name to download its ZIP, or its picture to view the code.

<table>
<tr>
<td width="30%"><a href="PluginManager/">Source code</a></td>
<td>

### [Plugin Manager](https://github.com/smehk/vencord-userplugins/releases/download/plugins/PluginManager.zip)

Installs and enables new plugins from this repository, and updates plugins installed from a ZIP. Choose manual or automatic updates in its settings. Restart Discord to apply changes after the build. Requires Discord Desktop and a Vencord source checkout.

</td>
</tr>
<tr>
<td width="30%"><a href="AutoWatch/"><img src=".github/readme/autowatch.svg" width="100%" alt="A screen share opening. View the code"></a></td>
<td>

### [AutoWatch](https://github.com/smehk/vencord-userplugins/releases/download/plugins/AutoWatch.zip)

Opens screen shares from selected people in your voice channel. Manage the list from a user’s menu.

</td>
</tr>
<tr>
<td width="30%"><a href="FollowUser/"><img src=".github/readme/followuser.svg" width="100%" alt="Someone being followed from one voice channel to another. View the code"></a></td>
<td>

### [FollowUser](https://github.com/smehk/vencord-userplugins/releases/download/plugins/FollowUser.zip)

Follows a person you choose from their menu when they change voice channels. The heart in the top bar stops following them. Discord permissions still apply.

</td>
</tr>
<tr>
<td width="30%"><a href="InRole/"><img src=".github/readme/inrole.svg" width="100%" alt="A role linked to its members. View the code"></a></td>
<td>

### [InRole](https://github.com/smehk/vencord-userplugins/releases/download/plugins/InRole.zip)

Shows the members of a role from its menu or with the `/inrole` command. The list depends on the members Discord has loaded and may be incomplete.

</td>
</tr>
<tr>
<td width="30%"><a href="JoinSound/"><img src=".github/readme/joinsound.svg" width="100%" alt="An audio cassette. View the code"></a></td>
<td>

### [JoinSound](https://github.com/smehk/vencord-userplugins/releases/download/plugins/JoinSound.zip)

Automatically plays the sound loaded in the Voicemeeter cassette when you join a Discord voice channel. Load a file into the cassette and enable the output that feeds your Discord microphone, such as B1.

**Requires:** Windows, Discord Desktop and Voicemeeter.

</td>
</tr>
<tr>
<td width="30%"><a href="LastOnline/"><img src=".github/readme/lastonline.svg" width="100%" alt="An offline avatar with the plugin’s French label for “Seen 12 min ago”. View the code"></a></td>
<td>

### [LastOnline](https://github.com/smehk/vencord-userplugins/releases/download/plugins/LastOnline.zip)

Shows when someone was last seen online, in direct messages and member lists. The history is local and depends on the presence updates received by the client.

</td>
</tr>
<tr>
<td width="30%"><a href="NotifyUserChanges/"><img src=".github/readme/notifyuserchanges.svg" width="100%" alt="A notification about a presence change. View the code"></a></td>
<td>

### [NotifyUserChanges](https://github.com/smehk/vencord-userplugins/releases/download/plugins/NotifyUserChanges.zip)

Tracks presence, profile, name, voice and activity changes for selected people. Includes local history, styles and the animated notification component.

</td>
</tr>
<tr>
<td width="30%"><a href="SpeakingColors/"><img src=".github/readme/speakingcolors.svg" width="100%" alt="Three speaking rings in different colors. View the code"></a></td>
<td>

### [SpeakingColors](https://github.com/smehk/vencord-userplugins/releases/download/plugins/SpeakingColors.zip)

Customizes speaking rings and their glow throughout Discord, including DM calls, with a shared color and exceptions for individual people. The main locations can be set separately, including the profile picture at the bottom left. The color picker and settings are available from the user menu.

No additional dependencies.

</td>
</tr>
<tr>
<td width="30%"><a href="StreamPopout/"><img src=".github/readme/streampopout.svg" width="100%" alt="A camera opened in its own window. View the code"></a></td>
<td>

### [StreamPopout](https://github.com/smehk/vencord-userplugins/releases/download/plugins/StreamPopout.zip)

Opens each screen share or active camera in its own resizable window. Several windows can stay open.

For a camera, the red button closes the window and returns the camera to the call without turning it off. The window closes automatically if the camera is turned off.

</td>
</tr>
<tr>
<td width="30%"><a href="StreamZoom/"><img src=".github/readme/streamzoom.svg" width="100%" alt="An image zoomed in to twice its size. View the code"></a></td>
<td>

### [StreamZoom](https://github.com/smehk/vencord-userplugins/releases/download/plugins/StreamZoom.zip)

Extends zoom for screen shares and active cameras to the whole player, including the black bars. Zoom with the mouse wheel, then drag the image to move it. At 1×, the framing stays normal.

</td>
</tr>
<tr>
<td width="30%"><a href="Lookup/"><img src=".github/readme/userlookup.svg" width="100%" alt="A profile record with its sections. View the code"></a></td>
<td>

### [UserLookup](https://github.com/smehk/vencord-userplugins/releases/download/plugins/Lookup.zip)

Opens a record from a user’s menu with their messages, mentions, voice sessions, media, streams and identity details, along with their name and avatar history.

</td>
</tr>
</table>

## Installation and activation

### With Vencord Manager (Windows)

1. Open [Vencord Manager](https://github.com/smehk/vencord-manager-downloads/blob/main/README.en.md) and wait until it finishes setting up Vencord.
2. Download and open [Plugins-Vencord.exe](https://github.com/smehk/vencord-userplugins/releases/download/plugins/Plugins-Vencord.exe), then click **Install**. The installer finds the Vencord folder used by Vencord Manager. It shows the progress of each plugin and, if one is blocked, the reason.
3. In Vencord Manager, apply Vencord to your Discord edition.
4. In Discord, open **Settings → Vencord → Plugins**, then enable the plugins you want to use.

You can open the installer again at any time. It only replaces older versions and keeps a backup outside Vencord, in `%LOCALAPPDATA%\VencordUserplugins\sauvegardes`. If a plugin has no version number, it only replaces it if you tick **Replace**. It leaves plugins disabled in Vencord Manager unchanged.

The installer is not signed, so Windows or your browser may show a warning. GitHub builds it from its [public code](.github/installer/). If Windows controlled folder access blocks it, it changes nothing and explains what to do.

### Manual installation

1. Set up a copy of [Vencord from source](https://docs.vencord.dev/installing/) with Git, Node.js and the pnpm version listed in your checkout’s `package.json`.
2. Download the plugins you want by clicking their names. In Vencord, create the `src/userplugins` folder if needed. Inside it, create a folder with the same name as each ZIP, then extract the ZIP’s files directly into that folder, without adding an extra folder in between. For example, AutoWatch must be located at `src/userplugins/AutoWatch/index.tsx`.
3. From the Vencord root folder, run the following commands.

   ```shell
   pnpm install --frozen-lockfile
   pnpm build
   pnpm inject
   ```

4. In the installer, select your Discord edition and apply Vencord. Restart Discord, open **Settings → Vencord → Plugins**, then enable the plugin using the name shown in the list.
5. After changing the source files, rebuild with `pnpm build` and restart Discord. See the [official custom plugin guide](https://docs.vencord.dev/installing/custom-plugins/) for details.

## Updates

Plugins installed with the installer or from a ZIP check GitHub for updates at startup, then every hour. When a new version is available, a notification appears in Discord. Click it to install the update and rebuild Vencord, then click the next notification to restart Discord. These notifications are in French.

An update replaces the plugin’s files, including any changes you made. The previous version is kept in Vencord’s `userplugins-backup` folder. If a plugin’s folder doesn’t contain a `version.json` file, open the installer and tick **Replace**, or install the new version manually.

## Compatibility and license

Discord’s internal modules may change. Plugins with a native module require a compatible desktop client.

The GPL license and attribution notices are included in the source files and LICENSE files.
