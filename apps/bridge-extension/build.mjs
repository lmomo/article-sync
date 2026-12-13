import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.join(__dirname, 'dist')

fs.rmSync(distDir, { recursive: true, force: true })
fs.mkdirSync(distDir, { recursive: true })

await build({
  entryPoints: [
    path.join(__dirname, 'src/background.ts'),
    path.join(__dirname, 'src/popup.ts'),
  ],
  outdir: distDir,
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  sourcemap: false,
})

fs.copyFileSync(path.join(__dirname, 'manifest.json'), path.join(distDir, 'manifest.json'))
fs.copyFileSync(path.join(__dirname, 'src/popup.html'), path.join(distDir, 'popup.html'))

// Generate crisp solid-rounded Indigo PNG icons so Chrome loads without missing-asset errors
function createPng(size) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const crcTable = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[i] = c >>> 0
  }
  const crc32 = (buf) => {
    let crc = 0xffffffff
    for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
    return (crc ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length, 0)
    const typeBuf = Buffer.from(type, 'ascii')
    const crcBuf = Buffer.alloc(4)
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
    return Buffer.concat([len, typeBuf, data, crcBuf])
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const raw = Buffer.alloc((size * 4 + 1) * size)
  const radius = size * 0.22
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1)
    raw[rowStart] = 0
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4
      // Rounded square mask
      const dx = Math.max(radius - x, 0, x - (size - 1 - radius))
      const dy = Math.max(radius - y, 0, y - (size - 1 - radius))
      const inside = dx * dx + dy * dy <= radius * radius

      if (!inside) {
        raw[idx] = 0
        raw[idx + 1] = 0
        raw[idx + 2] = 0
        raw[idx + 3] = 0
        continue
      }

      // Draw simple white "sync" spark / bar motif inside indigo gradient
      const nx = x / size
      const ny = y / size
      const isWhiteBar =
        (nx > 0.24 && nx < 0.76 && ny > 0.28 && ny < 0.37) ||
        (nx > 0.24 && nx < 0.62 && ny > 0.46 && ny < 0.55) ||
        (nx > 0.24 && nx < 0.72 && ny > 0.64 && ny < 0.73)

      if (isWhiteBar) {
        raw[idx] = 255
        raw[idx + 1] = 255
        raw[idx + 2] = 255
        raw[idx + 3] = 255
      } else {
        // Indigo -> Blue gradient
        raw[idx] = Math.round(37 + ny * 42)
        raw[idx + 1] = Math.round(99 - ny * 20)
        raw[idx + 2] = Math.round(235 - ny * 10)
        raw[idx + 3] = 255
      }
    }
  }

  const idat = zlib.deflateSync(raw)
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(distDir, `icon-${size}.png`), createPng(size))
}

console.log('✅ Built Chrome Bridge Extension -> apps/bridge-extension/dist')
