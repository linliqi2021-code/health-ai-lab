import korean, { chinese } from './demo-material.mjs'
import { escapeHtml as e, mountStudy } from './study-ui.mjs'
import { participantCopy, screenOutcome, stageContent, transitions } from './flow.mjs'

const root = document.querySelector('#app')
const pristine = { stage: 'screening', condition: 'A', firstVisible: false, followupVisible: false }
const section = location.pathname.replace(/\/index\.html$/, '/').split('/').filter(Boolean).at(-1)
const preview = section === 'preview'
const isHome = section !== 'demo' && !preview
const locales = {
  ko: {
    pack: korean,
    htmlLang: 'ko',
    pageTitle: '생성형 AI와 커뮤니케이션 연구 · Health AI Lab · liogi',
    description: '가상의 AI 건강정보 상담을 체험하는 Health AI Lab 연구 시연',
    languageLabel: '표시 언어',
    note: '연구 시뮬레이션',
    headline: ['AI 건강정보', '상담 경험 연구'],
    lead: '가상의 건강검진 결과를 바탕으로 AI 상담을 경험하고, 두 가지 응답 방식으로 연구의 전 과정을 살펴보세요.',
    start: '시연 시작하기',
    previewLabel: '시연 순서',
    previewTag: '가상 상담',
    previewSteps: ['가상 환자 상황', 'AI 상담', '경험 설문'],
    previewNote: '실제 건강정보 입력 없이 체험할 수 있습니다.'
  },
  zh: {
    pack: chinese,
    htmlLang: 'zh-CN',
    pageTitle: '生成式 AI 与传播研究 · Health AI Lab · liogi',
    description: '体验虚拟 AI 健康信息咨询的 Health AI Lab 研究演示',
    languageLabel: '显示语言',
    note: '研究模拟',
    headline: ['AI 健康信息', '咨询体验研究'],
    lead: '根据虚构的体检结果体验 AI 咨询，了解两种回复方式及研究的完整流程。',
    start: '开始演示',
    previewLabel: '演示流程',
    previewTag: '虚拟咨询',
    previewSteps: ['虚构患者情境', 'AI 咨询', '体验问卷'],
    previewNote: '无需输入真实健康信息即可体验。',
    chrome: {
      stages: {
        screening: '研究说明与参与条件', pretest: '前测问卷', scenario: '虚构患者情境',
        chat_first_ready: 'AI 咨询', chat_first_pending: 'AI 咨询', prs: '对话体验问卷',
        chat_followup: '补充问题', posttest: '后测问卷', completed: '研究结束',
        declined: '参与说明', ineligible: '参与说明', withdrawn: '您已退出研究。',
        closed: '参与说明', invalid_invite: '参与说明'
      },
      reportColumns: ['检查项目', '结果', '参考范围', '判定'],
      approach: '方式',
      outgoing: '待发送消息',
      conversation: '对话记录',
      conditions: '演示条件',
      condition: '条件',
      reset: '重置',
      progress: '进度',
      ageCheck: '请核对您填写的年龄。'
    }
  }
}

let language = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'ko'

function updatePageLanguage() {
  const copy = locales[language]
  document.documentElement.lang = copy.htmlLang
  document.title = copy.pageTitle
  document.querySelector('meta[name="description"]').content = copy.description
  document.querySelector('meta[property="og:title"]').content = copy.pageTitle
}

function setLanguage(next) {
  language = next
  const url = new URL(location.href)
  if (language === 'zh') url.searchParams.set('lang', language)
  else url.searchParams.delete('lang')
  history.replaceState(history.state, '', url)
  updatePageLanguage()
}

function languageButtons() {
  return `<div class="language-switch" role="group" aria-label="${e(locales[language].languageLabel)}">
    <button type="button" lang="ko" data-language="ko" aria-pressed="${language === 'ko'}">한국어</button>
    <button type="button" lang="zh-CN" data-language="zh" aria-pressed="${language === 'zh'}">中文</button>
  </div>`
}

