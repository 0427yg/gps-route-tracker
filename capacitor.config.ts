import type { CapacitorConfig } from '@capacitor/cli'

// ▼ Android アプリ（APK）を作るための Capacitor の設定です。
//   Web 版（Vercel）のビルドには影響しません。
const config: CapacitorConfig = {
  // appId … Android がアプリを見分けるための名前。変えると別アプリ扱いになり、記録も引き継がれない
  appId: 'io.github.yg0427.gpsroutetracker',
  appName: 'GPSルート記録',
  webDir: 'dist-android', // npm run build:android の出力先
  // 地図タイル（OpenStreetMap）の利用規約に沿って、アプリ名を名乗る
  appendUserAgent: 'GPSRouteTracker/1.1',
  android: {
    // これが無いと、バックグラウンドに入って5分ほどで位置情報が JavaScript に届かなくなる
    // （background-geolocation プラグインの README で指定されている設定）
    useLegacyBridge: true,
  },
}

export default config
