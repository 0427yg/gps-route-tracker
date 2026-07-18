// ============================================================
//  万歩計（歩数カウント）— usePedometer.ts （カスタムフック）
// ============================================================
//  スマホの「加速度センサー」を使って歩数を数えます。
//  歩くと体が上下に揺れ、加速度が周期的に大きくなります。
//  その「山（ピーク）」を数えることで歩数を推定します。
//
//  仕組みのイメージ:
//    1. devicemotion イベントで加速度(x,y,z)を受け取る
//    2. 大きさ magnitude = √(x²+y²+z²) を求める
//    3. 重力ぶんをローパスで差し引き、揺れ（動き）成分を取り出す
//    4. 揺れがしきい値を超えた「立ち上がり」を1歩として数える
//       （短時間に連続で数えないよう最小間隔をあける）
//
//  注意: PC ブラウザには加速度センサーが無いので反応しません。
//        センサーが使えないときのために、呼び出し側で
//        「距離 ÷ 歩幅」からの推定にフォールバックします。
// ============================================================

import { useCallback, useRef, useState } from 'react'

// このフックが返すもの
export interface Pedometer {
  steps: number // これまで数えた歩数
  sensorActive: boolean // 加速度センサーから実際にデータが来ているか
  start: () => Promise<void> // 計測開始（歩数を0に戻して監視を始める）
  stop: () => void // 計測停止（監視を止める）
}

// --- 歩数検出のための調整値（歩き方や端末で微調整できる） ---
const STEP_THRESHOLD = 1.2 // 揺れ成分がこの値(m/s²)を超えたら歩みの山とみなす
const MIN_STEP_INTERVAL_MS = 300 // 1歩とみなす最小間隔（速歩きでも約300ms）
const GRAVITY_SMOOTHING = 0.9 // 重力推定の平滑化係数（1に近いほどゆっくり追従）

export function usePedometer(): Pedometer {
  const [steps, setSteps] = useState(0)
  const [sensorActive, setSensorActive] = useState(false)

  // --- 画面描画に関係しない作業用の値は ref に入れる ---
  const gravityRef = useRef(9.8) // 重力ぶんの大きさの推定（初期値は約9.8）
  const aboveRef = useRef(false) // 直前が「しきい値を超えていた」状態か
  const lastStepTimeRef = useRef(0) // 最後に1歩を数えた時刻
  const listeningRef = useRef(false) // 監視中かどうか

  // devicemotion のたびに呼ばれる処理（歩数の山を検出する）
  const handleMotion = useCallback((event: DeviceMotionEvent) => {
    // 重力を含む加速度を使う（含まない acceleration は null の端末が多い）
    const acc = event.accelerationIncludingGravity
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return

    // センサーから実データが来たことを記録（フォールバック判定に使う）
    if (!sensorActive) setSensorActive(true)

    // 加速度の大きさ（向きに関係なく「どれだけ揺れたか」）
    const magnitude = Math.sqrt(acc.x * acc.x + acc.y * acc.y + acc.z * acc.z)

    // ローパスで重力ぶんをゆっくり追従推定し、それを引いて動き成分だけ取り出す
    gravityRef.current =
      GRAVITY_SMOOTHING * gravityRef.current + (1 - GRAVITY_SMOOTHING) * magnitude
    const dynamic = magnitude - gravityRef.current

    const now = Date.now()
    // 立ち上がり（下→上にしきい値を越えた瞬間）を1歩として数える
    if (dynamic > STEP_THRESHOLD) {
      if (!aboveRef.current && now - lastStepTimeRef.current >= MIN_STEP_INTERVAL_MS) {
        lastStepTimeRef.current = now
        setSteps((prev) => prev + 1)
      }
      aboveRef.current = true
    } else {
      aboveRef.current = false
    }
  }, [sensorActive])

  // 計測開始
  const start = useCallback(async () => {
    // 値をリセット
    setSteps(0)
    setSensorActive(false)
    gravityRef.current = 9.8
    aboveRef.current = false
    lastStepTimeRef.current = 0

    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      // センサー非対応（PCなど）。呼び出し側が距離から推定してくれる。
      return
    }

    // iOS 13+ はセンサー利用に許可が必要。許可APIがあれば呼ぶ。
    // （Android Chrome には無いので型を any 扱いで存在チェックする）
    const anyDME = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>
    }
    if (typeof anyDME.requestPermission === 'function') {
      try {
        const res = await anyDME.requestPermission()
        if (res !== 'granted') return // 拒否されたらフォールバックに任せる
      } catch {
        return
      }
    }

    if (!listeningRef.current) {
      window.addEventListener('devicemotion', handleMotion)
      listeningRef.current = true
    }
  }, [handleMotion])

  // 計測停止
  const stop = useCallback(() => {
    if (listeningRef.current) {
      window.removeEventListener('devicemotion', handleMotion)
      listeningRef.current = false
    }
  }, [handleMotion])

  return { steps, sensorActive, start, stop }
}
