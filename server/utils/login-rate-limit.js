import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import db from './db.js'

const WINDOW_MINUTES = 15
const LIMITS = {
  ip: 120,
  username: 8
}

function makeBucketKey(kind, value) {
  const normalized = String(value || '').trim().toLowerCase() || 'unknown'
  return createHash('sha256').update(`${kind}:${normalized}`).digest('hex')
}

function normalizeIp(value) {
  const candidate = String(value || '').trim().replace(/^\[|\]$/g, '')
  if (!isIP(candidate)) return ''
  return candidate.toLowerCase().replace(/^::ffff:/, '')
}

function getClientIp(event) {
  const peerIp = normalizeIp(event.node.req.socket?.remoteAddress)
  const trustedProxies = new Set(
    String(process.env.TRUSTED_PROXY_IPS || '')
      .split(',')
      .map(normalizeIp)
      .filter(Boolean)
  )

  if (peerIp && trustedProxies.has(peerIp)) {
    const forwardedFor = String(event.node.req.headers['x-forwarded-for'] || '')
      .split(',')
      .map(normalizeIp)
      .filter(Boolean)
    const forwardedClientIp = forwardedFor.at(-1)
    if (forwardedClientIp) return forwardedClientIp
  }

  return peerIp || 'unknown'
}

export async function assertLoginRateLimit(event, username) {
  const ip = getClientIp(event)
  const buckets = [
    { kind: 'ip', key: makeBucketKey('ip', ip), limit: LIMITS.ip },
    { kind: 'username', key: makeBucketKey('username', username), limit: LIMITS.username }
  ]
  const keys = buckets.map(bucket => bucket.key)
  const [rows] = await db.query(
    `
      SELECT bucket_key, failure_count,
        GREATEST(1, TIMESTAMPDIFF(SECOND, NOW(), DATE_ADD(window_started_at, INTERVAL ? MINUTE))) AS retry_after
      FROM auth_login_rate_limits
      WHERE bucket_key IN (?, ?)
        AND window_started_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
    `,
    [WINDOW_MINUTES, ...keys, WINDOW_MINUTES]
  )

  const blocked = buckets
    .map(bucket => ({
      ...bucket,
      current: rows.find(row => row.bucket_key === bucket.key)
    }))
    .filter(bucket => Number(bucket.current?.failure_count || 0) >= bucket.limit)

  if (blocked.length > 0) {
    const retryAfter = Math.max(...blocked.map(bucket => Number(bucket.current.retry_after) || 1))
    setResponseHeader(event, 'Retry-After', String(retryAfter))
    throw createError({
      statusCode: 429,
      statusMessage: 'Too many sign-in attempts. Please wait and try again.'
    })
  }

  return buckets.map(({ key }) => key)
}

export async function recordLoginFailure(bucketKeys) {
  for (const bucketKey of bucketKeys) {
    await db.query(
      `
        INSERT INTO auth_login_rate_limits (bucket_key, failure_count, window_started_at)
        VALUES (?, 1, NOW())
        ON DUPLICATE KEY UPDATE
          failure_count = IF(
            window_started_at < DATE_SUB(NOW(), INTERVAL ? MINUTE),
            1,
            failure_count + 1
          ),
          window_started_at = IF(
            window_started_at < DATE_SUB(NOW(), INTERVAL ? MINUTE),
            NOW(),
            window_started_at
          ),
          updated_at = NOW()
      `,
      [bucketKey, WINDOW_MINUTES, WINDOW_MINUTES]
    )
  }
}

export async function clearLoginFailures(bucketKeys) {
  if (!bucketKeys?.length) return
  const placeholders = bucketKeys.map(() => '?').join(', ')
  await db.query(
    `DELETE FROM auth_login_rate_limits WHERE bucket_key IN (${placeholders})`,
    bucketKeys
  )
}

export async function purgeOldLoginRateLimits() {
  const [result] = await db.query(
    'DELETE FROM auth_login_rate_limits WHERE updated_at < DATE_SUB(NOW(), INTERVAL 1 DAY) LIMIT 5000'
  )
  return result.affectedRows
}
