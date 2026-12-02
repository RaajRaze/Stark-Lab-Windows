'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseWindowsBattery } = require('../core/system');

// The PC's own settings, on Windows. Every command here is fixed text. The only values that ever go in are
// whole numbers this file has already checked, passed as environment variables, never words from the user.

const PERSONALIZE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
const NOTIFICATIONS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications';

const SCRIPTS = {
  getBrightness: '(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness',
  setBrightness: '$level = [int]$env:STARK_LEVEL; if ($level -lt 5 -or $level -gt 100) { exit 2 }; '
    + 'Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | '
    + 'Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte]$level } | Out-Null',
  sleepDisplay: 'Add-Type -Namespace Stark -Name Power -MemberDefinition \'[DllImport("user32.dll")] public static extern int SendMessage(int hWnd, int msg, int wParam, int lParam);\'; '
    + '[Stark.Power]::SendMessage(0xFFFF, 0x0112, 0xF170, 2) | Out-Null',
  battery: 'Get-CimInstance -ClassName Win32_Battery | Select-Object EstimatedChargeRemaining, BatteryStatus, EstimatedRunTime | ConvertTo-Json -Compress',
  // The speaker volume, through Windows's Core Audio interface. STARK_ACTION is get, set or mute.
  volume: `
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume { int f(); int g(); int h(); int i(); int SetMasterVolumeLevelScalar(float level, Guid context); int j();
  int GetMasterVolumeLevelScalar(out float level); int k(); int l(); int m(); int n(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid context); int GetMute(out bool mute); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int context, int parameters, out IAudioEndpointVolume volume); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
public static class StarkAudio {
  static IAudioEndpointVolume Endpoint() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator()); IMMDevice device;
    Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
    IAudioEndpointVolume volume; var id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(device.Activate(ref id, 23, 0, out volume)); return volume; }
  public static int Get() { float level; Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out level)); return (int)Math.Round(level * 100); }
  public static void Set(int percent) { Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(percent / 100f, Guid.Empty)); }
  public static void Mute(bool on) { Marshal.ThrowExceptionForHR(Endpoint().SetMute(on, Guid.Empty)); }
}
"@
switch ($env:STARK_ACTION) {
  'set'  { $level = [int]$env:STARK_LEVEL; if ($level -lt 0 -or $level -gt 100) { exit 2 }; [StarkAudio]::Set($level) }
  'mute' { [StarkAudio]::Mute($env:STARK_MUTE -eq '1') }
  default { [StarkAudio]::Get() }
}`,
};

function run(file, args, { env = {}, timeout = 15_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(new Error(String(stderr || error.message).trim().slice(0, 300)), { code: error.code }));
      else resolve(String(stdout));
    });
  });
}

function powershell(script, env) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { env });
}

const wholeNumber = (value, low, high) => {
  const number = Math.round(Number(value));
  if (!Number.isInteger(number) || number < low || number > high) throw new Error('That value is out of range.');
  return String(number);
};

async function readDword(key, name) {
  const output = await run('reg.exe', ['query', key, '/v', name]);
  const match = output.match(/REG_DWORD\s+0x([0-9a-f]+)/i);
  return match ? parseInt(match[1], 16) : null;
}

const writeDword = (key, name, value) => run('reg.exe', ['add', key, '/v', name, '/t', 'REG_DWORD', '/d', String(value ? 1 : 0), '/f']);

/** Everything the engine needs, for Windows. `capture` takes a picture of the screen and returns PNG data. */
function windowsSystem({ capture, desktop }) {
  return {
    async getDarkMode() { return (await readDword(PERSONALIZE, 'AppsUseLightTheme')) === 0; },
    async setDarkMode(dark) {
      await writeDword(PERSONALIZE, 'AppsUseLightTheme', !dark);
      await writeDword(PERSONALIZE, 'SystemUsesLightTheme', !dark);
    },
    async getBrightness() {
      try {
        const value = Number((await powershell(SCRIPTS.getBrightness)).trim());
        return Number.isFinite(value) ? value : null;
      } catch {
        return null; // A desktop monitor usually can't be set this way.
      }
    },
    async setBrightness(level) { await powershell(SCRIPTS.setBrightness, { STARK_LEVEL: wholeNumber(level, 5, 100) }); },
    // "Do Not Disturb" here is Windows's switch for notifications from apps and other senders.
    async getNotifications() { return (await readDword(NOTIFICATIONS, 'ToastEnabled')) !== 0; },
    async setNotifications(enabled) { await writeDword(NOTIFICATIONS, 'ToastEnabled', enabled); },
    async lock() { await run('rundll32.exe', ['user32.dll,LockWorkStation']); },
    async sleepDisplay() { await powershell(SCRIPTS.sleepDisplay); },
    async screenshot() {
      const png = await capture();
      const stamp = new Date().toISOString().slice(0, 19).replace('T', ' at ').replace(/:/g, '.');
      // The name comes from the date, never from what the user said.
      const name = `STARK Screenshot ${stamp}.png`;
      fs.writeFileSync(path.join(desktop(), name), png);
      return name;
    },
    async battery() {
      try { return parseWindowsBattery(await powershell(SCRIPTS.battery)); } catch { return null; }
    },
    async getVolume() { return Number((await powershell(SCRIPTS.volume, { STARK_ACTION: 'get' })).trim()); },
    async setVolume(level) { await powershell(SCRIPTS.volume, { STARK_ACTION: 'set', STARK_LEVEL: wholeNumber(level, 0, 100) }); },
    async setMuted(on) { await powershell(SCRIPTS.volume, { STARK_ACTION: 'mute', STARK_MUTE: on ? '1' : '0' }); },
  };
}

/** On any other system (while developing on a Mac), every setting politely says it needs Windows. */
function unavailableSystem() {
  const no = async () => { throw new Error('This works on Windows.'); };
  return {
    getDarkMode: no, setDarkMode: no, getBrightness: async () => null, setBrightness: no, getNotifications: no,
    setNotifications: no, lock: no, sleepDisplay: no, screenshot: no, battery: async () => null, getVolume: no, setVolume: no, setMuted: no,
  };
}

module.exports = { windowsSystem, unavailableSystem, SCRIPTS, wholeNumber };
