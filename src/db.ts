// ============================================================
//  データ保存（IndexedDB）— db.ts
// ============================================================
//  ブラウザには「IndexedDB」という、端末内にデータを保存できる
//  データベースが備わっています。アプリを閉じても消えません。
//  ただし IndexedDB を素で使うと書き方が複雑なので、
//  「Dexie」というライブラリを使って簡単に読み書きします。
//
//  このアプリでは 2 種類のデータを保存します:
//    1. Track  … 1回の記録（散歩やドライブ1回分）の情報
//    2. Point  … その記録中に取得した GPS の点（緯度・経度など）1つ1つ
//  Track 1件に対して Point が何百個もぶら下がるイメージです。
// ============================================================

import Dexie from 'dexie'
import type { Table } from 'dexie'
import { distanceBetween } from './utils/geo'

// 1回の記録（ルート全体）を表す型
export interface Track {
  id?: number // 保存時に自動で割り振られる番号（先頭なので ? で任意）
  name: string // 記録の名前（例: 「2026-07-16 の記録」）
  startedAt: number // 開始時刻（ミリ秒。Date.now() の値）
  endedAt?: number // 終了時刻（記録中はまだ無いので任意）
  distance: number // 合計移動距離（メートル）
  steps?: number // 歩数（万歩計。古い記録には無いので任意）
  maxSpeed?: number // 最高速度（m/s。古い記録には無いので任意）
}

// 記録終了時にまとめて保存する統計値の型
export interface TrackStats {
  distance: number // 合計距離（メートル）
  steps: number // 歩数
  maxSpeed: number // 最高速度（m/s）
}

// GPS で取得した点1つを表す型
export interface Point {
  id?: number
  trackId: number // どの Track に属するか（Track.id を入れる）
  lat: number // 緯度
  lng: number // 経度
  timestamp: number // 取得時刻（ミリ秒）
  speed: number | null // 速度（m/s）。端末が取得できない場合は null
}

// Dexie のデータベース本体を定義するクラス
class RouteDatabase extends Dexie {
  // 「テーブル（表）」を 2 つ持つことを TypeScript に伝えておく
  tracks!: Table<Track, number>
  points!: Table<Point, number>

  constructor() {
    super('RouteTrackerDB') // データベースの名前

    // version(1) … データベースの構造（スキーマ）のバージョン1を定義。
    // stores の中身は「検索に使う列」を指定するもの。
    //   '++id' … id を自動採番の主キーにする
    //   'trackId' … trackId で絞り込み検索できるようにする（索引）
    this.version(1).stores({
      tracks: '++id, startedAt',
      points: '++id, trackId, timestamp',
    })
  }
}

// アプリ全体で共有する1つのデータベースインスタンス
export const db = new RouteDatabase()

// ------------------------------------------------------------
//  ここから下は「操作をまとめた関数」です。
//  UI 側はこれらを呼ぶだけで、DB の細かい書き方を意識せずに済みます。
// ------------------------------------------------------------

// 新しい記録を開始し、その id を返す
export async function createTrack(name: string): Promise<number> {
  const id = await db.tracks.add({
    name,
    startedAt: Date.now(),
    distance: 0,
  })
  return id
}

// 記録中に GPS の点を1つ追加する
export async function addPoint(point: Omit<Point, 'id'>): Promise<void> {
  await db.points.add(point)
}

// 記録を終了する（終了時刻と最終的な統計値を保存）
export async function endTrack(
  trackId: number,
  stats: TrackStats,
): Promise<void> {
  await db.tracks.update(trackId, {
    endedAt: Date.now(),
    distance: stats.distance,
    steps: stats.steps,
    maxSpeed: stats.maxSpeed,
  })
}

// 停止ボタンを押す前にアプリが終了してしまった記録を、保存済みの点から仕上げる。
// before より前に始まり、終了時刻がまだ無い記録が対象。
export async function recoverUnfinishedTracks(
  before: number,
  strideMeters: number,
): Promise<void> {
  const unfinished = await db.tracks
    .where('startedAt')
    .below(before)
    .filter((t) => t.endedAt == null)
    .toArray()
  for (const track of unfinished) {
    if (track.id == null) continue
    const points = await getTrackPoints(track.id)
    let distance = 0
    let maxSpeed = 0
    points.forEach((p, i) => {
      if (p.speed != null && p.speed > maxSpeed) maxSpeed = p.speed
      if (i === 0) return
      const d = distanceBetween(points[i - 1].lat, points[i - 1].lng, p.lat, p.lng)
      if (d >= 1) distance += d // 記録中と同じく、1m 未満はブレとして無視
    })
    await db.tracks.update(track.id, {
      endedAt: points.at(-1)?.timestamp ?? track.startedAt,
      distance,
      steps: Math.round(distance / strideMeters),
      maxSpeed,
    })
  }
}

// 記録の名前を変更する
export async function updateTrackName(
  trackId: number,
  name: string,
): Promise<void> {
  await db.tracks.update(trackId, { name })
}

// 保存済みの記録を新しい順に一覧取得する
export async function listTracks(): Promise<Track[]> {
  const all = await db.tracks.orderBy('startedAt').toArray()
  return all.reverse() // 新しいものを先頭に
}

// ある記録に含まれる点を、時刻順にすべて取得する
export async function getTrackPoints(trackId: number): Promise<Point[]> {
  return db.points.where('trackId').equals(trackId).sortBy('timestamp')
}

// 記録を削除する（ひも付く点もまとめて削除）
export async function deleteTrack(trackId: number): Promise<void> {
  await db.points.where('trackId').equals(trackId).delete()
  await db.tracks.delete(trackId)
}
