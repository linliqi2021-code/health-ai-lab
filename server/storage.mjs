import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pilotFeedbackFields, pilotFeedbackLimit, screenOutcome, stageContent, streamPresentation, transitions, validAnswers, validScreening } from '../web/flow.mjs'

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
  first_display_started: ['first_display_started'], followup_display_started: ['followup_display_started'],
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

function pilotAnswers(values, feedback) {
  const clean = {}
  for (const [name, value] of Object.entries(values)) {
    if (!Object.hasOwn(pilotFeedbackFields, name) || !feedback[pilotFeedbackFields[name]] ||
        typeof value !== 'string' || value.length > pilotFeedbackLimit ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(value)) {
      throw new HttpError(422, 'invalid_answers')
    }
    if (value.trim()) clean[name] = value.trim()
  }
  return clean
}

const informationLabels = {
  estimated_duration: '예상 참여 시간',
  contact: '연구자 연락처',
  retention: '자료 보관 기간 및 파기',
  data_use: '자료 이용 및 개인정보 보호'
}

export function validParticipantInformation(info) {
  return info && Object.keys(informationLabels).every(key => typeof info[key] === 'string' && info[key].trim() &&
    !/\b(?:tbd|todo|placeholder)\b|미정|확인 예정|待确认/iu.test(info[key]))
}

export function participantStage(pack, ...args) {
  const view = stageContent(pack, ...args)
  const { demo_label, ...ui } = view.ui
  return { ...view, ui }
}

function consentNotice(run, pack) {
  const info = pack.participant_information
  if (!validParticipantInformation(info)) return run.consent_notice
  return [
    run.consent_notice,
    ...(pack.presentation_version === streamPresentation ? pack.notice.split('\n\n').slice(-2) : []),
    '품질 확인을 위해 설문 응답, 정보 제공 선택 및 진행에 필요한 상호작용 기록을 수집합니다. 참여는 자발적이며 언제든지 중단할 수 있습니다. 가상의 건강 상담은 실제 의료 진단이나 치료를 제공하지 않습니다.',
    ...Object.entries(informationLabels).map(([field, label]) => `${label}: ${info[field]}`)
  ].join('\n\n')
}

