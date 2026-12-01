export type Mood = "normal" | "hit" | "dizzy" | "fly";
export type HairStyle = "none" | "short" | "spiky" | "bob";
export type EyeStyle = "round" | "angry" | "sleepy" | "led";

export interface FaceParams {
  name: string;
  skin: string;
  hair: string;
  hairStyle: HairStyle;
  eyes: EyeStyle;
  ears: "none" | "cat";
  glasses: boolean;
  mustache: boolean;
  antenna: boolean;
  blush: boolean;
  square: boolean;
}

export const PRESETS: FaceParams[] = [
  { name: "ふつう", skin: "#ffd9b3", hair: "#5a3a22", hairStyle: "short", eyes: "round", ears: "none", glasses: false, mustache: false, antenna: false, blush: true, square: false },
  { name: "おこりんぼ", skin: "#ffcfa3", hair: "#d8381e", hairStyle: "spiky", eyes: "angry", ears: "none", glasses: false, mustache: false, antenna: false, blush: false, square: false },
  { name: "ヒゲ部長", skin: "#f3c39a", hair: "#2b2b2b", hairStyle: "none", eyes: "sleepy", ears: "none", glasses: true, mustache: true, antenna: false, blush: false, square: false },
  { name: "ねこ", skin: "#ffb766", hair: "#ffb766", hairStyle: "none", eyes: "round", ears: "cat", glasses: false, mustache: false, antenna: false, blush: true, square: false },
  { name: "ロボ", skin: "#b9c4d6", hair: "#6b7a90", hairStyle: "none", eyes: "led", ears: "none", glasses: false, mustache: false, antenna: true, blush: false, square: true },
  { name: "おかっぱ", skin: "#ffe0c8", hair: "#1d1d2b", hairStyle: "bob", eyes: "round", ears: "none", glasses: false, mustache: false, antenna: false, blush: true, square: false },
];

