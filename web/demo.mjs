import pack from './demo-material.mjs'
import { mountStudy } from './study-ui.mjs'
import { screenOutcome, stageContent, transitions } from './flow.mjs'

const root = document.querySelector('#app')
const pristine = { stage: 'screening', condition: 'A', firstVisible: false, followupVisible: false }
const isHome = !/(?:^|\/)demo(?:\/|$)/.test(location.pathname)

if (isHome) {
  root.innerHTML = `
    <header class="topbar full"><div class="brand"><span class="mark" aria-hidden="true"></span>Health AI Lab</div>
      <span class="topnote">연구 시뮬레이션</span></header>
    <main class="landing">
      <section class="landing-copy">
        <p class="eyebrow"><span></span> HEALTH AI LAB</p>
        <h1>AI 건강정보<br>상담 경험 연구</h1>
        <p class="lead">가상의 건강검진 결과를 바탕으로 AI 상담을 경험하고, 두 가지 응답 방식으로 연구의 전 과정을 살펴보세요.</p>
        <a class="button primary launch" href="./demo/">시연 시작하기</a>
        <p class="privacy-note">${pack.ui.demo_label}</p>
      </section>
      <section class="preview" aria-label="시연 순서">
        <div class="preview-window">
          <div class="preview-head"><span class="mark small" aria-hidden="true"></span><strong>Health AI</strong><span class="preview-tag">가상 상담</span></div>
          <div class="preview-body">
            <div class="preview-report"><span class="doc-icon" aria-hidden="true"></span><div><strong>${pack.report.title}</strong><br><small>${pack.report.subtitle}</small></div></div>
            <div class="preview-steps"><span>가상 환자 상황</span><span>AI 상담</span><span>경험 설문</span></div>
          </div>
          <div class="preview-foot">실제 건강정보 입력 없이 체험할 수 있습니다.</div>
        </div>
      </section>
    </main>
    <footer class="site-footer"><span>Health AI Lab</span><span>${pack.ui.simulation}</span></footer>`
} else {
  let demo = { ...pristine, ...history.state?.demo }
  const snapshot = () => stageContent(pack, demo.stage, demo.condition, pack.notice, demo)
  const save = () => history.replaceState({ demo }, '')

  mountStudy(root, {
    initial: snapshot(), condition: demo.condition,
    reset(condition) {
      demo = { ...pristine, condition }
      save()
      return snapshot()
    },
    async action(action, values) {
      if (action === 'start') demo.stage = screenOutcome(values)
      else if (action === 'withdraw') demo.stage = 'withdrawn'
      else {
        const [from, to] = transitions[action]
        if (demo.stage !== from) throw new Error('Unexpected stage')
        demo.stage = to
        if (action === 'first_visible') demo.firstVisible = true
        if (action === 'followup_visible') demo.followupVisible = true
      }
      save()
      return snapshot()
    }
  })
}
