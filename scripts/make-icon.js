'use strict';

// Draws the app icon with the same reactor as the app. Run with: npm run icon
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, useContentSize: true, webPreferences: { sandbox: true } });
  await win.loadFile(path.join(__dirname, 'icon.html'));
  await new Promise((resolve) => setTimeout(resolve, 1500)); // let the animation settle
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 });
  const size = image.getSize();
  const png = size.width === 512 ? image : image.resize({ width: 512, height: 512, quality: 'best' });
  fs.mkdirSync(path.join(__dirname, '..', 'build'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), png.toPNG());
  console.log(`icon written (${size.width}x${size.height} captured)`);
  app.quit();
});
