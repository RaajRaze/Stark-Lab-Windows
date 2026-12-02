'use strict';

/**
 * The only things the page can ask the app to do. Each handler is small on purpose:
 *   stark:ask    - run one typed or spoken message through the assistant
 *   stark:listen - listen once with the PC's own speech recognition
 *   stark:info   - what this machine can do
 */
function registerIpc({ ipcMain, engine, voice, info }) {
  // Only the newest message the user typed or spoke is read as a command. Replies are never parsed.
  ipcMain.handle('stark:ask', async (_event, text) => {
    try {
      return await engine.reply(String(text).slice(0, 500));
    } catch (error) {
      return { text: `That didn’t work: ${error.message}`, failed: true };
    }
  });

  ipcMain.handle('stark:listen', async () => {
    try {
      return { text: await voice.listen() };
    } catch (error) {
      return { error: error.message };
    }
  });
  ipcMain.handle('stark:cancel-listening', () => voice.cancel());
  ipcMain.handle('stark:info', () => info());
}

module.exports = { registerIpc };
