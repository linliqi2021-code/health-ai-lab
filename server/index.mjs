import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createAdminAuth, googleIdentity, adminDuration, oauthDuration } from './admin-auth.mjs'
import { loadConfig, modes, uuidPattern, versionPattern } from './config.mjs'
import { csv, eventColumns, exportRows, participantColumns, summary } from './exports.mjs'
import { blank, credential, databasePaths, day, hash, HttpError, openAdmin, participantStage, StudyStore, validParticipantInformation, validToken } from './storage.mjs'
import { transitions } from '../web/flow.mjs'

const materials = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.v1.2.json', import.meta.url), 'utf8'))
const staticFiles = new Map([
  ['/assets/styles.css', ['styles.css', 'text/css']], ['/assets/flow.mjs', ['flow.mjs', 'text/javascript']],
  ['/assets/study-ui.mjs', ['study-ui.mjs', 'text/javascript']], ['/assets/study.mjs', ['study.mjs', 'text/javascript']],
  ['/assets/admin.mjs', ['admin.mjs', 'text/javascript']], ['/admin', ['admin.html', 'text/html']],
  ['/study/pilot', ['study.html', 'text/html']], ['/study/main', ['study.html', 'text/html']],
  ['/study', ['study.html', 'text/html']], ['/study/', ['study.html', 'text/html']]
])
const actionNames = new Set([...Object.keys(transitions), 'withdraw'])
const statuses = new Set(['in_progress', 'completed', 'withdrawn'])
const defaults = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
}

const response = (res, status, type, data, headers = {}) => res.writeHead(status, {
  ...defaults, 'Content-Type': `${type}; charset=utf-8`, ...headers
}).end(data)
const json = (res, status, data, headers) => response(res, status, 'application/json', JSON.stringify(data), headers)
const redirect = (res, location, cookie) => response(res, 303, 'text/plain', '', {
  Location: location, ...(cookie ? { 'Set-Cookie': cookie } : {})
})
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(item => {
  const index = item.indexOf('=')
  return [item.slice(0, index).trim(), item.slice(index + 1)]
}))
const name = (config, base) => config.secure ? `__Host-health-${base}` : `health-${base}`
const cookie = (config, base, value, ms, sameSite = 'Strict') =>
  `${name(config, base)}=${value}; Path=/; Max-Age=${Math.max(0, Math.floor(ms / 1000))}; HttpOnly; SameSite=${sameSite}${config.secure ? '; Secure' : ''}`

function exact(object, fields) {
  return Object.keys(object).length === fields.length && fields.every(field => Object.hasOwn(object, field))
}

async function body(req, config) {
  if (req.headers.origin !== config.origin || req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'origin_required')
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'json_required')
  if (Number(req.headers['content-length']) > 4096) throw new HttpError(413, 'request_too_large')
  let length = 0
  const chunks = []
  for await (const chunk of req) {
    length += chunk.length
    if (length > 4096) throw new HttpError(413, 'request_too_large')
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || Object.getPrototypeOf(value) !== Object.prototype) throw new Error()
    return value
  } catch {
    throw new HttpError(422, 'invalid_json')
  }
}

function filter(url, options) {
  const accepted = new Set(['mode', 'version', ...(options.status ? ['status'] : [])])
  const query = url.searchParams
  if (Array.from(query.keys()).some(key => !accepted.has(key) || query.getAll(key).length !== 1)) {
    throw new HttpError(422, 'invalid_filter')
  }
  const mode = query.get('mode')
  const version = query.get('version') ?? ''
  const status = query.get('status') ?? ''
  if (!modes.includes(mode) || ((options.requireVersion || version) && !versionPattern.test(version)) ||
    (status && !statuses.has(status))) throw new HttpError(422, 'invalid_filter')
  return { mode, version, status }
}

