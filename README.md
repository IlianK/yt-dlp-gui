# yt-dlp-gui

A desktop front end for [yt-dlp](https://github.com/yt-dlp/yt-dlp). Paste a link, pick a preset, and yt-dlp-gui builds the
`yt-dlp` command, runs it, and files the result into your library. The exact command is always visible, so you can see
how every setting maps to a real `yt-dlp` flag.

Built with Electron, React, and TypeScript. yt-dlp-gui does not bundle yt-dlp or ffmpeg; it runs the copies installed
on your system. There is also an [Android version](#android).

<table>
  <tr>
    <td align="center" width="50%">
      <a href="img/download.png"><img src="img/download.png" alt="Download screen"></a><br>
      <strong>Download</strong> · paste a link, pick a preset
    </td>
    <td align="center" width="50%">
      <a href="img/queue.png"><img src="img/queue.png" alt="Queue screen"></a><br>
      <strong>Queue</strong> · parallel downloads with live progress
    </td>
  </tr>
  <tr>
    <td align="center">
      <a href="img/library-rules.png"><img src="img/library-rules.png" alt="Library rules screen"></a><br>
      <strong>Library rules</strong> · build output paths from tokens
    </td>
    <td align="center">
      <a href="img/presets.png"><img src="img/presets.png" alt="Presets screen"></a><br>
      <strong>Presets</strong> · reusable format and option bundles
    </td>
  </tr>
  <tr>
    <td align="center">
      <a href="img/history.png"><img src="img/history.png" alt="History screen"></a><br>
      <strong>History</strong> · past downloads, archive, watched playlists
    </td>
    <td align="center">
      <a href="img/settings.png"><img src="img/settings.png" alt="Settings screen"></a><br>
      <strong>Settings</strong> · network defaults, engines, backup
    </td>
  </tr>
</table>

## Features

- **Download**: paste a video, playlist, or channel link and pick a preset. Fine-tune format, audio, video, subtitles,
  and network options per download under **Advanced**. For playlists, choose the whole list, only what you don't have
  yet, a range, or keep watching it for new items.
- **Command preview**: the drawer at the bottom shows the exact `yt-dlp` command, with a note on what each flag does.
  The preview, the copied command, and the real download are the same command.
- **Queue**: configurable parallel downloads, drag-to-reorder, pause/resume per job or all at once, a per-job log, and a
  queue that survives restarts.
- **Library rules**: choose where files land per category (Music, Video, Podcasts, or your own) by arranging clickable
  tokens instead of writing output templates by hand, with a live example path.
- **Presets**: save combinations of format, library rule, and extras; apply with one click, duplicate, or reset to
  defaults.
- **History**: search past downloads, inspect and edit yt-dlp's `archive.txt`, and manage watched playlists.
- **Settings**: rate limits, retries, cookies, proxy, and similar defaults for every download. Also shows the detected
  yt-dlp/ffmpeg versions and has export/import of your presets and rules.

## Install

### 1. Install yt-dlp and ffmpeg

| OS | Command |
|---|---|
| macOS (Homebrew) | `brew install yt-dlp ffmpeg` |
| Ubuntu / Debian | `sudo apt install ffmpeg pipx && pipx install yt-dlp` |
| Fedora | `sudo dnf install yt-dlp ffmpeg-free` |
| Arch | `sudo pacman -S yt-dlp ffmpeg` |
| Windows (winget) | `winget install yt-dlp.yt-dlp` and `winget install Gyan.FFmpeg` |

Distro `apt` packages of yt-dlp are usually too old to keep up with site changes, which is why the Ubuntu/Debian line
uses `pipx`. Any other method from the [yt-dlp installation guide](https://github.com/yt-dlp/yt-dlp#installation) works
too, including the standalone binary.

Check both are reachable:

```bash
yt-dlp --version
ffmpeg -version
```

yt-dlp-gui looks on your `PATH` first, then in common locations (`/usr/local/bin`, `/opt/homebrew/bin`, `~/.local/bin`,
…). The detected paths and versions appear under **Settings → Engine & updates**. **Update** there runs `yt-dlp -U`,
which only updates the standalone binary. If you installed yt-dlp with pipx, Homebrew, or a distro package, update it
the same way. Update ffmpeg through your package manager too.

### 2. Install yt-dlp-gui

Linux builds (AppImage and `.deb`) are on the [Releases](https://github.com/IlianK/yt-dlp-gui/releases) page. To install the `.deb`:

```bash
sudo apt install ./yt-dlp-gui_*_amd64.deb
```

Or make the AppImage executable (`chmod +x yt-dlp-gui-*.AppImage`) and run it.

### Building from source

You need **Node.js 22.12+** and npm.

```bash
git clone https://github.com/IlianK/yt-dlp-gui.git
cd yt-dlp-gui
npm install
npm run package
```

`npm install` runs Electron's install script, which downloads the Electron binary. If your npm skips install scripts
(`ignore-scripts=true`), run it yourself after each install or Electron update: `node node_modules/electron/install.js`.

On Linux this writes an AppImage and a `.deb` to `release/`. To install a rebuild of the same version over an existing
install, add `--reinstall` to the `apt install` command.

Only Linux builds are released and tested. The code also handles macOS and Windows, so you can build there yourself:
run `npm run package` on that system and electron-builder produces its default installer (a `.dmg` on macOS, an NSIS
`.exe` on Windows). These builds are untested and unsigned.

## Android

The Android app lives in its own repository, [yt-dlp-gui-android](https://github.com/IlianK/yt-dlp-gui-android). The
APK (`yt-dlp-gui-<version>.apk`, Android 7+) is on its
[Releases](https://github.com/IlianK/yt-dlp-gui-android/releases) page. It has the same presets, library rules, queue,
history and look as the desktop app. Install it by opening the file on the phone and allowing "Install unknown apps" when asked.

Differences:

- **yt-dlp and ffmpeg are built in** (via [youtubedl-android](https://github.com/JunkFood02/youtubedl-android)), so
  there is nothing else to install. Run **Settings → Engine → Update yt-dlp** once after installing; the bundled yt-dlp
  is too old for YouTube and gives *HTTP Error 403*. The app also offers the update when a newer yt-dlp is out.
- **All files access** is requested on first start, so downloads can go straight into your library folder
  (`/storage/emulated/0/yt-dlp-gui` by default).
- **Links can be shared** to the app from YouTube or a browser (**Share → yt-dlp-gui**), as well as pasted.
- **Finding a video from Shazam:** share a Shazam result to the app and it looks up the matching video on YouTube,
  shows the best match to check, and lists the other matches in case it picked the wrong one. Typing `artist - title`
  works too.
- **Cookies** come from an imported `cookies.txt`, because Android apps can't read browser cookies. `.netrc`
  authentication isn't offered.
- **Not available:** the `yt-dlp.conf` export, global search, keyboard shortcuts, and "Ask me where to save". Queue jobs
  are reordered with Move up / Move down instead of drag and drop.
- **Backups** (Settings → Backup) use the same format on both, so presets and rules move between desktop and phone.

## Development

```bash
npm run dev         # Vite dev server + Electron, with hot reload
npm run build       # renderer (Vite) + main process (tsc) into dist/ and dist-electron/
npm start           # run the built app without the dev server
npm run typecheck   # renderer + main process
npm test            # vitest
npm run package     # build + electron-builder into release/
```

| Path | What lives there |
|---|---|
| `src/` | React UI: screens, components, Zustand store (`src/state/store.ts`) |
| `electron/` | Main process: spawns yt-dlp/ffmpeg, queue, file system, IPC handlers (`electron/ipc.ts`) |
| `electron/preload.ts` | Exposes the typed `window.ytdlpgui` API to the UI |
| `shared/` | Code used by both sides, including `commandBuilder.ts`, which builds every yt-dlp command |
| `tests/` | Vitest unit tests |

### Releasing

`npm version` bumps the version in `package.json` (and, through the `version` script, the copy in
`shared/defaults.ts` that Settings shows), commits it, and tags the commit (`v0.1.1` here). The version is part
of the package file names, and apt only installs a `.deb` as an upgrade when its version is higher.
`--ignore-scripts=false` makes sure that `version` script runs even if your npm config skips scripts; it only affects
this project's own scripts here, not those of dependencies.

```bash
npm version patch -m "Release %s" --ignore-scripts=false   # or minor / major
npm run package
git push --follow-tags
```

Then create a GitHub release from the new tag and attach the AppImage, `.deb` and `SHA256SUMS` from `release/`.
`npm run package` writes `SHA256SUMS` for the packages it just built, so upload all three from the same run.

## Where things live

| What | Location |
|---|---|
| Downloads | Under the **Library root** set on the Library rules screen (default `~/yt-dlp-gui`), sorted by the active preset's rule |
| `archive.txt` | `<library root>/archive.txt`: yt-dlp's record of what's already downloaded, used to skip repeats. View and edit it under **History → Archive** |
| App data (presets, rules, history, queue) | `~/.config/yt-dlp-gui/` on Linux, `~/Library/Application Support/yt-dlp-gui/` on macOS, `%APPDATA%\yt-dlp-gui\` on Windows. Export and import under **Settings → Backup** |
| yt-dlp config | `~/.config/yt-dlp/config` (`%APPDATA%\yt-dlp\config.txt` on Windows). The Access & network settings are written here so plain `yt-dlp` in a terminal behaves the same, but only if the file doesn't exist yet or was written by yt-dlp-gui; your own config is never touched. yt-dlp-gui's own downloads ignore config files and pass every option on the command line. Preview it under **Settings → yt-dlp.conf** |

## Keyboard shortcuts

| Keys | Action |
|---|---|
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>1</kbd>–<kbd>6</kbd> | Switch screens |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> | Search everything |
| <kbd>/</kbd> | Jump to the link field |
| <kbd>Esc</kbd> | Close the open dialog |

## Good to know

- **Mix/Radio links (`list=RD…`)** are YouTube's auto-generated queues, not saved playlists, so their contents and order
  change between fetches. yt-dlp-gui downloads them like any playlist. For a fixed list, save the videos to your own
  playlist and paste that link instead.
- **"Never overwrite a file"** is on by default. If a file already exists, a re-download leaves it alone, including its
  metadata. Turn it off to force a full redo.
- **Private, unlisted, or age-restricted videos** need cookies: **Settings → Access & network → Cookies** (from your
  browser) or **Authentication** (a `.netrc` file).
- **Big playlists and channels** can take a while just to look up, before any download starts. yt-dlp-gui waits up to two
  minutes for those, compared with 45 seconds for a single video.

## Use responsibly

Only download content you have the right to download. Respect the terms of the sites you use (YouTube's Terms of
Service only allow downloading where YouTube offers it) and the copyright law where you live. yt-dlp-gui is a tool;
what you download with it is your responsibility. It is not meant for copyright infringement, and its developers don't
condone it.

yt-dlp-gui is not affiliated with or endorsed by YouTube, Google, Shazam, Apple, or the yt-dlp and ffmpeg projects.

## License

yt-dlp-gui is free software under the [GNU General Public License v3.0 or later](LICENSE). You may use, modify, and
redistribute it, including commercially. If you distribute it or a modified version, you must make that version's source
available under the same license.

The desktop app doesn't bundle or link against [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) or
[ffmpeg](https://ffmpeg.org/). Both are separate programs you install yourself, and yt-dlp-gui runs them as external
processes. The Android APK does include both, along with Python, through youtubedl-android (GPL-3.0); its README and
its Settings → About → Open-source licenses list everything it bundles.

The desktop package does include Electron (with Chromium and Node.js), React, Zustand, Phosphor Icons and the Inter
typeface (SIL Open Font License 1.1).