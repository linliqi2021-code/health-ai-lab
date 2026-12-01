import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createDemoServer } from '../scripts/demo-server.mjs'
import { loadConfig } from '../server/config.mjs'
import { csv, exportRows, participantColumns, summary } from '../server/exports.mjs'
import { fixture, pack, posttest, pretest, prs, screening, settings, version } from './fixture.mjs'

const query = `?mode=pilot&version=${version}`
const endpoint = (mode, action) => `/api/study/${mode}/${action}`
const cookie = response => response.headers.getSetCookie()[0].split(';')[0]
const get = (f, path, session) => fetch(f.base + path, { headers: session ? { Cookie: session } : {} })
const request = (f, path, values, session, options = {}) => fetch(f.base + path, {
  method: 'POST', headers: {
    'Content-Type': 'application/json', Origin: f.config.origin, 'Idempotency-Key': randomUUID(),
    ...(session ? { Cookie: session } : {}), ...options
  }, body: JSON.stringify(values)
})
const send = (f, action, values = {}, session, mode = 'pilot', options) =>
  request(f, endpoint(mode, action), values, session, options)
const start = (f, invite = f.invite('pilot'), mode = 'pilot', answers = screening) =>
  send(f, 'start', { invite, answers }, null, mode)
const check = async (response, code = 200) => {
  const result = await response
  const data = await result.json()
  assert.equal(result.status, code, JSON.stringify(data))
  return data
}
async function advance(f, session, actions, mode = 'pilot') {
  for (const [action, values] of actions) {
    const result = await check(send(f, action, values, session, mode))
    const refreshed = await check(get(f, endpoint(mode, 'session'), session))
    assert.deepEqual(refreshed, result)
  }
}

