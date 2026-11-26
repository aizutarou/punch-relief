/** Web Audio API だけで鳴らす合成SE（外部音声ファイル不要） */
export class Sfx {
  private ctx?: AudioContext;
  private master?: GainNode;
  private noise?: AudioBuffer;
  muted = false;

  /** ユーザー操作内で呼ぶ（iOS Safari の自動再生制限対策） */
  unlock() {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: "interactive" });
      const comp = this.ctx.createDynamicsCompressor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state !== "running") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.8;
  }

  private env(g: GainNode, t: number, peak: number, dur: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  private osc(type: OscillatorType, f0: number, f1: number, t: number, dur: number, peak: number, curveT = dur) {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + curveT);
    this.env(g, t, peak, dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseBurst(t: number, dur: number, peak: number, type: BiquadFilterType, f0: number, f1: number, q = 0.8) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise!;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    const g = c.createGain();
    this.env(g, t, peak, dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  private get ok() {
    return !!this.ctx && !!this.master && this.ctx.state === "running";
  }

  /** 風切り音（パンチ発射時） */
  whoosh() {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(t, 0.14, 0.22, "bandpass", 500 + Math.random() * 200, 2800, 0.9);
  }

  /** 打撃音。combo が増えるほどピッチが半音ずつ上がる（最大1オクターブ） */
  hit(power: number, combo: number, heavy: boolean) {
    if (!this.ok) return;
    const t = this.ctx!.currentTime;
    const pitch = Math.pow(2, Math.min(Math.max(combo - 1, 0), 12) / 12);
    this.osc("sine", 190 * pitch, 50, t, 0.22, 0.9 * (0.7 + 0.3 * power), 0.14);
    this.noiseBurst(t, 0.08, 0.6, "lowpass", 4500, 700);
    this.osc("triangle", 1300 * pitch, 300, t, 0.06, 0.3, 0.05);
    if (heavy) {
      this.osc("sine", 110, 26, t, 0.8, 1.2, 0.6);
      this.noiseBurst(t, 0.55, 0.8, "lowpass", 2400, 120);
      this.osc("sine", 1760, 1760, t + 0.02, 0.45, 0.12);
      this.osc("sine", 2349, 2349, t + 0.06, 0.4, 0.09);
    }
  }

  /** やられボイス風の「ぐえっ」 */
  grunt(heavy = false) {
    if (!this.ok) return;
    const c = this.ctx!;
    const t = c.currentTime + 0.01;
    const base = (heavy ? 340 : 230) * (0.8 + Math.random() * 0.5);
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(base, t);
    o.frequency.exponentialRampToValueAtTime(base * 0.55, t + 0.18);
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 900;
    f.Q.value = 3;
    const g = c.createGain();
    this.env(g, t, heavy ? 0.22 : 0.12, heavy ? 0.4 : 0.2);
    o.connect(f).connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.45);
  }

  /** 戻ってくる時のボヨ〜ン */
  boing() {
    if (!this.ok) return;
    const c = this.ctx!;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(170, t);
    o.frequency.exponentialRampToValueAtTime(430, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.45);
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 22;
    lg.gain.value = 25;
    lfo.connect(lg).connect(o.frequency);
    const g = c.createGain();
    this.env(g, t, 0.28, 0.5);
    o.connect(g).connect(this.master!);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.55);
    lfo.stop(t + 0.55);
  }
}
