import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudyServer } from '../server/index.mjs'
import { credential, day } from '../server/storage.mjs'

export const pack = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.json', import.meta.url), 'utf8'))
export const currentPack = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.v1.1.json', import.meta.url), 'utf8'))
export const finalPack = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.v1.2.json', import.meta.url), 'utf8'))
export const streamPack = JSON.parse(readFileSync(new URL('../materials/stimuli.ko.v1.3.json', import.meta.url), 'utf8'))
export const testParticipantInformation = {
  estimated_duration: '테스트 참여 시간', contact: 'qa@example.test',
  retention: '테스트 종료 후 삭제', data_use: '자동 테스트 전용 데이터'
}
export const version = 'qa-isolated-v1'
export const approved = {
  ...pack, release_status: 'approved', stimulus_version: version, questionnaire_version: 'qa-ko-v1'
}
export const settings = {
  consent_version: 'qa-consent-v1', consent_notice: '자동화 검증용 가상 문구입니다.',
  approval_ref: 'TEST FIXTURE ONLY', withdrawal_policy: 'erase-keep-enrollment-marker', target: 20
}
export const screening = { consent: 1, age_eligible: 1, ai_experience_eligible: 1, korean_eligible: 1 }
export const pretest = { orientation: 1, privacy_1: 1, privacy_2: 3, privacy_3: 7, ai_frequency: 5, ai_health_experience: 0 }
export const prs = { prs_1: 1, prs_2: 3, prs_3: 2, prs_4: 4, prs_5: 5, prs_6: 7 }
export const posttest = { perceived_empathy: 0, realism: 1, competence: 7, sensitivity: 5, age: 18, gender: 'prefer_not_to_say' }
export const currentPosttest = { ...posttest, scenario_identification: 4 }

export async function fixture({ secure = true, allowEnrollment = true, allowSharedLink = false, register = true, runPack = approved, assign, dataDir, sessionKey,
  now = Date.now, identityProvider, onError = () => {} } = {}) {
  const owned = !dataDir
  const root = dataDir ?? mkdtempSync(join(tmpdir(), 'health-ai-lab-test-'))
  const key = sessionKey ?? credential()
  const config = {
    secure, allowEnrollment, allowSharedLink, sessionKey: key, dataDir: root, origin: '', allowlist: new Set(['researcher@example.test'])
  }
  const setup = createStudyServer(config, { now, assign, identityProvider, onError })
  await new Promise((resolve, reject) => setup.server.listen(0, '127.0.0.1', resolve).once('error', reject))
  const base = `http://127.0.0.1:${setup.server.address().port}`
  config.origin = secure ? 'https://study.example.test' : base
  const runs = {}
  if (register) for (const mode of ['pilot', 'main']) {
    runs[mode] = setup.stores[mode].register(runPack, settings)
    setup.stores[mode].setOpen(runs[mode], true)
  }
  return {
    ...setup, root, key, base, config, runs,
    invite(mode) { return setup.stores[mode].invite(runs[mode], now() + day) },
    async close() {
      await new Promise(resolve => setup.server.close(resolve))
      if (owned) rmSync(root, { recursive: true, force: true })
    }
  }
}
