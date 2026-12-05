import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pilotFeedbackLimit, screenOutcome, stageContent, transitions, validAnswers } from '../web/flow.mjs'

export const presentationVersion = 'instant-v1'
export const day = 86_400_000
export const credential = () => randomBytes(32).toString('base64url')
export const hash = value => createHash('sha256').update(value).digest('hex')
export const validToken = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
export const blank = values => values && Object.keys(values).length === 0
export class HttpError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

const eventsFor = {
  pretest: ['pretest_submitted', 'condition_assigned'], scenario: ['scenario_continue'],
  first: ['first_question_sent', 'first_response_started'], first_visible: ['first_response_visible'],
  prs: ['prs_submitted', 'followup_sent'], followup_visible: ['followup_visible'],
  disclosure: ['disclosure_submitted'], posttest: ['posttest_submitted'], first_continue: [],
  pilot_feedback: ['pilot_feedback_submitted']
}

function database(file, migrations) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON')
  try {
    if (migrations.length > 1) db.exec('PRAGMA foreign_keys = OFF')
    transaction(db, () => {
      const version = db.prepare('PRAGMA user_version').get().user_version
      if (version > migrations.length) throw new Error('Unsupported database version')
      for (const migration of migrations.slice(version)) {
        db.exec(readFileSync(new URL(migration, import.meta.url), 'utf8'))
      }
      if (version !== migrations.length) {
        if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Database migration broke referential integrity')
        db.exec(`PRAGMA user_version = ${migrations.length}`)
      }
    })
    db.exec('PRAGMA foreign_keys = ON')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = callback()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function databasePaths(root) {
  const directory = resolve(root)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const files = ['pilot', 'main', 'admin'].map(name => join(realpathSync(directory), `${name}.sqlite`))
  const identities = files.filter(existsSync).map(file => {
    if (basename(realpathSync(file)) !== basename(file) || dirname(realpathSync(file)) !== dirname(file)) {
      throw new Error('Database symlinks are unsupported')
    }
    const { dev, ino } = statSync(file, { bigint: true })
    return `${dev}:${ino}`
  })
  if (new Set(identities).size !== identities.length) throw new Error('Database files must be isolated')
  return Object.fromEntries(['pilot', 'main', 'admin'].map((name, index) => [name, files[index]]))
}

export const openAdmin = file => database(file, ['./001-admin.sql'])

function pilotAnswers(values) {
  if (blank(values)) return {}
  const reason = values.pilot_disclosure_reason
  if (Object.keys(values).length !== 1 || typeof reason !== 'string' || reason.length > pilotFeedbackLimit ||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(reason)) {
    throw new HttpError(422, 'invalid_answers')
  }
  return reason.trim() ? { pilot_disclosure_reason: reason.trim() } : {}
}

export class StudyStore {
  constructor(file, mode, sessionKey, { now = Date.now, assign = () => randomInt(2) ? 'B' : 'A' } = {}) {
    this.db = database(file, ['./001-study.sql', './002-study.sql'])
    this.mode = mode
    this.sessionKey = sessionKey
    this.now = now
    this.assign = assign
    try {
      this.db.prepare('INSERT OR IGNORE INTO store_identity VALUES (1,?)').run(mode)
      if (this.db.prepare('SELECT mode FROM store_identity').get().mode !== mode) throw new Error('Study store mode mismatch')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  register(pack, settings) {
    const { consent_version, consent_notice, approval_ref, withdrawal_policy, target } = settings
    return transaction(this.db, () => {
      const versions = [pack.stimulus_version, pack.questionnaire_version, presentationVersion, consent_version]
      const existing = this.db.prepare('SELECT * FROM runs WHERE stimulus_version=?').get(pack.stimulus_version)
      const material = JSON.stringify(pack)
      if (existing) {
        if (existing.pack !== material || existing.questionnaire_version !== pack.questionnaire_version ||
            existing.presentation_version !== presentationVersion || existing.consent_version !== consent_version ||
            existing.consent_notice !== consent_notice ||
            existing.approval_ref !== approval_ref || existing.withdrawal_policy !== withdrawal_policy ||
            existing.target !== target) throw new Error('Registered versions are immutable')
        return existing.run_id
      }
      const run = randomUUID()
      this.db.prepare(`INSERT INTO runs (run_id, stimulus_version, questionnaire_version, presentation_version,
        consent_version, pack, consent_notice, approval_ref, withdrawal_policy, target) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run(run, ...versions, material, consent_notice, approval_ref, withdrawal_policy, target)
      return run
    })
  }

  run(id) {
    return this.db.prepare('SELECT * FROM runs WHERE run_id=?').get(id)
  }

  setOpen(runId, open) {
    const run = this.run(runId)
    if (!run) throw new HttpError(404, 'run_not_found')
    if (open && (JSON.parse(run.pack).release_status !== 'approved' || !run.approval_ref || !run.consent_notice)) {
      throw new HttpError(409, 'approval_required')
    }
    transaction(this.db, () => {
      if (open) this.db.exec('UPDATE runs SET is_open=0 WHERE is_open=1')
      this.db.prepare('UPDATE runs SET is_open=? WHERE run_id=?').run(Number(open), runId)
    })
  }

  isOpen() {
    return Boolean(this.db.prepare('SELECT 1 FROM runs WHERE is_open=1').get())
  }

  invite(runId, expiresAt) {
    if (!this.run(runId)) throw new HttpError(404, 'run_not_found')
    const token = credential()
    this.db.prepare('INSERT INTO invites (invite_hash,run_id,expires_at) VALUES (?,?,?)')
      .run(hash(token), runId, expiresAt)
    return token
  }

  eligibleRun(token) {
    if (!this.isOpen()) throw new HttpError(403, 'closed')
    if (!validToken(token)) throw new HttpError(403, 'invalid_invite')
    const invite = this.db.prepare('SELECT * FROM invites WHERE invite_hash=? AND expires_at>?')
      .get(hash(token), this.now())
    if (!invite) throw new HttpError(403, 'invalid_invite')
    const run = this.run(invite.run_id)
    if (!run.is_open || JSON.parse(run.pack).release_status !== 'approved') throw new HttpError(403, 'closed')
    return { invite, run, pack: JSON.parse(run.pack) }
  }

  screening(token) {
    const { invite, run, pack } = this.eligibleRun(token)
    if (invite.participant_id && this.participant(invite.participant_id).status === 'withdrawn') {
      throw new HttpError(403, 'invalid_invite')
    }
    return stageContent(pack, 'screening', null, run.consent_notice)
  }

  start(token, values) {
    return transaction(this.db, () => {
      const { invite, run, pack } = this.eligibleRun(token)
      if (!validAnswers(pack.screening, values, pack.scales)) throw new HttpError(422, 'invalid_answers')
      const outcome = screenOutcome(values)
      if (outcome !== 'pretest') return { view: stageContent(pack, outcome) }
      const session = createHmac('sha256', this.sessionKey).update(`study:${this.mode}:${token}`).digest('base64url')
      let participant = invite.participant_id && this.participant(invite.participant_id)
      if (participant) {
        if (participant.status === 'withdrawn' || participant.session_expires_at <= this.now() ||
            participant.session_hash !== hash(session)) throw new HttpError(403, 'invalid_invite')
        return { session, expires: participant.session_expires_at, view: this.view(participant) }
      }
      const id = randomUUID()
      const time = new Date(this.now()).toISOString()
      const expires = this.now() + 7 * day
      this.db.prepare(`INSERT INTO participants (participant_id,run_id,stage,status,session_hash,session_expires_at,created_at)
        VALUES (?,?,'pretest','in_progress',?,?,?)`).run(id, run.run_id, hash(session), expires, time)
      this.db.prepare('UPDATE invites SET participant_id=? WHERE invite_hash=?').run(id, invite.invite_hash)
      this.record(id, 'session_started', 'pretest', time)
      return { session, expires, view: this.view(this.participant(id)) }
    })
  }

  participant(id) {
    return this.db.prepare('SELECT * FROM participants WHERE participant_id=?').get(id)
  }

  session(token) {
    if (!validToken(token)) throw new HttpError(401, 'unauthorized')
    const participant = this.db.prepare('SELECT * FROM participants WHERE session_hash=? AND session_expires_at>?')
      .get(hash(token), this.now())
    if (!participant || participant.status === 'withdrawn') throw new HttpError(401, 'unauthorized')
    return participant
  }

  hasEvent(id, event) {
    return Boolean(this.db.prepare('SELECT 1 FROM events WHERE participant_id=? AND event_type=?').get(id, event))
  }

  view(participant) {
    const { participant_id: id, stage, condition } = participant
    const run = this.run(participant.run_id)
    return stageContent(JSON.parse(run.pack), stage, condition, run.consent_notice, {
      firstVisible: stage === 'chat_first_pending' && this.hasEvent(id, 'first_response_visible'),
      followupVisible: stage === 'chat_followup' && this.hasEvent(id, 'followup_visible')
    })
  }

  record(id, event, stage, time) {
    this.db.prepare('INSERT INTO events VALUES (?,?,?,?,?)').run(randomUUID(), id, event, stage, time)
  }

  change(token, action, values, key) {
    return transaction(this.db, () => {
      const withdrawalHash = action === 'withdraw' && validToken(token) ? hash(`${token}:${key}`) : null
      if (withdrawalHash && blank(values)) {
        const receipt = this.db.prepare('SELECT 1 FROM withdrawal_receipts WHERE confirmation_hash=? AND expires_at>?')
          .get(withdrawalHash, this.now())
        if (receipt) return { stage: 'withdrawn' }
      }
      const p = this.session(token)
      const id = p.participant_id
      const pack = JSON.parse(this.run(p.run_id).pack)
      const time = new Date(this.now()).toISOString()
      if (action === 'withdraw') {
        if (!blank(values)) throw new HttpError(422, 'invalid_answers')
        for (const table of ['events', 'receipts']) this.db.prepare(`DELETE FROM ${table} WHERE participant_id=?`).run(id)
        this.db.prepare(`UPDATE participants SET stage='withdrawn',status='withdrawn',condition=NULL,answers='{}',
          session_hash=NULL,session_expires_at=NULL,created_at=NULL,withdrawn_at=? WHERE participant_id=?`).run(time, id)
        this.db.prepare('DELETE FROM withdrawal_receipts WHERE expires_at<=?').run(this.now())
        this.db.prepare('INSERT INTO withdrawal_receipts VALUES (?,?)').run(withdrawalHash, this.now() + 10 * 60_000)
        return stageContent(pack, 'withdrawn')
      }
      const [from, next] = transitions[action]
      const hasPilotFeedback = this.mode === 'pilot' && Boolean(pack.pilot_feedback)
      if (action === 'pilot_feedback') {
        if (!hasPilotFeedback) throw new HttpError(409, 'wrong_stage')
        values = pilotAnswers(values)
      }
      const to = action === 'posttest' && hasPilotFeedback ? 'pilot_feedback' : next
      const questions = action === 'disclosure' ? [pack.disclosure] : pack[action]
      if (action !== 'pilot_feedback' && (Array.isArray(questions) ? !validAnswers(questions, values, pack.scales) : !blank(values))) {
        throw new HttpError(422, 'invalid_answers')
      }
      const digest = hash(JSON.stringify(Object.entries(values).sort(([a], [b]) => a.localeCompare(b))))
      const receipt = this.db.prepare('SELECT * FROM receipts WHERE participant_id=? AND action=?').get(id, action)
      const other = this.db.prepare('SELECT action FROM receipts WHERE participant_id=? AND request_key=?').get(id, key)
      if (other && other.action !== action) throw new HttpError(409, 'duplicate_key')
      if (receipt) {
        if (receipt.payload_digest !== digest) throw new HttpError(409, 'already_saved')
        return this.view(p)
      }
      if (p.stage !== from || (action === 'first_continue' && !this.hasEvent(id, 'first_response_visible')) ||
          (action === 'disclosure' && !this.hasEvent(id, 'followup_visible'))) throw new HttpError(409, 'wrong_stage')
      const answers = JSON.stringify({ ...JSON.parse(p.answers), ...values })
      const condition = action === 'pretest' ? this.assign() : p.condition
      const status = to === 'completed' ? 'completed' : 'in_progress'
      this.db.prepare('UPDATE participants SET stage=?,status=?,condition=?,answers=? WHERE participant_id=?')
        .run(to, status, condition, answers, id)
      for (const event of eventsFor[action]) this.record(id, event, to, time)
      this.db.prepare('INSERT INTO receipts VALUES (?,?,?,?)').run(id, action, key, digest)
      return this.view(this.participant(id))
    })
  }
}
