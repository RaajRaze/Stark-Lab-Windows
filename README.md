# STARK LAB for Windows

A JARVIS-style assistant for your PC: a glowing animated reactor, a conversation panel, and a voice
you can talk to. Tell it to open an app or a website, play something on YouTube or Netflix, research a
topic in your browser, set a timer, or run one of your routines, and it does it. Clap twice and it comes
back to the front.

![STARK LAB](docs/screenshot.png)

## Download

Go to the **Releases** page of this repository and pick one:

| File | What it is |
|---|---|
| `STARK-LAB-Setup-….exe` | A normal installer. Adds STARK LAB to your Start Menu. |
| `STARK-LAB-….-windows.zip` | Unzip anywhere and run `STARK LAB.exe`. |

### "Windows protected your PC"

The first time, Windows SmartScreen may warn you. That's because the app isn't code-signed (a signing
certificate costs money), not because anything is wrong. Click **More info**, then **Run anyway**.

## Using it

Type in the box on the right and press Enter, or click the microphone (or press **Ctrl+L**) and speak.
**Ctrl+Alt+Space** listens from any app without bringing STARK forward; a small badge at the top of the
screen shows LISTENING, THINKING and then the reply (click a long reply to open STARK). **Esc** stops.

| Say or type | What happens |
|---|---|
| "open Notepad", "launch Chrome", "open Settings" | Opens an app from your Start Menu, or a built-in Windows app |
| "go to youtube.com", "open Netflix" | Opens the website in your browser |
| "search for black holes", "search YouTube for lo-fi" | Searches the web or YouTube |
| "play lo-fi beats on YouTube", "open YouTube and play the Dune trailer" | Plays a YouTube search result (see below) |
| "play Dark on Netflix", "go to Netflix profile Alex and play The Crown" | Picks your profile if asked, then plays it (see below) |
| "research coral reef bleaching" | Searches in your browser, opens up to four results and sums them up (see below) |
| "tell me what you found" | Reads the last research summary aloud |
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

## The window

It matches the Mac version: the reactor in the middle, the **SYSTEM** panel (CPU, memory, power, uptime)
and **MODULES** on the left, the conversation on the right, and the time at the top. **F11** is full screen.

## The control panel

Press **Ctrl+0**, or choose **Control panel** from the tray icon. It opens in its own window:

- **Voice:** speak replies on or off, **keep listening after a reply** (after a spoken question that STARK
  answers with a question, it listens again for about 6 seconds), the voice, speed and pitch, **TEST**,
  **CALM BRITISH** (a measured, slightly lower British voice) and **RESET**.
- **AI answers:** sign in with your ChatGPT plan to have research summed up (see below).
- **Clap to return:** clap twice to bring STARK to the front (see below).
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

## Netflix, YouTube and research

These work in **your default browser** (Edge, Chrome, Firefox or another), whichever Windows opens links
with. STARK reads and presses things in that browser's window through Windows' accessibility features,
the way screen readers do. No AI is involved in these steps, and nothing is pressed unless the default
browser is the window in front, so leave it in front until STARK speaks.

- **YouTube:** STARK opens YouTube's search for your words and presses a real search result (never an
  advert, a Short or a playlist): YouTube's top result, unless one of the first five has more of your
  words in its title. It says which video, and says "Playing" only once it sees the player going.
- **Netflix:** "play Dark on Netflix" presses the title whose name matches exactly, then **Play** or
  **Resume** inside the pop-up it opens. "Go to Netflix profile Alex and play Dark" picks the profile first
  if Netflix asks who's watching; if Netflix goes straight in, it plays in the profile already chosen. It
  never types a profile PIN or a password.
- **Research:** STARK opens a new tab, searches with **your browser's own search engine**, then opens up to
  four results in turn and reads each page: at most **five tabs**, the search included. The tabs stay open.
  If you're signed in to ChatGPT (below), it sums them up and names the sites. The summary is shown, not
  read out; say **"tell me what you found"** to hear it. A topic that looks private (your health, money or
  messages) is searched but not sent to ChatGPT, and one with a password or card number isn't searched.
- Some browsers may not let STARK read their pages. If so, STARK says so and does nothing more.

## ChatGPT (optional)

