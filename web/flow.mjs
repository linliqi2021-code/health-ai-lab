export const stages = [
  'screening', 'pretest', 'scenario', 'chat_first_ready', 'chat_first_pending',
  'prs', 'chat_followup', 'posttest', 'pilot_feedback', 'completed'
]

export const pilotFeedbackLimit = 500
export const streamPresentation = 'stream-v1'
export const pilotFeedbackFields = {
  pilot_disclosure_reason: 'question',
  pilot_purpose_guess: 'purpose_question'
}

export const participantCopy = {
  ko: {
    title: 'AI 건강정보 상담 경험 연구',
    introduction: '본 연구에 참여해 주셔서 감사합니다. AI를 이용한 건강정보 상담을 경험하고, 상호작용 과정에서 느낀 점을 바탕으로 관련 질문에 응답해 주세요.',
    action: '연구 참여하기',
    voluntary: '연구 참여는 자발적이며 실제 개인 건강정보를 제공할 필요는 없습니다.',
    previewNotice: '참여자 화면 체험입니다. 응답은 저장되지 않으며 실제 연구에 사용되지 않습니다.'
  },
  zh: {
    title: 'AI 健康信息咨询体验研究',
    introduction: '欢迎参加本次研究。您将体验一次 AI 健康信息咨询，并根据互动过程中的感受回答相关问题。',
    action: '开始参与',
    voluntary: '参与完全自愿，无需提供真实的个人健康信息。',
    previewNotice: '这里可以体验参与者流程。答案不会保存，也不会用于正式研究。'
  }
}

export const transitions = {
  pretest: ['pretest', 'scenario'],
  scenario: ['scenario', 'chat_first_ready'],
  first: ['chat_first_ready', 'chat_first_pending'],
  first_display_started: ['chat_first_pending', 'chat_first_pending'],
  first_visible: ['chat_first_pending', 'chat_first_pending'],
  first_continue: ['chat_first_pending', 'prs'],
  prs: ['prs', 'chat_followup'],
  followup_display_started: ['chat_followup', 'chat_followup'],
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
    if (question.type === 'integer') return Number.isSafeInteger(value) && value >= question.min && value <= (question.max ?? Infinity)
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

export function validScreening(questions, values, scales) {
  return values?.consent === 0 && Object.keys(values).length === 1 || validAnswers(questions, values, scales)
}

export function stageContent(pack, stage, condition, consentNotice = pack.notice, presentation = {}) {
  const content = { brand: pack.brand, title: pack.title, ui: pack.ui, stage, stream: pack.presentation_version === streamPresentation }
  if (stage === 'screening') return { ...content, notice: consentNotice, questions: pack.screening }
  if (stage === 'pretest') return {
    ...content, intro: pack.pretest_intro, descriptions: pack.orientation_description,
    questions: pack.pretest, scales: { orientation7: pack.scales.orientation7, agreement7: pack.scales.agreement7 }
  }
  if (stage === 'scenario') return { ...content, scenarioPrompt: pack.scenario_prompt, scenario: pack.scenario, report: pack.report }
  if (stage.startsWith('chat_')) Object.assign(content, {
    report: pack.report, user: pack.first_user_message, scenario: pack.scenario
  })
  if (stage === 'chat_first_pending' || stage === 'chat_followup') {
    Object.assign(content, {
      reply: firstReply(pack, condition), replyReady: Boolean(presentation.firstVisible),
      displayStarted: Boolean(presentation.firstDisplayStarted)
    })
  }
  if (stage === 'prs') Object.assign(content, {
    intro: pack.prs_intro, questions: pack.prs, scales: { agreement7: pack.scales.agreement7 }
  })
  if (stage === 'chat_followup') Object.assign(content, {
    followup: pack.followup, hint: pack.disclosure_hint, questions: [pack.disclosure],
    visible: Boolean(presentation.followupVisible), displayStarted: Boolean(presentation.followupDisplayStarted)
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
