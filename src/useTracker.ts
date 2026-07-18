// ============================================================
//  記録の中核ロジック — useTracker.ts （カスタムフック）
// ============================================================
//  「フック」とは、React の部品（コンポーネント）から呼び出して
//  状態やロジックを再利用できる関数のことです（名前は必ず use で始めます）。
//
//  このフックが担当すること:
//    - GPS の監視を始める / 止める
//    - 記録の状態（停止中 / 記録中 / 一時停止中）を管理する
//    - 取得した点を配列に貯め、DB にも保存する
//    - 合計距離・経過時間・現在速度・平均速度を計算して返す
//
//  App.tsx はこのフックを呼ぶだけで、GPS の細かい処理を意識せずに
//  「開始ボタンで start() を呼ぶ」といった書き方ができます。
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import { addPoint, createTrack, endTrack } from './db'
import { distanceBetween } from './utils/geo'
import { usePedometer } from './usePedometer'

// 記録の状態を表す型。この3つのどれかになる。
export type TrackerStatus = 'idle' | 'recording' | 'paused'

// 地図に描くための「点」の型（緯度・経度・時刻・速度）
export interface TrackPoint {
  lat: number
  lng: number
  timestamp: number
  speed: number | null
}

// useTracker に渡す設定（App 側の設定画面の値を渡す）
export interface TrackerOptions {
  strideMeters: number // 歩幅（m）。センサーが無いとき歩数を距離から推定するのに使う
  autoPause: boolean // 自動一時停止を使うか（止まると時間を進めない）
}

// --- 記録の調整値 ---
const MAX_ACCURACY_M = 30 // GPS の誤差(m)がこれより大きい点は精度が悪いので捨てる
const AUTOPAUSE_SPEED_MPS = 0.5 // これ未満の速度が続いたら「止まっている」とみなす
const AUTOPAUSE_DELAY_MS = 5000 // 止まってから自動一時停止に入るまでの時間

