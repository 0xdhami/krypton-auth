import { HttpError, integer, short } from './http.js'

const encoder = new TextEncoder()
const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
  return value >>> 0
})

function crc32(bytes) {
  let value = 0xffffffff
  for (const byte of bytes) value = (value >>> 8) ^ table[(value ^ byte) & 255]
  return (value ^ 0xffffffff) >>> 0
}

function header(length, words, dwords) {
  const bytes = new Uint8Array(length)
  const view = new DataView(bytes.buffer)
  for (const [offset, value] of words) view.setUint16(offset, value, true)
  for (const [offset, value] of dwords) view.setUint32(offset, value, true)
  return bytes
}

export function markedArchive(filename, body, trace, appId) {
  const parts = [], directory = []
  let offset = 0
  // Mark the delivery wrapper so the original binary remains byte-for-byte intact.
  for (const [name, data] of [
    ['download/' + filename, new Uint8Array(body)],
    ['license-trace.txt', encoder.encode('License Console delivery trace\nTrace: ' + trace + '\nApplication: ' + appId + '\n')],
  ]) {
    const encoded = encoder.encode(name)
    const checksum = crc32(data)
    parts.push(header(30, [[4, 20], [6, 0x800], [12, 0x21], [26, encoded.length]],
      [[0, 0x04034b50], [14, checksum], [18, data.length], [22, data.length]]), encoded, data)
    directory.push(header(46, [[4, 20], [6, 20], [8, 0x800], [14, 0x21], [28, encoded.length]],
      [[0, 0x02014b50], [16, checksum], [20, data.length], [24, data.length], [42, offset]]), encoded)
    offset += 30 + encoded.length + data.length
  }
  parts.push(...directory, header(22, [[8, 2], [10, 2]], [[0, 0x06054b50], [12, directory.reduce((sum, item) => sum + item.length, 0)], [16, offset]]))
  return new Blob(parts, { type: 'application/zip' })
}

export function fileName(value) {
  const name = short(value, 110)
  if (!/^[a-z0-9][a-z0-9 ._()-]{0,109}$/i.test(name) || name.endsWith('.')) throw new HttpError(400, 'Use a simple file name with letters, numbers or punctuation.')
  return name
}

export async function boundedUpload(request, size, max) {
  const length = integer(request.headers.get('Content-Length') || size, 1, max, 'Upload size in bytes')
  const reader = request.body?.getReader()
  if (!reader) throw new HttpError(400, 'Choose a file.')
  const output = new Uint8Array(length)
  let offset = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > length) throw new HttpError(413, 'Upload exceeds its declared size.')
      output.set(value, offset)
      offset += value.length
    }
    if (offset !== length) throw new HttpError(400, 'Upload size did not match.')
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  }
  return output
}

export function imageFormat(bytes) {
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => bytes[index] === byte)) return 'image/png'
  if ([0xff, 0xd8, 0xff].every((byte, index) => bytes[index] === byte)) return 'image/jpeg'
  throw new HttpError(415, 'Use a PNG or JPEG attachment.')
}

export function attachmentResponse(body, filename, contentType = 'application/octet-stream', extra = {}) {
  return new Response(body, { headers: {
    'Content-Type': contentType, 'Content-Disposition': 'attachment; filename="' + filename + '"',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra,
  } })
}
