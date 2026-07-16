// ============================================================
//  位置・距離・速度の計算 — geo.ts
// ============================================================
//  地図上の2点間の距離を求めたり、速度や距離を「見やすい文字」に
//  整えたりする関数をまとめています。UI からはこれらを呼びます。
// ============================================================

// 地球の半径（メートル）。距離計算で使う定数。
const EARTH_RADIUS_M = 6371000

// 角度（度）を弧度（ラジアン）に変換する。三角関数はラジアンを使うため。
function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

// ------------------------------------------------------------
//  2点（緯度・経度）間の距離をメートルで求める（Haversine 公式）
//  地球は球体なので、まっすぐな直線ではなく球面上の距離を計算します。
// ------------------------------------------------------------
export function distanceBetween(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRadians(lat2 - lat1) // 緯度の差
  const dLng = toRadians(lng2 - lng1) // 経度の差

  // Haversine 公式: 球面上の2点間の距離を求める定番の計算式
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return EARTH_RADIUS_M * c // 半径 × 角度 = 距離（メートル）
}

// ------------------------------------------------------------
//  表示用のフォーマット関数
// ------------------------------------------------------------

// 距離（メートル）を「1.23 km」や「850 m」のような文字にする
export function formatDistance(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`
  }
  return `${Math.round(meters)} m`
}

// 速度（m/s = メートル毎秒）を「12.3 km/h」の文字にする
// 1 m/s = 3.6 km/h なので 3.6 を掛ける
export function formatSpeed(metersPerSecond: number | null): string {
  if (metersPerSecond == null || metersPerSecond < 0) {
    return '-- km/h'
  }
  return `${(metersPerSecond * 3.6).toFixed(1)} km/h`
}

// 経過時間（ミリ秒）を「01:23:45」の形（時:分:秒）にする
export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  // padStart(2, '0') … 1桁なら先頭に0を足して必ず2桁にする（例: 5 → "05"）
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
}
