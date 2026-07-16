// PWA 用のアイコン画像(PNG)を生成する使い捨てスクリプトです。
// 画像編集ソフトを使わなくても、単色ベースのアイコンをコードで作れます。
// 実行方法:  node scripts/generate-icons.mjs
//
// PNG は本来バイナリで手書きが難しいので、Node 標準の zlib を使って
// 「青い背景に白い円（GPSピンのイメージ）」を描いたPNGを書き出します。

import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

// --- PNG を作るための小さなヘルパー群 ---

// CRC32（PNGの各チャンクに必要な誤り検出用の値）を計算する表とロジック
const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

// PNGの「チャンク」（長さ+種類+データ+CRC）を組み立てる
function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

// 1枚のPNGを生成する（size×size ピクセル）
function makeIcon(size) {
  // RGBA のピクセルデータを作る（1行ごとに先頭へフィルタバイト0を付ける）
  const bytesPerPixel = 4
  const rowSize = size * bytesPerPixel + 1 // +1 はフィルタバイト
  const raw = Buffer.alloc(rowSize * size)

  const cx = size / 2

  // マップピン（ロケーションピン）の形を数式で定義する。
  //   ・上部は円（ピンの頭）
  //   ・下部は円の直径を底辺、真下の一点を頂点とする三角形
  //   ・中央に穴（丸くくり抜く）
  const cyTop = size * 0.40 // ピンの頭（円）の中心の高さ
  const R = size * 0.24 // 頭の円の半径
  const tipY = size * 0.82 // ピン先端（一番下）の高さ
  const rHole = size * 0.095 // 中央の穴の半径

  // ある座標がピン（白い部分）かどうかを判定する
  function isPin(px, py) {
    const inCircle = (px - cx) ** 2 + (py - cyTop) ** 2 <= R * R
    // 三角形は下にいくほど幅が狭くなる（線形補間）
    const inTriangle =
      py >= cyTop &&
      py <= tipY &&
      Math.abs(px - cx) <= (R * (tipY - py)) / (tipY - cyTop)
    const inHole = (px - cx) ** 2 + (py - cyTop) ** 2 <= rHole * rHole
    return (inCircle || inTriangle) && !inHole
  }

  // 色（RGB）。ピン=白、背景=青
  const white = [255, 255, 255]
  const blue = [0x15, 0x65, 0xc0]

  for (let y = 0; y < size; y++) {
    raw[y * rowSize] = 0 // フィルタバイト
    for (let x = 0; x < size; x++) {
      const offset = y * rowSize + 1 + x * bytesPerPixel

      // アンチエイリアス（縁を滑らかに）: 1ピクセルを 3x3 に分けて
      // ピンに入る割合を計算し、白と青を混ぜる
      let hits = 0
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          const px = x + (sx + 0.5) / 3
          const py = y + (sy + 0.5) / 3
          if (isPin(px, py)) hits++
        }
      }
      const t = hits / 9 // 0=完全に背景, 1=完全にピン

      raw[offset] = Math.round(blue[0] * (1 - t) + white[0] * t)
      raw[offset + 1] = Math.round(blue[1] * (1 - t) + white[1] * t)
      raw[offset + 2] = Math.round(blue[2] * (1 - t) + white[2] * t)
      raw[offset + 3] = 255
    }
  }

  // IHDR: 画像の基本情報（幅・高さ・ビット深度8・カラータイプ6=RGBA）
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const idat = deflateSync(raw)

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// public フォルダに 192px と 512px のアイコンを書き出す
mkdirSync('public', { recursive: true })
writeFileSync('public/icon-192.png', makeIcon(192))
writeFileSync('public/icon-512.png', makeIcon(512))
console.log('アイコンを生成しました: public/icon-192.png, public/icon-512.png')