export function useTracker(options: TrackerOptions) {
  // --- React の「状態」。値が変わると画面が自動で描き直される ---
  const [status, setStatus] = useState<TrackerStatus>('idle')
  const [points, setPoints] = useState<TrackPoint[]>([]) // 記録中のルートの点
  const [distance, setDistance] = useState(0) // 合計距離（メートル）
  const [currentSpeed, setCurrentSpeed] = useState<number | null>(null) // 現在速度(m/s)
  const [maxSpeed, setMaxSpeed] = useState(0) // 最高速度(m/s)
  const [elapsedMs, setElapsedMs] = useState(0) // 経過時間（動いていた時間・ミリ秒）
  const [autoPaused, setAutoPaused] = useState(false) // 自動一時停止中か
  const [error, setError] = useState<string | null>(null) // エラーメッセージ

  // 万歩計（加速度センサーで歩数を数える）
  const pedometer = usePedometer()

  // --- useRef は「画面の描き直しに関係しない値の入れ物」。
  //     GPS の監視ID や、計算途中の値を覚えておくのに使う ---
  const watchIdRef = useRef<number | null>(null) // watchPosition の監視ID
  const trackIdRef = useRef<number | null>(null) // 今記録中の Track の id
  const lastPointRef = useRef<TrackPoint | null>(null) // 直前の点（距離計算用）
  const statusRef = useRef<TrackerStatus>('idle') // 最新の状態（コールバック内で参照）
  const distanceRef = useRef<number>(0) // 最新の合計距離（保存時に確実に使うため ref でも保持）
  const maxSpeedRef = useRef<number>(0) // 最新の最高速度（保存時に使う）
  const lastMoveTimeRef = useRef<number>(0) // 最後に「実際に動いた」時刻（自動一時停止の判定用）
  // 設定は最新の値をコールバック内で使えるよう ref にも保持する
  const optionsRef = useRef(options)
  useEffect(() => {
    optionsRef.current = options
  }, [options])

  // status を変えるたびに statusRef も更新（GPSコールバック内で最新状態を見るため）
  useEffect(() => {
    statusRef.current = status
  }, [status])

  // ------------------------------------------------------------
  //  GPS から新しい位置が届くたびに呼ばれる処理
  // ------------------------------------------------------------
  const handlePosition = useCallback((pos: GeolocationPosition) => {
    // 一時停止中は点を記録しない
    if (statusRef.current !== 'recording') return

    // GPS の誤差が大きい点は距離がブレる原因になるので捨てる
    if (pos.coords.accuracy != null && pos.coords.accuracy > MAX_ACCURACY_M) {
      return
    }

    const newPoint: TrackPoint = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      timestamp: pos.timestamp,
      speed: pos.coords.speed, // 端末が対応していれば m/s、なければ null
    }

    // 直前の点があれば、その間の距離を足す
    const last = lastPointRef.current
    if (last) {
      const d = distanceBetween(last.lat, last.lng, newPoint.lat, newPoint.lng)
      // GPS の細かなブレで距離が増え続けるのを防ぐため、1m 未満の移動は無視
      if (d >= 1) {
        distanceRef.current += d // ref を常に最新に（保存時に使う）
        setDistance(distanceRef.current) // 画面表示用の state も更新
        lastMoveTimeRef.current = Date.now() // 「動いた」時刻を更新（自動一時停止の判定用）
      }
    }
    lastPointRef.current = newPoint

    // 画面に描くための点を追加
    setPoints((prev) => [...prev, newPoint])
    setCurrentSpeed(newPoint.speed)

    // 最高速度を更新（端末が速度を返す場合のみ）
    if (newPoint.speed != null && newPoint.speed > maxSpeedRef.current) {
      maxSpeedRef.current = newPoint.speed
      setMaxSpeed(newPoint.speed)
    }

    // DB にも1点ずつ保存（アプリを閉じても残るように）
    if (trackIdRef.current != null) {
      void addPoint({
        trackId: trackIdRef.current,
        lat: newPoint.lat,
        lng: newPoint.lng,
        timestamp: newPoint.timestamp,
        speed: newPoint.speed,
      })
    }
  }, [])

  // GPS でエラーが起きたとき（権限拒否など）
  const handleError = useCallback((err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) {
      setError('位置情報の利用が許可されていません。ブラウザの設定を確認してください。')
    } else if (err.code === err.POSITION_UNAVAILABLE) {
      setError('現在地を取得できませんでした。電波やGPSの状態を確認してください。')
    } else {
      setError('位置情報の取得中にエラーが発生しました。')
    }
  }, [])

  // ------------------------------------------------------------
  //  GPS 監視を開始する内部関数
  // ------------------------------------------------------------
  const startWatching = useCallback(() => {
    // このブラウザが位置情報に対応しているか確認
    if (!('geolocation' in navigator)) {
      setError('このブラウザは位置情報に対応していません。')
      return
    }
    // すでに監視中なら二重に始めない
    if (watchIdRef.current != null) return

    // watchPosition … 位置が変わるたびに繰り返し通知してくれる（1回だけの getCurrentPosition と違う）
    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePosition,
      handleError,
      {
        enableHighAccuracy: true, // GPS を使って高精度に（消費電力は増える）
        maximumAge: 0, // キャッシュを使わず常に最新を取得
        timeout: 10000, // 10秒取れなければエラー扱い
      },
    )
  }, [handlePosition, handleError])

  // GPS 監視を止める内部関数
  const stopWatching = useCallback(() => {
    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
  }, [])

  // ------------------------------------------------------------
  //  経過時間の更新（記録中だけ、1秒ごとにカウントアップ）
  //  自動一時停止が有効なときは、止まっている間は時間を進めない。
  // ------------------------------------------------------------
  // 現在速度を ref にも保持（タイマー内で最新値を見るため）
  const currentSpeedRef = useRef<number | null>(null)
  useEffect(() => {
    currentSpeedRef.current = currentSpeed
  }, [currentSpeed])

  useEffect(() => {
    if (status !== 'recording') return
    const timer = setInterval(() => {
      // 自動一時停止: 一定時間「動いていない」なら時間を進めず、止まった印を付ける
      const stopped =
        optionsRef.current.autoPause &&
        Date.now() - lastMoveTimeRef.current > AUTOPAUSE_DELAY_MS &&
        (currentSpeedRef.current == null ||
          currentSpeedRef.current < AUTOPAUSE_SPEED_MPS)
      if (stopped) {
        setAutoPaused(true)
        return // 時間を足さない
      }
      setAutoPaused(false)
      // 1秒ぶん足す（動いていた時間だけを積み上げる）
      setElapsedMs((prev) => prev + 1000)
    }, 1000)
    // useEffect の後片付け: 記録中でなくなったらタイマーを止める
    return () => clearInterval(timer)
  }, [status])

  // ------------------------------------------------------------
  //  ボタンから呼ぶ操作（開始・一時停止・再開・停止）
  // ------------------------------------------------------------

  // 記録開始
  const start = useCallback(async () => {
    setError(null)
    // 状態をまっさらにリセット
    setPoints([])
    setDistance(0)
    setCurrentSpeed(null)
    setMaxSpeed(0)
    setElapsedMs(0)
    setAutoPaused(false)
    lastPointRef.current = null
    distanceRef.current = 0
    maxSpeedRef.current = 0
    lastMoveTimeRef.current = Date.now()

    // DB に新しい記録を作る
    const name = new Date().toLocaleString('ja-JP') + ' の記録'
    trackIdRef.current = await createTrack(name)

    setStatus('recording')
    statusRef.current = 'recording'
    startWatching()
    void pedometer.start() // 万歩計もスタート
  }, [startWatching, pedometer])

  // 一時停止（GPS監視は止めず、点の記録だけ止める）
  const pause = useCallback(() => {
    if (statusRef.current !== 'recording') return
    setStatus('paused')
    statusRef.current = 'paused'
    // 再開時に前の点とつながって直線を引かないよう、直前の点を忘れる
    lastPointRef.current = null
  }, [])

  // 再開
  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return
    lastMoveTimeRef.current = Date.now() // 再開直後にすぐ自動停止しないように
    setStatus('recording')
    statusRef.current = 'recording'
  }, [])

  // 停止（記録を確定して DB に終了時刻・距離を保存）
  const stop = useCallback(async () => {
    stopWatching()
    pedometer.stop() // 万歩計も止める
    // 保存する歩数を確定する。センサーが使えていれば実測値、
    // 使えなければ「距離 ÷ 歩幅」で概算する（フォールバック）。
    const finalSteps = pedometer.sensorActive
      ? pedometer.steps
      : Math.round(distanceRef.current / optionsRef.current.strideMeters)
    // trackId と各値を「今の確実な値」として ref から取り出してから保存する。
    // （state を setter 経由で読もうとすると、この後の trackIdRef=null と
    //   実行順序がずれて保存されないため、ref を直接使うのが安全）
    const trackId = trackIdRef.current
    if (trackId != null) {
      await endTrack(trackId, {
        distance: distanceRef.current,
        steps: finalSteps,
        maxSpeed: maxSpeedRef.current,
      })
    }
    trackIdRef.current = null
    setStatus('idle')
    statusRef.current = 'idle'
  }, [stopWatching, pedometer])

  // 平均速度（m/s） = 合計距離 ÷ 経過秒数
  const averageSpeed =
    elapsedMs > 0 ? distance / (elapsedMs / 1000) : null

  // 画面に見せる歩数: センサーが使えれば実測、ダメなら距離から概算
  const steps = pedometer.sensorActive
    ? pedometer.steps
    : Math.round(distance / options.strideMeters)

  // コンポーネントが消えるときに GPS 監視を確実に止める（後始末）
  useEffect(() => {
    return () => stopWatching()
  }, [stopWatching])

  // フックが外に渡す値と操作。App.tsx はこれらを使う。
  return {
    status,
    points,
    distance,
    currentSpeed,
    averageSpeed,
    maxSpeed,
    steps,
    elapsedMs,
    autoPaused,
    error,
    start,
    pause,
    resume,
    stop,
  }
}
