/**
 * 顔写真のデフォルメ（完全クライアント完結・外部API不使用）
 *
 *  1. 顔の特徴点(MediaPipe Face Landmarker・同梱モデル)で「顔の輪郭だけ」を切り抜く
 *  2. 顔を水平に補正し、丸くてぷにっとした頭の形に伸ばす（背景は一切入らない）
 *  3. エッジ保存平滑化 → 滑らかなセル塗り風の階調 → DoG の輪郭線
 *  4. 髪色を写真から取り、前髪・後ろ髪をイラストで描く。耳・縁取り・ツヤで「キャラの頭」に
 *  5. 目・口の位置も特徴点から取得し、やられ顔の表情を正確に重ねる
 *  顔が検出できない時は、中央を楕円で切り抜くフォールバック
 */
import { DEFAULT_LAYOUT, Layout } from "./face";

export type PhotoStyle = "comic" | "sketch" | "pixel";
export interface PhotoResult { canvas: HTMLCanvasElement; layout: Layout; detected: boolean }

const N = 512;
type Pt = [number, number];
type Bmp = CanvasImageSource & { width: number; height: number; close?: () => void };

/** FACE_OVAL（顔の輪郭）の特徴点番号 */
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

async function loadBitmap(file: Blob): Promise<Bmp> {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fallthrough */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function avgColor(c: HTMLCanvasElement): [number, number, number] {
  const px = document.createElement("canvas");
  px.width = px.height = 1;
  const pc = px.getContext("2d")!;
  pc.drawImage(c, 0, 0, 1, 1);
  const d = pc.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

function sampleAt(c: HTMLCanvasElement, x: number, y: number, r: number): [number, number, number] {
  const x0 = Math.max(0, Math.min(c.width - 1, Math.round(x - r)));
  const y0 = Math.max(0, Math.min(c.height - 1, Math.round(y - r)));
  const w = Math.max(1, Math.min(c.width - x0, r * 2 + 1));
  const h = Math.max(1, Math.min(c.height - y0, r * 2 + 1));
  const d = c.getContext("2d")!.getImageData(x0, y0, w, h).data;
  let R = 0, G = 0, B = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { R += d[i]; G += d[i + 1]; B += d[i + 2]; }
  return [R / n, G / n, B / n];
}

/** 閉じた点列をなめらかな曲線で結ぶ */
function smoothPath(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  const n = pts.length;
  ctx.beginPath();
  const m0: Pt = [(pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2];
  ctx.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  ctx.closePath();
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function bilateral(src: Uint8ClampedArray, rad: number, sigma: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const size = rad * 2 + 1;
  const ws = new Float32Array(size * size);
  for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) ws[(j + rad) * size + i + rad] = Math.exp(-(i * i + j * j) / (2 * (rad / 1.6) ** 2));
  const SH = 6;
  const table = new Float32Array((195075 >> SH) + 2);
  for (let i = 0; i < table.length; i++) table[i] = Math.exp(-(i << SH) / (2 * sigma * sigma));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const ci = (y * N + x) * 4;
      const cr = src[ci], cg = src[ci + 1], cb = src[ci + 2];
      let sr = 0, sg = 0, sb = 0, sw = 0;
      for (let j = -rad; j <= rad; j++) {
        const yy = Math.min(N - 1, Math.max(0, y + j));
        for (let i = -rad; i <= rad; i++) {
          const xx = Math.min(N - 1, Math.max(0, x + i));
          const si = (yy * N + xx) * 4;
          const dr = src[si] - cr, dg = src[si + 1] - cg, db = src[si + 2] - cb;
          const w = ws[(j + rad) * size + i + rad] * table[(dr * dr + dg * dg + db * db) >> SH];
          sr += src[si] * w; sg += src[si + 1] * w; sb += src[si + 2] * w; sw += w;
        }
      }
      out[ci] = sr / sw; out[ci + 1] = sg / sw; out[ci + 2] = sb / sw; out[ci + 3] = 255;
    }
  }
  return out;
}

function boxBlur(a: Float32Array, r: number): Float32Array {
  const tmp = new Float32Array(a.length);
  const out = new Float32Array(a.length);
  const d = r * 2 + 1;
  for (let y = 0; y < N; y++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += a[y * N + Math.min(N - 1, Math.max(0, i))];
    for (let x = 0; x < N; x++) {
      tmp[y * N + x] = acc / d;
      acc += a[y * N + Math.min(N - 1, x + r + 1)] - a[y * N + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < N; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += tmp[Math.min(N - 1, Math.max(0, i)) * N + x];
    for (let y = 0; y < N; y++) {
      out[y * N + x] = acc / d;
      acc += tmp[Math.min(N - 1, y + r + 1) * N + x] - tmp[Math.max(0, y - r) * N + x];
    }
  }
  return out;
}


/** 画面を更新させるために一度メインスレッドを手放す */
const tick = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

export async function stylizePhoto(file: Blob, style: PhotoStyle, onProgress?: (msg: string) => void): Promise<PhotoResult> {
  const step = async (msg: string) => {
    onProgress?.(msg);
    await tick();
  };
  await step("画像を読み込み中…");
  const bmp = await loadBitmap(file);

  // 作業用に縮小
  const sc = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const base = document.createElement("canvas");
  base.width = Math.round(bmp.width * sc);
  base.height = Math.round(bmp.height * sc);
  const bctx = base.getContext("2d", { willReadFrequently: true })!;
  bctx.imageSmoothingQuality = "high";
  bctx.drawImage(bmp, 0, 0, base.width, base.height);
  bmp.close?.();

  await step("顔を探しています…（初回はモデル読み込みで数秒かかります）");
  const { detectLandmarks } = await import("./landmarker");
  const lm = await detectLandmarks(base);

  const src = document.createElement("canvas");
  src.width = src.height = N;
  const sctx = src.getContext("2d", { willReadFrequently: true })!;

  let poly: Pt[];
  let layout: Layout = DEFAULT_LAYOUT;
  let tf: ((p: Pt) => Pt) | null = null;
  let hairRaw: [number, number, number] | null = null;
  let skinRaw: [number, number, number] | null = null;
  const bg = avgColor(base);
  sctx.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`;
  sctx.fillRect(0, 0, N, N);

  if (lm) {
    const P = (i: number) => lm[i];
    const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const oval = OVAL.map(P);
    const eA = mid(P(33), P(133));
    const eB = mid(P(362), P(263));
    const [e0, e1] = eA[0] < eB[0] ? [eA, eB] : [eB, eA];
    const th = Math.atan2(e1[1] - e0[1], e1[0] - e0[0]); // 顔の傾き
    const cs = Math.cos(th), sn = Math.sin(th);
    const cx = oval.reduce((a, p) => a + p[0], 0) / oval.length;
    const cy = oval.reduce((a, p) => a + p[1], 0) / oval.length;
    const rot = (p: Pt): Pt => {
      const dx = p[0] - cx, dy = p[1] - cy;
      return [dx * cs + dy * sn, -dx * sn + dy * cs];
    };
    const r = oval.map(rot);
    const minX = Math.min(...r.map((p) => p[0])), maxX = Math.max(...r.map((p) => p[0]));
    const minY = Math.min(...r.map((p) => p[1])), maxY = Math.max(...r.map((p) => p[1]));
    const fw = maxX - minX, fh = maxY - minY;
    // 顔を「伸ばす」: 横幅を基準に、少し縦を詰めたぷにっとした頭の比率に
    const Wt = 396;
    const Ht = Math.min(420, Wt * (fh / fw) * 0.84);
    const sx = Wt / fw, sy = Ht / fh;
    const mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
    const CY = 280;
    tf = (p) => {
      const q = rot(p);
      return [256 + (q[0] - mx) * sx, CY + (q[1] - my) * sy];
    };
    const o = tf([0, 0]), ux = tf([1, 0]), uy = tf([0, 1]);
    sctx.setTransform(ux[0] - o[0], ux[1] - o[1], uy[0] - o[0], uy[1] - o[1], o[0], o[1]);
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(base, 0, 0);
    sctx.setTransform(1, 0, 0, 1, 0, 0);

    poly = oval.map(tf);

    // 目・口の位置（論理座標 256）
    const te0 = tf(e0), te1 = tf(e1), tm = tf(mid(P(13), P(14)));
    const dist = Math.hypot(te1[0] - te0[0], te1[1] - te0[1]) / 2;
    layout = {
      ex: [te0[0] / 2, te1[0] / 2],
      ey: (te0[1] + te1[1]) / 4,
      my: tm[1] / 2,
      k: Math.min(1.6, Math.max(0.6, dist / 80)),
    };

    // 髪色（額の少し上）と肌色（頬）
    const hp: Pt = [P(10)[0] + sn * fh * 0.14, P(10)[1] - cs * fh * 0.14];
    hairRaw = sampleAt(base, hp[0], hp[1], 5);
    const c1 = sampleAt(base, P(205)[0], P(205)[1], 4), c2 = sampleAt(base, P(425)[0], P(425)[1], 4);
    skinRaw = [(c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2, (c1[2] + c2[2]) / 2];
  } else {
    // フォールバック: 中央を狭めに切り出して楕円で切り抜く
    const side = Math.min(base.width, base.height) * 0.85;
    const sx = (base.width - side) / 2;
    const sy = (base.height - side) * 0.3;
    const k = N / side;
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(base, sx, sy, side, side, 0, 0, N, N);
    void k;
    poly = Array.from({ length: 48 }, (_, i): Pt => [256 + Math.cos((i / 48) * Math.PI * 2) * 218, 264 + Math.sin((i / 48) * Math.PI * 2) * 210]);
  }

  await step("イラスト風に加工中…");
  const sd = sctx.getImageData(0, 0, N, N).data;
  const bl = new Uint8ClampedArray(sd);

  // --- 平滑化（のっぺり化）
  let px = bilateral(bl, 4, 28);
  await tick();
  px = bilateral(px, 3, 24);
  await step("線と色を整えています…");

  const lum = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const lumRaw = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) lumRaw[i] = 0.299 * bl[i * 4] + 0.587 * bl[i * 4 + 1] + 0.114 * bl[i * 4 + 2];
  const small = boxBlur(boxBlur(lumRaw, 1), 1);
  const large = boxBlur(boxBlur(lumRaw, 4), 4);

  const out = new Uint8ClampedArray(N * N * 4);

  if (style === "pixel") {
    const B = 12;
    const L = 6;
    for (let by = 0; by < N; by += B) {
      for (let bx = 0; bx < N; bx += B) {
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = by; y < Math.min(N, by + B); y++) for (let x = bx; x < Math.min(N, bx + B); x++) {
          const i = (y * N + x) * 4;
          r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
        }
        const q = (v: number) => (Math.round((((v / n - 128) * 1.2 + 128) / 255) * (L - 1)) / (L - 1)) * 255;
        const cr = q(r), cg = q(g), cb = q(b);
        for (let y = by; y < Math.min(N, by + B); y++) for (let x = bx; x < Math.min(N, bx + B); x++) {
          const i = (y * N + x) * 4;
          const edge = x - bx === 0 || y - by === 0 ? 0.9 : 1;
          out[i] = cr * edge; out[i + 1] = cg * edge; out[i + 2] = cb * edge; out[i + 3] = 255;
        }
      }
    }
  } else {
    const LV = style === "comic" ? 4 : 3;
    for (let i = 0; i < N * N; i++) {
      const o = i * 4;
      const l = lum[i];
      const d = large[i] - small[i];
      const line = smooth(8, 24, d) * (style === "sketch" ? 1 : 0.92);
      const band = Math.min(1, Math.max(0, l / 255)) * (LV - 1);
      const f = Math.floor(band);
      const lq = ((f + smooth(0.3, 0.7, band - f)) / (LV - 1)) * 255;
      const gain = l > 1 ? (lq * 0.35 + l * 0.65) / l : 1;
      let r: number, g: number, b: number;
      if (style === "comic") {
        const sat = 1.45;
        r = (l + (px[o] - l) * sat) * gain;
        g = (l + (px[o + 1] - l) * sat) * gain;
        b = (l + (px[o + 2] - l) * sat) * gain;
        r = (r - 128) * 1.12 + 132; g = (g - 128) * 1.12 + 132; b = (b - 128) * 1.12 + 132;
      } else {
        const v = 255 - (255 - lq) * 0.55;
        r = v; g = v * 0.975; b = v * 0.9;
      }
      r = r * (1 - line) + 34 * line;
      g = g * (1 - line) + 22 * line;
      b = b * (1 - line) + 30 * line;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
  }

  const tmp = document.createElement("canvas");
  tmp.width = tmp.height = N;
  tmp.getContext("2d")!.putImageData(new ImageData(out, N, N), 0, 0);

  // --- 肌色（加工後の頬 or 中央）
  let sr = 0, sg = 0, sb = 0, sn2 = 0;
  const sampleCenters: Pt[] = lm && tf ? [tf(lm[205]), tf(lm[425])] : [[256, 320]];
  for (const [cx0, cy0] of sampleCenters) {
    for (let y = Math.round(cy0) - 8; y <= cy0 + 8; y++) for (let x = Math.round(cx0) - 8; x <= cx0 + 8; x++) {
      const i = (Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))) * 4;
      sr += out[i]; sg += out[i + 1]; sb += out[i + 2]; sn2++;
    }
  }
  const skin = `rgb(${Math.round(sr / sn2)},${Math.round(sg / sn2)},${Math.round(sb / sn2)})`;

  // --- 髪の有無判定（肌色と近ければ無し）
  let hair: string | null = null;
  if (hairRaw && skinRaw) {
    const dist = Math.hypot(hairRaw[0] - skinRaw[0], hairRaw[1] - skinRaw[1], hairRaw[2] - skinRaw[2]);
    if (dist > 70) {
      const hl = 0.299 * hairRaw[0] + 0.587 * hairRaw[1] + 0.114 * hairRaw[2];
      const sat = 1.25;
      const c = hairRaw.map((v) => Math.max(0, Math.min(255, (hl + (v - hl) * sat) * 0.85)));
      hair = `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
    }
  }

  await step("仕上げ中…");
  // --- キャラの頭として合成
  const res = document.createElement("canvas");
  res.width = res.height = N;
  const ctx = res.getContext("2d")!;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const OUT = "#2a1a1a";
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pcx = (x0 + x1) / 2, pcy = (y0 + y1) / 2;
  const PW = x1 - x0, PH = y1 - y0;

  // 後ろ髪（上半分だけ）
  if (hair) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, N, pcy + PH * 0.08);
    ctx.clip();
    const big = poly.map((p): Pt => [pcx + (p[0] - pcx) * 1.12, pcy + (p[1] - pcy) * 1.12 - PH * 0.04]);
    smoothPath(ctx, big);
    ctx.fillStyle = hair;
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = OUT;
    ctx.stroke();
    ctx.restore();
  }

  // 耳
  ctx.lineWidth = 14;
  ctx.strokeStyle = OUT;
  for (const s of [-1, 1]) {
    const ex = s < 0 ? x0 + 8 : x1 - 8;
    const ey = pcy - PH * 0.02;
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(ex, ey, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,120,120,0.35)";
    ctx.beginPath();
    ctx.arc(ex, ey, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  // 顔（切り抜き）
  ctx.save();
  smoothPath(ctx, poly);
  ctx.clip();
  ctx.imageSmoothingEnabled = style !== "pixel";
  ctx.drawImage(tmp, 0, 0);
  const g = ctx.createRadialGradient(pcx, pcy - 20, PW * 0.28, pcx, pcy, PW * 0.62);
  g.addColorStop(0, "rgba(60,20,40,0)");
  g.addColorStop(1, "rgba(60,20,40,0.30)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, N, N);

  // 前髪
  if (hair) {
    const yl = y0 + PH * 0.15;
    const L = x0 - 30, R = x1 + 30;
    const n = 6;
    ctx.beginPath();
    ctx.moveTo(L, y0 - 60);
    ctx.lineTo(R, y0 - 60);
    ctx.lineTo(R, yl);
    for (let i = 0; i < n; i++) {
      const xa = R - ((R - L) * i) / n;
      const xb = R - ((R - L) * (i + 1)) / n;
      ctx.quadraticCurveTo((xa + xb) / 2, yl + 34 + (i % 2) * 10, xb, yl - (i % 2 ? 8 : 0));
    }
    ctx.closePath();
    ctx.fillStyle = hair;
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = OUT;
    ctx.stroke();
  }
  ctx.restore();

  smoothPath(ctx, poly);
  ctx.lineWidth = 14;
  ctx.strokeStyle = OUT;
  ctx.stroke();

  // ツヤ
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.ellipse(pcx, pcy, PW / 2 - 24, PH / 2 - 24, 0, Math.PI * 1.1, Math.PI * 1.3);
  ctx.stroke();

  return { canvas: res, layout, detected: !!lm };
}
