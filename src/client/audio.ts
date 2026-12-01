// Procedural audio (WebAudio synthesis, no external files): sfx, ambience per biome/time, adaptive music.
export class Audio {
  ctx: AudioContext | null = null; master!: GainNode; music!: GainNode; sfxBus!: GainNode; amb!: GainNode;
  vol = { master: 0.7, music: 0.45, sfx: 0.8, amb: 0.5 };
  private noiseBuf: AudioBuffer | null = null;
  private nextNote = 0; private step = 0; private mood: 'explore' | 'night' | 'danger' | 'boss' | 'war' = 'explore';
  private ambNodes: { src: AudioBufferSourceNode; filt: BiquadFilterNode; g: GainNode } | null = null;
  start() {
    if (this.ctx) return;
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.connect(c.destination);
    this.music = c.createGain(); this.music.connect(this.master);
    this.sfxBus = c.createGain(); this.sfxBus.connect(this.master);
    this.amb = c.createGain(); this.amb.connect(this.master);
    const n = c.sampleRate * 2; this.noiseBuf = c.createBuffer(1, n, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const filt = c.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 600;
    const g = c.createGain(); g.gain.value = 0.05;
    src.connect(filt); filt.connect(g); g.connect(this.amb); src.start();
    this.ambNodes = { src, filt, g };
  }
  applyVolumes() { if (!this.ctx) return; this.master.gain.value = this.vol.master; this.music.gain.value = this.vol.music * 0.5; this.sfxBus.gain.value = this.vol.sfx; this.amb.gain.value = this.vol.amb; }
  private env(g: GainNode, t: number, a: number, d: number, peak: number) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.15, slide = 0, bus?: GainNode) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = c.createGain(); this.env(g, t, 0.005, dur, vol); o.connect(g); g.connect(bus ?? this.sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur: number, freq: number, vol = 0.2, q = 1, type: BiquadFilterType = 'bandpass') {
    if (!this.ctx || !this.noiseBuf) return; const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); this.env(g, t, 0.003, dur, vol); s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  sfx(kind: string) {
    switch (kind) {
      case 'dig': this.noise(0.12, 500 + Math.random() * 300, 0.25, 2); break;
      case 'break': this.noise(0.25, 300, 0.35, 1); this.tone(90, 0.15, 'triangle', 0.15, 0.5); break;
      case 'chop': this.noise(0.08, 1200, 0.3, 4); this.tone(180, 0.06, 'triangle', 0.12, 0.7); break;
      case 'fell': this.noise(0.6, 200, 0.4, 0.7, 'lowpass'); this.tone(70, 0.5, 'sine', 0.2, 0.5); break;
      case 'leaf': case 'pop': this.noise(0.1, 2500, 0.15, 1.5); break;
      case 'place': this.tone(220, 0.07, 'triangle', 0.15, 0.8); this.noise(0.05, 800, 0.15); break;
      case 'pickup': this.tone(880 + Math.random() * 100, 0.06, 'square', 0.06, 1.5); break;
      case 'swing': this.noise(0.12, 1800, 0.12, 0.8, 'highpass'); break;
      case 'hit': this.noise(0.1, 600, 0.35, 1); this.tone(140, 0.1, 'square', 0.12, 0.5); break;
      case 'hurt': this.tone(220, 0.2, 'sawtooth', 0.12, 0.4); break;
      case 'eat': for (let i = 0; i < 3; i++) setTimeout(() => this.noise(0.05, 900, 0.18, 3), i * 90); break;
      case 'craft': [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.12, 'triangle', 0.12), i * 70)); break;
      case 'levelup': [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, 'square', 0.08), i * 80)); break;
      case 'tamed': [440, 554, 659, 880].forEach((f, i) => setTimeout(() => this.tone(f, 0.25, 'sine', 0.15), i * 110)); break;
      case 'heart': this.tone(660, 0.12, 'sine', 0.1, 1.3); break;
      case 'roar': this.noise(1.4, 160, 0.6, 0.6, 'lowpass'); this.tone(60, 1.2, 'sawtooth', 0.25, 0.6); break;
      case 'splash': this.noise(0.3, 1400, 0.25, 0.8); break;
      case 'step': this.noise(0.04, 300 + Math.random() * 200, 0.05, 2); break;
      case 'ui': this.tone(660, 0.04, 'square', 0.05); break;
      case 'deny': this.tone(160, 0.12, 'square', 0.08, 0.8); break;
      case 'war': [196, 196, 233, 196].forEach((f, i) => setTimeout(() => this.tone(f, 0.35, 'sawtooth', 0.12), i * 300)); break;
    }
  }
  /** Ambience + adaptive music tick. */
  update(o: { biome: string; night: boolean; rain: number; danger: number; boss: boolean; war: boolean; water: number; under: boolean }) {
    if (!this.ctx || !this.ambNodes) return;
    const c = this.ctx, a = this.ambNodes;
    a.filt.frequency.setTargetAtTime(o.under ? 200 : o.rain > 0.1 ? 2400 : o.water > 0.3 ? 1200 : o.biome === 'jungle' ? 900 : 500, c.currentTime, 0.5);
    a.g.gain.setTargetAtTime(o.under ? 0.03 : 0.03 + o.rain * 0.12 + o.water * 0.05, c.currentTime, 0.8);
    // wildlife: birds/insects by day, crickets/frogs at night
    if (!o.under && Math.random() < 0.02) {
      if (o.night) this.tone(4200 + Math.random() * 400, 0.04, 'square', 0.015, 1, this.amb);
      else if (o.biome === 'jungle' || o.biome === 'forest' || o.biome === 'grassland') { const f = 1500 + Math.random() * 1500; this.tone(f, 0.08, 'sine', 0.03, 1.4, this.amb); setTimeout(() => this.tone(f * 1.2, 0.06, 'sine', 0.025, 0.9, this.amb), 90); }
    }
    this.mood = o.boss ? 'boss' : o.war ? 'war' : o.danger > 0.5 ? 'danger' : o.night ? 'night' : 'explore';
    // pentatonic generative music
    const now = c.currentTime;
    if (now < this.nextNote) return;
    const tempo = this.mood === 'boss' || this.mood === 'war' ? 0.18 : this.mood === 'danger' ? 0.24 : 0.42;
    this.nextNote = now + tempo;
    const scale = this.mood === 'night' ? [220, 247, 294, 330, 392, 440] : this.mood === 'boss' || this.mood === 'war' ? [110, 131, 147, 165, 196, 220] : [262, 294, 330, 392, 440, 523];
    this.step++;
    if (this.step % 8 === 0) this.tone(scale[0] / 2, tempo * 6, 'triangle', 0.08, 1, this.music);
    if (Math.random() < (this.mood === 'explore' ? 0.55 : 0.75)) this.tone(scale[Math.floor(Math.random() * scale.length)] * (Math.random() < 0.2 ? 2 : 1), tempo * 1.8, this.mood === 'boss' ? 'sawtooth' : 'triangle', 0.05, 1, this.music);
    if ((this.mood === 'boss' || this.mood === 'war') && this.step % 2 === 0) this.noise(0.08, 120, 0.25, 1, 'lowpass');
  }
}