export class StudyStore {
  constructor(file, mode, sessionKey, { now = Date.now, assign = () => randomInt(2) ? 'B' : 'A' } = {}) {
    this.db = database(file, ['./001-study.sql', './002-study.sql', './003-study.sql'])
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
    const presentation = pack.presentation_version ?? presentationVersion
    return transaction(this.db, () => {
      const versions = [pack.stimulus_version, pack.questionnaire_version, presentation, consent_version]
      const existing = this.db.prepare('SELECT * FROM runs WHERE stimulus_version=?').get(pack.stimulus_version)
      const material = JSON.stringify(pack)
      if (existing) {
        if (existing.pack !== material || existing.questionnaire_version !== pack.questionnaire_version ||
            existing.presentation_version !== presentation || existing.consent_version !== consent_version ||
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
    const pack = JSON.parse(run.pack)
    if (open && (pack.release_status !== 'approved' || !run.approval_ref || !run.consent_notice ||
        (pack.pilot_feedback?.purpose_question && !validParticipantInformation(pack.participant_information)))) {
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
    return participantStage(pack, 'screening', null, consentNotice(run, pack))
  }

  sharedRun() {
    if (this.mode !== 'main') return null
    const run = this.db.prepare('SELECT * FROM runs WHERE is_open=1').get()
    if (!run) return null
    const pack = JSON.parse(run.pack)
    return pack.release_status === 'approved' && run.approval_ref && run.consent_notice &&
      validParticipantInformation(pack.participant_information) ? { run, pack } : null
  }

  sharedScreening(browser) {
    const shared = this.sharedRun()
    if (!shared || !validToken(browser)) throw new HttpError(403, 'closed')
    return participantStage(shared.pack, 'screening', null, consentNotice(shared.run, shared.pack))
  }

  start(token, values, sharedBrowser = null) {
    return transaction(this.db, () => {
      const shared = sharedBrowser && this.sharedRun()
      if (sharedBrowser && (!shared || !validToken(sharedBrowser))) throw new HttpError(403, 'closed')
      const { invite, run, pack } = shared || this.eligibleRun(token)
      if (!validScreening(pack.screening, values, pack.scales)) throw new HttpError(422, 'invalid_answers')
      const outcome = screenOutcome(values)
      if (outcome !== 'pretest') return { view: participantStage(pack, outcome) }
      if (shared) {
        token = createHmac('sha256', this.sessionKey).update(`shared:${run.run_id}:${sharedBrowser}`).digest('base64url')
        this.db.prepare(`INSERT OR IGNORE INTO invites (invite_hash,run_id,expires_at)
          VALUES (?,?,?)`).run(hash(token), run.run_id, this.now() + 7 * day)
      }
      const entry = shared ? this.eligibleRun(token).invite : invite
      const session = createHmac('sha256', this.sessionKey).update(`study:${this.mode}:${token}`).digest('base64url')
      let participant = entry.participant_id && this.participant(entry.participant_id)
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
      this.db.prepare('UPDATE invites SET participant_id=? WHERE invite_hash=?').run(id, entry.invite_hash)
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
    return participantStage(JSON.parse(run.pack), stage, condition, run.consent_notice, {
      firstVisible: stage === 'chat_first_pending' && this.hasEvent(id, 'first_response_visible'),
      followupVisible: stage === 'chat_followup' && this.hasEvent(id, 'followup_visible'),
      firstDisplayStarted: stage === 'chat_first_pending' && this.hasEvent(id, 'first_display_started'),
      followupDisplayStarted: stage === 'chat_followup' && this.hasEvent(id, 'followup_display_started')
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
      const stream = pack.presentation_version === streamPresentation
      const time = new Date(this.now()).toISOString()
      if (action === 'withdraw') {
        if (!blank(values)) throw new HttpError(422, 'invalid_answers')
        for (const table of ['events', 'receipts']) this.db.prepare(`DELETE FROM ${table} WHERE participant_id=?`).run(id)
        this.db.prepare(`UPDATE participants SET stage='withdrawn',status='withdrawn',condition=NULL,answers='{}',
          session_hash=NULL,session_expires_at=NULL,created_at=NULL,withdrawn_at=? WHERE participant_id=?`).run(time, id)
        this.db.prepare('DELETE FROM withdrawal_receipts WHERE expires_at<=?').run(this.now())
        this.db.prepare('INSERT INTO withdrawal_receipts VALUES (?,?)').run(withdrawalHash, this.now() + 10 * 60_000)
        return participantStage(pack, 'withdrawn')
      }
      const [from, next] = transitions[action]
      const hasPilotFeedback = this.mode === 'pilot' && Boolean(pack.pilot_feedback)
      if (action === 'pilot_feedback') {
        if (!hasPilotFeedback) throw new HttpError(409, 'wrong_stage')
        values = pilotAnswers(values, pack.pilot_feedback)
      }
      const to = action === 'posttest' && hasPilotFeedback ? 'pilot_feedback' : next
      const questions = action === 'disclosure' ? [pack.disclosure] : pack[action]
      const valid = stream && action === 'scenario'
        ? values?.scenario_confirmed === true && Object.keys(values).length === 1
        : Array.isArray(questions) ? validAnswers(questions, values, pack.scales) : blank(values)
      if (action !== 'pilot_feedback' && !valid) {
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
      if ((!stream && action.endsWith('_display_started')) ||
          (stream && action === 'first_visible' && !this.hasEvent(id, 'first_display_started')) ||
          (stream && action === 'followup_visible' && !this.hasEvent(id, 'followup_display_started'))) {
        throw new HttpError(409, 'wrong_stage')
      }
      const answers = action === 'scenario' ? p.answers : JSON.stringify({ ...JSON.parse(p.answers), ...values })
      const condition = action === 'pretest' ? this.assign() : p.condition
      const status = to === 'completed' ? 'completed' : 'in_progress'
      this.db.prepare('UPDATE participants SET stage=?,status=?,condition=?,answers=? WHERE participant_id=?')
        .run(to, status, condition, answers, id)
      for (const event of eventsFor[action]) this.record(id, event, to, time)
      if (stream && action === 'first_continue') this.record(id, 'first_continued', to, time)
      this.db.prepare('INSERT INTO receipts VALUES (?,?,?,?)').run(id, action, key, digest)
      return this.view(this.participant(id))
    })
  }
}
