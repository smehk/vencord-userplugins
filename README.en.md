<h1 align="center">
  <img src=".github/readme/hero.en.svg" width="100%" alt="User plugins for Vencord">
</h1>

[Français](README.md) · **English**

Plugins to install in a copy of Vencord built from source. You can skip straight to [installation](#installation-and-activation).

## Plugins

<table>
<tr>
<td width="30%"><img src=".github/readme/autowatch.svg" width="100%" alt="A screen share opening"></td>
<td>

### [AutoWatch](AutoWatch/)

Opens screen shares from selected people in your voice channel. Manage the list from a user’s menu.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/followuser.svg" width="100%" alt="Someone being followed from one voice channel to another"></td>
<td>

### [FollowUser](FollowUser/)

Follows a person you choose from their menu when they change voice channels. The heart in the top bar stops following them. Discord permissions still apply.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/inrole.svg" width="100%" alt="A role linked to its members"></td>
<td>

### [InRole](InRole/)

Shows the members of a role from its menu or with the `/inrole` command. The list depends on the members Discord has loaded and may be incomplete.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/joinsound.svg" width="100%" alt="An audio cassette"></td>
<td>

### [JoinSound](JoinSound/)

Automatically plays the sound loaded in the Voicemeeter cassette when you join a Discord voice channel. Load a file into the cassette and enable the output that feeds your Discord microphone, such as B1.

**Requires:** Windows, Discord Desktop and Voicemeeter.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/lastonline.svg" width="100%" alt="An offline avatar with the plugin’s French label for “Seen 12 min ago”"></td>
<td>

### [LastOnline](LastOnline/)

Shows when someone was last seen online, in direct messages and member lists. The history is local and depends on the presence updates received by the client.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/notifyuserchanges.svg" width="100%" alt="A notification about a presence change"></td>
<td>

### [NotifyUserChanges](NotifyUserChanges/)

Tracks presence, profile, name, voice and activity changes for selected people. Includes local history, styles and the animated notification component.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/speakingcolors.svg" width="100%" alt="Three speaking rings in different colors"></td>
<td>

### [SpeakingColors](SpeakingColors/)

Customizes speaking rings and their glow, with a shared color and exceptions for individual people. Each location can be set separately, including the profile picture at the bottom left. The color picker and settings are available from the user menu.

No additional dependencies.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/streampopout.svg" width="100%" alt="A camera opened in its own window"></td>
<td>

### [StreamPopout](StreamPopout/)

Opens each screen share or active camera in its own resizable window. Several windows can stay open.

For a camera, the red button closes the window and returns the camera to the call without turning it off. The window closes automatically if the camera is turned off.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/streamzoom.svg" width="100%" alt="An image zoomed in to twice its size"></td>
<td>

### [StreamZoom](StreamZoom/)

Extends zoom for screen shares and active cameras to the whole player, including the black bars. Zoom with the mouse wheel, then drag the image to move it. At 1×, the framing stays normal.

</td>
</tr>
<tr>
<td width="30%"><img src=".github/readme/userlookup.svg" width="100%" alt="A profile record with its sections"></td>
<td>

### [UserLookup](Lookup/)

Opens an activity record from the user menu. Its folder is named `Lookup`.

**Requires:** Discord Desktop with Vencord and the third-party BrixHub service.

</td>
</tr>
</table>

## Installation and activation

On Windows, [Vencord Manager](https://github.com/smehk/vencord-manager-downloads/blob/main/README.en.md) makes it easier to build the plugins and apply them to Discord. You can also follow the manual steps below.

1. Set up a copy of [Vencord from source](https://docs.vencord.dev/installing/) with Git, Node.js and the pnpm version listed in your checkout’s `package.json`.
2. In Vencord, create the `src/userplugins` folder if needed. Copy each folder you want from this repository directly into `src/userplugins`, without adding an extra folder in between. For example, AutoWatch must be located at `src/userplugins/AutoWatch/index.tsx`.
3. From the Vencord root folder, run the following commands.

   ```shell
   pnpm install --frozen-lockfile
   pnpm build
   pnpm inject
   ```

4. In the installer, select your Discord edition and apply Vencord. Restart Discord, open **Settings → Vencord → Plugins**, then enable the plugin using the name shown in the list.
5. After changing the source files, rebuild with `pnpm build` and restart Discord. See the [official custom plugin guide](https://docs.vencord.dev/installing/custom-plugins/) for details.

## Compatibility and license

Discord’s internal modules may change. Plugins with a native module require a compatible desktop client.

The GPL license and attribution notices are included in the source files and LICENSE files.