export function createStudyServer(config, { now = Date.now, assign, identityProvider, onError = console.error } = {}) {
  const paths = databasePaths(config.dataDir)
  const key = config.sessionKey || credential()
  const stores = Object.fromEntries(modes.map(mode => [mode, new StudyStore(paths[mode], mode, key, { now, assign })]))
  const adminDb = openAdmin(paths.admin)
  const provider = identityProvider ?? (config.clientId && config.clientSecret ? googleIdentity(config) : null)
  const auth = createAdminAuth(adminDb, provider, config.allowlist, now)
  const rate = new Map()
  let windowEnds = 0
  function throttle(bucket, limit) {
    if (now() >= windowEnds) {
      rate.clear()
      windowEnds = now() + 60_000
    }
    const count = (rate.get(bucket) ?? 0) + 1
    if (count > limit) throw new HttpError(429, 'rate_limited')
    rate.set(bucket, count)
  }
  function audit(operation, identity, mode, version, rowCount = null) {
    adminDb.prepare('INSERT INTO admin_audit VALUES (?,?,?,?,?,?,?)')
      .run(randomUUID(), operation, identity.subject, mode, version || null, rowCount, new Date(now()).toISOString())
  }

  async function studyApi(req, res, store, action, jar) {
    const token = jar[name(config, store.mode)]
    if (req.method === 'GET' && action === 'session') {
      throttle('study_read', 1800)
      if (validToken(token)) {
        try { return json(res, 200, store.view(store.session(token))) }
        catch (error) { if (error.status !== 401) throw error }
      }
      const stage = config.allowEnrollment && store.isOpen() ? 'invalid_invite' : 'closed'
      return json(res, 200, participantStage(materials, stage), token ? {
        'Set-Cookie': cookie(config, store.mode, '', 0)
      } : {})
    }
    if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
    if (action === 'gate' || action === 'start') {
      throttle('enrollment', 120)
      if (!config.allowEnrollment || !store.isOpen()) {
        if (action === 'gate') return json(res, 200, participantStage(materials, 'closed'))
        throw new HttpError(403, 'closed')
      }
      const data = await body(req, config)
      const shared = exact(data, action === 'gate' ? [] : ['answers'])
      if (!shared && !exact(data, action === 'gate' ? ['invite'] : ['invite', 'answers'])) {
        throw new HttpError(422, 'invalid_fields')
      }
      const browser = jar[name(config, 'shared')]
      if (shared && (store.mode !== 'main' || !config.allowSharedLink || !validToken(browser))) {
        if (action === 'gate') return json(res, 200, participantStage(materials, 'closed'))
        throw new HttpError(403, 'closed')
      }
      if (validToken(data.invite)) throttle(`invite:${hash(data.invite)}`, 24)
      if (action === 'gate') {
        try { return json(res, 200, shared ? store.sharedScreening(browser) : store.screening(data.invite)) }
        catch (error) {
          if (error.status !== 403) throw error
          return json(res, 200, participantStage(materials, error.code))
        }
      }
      const { session, expires, view } = store.start(data.invite, data.answers, shared ? browser : null)
      return json(res, 200, view, session ? { 'Set-Cookie': cookie(config, store.mode, session, expires - now()) } : {})
    }
    if (!actionNames.has(action)) throw new HttpError(404, 'not_found')
    if (!validToken(token)) throw new HttpError(401, 'unauthorized')
    throttle('study_writes', 900)
    if (action !== 'withdraw') store.session(token)
    throttle(`session:${hash(token)}`, 90)
    const requestKey = req.headers['idempotency-key']
    if (!uuidPattern.test(requestKey ?? '')) throw new HttpError(422, 'idempotency_key_required')
    const values = await body(req, config)
    const view = store.change(token, action, values, requestKey)
    return json(res, 200, view, action === 'withdraw' ? { 'Set-Cookie': cookie(config, store.mode, '', 0) } : {})
  }

  async function adminApi(req, res, action, url, jar) {
    if (req.method === 'GET' && action === 'identity') {
      try {
        const actor = auth.authenticate(jar[name(config, 'admin')])
        return json(res, 200, { authorized: true, email: actor.email })
      } catch (error) {
        if (![401, 403].includes(error.status)) throw error
        return json(res, 200, { authorized: false, available: auth.available })
      }
    }
    const actor = auth.authenticate(jar[name(config, 'admin')])
    if (req.method === 'POST') {
      const data = await body(req, config)
      if (action === 'logout' && blank(data)) {
        auth.end(jar[name(config, 'admin')])
        return json(res, 200, {}, { 'Set-Cookie': cookie(config, 'admin', '', 0) })
      }
      if (!modes.includes(data.mode) || !uuidPattern.test(data.run_id ?? '')) throw new HttpError(422, 'invalid_fields')
      const store = stores[data.mode]
      const run = store.run(data.run_id)
      if (!run) throw new HttpError(404, 'run_not_found')
      if (action === 'close' && exact(data, ['mode', 'run_id'])) {
        store.setOpen(data.run_id, false)
        audit('close', actor, data.mode, run.stimulus_version)
        return json(res, 200, { closed: true })
      }
      if (action === 'open' && data.mode === 'main' && exact(data, ['mode', 'run_id', 'confirm']) && data.confirm === true) {
        if (!config.allowEnrollment || !validParticipantInformation(JSON.parse(run.pack).participant_information)) {
          throw new HttpError(409, 'approval_required')
        }
        store.setOpen(data.run_id, true)
        audit('open', actor, data.mode, run.stimulus_version)
        return json(res, 200, { open: true })
      }
      if (action === 'invite' && exact(data, ['mode', 'run_id', 'days']) && Number.isInteger(data.days) && data.days >= 1 && data.days <= 30) {
        throttle(`admin_invites:${actor.subject}`, 60)
        const secret = store.invite(data.run_id, now() + data.days * day)
        audit('invite', actor, data.mode, run.stimulus_version, 1)
        return json(res, 201, { url: `${config.origin}/study/${data.mode}#invite=${secret}` })
      }
      throw new HttpError(422, 'invalid_fields')
    }
    if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed')
    if (action === 'summary') {
      const { mode, version, status } = filter(url, { status: true })
      return json(res, 200, { ...summary(stores[mode], version, status),
        allowMainOpening: config.allowEnrollment,
        sharedRunId: config.allowSharedLink && mode === 'main' ? stores.main.sharedRun()?.run.run_id ?? null : null })
    }
    if (action === 'export' || action === 'events') {
      const { mode, version } = filter(url, { requireVersion: true })
      const eventLog = action === 'events'
      const rows = exportRows(stores[mode], version, eventLog)
      audit(action, actor, mode, version, rows.length)
      return response(res, 200, 'text/csv', csv(eventLog ? eventColumns : participantColumns, rows), {
        'Content-Disposition': `attachment; filename="${mode}-${version}-${eventLog ? 'events' : 'participants'}.csv"`
      })
    }
    throw new HttpError(404, 'not_found')
  }

  const server = createServer(async (req, res) => {
    if (config.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    try {
      const url = new URL(req.url, config.origin)
      const path = url.pathname
      const jar = cookies(req)
      if (req.method === 'GET' && path === '/admin/auth/login') {
        throttle('login', 60)
        const { browser, url: location } = auth.begin()
        return redirect(res, location, cookie(config, 'oauth', browser, oauthDuration, 'Lax'))
      }
      if (req.method === 'GET' && path === '/admin/auth/callback') {
        throttle('login', 60)
        try {
          const token = await auth.complete(jar[name(config, 'oauth')], url.searchParams.get('state'), url.searchParams.get('code'))
          return redirect(res, '/admin', [
            cookie(config, 'admin', token, adminDuration, 'Lax'), cookie(config, 'oauth', '', 0, 'Lax')
          ])
        } catch {
          return redirect(res, '/admin?auth=failed', cookie(config, 'oauth', '', 0, 'Lax'))
        }
      }
      if (req.method === 'GET' && path === '/') {
        return response(res, 200, 'text/html', '<!doctype html><html lang="ko"><meta charset="utf-8"><title>Health AI Lab</title><h1>Health AI Lab</h1><p>참여하려면 연구자가 안내한 링크를 사용해 주세요.</p>')
      }
      if (req.method === 'GET' && staticFiles.has(path)) {
        const [file, type] = staticFiles.get(path)
        const shared = ['/study', '/study/'].includes(path) && config.allowSharedLink && stores.main.sharedRun() &&
          !validToken(jar[name(config, 'shared')])
        const headers = shared ? { 'Set-Cookie': cookie(config, 'shared', credential(), 7 * day) } : {}
        return response(res, 200, type, readFileSync(new URL(`../web/${file}`, import.meta.url)), headers)
      }
      const study = /^\/api\/study\/(pilot|main)\/([a-z_]+)$/.exec(path)
      if (study) {
        if (url.search) throw new HttpError(422, 'query_not_allowed')
        return await studyApi(req, res, stores[study[1]], study[2], jar)
      }
      const admin = /^\/api\/admin\/([a-z_]+)$/.exec(path)
      if (admin) return await adminApi(req, res, admin[1], url, jar)
      throw new HttpError(404, 'not_found')
    } catch (error) {
      if (!error.status) onError('Health AI Lab: request failed')
      if (!res.headersSent) json(res, error.status ?? 500, { error: error.code && error.status ? error.code : 'server_error' })
    }
  })
  server.requestTimeout = 20_000
  server.headersTimeout = 10_000
  server.maxHeadersCount = 50
  server.on('close', () => {
    for (const store of Object.values(stores)) store.db.close()
    adminDb.close()
  })
  return { server, stores, adminDb }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig()
  const { server } = createStudyServer(config)
  server.listen(config.port, config.host, () => console.log(`Health AI Lab study service listening on ${config.host}:${config.port}`))
}
