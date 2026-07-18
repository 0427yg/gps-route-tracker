// ============================================================
//  GPX エクスポート — gpx.ts
// ============================================================
//  記録したルートを「GPX」というファイル形式で書き出します。
//  GPX は GPS の定番フォーマットで、他の地図アプリや
//  ランニングアプリに読み込ませたり、バックアップに使えます。
//  中身は XML（タグで囲んだテキスト）です。
// ============================================================

import type { Point, Track } from '../db'

// XML に使えない文字（< > & など）を安全な形に置き換える
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Track と Point の配列から GPX 形式の文字列を組み立てる
export function buildGpx(track: Track, points: Point[]): string {
  // 各 GPS 点を <trkpt>（トラックポイント）タグに変換する
  const trkpts = points
    .map((p) => {
      const time = new Date(p.timestamp).toISOString()
      return `      <trkpt lat="${p.lat}" lon="${p.lng}"><time>${time}</time></trkpt>`
    })
    .join('\n')

  // GPX 全体を組み立てる（trk = トラック、trkseg = トラックの区間）
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="GPSルート記録" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${escapeXml(track.name)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`
}

// GPX 文字列をファイルとしてダウンロードさせる
export function downloadGpx(filename: string, gpxText: string): void {
  // Blob = メモリ上の一時ファイル。それへのURLを作ってリンクを押したことにする。
  const blob = new Blob([gpxText], { type: 'application/gpx+xml' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url) // 後片付け（メモリを解放）
}
