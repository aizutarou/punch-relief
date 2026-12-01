import "./style.css";
import { Sfx } from "./audio";
import { FaceManager, MAX_PHOTOS, PRESETS, drawPresetFace, FaceParams } from "./face";
import { Game } from "./game";
import { PhotoStyle, stylizePhoto } from "./photo";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- ズーム・スクロール・長押しメニューの暴発を抑止
const stop = (e: Event) => e.preventDefault();
document.addEventListener("gesturestart", stop);
document.addEventListener("gesturechange", stop);
document.addEventListener("dblclick", stop);
document.addEventListener("contextmenu", stop);
document.addEventListener(
  "touchmove",
  (e) => {
    if (!(e.target as Element).closest("#panel")) e.preventDefault();
  },
  { passive: false },
);
document.addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });

const sfx = new Sfx();
const face = new FaceManager();
const canvas = $<HTMLCanvasElement>("stage");
const game = new Game(canvas, sfx, face);
/** パネルや説明を開いている間はゲームを止める */
function syncPause() {
  game.paused = !$("panel").hidden || !$("about").hidden;
}

// ---- 入力（pointer events: マウス/タッチ/ペンを統一。マルチタッチ連打も1タップ=1パンチ）
canvas.addEventListener(
  "pointerdown",
  (e) => {
    e.preventDefault();
    $("hint").classList.add("hide");
    game.punch(e.clientX, e.clientY);
  },
  { passive: false },
);
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" || e.code === "Enter") {
    if ((e.target as HTMLElement).tagName === "BUTTON") return;
    e.preventDefault();
    if (!e.repeat) { sfx.unlock(); game.punchCenter(); }
  }
  if (e.code === "KeyS" && !e.repeat && panel.hidden) game.fireSpecial();
});

// ---- 必殺技ボタン
const btnSp = $("btnSp");
const spFill = $("spFill");
const spLabel = $("spLabel");
game.onSp = (g) => {
  btnSp.classList.toggle("near", g >= 0.8 && g < 1);
  spFill.style.width = `${Math.round(g * 100)}%`;
  btnSp.classList.toggle("ready", g >= 1);
  spLabel.textContent = g >= 1 ? "🔥 必殺技！（S）" : `必殺技ゲージ ${Math.floor(g * 100)}%`;
};
game.onSp(0);
btnSp.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); game.fireSpecial(); });

// ---- 100人斬りモード
const BEST_KEY = "punch.best100.v1";
const fmt = (t: number) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
};
const runEl = $("run");
const runKills = $("runKills");
const runTime = $("runTime");
const result = $("result");
const modeFree = $("modeFree");
const modeHundred = $("modeHundred");
const runBar = $("runBar");
game.onRun = ({ kills, time }) => {
  runKills.textContent = String(kills);
  runBar.style.width = `${kills}%`;
  runTime.textContent = fmt(time);
};
let lastTime = 0;
const shareText = () => `「ボコスカ！ストレス解消パンチ」で100人斬りを ${fmt(lastTime)} で達成！`;
const shareUrl = () => location.origin + "/";
const shareMsg = $("shareMsg");

async function copyText(t: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch { /* 古い端末向けの代替へ */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = t;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-999px;top:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, t.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

$("btnShare").addEventListener("click", async () => {
  const text = shareText();
  const url = shareUrl();
  shareMsg.textContent = "";
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text, url });
      return;
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return; // 自分で閉じた
    }
  }
  const full = `${text}\n${url}`;
  shareMsg.textContent = (await copyText(full))
    ? "✅ コピーしました。貼り付けてシェアできます"
    : `共有メニューを開けませんでした。下の文章をコピーしてください：\n${full}`;
});
$("btnX").addEventListener("click", () => {
  ($("btnX") as HTMLAnchorElement).href =
    `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText())}&url=${encodeURIComponent(shareUrl())}`;
});
game.onSwap = () => face.shuffleEnemy();
game.onDone = (time) => {
  let best = Infinity;
  try { best = Number(localStorage.getItem(BEST_KEY)) || Infinity; } catch { /* noop */ }
  const record = time < best;
  if (record) { try { localStorage.setItem(BEST_KEY, String(time)); } catch { /* noop */ } best = time; }
  lastTime = time;
  ($("btnX") as HTMLAnchorElement).href =
    `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText())}&url=${encodeURIComponent(shareUrl())}`;
  $("shareMsg").textContent = "";
  $("resTime").textContent = fmt(time);
  $("resBest").textContent = record ? "🎉 ベスト更新！" : `ベスト ${fmt(best)}`;
  result.hidden = false;
};
function applyMode(m: "free" | "hundred") {
  const hundred = m === "hundred";
  result.hidden = true;
  document.body.classList.toggle("hundred", hundred);
  runEl.hidden = !hundred;
  modeFree.classList.toggle("on", !hundred);
  modeHundred.classList.toggle("on", hundred);
  if (hundred) { face.enterTemp(); face.shuffleEnemy(); }
  else face.leaveTemp();
  game.setMode(m);
}
modeFree.addEventListener("click", () => { sfx.unlock(); if (game.mode !== "free") applyMode("free"); });
modeHundred.addEventListener("click", () => { sfx.unlock(); if (game.mode !== "hundred") applyMode("hundred"); });
$("btnResClose").addEventListener("click", () => { result.hidden = true; game.resetRun(); face.shuffleEnemy(); });