test('F01/F02/F03/F04/F05/F07/F08/F09/F10/F11/F12/F15 — complete transactional study paths', async t => {
  let now = Date.UTC(2026, 11, 1)
  let assignment = 0
  const f = await fixture({ now: () => now, assign: () => ['A', 'B'][assignment++] })
  t.after(() => f.close())
  const invite = f.invite('pilot')
  const gate = await check(send(f, 'gate', { invite }))
  assert.equal(gate.notice, settings.consent_notice)
  assert.equal(gate.questions.length, 4)
  for (const field of Object.keys(screening)) {
    const failure = await check(start(f, invite, 'pilot', { ...screening, [field]: 0 }))
    assert.equal(failure.stage, field === 'consent' ? 'declined' : 'ineligible')
  }
  await check(start(f, invite, 'pilot', { ...screening, consent: true }), 422)
  assert.equal(f.stores.pilot.db.prepare('SELECT count(*) FROM participants').get()['count(*)'], 0)
  const starts = await Promise.all([start(f, invite), start(f, invite)])
  assert.equal(cookie(starts[0]), cookie(starts[1]))
  const sessionA = cookie(starts[0])
  assert.equal((await check(starts[0])).stage, 'pretest')
  assert.equal((await check(starts[1])).stage, 'pretest')
  await check(send(f, 'pretest', { ...pretest, condition: 'B' }, sessionA), 422)
  await check(send(f, 'pretest', { orientation: 7 }, sessionA), 422)
  for (const orientation of [0, 8, '1', 6.5, false, '']) {
    await check(send(f, 'pretest', { ...pretest, orientation }, sessionA), 422)
  }
  await check(send(f, 'scenario', {}, sessionA), 409)
  const parallel = await Promise.all([send(f, 'pretest', pretest, sessionA), send(f, 'pretest', pretest, sessionA)])
  for (const response of parallel) assert.equal((await check(response)).stage, 'scenario')
  assert.equal(assignment, 1)
  await check(send(f, 'pretest', { ...pretest, orientation: 7 }, sessionA), 409)
  await advance(f, sessionA, [['scenario', {}], ['first', {}]])
  const snapshotA = await check(get(f, endpoint('pilot', 'session'), sessionA))
  assert.equal(snapshotA.reply[0], pack.first_reply_opening.A)
  assert.deepEqual(snapshotA.report, pack.report)
  assert.equal(snapshotA.replyReady, false)
  for (const field of ['condition', 'participant_id', 'followup', 'first_reply_opening', 'shared_medical_paragraphs']) {
    assert.equal(Object.hasOwn(snapshotA, field), false)
  }
  assert.equal(snapshotA.user, pack.first_user_message)
  await check(send(f, 'prs', prs, sessionA), 409)
  await check(send(f, 'first_continue', {}, sessionA), 409)
  await check(send(f, 'disclosure', { disclosure_choice: 1 }, sessionA), 409)
  await advance(f, sessionA, [['first_visible', {}]])
  const firstTime = exportRows(f.stores.pilot, version, false)[0].first_response_finished_at
  now += 2000
  await advance(f, sessionA, [['first_visible', {}], ['first_continue', {}]])
  assert.equal(exportRows(f.stores.pilot, version, false)[0].first_response_finished_at, firstTime)
  await check(send(f, 'prs', { ...prs, prs_6: null }, sessionA), 422)
  await advance(f, sessionA, [['prs', prs]])
  const follow = await check(get(f, endpoint('pilot', 'session'), sessionA))
  assert.equal(follow.followup, pack.followup)
  assert.equal(exportRows(f.stores.pilot, version, false)[0].disclosure_choice, undefined)
  await check(send(f, 'disclosure', { disclosure_choice: 0 }, sessionA), 409)
  await advance(f, sessionA, [['followup_visible', {}]])
  now += 83
  await advance(f, sessionA, [['disclosure', { disclosure_choice: 0 }]])
  await check(send(f, 'disclosure', { disclosure_choice: 1 }, sessionA), 409)
  assert.equal(exportRows(f.stores.pilot, version, false)[0].status, 'in_progress')
  assert.equal(exportRows(f.stores.pilot, version, false)[0].disclosure_choice, 0)
  for (const invalid of [{ age: 17 }, { age: 18.5 }, { age: '18' }, { perceived_empathy: 11 }, { gender: 'text' }]) {
    await check(send(f, 'posttest', { ...posttest, ...invalid }, sessionA), 422)
  }
  await advance(f, sessionA, [['posttest', posttest], ['posttest', posttest]])
  const row = exportRows(f.stores.pilot, version, false)[0]
  assert.equal(row.disclosure_latency_ms, 83)
  assert.equal(row.privacy_mean, 11 / 3)
  assert.equal(row.prs_mean, 22 / 6)
  assert.deepEqual([row.prs_understanding_mean, row.prs_validation_mean, row.prs_caring_mean], [2, 3, 6])
  assert.equal(row.perceived_empathy, 0)
  assert.equal(row.age, 18)
  const b = cookie(await start(f))
  await advance(f, b, [['pretest', { ...pretest, orientation: 7 }], ['scenario', {}], ['first', {}]])
  const snapshotB = await check(get(f, endpoint('pilot', 'session'), b))
  assert.equal(snapshotB.reply[0], pack.first_reply_opening.B)
  assert.notEqual(snapshotA.reply[0], snapshotB.reply[0])
  assert.deepEqual(snapshotA.reply.slice(1), snapshotB.reply.slice(1))
  assert.deepEqual(snapshotA.report, snapshotB.report)
  await advance(f, b, [['first_visible', {}], ['first_continue', {}], ['prs', prs], ['followup_visible', {}]])
  assert.equal((await check(get(f, endpoint('pilot', 'session'), b))).followup, follow.followup)
  await advance(f, b, [['disclosure', { disclosure_choice: 1 }]])
  assert.deepEqual(exportRows(f.stores.pilot, version, false).map(item => item.disclosure_choice).sort(), [0, 1])
  const key = { 'Idempotency-Key': randomUUID() }
  assert.equal((await check(send(f, 'withdraw', {}, b, 'pilot', key))).stage, 'withdrawn')
  assert.equal((await check(send(f, 'withdraw', {}, b, 'pilot', key))).stage, 'withdrawn')
  assert.equal(exportRows(f.stores.pilot, version, false).length, 1)
  assert.equal(summary(f.stores.pilot, version, '').groups.withdrawn, 1)
  const withdrawn = f.stores.pilot.db.prepare("SELECT * FROM participants WHERE status='withdrawn'").get()
  assert.equal(withdrawn.answers, '{}')
  assert.equal(withdrawn.condition, null)
  assert.equal(withdrawn.session_hash, null)
  assert.equal(f.stores.pilot.db.prepare('SELECT count(*) FROM events WHERE participant_id=?').get(withdrawn.participant_id)['count(*)'], 0)
})

