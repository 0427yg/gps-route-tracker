// ============================================================
//  設定の保存・読み込み — useSettings.ts （カスタムフック）
// ============================================================
//  体重・歩幅・自動一時停止のオン/オフといった「設定」を扱います。
//  設定は localStorage（ブラウザに残る小さな保存領域）に入れるので、
//  次に開いたときも同じ値が使えます。
// ============================================================

import { useCallback, useEffect, useState } from 'react'

// 設定の型
export interface Settings {
  weightKg: number // 体重（kg）。カロリー概算に使う
  strideMeters: number // 歩幅（m）。センサーが無いとき歩数を距離から概算するのに使う
  autoPause: boolean // 自動一時停止を使うか
}

// 初期値（初めて使うときの既定）
const DEFAULT_SETTINGS: Settings = {
  weightKg: 60,
  strideMeters: 0.7,
  autoPause: true,
}

const STORAGE_KEY = 'routeTracker.settings'

// localStorage から設定を読み込む（無ければ初期値）
function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    // 保存済みの値に足りない項目があっても初期値で補う
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(loadSettings)

  // 設定が変わるたびに localStorage へ保存する
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // 保存に失敗しても致命的ではないので無視
    }
  }, [settings])

  // 1項目だけ更新するための関数
  const updateSetting = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }))
    },
    [],
  )

  return { settings, updateSetting }
}
