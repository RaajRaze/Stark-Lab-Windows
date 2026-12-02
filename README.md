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
**Ctrl+Alt+Space** brings STARK forward from any app and starts listening. **Esc** stops it.

| Say or type | What happens |
|---|---|
| "open Notepad", "launch Chrome" | Opens an app from your Start Menu |
| "open Settings", "open Calculator" | Opens built-in Windows apps |
| "go to youtube.com", "open Netflix" | Opens the website in your browser |
| "search for black holes" | Searches the web |
| "search YouTube for lo-fi beats" | Searches YouTube |
| "directions to Heathrow airport" | Shows it on Google Maps |
| "what time is it", "what's the date" | Tells you |
| "what is 12 times 7" | Does the sum |
| "tell me a joke", "help" | Does what it says |

If you name an app that's installed more than once (say, "open Microsoft"), STARK lists the matches and
opens nothing, so say more of the name.

## What it can't do

- **It doesn't answer general questions** ("why is the sky blue?"). Those need an AI model, and this
  version has none; it says so rather than guess.
- It only opens apps from your Start Menu and a fixed list of Windows apps. It never opens Command
  Prompt or PowerShell, and it can't open files or folders.
- It doesn't send messages, delete anything, or change settings.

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
there (26 automated tests plus a check that runs the real app window). The parts that only run on
Windows, which are scanning your Start Menu, listening through Windows speech recognition, and the
installer, **have not yet been run on a Windows PC by the author**. If something doesn't work, please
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
