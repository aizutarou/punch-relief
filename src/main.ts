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
});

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

// ---- ミュート
const btnMute = $("btnMute");
btnMute.addEventListener("click", () => {
  sfx.unlock();
  sfx.setMuted(!sfx.muted);
  btnMute.textContent = sfx.muted ? "🔇" : "🔊";
});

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
face.onChange = renderPresets;
renderPresets();

const backdrop = $("backdrop");
const setPanel = (open: boolean) => {
  panel.hidden = !open;
  backdrop.hidden = !open;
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
