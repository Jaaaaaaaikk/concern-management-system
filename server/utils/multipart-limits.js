import { readMultipartFormData } from 'h3'

function hasImageSignature(type, data) {
  if (!Buffer.isBuffer(data)) return false

  if (type === 'image/jpeg') {
    return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
  }
  if (type === 'image/png') {
    return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  }
  if (type === 'image/gif') {
    const signature = data.subarray(0, 6).toString('ascii')
    return signature === 'GIF87a' || signature === 'GIF89a'
  }
  if (type === 'image/webp') {
    return data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
  }

  return false
}

export async function readLimitedMultipartFormData(event, {
  maxRequestBytes = 27 * 1024 * 1024,
  maxFiles = 5,
  maxFileBytes = 5 * 1024 * 1024,
  maxFieldBytes = 1024 * 1024
} = {}) {
  const contentLength = Number(getRequestHeader(event, 'content-length'))

  // Early check saves parsing work when Content-Length is present. Enforce the
  // same limit at Apache/Nginx because chunked requests may omit this header.
  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) {
    throw createError({ statusCode: 413, statusMessage: 'The uploaded request is too large.' })
  }

  const parts = await readMultipartFormData(event)
  if (!parts) return parts

  let totalBytes = 0
  let fileCount = 0

  for (const part of parts) {
    const partBytes = Buffer.isBuffer(part.data) ? part.data.length : 0
    totalBytes += partBytes

    if (totalBytes > maxRequestBytes) {
      throw createError({ statusCode: 413, statusMessage: 'The uploaded request is too large.' })
    }

    if (part.filename) {
      fileCount += 1
      if (fileCount > maxFiles) {
        throw createError({ statusCode: 413, statusMessage: `Upload no more than ${maxFiles} files at a time.` })
      }
      if (partBytes > maxFileBytes) {
        throw createError({ statusCode: 413, statusMessage: 'An uploaded file exceeds the allowed size.' })
      }
      if (!hasImageSignature(part.type, part.data)) {
        throw createError({ statusCode: 400, statusMessage: 'Uploaded files must be valid JPEG, PNG, GIF, or WEBP images.' })
      }
    } else if (partBytes > maxFieldBytes) {
      throw createError({ statusCode: 413, statusMessage: 'A form field exceeds the allowed size.' })
    }
  }

  return parts
}
