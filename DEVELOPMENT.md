# 開発・検証記録 — GPS移動ルート記録 PWA

最終更新: 2026-12-25

公開URL: https://gps-route-tracker-six.vercel.app/
ソースコード: https://github.com/0427yg/gps-route-tracker

## 概要

Android 向けの PWA。GPS で現在地を取得し、Leaflet 地図上に移動ルートを記録するアプリ。
記録の開始 / 一時停止 / 再開 / 停止ができ、移動距離・速度・経過時間を表示。ルートは端末内（IndexedDB）に永続保存する。Web 版は前面表示中のみ、Android アプリ版（APK）はバックグラウンドでも記録する。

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
| `src/db.ts` | Dexie。`tracks` と `points` テーブル、CRUD 関数（歩数・最高速度保存、名前変更） |
| `src/utils/geo.ts` | Haversine 距離計算、距離 / 速度 / 時間 / ペース / カロリーの整形 |
| `src/utils/gpx.ts` | 記録を GPX ファイルに書き出す |
| `src/useTracker.ts` | 記録の中核フック（状態管理・GPS監視・距離/速度算出・精度フィルタ・自動一時停止） |
| `src/locationSource.ts` | GPS の入り口。Web は `watchPosition`、Android アプリはバックグラウンド対応プラグインを使う |
| `src/useCurrentLocation.ts` | 記録前に現在地を地図へ出す「現在地」ボタン（記録には残らない。アプリ版でも通知は出ない） |
| `src/utils/movingTime.ts` | 「動いていた時間」の計算（自動一時停止を含む） |
| `src/usePedometer.ts` | 万歩計（加速度センサーで歩数検出） |
| `src/useSettings.ts` | 設定（体重・歩幅・自動一時停止）を localStorage に保存 |
| `src/MapView.tsx` | 地図描画（現在地追従 `Recenter`、過去ルート表示 `FitRoute`） |
| `capacitor.config.ts` / `android/` | Android アプリ版（Capacitor）の設定とプロジェクト |
| `src/App.tsx` | 画面全体の統合（統計 / ボタン / 履歴 / 設定 / 合計 / Wake Lock） |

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

## 本番公開（Vercel）

静的サイト（バックエンド不要。データは端末内の IndexedDB）なので、無料の静的ホスティングで動く。GitHub と Vercel を連携し、`git push` するたびに自動でビルド・公開される仕組みにした。

- 公開URL: https://gps-route-tracker-six.vercel.app/ （固定。HTTPS 自動対応なので位置情報が使える）
- リポジトリ: https://github.com/0427yg/gps-route-tracker
- Vercel プロジェクト名: YugeTest
- ビルド設定: Framework Preset `Vite` / Build Command `npm run build` / Output Directory `dist`
- 本番でも PWA 動作を確認済み（manifest 配信、アイコン 192/512/512-maskable が 200、Service Worker 登録、`display: standalone`）。

### 初回セットアップでやったこと（記録）

1. `git init` → 初回コミット（`node_modules` と `dist` は `.gitignore` で除外）
2. GitHub で空のリポジトリ `gps-route-tracker` を作成
3. `git remote add origin ...` → `git push -u origin main`
4. Vercel に GitHub でログインし、リポジトリを Import（Vercel の GitHub App にリポジトリのアクセス許可が必要だった）
5. Deploy → 固定URLが発行される

## 今後の管理・運用方法

### コードを更新して公開に反映する

ローカルで修正したら、このフォルダで下記を実行するだけ。push すると Vercel が自動でビルドし直し、数分で本番へ反映される。

```powershell
npm run build   # 事前にローカルでビルドが通るか確認（任意だが推奨）
git add -A
git commit -m "変更内容を簡潔に"
git push
```

- Vercel のダッシュボードで各デプロイの状態（Building / Ready / Error）とログを確認できる。
- push ごとにプレビューURL（Preview Deployment）も作られる。`main` への push が本番（Production）に反映される。
- 問題があれば Vercel ダッシュボードの Deployments から以前のデプロイに **Rollback**（巻き戻し）できる。

