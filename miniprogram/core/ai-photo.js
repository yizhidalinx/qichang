'use strict'

const limit = 300 * 1024

function local(path, saved) {
  if (typeof path !== 'string' || /[\x00-\x1f\\]|(?:^|\/)\.\.(?:\/|$)/.test(path)) return false
  return /^(wxfile:\/\/|https?:\/\/tmp\/|file:\/\/\/(?!\/)|\/(?!\/)).+/.test(path) ||
    (saved && /^https?:\/\/(usr|store)\/.+/.test(path))
}

function call(target, method, args) {
  return new Promise((resolve, reject) => {
    target[method]({ ...args, success: resolve, fail: reject })
  })
}

// A failed re-encode must not silently expose original EXIF, location, comments
// or thumbnails. Accept only simple image streams without metadata or trailers.
function plainPng(bytes) {
  let pixels = false
  for (let p = 8; p + 12 <= bytes.length;) {
    const size = new DataView(bytes.buffer).getUint32(p)
    const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8))
    const end = p + 12 + size
    if (p === 8) {
      if (type !== 'IHDR' || size !== 13) return false
    } else if (type === 'IEND') return pixels && !size && end === bytes.length
    else if (type === 'IDAT') pixels = pixels || size > 0
    else if (!['PLTE', 'tRNS'].includes(type)) return false
    p = end
  }
  return false
}

function plainJpeg(bytes) {
  let scan = false, frame = false, p = 2
  while (p < bytes.length) {
    if (bytes[p++] !== 0xff) {
      if (!scan) return false
      continue
    }
    while (bytes[p] === 0xff) p++
    const tag = bytes[p++]
    if (scan && (tag === 0 || (tag >= 0xd0 && tag <= 0xd7))) continue
    if (tag === 0xd9) return frame && scan && p === bytes.length
    const size = (bytes[p] << 8) + bytes[p + 1]
    if (!(size >= 2 && p + size <= bytes.length)) return false
    if (tag === 0xe0) {
      // JFIF header only, no embedded thumbnail.
      if (size !== 16 || String.fromCharCode(...bytes.subarray(p + 2, p + 7)) !== 'JFIF\0' ||
          bytes[p + 14] || bytes[p + 15]) return false
    } else if (![0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd].includes(tag)) return false
    if (tag >= 0xc0 && tag <= 0xc2) frame = true
    scan = tag === 0xda
    p += size
  }
  return false
}

async function read(filePath, original) {
  const fs = wx.getFileSystemManager()
  const { size } = await call(fs, 'getFileInfo', { filePath })
  if (!Number.isInteger(size) || size < 16 || size > limit) return
  const { data } = await call(fs, 'readFile', { filePath, encoding: 'base64' })
  if (typeof data !== 'string' || data.length !== Math.ceil(size / 3) * 4 ||
      !/^(\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/]*={0,2}$/.test(data)) return
  if (original) {
    const bytes = new Uint8Array(wx.base64ToArrayBuffer(data))
    if (bytes.length !== size || !(data.startsWith('/') ? plainJpeg(bytes) : plainPng(bytes))) return
  }
  return data
}

async function readPhoto(path, saved = false) {
  if (!local(path, saved)) throw new Error('请选择本机照片')
  const levels = saved ? [[1200, 75], [800, 58], [600, 58]] : [[1280, 80], [900, 65], [640, 65]]
  if (typeof wx.compressImage === 'function') {
    for (const [compressedWidth, quality] of levels) {
      try {
        const { tempFilePath } = await call(wx, 'compressImage', { src: path, compressedWidth, quality })
        if (!local(tempFilePath, saved) || tempFilePath === path) continue
        const data = await read(tempFilePath, false)
        if (data) return data
      } catch (_) { /* Some phones reject only the largest size. */ }
    }
  }
  try {
    const data = await read(path, true)
    if (data) return data
  } catch (_) { /* Reject originals when their metadata cannot be checked. */ }
  throw new Error('请重新选择 300 KB 内、不含拍摄信息的 JPG 或 PNG 照片')
}

module.exports = readPhoto
