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
import { isNativeApp, watchLocation } from './locationSource'
import type { GpsFix } from './locationSource'
import { usePedometer } from './usePedometer'
import { movingTimeSince } from './utils/movingTime'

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
  const stopWatchRef = useRef<(() => void) | null>(null) // GPS監視を止める関数（監視中だけ入る）
  const trackIdRef = useRef<number | null>(null) // 今記録中の Track の id
  const lastPointRef = useRef<TrackPoint | null>(null) // 直前の点（距離計算用）
  const statusRef = useRef<TrackerStatus>('idle') // 最新の状態（コールバック内で参照）
  const distanceRef = useRef<number>(0) // 最新の合計距離（保存時に確実に使うため ref でも保持）
  const maxSpeedRef = useRef<number>(0) // 最新の最高速度（保存時に使う）
  const lastMoveTimeRef = useRef<number>(0) // 最後に「実際に動いた」時刻（自動一時停止の判定用）
  const lastTickRef = useRef<number>(0) // 最後に経過時間を計算した時刻
  const currentSpeedRef = useRef<number | null>(null) // 最新の速度（経過時間の計算で使う）
  // 設定は最新の値をコールバック内で使えるよう ref にも保持する
  const optionsRef = useRef(options)
  useEffect(() => {
    optionsRef.current = options
  }, [options])

  // status を変えるたびに statusRef も更新（GPSコールバック内で最新状態を見るため）
  useEffect(() => {
    statusRef.current = status
  }, [status])

  // 前回の計算から今までの「動いていた時間」を足す。
  // タイマーと GPS 受信の両方から呼ぶ（画面オフ中はタイマーが間引かれるため）。
  const updateElapsed = useCallback(() => {
    const now = Date.now()
    const { addMs, autoPaused } = movingTimeSince({
      lastTick: lastTickRef.current,
      now,
      lastMoveTime: lastMoveTimeRef.current,
      speed: currentSpeedRef.current,
      autoPause: optionsRef.current.autoPause,
    })
    lastTickRef.current = now
    setAutoPaused(autoPaused)
    if (addMs > 0) setElapsedMs((prev) => prev + addMs)
  }, [])

  // ------------------------------------------------------------
  //  GPS から新しい位置が届くたびに呼ばれる処理
  // ------------------------------------------------------------
  const handleFix = useCallback((fix: GpsFix) => {
    // 一時停止中は点を記録しない
    if (statusRef.current !== 'recording') return

    setError(null) // 位置が届いたので、以前のエラー表示は消す

    // GPS の誤差が大きい点は距離がブレる原因になるので捨てる
    if (fix.accuracy != null && fix.accuracy > MAX_ACCURACY_M) {
      return
    }

    const newPoint: TrackPoint = {
      lat: fix.lat,
      lng: fix.lng,
      timestamp: fix.timestamp,
      speed: fix.speed,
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
    currentSpeedRef.current = newPoint.speed
    updateElapsed()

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
  }, [updateElapsed])

  // ------------------------------------------------------------
  //  GPS 監視を開始する内部関数
  //  （Web と Android アプリの違いは locationSource.ts が吸収する）
  // ------------------------------------------------------------
  const startWatching = useCallback(() => {
    // すでに監視中なら二重に始めない
    if (stopWatchRef.current != null) return
    stopWatchRef.current = watchLocation(handleFix, setError)
  }, [handleFix])

  // GPS 監視を止める内部関数
  const stopWatching = useCallback(() => {
    stopWatchRef.current?.()
    stopWatchRef.current = null
  }, [])

  // ------------------------------------------------------------
  //  経過時間の更新（記録中だけ、1秒ごとにカウントアップ）
  //  自動一時停止が有効なときは、止まっている間は時間を進めない。
  // ------------------------------------------------------------
  useEffect(() => {
    if (status !== 'recording') return
    const timer = setInterval(updateElapsed, 1000)
    // useEffect の後片付け: 記録中でなくなったらタイマーを止める
    return () => clearInterval(timer)
  }, [status, updateElapsed])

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
    currentSpeedRef.current = null
    lastMoveTimeRef.current = Date.now()

    // DB に新しい記録を作る
    const name = new Date().toLocaleString('ja-JP') + ' の記録'
    trackIdRef.current = await createTrack(name)
    lastTickRef.current = Date.now()

    setStatus('recording')
    statusRef.current = 'recording'
    startWatching()
    // 万歩計もスタート。Android アプリ版では使わない（画面オフ中は加速度センサーの
    // 値が届かず歩数が少なく出るため、「距離 ÷ 歩幅」の概算に統一する）
    if (!isNativeApp) void pedometer.start()
  }, [startWatching, pedometer])

  // 一時停止（GPS監視は止めず、点の記録だけ止める）
  const pause = useCallback(() => {
    if (statusRef.current !== 'recording') return
    updateElapsed() // 一時停止する瞬間までの時間を足しておく
    setStatus('paused')
    statusRef.current = 'paused'
    // 再開時に前の点とつながって直線を引かないよう、直前の点を忘れる
    lastPointRef.current = null
  }, [updateElapsed])

  // 再開
  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return
    lastTickRef.current = Date.now() // 止めていた間の時間は数えない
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
