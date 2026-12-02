'use strict';

/**
 * The animated reactor. It draws on a canvas and eases between four moods:
 * idle (slow blue), listening (cyan, breathing with a level), thinking (indigo, fast spin),
 * speaking (cyan, pulsing on each word).
 */
(function () {
  const MOODS = {
    idle:      { color: [31, 133, 255],  spin: 0.18, energy: 0.12, glow: 0.55 },
    listening: { color: [61, 230, 255],  spin: 0.45, energy: 0.40, glow: 0.95 },
    thinking:  { color: [102, 117, 255], spin: 1.60, energy: 0.34, glow: 0.85 },
    speaking:  { color: [61, 200, 255],  spin: 0.60, energy: 0.30, glow: 1.00 },
  };
  const TAU = Math.PI * 2;
  const mix = (a, b, t) => a + (b - a) * t;

  class Reactor {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.mood = 'idle';
      this.color = MOODS.idle.color.slice();
      this.spin = MOODS.idle.spin;
      this.glow = MOODS.idle.glow;
      this.energy = MOODS.idle.energy;
      this.pulseEnergy = 0;
      this.level = null; // 0..1 when a real level is known
      this.angle = 0;
      this.last = 0;
      this.running = false;
      this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.#fit();
      // Follow the space it is given, so it never pushes the buttons off the screen.
      new ResizeObserver(() => this.#fit()).observe(canvas.parentElement);
    }

    setMood(name) { if (MOODS[name]) this.mood = name; }
    pulse(strength = 1) { this.pulseEnergy = Math.min(1.4, this.pulseEnergy + 0.55 * strength); }
    setLevel(level) { this.level = level; }

    stop() { this.running = false; }

    start() {
      if (this.running) return;
      this.running = true;
      const frame = (now) => {
        if (!this.running) return;
        this.#draw(now / 1000);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }

    #fit() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const room = this.canvas.parentElement;
      const size = Math.max(160, Math.floor(Math.min(room.clientWidth, room.clientHeight, 600)));
      this.canvas.style.width = `${size}px`;
      this.canvas.style.height = `${size}px`;
      this.canvas.width = Math.round(size * ratio);
      this.canvas.height = Math.round(size * ratio);
      this.size = size;
      this.ratio = ratio;
    }

    #target(t) {
      const mood = MOODS[this.mood];
      let energy = mood.energy;
      if (this.mood === 'listening') {
        const level = this.level ?? 0.5 + 0.5 * Math.sin(t * 2.3) * Math.sin(t * 0.7 + 1);
        energy += 0.35 * level;
      } else if (this.mood === 'idle') {
        energy += 0.05 * Math.sin(t * 0.9);
      }
      return { mood, energy };
    }

    #draw(t) {
      const dt = Math.min(0.05, Math.max(0, t - (this.last || t)));
      this.last = t;
      const { mood, energy } = this.#target(t);

      // Ease toward the mood so changes glide.
      const ease = 1 - Math.exp(-dt * 4.5);
      this.color = this.color.map((c, i) => mix(c, mood.color[i], ease));
      this.spin = mix(this.spin, this.reduced ? 0 : mood.spin, ease);
      this.glow = mix(this.glow, mood.glow, ease);
      this.energy = mix(this.energy, energy, 1 - Math.exp(-dt * 9));
      this.pulseEnergy *= Math.exp(-dt * 5.5);
      this.angle += dt * this.spin;

      const level = this.energy + this.pulseEnergy * 0.6;
      const { ctx, ratio } = this;
      const size = this.canvas.width;
      const c = size / 2;
      const u = (size / 2) * 0.92;
      const [r, g, b] = this.color.map(Math.round);
      const rgba = (a) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;

      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(c, c);
      ctx.lineCap = 'round';

      // Ambient glow.
      const halo = ctx.createRadialGradient(0, 0, u * 0.1, 0, 0, u * 1.05);
      halo.addColorStop(0, rgba(0.30 * this.glow + level * 0.18));
      halo.addColorStop(0.6, rgba(0.07 * this.glow));
      halo.addColorStop(1, rgba(0));
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(0, 0, u * 1.05, 0, TAU); ctx.fill();

      // Outer ring with tick marks.
      ctx.strokeStyle = rgba(0.45);
      ctx.lineWidth = 1.2 * ratio;
      ctx.beginPath(); ctx.arc(0, 0, u * 0.98, 0, TAU); ctx.stroke();
      ctx.save();
      ctx.rotate(this.angle * 0.35);
      for (let i = 0; i < 90; i += 1) {
        const long = i % 5 === 0;
        const a = (i / 90) * TAU;
        ctx.strokeStyle = rgba(long ? 0.75 : 0.35);
        ctx.lineWidth = (long ? 2 : 1) * ratio;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * u * 0.93, Math.sin(a) * u * 0.93);
        ctx.lineTo(Math.cos(a) * u * (long ? 0.86 : 0.89), Math.sin(a) * u * (long ? 0.86 : 0.89));
        ctx.stroke();
      }
      ctx.restore();

      // Segmented arcs turning one way.
      ctx.save();
      ctx.rotate(-this.angle * 0.8);
      ctx.lineWidth = 7 * ratio;
      for (let i = 0; i < 3; i += 1) {
        const start = (i / 3) * TAU;
        ctx.strokeStyle = rgba(0.55 + level * 0.3);
        ctx.beginPath(); ctx.arc(0, 0, u * 0.78, start, start + TAU / 3 - 0.55); ctx.stroke();
      }
      ctx.restore();

      // A dashed ring turning the other way.
      ctx.save();
      ctx.rotate(this.angle * 1.3);
      ctx.setLineDash([5 * ratio, 9 * ratio]);
      ctx.strokeStyle = rgba(0.5);
      ctx.lineWidth = 2 * ratio;
      ctx.beginPath(); ctx.arc(0, 0, u * 0.66, 0, TAU); ctx.stroke();
      ctx.restore();

      // The reactor blades, which swell with energy.
      const blades = 10;
      const inner = u * (0.30 + level * 0.03);
      const outer = u * (0.50 + level * 0.07);
      ctx.save();
      ctx.rotate(this.angle * 0.5);
      for (let i = 0; i < blades; i += 1) {
        const a0 = (i / blades) * TAU + 0.05;
        const a1 = ((i + 1) / blades) * TAU - 0.05;
        ctx.fillStyle = rgba(0.16 + level * 0.28);
        ctx.strokeStyle = rgba(0.8);
        ctx.lineWidth = 1.5 * ratio;
        ctx.beginPath();
        ctx.arc(0, 0, outer, a0, a1);
        ctx.arc(0, 0, inner, a1, a0, true);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();

      // Ripples that rise from the core while it is listening or speaking.
      if (this.mood === 'listening' || this.pulseEnergy > 0.02) {
        const strength = this.mood === 'listening' ? 0.5 + level * 0.5 : Math.min(1, this.pulseEnergy);
        for (let i = 0; i < 3; i += 1) {
          const phase = (t * 0.55 + i / 3) % 1;
          ctx.strokeStyle = rgba((1 - phase) * 0.5 * strength);
          ctx.lineWidth = 2 * ratio;
          ctx.beginPath(); ctx.arc(0, 0, u * (0.28 + phase * 0.45), 0, TAU); ctx.stroke();
        }
      }

      // Thinking: dots orbiting the core.
      if (this.mood === 'thinking') {
        for (let i = 0; i < 5; i += 1) {
          const a = t * 2.6 - i * 0.28;
          ctx.fillStyle = rgba(1 - i * 0.18);
          ctx.beginPath(); ctx.arc(Math.cos(a) * u * 0.58, Math.sin(a) * u * 0.58, (6 - i) * ratio, 0, TAU); ctx.fill();
        }
      }

      // The core.
      const coreRadius = u * (0.20 + level * 0.045);
      const core = ctx.createRadialGradient(0, 0, 0, 0, 0, coreRadius * 1.6);
      core.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      core.addColorStop(0.35, rgba(0.95));
      core.addColorStop(1, rgba(0));
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(0, 0, coreRadius * 1.6, 0, TAU); ctx.fill();

      ctx.restore();
    }
  }

  window.Reactor = Reactor;
})();
