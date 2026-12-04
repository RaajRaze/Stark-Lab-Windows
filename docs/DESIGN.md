# How STARK LAB for Windows is put together

```
src/core/       Pure logic, no Electron. Tested with node:test.
  words.js        Turns a sentence into lower-case words
  commands.js     Fixed rules that turn a sentence into a command (no AI)
  engine.js       Runs a command through injected functions and returns the reply
  matcher.js      Finds an installed app from what was said
  sites.js        Plain https links only; searches are always percent-encoded
  math.js         A small calculator. Never uses eval.
src/core/       (also) durations.js, clock.js, timers.js, files.js, system.js, routines.js: the
                rules for timers and alarms, files, system controls and routines, ported from the Mac version
src/main/       The Electron main process
  main.js         Window, global shortcut, wiring
  ipc.js          The only three things the page can ask for: ask, listen, info
  preload.js      Exposes exactly those to the page (contextBridge)
  apps.js         Lists Start Menu shortcuts plus a fixed list of built-in Windows apps
  voice.js        Windows speech recognition through a fixed, encoded PowerShell script (8 s to start
                  speaking; 6 s for a follow-up)
  store.js        Settings, timers and routines in a JSON file in the app's data folder
  timerStore.js   Waits for timers (long waits split, rechecked on wake), remembers them
  fileFolder.js   The one folder files may be opened from, scanned and checked again on opening
  systemControl.js Windows settings: registry, WMI, Core Audio, LockWorkStation; fixed scripts, checked
                  numbers passed as environment variables only
  badge.js        The floating badge window shown while STARK works in the background
src/renderer/   The page: reactor.js (flat), 3d/reactor3d.js (the 3D scene, built from the Mac project's
                Reactor3D/), app.js (conversation, control panel), badge.html
test/           Unit tests (npm test)
smoke/          Launches the real window with a fake computer behind it (npm run smoke)
scripts/        make-icon.js draws the icon with the reactor
```

## Rules it keeps

- **Only the newest message the user wrote can trigger an action.** Replies are never read as commands,
  and a sentence must *begin* with a command: "don't open Chrome" and "how do I open Chrome?" do nothing.
- **Nothing the user says is ever put into a shell or a script.** Apps are opened with
  `shell.openPath` on a path found by scanning, or on a fixed target. The speech script is a constant.
- **Links:** only `https`, only plain domains, and searches are encoded, so words can't change which site
  opens. `main.js` checks again before opening.
- **The page is locked down:** `contextIsolation`, `sandbox`, no Node, a strict Content-Security-Policy,
  no navigation and no new windows, all browser permissions denied. Text is added to the page as text,
  never as HTML.
- **It only says "Opened …" after opening succeeded.** If opening throws, the user sees the failure.
- Command Prompt, PowerShell and similar are not in the list of apps it can open.

## Testing

- `npm test`: the logic, the Start Menu search (against a lookalike folder), the speech script being
  fixed text, and the page bridge.
- `npm run smoke`: starts the real window with the real preload and page, types commands, checks the
  replies, the safety settings (the page can't reach Node) and that every control fits on screen at the
  smallest window size, then saves a screenshot.
- **Not tested on Windows:** the real Start Menu, real PowerShell speech recognition, the installer.
  The Windows build can be produced on a Mac only as a ZIP (the installer tool needs Windows), so
  GitHub's Windows machines build the installer and portable file.

## Extending it

Add a rule to `commands.js`, handle it in `engine.js`, and add tests. Anything that reaches the computer
goes through a function passed into `createEngine`, so tests can fake it.

## Version 0.3.0: Whisper, clap, the browser commands and ChatGPT

- **Voice** (`src/renderer/microphone.js`, `src/core/audio.js`, `src/main/voice.js`): the page records the
  microphone (raw, no noise suppression, so claps survive) through an AudioWorklet, decides the end of
  speech from the level (`EndpointDetector`, the Mac's 1.6 s pause and 8 s wait), and sends a 16 kHz WAV
  to the main process. That writes a temporary file, runs `whisper-cli` with fixed arguments and no shell,
  deletes the file and tidies the text (`src/core/speech.js`, including Raj → Raaj). whisper.cpp and the
  model are fetched when building, checked against SHA-256 checksums in `scripts/whisper-files.json`, and
  shipped as extra resources with the Visual C++ runtime beside them. The old System.Speech recogniser,
  started through PowerShell `-EncodedCommand`, is gone; that route is often blocked.
- **Microphone permission** is granted only for audio, only to the main window's own `file://` page.
- **Clap** (`ClapDetector` in `src/core/audio.js`, ported from the Mac): paused while recording, while the
  main window has focus, and while locked or asleep. Windows has no sound classifier, so a double clap
  counts only if `powerMonitor.getSystemIdleTime()` is at least a second (no key or click). Bringing the
  window forward uses the helper's Alt-key route round Windows' focus-stealing rule, then Electron's.
- **Browser commands** (`src/core/browser.js`): the fixed Netflix, YouTube and research steps, ported from
  the Mac with the same rules (exact titles; Play only inside a dialog; YouTube's `pp=ygU` result mark;
  research's five-tab cap and skipped sites), written against a small `browser` interface.
  `src/main/browser.js` implements it with `windows/StarkBrowser.cs`, a UI Automation helper compiled with
  the .NET Framework 4 C# compiler. It speaks JSON lines, takes only data, works only when the window in
  front belongs to the default browser (from the `UserChoice` ProgId for https), and can read only the tab
  in front, so research opens and reads one result at a time. The browser's own search engine is used by
  opening a new tab (Ctrl+T) and entering "? " and the topic in its address bar, then Enter, checking the
  focused field and window just before. If that fails, Google's search address is opened instead.
- **ChatGPT** (`src/core/chatgpt.js`, `src/main/chatgpt.js`): the Mac's Sign in with ChatGPT, ported:
  PKCE, a callback server bound to 127.0.0.1, RS256 ID-token checks with Node's crypto, only
  auth.openai.com and api.openai.com, no redirects, tokens encrypted with Electron's safeStorage (or not
  kept). Used only for research summaries, with no tools and no conversation history.
- **Interface**: the Mac's layout (header and clock, SYSTEM and MODULES, conversation, footer with the
  shortcuts) and a separate control window (`control.html`). The credit line is 18 px, bigger than the
  Mac's 13.
- **Not yet run on Windows**: all of the above except what GitHub's Windows build checks (Whisper on three
  recordings, and the helper starting and answering).