Research summaries use **your own ChatGPT plan** through OpenAI's "Sign in with ChatGPT". There's no API
key and no cost beyond your plan. In the control panel, under **AI answers**, press **Continue with
ChatGPT** and allow STARK LAB in your browser. The sign-in is kept encrypted by Windows; **Sign out**
removes it. When research is summed up, your topic and the first part of each page's text go to OpenAI.
Nothing else is ever sent. STARK doesn't answer general questions with ChatGPT in this version.

## Clap to return

Switch on **Return when I clap twice** in the control panel. Two sharp claps, a short moment apart, bring
STARK to the front. While it's on, the microphone stays open and Windows shows its microphone icon, except
while STARK is in front, recording, locked or asleep. The sound stays on your PC. Claps made while you are
typing or clicking are ignored, because Windows has no sound recogniser to tell claps from keys, as the
Mac does. **Sensitivity** can be Low, Medium or High.

## What only the Mac version has

- **Answers to general questions** (Apple's on-device model, or ChatGPT if you choose).
- **Letting ChatGPT operate the computer**, Apple Music, Notes, Reminders, Shortcuts and the weather.

## Voice

- **Hearing you** uses **Whisper**, OpenAI's free speech recognition model, run on your PC by
  [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (the English "base" model). It comes with the app
  (about 150 MB), so nothing you say is sent anywhere and nothing is downloaded later. STARK stops recording
  when you pause for about 1.6 seconds. Older PCs may take a few seconds to turn speech into text.
- If it says it can't use the microphone, open **Settings > Privacy & security > Microphone** and allow
  desktop apps to use it.
- **Speaking** uses the voices installed on your PC. A British voice is chosen if you have one. Turn
  **Speak replies** off at any time.
- Typing always works, with no setup.

## Privacy

No account is needed, and there's no tracking. Your voice is turned into text on your PC. STARK itself
sends nothing anywhere unless you sign in to ChatGPT, and then only research topics and page text, to
OpenAI. Everything else you see online is your own browser opening a page you asked for. The app's windows
can't run programs or read your files: they can only send a message to the app, and the app decides.

## Honest status

Version 0.3.0 was built on a Mac. Tested there: the assistant's logic (72 automated tests, including the
Netflix, YouTube and research steps against a pretend browser, the clap and pause rules, and the ChatGPT
sign-in checks), the real app window and control panel (41 checks), and the real recording path through a
fake microphone playing a test recording and a fake double clap (9 checks). GitHub's Windows build machine
additionally checks that Whisper understands three recordings and that the browser helper starts and
answers. **Nothing in 0.3.0 has been tried on a real Windows PC yet**: speaking to it, clapping, Netflix,
YouTube and research in a real browser, the ChatGPT sign-in, and the installer. If something doesn't work,
please open an issue and say what you said or typed and what happened.

### Checklist for testers

1. Install, then say "open Notepad" by pressing the microphone (or Ctrl+L).
2. Say "play lo-fi beats on YouTube" and leave the browser in front.
3. Say "play" and a show you know on Netflix (signed in to Netflix in your default browser).
4. Say "research coral reefs" with and without signing in to ChatGPT; then "tell me what you found".
5. Switch on clap to return, put another app in front, and clap twice.
6. Note your Windows version, your default browser, and anything that went wrong. STARK keeps a short diary
   of its steps (counts and timings, never what you said) in `%APPDATA%\STARK LAB\stark-log.txt`; sending
   it with your report helps.

## Build it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
npm start          # run the app
npm test           # unit tests
npm run smoke      # launches the real window and checks it (needs a desktop)
npm run smoke:microphone   # records through a fake microphone playing a test recording, and a fake double clap
npm run fetch-whisper   # fetch whisper.cpp and the speech model into vendor/ (checked by checksum)
                        # the browser helper is compiled from windows/StarkBrowser.cs; see the build workflow
npm run dist       # build the installer and ZIP into dist/ (run this on Windows)
```

A new release is built automatically by GitHub: push a tag such as `v0.1.0` and the files appear on the
Releases page. You can also run **Build Windows app** by hand from the Actions tab.

See [docs/DESIGN.md](docs/DESIGN.md) for how it is put together.
