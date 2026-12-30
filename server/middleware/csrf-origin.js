const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function parseOrigin(value) {
  if (!value) return ''

  try {
    return new URL(value).origin
  } catch {
    return ''
  }
}

function getAllowedOrigins() {
  const configured = [
    process.env.APP_BASE_URL,
    ...(process.env.APP_ALLOWED_ORIGINS || '').split(',')
  ]
    .map(value => parseOrigin(String(value || '').trim()))
    .filter(Boolean)

  if (process.env.NODE_ENV !== 'production') {
    configured.push('http://localhost:3000', 'http://127.0.0.1:3000')
  }

  return new Set(configured)
}

export default defineEventHandler((event) => {
  const method = event.method?.toUpperCase()
  if (!event.path?.startsWith('/api/') || !UNSAFE_METHODS.has(method)) return

  const originHeader = getRequestHeader(event, 'origin')
  const refererHeader = getRequestHeader(event, 'referer')
  const requestOrigin = parseOrigin(originHeader || refererHeader)
  const allowedOrigins = getAllowedOrigins()

  if (!requestOrigin || !allowedOrigins.has(requestOrigin)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Request origin is not allowed.'
    })
  }
})