### アイコンを変更したとき

1. `scripts/generate-icons.mjs` を編集 → `node scripts/generate-icons.mjs` で PNG を再生成
2. `git add -A && git commit && git push` で公開
3. インストール済みのスマホは **アイコンがキャッシュされる**ため、いったんアンインストール → 再インストールで新アイコンになる

### ローカル開発

- 開発サーバー: `npm run dev`（`http://localhost:5173`）
- 実機で試したいだけなら本番URLを開けば OK。ローカルの変更を実機で試すときのみ cloudflared トンネルを使う。

### データの扱い（注意）

- 記録データは各端末の IndexedDB に保存され、**サーバーには送られない**。端末をまたいだ共有やバックアップは現状なし。
- ブラウザのサイトデータを削除すると記録も消える。必要なら将来 GPX エクスポートを追加する。

### コスト・制限

- Vercel / GitHub とも無料枠で運用可能（個人利用の範囲）。無料枠には帯域・ビルド回数などの上限があるが、この規模なら問題になりにくい。

## 機能拡張（個人利用向け・2026-07-18）

学習を兼ねて、個人利用で便利になる機能を追加した。

### 追加した機能

- **万歩計（歩数カウント）**: 加速度センサー（`devicemotion`）の揺れのピークを数えて歩数を推定（[src/usePedometer.ts](src/usePedometer.ts)）。センサーが使えない端末では「距離 ÷ 歩幅」で概算するフォールバック付き。
- **GPS 精度フィルタ**: `coords.accuracy` が 30m より大きい点を捨て、距離のブレを抑える。
- **最高速度**: 記録中の最大速度を保存・表示。
- **ペース**: 1km あたりの所要時間（`分'秒"/km`）を表示。
- **消費カロリー概算**: 体重 × 距離 × 係数（速度で歩行/走行を判定）でおおよその目安を表示。
- **自動一時停止**: 一定時間（5秒）動きが無いと経過時間を進めない（「動いていた時間」を計測）。設定でON/OFF。
- **設定**: 体重・歩幅・自動一時停止を localStorage に保存（[src/useSettings.ts](src/useSettings.ts)）。
- **記録名の変更**: 履歴から名前を編集。
- **GPX エクスポート**: 記録を GPX ファイルとして書き出し、他アプリへの取り込みやバックアップに使える（[src/utils/gpx.ts](src/utils/gpx.ts)）。
- **合計ダッシュボード**: 全記録の合計距離・合計歩数・記録数を表示。

### 検証（Playwright + GPS モック）

- `watchPosition` を擬似位置で置き換えて記録を再現。
- GPS 精度フィルタ: 誤差100mの点が距離に加算されないことを確認。
- 歩数フォールバック・最高速度・ペース・カロリー表示を確認。
- 自動一時停止: 静止で時間が止まり（5秒の猶予後）、動き出しで再開することを確認。
- 保存値に `steps`・`maxSpeed`・`endedAt` が入ることを IndexedDB で確認（例: distance 209m / steps 298 / maxSpeed 1.4 / ended true）。
- GPX の中身が正しい XML で、点数ぶんの `<trkpt>` を含むことを確認（61点→61 trkpt）。
- `npm run build` 成功。
- 補足: 名前変更（`prompt`）と加速度センサーは自動テスト環境では動かないため、最終確認はスマホ実機で行う。

### バックグラウンド記録を見送った理由

純粋な PWA / Web では、画面オフや他アプリ表示中に GPS を継続取得し続けることが**できない**（`watchPosition` は前面のときだけ動く。Web に常時バックグラウンド測位の API が無い）。実現するにはアプリを **ネイティブ化**（Capacitor / TWA でラップし、ネイティブの位置情報プラグイン＋フォアグラウンドサービスを使う）必要があり、別プロジェクト級の作業になる。当時は「前面表示中のみ記録（画面は Wake Lock で維持）」の方針を維持し、バックグラウンド記録は今後の候補として保留した。→ 2026-12-25 に Android アプリ版として対応（下記）。

