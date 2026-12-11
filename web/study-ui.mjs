import { choices, pilotFeedbackFields, pilotFeedbackLimit, validAnswers, validScreening } from './flow.mjs'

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

function reportColumns(ui, chrome) {
  return [chrome.reportColumns[0], ui.result, ui.unit, ...chrome.reportColumns.slice(2)]
}

function reportValues(row) {
  return [row.name, row.elevated ? `↑ ${row.value}` : row.value, row.unit, row.reference, row.flag]
}

function reportImage(report, ui, chrome) {
  const positions = [65, 285, 395, 510, 665]
  return `<svg class="report-paper" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 794 1123" aria-hidden="true" focusable="false"
    font-family="system-ui, 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif" fill="#202428">
    <rect width="794" height="1123" fill="white"/>
    <text x="65" y="136" font-size="41" font-weight="750">${e(report.title)}</text>
    <path d="M65 179H729" stroke="#272c30" stroke-width="3"/>
    <text x="65" y="259" font-size="27" font-weight="650">${e(report.subtitle)}</text>
    <rect x="65" y="305" width="664" height="65" fill="#f3f4f5"/>
    ${reportColumns(ui, chrome).map((label, i) => `<text x="${positions[i] + 10}" y="345" font-size="19" font-weight="650">${e(label)}</text>`).join('')}
    ${report.rows.map((row, i) => `<g transform="translate(0 ${370 + i * 78})">
      <path d="M65 78H729" stroke="#c8cdd1"/>
      ${reportValues(row).map((value, j) => `<text x="${positions[j] + 10}" y="48" font-size="23"${row.elevated && (j === 1 || j === 4) ? ' fill="#9c3038" font-weight="650"' : ''}>${e(value)}</text>`).join('')}
    </g>`).join('')}
    <path d="M65 965H729" stroke="#c8cdd1"/>
    <foreignObject x="65" y="987" width="664" height="90">
      <p xmlns="http://www.w3.org/1999/xhtml" class="report-paper-note">${e(report.disclaimer)}</p>
    </foreignObject>
  </svg>`
}

