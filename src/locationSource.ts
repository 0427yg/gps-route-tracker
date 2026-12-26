// ============================================================
//  位置情報の入り口 — locationSource.ts
// ============================================================
//  Web 版と Android アプリ版で、GPS の取り方が違います。
//    - Web 版      … ブラウザの watchPosition（画面を表示している間だけ動く）
//    - Android 版  … background-geolocation プラグイン（画面オフや
//                    他のアプリの使用中も動く。記録中は通知が出続ける）
//  その違いをこのファイルに閉じ込め、useTracker からは同じ使い方で呼べます。
// ============================================================

import { Capacitor, registerPlugin } from '@capacitor/core'
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation'

// Android アプリとして動いているか（ブラウザで開いているときは false）
export const isNativeApp = Capacitor.isNativePlatform()

const BackgroundGeolocation =
  registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation')

// どちらの方式でも共通で使う「位置1つ」の型
export interface GpsFix {
  lat: number
  lng: number
  accuracy: number | null // 誤差（メートル）
  speed: number | null // 速度（m/s）
  timestamp: number // 取得時刻（ミリ秒）
}

type OnFix = (fix: GpsFix) => void
type OnError = (message: string) => void

// 位置の監視を始める。戻り値の関数を呼ぶと監視が止まる。
// background: false にすると、Android アプリ版でも通知を出さず、表示中だけ取得する。
export function watchLocation(
  onFix: OnFix,
  onError: OnError,
  { background = true }: { background?: boolean } = {},
): () => void {
  return isNativeApp ? watchNative(onFix, onError, background) : watchWeb(onFix, onError)
}

// --- Android アプリ版 ---
function watchNative(onFix: OnFix, onError: OnError, background: boolean): () => void {
  let stopped = false

  const reportError = (err: { code?: string } | undefined) => {
    if (stopped) return
    onError(
      err?.code === 'NOT_AUTHORIZED'
        ? '位置情報を使えません。スマホの位置情報をオンにし、アプリの権限で「正確な位置情報」を許可してください。'
        : '位置情報の取得中にエラーが発生しました。',
    )
  }

  const watcherId = BackgroundGeolocation.addWatcher(
    {
      // backgroundMessage を指定すると、バックグラウンドでも位置が届く
      ...(background && {
        backgroundTitle: 'ルートを記録中',
        backgroundMessage: 'タップするとアプリに戻ります',
      }),
      requestPermissions: true,
      stale: false,
      distanceFilter: 0,
    },
    (location, error) => {
      if (stopped) return
      if (error || !location) {
        reportError(error)
        return
      }
      onFix({
        lat: location.latitude,
        lng: location.longitude,
        accuracy: location.accuracy,
        speed: location.speed,
        timestamp: location.time ?? Date.now(),
      })
    },
  )
  watcherId.catch(reportError)

  return () => {
    stopped = true
    // 監視IDは少し遅れて届くので、届いてから止める（開始直後に停止しても止め忘れない）
    watcherId
      .then((id) => BackgroundGeolocation.removeWatcher({ id }))
      .catch(() => {
        // 監視を始められていなかった場合は、止めるものが無い
      })
  }
}

// --- Web 版 ---
function watchWeb(onFix: OnFix, onError: OnError): () => void {
  // このブラウザが位置情報に対応しているか確認
  if (!('geolocation' in navigator)) {
    onError('このブラウザは位置情報に対応していません。')
    return () => {}
  }

  // watchPosition … 位置が変わるたびに繰り返し通知してくれる（1回だけの getCurrentPosition と違う）
  const id = navigator.geolocation.watchPosition(
    (pos) =>
      onFix({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speed: pos.coords.speed, // 端末が対応していれば m/s、なければ null
        timestamp: pos.timestamp,
      }),
    (err) => {
      if (err.code === err.PERMISSION_DENIED) {
        onError('位置情報の利用が許可されていません。ブラウザの設定を確認してください。')
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        onError('現在地を取得できませんでした。電波やGPSの状態を確認してください。')
      } else {
        onError('位置情報の取得中にエラーが発生しました。')
      }
    },
    {
      enableHighAccuracy: true, // GPS を使って高精度に（消費電力は増える）
      maximumAge: 0, // キャッシュを使わず常に最新を取得
      timeout: 10000, // 10秒取れなければエラー扱い
    },
  )
  return () => navigator.geolocation.clearWatch(id)
}