test('F13/F14/S01/S02/S03/S05 — mode isolation, authenticated exports, invite boundaries and cookies', async t => {
  let now = Date.UTC(2026, 11, 1)
  const f = await fixture({ now: () => now, assign: () => 'A', identityProvider: {
    url: ({ state }) => `https://id.example.test/?state=${state}`,
    exchange: async code => ({ subject: 'opaque-google-subject', email: code === 'allowed' ? 'researcher@example.test' : 'other@example.test' })
  } })
  t.after(() => f.close())
  const pilotInvite = f.invite('pilot')
  assert.equal((await check(send(f, 'gate', { invite: pilotInvite }, null, 'main'))).stage, 'invalid_invite')
  await check(send(f, 'start', { invite: pilotInvite, answers: screening, mode: 'main' }), 422)
  await check(send(f, 'start', { invite: pilotInvite, answers: screening }, null, 'pilot', { Origin: 'https://other.example.test' }), 403)
  const p = await start(f, pilotInvite)
  assert.match(p.headers.get('set-cookie'), /^__Host-health-pilot=.*; Path=\/; Max-Age=604800; HttpOnly; SameSite=Strict; Secure$/)
  const m = await start(f, f.invite('main'), 'main')
  const pilot = cookie(p)
  const main = cookie(m)
  const replaced = pilot.replace('pilot=', 'main=')
  assert.equal((await check(get(f, endpoint('main', 'session'), replaced))).stage, 'invalid_invite')
  assert.equal((await check(get(f, endpoint('main', 'session'), main))).stage, 'pretest')
  await check(send(f, 'pretest', { ...pretest, participant_id: randomUUID() }, pilot), 422)
  await check(send(f, 'pretest', pretest, null), 401)
  for (const path of ['/api/admin/summary' + query, '/api/admin/export' + query, '/api/admin/events' + query]) await check(get(f, path), 401)
  for (const path of ['/var/pilot.sqlite', '/materials/stimuli.ko.json', '/assets/demo-material.mjs']) await check(get(f, path), 404)
  async function login(code) {
    const response = await fetch(f.base + '/admin/auth/login', { redirect: 'manual' })
    const state = new URL(response.headers.get('location')).searchParams.get('state')
    return fetch(f.base + `/admin/auth/callback?state=${state}&code=${code}`, { redirect: 'manual', headers: { Cookie: cookie(response) } })
  }
  assert.equal((await login('denied')).headers.get('location'), '/admin?auth=failed')
  const admin = cookie(await login('allowed'))
  assert.equal((await check(get(f, '/api/admin/summary' + query, admin))).rows.length, 1)
  const report = await get(f, '/api/admin/export' + query, admin)
  assert.equal(report.headers.get('cache-control'), 'no-store')
  const bytes = Buffer.from(await report.arrayBuffer())
  assert.equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf')
  const [header, row] = bytes.toString('utf8').slice(1).split('\r\n')
  assert.equal(header, readFileSync(new URL('../materials/participants_template.csv', import.meta.url), 'utf8').trim())
  for (const field of ['condition', 'disclosure_choice', 'prs_mean']) assert.equal(row.split(',')[participantColumns.indexOf(field)], '')
  assert.equal(row.split(',')[participantColumns.indexOf('study_mode')], 'pilot')
  assert.equal(row.split(',')[participantColumns.indexOf('participant_id')], f.stores.pilot.db.prepare('SELECT participant_id FROM participants').get().participant_id)
  assert.ok(!bytes.toString().includes(pilotInvite))
  const events = await get(f, '/api/admin/events' + query, admin)
  assert.match(await events.text(), /session_started,pretest,/)
  const empty = await get(f, '/api/admin/export?mode=main&version=unknown', admin)
  assert.equal((await empty.text()).split('\r\n').length, 2)
  assert.equal((await get(f, '/api/admin/export?mode=main', admin)).status, 422)
  assert.equal((await get(f, '/api/admin/export?mode=demo&version=v1', admin)).status, 422)
  assert.equal(csv(['a'], [{ a: '한국어' }, { a: '=2+3' }, { a: 'a,"b"' }, { a: 0 }]),
    '\ufeffa\r\n한국어\r\n\'=2+3\r\n"a,""b"""\r\n0\r\n')
  const audit = f.adminDb.prepare("SELECT version_filter,row_count FROM admin_audit WHERE operation='export' ORDER BY rowid").all()
  assert.deepEqual(audit.map(entry => [entry.version_filter, entry.row_count]), [[version, 1], ['unknown', 0]])
  const close = await request(f, '/api/admin/close', { mode: 'main', run_id: f.runs.main }, admin)
  assert.equal((await check(close)).closed, true)
  assert.equal((await check(get(f, endpoint('main', 'session')))).stage, 'closed')
  assert.equal((await check(get(f, endpoint('main', 'session'), main))).stage, 'pretest')
  now += 8 * 86_400_000
  await check(send(f, 'pretest', pretest, pilot), 401)
  assert.equal((await check(get(f, endpoint('pilot', 'session'), pilot))).stage, 'invalid_invite')
  assert.equal((await check(send(f, 'gate', { invite: pilotInvite }))).stage, 'invalid_invite')
})

