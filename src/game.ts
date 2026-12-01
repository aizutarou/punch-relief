import { Sfx } from "./audio";
import { FaceManager, Mood } from "./face";

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeIn = (t: number) => t * t;
const easeOutBack = (t: number) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

interface Punch {
  side: 1 | -1;
  t: number;
  rt: number;
  dur: number;
  tx: number;
  ty: number;
  willHit: boolean;
  force?: boolean;
  fin?: boolean;
  last?: boolean;
  hit: boolean;
}
interface Ring { x: number; y: number; r0: number; r1: number; t: number; life: number; lw: number; color: string }
interface Burst { x: number; y: number; t: number; life: number; rmin: number; rmax: number; angs: number[] }
interface Particle { x: number; y: number; vx: number; vy: number; t: number; life: number; size: number; rot: number; vr: number; color: string; star: boolean }
interface Pop { x: number; y: number; t: number; life: number; text: string; size: number; rot: number; color: string }

export interface Stats { hits: number; combo: number }

const WORDS = ["ドガッ!", "バキッ!", "ボコッ!", "ガツン!", "ドスッ!", "ベシッ!"];
const HEAVY_WORDS = ["ふっとべ〜!!", "ドッカーン!!", "SMASH!!"];
const MILESTONES: Record<number, [string, string]> = {
  25: ["まず25人!", "#7fd8ff"],
  50: ["折り返し!! 50人!", "#ffe14d"],
  75: ["あと25人!!", "#ff9a3c"],
  90: ["ラスト10人!!", "#ff4b4b"],
};
const STAGE_TINT = ["", "rgba(60,140,255,0.13)", "rgba(255,200,40,0.14)", "rgba(255,50,50,0.2)"];
const RUSH_WORDS = ["ボコボコボコ!!", "ドガドガドガ!!", "ぶっ飛べ!!"];

export class Game {
  private ctx: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private u = 1;
  private bg = document.createElement("canvas");

  private time = 0;
  private hitstop = 0;
  private shake = 0;
  private flash = 0;
  private pulse = 0;
  private flashColor = "#fff";

  private punches: Punch[] = [];
  private rings: Ring[] = [];
  private bursts: Burst[] = [];
  private parts: Particle[] = [];
  private pops: Pop[] = [];
  private nextSide: 1 | -1 = 1;

  hits = 0;
  combo = 0;
  private comboT = 0;
  onStats?: (s: Stats) => void;

  // ---- 100人斬りモード
  static readonly GOAL = 100;
  static readonly HITS_PER_ENEMY = 7;
  mode: "free" | "hundred" = "free";
  kills = 0;
  runT = 0;
  /** 顔パネルなどを開いている間は止める（タイムも進めない） */
  paused = false;
  private running = false;
  private done = false;
  private enemyHits = 0;
  private runEmitT = 0;
  onRun?: (s: { kills: number; time: number }) => void;
  onDone?: (time: number) => void;
  /** 敵が飛んでいって次の敵に入れ替わる時に呼ばれる */
  onSwap?: () => void;

  // ---- 必殺技
  static readonly SP_HITS = 35;
  /** 必殺技でまとめて倒す人数 */
  static readonly RUSH_HUNDRED = 10;
  static readonly RUSH_FREE = 6;
  sp = 0;
  private spec = { on: false, n: 0, tmr: 0, total: 0 };
  onSp?: (gauge: number) => void;

  // ターゲット（相手）の状態。すべてバネで元の位置に戻る
  private T = {
    x: 0, vx: 0, y: 0, vy: 0, rot: 0, vr: 0, zs: 1, vz: 0,
    sq: 0, vsq: 0, ha: 0, vha: 0, hy: 0, vhy: 0,
    mode: "idle" as "idle" | "flying",
    flyT: 0, damage: 0, lastHit: -9, moodT: 0, returning: false,
  };

