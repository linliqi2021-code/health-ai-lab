export const stages = [
  'screening', 'pretest', 'scenario', 'chat_first_ready', 'chat_first_pending',
  'prs', 'chat_followup', 'posttest', 'pilot_feedback', 'completed'
]

export const pilotFeedbackLimit = 500

export const transitions = {
  pretest: ['pretest', 'scenario'],
  scenario: ['scenario', 'chat_first_ready'],
  first: ['chat_first_ready', 'chat_first_pending'],
  first_visible: ['chat_first_pending', 'chat_first_pending'],
  first_continue: ['chat_first_pending', 'prs'],
  prs: ['prs', 'chat_followup'],
  followup_visible: ['chat_followup', 'chat_followup'],
  disclosure: ['chat_followup', 'posttest'],
  posttest: ['posttest', 'completed'],
  pilot_feedback: ['pilot_feedback', 'completed']
}

export function choices(question, scales) {
  if (question.options) {
    const keys = Object.keys(question.options)
    if (keys.length === 2 && keys.includes('0') && keys.includes('1')) keys.reverse()
    return keys.map(key => [question.id === 'gender' ? key : Number(key), question.options[key]])
  }
  const scale = scales[question.scale]
  if (!scale.labels) return Object.entries(scale).map(([value, label]) => [Number(value), label])
  return Array.from({ length: scale.max - scale.min + 1 }, (_, index) => {
    const value = scale.min + index
    return [value, scale.labels[value] ?? '']
  })
}

export function validAnswers(questions, values, scales) {
  if (!values || Object.getPrototypeOf(values) !== Object.prototype) return false
  if (Object.keys(values).length !== questions.length) return false
  return questions.every(question => {
    if (!Object.hasOwn(values, question.id)) return false
    const value = values[question.id]
    if (question.type === 'integer') return Number.isSafeInteger(value) && value >= question.min
    return choices(question, scales).some(([option]) => value === option)
  })
}

export function firstReply(pack, condition) {
  return [pack.first_reply_opening[condition], ...pack.shared_medical_paragraphs]
}

export function screenOutcome(values) {
  if (values.consent === 0) return 'declined'
  return Object.values(values).every(value => value === 1) ? 'pretest' : 'ineligible'
}

export function stageContent(pack, stage, condition, consentNotice = pack.notice, presentation = {}) {
  const content = { brand: pack.brand, title: pack.title, ui: pack.ui, stage }
  if (stage === 'screening') return { ...content, notice: consentNotice, questions: pack.screening }
  if (stage === 'pretest') return {
    ...content, intro: pack.pretest_intro, descriptions: pack.orientation_description,
    questions: pack.pretest, scales: { orientation7: pack.scales.orientation7, agreement7: pack.scales.agreement7 }
  }
  if (stage === 'scenario') return { ...content, scenarioPrompt: pack.scenario_prompt, scenario: pack.scenario, report: pack.report }
  if (stage === 'chat_first_ready') return { ...content, report: pack.report, user: pack.first_user_message }
  if (stage === 'chat_first_pending' || stage === 'chat_followup') {
    Object.assign(content, {
      report: pack.report, user: pack.first_user_message, reply: firstReply(pack, condition),
      replyReady: Boolean(presentation.firstVisible)
    })
  }
  if (stage === 'prs') Object.assign(content, {
    intro: pack.prs_intro, questions: pack.prs, scales: { agreement7: pack.scales.agreement7 }
  })
  if (stage === 'chat_followup') Object.assign(content, {
    followup: pack.followup, hint: pack.disclosure_hint, questions: [pack.disclosure],
    visible: Boolean(presentation.followupVisible)
  })
  if (stage === 'posttest') Object.assign(content, {
    questions: pack.posttest, scales: {
      agreement7: pack.scales.agreement7, empathy11: pack.scales.empathy11,
      realism5: pack.scales.realism5, sensitivity5: pack.scales.sensitivity5,
      scenario_agreement7: pack.scales.scenario_agreement7
    }
  })
  if (stage === 'pilot_feedback') content.feedback = pack.pilot_feedback
  if (stage === 'completed') content.debrief = pack.debrief
  return content
}
