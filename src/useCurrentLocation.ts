// ============================================================
//  現在地の取得 — useCurrentLocation.ts （カスタムフック）
// ============================================================
//  記録を始める前に「今どこにいるか」を地図に出すためのフックです。
//  ここで取った位置は表示に使うだけで、記録には残りません。
//
//  GPS は最初の数秒は誤差が大きいので、位置が届くたびに表示を更新し、
//  十分な精度になったら自動で GPS を止めます（電池の節約）。
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import { watchLocation } from './locationSource'
import type { GpsFix } from './locationSource'

const GOOD_ACCURACY_M = 30 // 誤差がこれ以下になったら取得完了とする
const TIMEOUT_MS = 30000 // これだけ待っても精度が上がらなければ打ち切る

export function useCurrentLocation() {
  const [location, setLocation] = useState<GpsFix | null>(null)
  const [locating, setLocating] = useState(false) // 取得中か
  const [locateError, setLocateError] = useState<string | null>(null)
  const finishRef = useRef<(() => void) | null>(null) // 取得を終える関数（取得中だけ入る）

  // 取得をやめる（取得中でなければ何もしない）
  const cancelLocate = useCallback(() => {
    finishRef.current?.()
  }, [])

  // 現在地の表示を消す
  const clearLocation = useCallback(() => {
    finishRef.current?.()
    setLocation(null)
    setLocateError(null)
  }, [])

  const locate = useCallback(() => {
    if (finishRef.current) return // すでに取得中
    setLocating(true)
    setLocateError(null)

    let gotFix = false
    let finished = false
    let stopWatch: (() => void) | null = null
    const finish = () => {
      finished = true
      stopWatch?.()
      clearTimeout(timer)
      finishRef.current = null
      setLocating(false)
    }
    const timer = setTimeout(() => {
      finish()
      if (!gotFix) {
        setLocateError('現在地を取得できませんでした。空の見える場所でもう一度お試しください。')
      }
    }, TIMEOUT_MS)
    finishRef.current = finish

    stopWatch = watchLocation(
      (fix) => {
        if (finished) return
        gotFix = true
        setLocation(fix)
        if (fix.accuracy == null || fix.accuracy <= GOOD_ACCURACY_M) finish()
      },
      (message) => {
        if (finished) return
        finish()
        setLocateError(message)
      },
      { background: false },
    )
    // 監視を始めた瞬間に失敗していた場合は、ここで止める
    if (finished) stopWatch()
  }, [])

  // 画面が消えるときに GPS を確実に止める
  useEffect(() => cancelLocate, [cancelLocate])

  return { location, locating, locateError, locate, cancelLocate, clearLocation }
}
