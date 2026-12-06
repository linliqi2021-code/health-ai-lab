import { choices, pilotFeedbackFields, pilotFeedbackLimit, validAnswers } from './flow.mjs'

export const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char])
const e = escapeHtml
const paragraphs = value => (Array.isArray(value) ? value : value.split('\n\n')).map(text => `<p>${e(text)}</p>`).join('')
const mark = '<span class="mark small" aria-hidden="true"></span>'
const koreanChrome = {
  stages: {
    screening: '연구 안내 및 참여 조건', pretest: '사전 설문', scenario: '가상 환자 상황',
    chat_first_ready: 'AI 상담', chat_first_pending: 'AI 상담', prs: '대화 경험 설문',
    chat_followup: '추가 질문', posttest: '마무리 설문', completed: '연구 종료',
    declined: '참여 안내', ineligible: '참여 안내', withdrawn: '참여가 중단되었습니다.',
    closed: '참여 안내', invalid_invite: '참여 안내'
  },
  reportColumns: ['검사 항목', '결과', '참고 범위', '판정'],
  approach: '방식',
  outgoing: '보낼 메시지',
  conversation: '채팅 기록',
  conditions: '시연 조건',
  condition: '조건',
  reset: '초기화',
  progress: '진행 단계',
  ageCheck: '입력하신 연령을 다시 확인해 주세요.'
}
const progress = {
  screening: 0, pretest: 1, scenario: 2, chat_first_ready: 3, chat_first_pending: 3,
  prs: 4, chat_followup: 5, posttest: 6, pilot_feedback: 6, completed: 7
}
const button = (label, action, kind = 'primary', disabled = false) =>
  `<button type="button" class="button ${kind}" data-action="${action}" ${disabled ? 'disabled' : ''}>${e(label)}</button>`
const submit = (label, disabled = false) => `<div class="actions"><button type="submit" class="button primary" ${disabled ? 'disabled' : ''}>${e(label)}</button></div>`
const heading = label => `<h1 tabindex="-1">${e(label)}</h1>`

function reportSheet(report, chrome, opened = false) {
  return `<details class="report" ${opened ? 'open' : ''}>
    <summary><span class="doc-icon" aria-hidden="true"></span><span><strong>${e(report.title)}</strong>
    <small>${e(report.subtitle)}</small></span></summary>
    <div class="report-inner">
      <table><caption class="sr-only">${e(report.title)}</caption>
        <thead><tr>${chrome.reportColumns.map(column => `<th scope="col">${e(column)}</th>`).join('')}</tr></thead>
        <tbody>${report.rows.map(row => `<tr><th scope="row">${e(row.name)}</th>
          <td>${e(row.value)} <small>${e(row.unit)}</small></td><td>${e(row.reference)}</td><td>${e(row.flag)}</td></tr>`).join('')}</tbody>
      </table><p class="muted">${e(report.disclaimer)}</p>
    </div></details>`
}

function questionMarkup(question, chrome, scales, descriptions) {
  const id = e(question.id)
  if (question.type === 'integer') return `<div class="question">
    <label for="age">${e(question.text)}</label>
    <input id="age" name="age" type="number" inputmode="numeric" min="${question.min}" step="1" required aria-describedby="age-check">
    <small class="age-check" id="age-check" aria-live="polite"></small>
  </div>`
  const layout = question.scale ? 'scale' : question.id === 'disclosure_choice' ? 'disclosure' : 'options'
  const opts = choices(question, scales).map(([value, text], index) =>
    `<label class="choice"><input type="radio" name="${id}" value="${e(value)}" ${index === 0 ? 'required' : ''}>
      ${question.scale ? `<span class="scale-value">${e(value)}</span>` : ''}
      ${text ? `<span>${e(text)}</span>` : ''}</label>`).join('')
  const definitions = question.id === 'orientation' && descriptions
    ? `<dl class="definitions">${Object.entries(descriptions).map(([key, description]) =>
      `<div><dt>${e(chrome.approach)} ${e(key)}</dt><dd>${e(description)}</dd></div>`).join('')}</dl>`
    : ''
  return `<fieldset class="question"><legend>${e(question.text)}</legend>${definitions}<div class="${layout}">${opts}</div></fieldset>`
}

function questionnaire(view, chrome, action, label) {
  return `<form data-form="${action}">${view.questions.map(question => questionMarkup(question, chrome, view.scales, view.descriptions)).join('')}${submit(label)}</form>`
}

