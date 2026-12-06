import { resolve } from 'node:path'

export const modes = ['pilot', 'main']
export const versionPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/
export const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const local = new Set(['localhost', '127.0.0.1', '[::1]'])

export function loadConfig(env = process.env) {
  const port = Number(env.PORT || 4180)
  const host = env.HOST || '127.0.0.1'
  const origin = new URL(env.STUDY_ORIGIN || `http://127.0.0.1:${port}`)
  const secure = origin.protocol === 'https:'
  if (origin.origin !== origin.href.slice(0, -1) || (!secure && (origin.protocol !== 'http:' || !local.has(origin.hostname) || !local.has(host)))) {
    throw new Error('STUDY_ORIGIN must be a single HTTPS origin or an HTTP loopback origin')
  }
  const sessionKey = env.STUDY_SESSION_KEY
  const allowEnrollment = Boolean(secure && sessionKey && env.STUDY_ALLOW_ENROLLMENT === 'true')
  if (secure && (!sessionKey || !tokenPattern.test(sessionKey) || !env.STUDY_DATA_DIR)) {
    throw new Error('HTTPS requires an explicit data directory and 32-byte base64url STUDY_SESSION_KEY')
  }
  if (env.STUDY_ALLOW_ENROLLMENT === 'true' && !allowEnrollment) throw new Error('Enrollment requires HTTPS and a session key')
  const allowlist = new Set((env.ADMIN_GOOGLE_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))
  return {
    port, host, origin: origin.origin, secure, allowEnrollment,
    allowSharedLink: allowEnrollment && env.STUDY_ALLOW_SHARED_LINK === 'true',
    dataDir: resolve(env.STUDY_DATA_DIR || 'var'),
    sessionKey, allowlist, clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET
  }
}
