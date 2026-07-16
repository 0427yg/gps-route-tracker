# 開発・検証記録 — GPS移動ルート記録 PWA

最終更新: 2026-07-16

## 概要

Android 向けの PWA。GPS で現在地を取得し、Leaflet 地図上に移動ルートを記録するアプリ。
記録の開始 / 一時停止 / 再開 / 停止ができ、移動距離・速度・経過時間を表示。ルートは端末内（IndexedDB）に永続保存する。前面表示中のみ記録する方針。

学習目的のため、ファイル数を最小限にし、コードには日本語コメントを多めに入れている。

## 技術スタック

- React + Vite + TypeScript
- Leaflet + react-leaflet + OpenStreetMap（地図。API キー不要）
- Dexie（IndexedDB ラッパー。ルートの永続保存）
- vite-plugin-pwa（manifest + service worker）

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `vite.config.ts` | PWA 設定（manifest / service worker）、`server.allowedHosts` |
| `scripts/generate-icons.mjs` | アイコン PNG を生成する使い捨てスクリプト |
| `public/icon-192.png` / `icon-512.png` | PWA アイコン |
| `src/db.ts` | Dexie。`tracks` と `points` テーブル、CRUD 関数 |
| `src/utils/geo.ts` | Haversine 距離計算、距離 / 速度 / 時間の表示整形 |
| `src/useTracker.ts` | 記録の中核フック（状態管理・GPS 監視・距離/速度算出） |
| `src/MapView.tsx` | 地図描画（現在地追従 `Recenter`、過去ルート表示 `FitRoute`） |
| `src/App.tsx` | 画面全体の統合（統計 / ボタン / 履歴 / Wake Lock） |

## コマンド

- 開発サーバー: `npm run dev`
- 本番ビルド: `npm run build`
- 実機テスト用の https 公開（cloudflared トンネル）:
  ```powershell
  & "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://localhost:5173
  ```

## 進捗状況

### 完了

- Vite（react-ts）雛形作成、依存導入（leaflet, react-leaflet, dexie, vite-plugin-pwa, @types/leaflet）
- PWA 設定（standalone 表示、テーマ色 `#1565c0`、アイコン）
- 実装（DB / 距離計算 / 記録フック / 地図 / UI / CSS）
- 機能一式: 記録の開始・一時停止・再開・停止、距離 / 現在速度 / 平均速度 / 経過時間、地図描画 + 現在地追従、履歴の表示・削除、Wake Lock
- `npm run build` 成功、開発サーバー稼働確認

### 実機テスト環境（方法 A: cloudflared トンネル）

- PC の IP: `192.168.1.17`（Wi-Fi）
- cloudflared インストール済み
- `vite.config.ts` に `server.allowedHosts: ['.trycloudflare.com']` を追加
- 注意: 無料トンネルの URL は起動ごとに変わる。位置情報は https または localhost でのみ動作する。

## 修正したバグ

1. **「表示」を押しても過去ルートが地図に表示されない**
   地図が該当位置へ移動していなかったのが原因。`MapView.tsx` に `FitRoute`（`fitBounds`）を追加し、過去ルート表示時にルート全体へ地図を合わせるよう修正。

2. **保存した記録の距離が常に 0 になる**
   `stop()` が `setDistance` の更新関数の中で `endTrack`（保存）を呼び、その直後に同期的に `trackIdRef.current = null` を実行していたため、更新関数が走る頃には `trackId` が `null` になり保存がスキップされていた。
   距離を `distanceRef` で常に最新化し、`stop()` では ref から確定値を読んで `await` で保存するよう修正。
   Playwright で移動を疑似再現してテストし、保存値が `distance: 143, ended: true` になることを確認。

## 未対応・今後の候補

- 既に 0m で保存済みの古い記録は 0m のまま（削除して再記録が必要）
- GPX エクスポート（現状スコープ外）
- バックグラウンド記録（PWA の制約により非対応方針）

## 実機での使い方（メモ）

1. トンネルの https URL を Android の Chrome で開く
2. 「位置情報の利用」を許可する
3. 「▶ 記録開始」→ 屋外で移動するとルート線が伸び、距離・速度が更新される
4. Chrome メニュー →「ホーム画面に追加」でアプリとして起動できる
