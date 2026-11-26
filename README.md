# ボコスカ！ストレス解消パンチ (punch-relief)

タップ/クリックで相手を殴るストレス解消アクション。ヒットストップ・画面シェイク・集中線・合成SE・吹っ飛びリアクション。
相手の顔はプリセット or 写真（ブラウザ内でイラスト風に加工）。

## 開発

```bash
npm install
npm run dev      # スマホ実機は Network の URL で確認
npm run build    # 型チェック + dist/ を生成
```

- `src/game.ts` ゲーム本体（描画・物理・演出）
- `src/audio.ts` Web Audio の合成SE
- `src/face.ts` 顔の描画・保存（プリセット/写真3枚・キャラ別ヒット数）
- `src/photo.ts` 写真のイラスト風加工、`src/landmarker.ts` 顔の特徴点（MediaPipe）
- `public/mediapipe/` 顔検出のモデルとWASM（同梱。外部通信なし）。ライセンスは `public/THIRD_PARTY_NOTICES.txt`

## デプロイ（Cloudflare）

GitHub に push → Cloudflare でビルド（`npm run build`）。`wrangler.jsonc` が `./dist` を静的配信する。

## プライバシー

写真は外部へ送信・アップロードしない。加工後の画像だけを端末の LocalStorage に保存（最大3枚）。
