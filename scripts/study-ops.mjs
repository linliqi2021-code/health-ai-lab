import { readFileSync } from 'node:fs'
import { loadConfig, modes, uuidPattern, versionPattern } from '../server/config.mjs'
import { databasePaths, StudyStore, validParticipantInformation } from '../server/storage.mjs'
import { choices, streamPresentation } from '../web/flow.mjs'

function loadRun(path, mode) {
  const settings = JSON.parse(readFileSync(path, 'utf8'))
  if (!['stimulus_file', 'consent_version', 'consent_notice', 'approval_ref', 'withdrawal_policy', 'target']
    .every(field => Object.hasOwn(settings, field))) throw new Error('Run configuration is incomplete')
  const pack = JSON.parse(readFileSync(settings.stimulus_file, 'utf8'))
  const legacy = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.json', import.meta.url), 'utf8'))
  const current = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.v1.1.json', import.meta.url), 'utf8'))
  const latest = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.v1.3.json', import.meta.url), 'utf8'))
  const previous = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.v1.2.json', import.meta.url), 'utf8'))
  const revised = Object.hasOwn(pack, 'scenario_prompt') || Object.hasOwn(pack, 'pilot_feedback') ||
    pack.posttest?.some?.(question => question.id === 'scenario_identification')
  const candidate = revised ? current : legacy
  if (pack.locale !== 'ko-KR' || !versionPattern.test(pack.stimulus_version) ||
      !versionPattern.test(pack.questionnaire_version) || !versionPattern.test(settings.consent_version) ||
      typeof settings.consent_notice !== 'string' || settings.consent_notice.trim().length === 0 ||
      typeof settings.approval_ref !== 'string' || settings.approval_ref.trim().length === 0 ||
      settings.withdrawal_policy !== 'erase-keep-enrollment-marker' ||
      !Number.isSafeInteger(settings.target) || settings.target < 1 ||
      !['development_only', 'approved'].includes(pack.release_status)) throw new Error('Invalid run configuration')
  if (pack.presentation_version !== undefined && pack.presentation_version !== streamPresentation) {
    throw new Error('Unsupported presentation version')
  }
  if (pack.release_status === 'approved' && (
    [legacy, current, previous, latest].some(template => template.stimulus_version === pack.stimulus_version ||
      template.questionnaire_version === pack.questionnaire_version) ||
    [candidate.notice, pack.notice].includes(settings.consent_notice) ||
    /candidate|example|placeholder/i.test(settings.consent_version)
  )) throw new Error('Recruitment requires researcher-approved versioned materials and consent')
  if (settings.participant_information !== undefined) {
    if (!validParticipantInformation(settings.participant_information)) throw new Error('Incomplete participant information')
    const { estimated_duration, contact, retention, data_use } = settings.participant_information
    pack.participant_information = { estimated_duration, contact, retention, data_use }
  }
  if ((mode === 'main' || pack.pilot_feedback?.purpose_question) && pack.release_status === 'approved' &&
      !validParticipantInformation(pack.participant_information)) {
    throw new Error('Approved registration requires participant information')
  }
  if (revised && (typeof pack.scenario_prompt !== 'string' || !pack.scenario_prompt.trim() ||
      (mode === 'pilot' && !pack.pilot_feedback))) throw new Error('Incomplete v1.1 study materials')
  if (pack.pilot_feedback && ['title', 'question', 'note'].some(key =>
    typeof pack.pilot_feedback[key] !== 'string' || !pack.pilot_feedback[key].trim())) {
    throw new Error('Incomplete pilot feedback materials')
  }
  if (pack.pilot_feedback && Object.hasOwn(pack.pilot_feedback, 'purpose_question') &&
      (typeof pack.pilot_feedback.purpose_question !== 'string' || !pack.pilot_feedback.purpose_question.trim())) {
    throw new Error('Incomplete pilot purpose question')
  }
  for (const group of ['screening', 'pretest', 'prs', 'posttest']) {
    if (!Array.isArray(pack[group]) || pack[group].length !== candidate[group].length) throw new Error(`Unexpected item count in ${group}`)
    pack[group].forEach((question, index) => {
      const base = candidate[group][index]
      if (question.id !== base.id || question.required !== true || typeof question.text !== 'string' ||
          question.type !== base.type || (base.type === 'integer'
            ? question.min !== base.min || (pack.presentation_version === streamPresentation && question.max !== 120)
            : JSON.stringify(choices(question, pack.scales).map(([key]) => key)) !==
                JSON.stringify(choices(base, candidate.scales).map(([key]) => key)))) {
        throw new Error(`Question identifiers, sequence and scoring must match the data contract in ${group}`)
      }
    })
  }
  const answers = candidate.disclosure
  if (pack.disclosure.id !== answers.id ||
      JSON.stringify(choices(pack.disclosure, pack.scales).map(([key]) => key)) !==
      JSON.stringify(choices(answers, candidate.scales).map(([key]) => key))) throw new Error('Invalid disclosure scoring')
  return { pack, settings }
}

try {
  const [command, mode, argument, confirmation, ...extra] = process.argv.slice(2)
  if (!modes.includes(mode) || !argument || extra.length || !['register', 'open', 'close'].includes(command)) {
    throw new Error('Usage: study-ops.mjs register <pilot|main> <config.json> | close <mode> <run-id> | open <mode> <run-id> --confirm-approved')
  }
  const config = loadConfig()
  const paths = databasePaths(config.dataDir)
  const store = new StudyStore(paths[mode], mode, config.sessionKey)
  try {
    if (command === 'register' && !confirmation) {
      const { pack, settings } = loadRun(argument, mode)
      console.log(`Run ID ${store.register(pack, settings)} · registration closed for new runs`)
    } else if (command === 'open' && confirmation === '--confirm-approved' && uuidPattern.test(argument)) {
      if (!config.allowEnrollment) throw new Error('HTTPS and STUDY_ALLOW_ENROLLMENT=true are required to open recruitment')
      store.setOpen(argument, true)
      console.log(`Recruitment open for ${mode}`)
    } else if (command === 'close' && !confirmation && uuidPattern.test(argument)) {
      store.setOpen(argument, false)
      console.log(`Recruitment closed for ${mode}`)
    } else throw new Error('Invalid command arguments')
  } finally {
    store.db.close()
  }
} catch (error) {
  console.error(`Study operation failed: ${error.message}`)
  process.exitCode = 1
}
