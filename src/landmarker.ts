/** MediaPipe Face Landmarker（モデル・WASMはすべて同梱。ブラウザ内のみで動作し、外部通信なし） */
import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

let loading: Promise<FaceLandmarker> | null = null;

export function getLandmarker(): Promise<FaceLandmarker> {
  if (!loading) {
    loading = (async () => {
      const base = import.meta.env.BASE_URL;
      const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
      return FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}mediapipe/face_landmarker.task`, delegate: "CPU" },
        runningMode: "IMAGE",
        numFaces: 1,
      });
    })();
    loading.catch(() => { loading = null; });
  }
  return loading;
}

/** 特徴点を画像ピクセル座標で返す。顔が見つからなければ null */
export async function detectLandmarks(img: HTMLCanvasElement): Promise<[number, number][] | null> {
  try {
    const lm = await getLandmarker();
    const r = lm.detect(img);
    const f = r.faceLandmarks[0];
    if (!f) return null;
    return f.map((p) => [p.x * img.width, p.y * img.height] as [number, number]);
  } catch (e) {
    console.warn("face landmarker failed", e);
    return null;
  }
}