function renderHome() {
  const copy = locales[language]
  const { pack } = copy
  root.innerHTML = `
    <header class="topbar full"><div class="brand"><span class="mark" aria-hidden="true"></span>Health AI Lab</div>
      <div class="home-options"><span class="topnote">${e(copy.note)}</span>${languageButtons()}</div></header>
    <main class="landing">
      <section class="landing-copy">
        <p class="eyebrow"><span></span> HEALTH AI LAB</p>
        <h1>${copy.headline.map(e).join('<br>')}</h1>
        <p class="lead">${e(copy.lead)}</p>
        <a class="button primary launch" href="./demo/${language === 'zh' ? '?lang=zh' : ''}">${e(copy.start)}</a>
        <p class="privacy-note">${e(pack.ui.demo_label)}</p>
      </section>
      <section class="preview" aria-label="${e(copy.previewLabel)}">
        <div class="preview-window">
          <div class="preview-head"><span class="mark small" aria-hidden="true"></span><strong>Health AI</strong><span class="preview-tag">${e(copy.previewTag)}</span></div>
          <div class="preview-body">
            <div class="preview-report"><span class="doc-icon" aria-hidden="true"></span><div><strong>${e(pack.report.title)}</strong><br><small>${e(pack.report.subtitle)}</small></div></div>
            <div class="preview-steps">${copy.previewSteps.map(step => `<span>${e(step)}</span>`).join('')}</div>
          </div>
          <div class="preview-foot">${e(copy.previewNote)}</div>
        </div>
      </section>
    </main>
    <footer class="site-footer"><span>Health AI Lab</span><span>${e(pack.ui.simulation)}</span></footer>`
}

updatePageLanguage()
if (preview) {
  document.title = participantCopy[language].title
  document.querySelector('meta[name="description"]').content = participantCopy[language].introduction
  document.querySelector('meta[property="og:title"]').content = document.title
}
if (isHome) {
  root.addEventListener('click', event => {
    const next = event.target.closest('button[data-language]')?.dataset.language
    if (!next || next === language) return
    setLanguage(next)
    renderHome()
    root.querySelector(`button[data-language="${next}"]`).focus({ preventScroll: true })
  })
  renderHome()
} else {
  const mode = preview ? 'preview' : 'demo'
  const previous = history.state?.stimulusVersion === korean.stimulus_version && history.state.mode === mode
    ? history.state.demo : undefined
  let demo = { ...pristine, ...(preview ? { stage: 'entry', condition: null } : {}), ...previous }
  const snapshot = () => {
    const { pack } = locales[language]
    const view = stageContent(pack, demo.stage, demo.condition, pack.notice, demo)
    if (demo.stage === 'entry') view.entry = participantCopy[language]
    return view
  }
  const save = () => history.replaceState({ demo, mode, stimulusVersion: korean.stimulus_version }, '')
  const previewUrl = () => new URL(`../preview/${language === 'zh' ? '?lang=zh' : ''}`, location.href).href
  if (!preview) root.addEventListener('click', async event => {
    if (!event.target.closest('[data-copy-preview]')) return
    const status = root.querySelector('#preview-copy-status')
    try {
      await navigator.clipboard.writeText(previewUrl())
      status.textContent = language === 'zh' ? '链接已复制' : '링크가 복사되었습니다.'
    } catch {
      status.textContent = previewUrl()
    }
  })

  mountStudy(root, {
    initial: snapshot(), condition: preview ? null : demo.condition, chrome: locales[language].chrome, languageButtons,
    previewNotice: preview ? participantCopy[language].previewNotice : undefined,
    previewControls() {
      const [open, copy] = language === 'zh' ? ['打开参与者预览', '复制预览链接'] : ['참여자 화면 열기', '미리보기 링크 복사']
      return `<a class="button secondary" data-preview-link href="${e(previewUrl())}" target="_blank" rel="noopener">${e(open)}</a>
        <button type="button" class="button secondary" data-copy-preview>${e(copy)}</button>
        <span class="muted" id="preview-copy-status" role="status"></span>`
    },
    changeLanguage(next) {
      setLanguage(next)
      return { view: snapshot(), chrome: locales[language].chrome }
    },
    reset(condition) {
      demo = { ...pristine, condition }
      save()
      return snapshot()
    },
    async action(action, values) {
      if (action === 'enter' && demo.stage === 'entry') demo.stage = 'screening'
      else if (action === 'start') demo.stage = screenOutcome(values)
      else if (action === 'withdraw') demo = { ...pristine, stage: 'withdrawn', condition: preview ? null : demo.condition }
      else {
        const [from, to] = transitions[action]
        if (demo.stage !== from) throw new Error('Unexpected stage')
        if (action === 'scenario' && values.scenario_confirmed !== true) throw new Error('Reading confirmation required')
        demo.stage = to
        if (preview && action === 'pretest') demo.condition = crypto.getRandomValues(new Uint8Array(1))[0] % 2 ? 'B' : 'A'
        if (action === 'first_visible') demo.firstVisible = true
        if (action === 'first_display_started') demo.firstDisplayStarted = true
        if (action === 'followup_visible') demo.followupVisible = true
        if (action === 'followup_display_started') demo.followupDisplayStarted = true
      }
      save()
      return snapshot()
    }
  })
}