function chat(view, chrome) {
  const { ui, stage } = view
  const ready = stage === 'chat_first_ready'
  const followup = stage === 'chat_followup'
  const reply = ready ? '' : `<article class="chat-ai"><header>${mark}<strong>Health AI</strong></header>
    <div class="ai-text">${paragraphs(view.reply)}</div></article>`
  const history = ready ? '' : `<div class="self-message"><div class="bubble">
    ${reportSheet(view.report, chrome)}<p>${e(view.user)}</p></div></div>${reply}`
  const composer = ready ? `<section class="composer" aria-label="${e(chrome.outgoing)}">
    ${reportSheet(view.report, chrome)}<p>${e(view.user)}</p><div class="actions">${button(ui.send, 'first')}</div></section>` : ''
  const next = stage === 'chat_first_pending' && view.replyReady
    ? `<div class="actions">${button(ui.next, 'first_continue')}</div>` : ''
  const second = !followup ? '' : `<article class="chat-ai followup"><header>${mark}<strong>Health AI</strong></header>
    <div class="ai-text">${paragraphs(view.followup)}</div></article>
    <section class="composer second"><div class="muted disclosure-instructions">${paragraphs(view.hint)}</div><form data-form="disclosure">
      ${questionMarkup(view.questions[0], chrome)}${submit(ui.send, true)}</form></section>`
  return `<div class="chat-title">${mark}${heading('Health AI')}${followup ? `<span class="muted">${e(chrome.stages.chat_followup)}</span>` : ''}</div>
    <div class="conversation" aria-label="${e(chrome.conversation)}">${history}${second}</div>${composer}${next}`
}

function stageMarkup(view, chrome) {
  const { stage, ui } = view
  if (stage === 'entry') {
    const { title, introduction, voluntary, action } = view.entry
    return `<section class="terminal">${heading(title)}<p>${e(introduction)}</p><p>${e(voluntary)}</p>
      <div class="actions">${button(action, 'enter')}</div></section>`
  }
  if (stage.startsWith('chat_')) return chat(view, chrome)
  const title = heading(view.feedback?.title ?? chrome.stages[stage])
  if (stage === 'screening') return `${title}<section class="notice">${paragraphs(view.notice)}</section>${questionnaire(view, chrome, 'start', ui.start)}`
  if (stage === 'pretest' || stage === 'prs' || stage === 'posttest') {
    const intro = view.intro ? `<p class="intro">${e(view.intro)}</p>` : ''
    return `${title}${intro}${questionnaire(view, chrome, stage, stage === 'posttest' ? ui.submit : ui.next)}`
  }
  if (stage === 'scenario') return `${title}${view.scenarioPrompt ? `<div class="notice scenario-prompt">${paragraphs(view.scenarioPrompt)}</div>` : ''}
    <div class="notice">${paragraphs(view.scenario)}</div>
    ${reportSheet(view.report, chrome, true)}<div class="actions">${button(ui.start_chat, 'scenario')}</div>`
  if (stage === 'pilot_feedback') {
    const questions = Object.entries(pilotFeedbackFields).filter(([, key]) => view.feedback[key])
    return `${title}<p class="muted" id="pilot-note">${e(view.feedback.note)}</p>
      <form data-form="pilot_feedback">${questions.map(([name, key]) => `<div class="question">
        <label for="${name}">${e(view.feedback[key])}</label>
        <textarea id="${name}" name="${name}" maxlength="${pilotFeedbackLimit}" rows="4" aria-describedby="pilot-note" autocomplete="off"></textarea>
      </div>`).join('')}${submit(ui.next)}</form>`
  }
  if (stage === 'completed') return `<section class="terminal completed">${mark}${heading(ui.complete)}${paragraphs(view.debrief)}</section>`
  return `<section class="terminal">${title}${ui[stage] ? `<p>${e(ui[stage])}</p>` : ''}</section>`
}

function formAnswers(form, questions) {
  const data = new FormData(form)
  return Object.fromEntries(questions.filter(question => data.has(question.id)).map(question => {
    const value = data.get(question.id)
    return [question.id, question.id === 'gender' || value === '' ? value : Number(value)]
  }))
}

