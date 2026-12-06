import { mountStudy } from './study-ui.mjs'
import { participantCopy } from './flow.mjs'

const root = document.querySelector('#app')
const shared = /^\/study\/?$/.test(location.pathname)
const mode = shared ? 'main' : location.pathname.split('/').at(-1)
const api = `/api/study/${mode}`
let invite = new URLSearchParams(location.hash.slice(1)).get('invite')
let last

async function request(action, payload, key) {
  const options = payload === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
    body: JSON.stringify(payload)
  }
  const response = await fetch(`${api}/${action}`, { ...options, signal: AbortSignal.timeout(12_000), cache: 'no-store' })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

async function run() {
  let initial = await request('session')
  if (initial.stage === 'invalid_invite' && invite) initial = await request('gate', { invite })
  if (initial.stage === 'invalid_invite' && shared && !invite) initial = await request('gate', {})
  const screening = initial.stage === 'screening' ? initial : null
  let started = !screening
  if (screening && mode === 'main') initial = { ...screening, stage: 'entry', entry: participantCopy.ko }
  if (!screening && initial.stage !== 'invalid_invite' && location.hash) {
    history.replaceState(null, '', location.pathname)
    invite = null
  }
  mountStudy(root, {
    initial,
    async action(action, values) {
      if (action === 'enter') return screening
      if (action === 'withdraw' && !started) {
        history.replaceState(null, '', location.pathname)
        invite = null
        return { ...initial, stage: 'withdrawn' }
      }
      if (action === 'start') {
        const current = await request('start', shared && !invite ? { answers: values } : { invite, answers: values })
        started = true
        history.replaceState(null, '', location.pathname)
        invite = null
        return current
      }
      const signature = JSON.stringify([action, values])
      if (last?.signature !== signature) last = { signature, key: crypto.randomUUID() }
      const current = await request(action, values, last.key)
      return { ...initial, ...current }
    }
  })
}

run().catch(() => {
  root.innerHTML = '<main class="study-shell"><h1>페이지를 불러오지 못했습니다.</h1><p>연결 상태를 확인한 후 다시 시도해 주세요.</p><button class="button primary" type="button">다시 시도</button></main>'
  root.querySelector('button').addEventListener('click', () => location.reload())
})