// ---- HUD
const totalNum = $("totalNum");
const comboEl = $("combo");
const comboNum = $("comboNum");
let lastCombo = 0;
game.onStats = ({ hits, combo }) => {
  totalNum.textContent = hits.toLocaleString();
  comboNum.textContent = String(combo);
  comboEl.classList.toggle("show", combo >= 2);
  if (combo > lastCombo) {
    comboEl.classList.remove("bump");
    void comboEl.offsetWidth;
    comboEl.classList.add("bump");
  }
  lastCombo = combo;
};

// ---- このアプリについて
const about = $("about");
const setAbout = (open: boolean) => { about.hidden = !open; syncPause(); };
$("btnInfo").addEventListener("click", () => setAbout(true));
$("btnAboutClose").addEventListener("click", () => setAbout(false));
about.addEventListener("pointerdown", (e) => { if (e.target === about) setAbout(false); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape") setAbout(false); });

// ---- 顔パネル
const panel = $("panel");
const presetsEl = $("presets");
const photosEl = $("photos");
const photoCount = $("photoCount");
const fileLabel = $("fileLabel");
const fileNote = $("fileNote");
let photoStyle: PhotoStyle = "comic";

function thumb(p: FaceParams) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.scale(0.5, 0.5);
  drawPresetFace(ctx, p, "normal", 0, 0);
  return c;
}

function badge(el: HTMLElement, n: number) {
  if (n <= 0) return;
  const s = document.createElement("span");
  s.className = "cnt";
  s.textContent = n >= 10000 ? `${Math.floor(n / 1000)}k` : String(n);
  el.appendChild(s);
}

function renderPresets() {
  game.hits = face.getHits();
  totalNum.textContent = game.hits.toLocaleString();
  presetsEl.innerHTML = "";
  photosEl.innerHTML = "";
  const list = [...PRESETS];
  list.forEach((p) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = p.name;
    if (face.kind === "preset" && JSON.stringify(face.params) === JSON.stringify(p)) b.classList.add("on");
    b.appendChild(thumb(p));
    badge(b, face.hitsOf(face.presetKey(p.name)));
    b.addEventListener("click", () => face.setPreset(p));
    presetsEl.appendChild(b);
  });
  face.photos.forEach((ph, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = `写真 ${i + 1}`;
    b.className = "photo";
    if (face.kind === "photo" && face.photoIndex === i) b.classList.add("on");
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    c.getContext("2d")!.drawImage(ph.canvas, 0, 0, 128, 128);
    b.appendChild(c);
    badge(b, face.hitsOf(face.photoKey(ph)));
    b.addEventListener("click", () => { lastFile = null; photoSlot = undefined; face.selectPhoto(i); });
    const del = document.createElement("span");
    del.className = "del";
    del.textContent = "✕";
    del.setAttribute("aria-label", "この写真を削除");
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      lastFile = null;
      photoSlot = undefined;
      face.removePhoto(i);
    });
    b.appendChild(del);
    photosEl.appendChild(b);
  });
  photoCount.textContent = `保存した写真 ${face.photos.length}/${MAX_PHOTOS}`;
  fileLabel.classList.toggle("full", face.photos.length >= MAX_PHOTOS);
  fileNote.textContent = face.photos.length >= MAX_PHOTOS ? "※ 満杯です。新しく読み込むと、いちばん古い写真が入れ替わります。" : "";
}
face.onChange = () => {
  if (panel.hidden) { game.hits = face.getHits(); totalNum.textContent = game.hits.toLocaleString(); }
  else renderPresets();
};
renderPresets();

const backdrop = $("backdrop");
const setPanel = (open: boolean) => {
  panel.hidden = !open;
  backdrop.hidden = !open;
  syncPause();
  if (open) {
    renderPresets();
    panel.scrollTop = 0;
  }
};
$("btnFace").addEventListener("click", () => { sfx.unlock(); setPanel(panel.hidden); });
$("btnClose").addEventListener("click", () => setPanel(false));
backdrop.addEventListener("pointerdown", (e) => { e.preventDefault(); setPanel(false); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape") setPanel(false); });


document.querySelectorAll<HTMLButtonElement>("#styles .chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    photoStyle = chip.dataset.style as PhotoStyle;
    document.querySelectorAll("#styles .chip").forEach((c) => c.classList.toggle("on", c === chip));
    if (lastFile) void applyPhoto(lastFile, true);
  });
});

// 元ファイルはメモリ上にのみ保持（アップロードも永続保存もしない）。スタイル切替の再加工用
let lastFile: File | null = null;
/** 直近に追加した写真の枠番号（スタイル切替で同じ枠を置き換えるため） */
let photoSlot: number | undefined;
const status = $("photoStatus");
const busy = $("busy");
const busyText = $("busyText");
async function applyPhoto(file: File, replace = false) {
  try {
    status.textContent = "";
    busy.hidden = false;
    const r = await stylizePhoto(file, photoStyle, (t) => (busyText.textContent = t));
    photoSlot = face.addPhoto({ canvas: r.canvas, layout: r.layout }, replace ? photoSlot : undefined);
    status.textContent = r.detected ? "" : "顔が見つからなかったため、中央を切り抜きました。正面の顔がはっきり写った写真だときれいに仕上がります。";
  } catch (err) {
    console.error(err);
    status.textContent = "";
    alert("画像を読み込めませんでした。別の画像でお試しください。");
  } finally {
    busy.hidden = true;
  }
}
$<HTMLInputElement>("file").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  if (!f) return;
  lastFile = f;
  photoSlot = undefined;
  void applyPhoto(f);
  input.value = "";
});

if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
