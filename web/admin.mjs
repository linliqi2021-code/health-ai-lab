import { escapeHtml as e } from './study-ui.mjs'

const panel = document.querySelector('#panel')
const message = document.querySelector('#message')
const label = {
  assigned: '배정', A: '조건 A', B: '조건 B', completed: '완료',
  in_progress: '진행 중', withdrawn: '참여 중단'
}
const say = text => { message.textContent = text }
const date = value => value ?? '—'
const errorText = '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'

async function request(action, data) {
  const response = await fetch(`/api/admin/${action}`, data === undefined ? { cache: 'no-store' } : {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  })
  if (response.status === 401 || response.status === 403) {
    location.reload()
    throw new Error('Sign-in required')
  }
  if (!response.ok) throw new Error('Request failed')
  return response.json()
}

function mount() {
  panel.innerHTML = `
    <form class="admin-filters">
      <label>연구 모드<select name="mode"><option value="pilot">예비 연구</option><option value="main">본 연구</option></select></label>
      <label>자극물 버전<select name="version"><option value="">전체</option></select></label>
      <label>참여 상태<select name="status"><option value="">전체</option>
        <option value="in_progress">진행 중</option><option value="completed">완료</option><option value="withdrawn">참여 중단</option></select></label>
      <button type="submit" class="button secondary">조회</button>
      <button type="button" class="button secondary" id="logout">로그아웃</button>
    </form>
    <p class="muted">예비 연구와 본 연구의 응답은 분리됩니다. 참여자 화면 체험과 내부 시연 응답은 저장되지 않습니다.</p>
    <section id="runs" aria-label="모집 설정"></section>
    <section id="records" aria-label="참여자 기록"></section>`
  const form = panel.querySelector('form')
  const runs = panel.querySelector('#runs')
  const records = panel.querySelector('#records')
  let requestNumber = 0
  const filters = () => Object.fromEntries(new FormData(form))

  async function load() {
    const current = ++requestNumber
    const { mode, version, status } = filters()
    const query = new URLSearchParams({ mode, version, status })
    say('불러오는 중입니다.')
    runs.replaceChildren()
    records.replaceChildren()
    try {
      const data = await request(`summary?${query}`)
      if (current !== requestNumber) return
      const versions = Array.from(new Set(data.runs.map(run => run.stimulus_version)))
      form.elements.version.innerHTML = '<option value="">전체</option>' + versions.map(value =>
        `<option value="${e(value)}">${e(value)}</option>`).join('')
      form.elements.version.value = version
      const selected = data.runs.filter(run => !version || run.stimulus_version === version)
      runs.innerHTML = selected.map(run => `<article class="question">
        <h2>${e(run.stimulus_version)} <span class="muted">${run.is_open ? '모집 중' : '모집 닫힘'}</span></h2>
        <p class="muted">설문 ${e(run.questionnaire_version)} · 표시 ${e(run.presentation_version)} · 동의서 ${e(run.consent_version)} · 목표 ${e(run.target)}명</p>
        <div class="admin-actions"><a class="button secondary" href="/api/admin/export?mode=${mode}&amp;version=${e(run.stimulus_version)}">참여자 CSV</a>
        <a class="button secondary" href="/api/admin/events?mode=${mode}&amp;version=${e(run.stimulus_version)}">이벤트 CSV</a>
        <button type="button" class="button secondary" data-invite="${e(run.run_id)}">7일 초대 링크 만들기</button>
        ${run.is_open ? `<button type="button" class="button secondary" data-close="${e(run.run_id)}">모집 닫기</button>`
          : mode === 'main' && data.allowMainOpening ? `<button type="button" class="button secondary" data-open="${e(run.run_id)}">모집 열기</button>` : ''}
        ${run.run_id === data.sharedRunId ? '<a class="button secondary" href="/study/">공통 참여 링크</a>' : ''}</div>
        <div class="muted" data-link="${e(run.run_id)}"></div></article>`).join('')
      if (selected.length === 0) runs.textContent = '등록된 연구 버전이 없습니다.'
      const rows = data.rows.map(row => `<tr>
        <td>${e(row.participant_id)}</td><td>${e(label[row.status])}</td><td>${e(row.stage)}</td>
        <td>${e(row.condition ?? '—')}</td><td>${e(row.disclosure_choice ?? '—')}</td><td>${e(row.stimulus_version)}</td>
        <td>${e(date(row.created_at))}</td><td>${e(date(row.completed_at ?? row.withdrawn_at))}</td>
        </tr>`).join('')
      records.innerHTML = `<ul class="stats">${Object.entries(data.groups).map(([key, value]) =>
        `<li>${e(label[key])} <strong>${e(value)}</strong></li>`).join('')}
        ${Object.entries(data.completedByCondition).map(([key, count]) =>
          `<li>${e(label[key])} 완료 <strong>${e(count)}</strong></li>`).join('')}</ul>
        ${rows ? `<div class="table-wrap" tabindex="0"><table><caption class="sr-only">참여자 목록</caption>
        <thead><tr>${['익명 ID', '상태', '단계', '조건', '정보 제공', '버전', '시작 UTC', '완료/중단 UTC']
    .map(column => `<th scope="col">${column}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p>표시할 참여자가 없습니다.</p>'}`
      say('')
    } catch {
      if (current === requestNumber) say(errorText)
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); load() })
  form.elements.mode.addEventListener('change', () => { form.elements.version.value = ''; load() })
  panel.querySelector('#logout').addEventListener('click', async () => {
    try { await request('logout', {}); location.reload() } catch { say(errorText) }
  })
  runs.addEventListener('click', async event => {
    const button = event.target.closest('button')
    const run_id = button?.dataset.invite || button?.dataset.close || button?.dataset.open
    if (!run_id) return
    const { mode } = filters()
    button.disabled = true
    try {
      if (button.dataset.invite) {
        const { url } = await request('invite', { mode, run_id, days: 7 })
        const slot = runs.querySelector(`[data-link="${run_id}"]`)
        if (slot) slot.textContent = url
      } else if (button.dataset.open) {
        if (window.confirm('승인된 버전의 본 연구 모집을 시작하시겠습니까?')) {
          await request('open', { mode, run_id, confirm: true })
          await load()
        }
      } else if (window.confirm('새 연구 참여를 마감하시겠습니까?')) {
        await request('close', { mode, run_id })
        await load()
      }
    } catch { say(errorText) }
    finally { button.disabled = false }
  })
  load()
}

request('identity').then(identity => {
  if (identity.authorized) return mount()
  if (new URLSearchParams(location.search).has('auth')) say('연구자 계정으로 로그인할 수 없습니다.')
  if (identity.available) panel.innerHTML = '<a class="button primary" href="/admin/auth/login">Google로 로그인</a>'
  else panel.textContent = '연구자 로그인이 아직 설정되지 않았습니다.'
}).catch(() => say(errorText))
