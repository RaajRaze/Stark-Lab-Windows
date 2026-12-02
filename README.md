# STARK LAB for Windows

A JARVIS-style assistant for your PC: a glowing animated reactor, a conversation panel, and a voice
you can talk to. Tell it to open an app, open a website, search the web, show a place on a map,
or do a quick sum, and it does it.

![STARK LAB](docs/screenshot.png)

## Download

Go to the **Releases** page of this repository and pick one:

| File | What it is |
|---|---|
| `STARK-LAB-Setup-….exe` | A normal installer. Adds STARK LAB to your Start Menu. |
| `STARK-LAB-Portable-….exe` | One file. Double-click to run, nothing is installed. |
| `STARK-LAB-….-windows.zip` | Unzip anywhere and run `STARK LAB.exe`. |

### "Windows protected your PC"

The first time, Windows SmartScreen may warn you. That's because the app isn't code-signed (a signing
certificate costs money), not because anything is wrong. Click **More info**, then **Run anyway**.

## Using it

Type in the box on the right and press Enter, or click **TALK** (or press **Ctrl+L**) and speak.
**Ctrl+Alt+Space** listens from any app without bringing STARK forward; a small badge at the top of the
screen shows LISTENING, THINKING and then the reply (click a long reply to open STARK). **Esc** stops.

| Say or type | What happens |
|---|---|
| "open Notepad", "launch Chrome", "open Settings" | Opens an app from your Start Menu, or a built-in Windows app |
| "go to youtube.com", "open Netflix" | Opens the website in your browser |
| "search for black holes", "search YouTube for lo-fi" | Searches the web or YouTube |
| "directions to Heathrow airport" | Shows it on Google Maps |
| "set a timer for 10 minutes", "set a 5 minute timer for pasta" | A timer, up to 24 hours |
| "wake me up at 7 am", "set an alarm for 6:30 tomorrow" | An alarm. With no am or pm, the next time that clock reading comes round |
| "how long is left", "cancel the pasta timer", "stop" | Checks, cancels or silences them |
| "open file budget" | Opens a file from the one folder you chose (see below) |
| "turn on dark mode", "light mode" | Switches Windows's colours |
| "set the brightness to 60 percent", "dimmer" | A laptop's built-in screen (never below 5 percent) |
| "set volume to 30", "louder", "mute" | The speaker volume |
| "turn on do not disturb" | Pauses notifications from apps |
| "lock the screen", "turn off the screen" | Locks the PC, or sleeps the display |
| "take a screenshot" | Saves a picture of the screen on your Desktop |
| "what's my battery" | Percentage, charging, time left |
| "Study mode" (a routine's name) | Runs your routine: several commands in a row |
| "what time is it", "what is 12 times 7", "tell me a joke", "help" | Does what it says |

If more than one app, file or timer fits what you said, STARK lists them and does nothing, so say more of the
name. It never shuts down, restarts, signs out or puts the PC to sleep.

## The control panel

Click **CONTROL** next to the conversation:

- **Voice:** speak replies on or off, **keep listening after a reply** (after a spoken question that STARK
  answers with a question, it listens again for about 6 seconds), the voice, speed and pitch, **TEST**,
  **CALM BRITISH** (a measured, slightly lower British voice) and **RESET**.
- **Display:** the **3D reactor** (on by default; drag it to turn it) or the flat one.
- **Startup:** open STARK when you sign in. It starts quietly in the system tray. Closing the window leaves
  it running so timers and the shortcut keep working; quit from the tray icon.
- **Timers and alarms:** what's running, with a CANCEL button each. When one goes off, STARK chimes, says
  so (after it finishes anything it's saying) and shows a Windows notification.
- **Files:** choose the one folder STARK may open files from. It opens only plain files inside it, never
  programs, scripts (including .js and .vbs), installers, shortcuts or disk images, and never follows a link
  out of it. Small typos are forgiven.
- **Routines:** a name and a list of commands, one per line, run in order when you say the name. STARK
  checks a routine before saving it (the name can't clash with a command, every step must be one it knows).

## What only the Mac version has

These depend on things Windows doesn't have:

- **Answers to general questions.** The Mac version uses Apple's built-in on-device AI. Windows has no
  equivalent that works on every PC, so this version says it can't answer rather than guess.
- **Apple Music, Notes and Reminders**, playing a song by name, and choosing a Netflix profile (it uses
  macOS's Accessibility features).
- **Running Apple Shortcuts** (Do Not Disturb here uses Windows's own notification switch instead).
- **Clap twice to bring STARK back.**

## Voice

- **Hearing you** uses the speech recognition built into Windows, which runs on your PC. If it says it
  can't use the microphone, open **Settings > Privacy & security > Microphone** and allow desktop apps
  to use it. If it says recognition isn't installed for your language, add it under **Settings > Time
  & language > Speech**.
- **Speaking** uses the voices installed on your PC. A British voice is chosen if you have one. Turn
  **Speak replies** off at any time.
- Typing always works, with no setup.

## Privacy

No account, no sign-in, no tracking, nothing is sent anywhere. The only network activity is your own
browser opening a page you asked for. The app's window can't run programs or read your files: the page
can only send a message to the app, and the app decides what to do with it.

## Honest status

This was built and tested on a Mac. The assistant's logic, the interface and the packaging are tested
there (52 automated tests, plus a check that runs the real app window with real timers, a real files
folder and the floating badge: 32 checks). The parts that only run on
Windows, which are scanning your Start Menu, listening through Windows speech recognition, the system
controls (dark mode, brightness, volume, notifications, lock, display sleep, battery), the tray, opening at
sign-in and the installer, **have not yet been run on a Windows PC by the author**. If something doesn't work, please
open an issue and say what you typed and what happened.

## Build it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm start          # run the app
npm test           # unit tests
npm run smoke      # launches the real window and checks it (needs a desktop)
npm run dist       # build the installer, portable file and ZIP into dist/ (run this on Windows)
```

A new release is built automatically by GitHub: push a tag such as `v0.1.0` and the files appear on the
Releases page. You can also run **Build Windows app** by hand from the Actions tab.

See [docs/DESIGN.md](docs/DESIGN.md) for how it is put together.