function reportTable(report, ui, chrome) {
  return `<div class="report-table"><table>
    <caption class="sr-only">${e(report.title)} · ${e(report.subtitle)}</caption>
    <thead><tr>${reportColumns(ui, chrome).map(label => `<th scope="col">${e(label)}</th>`).join('')}</tr></thead>
    <tbody>${report.rows.map(row => `<tr>${reportValues(row).map((value, i) => i === 0
      ? `<th scope="row">${e(value)}</th>`
      : `<td${row.elevated && (i === 1 || i === 4) ? ' class="elevated"' : ''}>${e(value)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table><p class="muted">${e(report.disclaimer)}</p></div>`
}

function attachment(report, ui) {
  return `<button type="button" class="report-attachment" data-action="open_report">
    <span class="doc-icon" aria-hidden="true"></span><span><strong>${e(report.title)}</strong><small>${e(ui.view_report)}</small></span>
  </button>`
}

function questionMarkup(question, chrome, scales, descriptions) {
  const id = e(question.id)
  if (question.type === 'integer') return `<div class="question">
    <label for="age">${e(question.text)}</label>
    <input id="age" name="age" type="number" inputmode="numeric" min="${question.min}" ${question.max ? `max="${question.max}"` : ''} step="1" required aria-describedby="age-check">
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
  return `<form data-form="${action}" ${view.stream ? 'novalidate' : ''}>
    ${view.stream ? '<p class="answer-count muted" role="status" aria-live="polite"></p>' : ''}
    ${view.questions.map(question => questionMarkup(question, chrome, view.scales, view.descriptions)).join('')}${submit(label)}</form>`
}

function replyText(text, ui, pending) {
  if (!pending) return `<div class="ai-text">${paragraphs(text)}</div>`
  return `<div class="stream-box" aria-busy="true">
    <div class="stream-sizer" aria-hidden="true">${paragraphs(text)}</div>
    <p class="stream-status muted" role="status">${e(ui.preparing)}</p>
    <div class="stream-ink" aria-hidden="true"></div></div>`
}

function chat(view, chrome) {
  const { ui, stage } = view
  const ready = stage === 'chat_first_ready'
  const followup = stage === 'chat_followup'
  const report = view.stream ? attachment(view.report, ui) : reportSheet(view.report, chrome)
  const revisit = view.stream ? `<details class="context-review"><summary>${e(ui.revisit)}</summary>${paragraphs(view.scenario)}</details>` : ''
  const reply = ready ? '' : `<article class="chat-ai"><header>${mark}<strong>Health AI</strong></header>
    ${replyText(view.reply, ui, view.stream && !followup && !view.replyReady)}</article>`
  const history = ready ? '' : `<div class="self-message"><div class="bubble">
    ${report}<p>${e(view.user)}</p></div></div>${reply}`
  const composer = ready ? `<section class="composer" aria-label="${e(chrome.outgoing)}">
    ${report}<p>${e(view.user)}</p><div class="actions">${button(ui.send, 'first')}</div></section>` : ''
  const next = stage === 'chat_first_pending' && view.replyReady
    ? `<div class="actions">${button(ui.next, 'first_continue')}</div>` : ''
  const second = !followup ? '' : `<article class="chat-ai followup"><header>${mark}<strong>Health AI</strong></header>
    ${replyText(view.followup, ui, view.stream && !view.visible)}</article>
    <section class="composer second" ${view.stream && !view.visible ? 'hidden' : ''}><div class="muted disclosure-instructions">${paragraphs(view.hint)}</div><form data-form="disclosure">
      ${questionMarkup(view.questions[0], chrome)}${submit(ui.send, true)}</form></section>`
  return `<div class="chat-title">${mark}${heading('Health AI')}${followup ? `<span class="muted">${e(chrome.stages.chat_followup)}</span>` : ''}</div>
    ${revisit}<div class="conversation" aria-label="${e(chrome.conversation)}">${history}${second}</div>${composer}${next}`
}

function stageMarkup(view, chrome, publicExperience) {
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
    ${view.stream ? `<figure class="scenario-report"><button type="button" class="report-preview" data-action="open_report" aria-label="${e(ui.view_report)}">
      ${reportImage(view.report, ui, chrome)}<span>${e(ui.view_report)}</span></button></figure>
      ${reportTable(view.report, ui, chrome)}
      <label class="choice reading-check"><input type="checkbox" name="scenario_confirmed" value="1"> ${e(ui.read_confirm)}</label>`
      : reportSheet(view.report, chrome, true)}
    <div class="actions">${button(ui.start_chat, 'scenario', 'primary', view.stream)}</div>`
  if (stage === 'pilot_feedback') {
    const questions = Object.entries(pilotFeedbackFields).filter(([, key]) => view.feedback[key])
    return `${title}<p class="muted" id="pilot-note">${e(view.feedback.note)}</p>
      <form data-form="pilot_feedback">${questions.map(([name, key]) => `<div class="question">
        <label for="${name}">${e(view.feedback[key])}</label>
        <textarea id="${name}" name="${name}" maxlength="${pilotFeedbackLimit}" rows="4" aria-describedby="pilot-note" autocomplete="off"></textarea>
      </div>`).join('')}${submit(ui.next)}</form>`
  }
  if (stage === 'completed') return `<section class="terminal completed">${mark}${heading(ui.complete)}
    ${ui.completion_thanks ? `<p>${e(ui.completion_thanks)}</p>` : ''}${paragraphs(view.debrief)}
    ${publicExperience && ui.no_save ? `<p class="muted">${e(ui.no_save)}</p>` : ''}</section>`
  if (stage === 'withdrawn' && ui.withdrawn_title) return `<section class="terminal">${heading(ui.withdrawn_title)}<p>${e(ui.withdrawn)}</p>
    ${publicExperience ? `<p class="muted">${e(ui.no_save)}</p>` : ''}</section>`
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
  let frame
  let withdrawing = false
  const withdrawDialog = () => root.querySelector('#withdraw-dialog')
  const cancelPresentation = () => {
    cancelAnimationFrame(frame)
    revision += 1
  }
  const status = key => {
    statusKey = key
    const region = root.querySelector('#status')
    const retry = key === 'save_error'
    region.innerHTML = `<span>${e(view.ui[key] ?? '')}</span>${retry ? button(view.ui.retry, 'retry', 'secondary') : ''}`
    region.classList.toggle('error', retry)
  }

  function render(focus = false) {
    const confirmOpen = withdrawDialog()?.open
    const { ui, stage } = view
    const step = progress[stage]
    const demoTools = condition ? `<aside class="demo-strip"><div class="demo-inner">
      <span>${e(ui.demo_label)}</span><div class="demo-options"><div class="demo-controls" aria-label="${e(chrome.conditions)}">
      <button type="button" data-action="condition-A" aria-pressed="${condition === 'A'}">${e(chrome.condition)} A</button>
      <button type="button" data-action="condition-B" aria-pressed="${condition === 'B'}">${e(chrome.condition)} B</button>
      <button type="button" data-action="reset">${e(chrome.reset)}</button></div>
      ${adapter.languageButtons?.() ?? ''}${adapter.previewControls?.() ?? ''}</div></div></aside>` : ''
    const active = (step !== undefined && stage !== 'completed') || stage === 'entry'
    const withdraw = active ? button(ui.withdraw, 'withdraw_confirm', 'text', withdrawing) : ''
    const publicExperience = Boolean(condition || adapter.previewNotice)
    root.innerHTML = `<header class="topbar study-topbar"><div class="brand">${mark}${e(view.brand)}</div>${withdraw}</header>
      ${demoTools}<main class="study-shell" data-stage="${stage}" id="content">
      ${adapter.previewNotice ? `<p class="muted preview-disclaimer">${e(adapter.previewNotice)}</p>` : ''}
      ${step === undefined ? '' : `<div class="progress" aria-label="${e(chrome.progress)} ${step + 1}/8">
        <div class="progress-label"><span>${e(view.title)}</span><span>${step + 1} / 8</span></div>
        <div class="progress-track" aria-hidden="true">${Array.from({ length: 8 }, (_, index) => `<span class="${index <= step ? 'filled' : ''}"></span>`).join('')}</div></div>`}
      ${stageMarkup(view, chrome, publicExperience)}<div id="status" class="status" role="status" aria-live="polite"></div>
      </main><footer class="site-footer study-footer">${e(ui.simulation)}</footer>
      <dialog id="withdraw-dialog" aria-labelledby="withdraw-title" ${ui.withdraw_body ? 'aria-describedby="withdraw-description"' : ''}><div class="dialog-inner">
        <h2 id="withdraw-title">${e(ui.withdraw_confirm)}</h2>
        ${ui.withdraw_body ? `<p id="withdraw-description">${e(ui.withdraw_body)}</p>` : ''}<div class="actions">
        ${button(ui.continue, 'cancel_withdraw', 'secondary')}${button(ui.withdraw, 'withdraw')}</div></div></dialog>
      ${view.report && view.stream ? `<dialog id="report-dialog" class="report-dialog" aria-labelledby="report-dialog-title">
        <div class="report-dialog-header"><h2 id="report-dialog-title">${e(view.report.title)}</h2>${button(ui.close, 'close_report', 'secondary')}</div>
        <div class="report-zoom" tabindex="0" role="region" aria-label="${e(ui.view_report)}">${reportImage(view.report, ui, chrome)}</div>
        <div class="sr-only">${reportTable(view.report, ui, chrome)}</div></dialog>` : ''}`
    if (statusKey) status(statusKey)
    if (focus) {
      window.scrollTo(0, 0)
      root.querySelector('h1').focus({ preventScroll: true })
    }
    if (confirmOpen) withdrawDialog().showModal()
    updateFormControls()
    const action = stage === 'chat_first_pending' && !view.replyReady ? 'first_visible'
      : stage === 'chat_followup' && !view.visible ? 'followup_visible' : null
    if (action && !withdrawing) present(action)
  }

  function present(action) {
    const current = revision
    if (!view.stream) {
      frame = requestAnimationFrame(() => {
        if (current === revision && !failure) send(action, {})
      })
      return
    }
    const wait = 380
    const duration = 1920
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const text = action === 'first_visible' ? view.reply : view.followup
    const ink = root.querySelector('.stream-ink')
    const message = root.querySelector('.stream-status')
    const segmenter = new Intl.Segmenter(document.documentElement.lang, { granularity: 'grapheme' })
    const lines = (Array.isArray(text) ? text : text.split('\n\n')).map(line => ({
      characters: Array.from(segmenter.segment(line), part => part.segment),
      node: ink.appendChild(document.createElement('p'))
    }))
    const length = lines.reduce((sum, line) => sum + line.characters.length, 0)
    let time0
    let started
    function draw(time) {
      if (current !== revision || withdrawing) return
      time0 ??= time
      const elapsed = time - time0 - wait
      if (elapsed < 0) {
        frame = requestAnimationFrame(draw)
        return
      }
      if (!started) {
        message.textContent = view.ui.generating
        started = view.displayStarted ? Promise.resolve(true)
          : send(action.replace('_visible', '_display_started'), {}, true)
      }
      if (!reduced) {
        message.classList.add('sr-only')
        let remaining = Math.min(length, Math.ceil(elapsed / duration * length))
        for (const line of lines) {
          line.node.textContent = line.characters.slice(0, Math.max(0, remaining)).join('')
          remaining -= line.characters.length
        }
      }
      if (elapsed < duration) frame = requestAnimationFrame(draw)
      else started.then(ok => {
        if (ok && current === revision && !withdrawing) send(action, {})
      })
    }
    frame = requestAnimationFrame(draw)
  }

  function updateFormControls() {
    const disclosure = root.querySelector('[data-form="disclosure"]')
    if (disclosure) disclosure.querySelector('button').disabled = !view.visible || !disclosure.querySelector(':checked')
    const age = root.querySelector('#age')
    if (age) {
      const invalid = age.validity.badInput || (age.value !== '' && !ageIsValid(age))
      root.querySelector('#age-check').textContent = invalid ? view.ui.age_invalid ?? chrome.ageCheck : ''
      if (invalid) age.setAttribute('aria-invalid', 'true')
      else age.removeAttribute('aria-invalid')
    }
    const check = root.querySelector('[name="scenario_confirmed"]')
    if (check) root.querySelector('[data-action="scenario"]').disabled = !check.checked
    const counter = root.querySelector('.answer-count')
    if (counter) {
      const form = counter.closest('form')
      const answered = formAnswers(form, view.questions)
      const declining = form.dataset.form === 'start' && answered.consent === 0
      for (const field of form.querySelectorAll('fieldset')) {
        field.hidden = declining && field.querySelector('input').name !== 'consent'
      }
      const count = declining ? 1 : Object.keys(answered).filter(name => name !== 'age' || ageIsValid(age)).length
      const label = `${count} / ${declining ? 1 : view.questions.length} ${view.ui.answered}`
      if (counter.textContent !== label) counter.textContent = label
    }
  }

  const ageIsValid = age => age && /^[0-9]+$/u.test(age.value) && age.validity.valid

  function switchLanguage(language) {
    const form = root.querySelector('form')
    const inputs = form ? new FormData(form) : null
    const readingChecked = root.querySelector('[name="scenario_confirmed"]')?.checked
    const reportOpen = root.querySelector('details.report')?.open
    const localized = adapter.changeLanguage(language)
    view = localized.view
    chrome = localized.chrome ?? koreanChrome
    cancelPresentation()
    render()
    if (inputs) {
      for (const input of root.querySelectorAll('form input')) {
        const value = inputs.get(input.name)
        if (input.type === 'radio') input.checked = input.value === value
        else input.value = value ?? ''
      }
      updateFormControls()
    }
    if (readingChecked) {
      root.querySelector('[name="scenario_confirmed"]').checked = true
      updateFormControls()
    }
    const report = root.querySelector('details.report')
    if (report && reportOpen !== undefined) report.open = reportOpen
    root.querySelector(`button[data-language="${language}"]`).focus({ preventScroll: true })
  }

  async function send(action, values, quiet = false) {
    if (busy) return
    const current = revision
    busy = true
    if (!quiet) status('saving')
    const before = view.stage
    const inputs = Array.from(root.querySelectorAll('button, input, textarea')).filter(input => !input.disabled &&
      !input.closest('dialog') && input.dataset.action !== 'withdraw_confirm')
    for (const input of inputs) input.disabled = true
    try {
      const next = await adapter.action(action, values)
      if (current !== revision) return
      view = next
      failure = undefined
      statusKey = undefined
      busy = false
      const rerender = before !== view.stage || action === 'first_visible' || (view.stream && action === 'followup_visible')
      if (rerender) {
        cancelPresentation()
        render(before !== view.stage)
      }
      else {
        for (const input of inputs) input.disabled = false
        updateFormControls()
        status()
      }
      return true
    } catch {
      if (current !== revision) return
      failure = { action, values, quiet }
      for (const input of inputs) input.disabled = false
      status('save_error')
      busy = false
    }
  }

  async function withdraw() {
    withdrawDialog().close()
    cancelPresentation()
    withdrawing = true
    busy = true
    failure = undefined
    statusKey = 'saving'
    render()
    for (const input of root.querySelectorAll('main button, main input, main textarea, .demo-strip button')) input.disabled = true
    try {
      view = await adapter.action('withdraw', {})
      statusKey = undefined
      busy = false
      withdrawing = false
      render(true)
    } catch {
      status('save_error')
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
    if (action === 'start' && values.consent === 0) return send(action, { consent: 0 })
    const valid = action === 'start' ? validScreening : validAnswers
    const age = event.target.querySelector('#age')
    if (!valid(view.questions, values, view.scales) || (view.stream && age && !ageIsValid(age))) {
      status('required')
      if (age && !ageIsValid(age) && !age.value) root.querySelector('#age-check').textContent = view.ui.age_invalid ?? chrome.ageCheck
      const first = [...event.target.querySelectorAll('input')].find(input => input.validity.valueMissing || !input.validity.valid)
      first?.focus()
      return
    }
    send(action, values)
  })
  root.addEventListener('input', updateFormControls)
  root.addEventListener('invalid', () => status('required'), true)
  root.addEventListener('click', event => {
    const action = event.target.closest('button[data-action]')?.dataset.action
    if (action === 'withdraw_confirm') return withdrawDialog().showModal()
    if (action === 'cancel_withdraw') return withdrawDialog().close()
    if (action === 'withdraw' || (action === 'retry' && withdrawing)) return withdraw()
    if (action === 'open_report') return root.querySelector('#report-dialog').showModal()
    if (action === 'close_report') return root.querySelector('#report-dialog').close()
    if (busy) return
    const language = event.target.closest('button[data-language]')
    if (adapter.changeLanguage && language && language.getAttribute('aria-pressed') !== 'true') {
      return switchLanguage(language.dataset.language)
    }
    if (!action) return
    if (action === 'retry' && failure) {
      const attempt = failure
      if (attempt.quiet) {
        cancelPresentation()
        failure = undefined
        status()
        return render()
      }
      return send(attempt.action, attempt.values)
    }
    if (condition && (action === 'reset' || action.startsWith('condition-'))) {
      if (action !== 'reset' && action.slice(-1) === condition) return
      condition = action === 'reset' ? condition : action.slice(-1)
      view = adapter.reset(condition)
      failure = undefined
      statusKey = undefined
      cancelPresentation()
      render(true)
      return
    }
    if (action === 'scenario' && view.stream) {
      if (!root.querySelector('[name="scenario_confirmed"]').checked) return
      return send(action, { scenario_confirmed: true })
    }
    send(action, {})
  })
  render()
}