## Android アプリ版（2026-12-25）

Capacitor で Web 版と同じコードを包み、画面オフや他のアプリの使用中も記録できるようにした。自分用に APK を直接インストールする想定。Android 8.0 以上。

### Web 版との違い

| | Web 版 | Android アプリ版 |
| --- | --- | --- |
| GPS | `watchPosition`（前面のみ） | `@capacitor-community/background-geolocation`（記録中は通知が出続ける） |
| 画面 | Wake Lock で消灯を防ぐ | 消灯してよい |
| 歩数 | 加速度センサー（無ければ概算） | 常に「距離 ÷ 歩幅」の概算 |
| GPX | ダウンロード | 共有メニュー |
| 更新 | push で自動 | APK を作り直して入れ直す |

記録データは Web 版とアプリ版で別々に保存される（自動では移らない）。アプリ版の記録は Google の自動バックアップの対象外にしている（`allowBackup="false"`）。**アンインストールすると記録は消える。**

### ビルド方法

必要なもの: Node.js 24 以上、JDK 21、Android SDK（Platform 37）、署名鍵。

1. `android/` に署名鍵 `gps-route-tracker.keystore` と `keystore.properties` を置く（公開リポジトリには入れない）
2. `android/app/build.gradle` の `versionCode` を 1 増やす
3. `npm ci` → `npm run apk`（Windows では `npm run build:android` のあと `android` フォルダで `.\gradlew.bat assembleRelease`）
4. `android/app/build/outputs/apk/release/app-release.apk` をスマホに入れる

**署名鍵を失くすと上書き更新ができなくなる**（アンインストールが必要になり、記録が消える）。必ず別の場所にも保管する。

### スマホ側の設定

- 位置情報は「アプリの使用中のみ許可」かつ「正確な位置情報」オン。「常に許可」は不要
- 通知を許可する
- 設定 → アプリ → GPSルート記録 → バッテリー →「制限なし」（途中で止まるのを防ぐ）
- 最近使ったアプリの一覧からスワイプで消すと、記録も止まる

### あわせて直したこと（Web 版にも効く）

- 経過時間を「1秒ごとに +1」から実際の時計で測る方式に変更（画面オフ中のずれを防ぐ）
- 停止ボタンを押す前にアプリが終了した記録を、次の起動時に保存済みの点から仕上げる
- Web 版で他のアプリから戻ったあと、Wake Lock をかけ直す

## 修正したバグ

1. **「表示」を押しても過去ルートが地図に表示されない**
   地図が該当位置へ移動していなかったのが原因。`MapView.tsx` に `FitRoute`（`fitBounds`）を追加し、過去ルート表示時にルート全体へ地図を合わせるよう修正。

2. **保存した記録の距離が常に 0 になる**
   `stop()` が `setDistance` の更新関数の中で `endTrack`（保存）を呼び、その直後に同期的に `trackIdRef.current = null` を実行していたため、更新関数が走る頃には `trackId` が `null` になり保存がスキップされていた。
   距離を `distanceRef` で常に最新化し、`stop()` では ref から確定値を読んで `await` で保存するよう修正。
   Playwright で移動を疑似再現してテストし、保存値が `distance: 143, ended: true` になることを確認。

## 未対応・今後の候補

- 既に 0m で保存済みの古い記録は 0m のまま（削除して再記録が必要）
- Android アプリ版のバックグラウンド歩数計測（今は距離からの概算）
- GPX の読み込み（Web 版の記録を Android アプリ版へ移す手段が無い）

## 実機での使い方（メモ）

1. トンネルの https URL を Android の Chrome で開く
2. 「位置情報の利用」を許可する
3. 「▶ 記録開始」→ 屋外で移動するとルート線が伸び、距離・速度が更新される
4. Chrome メニュー →「ホーム画面に追加」でアプリとして起動できる