export function mountStudy(root, adapter) {
  let view = adapter.initial
  let chrome = adapter.chrome ?? koreanChrome
  let condition = adapter.condition
  let busy = false
  let failure
  let revision = 0
  let statusKey
  const status = key => {
    statusKey = key
    const region = root.querySelector('#status')
    const retry = key === 'save_error'
    region.innerHTML = `<span>${e(view.ui[key] ?? '')}</span>${retry ? button(view.ui.retry, 'retry', 'secondary') : ''}`
    region.classList.toggle('error', retry)
  }

  function render(focus = false) {
    const { ui, stage } = view
    const step = progress[stage]
    const demoTools = condition ? `<aside class="demo-strip"><div class="demo-inner">
      <span>${e(ui.demo_label)}</span><div class="demo-options"><div class="demo-controls" aria-label="${e(chrome.conditions)}">
      <button type="button" data-action="condition-A" aria-pressed="${condition === 'A'}">${e(chrome.condition)} A</button>
      <button type="button" data-action="condition-B" aria-pressed="${condition === 'B'}">${e(chrome.condition)} B</button>
      <button type="button" data-action="reset">${e(chrome.reset)}</button></div>
      ${adapter.languageButtons?.() ?? ''}${adapter.previewControls?.() ?? ''}</div></div></aside>` : ''
    const withdraw = step !== undefined ? button(ui.withdraw, 'withdraw_confirm', 'text') : ''
    root.innerHTML = `<header class="topbar"><div class="brand">${mark}${e(view.brand)}</div>${withdraw}</header>
      ${demoTools}<main class="study-shell" data-stage="${stage}" id="content">
      ${adapter.previewNotice ? `<p class="muted preview-disclaimer">${e(adapter.previewNotice)}</p>` : ''}
      ${step === undefined ? '' : `<div class="progress" aria-label="${e(chrome.progress)} ${step + 1}/8">
        <div class="progress-label"><span>${e(view.title)}</span><span>${step + 1} / 8</span></div>
        <div class="progress-track" aria-hidden="true">${Array.from({ length: 8 }, (_, index) => `<span class="${index <= step ? 'filled' : ''}"></span>`).join('')}</div></div>`}
      ${stageMarkup(view, chrome)}<div id="status" class="status" role="status" aria-live="polite"></div>
      </main><footer class="site-footer study-footer">${e(ui.simulation)}</footer>
      <dialog aria-labelledby="withdraw-title"><div class="dialog-inner">
        <h2 id="withdraw-title">${e(ui.withdraw_confirm)}</h2><div class="actions">
        ${button(ui.continue, 'cancel_withdraw', 'secondary')}${button(ui.withdraw, 'withdraw')}</div></div></dialog>`
    if (statusKey) status(statusKey)
    if (focus) {
      window.scrollTo(0, 0)
      root.querySelector('h1').focus({ preventScroll: true })
    }
    const action = stage === 'chat_first_pending' && !view.replyReady ? 'first_visible'
      : stage === 'chat_followup' && !view.visible ? 'followup_visible' : null
    if (action) {
      const current = revision
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (current === revision && !busy && !failure) send(action, {})
      }))
    }
  }

  function updateFormControls() {
    const disclosure = root.querySelector('[data-form="disclosure"]')
    if (disclosure) disclosure.querySelector('button').disabled = !view.visible || !disclosure.querySelector(':checked')
    const age = root.querySelector('#age')
    if (age) root.querySelector('#age-check').textContent = Number(age.value) > 120 ? chrome.ageCheck : ''
  }

  function switchLanguage(language) {
    const form = root.querySelector('form')
    const inputs = form ? new FormData(form) : null
    const reportOpen = root.querySelector('details.report')?.open
    const localized = adapter.changeLanguage(language)
    view = localized.view
    chrome = localized.chrome ?? koreanChrome
    revision += 1
    render()
    if (inputs) {
      for (const input of root.querySelectorAll('form input')) {
        const value = inputs.get(input.name)
        if (input.type === 'radio') input.checked = input.value === value
        else input.value = value ?? ''
      }
      updateFormControls()
    }
    const report = root.querySelector('details.report')
    if (report && reportOpen !== undefined) report.open = reportOpen
    root.querySelector(`button[data-language="${language}"]`).focus({ preventScroll: true })
  }

  async function send(action, values) {
    if (busy) return
    busy = true
    status('saving')
    const before = view.stage
    const inputs = Array.from(root.querySelectorAll('button, input, textarea')).filter(input => !input.disabled)
    for (const input of inputs) input.disabled = true
    try {
      view = await adapter.action(action, values)
      failure = undefined
      statusKey = undefined
      revision += 1
      busy = false
      const rerender = before !== view.stage || action === 'first_visible'
      if (rerender) render(before !== view.stage)
      else {
        for (const input of inputs) input.disabled = false
        updateFormControls()
        status()
      }
    } catch {
      failure = { action, values }
      for (const input of inputs) input.disabled = false
      status('save_error')
      busy = false
    }
  }

  root.addEventListener('submit', event => {
    event.preventDefault()
    if (busy) return
    const action = event.target.dataset.form
    if (action === 'pilot_feedback') {
      return send(action, Object.fromEntries([...new FormData(event.target)]
        .map(([name, value]) => [name, value.trim()]).filter(([, value]) => value)))
    }
    const values = formAnswers(event.target, view.questions)
    if (!validAnswers(view.questions, values, view.scales)) return status('required')
    send(action, values)
  })
  root.addEventListener('input', event => {
    if (['disclosure_choice', 'age'].includes(event.target.name)) updateFormControls()
  })
  root.addEventListener('invalid', () => status('required'), true)
  root.addEventListener('click', event => {
    if (busy) return
    const language = event.target.closest('button[data-language]')
    if (adapter.changeLanguage && language && language.getAttribute('aria-pressed') !== 'true') {
      return switchLanguage(language.dataset.language)
    }
    const action = event.target.closest('button[data-action]')?.dataset.action
    if (!action) return
    if (action === 'withdraw_confirm') return root.querySelector('dialog').showModal()
    if (action === 'cancel_withdraw') return root.querySelector('dialog').close()
    if (action === 'withdraw') root.querySelector('dialog').close()
    if (action === 'retry') return send(failure.action, failure.values)
    if (condition && (action === 'reset' || action.startsWith('condition-'))) {
      if (action !== 'reset' && action.slice(-1) === condition) return
      condition = action === 'reset' ? condition : action.slice(-1)
      view = adapter.reset(condition)
      failure = undefined
      statusKey = undefined
      revision += 1
      render(true)
      return
    }
    send(action, {})
  })
  render()
}