  constructor(private canvas: HTMLCanvasElement, private sfx: Sfx, private face: FaceManager) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.resize();
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 100));
    let last = performance.now();
    const loop = (now: number) => {
      const raw = (now - last) / 1000;
      last = now;
      // 物理は最大33msで刻む。タイム計測は実時間（ただしタブ復帰時の飛びを防ぐため上限0.25秒）
      this.frame(Math.min(0.033, raw), Math.min(0.25, raw));
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------ layout
  private resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.u = Math.min(this.W / 480, this.H / 820);
    this.bg.width = this.canvas.width;
    this.bg.height = this.canvas.height;
    const b = this.bg.getContext("2d")!;
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawBackground(b);
  }

  private get cx() { return this.W / 2; }
  private get cy() { return this.H * 0.55; }
  /** 相手専用スケール（近づけて大きく見せる） */
  private get tu() { return this.u * 1.3; }

  private drawBackground(c: CanvasRenderingContext2D) {
    const { W, H } = this;
    const hor = H * 0.62;
    const wall = c.createLinearGradient(0, 0, 0, hor);
    wall.addColorStop(0, "#3a2a7a");
    wall.addColorStop(1, "#8a5ad0");
    c.fillStyle = wall;
    c.fillRect(0, 0, W, hor);
    // 壁の模様
    c.fillStyle = "rgba(255,255,255,0.05)";
    for (let i = -2; i < W / 60 + 2; i++) c.fillRect(i * 60, 0, 30, hor);
    // 床
    const floor = c.createLinearGradient(0, hor, 0, H);
    floor.addColorStop(0, "#5b3b9a");
    floor.addColorStop(1, "#2a1855");
    c.fillStyle = floor;
    c.fillRect(0, hor, W, H - hor);
    c.strokeStyle = "rgba(255,255,255,0.12)";
    c.lineWidth = 2;
    for (let i = -14; i <= 14; i++) {
      c.beginPath();
      c.moveTo(W / 2, hor);
      c.lineTo(W / 2 + i * W * 0.2, H);
      c.stroke();
    }
    for (let k = 1; k <= 9; k++) {
      const y = hor + (H - hor) * Math.pow(k / 9, 2);
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(W, y);
      c.stroke();
    }
    // ライト
    const spot = c.createRadialGradient(W / 2, H * 0.4, 20, W / 2, H * 0.4, Math.max(W, H) * 0.7);
    spot.addColorStop(0, "rgba(255,230,255,0.28)");
    spot.addColorStop(1, "rgba(0,0,0,0.45)");
    c.fillStyle = spot;
    c.fillRect(0, 0, W, H);
  }

  // ------------------------------------------------------------ input
  /** タップ位置へパンチ。連打OK（複数のパンチが同時進行する） */
  punch(x: number, y: number, force = false, fin = false, last = false) {
    this.sfx.unlock();
    if (this.paused) return;
    const { u } = this;
    const willHit = force || this.hitTest(x, y);
    const p: Punch = {
      side: this.nextSide,
      t: 0,
      rt: 0,
      dur: 0.085,
      tx: x,
      ty: Math.min(y, this.H * 0.86),
      willHit,
      force,
      fin,
      last,
      hit: false,
    };
    this.nextSide = (this.nextSide * -1) as 1 | -1;
    this.punches.push(p);
    if (this.punches.length > 6) this.punches.shift();
    this.sfx.whoosh();
    void u;
  }

  /** キーボード用: 頭あたりに打つ */
  punchCenter() {
    const { zs, x, y } = this.T;
    this.punch(this.cx + x + rnd(-40, 40) * this.u, this.cy + y - 190 * this.tu * zs + rnd(-30, 50) * this.u);
  }

  private hitTest(px: number, py: number) {
    const T = this.T;
    if (T.mode === "flying" || this.done) return false;
    const s = this.tu * T.zs;
    const cx = this.cx + T.x;
    const cy = this.cy + T.y;
    const hd = Math.hypot(px - cx, py - (cy - 195 * s));
    if (hd < 125 * s) return true;
    const bx = (px - cx) / (125 * s);
    const by = (py - (cy + 40 * s)) / (200 * s);
    return bx * bx + by * by < 1;
  }

  private startPos(side: number) {
    return { x: this.cx + side * this.W * 0.27, y: this.H * 0.93 };
  }

  // ------------------------------------------------------------ update
  private frame(realDt: number, wallDt: number) {
    this.time += realDt;
    this.shake *= Math.exp(-realDt * 13);
    this.flash = Math.max(0, this.flash - realDt * 4.5);
    this.pulse = Math.max(0, this.pulse - realDt * 6);

    if (this.paused) {
      this.render();
      return;
    }
    if (this.running && !this.done) {
      this.runT += wallDt;
      this.runEmitT -= wallDt;
      if (this.runEmitT <= 0) { this.runEmitT = 0.05; this.emitRun(); }
    }

    let dt = realDt;
    if (this.hitstop > 0) {
      this.hitstop -= realDt;
      dt = 0; // ヒットストップ中は世界が止まる（描画の微振動だけ継続）
    }
    if (dt > 0) this.update(dt);
    this.render();
  }

  private update(dt: number) {
    const T = this.T;
    const u = this.u;

    // コンボ
    if (this.combo > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) {
        this.combo = 0;
        this.emit();
      }
    }

    // ターゲット物理
    if (T.mode === "flying") {
      T.flyT -= dt;
      T.x += T.vx * dt;
      T.y += T.vy * dt;
      T.vy += 2600 * u * dt;
      T.rot += T.vr * dt;
      T.zs = Math.max(0.35, T.zs + T.vz * dt);
      const lim = this.W * 0.62;
      if (Math.abs(T.x) > lim) {
        T.x = Math.sign(T.x) * lim;
        T.vx *= -0.55;
        T.vr *= -0.6;
        this.shake = Math.max(this.shake, 8 * u);
      }
      if (T.y > this.H * 0.25) {
        T.y = this.H * 0.25;
        T.vy *= -0.5;
      }
      if (T.flyT <= 0) {
        if (this.mode === "hundred") {
          if (this.done) { T.mode = "idle"; T.returning = true; this.onDone?.(this.runT); }
          else this.summonEnemy(false);
        } else {
          T.mode = "idle";
          T.rot -= Math.round(T.rot / TAU) * TAU;
          T.returning = true;
          this.sfx.boing();
        }
      }
    } else {
      const k = T.returning ? 55 : 120;
      const c = T.returning ? 7 : 11;
      T.vx += (-k * T.x - c * T.vx) * dt;
      T.x += T.vx * dt;
      T.vy += (-k * T.y - c * T.vy) * dt;
      T.y += T.vy * dt;
      T.vr += (-90 * T.rot - 9 * T.vr) * dt;
      T.rot += T.vr * dt;
      T.vz += (-100 * (T.zs - 1) - 10 * T.vz) * dt;
      T.zs += T.vz * dt;
      if (T.returning && Math.hypot(T.x, T.y) < 10 * u && Math.abs(T.vx) < 60 * u) T.returning = false;
    }
    T.vsq += (-250 * T.sq - 14 * T.vsq) * dt;
    T.sq += T.vsq * dt;
    T.vha += (-140 * T.ha - 9 * T.vha) * dt;
    T.ha += T.vha * dt;
    T.vhy += (-200 * T.hy - 12 * T.vhy) * dt;
    T.hy += T.vhy * dt;
    T.moodT -= dt;
    if (this.time - T.lastHit > 1.2) T.damage = Math.max(0, T.damage - 0.15 * dt);

    // 必殺技: 次々と敵を呼び出して吹っ飛ばす
    const sp = this.spec;
    if (sp.on) {
      sp.tmr -= dt;
      if (sp.tmr <= 0) {
        if (sp.n >= sp.total || this.done) {
          sp.on = false;
        } else {
          sp.tmr += 0.15;
          sp.n++;
          if (sp.n > 1 || this.T.mode === "flying") this.summonEnemy(true);
          const s = this.tu;
          this.punch(this.cx + rnd(-30, 30) * s, this.cy - 185 * s + rnd(-20, 30) * s, true, true, sp.n >= sp.total);
        }
      }
    }

    // パンチ進行
    for (const p of this.punches) {
      if (!p.hit) {
        p.t += dt;
        if (p.t >= p.dur) {
          p.hit = true;
          if (p.willHit && (p.force || this.hitTest(p.tx, p.ty))) this.onHit(p);
          else this.onWhiff(p);
        }
      } else {
        p.rt += dt;
      }
    }
    this.punches = this.punches.filter((p) => p.rt < 0.17);

    // エフェクト
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.life);
    for (const b of this.bursts) b.t += dt;
    this.bursts = this.bursts.filter((b) => b.t < b.life);
    for (const q of this.parts) {
      q.t += dt;
      q.vy += 1800 * u * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.rot += q.vr * dt;
    }
    this.parts = this.parts.filter((q) => q.t < q.life);
    for (const p of this.pops) p.t += dt;
    this.pops = this.pops.filter((p) => p.t < p.life);
  }

  /** 節目の演出: 紙吹雪・フラッシュ・大きな文字 */
  private celebrate(text: string, color: string, confetti: number) {
    const { u } = this;
    this.flash = Math.max(this.flash, 0.7);
    this.flashColor = color;
    for (let i = 0; i < 3; i++) {
      this.rings.push({ x: this.cx, y: this.H * 0.4, r0: 10 * u, r1: (380 + i * 200) * u, t: -i * 0.1, life: 0.7, lw: 16 * u, color: i % 2 ? color : "#fff" });
    }
    const cols = ["#ffe14d", "#ff6b9a", "#7fd8ff", "#9cff8a", "#ff9a3c", "#fff"];
    for (let i = 0; i < confetti; i++) {
      this.parts.push({
        x: rnd(0, this.W), y: rnd(-80, -10) * u, vx: rnd(-120, 120) * u, vy: rnd(100, 500) * u,
        t: 0, life: rnd(1.3, 2.2), size: rnd(8, 16) * u, rot: rnd(0, TAU), vr: rnd(-10, 10),
        color: cols[i % cols.length], star: i % 3 === 0,
      });
    }
    this.pops.push({ x: this.cx, y: this.H * 0.42, t: 0, life: 1.6, text, size: 66 * u, rot: -0.06, color });
    if (navigator.vibrate) navigator.vibrate([20, 30, 20, 30, 40]);
  }

  /** 次の敵をその場に素早く呼び出す（ポンと拡大して登場） */
  private summonEnemy(inRush: boolean) {
    const T = this.T;
    T.mode = "idle";
    T.returning = false;
    T.x = 0; T.vx = 0; T.y = 0; T.vy = 0; T.rot = 0; T.vr = 0;
    T.zs = 0.55; T.vz = 7;
    T.sq = 0; T.vsq = 0; T.damage = 0; T.lastHit = -9; T.moodT = 0;
    this.enemyHits = 0;
    if (this.mode === "hundred") this.onSwap?.();
    if (!inRush) this.sfx.boing();
  }

  private emitRun() {
    this.onRun?.({ kills: this.kills, time: this.runT });
  }

  /** モード切替・やり直し */
  setMode(m: "free" | "hundred") {
    this.mode = m;
    this.resetRun();
  }

  resetRun() {
    this.kills = 0;
    this.runT = 0;
    this.running = false;
    this.done = false;
    this.enemyHits = 0;
    this.spec = { on: false, n: 0, tmr: 0, total: 0 };
    const T = this.T;
    T.mode = "idle";
    T.returning = true;
    T.damage = 0;
    this.emitRun();
  }

  /** 必殺技。ゲージが満タンの時だけ発動 */
  fireSpecial(): boolean {
    if (this.paused || this.sp < 1 || this.spec.on || this.done) return false;
    this.sfx.unlock();
    this.sp = 0;
    this.spec = { on: true, n: 0, tmr: 0, total: this.mode === "hundred" ? Game.RUSH_HUNDRED : Game.RUSH_FREE };
    this.flash = 0.6;
    this.flashColor = "#ffd24d";
    this.pops.push({ x: this.cx, y: this.H * 0.72, t: 0, life: 0.8, text: "必殺!! ボコスカ乱舞!!", size: 52 * this.u, rot: 0.06, color: "#ffe14d" });
    this.onSp?.(0);
    return true;
  }

  private emit() {
    this.onStats?.({ hits: this.hits, combo: this.combo });
  }

  private onWhiff(p: Punch) {
    if (p.last) this.spec.on = false;
    this.rings.push({ x: p.tx, y: p.ty, r0: 6 * this.u, r1: 50 * this.u, t: 0, life: 0.2, lw: 4, color: "rgba(255,255,255,0.7)" });
  }

  private onHit(p: Punch) {
    const { u, T } = this;
    this.hits = this.face.addHit();
    this.combo++;
    this.comboT = 1.4;
    const combo = this.combo;
    const sp = this.spec;
    const inSp = sp.on;
    if (this.mode === "hundred" && !this.running && !this.done) { this.running = true; this.runT = 0; }
    let heavy: boolean;
    if (inSp) heavy = true;
    else if (this.mode === "hundred") heavy = ++this.enemyHits >= Game.HITS_PER_ENEMY;
    else heavy = combo % 7 === 0;
    if (!inSp) {
      const was = this.sp;
      this.sp = Math.min(1, this.sp + 1 / Game.SP_HITS);
      if (was < 1 && this.sp >= 1) this.pops.push({ x: this.cx, y: this.H * 0.78, t: 0, life: 1.1, text: "必殺技OK!", size: 46 * u, rot: -0.1, color: "#ff9a3c" });
      this.onSp?.(this.sp);
    }
    const big = inSp && !!p.last;
    if (heavy && this.mode === "hundred") {
      this.kills++;
      this.enemyHits = 0;
      if (this.kills >= Game.GOAL) { this.done = true; this.running = false; this.emitRun(); this.celebrate("100人斬り達成!!", "#ffe14d", 140); }
      else {
        this.emitRun();
        const m = MILESTONES[this.kills];
        if (m) this.celebrate(m[0], m[1], 70);
        else if (this.kills % 10 === 0) this.pops.push({ x: this.cx, y: this.H * 0.26, t: 0, life: 0.9, text: `${this.kills}人!`, size: 56 * u, rot: -0.06, color: "#ffffff" });
      }
    }
    const power = heavy ? 1 : 0.7 + 0.3 * Math.min(combo, 8) / 8;

    const s = this.tu * T.zs;
    const cx = this.cx + T.x;
    const cy = this.cy + T.y;
    const dirx = clamp((p.tx - cx) / (125 * s), -1, 1);
    const diry = clamp((p.ty - (cy - 100 * s)) / (200 * s), -1, 1);
    const pushx = clamp(-dirx * 0.8 - p.side * 0.35 + rnd(-0.2, 0.2), -1, 1);
    const pushy = -diry * 0.6;

    T.lastHit = this.time;
    T.moodT = 0.32;
    T.damage = Math.min(1, T.damage + 0.11);

    if (heavy) {
      T.mode = "flying";
      T.flyT = this.mode === "hundred" ? 0.3 : 0.75;
      T.returning = false;
      const dx = Math.abs(pushx) < 0.3 ? (Math.random() < 0.5 ? -1 : 1) * 0.7 : pushx;
      T.vx = dx * (big ? 3000 : 2300) * u;
      T.vy = (big ? -2100 : -1700) * u;
      T.vr = Math.sign(dx) * rnd(10, 14);
      T.vz = -1.1;
    } else {
      T.vx += pushx * 1100 * u * power;
      T.vy += pushy * 500 * u * power;
      T.vz -= 1.8 * power;
      T.vr += pushx * 2.4 * power;
    }
    T.vsq += 3 * power;
    T.vha += pushx * 8 * power;
    T.vhy -= 300 * power;

    // ヒットストップ
    this.hitstop = Math.max(this.hitstop, big ? 0.28 : inSp ? 0.03 : heavy ? (this.mode === "hundred" ? 0.09 : 0.17) : combo > 6 ? 0.045 : 0.065);

    // 画面演出
    this.shake = Math.max(this.shake, (big ? 60 : heavy ? 30 : 9 + 8 * power) * u);
    this.flash = Math.max(this.flash, heavy ? 0.75 : 0.22);
    this.flashColor = heavy ? "#ffe9a8" : "#fff";
    this.pulse = 1;

    const hx = p.tx;
    const hy = p.ty;
    this.rings.push({ x: hx, y: hy, r0: 10 * u, r1: (heavy ? 420 : 210) * u, t: 0, life: heavy ? 0.45 : 0.3, lw: 14 * u, color: "#fff" });
    this.rings.push({ x: hx, y: hy, r0: 4 * u, r1: (heavy ? 300 : 140) * u, t: 0, life: heavy ? 0.4 : 0.26, lw: 8 * u, color: "#ffd24d" });
    const n = heavy ? 34 : 22;
    this.bursts.push({
      x: hx, y: hy, t: 0, life: heavy ? 0.34 : 0.2,
      rmin: (heavy ? 60 : 45) * u, rmax: Math.hypot(this.W, this.H),
      angs: Array.from({ length: n }, (_, i) => (i / n) * TAU + rnd(-0.08, 0.08)),
    });
    const pc = heavy ? 26 : 12;
    for (let i = 0; i < pc; i++) {
      const a = rnd(0, TAU);
      const sp = rnd(300, heavy ? 1500 : 950) * u;
      this.parts.push({
        x: hx, y: hy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 200 * u,
        t: 0, life: rnd(0.4, 0.8), size: rnd(8, heavy ? 26 : 18) * u, rot: rnd(0, TAU), vr: rnd(-12, 12),
        color: ["#ffe14d", "#fff", "#ff9a3c", "#ff6b9a"][i % 4], star: i % 3 !== 0,
      });
    }
    const words = inSp && !big ? RUSH_WORDS : heavy ? HEAVY_WORDS : WORDS;
    this.pops.push({
      x: hx + rnd(-30, 30) * u, y: hy - 50 * u, t: 0, life: heavy ? 0.9 : 0.55,
      text: words[Math.floor(Math.random() * words.length)],
      size: (heavy ? 84 : 52 + 6 * Math.min(combo, 6)) * u, rot: rnd(-0.3, 0.3),
      color: heavy ? "#ff4b4b" : "#ffe14d",
    });

    if (big) {
      this.flash = 1;
      this.flashColor = "#fff6c2";
      for (let i = 0; i < 3; i++) {
        this.rings.push({ x: hx, y: hy, r0: 10 * u, r1: (500 + i * 220) * u, t: -i * 0.08, life: 0.6, lw: (22 - i * 5) * u, color: i % 2 ? "#ffd24d" : "#fff" });
      }
      this.pops.push({ x: this.cx, y: this.H * 0.3, t: 0, life: 1.2, text: "必殺!! ボコスカ砲!!", size: 74 * u, rot: -0.08, color: "#ff4b4b" });
      sp.on = false;
    }

    // 音・振動
    this.sfx.hit(power, combo, heavy);
    this.sfx.grunt(heavy);
    if (navigator.vibrate) navigator.vibrate(heavy ? [30, 20, 40] : 12);
    this.emit();
  }

  // ------------------------------------------------------------ render
  private render() {
    const { ctx, W, H, u } = this;
    ctx.setTransform(Math.min(2, window.devicePixelRatio || 1), 0, 0, Math.min(2, window.devicePixelRatio || 1), 0, 0);
    ctx.drawImage(this.bg, 0, 0, W, H);
    if (this.mode === "hundred") {
      const st = this.kills >= 75 ? 3 : this.kills >= 50 ? 2 : this.kills >= 25 ? 1 : 0;
      if (st > 0) {
        ctx.fillStyle = STAGE_TINT[st];
        ctx.fillRect(0, 0, W, H);
        if (st === 3) {
          ctx.fillStyle = `rgba(255,40,40,${0.06 + 0.06 * Math.sin(this.time * 5)})`;
          ctx.fillRect(0, 0, W, H);
        }
      }
    }

    ctx.save();
    // 画面シェイク + 衝撃ズーム
    const sh = this.shake;
    const z = 1 + this.pulse * 0.035;
    ctx.translate(W / 2 + rnd(-sh, sh), H / 2 + rnd(-sh, sh));
    ctx.rotate(rnd(-sh, sh) * 0.0015);
    ctx.scale(z, z);
    ctx.translate(-W / 2, -H / 2);

    this.drawTarget();
    this.drawBursts();
    this.drawFists();
    this.drawRings();
    this.drawParticles();
    this.drawPops();
    ctx.restore();

    if (this.flash > 0.01) {
      ctx.globalAlpha = Math.min(1, this.flash);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    void u;
  }

  private mood(): Mood {
    const T = this.T;
    if (T.mode === "flying") return "fly";
    if (T.moodT > 0) return "hit";
    if (T.damage > 0.55) return "dizzy";
    return "normal";
  }

  private drawTarget() {
    const { ctx, u, T, time } = this;
    const jit = this.hitstop > 0 ? 3 * u : 0;
    const x = this.cx + T.x + rnd(-jit, jit);
    const y = this.cy + T.y + rnd(-jit, jit);
    const zs = T.zs;

    // 影
    const tu = this.tu;
    const floorY = this.cy + 262 * tu;
    const lift = clamp(-T.y / (this.H * 0.8), 0, 0.7);
    ctx.fillStyle = `rgba(0,0,0,${0.32 * (1 - lift)})`;
    ctx.beginPath();
    ctx.ellipse(this.cx + T.x * 0.92, floorY, 150 * tu * zs * (1 - lift * 0.5), 32 * tu * zs, 0, 0, TAU);
    ctx.fill();

    const skin = this.face.skin;
    const breath = Math.sin(time * 3) * 0.012;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(T.rot);
    ctx.scale(tu * zs * (1 + T.sq), tu * zs * (1 - T.sq * 0.8 + breath));
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = "#2a1a1a";
    ctx.lineWidth = 7;

    const flail = T.mode === "flying" ? Math.sin(time * 28) * 0.7 : 0;
    // 足
    for (const s of [-1, 1]) {
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.roundRect(s * 48 - 20, 140, 40, 80, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#333";
      ctx.beginPath();
      ctx.ellipse(s * 48 + s * 4, 228, 46, 22, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    // 腕
    const out = 0.22 + clamp(Math.abs(T.vx) / (1500 * u), 0, 1) * 0.8 + (T.mode === "flying" ? 0.8 : 0);
    for (const s of [-1, 1]) {
      const a = out + flail * s + Math.sin(time * 2.2 + s) * 0.04;
      const sx = s * 98, sy = -50;
      const hx = sx + s * Math.sin(a) * 118, hy = sy + Math.cos(a) * 118;
      ctx.strokeStyle = "#2a1a1a";
      ctx.lineWidth = 46;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.strokeStyle = "#ffcc33";
      ctx.lineWidth = 34;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = skin;
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#2a1a1a";
      ctx.beginPath(); ctx.arc(hx, hy + 8, 22, 0, TAU); ctx.fill(); ctx.stroke();
    }
    // 胴
    ctx.fillStyle = "#ffcc33";
    ctx.beginPath();
    ctx.roundRect(-108, -92, 216, 252, 76);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ff7a3c";
    ctx.fillRect(-100, 20, 200, 22);
    ctx.fillStyle = "#fff";
    this.star(0, -20, 26);
    ctx.fill();
    ctx.stroke();

    // 首 + 頭
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.roundRect(-24, -112, 48, 40, 14);
    ctx.fill();
    ctx.stroke();

    const dizzy = T.damage > 0.55 && T.mode !== "flying" ? Math.sin(time * 6) * 0.1 : 0;
    ctx.save();
    ctx.translate(0, -95 + T.hy);
    ctx.rotate(T.ha + dizzy);
    const tex = this.face.get(this.mood(), T.damage, time);
    ctx.drawImage(tex, -125, -230, 250, 250);
    ctx.restore();

    // ぴよぴよ星
    if (T.damage > 0.55 && T.mode !== "flying") {
      ctx.fillStyle = "#ffe14d";
      ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        const a = time * 5 + (i * TAU) / 3;
        this.star(Math.cos(a) * 105, -285 + Math.sin(a) * 24 + T.hy, 15);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private star(x: number, y: number, r: number, rot = 0) {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.45 : r;
      const a = rot - Math.PI / 2 + (i * Math.PI) / 5;
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  private drawBursts() {
    const { ctx } = this;
    for (const b of this.bursts) {
      const q = b.t / b.life;
      ctx.globalAlpha = 1 - q * q;
      const r0 = b.rmin * (1 + q * 0.8);
      b.angs.forEach((a, i) => {
        const w = 0.035 + (i % 3) * 0.015;
        ctx.fillStyle = i % 2 ? "#ffffff" : "#1a0f2e";
        ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(a) * r0, b.y + Math.sin(a) * r0);
        ctx.lineTo(b.x + Math.cos(a - w) * b.rmax, b.y + Math.sin(a - w) * b.rmax);
        ctx.lineTo(b.x + Math.cos(a + w) * b.rmax, b.y + Math.sin(a + w) * b.rmax);
        ctx.closePath();
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    }
  }

  private drawPlayerBack() {
    const { ctx, u, W, H } = this;
    // 肩
    ctx.fillStyle = "#2f3f9e";
    ctx.strokeStyle = "#141a4a";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(W / 2, H + 120 * u, Math.min(W * 0.62, 470 * u), 175 * u, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // 後頭部
    ctx.fillStyle = "#1a1a28";
    ctx.beginPath();
    ctx.arc(W / 2, H + 30 * u, 135 * u, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath();
    ctx.ellipse(W / 2 - 40 * u, H - 70 * u, 50 * u, 18 * u, -0.3, 0, TAU);
    ctx.fill();
  }

  private fistPose(p: Punch | null, side: 1 | -1) {
    const { u, time } = this;
    const st = this.startPos(side);
    if (!p) {
      return { x: st.x, y: st.y + Math.sin(time * 2 + side) * 5 * u, s: 1.5, a: -side * 0.15 };
    }
    const f = p.hit ? 1 - easeIn(clamp(p.rt / 0.17, 0, 1)) : easeOut(clamp(p.t / p.dur, 0, 1));
    const x = lerp(st.x, p.tx, f);
    const y = lerp(st.y, p.ty, f);
    const s = lerp(1.5, 0.8, f);
    const a = clamp(Math.atan2(p.tx - st.x, st.y - p.ty), -0.8, 0.8) * 0.6 * f + -side * 0.15 * (1 - f);
    return { x, y, s, a };
  }

  private drawFists() {
    const active: Record<string, Punch | null> = { "1": null, "-1": null };
    for (const p of this.punches) active[String(p.side)] = p; // 同じ側は最新を優先
    // 待機側の拳 → 打っている拳の順に描画
    for (const side of [-1, 1] as const) {
      const p = active[String(side)];
      if (!p) this.drawFist(this.fistPose(null, side), side, 1);
    }
    for (const p of this.punches) {
      // 残像
      if (!p.hit) {
        for (let k = 3; k >= 1; k--) {
          const q = { ...p, t: Math.max(0, p.t - k * 0.016) };
          this.drawFist(this.fistPose(q, p.side), p.side, 0.16 * (4 - k) / 3);
        }
      }
      this.drawFist(this.fistPose(p, p.side), p.side, 1);
    }
  }

  private drawFist(pose: { x: number; y: number; s: number; a: number }, side: 1 | -1, alpha: number) {
    const { ctx, u } = this;
    const R = 62 * u * pose.s;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    // 腕（袖）
    const ax = this.cx + side * this.W * 0.42;
    const ay = this.H + 150 * u;
    ctx.strokeStyle = "#141a4a";
    ctx.lineWidth = R * 1.95;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(pose.x, pose.y + R * 0.6); ctx.stroke();
    ctx.strokeStyle = "#3f55d6";
    ctx.lineWidth = R * 1.65;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(pose.x, pose.y + R * 0.6); ctx.stroke();
    // 袖口
    ctx.strokeStyle = "#e9ecff";
    ctx.lineWidth = R * 0.32;
    ctx.beginPath();
    ctx.moveTo(pose.x - R * 0.8, pose.y + R * 0.95);
    ctx.lineTo(pose.x + R * 0.8, pose.y + R * 0.95);
    ctx.stroke();

    // 拳
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.a);
    ctx.fillStyle = "#ffd2a8";
    ctx.strokeStyle = "#3b2216";
    ctx.lineWidth = Math.max(3, R * 0.09);
    ctx.beginPath();
    ctx.roundRect(-R, -R * 0.85, R * 2, R * 1.75, R * 0.5);
    ctx.fill();
    ctx.stroke();
    // 指
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const fx = -R + (R * 2 * i) / 4;
      ctx.moveTo(fx, -R * 0.85);
      ctx.lineTo(fx, -R * 0.1);
    }
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse(-R * 0.75 + i * R * 0.5, -R * 0.6, R * 0.1, R * 0.07, 0, 0, TAU);
      ctx.fill();
    }
    // 親指
    ctx.fillStyle = "#ffd2a8";
    ctx.beginPath();
    ctx.ellipse(-side * R * 0.92, R * 0.25, R * 0.3, R * 0.5, side * 0.3, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawRings() {
    const { ctx } = this;
    for (const r of this.rings) {
      const q = Math.max(0, r.t / r.life);
      ctx.globalAlpha = r.t < 0 ? 0 : 1 - q;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.lw * (1 - q));
      ctx.beginPath();
      ctx.arc(r.x, r.y, lerp(r.r0, r.r1, easeOut(q)), 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private drawParticles() {
    const { ctx } = this;
    for (const q of this.parts) {
      const k = 1 - q.t / q.life;
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.fillStyle = q.color;
      ctx.strokeStyle = "#2a1a1a";
      ctx.lineWidth = 2;
      if (q.star) {
        this.star(q.x, q.y, q.size * (0.4 + k * 0.6), q.rot);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, q.size * 0.25, q.size * 0.7 * k, Math.atan2(q.vy, q.vx) + Math.PI / 2, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawPops() {
    const { ctx } = this;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const p of this.pops) {
      const q = p.t / p.life;
      const sc = q < 0.18 ? easeOutBack(q / 0.18) : 1 + (q - 0.18) * 0.12;
      ctx.save();
      ctx.globalAlpha = q > 0.65 ? 1 - (q - 0.65) / 0.35 : 1;
      ctx.translate(p.x, p.y - q * 40 * this.u);
      ctx.rotate(p.rot);
      ctx.scale(sc, sc);
      ctx.font = `900 ${p.size}px "Hiragino Maru Gothic ProN","Hiragino Sans","Noto Sans JP",system-ui,sans-serif`;
      ctx.lineWidth = p.size * 0.22;
      ctx.strokeStyle = "#2a1020";
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
  }
}
