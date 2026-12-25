import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// ▼ Vite の設定ファイルです。
//   PWA（ホーム画面に追加できる Web アプリ）にするために VitePWA プラグインを追加しています。
//   PWA には主に 2 つの要素が必要です:
//     1. manifest … アプリ名・アイコン・表示方法など「アプリとしての情報」
//     2. service worker … オフラインでも動くようにファイルをキャッシュする仕組み
//   VitePWA はこの 2 つを自動生成してくれます。
// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // server … 開発サーバー(npm run dev)の設定
  server: {
    // allowedHosts … 外部ホスト名からのアクセス許可。
    //   cloudflared のトンネル(https://xxxx.trycloudflare.com)経由で
    //   スマホから開けるように許可しておく。
    allowedHosts: ['.trycloudflare.com'],
  },
  plugins: [
    react(),
    VitePWA({
      // Android アプリ版では PWA 機能を使わない。
      //   service worker が古い画面をキャッシュし、APK を更新しても反映されなくなるのを防ぐため。
      disable: mode === 'android',
      // registerType: 'autoUpdate' … 新しいバージョンを公開したら自動で更新する
      registerType: 'autoUpdate',
      // 開発中（npm run dev）でも PWA の動作を確認できるようにする
      devOptions: {
        enabled: true,
      },
      // manifest … スマホの「ホーム画面に追加」で使われるアプリ情報
      manifest: {
        name: 'GPSルート記録',
        short_name: 'GPSルート',
        description: 'GPSで移動ルートを地図に記録するアプリ',
        theme_color: '#1565c0',
        background_color: '#ffffff',
        // standalone … ブラウザのアドレスバーを隠して「アプリらしく」全画面表示する
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            // maskable … Android でアイコンを丸や角丸に切り抜いても崩れないように
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
}))
