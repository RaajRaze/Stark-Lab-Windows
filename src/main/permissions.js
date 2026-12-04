'use strict';

/**
 * The microphone, and nothing else, only for STARK's own main page (to record for Whisper and to listen
 * for claps). Every other permission, and every other window, is refused. Shared by the app and its
 * smoke test, so the rule that is tested is the rule that runs.
 */
function allowMicrophone(session, mainContents) {
  const ownPage = (contents, origin) => Boolean(contents && contents === mainContents()
    && String(origin ?? contents.getURL()).startsWith('file://'));
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const audioOnly = permission === 'media' && (details.mediaTypes ?? []).length > 0
      && (details.mediaTypes ?? []).every((type) => type === 'audio');
    callback(audioOnly && ownPage(contents, details.requestingUrl));
  });
  session.setPermissionCheckHandler((contents, permission, origin, details) => (
    permission === 'media' && details?.mediaType !== 'video' && ownPage(contents, origin)));
}

module.exports = { allowMicrophone };