test('S02/S04 — rate limit, rollback and durable restoration', async t => {
  const f = await fixture({ assign: () => 'B' })
  let restarted
  t.after(async () => {
    if (restarted) await restarted.close()
    await f.close()
  })
  const invitation = f.invite('pilot')
  const person = cookie(await start(f, invitation))
  const raw = new DatabaseSync(join(f.root, 'pilot.sqlite'))
  raw.exec(`CREATE TRIGGER qa_abort BEFORE INSERT ON events WHEN NEW.event_type='pretest_submitted'
    BEGIN SELECT RAISE(ABORT, 'simulated storage failure'); END`)
  await check(send(f, 'pretest', pretest, person), 500)
  assert.equal((await check(get(f, endpoint('pilot', 'session'), person))).stage, 'pretest')
  assert.deepEqual(JSON.parse(raw.prepare('SELECT answers FROM participants').get().answers), {})
  raw.exec('DROP TRIGGER qa_abort')
  raw.close()
  await advance(f, person, [['pretest', pretest]])
  restarted = await fixture({ dataDir: f.root, sessionKey: f.key, register: false })
  assert.equal((await check(get(restarted, endpoint('pilot', 'session'), person))).stage, 'scenario')
  assert.equal(summary(restarted.stores.pilot, version, '').rows[0].condition, 'B')
  const abuse = f.invite('main')
  for (let index = 0; index < 24; index += 1) await check(send(f, 'gate', { invite: abuse }, null, 'main'))
  await check(send(f, 'gate', { invite: abuse }, null, 'main'), 429)
})

test('F13/S05 — default closed gates and independent demo assets', async t => {
  const f = await fixture({ allowEnrollment: false, register: false })
  t.after(() => f.close())
  assert.equal(loadConfig({}).allowEnrollment, false)
  assert.throws(() => loadConfig({ STUDY_ALLOW_ENROLLMENT: 'true' }))
  const candidate = f.stores.main.register(pack, settings)
  assert.throws(() => f.stores.main.setOpen(candidate, true), /approval_required/)
  for (const mode of ['pilot', 'main']) assert.equal((await check(get(f, endpoint(mode, 'session')))).stage, 'closed')
  execFileSync(process.execPath, ['scripts/build-demo.mjs'])
  const demo = createDemoServer()
  await new Promise(resolve => demo.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => demo.close(resolve)))
  const base = `http://127.0.0.1:${demo.address().port}`
  assert.equal((await fetch(base + '/demo/')).status, 200)
  for (const path of ['/study/main', '/admin', '/api/study/main/session', '/materials/stimuli.ko.json']) {
    assert.equal((await fetch(base + path)).status, 404)
  }
  for (const store of Object.values(f.stores)) assert.equal(summary(store, '', '').rows.length, 0)
})
