'use strict';

/**
 * Sound rules shared by the page (which hears the microphone) and the tests. Plain functions with no
 * access to anything, so the page can load this file as it is.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StarkAudio = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  /**
   * Decides when someone has finished speaking, from how loud the microphone is. Whisper only reads a
   * finished recording, so unlike the Mac this can't watch the words arrive. The timings are the Mac's.
   * Times are in seconds.
   */
  class EndpointDetector {
    /** Quiet after speech that ends the sentence. */
    static PAUSE = 1.6;
    /** How long to wait for speech to begin (a follow-up waits less). */
    static NO_SPEECH = 8;
    /** Whisper reads at most 30 seconds at a time. */
    static LONGEST = 28;
    /** Speech has to last this long to count, so a click or a cough doesn't. */
    static SPEECH_NEEDED = 0.15;
    /** The first moments set the room's noise level. */
    static CALIBRATION = 0.3;

    constructor({ noSpeech = EndpointDetector.NO_SPEECH } = {}) {
      this.noSpeech = noSpeech;
      this.elapsed = 0;
      this.floor = null;
      this.loudFor = 0;
      this.quietFor = 0;
      this.heardSpeech = false;
      this.peak = 0;
    }

    /** The loudness a sound needs to count as speech, given the room. */
    get threshold() {
      return Math.max((this.floor ?? 0.003) * 3.5, 0.012);
    }

    /** Feeds the level (root mean square, 0 to 1) of the last `duration` seconds. */
    hear(level, duration) {
      this.elapsed += duration;
      this.peak = Math.max(this.peak, level);
      if (this.elapsed <= EndpointDetector.CALIBRATION) {
        // The quietest level heard, so speaking straight away doesn't raise it.
        this.floor = this.floor === null ? level : Math.min(this.floor, level);
        return;
      }
      if (level >= this.threshold) {
        this.loudFor += duration;
        this.quietFor = 0;
        if (this.loudFor >= EndpointDetector.SPEECH_NEEDED) this.heardSpeech = true;
      } else {
        this.quietFor += duration;
        if (this.quietFor > 0.25) this.loudFor = 0;
        // The noise level drifts slowly with the room, never up to speech.
        if (!this.heardSpeech) this.floor += (Math.min(level, this.threshold) - this.floor) * 0.02;
      }
    }

    /** 'listening', 'done' (speech then a pause, or the longest recording) or 'silent' (nobody spoke). */
    get status() {
      if (this.elapsed >= EndpointDetector.LONGEST) return this.heardSpeech ? 'done' : 'silent';
      if (this.heardSpeech) return this.quietFor >= EndpointDetector.PAUSE ? 'done' : 'listening';
      return this.elapsed >= this.noSpeech ? 'silent' : 'listening';
    }
  }

  /** The loudness of some samples, from 0 to 1. */
  function rms(samples) {
    let sum = 0;
    for (const value of samples) sum += value * value;
    return samples.length ? Math.sqrt(sum / samples.length) : 0;
  }

  /** Lowers the sample rate by averaging, which also removes sounds too high for the new rate. */
  function resample(samples, from, to) {
    if (from === to) return Float32Array.from(samples);
    const ratio = from / to;
    const length = Math.floor(samples.length / ratio);
    const result = new Float32Array(length);
    for (let i = 0; i < length; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.max(start + 1, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end && j < samples.length; j += 1) sum += samples[j];
      result[i] = sum / (end - start);
    }
    return result;
  }

  /** A mono 16-bit WAV file, which is what Whisper reads. */
  function wav(samples, sampleRate) {
    const bytes = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(bytes);
    const text = (offset, value) => { for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i)); };
    text(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // Plain PCM.
    view.setUint16(22, 1, true); // One channel.
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i += 1) {
      const value = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
    }
    return bytes;
  }

  /**
   * Finds a double clap in live audio: two loud, bright sounds that start suddenly and die away quickly,
   * a short moment apart, with quiet before and after. Ported from the Mac version, which also asks a
   * sound recogniser; Windows has none, so the app adds a check that no key or button was just used.
   * Time is counted in samples, so results don't depend on how the audio arrives.
   */
  class ClapDetector {
    static SENSITIVITY = { low: 0.35, medium: 0.18, high: 0.08 };
    static GAP = [0.15, 0.8];
    static QUIET_BEFORE = 0.5;
    static QUIET_AFTER = 0.45;
    static REST = 1.5;
    static FRAME = 0.005;
    static DECAY = 0.12;
    static LOUD_SHARE = 0.3;
    static LONGEST_LOUD = 0.05;
    static FADED_SHARE = 0.2;
    static RISE = 5;
    static BRIGHTNESS = 0.12;

    constructor(sampleRate, sensitivity = 'medium') {
      this.frameLength = Math.max(Math.round(sampleRate * ClapDetector.FRAME), 1);
      this.secondsPerFrame = this.frameLength / sampleRate;
      this.sensitivity = Object.hasOwn(ClapDetector.SENSITIVITY, sensitivity) ? sensitivity : 'medium';
      this.frame = [];
      this.previous = 0;
      this.frames = 0;
      this.background = 0.001;
      this.candidate = null;
      this.first = null;
      this.second = null;
      this.lastSound = -Infinity;
      this.restingUntil = -Infinity;
    }

    get minimumPeak() { return ClapDetector.SENSITIVITY[this.sensitivity]; }

    /** Returns the events found in these samples: 'clap' for each clap-like sound, 'double' for a pair. */
    process(samples) {
      const events = [];
      for (const sample of samples) {
        this.frame.push(sample);
        if (this.frame.length === this.frameLength) {
          this.#frame(events);
          this.frame.length = 0;
        }
      }
      return events;
    }

    #frame(events) {
      let peak = 0;
      let energy = 0;
      let change = 0;
      for (const sample of this.frame) {
        peak = Math.max(peak, Math.abs(sample));
        energy += sample * sample;
        const step = sample - this.previous;
        change += step * step;
        this.previous = sample;
      }
      const level = Math.sqrt(energy / this.frameLength);
      const brightness = energy > 0 ? Math.sqrt(change / energy) : 0;
      const now = this.frames * this.secondsPerFrame;
      this.frames += 1;

      if (this.candidate) {
        this.candidate.levels.push(level);
        if (now - this.candidate.start >= ClapDetector.DECAY) {
          const sound = this.candidate;
          this.candidate = null;
          this.#judge(sound, events);
        }
      } else if (now >= this.restingUntil && peak >= this.minimumPeak && level >= this.minimumPeak * 0.12
        && level >= this.background * ClapDetector.RISE && brightness >= ClapDetector.BRIGHTNESS) {
        this.candidate = { start: now, levels: [level] };
      } else {
        this.background += (level - this.background) * 0.05;
      }
      this.#finish(now, events);
    }

    #judge(sound, events) {
      const loudest = Math.max(...sound.levels);
      const loudFrames = sound.levels.filter((level) => level > loudest * ClapDetector.LOUD_SHARE).length;
      const tail = sound.levels.slice(-4);
      const ending = tail.reduce((a, b) => a + b, 0) / Math.max(tail.length, 1);
      const quietLongEnough = sound.start - this.lastSound >= ClapDetector.QUIET_BEFORE;
      this.lastSound = sound.start;

      if (loudFrames * this.secondsPerFrame > ClapDetector.LONGEST_LOUD || ending >= loudest * ClapDetector.FADED_SHARE) {
        // Speech or music: not part of a pattern, and while it lasts it is the background.
        this.background = Math.max(this.background, ending);
        this.first = null;
        this.second = null;
        return;
      }
      events.push('clap');
      if (this.second !== null) {
        // A third sharp sound: typing, applause or knocking.
        this.first = null;
        this.second = null;
      } else if (this.first !== null) {
        const interval = sound.start - this.first;
        if (interval >= ClapDetector.GAP[0] && interval <= ClapDetector.GAP[1]) this.second = sound.start;
        else this.first = null;
      } else if (quietLongEnough) {
        this.first = sound.start;
      }
    }

    #finish(now, events) {
      if (this.candidate) return;
      if (this.second !== null) {
        if (now - this.second >= ClapDetector.QUIET_AFTER) {
          events.push('double');
          this.first = null;
          this.second = null;
          this.restingUntil = now + ClapDetector.REST;
        }
      } else if (this.first !== null && now - this.first > ClapDetector.GAP[1] + ClapDetector.DECAY) {
        this.first = null;
      }
    }
  }

  return { EndpointDetector, ClapDetector, rms, resample, wav };
}));
