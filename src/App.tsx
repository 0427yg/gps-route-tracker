// ============================================================
//  アプリ本体 — App.tsx
// ============================================================
//  画面全体を組み立てる中心のファイルです。
//    - 上半分: 地図（MapView）
//    - 下半分: 統計表示（距離・速度・時間）と操作ボタン、履歴一覧
//  記録のロジックは useTracker フックに任せ、ここは主に「見た目」と
//  「ボタンが押されたらフックの関数を呼ぶ」役割に集中します。
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import MapView from './MapView'
import { useTracker } from './useTracker'
import type { TrackPoint } from './useTracker'
import { useSettings } from './useSettings'
import { useCurrentLocation } from './useCurrentLocation'
import {
  estimateCalories,
  formatCalories,
  formatDistance,
  formatDuration,
  formatPace,
  formatSpeed,
  formatSteps,
} from './utils/geo'
import { buildGpx, exportGpx } from './utils/gpx'
import { isNativeApp } from './locationSource'
import {
  deleteTrack,
  getTrackPoints,
  listTracks,
  recoverUnfinishedTracks,
  updateTrackName,
  type Point,
  type Track,
} from './db'

function App() {
  // 設定（体重・歩幅・自動一時停止）を読み込む
  const { settings, updateSetting } = useSettings()

  // 記録ロジックをまとめて取り出す（このフックが心臓部）
  const {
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
  } = useTracker({
    strideMeters: settings.strideMeters,
    autoPause: settings.autoPause,
  })

  // 記録前に現在地を地図へ出すためのもの（記録には残らない）
  const { location, locating, locateError, locate, cancelLocate, clearLocation } =
    useCurrentLocation()

  // 保存済みの記録一覧
  const [history, setHistory] = useState<Track[]>([])
  // 履歴から選んで地図に表示している過去ルートの点（無ければ null）
  const [viewingPoints, setViewingPoints] = useState<TrackPoint[] | null>(null)

  // Wake Lock（記録中に画面が消えないようにする機能）の入れ物
  const wakeLockRef = useRef<WakeLockSentinel | null>(null)

  // 履歴を読み込み直す関数
  const reloadHistory = useCallback(async () => {
    setHistory(await listTracks())
  }, [])

  // 最初の表示時に、途中で終わってしまった記録を仕上げてから履歴を読み込む
  const strideAtLaunchRef = useRef(settings.strideMeters)
  useEffect(() => {
    void recoverUnfinishedTracks(Date.now(), strideAtLaunchRef.current).then(
      reloadHistory,
    )
  }, [reloadHistory])

  // 記録が終わった（idle になった）ら履歴を更新
  useEffect(() => {
    if (status === 'idle') {
      void reloadHistory()
    }
  }, [status, reloadHistory])

  // ------------------------------------------------------------
  //  Wake Lock: 記録中はスマホの画面が自動で暗くならないようにする
  //  （Android アプリ版は画面オフでも記録できるので使わない）
  // ------------------------------------------------------------
  useEffect(() => {
    if (isNativeApp || status !== 'recording') return
    async function requestWakeLock() {
      // 対応していないブラウザもあるので存在チェック
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen')
        } catch {
          // 失敗しても記録自体は続けられるので無視
        }
      }
    }
    void requestWakeLock()
    // 他のアプリへ切り替えると自動で解除されるので、戻ってきたらかけ直す
    document.addEventListener('visibilitychange', requestWakeLock)

    // 記録中でなくなったら解除
    return () => {
      document.removeEventListener('visibilitychange', requestWakeLock)
      void wakeLockRef.current?.release()
      wakeLockRef.current = null
    }
  }, [status])

  // ------------------------------------------------------------
  //  履歴の操作
  // ------------------------------------------------------------

  // 過去の記録を地図に表示する
  const handleViewTrack = useCallback(async (track: Track) => {
    if (track.id == null) return
    clearLocation() // 現在地の表示を消して、ルートに地図を合わせる
    const pts: Point[] = await getTrackPoints(track.id)
    // DB の Point を地図用の TrackPoint に変換
    setViewingPoints(
      pts.map((p) => ({
        lat: p.lat,
        lng: p.lng,
        timestamp: p.timestamp,
        speed: p.speed,
      })),
    )
  }, [clearLocation])

  // 過去の記録を削除する
  const handleDeleteTrack = useCallback(
    async (track: Track) => {
      if (track.id == null) return
      const ok = window.confirm('この記録を削除しますか？')
      if (!ok) return
      await deleteTrack(track.id)
      setViewingPoints(null)
      await reloadHistory()
    },
    [reloadHistory],
  )

  // 記録の名前を変更する
  const handleRenameTrack = useCallback(
    async (track: Track) => {
      if (track.id == null) return
      const newName = window.prompt('新しい名前を入力してください', track.name)
      // キャンセル、または空文字なら何もしない
      if (newName == null || newName.trim() === '') return
      await updateTrackName(track.id, newName.trim())
      await reloadHistory()
    },
    [reloadHistory],
  )

  // 記録を GPX ファイルとして書き出す
  const handleExportGpx = useCallback(async (track: Track) => {
    if (track.id == null) return
    const pts = await getTrackPoints(track.id)
    const gpx = buildGpx(track, pts)
    // ファイル名に使えない文字を _ に置き換える
    const safeName = track.name.replace(/[\\/:*?"<>|]/g, '_')
    try {
      await exportGpx(`${safeName}.gpx`, gpx)
    } catch {
      window.alert('GPX を書き出せませんでした。')
    }
  }, [])

  // 全記録の合計（ダッシュボード表示用）
  const totals = history.reduce(
    (acc, t) => ({
      distance: acc.distance + (t.distance ?? 0),
      steps: acc.steps + (t.steps ?? 0),
      count: acc.count + 1,
    }),
    { distance: 0, steps: 0, count: 0 },
  )

  // カロリー概算（記録中の表示用）
  const calories = estimateCalories(distance, settings.weightKg, averageSpeed)

  // 記録開始: 現在地の取得が途中なら、記録用の GPS に任せて打ち切る
  const handleStart = () => {
    cancelLocate()
    void start()
  }

  // 記録の最初の点が届くまでは、取得済みの現在地を出しておく
  const shownLocation = status === 'idle' || points.length === 0 ? location : null
  const shownError = error ?? (status === 'idle' ? locateError : null)

  // 地図に描く点: 記録中なら現在のルート、そうでなければ選択中の過去ルート
  const mapPoints = status === 'idle' && viewingPoints ? viewingPoints : points
  // 追従は「記録中」のときだけ（過去ルート閲覧時は自由に動かせるように）
  const follow = status === 'recording'

  return (
    <div className="app">
      {/* 上半分: 地図 */}
      <div className="map-area">
        <MapView points={mapPoints} follow={follow} location={shownLocation} />
        {status === 'idle' && (
          <button className="locate-btn" onClick={locate} disabled={locating}>
            {locating ? '取得中…' : '📍 現在地'}
          </button>
        )}
      </div>

      {/* 下半分: 操作パネル */}
      <div className="panel">
        {/* エラーがあれば赤く表示 */}
        {shownError && <div className="error">{shownError}</div>}

        {/* 自動一時停止中のお知らせ */}
        {autoPaused && status === 'recording' && (
          <div className="notice">⏸ 停止を検知（自動一時停止中）</div>
        )}

        {/* 統計表示 */}
        <div className="stats">
          <Stat label="距離" value={formatDistance(distance)} />
          <Stat label="歩数" value={formatSteps(steps)} />
          <Stat label="現在速度" value={formatSpeed(currentSpeed)} />
          <Stat label="平均速度" value={formatSpeed(averageSpeed)} />
          <Stat label="最高速度" value={formatSpeed(maxSpeed || null)} />
          <Stat label="ペース" value={formatPace(averageSpeed)} />
          <Stat label="カロリー" value={formatCalories(calories)} />
          <Stat label="時間" value={formatDuration(elapsedMs)} />
        </div>

        {/* 操作ボタン（状態によって表示を切り替える） */}
        <div className="controls">
          {status === 'idle' && (
            <button className="btn btn-start" onClick={handleStart}>
              ▶ 記録開始
            </button>
          )}

          {status === 'recording' && (
            <>
              <button className="btn btn-pause" onClick={pause}>
                ⏸ 一時停止
              </button>
              <button className="btn btn-stop" onClick={() => void stop()}>
                ⏹ 停止
              </button>
            </>
          )}

          {status === 'paused' && (
            <>
              <button className="btn btn-start" onClick={resume}>
                ▶ 再開
              </button>
              <button className="btn btn-stop" onClick={() => void stop()}>
                ⏹ 停止
              </button>
            </>
          )}
        </div>

        {/* 履歴一覧（記録していないときだけ表示） */}
        {status === 'idle' && (
          <div className="history">
            {/* 設定（体重・歩幅・自動一時停止） */}
            <SettingsPanel settings={settings} updateSetting={updateSetting} />

            {/* 合計ダッシュボード（記録が1件以上あるとき） */}
            {history.length > 0 && (
              <div className="totals">
                <div className="total-item">
                  <span className="total-label">合計距離</span>
                  <span className="total-value">{formatDistance(totals.distance)}</span>
                </div>
                <div className="total-item">
                  <span className="total-label">合計歩数</span>
                  <span className="total-value">{formatSteps(totals.steps)}</span>
                </div>
                <div className="total-item">
                  <span className="total-label">記録数</span>
                  <span className="total-value">{totals.count} 件</span>
                </div>
              </div>
            )}

            <h2>保存した記録</h2>
            {history.length === 0 && <p className="empty">まだ記録がありません</p>}
            <ul>
              {history.map((track) => (
                <li key={track.id}>
                  <div className="history-info">
                    <span className="history-name">{track.name}</span>
                    <span className="history-dist">
                      {formatDistance(track.distance)}
                      {track.steps != null && ` ・ ${formatSteps(track.steps)}`}
                    </span>
                  </div>
                  <div className="history-actions">
                    <button className="link" onClick={() => void handleViewTrack(track)}>
                      表示
                    </button>
                    <button className="link" onClick={() => void handleRenameTrack(track)}>
                      名前変更
                    </button>
                    <button className="link" onClick={() => void handleExportGpx(track)}>
                      GPX
                    </button>
                    <button
                      className="link danger"
                      onClick={() => void handleDeleteTrack(track)}
                    >
                      削除
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

// 統計の1項目（ラベル + 値）を表示する小さな部品
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </div>
  )
}

// 設定パネル（開閉できる小さな設定フォーム）
function SettingsPanel({
  settings,
  updateSetting,
}: {
  settings: ReturnType<typeof useSettings>['settings']
  updateSetting: ReturnType<typeof useSettings>['updateSetting']
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="settings">
      <button className="settings-toggle" onClick={() => setOpen((o) => !o)}>
        ⚙ 設定 {open ? '▲' : '▼'}
      </button>
      {open && (
        <div className="settings-body">
          <label className="setting-row">
            <span>体重（kg）</span>
            <input
              type="number"
              min={20}
              max={200}
              value={settings.weightKg}
              onChange={(e) => updateSetting('weightKg', Number(e.target.value))}
            />
          </label>
          <label className="setting-row">
            <span>歩幅（m）</span>
            <input
              type="number"
              min={0.3}
              max={1.2}
              step={0.05}
              value={settings.strideMeters}
              onChange={(e) => updateSetting('strideMeters', Number(e.target.value))}
            />
          </label>
          <label className="setting-row">
            <span>自動一時停止</span>
            <input
              type="checkbox"
              checked={settings.autoPause}
              onChange={(e) => updateSetting('autoPause', e.target.checked)}
            />
          </label>
          <p className="settings-note">
            ※ 歩数は{isNativeApp ? '' : 'センサー未対応時に'}「距離 ÷ 歩幅」で概算します。カロリーは体重を使ったおおよその目安です。
          </p>
        </div>
      )}
    </div>
  )
}

export default App
