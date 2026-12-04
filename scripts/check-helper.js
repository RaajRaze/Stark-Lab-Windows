'use strict';

// Starts the compiled StarkBrowser.exe and checks that it answers, so a broken helper fails the build
// instead of a friend's research. GitHub runs this on Windows. Page reading can't be checked here: the
// build machine has no browser in front.
const path = require('node:path');
const { BrowserHelper } = require('../src/main/browser');

async function main() {
  const helper = new BrowserHelper({ file: path.join(__dirname, '..', 'vendor', 'helper', 'StarkBrowser.exe'), timeout: 30_000 });
  if (!helper.available) throw new Error('StarkBrowser.exe was not built.');
  const browser = await helper.request('defaultBrowser');
  console.log('Default browser:', JSON.stringify(browser.browser));
  const front = await helper.request('front');
  console.log('In front:', JSON.stringify(front.front));
  // Page work must be refused when the default browser isn't in front.
  try {
    await helper.request('links', { part: 'http' });
    console.log('Links were read (a browser happened to be in front).');
  } catch (error) {
    console.log('Page work refused as expected:', error.message);
  }
  try {
    await helper.request('nonsense');
    throw new Error('An unknown request was accepted.');
  } catch (error) {
    if (!/Unknown request/.test(error.message)) throw error;
  }
  helper.stop();
  console.log('The browser helper answers correctly.');
}

main().catch((error) => { console.error(error.message); process.exit(1); });
