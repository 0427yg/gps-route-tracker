// ============================================================
//  地図表示 — MapView.tsx
// ============================================================
//  Leaflet（無料の地図ライブラリ）と react-leaflet（LeafletをReactで
//  使いやすくした部品集）を使って地図を表示します。
//  地図タイル（背景の地図画像）は OpenStreetMap の無料タイルを使うので
//  Google Maps のような API キーは不要です。
//
//  この部品がやること:
//    - 地図を表示する
//    - 記録したルートを青い線（Polyline）で描く
//    - 現在地に丸いマーカーを置く
//    - 現在地に合わせて地図を自動でスクロール（追従）する
// ============================================================

import { MapContainer, TileLayer, Polyline, Circle, CircleMarker, useMap } from 'react-leaflet'
import { useEffect } from 'react'
import type { TrackPoint } from './useTracker'
import type { GpsFix } from './locationSource'
import 'leaflet/dist/leaflet.css' // Leaflet の見た目に必要なCSS

// 親（App）から受け取る値の型
interface MapViewProps {
  points: TrackPoint[] // 描画するルートの点
  follow: boolean // 現在地に地図を追従させるか
  location: GpsFix | null // 「現在地」ボタンで取得した位置（無ければ null）
}

// 地図を現在地へ動かすための小さな補助部品。
// useMap() で「今表示している地図」を取得し、center が変わったら移動させる。
function Recenter({ lat, lng, follow }: { lat: number; lng: number; follow: boolean }) {
  const map = useMap()
  useEffect(() => {
    if (follow) {
      map.setView([lat, lng]) // 地図の中心を現在地へ
    }
  }, [lat, lng, follow, map])
  return null // 画面には何も描かない部品
}

// 「現在地」ボタンで位置が届くたびに、地図をそこへ動かす部品。
function ShowLocation({ location }: { location: GpsFix }) {
  const map = useMap()
  useEffect(() => {
    // 広域を表示していたら、周りの道が分かる大きさまで拡大する
    map.setView([location.lat, location.lng], Math.max(map.getZoom(), 16))
  }, [location, map])
  return null
}

// 過去ルートを「表示」したときに、ルート全体が画面に収まるよう地図を合わせる部品。
// MapContainer の center は初回しか効かないため、あとから表示するルートには
// map.fitBounds を使って地図の位置とズームを合わせる必要がある。
function FitRoute({ line, enabled }: { line: [number, number][]; enabled: boolean }) {
  const map = useMap()
  // ルートが変わったときだけ合わせるための「目印」。先頭・末尾の座標と点数から作る。
  const signature = enabled && line.length > 0
    ? `${line.length}:${line[0].join(',')}:${line[line.length - 1].join(',')}`
    : ''
  useEffect(() => {
    if (!enabled || line.length === 0) return
    if (line.length === 1) {
      map.setView(line[0], 17) // 点が1つだけならその場所を中央に
    } else {
      map.fitBounds(line, { padding: [40, 40] }) // 全体が収まるように
    }
    // signature が変わったとき（=表示ルートが変わったとき）だけ実行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, map])
  return null
}

export default function MapView({ points, follow, location }: MapViewProps) {
  // 最新の点（現在地）。まだ点が無ければ東京駅あたりを初期表示。
  const latest = points[points.length - 1]
  const center: [number, number] = latest
    ? [latest.lat, latest.lng]
    : [35.681236, 139.767125] // 東京駅

  // Polyline に渡すための「[緯度, 経度] の配列」に変換
  const line: [number, number][] = points.map((p) => [p.lat, p.lng])

  return (
    <MapContainer
      center={center}
      zoom={17}
      style={{ height: '100%', width: '100%' }}
      zoomControl={false} // 拡大縮小ボタンは邪魔なので消す（指でピンチ操作できる）
    >
      {/* 背景の地図画像（OpenStreetMap の無料タイル） */}
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />

      {/* ルートの線（点が2つ以上あるときだけ描く） */}
      {line.length >= 2 && (
        <Polyline positions={line} pathOptions={{ color: '#1565c0', weight: 5 }} />
      )}

      {/* 現在地のマーカー（青い丸） */}
      {latest && (
        <CircleMarker
          center={[latest.lat, latest.lng]}
          radius={8}
          pathOptions={{ color: '#ffffff', fillColor: '#1565c0', fillOpacity: 1, weight: 3 }}
        />
      )}

      {/* 「現在地」ボタンで取得した位置（薄い円は GPS の誤差の範囲） */}
      {location && (
        <>
          {location.accuracy != null && (
            <Circle
              center={[location.lat, location.lng]}
              radius={location.accuracy}
              pathOptions={{ color: '#1565c0', weight: 1, fillOpacity: 0.12 }}
            />
          )}
          <CircleMarker
            center={[location.lat, location.lng]}
            radius={8}
            pathOptions={{ color: '#ffffff', fillColor: '#1565c0', fillOpacity: 1, weight: 3 }}
          />
          <ShowLocation location={location} />
        </>
      )}

      {/* 現在地への追従を担当する補助部品 */}
      {latest && <Recenter lat={latest.lat} lng={latest.lng} follow={follow} />}

      {/* 追従していないとき（過去ルートの表示など）は、ルート全体を画面に収める */}
      <FitRoute line={line} enabled={!follow} />
    </MapContainer>
  )
}
