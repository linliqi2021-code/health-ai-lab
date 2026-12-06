import { readFileSync } from 'node:fs'

export const participantColumns = readFileSync(new URL('../materials/participants_template.csv', import.meta.url), 'utf8').trim().split(',')
export const eventColumns = [
  'event_id', 'participant_id', 'study_mode', 'stimulus_version', 'event_type', 'stage',
  'server_received_at', 'client_elapsed_ms'
]
const times = {
  pretest_submitted: 'pretest_submitted_at', condition_assigned: 'assigned_at',
  first_question_sent: 'first_question_sent_at', first_response_started: 'first_response_started_at',
  first_response_visible: 'first_response_finished_at', prs_submitted: 'prs_submitted_at',
  followup_sent: 'followup_sent_at', followup_visible: 'followup_visible_at',
  disclosure_submitted: 'disclosure_submitted_at'
}
const privacy = ['privacy_1', 'privacy_2', 'privacy_3']
const prs = Array.from({ length: 6 }, (_, index) => `prs_${index + 1}`)
const mean = (answers, keys) => keys.every(key => Number.isInteger(answers[key]))
  ? keys.reduce((sum, key) => sum + answers[key], 0) / keys.length
  : null

function participants(store, version, status = '') {
  return store.db.prepare(`SELECT p.*, r.stimulus_version,r.questionnaire_version,r.presentation_version,r.consent_version,
    json_extract(r.pack, '$.locale') AS language
    FROM participants p JOIN runs r USING(run_id)
    WHERE (?='' OR r.stimulus_version=?) AND (?='' OR p.status=?) ORDER BY p.created_at,p.participant_id`)
    .all(version, version, status, status)
}

export function summary(store, version, status) {
  const all = participants(store, version)
  const groups = {
    assigned: all.filter(row => row.condition !== null).length,
    A: all.filter(row => row.condition === 'A').length,
    B: all.filter(row => row.condition === 'B').length,
    completed: all.filter(row => row.status === 'completed').length,
    in_progress: all.filter(row => row.status === 'in_progress').length,
    withdrawn: all.filter(row => row.status === 'withdrawn').length
  }
  const runs = store.db.prepare(`SELECT run_id,stimulus_version,questionnaire_version,presentation_version,consent_version,
    target,is_open FROM runs ORDER BY is_open DESC,stimulus_version`).all()
  const completedByCondition = Object.fromEntries(['A', 'B'].map(condition => [
    condition, all.filter(row => row.condition === condition && row.status === 'completed').length
  ]))
  return { groups, completedByCondition, runs, rows: all.filter(row => !status || status === row.status).map(row => ({
    participant_id: row.participant_id, status: row.status, stage: row.stage, condition: row.condition,
    stimulus_version: row.stimulus_version, questionnaire_version: row.questionnaire_version,
    presentation_version: row.presentation_version, consent_version: row.consent_version,
    created_at: row.created_at, withdrawn_at: row.withdrawn_at,
    disclosure_choice: JSON.parse(row.answers).disclosure_choice ?? null,
    completed_at: store.db.prepare(`SELECT server_received_at FROM events WHERE participant_id=?
      AND stage='completed' AND event_type IN ('posttest_submitted','pilot_feedback_submitted')`)
      .get(row.participant_id)?.server_received_at ?? null
  })) }
}

export function exportRows(store, version, eventLog) {
  const selected = participants(store, version).filter(row => row.status !== 'withdrawn')
  const events = store.db.prepare(`SELECT event_id,event_type,stage,server_received_at FROM events WHERE participant_id=?
    ORDER BY server_received_at,rowid`)
  if (eventLog) return selected.flatMap(row => events.all(row.participant_id).map(event => ({
    ...event, participant_id: row.participant_id, study_mode: store.mode, stimulus_version: row.stimulus_version
  })))
  return selected.map(row => {
    const answers = JSON.parse(row.answers)
    const timestamps = {}
    for (const event of events.all(row.participant_id)) {
      if (Object.hasOwn(times, event.event_type)) timestamps[times[event.event_type]] = event.server_received_at
      if (event.stage === 'completed' && ['posttest_submitted', 'pilot_feedback_submitted'].includes(event.event_type)) {
        timestamps.completed_at = event.server_received_at
      }
    }
    const latency = Date.parse(timestamps.disclosure_submitted_at) - Date.parse(timestamps.followup_visible_at)
    return {
      ...row, ...answers, ...timestamps, study_mode: store.mode,
      pilot_disclosure_reason: store.mode === 'pilot' ? answers.pilot_disclosure_reason : null,
      pilot_purpose_guess: store.mode === 'pilot' ? answers.pilot_purpose_guess : null,
      consent: 1, age_eligible: 1, ai_experience_eligible: 1, korean_eligible: 1,
      privacy_mean: mean(answers, privacy), prs_mean: mean(answers, prs),
      prs_understanding_mean: mean(answers, prs.slice(0, 2)),
      prs_validation_mean: mean(answers, prs.slice(2, 4)),
      prs_caring_mean: mean(answers, prs.slice(4, 6)),
      disclosure_latency_ms: latency >= 0 ? latency : null
    }
  })
}

function cell(value) {
  if (value == null) return ''
  const text = String(value)
  const safe = typeof value === 'string' && /^\s*[=+@\-\t\r\n]/.test(text) ? `'${text}` : text
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function csv(columns, rows) {
  return '\ufeff' + [columns.join(','), ...rows.map(row => columns.map(column => cell(row[column])).join(','))].join('\r\n') + '\r\n'
}
