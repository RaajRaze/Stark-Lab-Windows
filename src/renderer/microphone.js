'use strict';

/**
 * The microphone, opened only while something needs it: a recording for Whisper, or listening for
 * claps when that is switched on. One stream serves both. The sound stays in this page and on this PC.
 */
(function () {
  const { EndpointDetector, ClapDetector, rms, resample, wav } = window.StarkAudio;

  class Microphone {
    constructor({ onLevel = () => {}, onDoubleClap = () => {} } = {}) {
      this.onLevel = onLevel;
      this.onDoubleClap = onDoubleClap;
      this.context = null;
      this.stream = null;
      this.opening = null;
      this.recording = null;
      this.clapOn = false;
      this.clapPaused = new Set();
      this.clapSensitivity = 'medium';
      this.clap = null;
      this.clapsHeard = 0;
    }

    get wanted() { return Boolean(this.recording) || (this.clapOn && this.clapPaused.size === 0); }

    async #open() {
      if (this.context) return;
      if (!this.opening) {
        this.opening = (async () => {
          // Raw sound: noise suppression would hide claps, and Whisper copes with a room.
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          });
          const context = new AudioContext();
          await context.audioWorklet.addModule('capture-worklet.js');
          const node = new AudioWorkletNode(context, 'capture');
          node.port.onmessage = (event) => this.#hear(event.data);
          context.createMediaStreamSource(stream).connect(node);
          this.stream = stream;
          this.context = context;
          this.clap = new ClapDetector(context.sampleRate, this.clapSensitivity);
        })().finally(() => { this.opening = null; });
      }
      await this.opening;
    }

    #close() {
      if (this.wanted || !this.context) return;
      for (const track of this.stream.getTracks()) track.stop();
      this.context.close();
      this.context = null;
      this.stream = null;
    }

    #hear(samples) {
      const rate = this.context ? this.context.sampleRate : 48000;
      if (this.recording) {
        const take = this.recording;
        take.chunks.push(samples);
        const level = rms(samples);
        take.detector.hear(level, samples.length / rate);
        this.onLevel(level);
        if (take.detector.status !== 'listening') this.#finish(take, take.detector.status);
      } else if (this.clapOn && this.clapPaused.size === 0 && this.clap) {
        for (const event of this.clap.process(samples)) {
          if (event === 'clap') this.clapsHeard += 1;
          if (event === 'double') this.onDoubleClap();
        }
      }
    }

    /**
     * Records until the speaker stops (or `finish()` is called) and resolves with a 16 kHz WAV file's
     * bytes, or null if nobody spoke.
     */
    async record({ followUp = false } = {}) {
      this.stop();
      const take = { chunks: [], detector: new EndpointDetector({ noSpeech: followUp ? 6 : EndpointDetector.NO_SPEECH }) };
      take.done = new Promise((resolve) => { take.resolve = resolve; });
      this.recording = take;
      try {
        await this.#open();
      } catch (error) {
        this.recording = null;
        throw new Error(error && error.name === 'NotAllowedError'
          ? 'Windows didn’t let STARK use the microphone. In Settings, open Privacy & security, then Microphone, and allow desktop apps to use it.'
          : 'I couldn’t open the microphone. Check that one is connected.');
      }
      return take.done;
    }

    /** Ends the recording now, keeping what was said. */
    finish() { if (this.recording) this.#finish(this.recording, this.recording.detector.heardSpeech ? 'done' : 'silent'); }

    /** Ends the recording and throws it away. */
    stop() { if (this.recording) this.#finish(this.recording, 'silent'); }

    #finish(take, status) {
      if (this.recording !== take) return;
      this.recording = null;
      const rate = this.context ? this.context.sampleRate : 48000;
      this.#close();
      if (status !== 'done') { take.resolve(null); return; }
      const length = take.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const all = new Float32Array(length);
      let offset = 0;
      for (const chunk of take.chunks) { all.set(chunk, offset); offset += chunk.length; }
      take.resolve(wav(resample(all, rate, 16000), 16000));
    }

    // ---- Clap to return ---------------------------------------------------------------------

    async setClap(on, sensitivity) {
      this.clapOn = on;
      if (sensitivity) this.clapSensitivity = sensitivity;
      if (this.clap) this.clap.sensitivity = this.clapSensitivity;
      await this.#update();
    }

    async pauseClap(reason, on) {
      if (on) this.clapPaused.add(reason); else this.clapPaused.delete(reason);
      await this.#update();
    }

    async #update() {
      if (this.wanted) {
        try { await this.#open(); } catch { this.clapOn = false; }
      } else {
        this.#close();
      }
    }

    get clapStatus() {
      if (!this.clapOn) return 'OFF';
      if (this.clapPaused.size) return 'PAUSED';
      return this.context ? 'MIC ON' : 'STARTING';
    }
  }

  window.Microphone = Microphone;
}());