const OUT = "#2a1a1a";
function spiral(ctx: CanvasRenderingContext2D, x: number, y: number, rot: number, dir: number) {
  ctx.beginPath();
  for (let a = 0; a < Math.PI * 6; a += 0.3) {
    const r = a * 1.7;
    const px = x + Math.cos(a * dir + rot) * r;
    const py = y + Math.sin(a * dir + rot) * r;
    if (a === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, dir: 1 | -1) {
  ctx.beginPath();
  ctx.moveTo(x - 13 * dir, y - 13);
  ctx.lineTo(x + 11 * dir, y);
  ctx.lineTo(x - 13 * dir, y + 13);
  ctx.stroke();
}

export interface Layout { ex: [number, number]; ey: number; my: number; k: number }
export const DEFAULT_LAYOUT: Layout = { ex: [88, 168], ey: 124, my: 186, k: 1 };
let EX: number[] = DEFAULT_LAYOUT.ex;
let EY = DEFAULT_LAYOUT.ey;
let MY = DEFAULT_LAYOUT.my;
let EK = 1;
function setLayout(l: Layout) {
  EX = l.ex;
  EY = l.ey;
  MY = l.my;
  EK = l.k;
}

/** 目・口など「表情」だけを描く（プリセット/写真の両方で共通利用） */
function drawExpression(ctx: CanvasRenderingContext2D, mood: Mood, t: number, opts: { cover: boolean; eyes: EyeStyle; mouthMustache: boolean }) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = OUT;
  ctx.fillStyle = OUT;
  const { cover, eyes } = opts;

  if (mood === "normal" && !cover) {
    // 目
    for (let i = 0; i < 2; i++) {
      const x = EX[i];
      if (eyes === "led") {
        ctx.fillStyle = "#222";
        ctx.fillRect(x - 17, EY - 14, 34, 28);
        ctx.fillStyle = "#59ff9a";
        ctx.fillRect(x - 12, EY - 9, 24, 18);
        ctx.fillStyle = OUT;
      } else if (eyes === "sleepy") {
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(x, EY + 2, 13, Math.PI * 1.05, Math.PI * 1.95, true);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(x, EY, 11, 15, 0, 0, 7);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(x - 3, EY - 5, 4.5, 0, 7);
        ctx.fill();
        ctx.fillStyle = OUT;
      }
    }
    // 眉
    // （怒り眉は drawPresetFace 側で描画）
    if (eyes !== "led" && eyes !== "angry") {
      ctx.lineWidth = 6;
      for (let i = 0; i < 2; i++) {
        const x = EX[i];
        ctx.beginPath();
        ctx.moveTo(x - 16, EY - 30);
        ctx.quadraticCurveTo(x, EY - 40, x + 16, EY - 30);
        ctx.stroke();
      }
    }
  } else if (mood === "hit") {
    ctx.lineWidth = 9;
    if (cover) whiteEyes(ctx, 22 * EK);
    chevron(ctx, EX[0], EY, 1);
    chevron(ctx, EX[1], EY, -1);
  } else if (mood === "dizzy") {
    ctx.lineWidth = 4;
    if (cover) whiteEyes(ctx, 24 * EK);
    ctx.strokeStyle = OUT;
    spiral(ctx, EX[0], EY, t * 9, 1);
    spiral(ctx, EX[1], EY, -t * 9, -1);
  } else if (mood === "fly") {
    if (cover || true) {
      ctx.fillStyle = "#fff";
      ctx.lineWidth = 6;
      for (const x of EX) {
        ctx.beginPath();
        ctx.arc(x, EY, 21, 0, 7);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = OUT;
      for (const x of EX) {
        ctx.beginPath();
        ctx.arc(x + Math.sin(t * 30) * 3, EY, 5, 0, 7);
        ctx.fill();
      }
    }
  } else if (cover) {
    // 写真 + normal: 何も描かない
    return;
  }

  // 口
  const my = MY;
  if (cover && mood === "normal") return;
  ctx.lineWidth = 7;
  ctx.strokeStyle = OUT;
  if (mood === "normal") {
    ctx.beginPath();
    if (eyes === "angry") {
      ctx.moveTo(104, my + 4);
      ctx.lineTo(152, my + 4);
    } else {
      ctx.arc(128, my - 14, 22, Math.PI * 0.15, Math.PI * 0.85);
    }
    ctx.stroke();
  } else if (mood === "hit") {
    mouthOpen(ctx, 128, my + 4, 17, 22);
  } else if (mood === "dizzy") {
    ctx.beginPath();
    ctx.moveTo(98, my + 2);
    for (let i = 1; i <= 6; i++) ctx.lineTo(98 + i * 10, my + 2 + (i % 2 ? 7 : -7));
    ctx.stroke();
  } else {
    mouthOpen(ctx, 128, my + 8, 28, 34);
  }
}

function whiteEyes(ctx: CanvasRenderingContext2D, r: number) {
  const s = ctx.strokeStyle;
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = OUT;
  ctx.lineWidth = 5;
  for (const x of EX) {
    ctx.beginPath();
    ctx.ellipse(x, EY, r, r - 2, 0, 0, 7);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = OUT;
  ctx.strokeStyle = s;
}

function mouthOpen(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  ctx.fillStyle = "#7a1020";
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, 7);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = OUT;
  ctx.stroke();
  ctx.fillStyle = "#ff7a8a";
  ctx.beginPath();
  ctx.ellipse(x, y + ry * 0.5, rx * 0.6, ry * 0.4, 0, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = OUT;
}

/** 256x256 の論理座標でプリセット顔を描く */
export function drawPresetFace(ctx: CanvasRenderingContext2D, p: FaceParams, mood: Mood, damage: number, t: number) {
  setLayout(DEFAULT_LAYOUT);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 7;
  ctx.strokeStyle = OUT;

  // 後ろ髪
  if (p.hairStyle === "bob") {
    ctx.fillStyle = p.hair;
    ctx.beginPath();
    ctx.roundRect(14, 40, 228, 176, 60);
    ctx.fill();
    ctx.stroke();
  }
  // 耳
  if (p.ears === "cat") {
    for (const s of [-1, 1]) {
      ctx.fillStyle = p.skin;
      ctx.beginPath();
      ctx.moveTo(128 + s * 100, 70);
      ctx.lineTo(128 + s * 88, 6);
      ctx.lineTo(128 + s * 36, 36);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ff9fb2";
      ctx.beginPath();
      ctx.moveTo(128 + s * 86, 56);
      ctx.lineTo(128 + s * 80, 26);
      ctx.lineTo(128 + s * 54, 42);
      ctx.closePath();
      ctx.fill();
    }
  } else if (p.hairStyle !== "bob") {
    ctx.fillStyle = p.skin;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(128 + s * 106, 140, 19, 0, 7);
      ctx.fill();
      ctx.stroke();
    }
  }
  if (p.antenna) {
    ctx.beginPath();
    ctx.moveTo(128, 30);
    ctx.lineTo(128, 6);
    ctx.stroke();
    ctx.fillStyle = "#ff4b4b";
    ctx.beginPath();
    ctx.arc(128, 8, 9, 0, 7);
    ctx.fill();
    ctx.stroke();
  }

  // 顔
  ctx.fillStyle = p.skin;
  ctx.beginPath();
  if (p.square) ctx.roundRect(20, 28, 216, 208, 40);
  else ctx.ellipse(128, 132, 108, 104, 0, 0, 7);
  ctx.fill();
  ctx.stroke();

  // 髪（前髪）
  if (p.hairStyle !== "none") {
    ctx.fillStyle = p.hair;
    ctx.beginPath();
    if (p.hairStyle === "spiky") {
      ctx.moveTo(24, 106);
      const pts = [24, 70, 56, 20, 90, 62, 128, 4, 166, 62, 200, 20, 232, 70, 232, 106];
      for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.quadraticCurveTo(128, 78, 24, 106);
    } else {
      ctx.ellipse(128, 132, 111, 107, 0, Math.PI * 1.03, Math.PI * 1.97);
      ctx.quadraticCurveTo(190, 70, 128, 96);
      ctx.quadraticCurveTo(80, 60, 18, 126);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // 頬
  if (p.blush) {
    ctx.fillStyle = "rgba(255,90,120,0.45)";
    for (const x of [66, 190]) {
      ctx.beginPath();
      ctx.ellipse(x, 164, 20, 12, 0, 0, 7);
      ctx.fill();
    }
  }
  drawDamage(ctx, damage);

  // 鼻
  ctx.lineWidth = 5;
  ctx.strokeStyle = OUT;
  ctx.beginPath();
  ctx.moveTo(122, 150);
  ctx.quadraticCurveTo(128, 158, 134, 150);
  ctx.stroke();

  // 眉(angry) 補正描画
  drawExpression(ctx, mood, t, { cover: false, eyes: p.eyes, mouthMustache: p.mustache });
  if (p.eyes === "angry" && mood === "normal") {
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(66, EY - 36);
    ctx.lineTo(108, EY - 20);
    ctx.moveTo(190, EY - 36);
    ctx.lineTo(148, EY - 20);
    ctx.stroke();
  }

  // ヒゲ・メガネ・ひげ
  if (p.mustache) {
    ctx.fillStyle = p.hair === "#2b2b2b" || p.hairStyle === "none" ? "#3a2a22" : p.hair;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(128 + s * 20, 168, 24, 11, s * 0.25, 0, 7);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }
  if (p.glasses) {
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#222";
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    for (const x of EX) {
      ctx.beginPath();
      ctx.arc(x, EY, 27, 0, 7);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(115, EY - 4);
    ctx.lineTo(141, EY - 4);
    ctx.stroke();
  }
  if (p.ears === "cat") {
    ctx.lineWidth = 3;
    ctx.strokeStyle = OUT;
    for (const s of [-1, 1]) {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(128 + s * 52, 170 + i * 8);
        ctx.lineTo(128 + s * 100, 170 + i * 18);
        ctx.stroke();
      }
    }
  }
}

function drawDamage(ctx: CanvasRenderingContext2D, damage: number) {
  if (damage <= 0.15) return;
  ctx.fillStyle = `rgba(255,60,60,${Math.min(0.75, damage * 0.8)})`;
  for (const [x, y] of [[64, 160], [192, 160]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, 14 + damage * 12, 12 + damage * 10, 0, 0, 7);
    ctx.fill();
  }
  if (damage > 0.5) {
    // たんこぶ
    ctx.fillStyle = "#ff9a7a";
    ctx.strokeStyle = OUT;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(176, 52, 18 * damage + 6, 0, 7);
    ctx.fill();
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- FaceManager

const KEY_FACE = "punch.face.v1";
const KEY_PHOTOS = "punch.photos.v3";
// 旧バージョン（1枚保存）からの移行用
const KEY_OLD_PHOTO = "punch.photo.v2";
const KEY_OLD_META = "punch.photo.meta.v2";

export const MAX_PHOTOS = 3;

type Kind = "preset" | "photo";
export interface PhotoSlot { id: string; canvas: HTMLCanvasElement; layout: Layout }

const KEY_HITS = "punch.hits.v2";
const KEY_OLD_HITS = "punch.totalHits.v1";
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function loadSlot(url: string, layout: Layout, id: string): Promise<PhotoSlot> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 512;
      c.getContext("2d")!.drawImage(img, 0, 0, 512, 512);
      resolve({ id, canvas: c, layout });
    };
    img.onerror = reject;
    img.src = url;
  });
}

function encode(c: HTMLCanvasElement): string {
  const url = c.toDataURL("image/webp", 0.9);
  return url.startsWith("data:image/webp") ? url : c.toDataURL("image/png");
}

export class FaceManager {
  readonly canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  kind: Kind = "preset";
  params: FaceParams = { ...PRESETS[0] };
  /** 保存済みの顔写真（最大 MAX_PHOTOS 枚。古い順） */
  photos: PhotoSlot[] = [];
  /** キャラごとの累計ヒット数。キーは preset:名前 / photo:ID */
  private counts: Record<string, number> = {};
  photoIndex = 0;
  private lastKey = "";
  onChange?: () => void;

  constructor() {
    this.canvas.width = this.canvas.height = 512;
    this.ctx = this.canvas.getContext("2d")!;
    this.loadHits();
    void this.restore();
  }

  // ---- キャラ別ヒット数
  presetKey(name: string) { return `preset:${name}`; }
  photoKey(p: PhotoSlot) { return `photo:${p.id}`; }
  get key(): string {
    const p = this.currentPhoto;
    return p ? this.photoKey(p) : this.presetKey(this.params.name);
  }
  hitsOf(key: string) { return this.counts[key] ?? 0; }
  getHits() { return this.hitsOf(this.key); }
  /** 現在のキャラのヒット数を+1して返す */
  addHit(): number {
    const k = this.key;
    this.counts[k] = (this.counts[k] ?? 0) + 1;
    this.saveHits();
    return this.counts[k];
  }
  private dropHits(p: PhotoSlot) {
    delete this.counts[this.photoKey(p)];
    this.saveHits();
  }
  private loadHits() {
    try {
      this.counts = JSON.parse(localStorage.getItem(KEY_HITS) ?? "{}");
      delete this.counts["preset:ランダム"];
      const old = Number(localStorage.getItem(KEY_OLD_HITS));
      if (old > 0) {
        // 旧バージョンの合計はデフォルトキャラに引き継ぐ
        const k = this.presetKey(PRESETS[0].name);
        this.counts[k] = (this.counts[k] ?? 0) + old;
        localStorage.removeItem(KEY_OLD_HITS);
        this.saveHits();
      }
    } catch {
      this.counts = {};
    }
  }
  private saveHits() {
    try {
      localStorage.setItem(KEY_HITS, JSON.stringify(this.counts));
    } catch {
      /* noop */
    }
  }

  get currentPhoto(): PhotoSlot | undefined {
    return this.kind === "photo" ? this.photos[this.photoIndex] : undefined;
  }

  get skin() {
    return this.kind === "photo" ? "#f2c6a0" : this.params.skin;
  }

  setPreset(p: FaceParams) {
    this.kind = "preset";
    this.params = { ...p };
    this.changed();
  }

  /** 保存済み写真を選択 */
  selectPhoto(i: number) {
    if (!this.photos[i]) return;
    this.kind = "photo";
    this.photoIndex = i;
    this.changed();
  }

  /**
   * 写真を追加して選択する。replaceIndex を指定するとその枠を置き換え（スタイル変更の再加工用）。
   * 満杯の時は一番古い1枚を押し出す。追加/置換した枠の番号を返す。
   */
  addPhoto(input: Omit<PhotoSlot, "id">, replaceIndex?: number): number {
    let idx: number;
    if (replaceIndex !== undefined && this.photos[replaceIndex]) {
      // 同じ枠の置き換え（スタイル変更）は同一キャラ扱い。IDとヒット数を引き継ぐ
      this.photos[replaceIndex] = { ...input, id: this.photos[replaceIndex].id };
      idx = replaceIndex;
    } else {
      if (this.photos.length >= MAX_PHOTOS) {
        const old = this.photos.shift();
        if (old) this.dropHits(old);
      }
      this.photos.push({ ...input, id: newId() });
      idx = this.photos.length - 1;
    }
    this.kind = "photo";
    this.photoIndex = idx;
    this.changed();
    return idx;
  }

  removePhoto(i: number) {
    if (!this.photos[i]) return;
    const [removed] = this.photos.splice(i, 1);
    this.dropHits(removed);
    if (this.kind === "photo") {
      if (this.photos.length === 0) this.kind = "preset";
      else this.photoIndex = Math.min(this.photoIndex > i ? this.photoIndex - 1 : this.photoIndex, this.photos.length - 1);
    } else {
      this.photoIndex = Math.min(this.photoIndex, Math.max(0, this.photos.length - 1));
    }
    this.changed();
  }

  // ---- 100人斬りモード用: 敵をランダムに差し替える（選んでいた顔は保存し直さない）
  private tempSnap: { kind: Kind; params: FaceParams; photoIndex: number } | null = null;

  enterTemp() {
    if (!this.tempSnap) this.tempSnap = { kind: this.kind, params: { ...this.params }, photoIndex: this.photoIndex };
  }

  leaveTemp() {
    const s = this.tempSnap;
    if (!s) return;
    this.tempSnap = null;
    this.kind = s.kind === "photo" && this.photos[s.photoIndex] ? "photo" : "preset";
    this.params = s.params;
    this.photoIndex = Math.min(s.photoIndex, Math.max(0, this.photos.length - 1));
    this.changed();
  }

  /** プリセット全部＋保存した写真の中からランダムに1人（直前と同じ顔は避ける） */
  shuffleEnemy() {
    const cands: { key: string; apply: () => void }[] = [
      ...PRESETS.map((p) => ({ key: this.presetKey(p.name), apply: () => { this.kind = "preset"; this.params = { ...p }; } })),
      ...this.photos.map((ph, i) => ({ key: this.photoKey(ph), apply: () => { this.kind = "photo"; this.photoIndex = i; } })),
    ];
    const cur = this.key;
    const pool = cands.length > 1 ? cands.filter((c) => c.key !== cur) : cands;
    pool[Math.floor(Math.random() * pool.length)].apply();
    this.changed();
  }

  private changed() {
    this.lastKey = "";
    this.save();
    this.onChange?.();
  }

  /** 保存済みデータの読み込みが終わるまでは保存しない（空のデータで上書きして写真が消えるのを防ぐ） */
  private restored = false;

  private save() {
    if (!this.restored) return;
    try {
      localStorage.setItem(KEY_FACE, JSON.stringify(this.tempSnap ?? { kind: this.kind, params: this.params, photoIndex: this.photoIndex }));
      localStorage.setItem(KEY_PHOTOS, JSON.stringify(this.photos.map((p) => ({ id: p.id, url: encode(p.canvas), layout: p.layout }))));
      localStorage.removeItem(KEY_OLD_PHOTO);
      localStorage.removeItem(KEY_OLD_META);
    } catch {
      /* 容量超過などは無視（メモリ上では使える） */
    }
  }

  private async restore() {
    let saved: { kind?: string; params?: FaceParams; photoIndex?: number } = {};
    try {
      const raw = localStorage.getItem(KEY_FACE);
      if (raw) saved = JSON.parse(raw);
      // 以前の「ランダム」キャラは廃止。プリセットに存在しない名前は先頭に戻す
      const found = PRESETS.find((p) => p.name === saved.params?.name);
      this.params = { ...(found ?? PRESETS[0]) };
    } catch {
      /* noop */
    }
    try {
      let items: { id?: string; url: string; layout: Layout }[] = JSON.parse(localStorage.getItem(KEY_PHOTOS) ?? "[]");
      if (!items.length) {
        const old = localStorage.getItem(KEY_OLD_PHOTO);
        if (old) items = [{ url: old, layout: JSON.parse(localStorage.getItem(KEY_OLD_META) ?? "null") ?? DEFAULT_LAYOUT }];
      }
      const slots = await Promise.all(items.slice(-MAX_PHOTOS).map((it) => loadSlot(it.url, it.layout, it.id ?? newId()).catch(() => null)));
      this.photos = slots.filter((s): s is PhotoSlot => !!s);
    } catch {
      /* noop */
    }
    this.photoIndex = Math.min(saved.photoIndex ?? 0, Math.max(0, this.photos.length - 1));
    this.kind = saved.kind === "photo" && this.photos.length ? "photo" : "preset";
    this.lastKey = "";
    this.restored = true;
    this.onChange?.();
  }

  /** 現在の表情で顔テクスチャを返す（変化が無ければ再描画しない） */
  get(mood: Mood, damage: number, t: number): HTMLCanvasElement {
    const dq = Math.round(damage * 5);
    const photo = this.currentPhoto;
    const key = `${this.kind}|${this.photoIndex}|${mood}|${dq}`;
    if (key === this.lastKey && mood !== "dizzy" && mood !== "fly") return this.canvas;
    this.lastKey = key;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, 512, 512);
    ctx.save();
    ctx.scale(2, 2);
    if (photo) {
      setLayout(photo.layout);
      ctx.drawImage(photo.canvas, 0, 0, 256, 256);
      drawDamage(ctx, dq / 5);
      if (mood !== "normal") drawExpression(ctx, mood, t, { cover: true, eyes: "round", mouthMustache: false });
    } else {
      drawPresetFace(ctx, this.params, mood, dq / 5, t);
    }
    ctx.restore();
    return this.canvas;
  }
}
