// ============================================================
//  「動いていた時間」の計算 — movingTime.ts
// ============================================================
//  1秒ごとのタイマーで「+1秒」と数えると、画面オフ中はスマホが
//  タイマーを間引くため、時間が実際より短くなります。
//  そこで、前回の計算から実際に何ミリ秒たったかを時計で測って足します。
//  タイマーと GPS の受信のどちらから呼ばれても、同じ結果になります。
// ============================================================

export const AUTOPAUSE_SPEED_MPS = 0.5 // これ未満の速度が続いたら「止まっている」とみなす
export const AUTOPAUSE_DELAY_MS = 5000 // 止まってから自動一時停止に入るまでの時間

export interface MovingTimeInput {
  lastTick: number // 前回計算した時刻
  now: number // 今の時刻
  lastMoveTime: number // 最後に動いた時刻
  speed: number | null // 現在速度（m/s）
  autoPause: boolean // 自動一時停止を使うか
}

// 今回足すべき時間（ミリ秒）と、自動一時停止中かどうかを返す
export function movingTimeSince(input: MovingTimeInput): {
  addMs: number
  autoPaused: boolean
} {
  const { lastTick, now, lastMoveTime, speed, autoPause } = input
  const autoPaused =
    autoPause &&
    now - lastMoveTime > AUTOPAUSE_DELAY_MS &&
    (speed == null || speed < AUTOPAUSE_SPEED_MPS)
  // 止まっているときは、止まったと判定する時点（最後に動いてから5秒後）までを数える
  const until = autoPaused ? lastMoveTime + AUTOPAUSE_DELAY_MS : now
  return { addMs: Math.max(0, until - lastTick), autoPaused }
}
