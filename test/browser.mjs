import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createDemoServer } from '../scripts/demo-server.mjs'
import { currentPack, currentPosttest, fixture, pack, posttest, pretest, prs, screening, version } from './fixture.mjs'
import { exportRows } from '../server/exports.mjs'

const published = process.argv[2]
const artifactDir = published ? `test-results/${new URL(published).hostname}` : 'test-results'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
const errors = []
const stage = (page, expected) => page.locator(`[data-stage="${expected}"]`).waitFor()
const use = (page, action) => page.locator(`button[data-action="${action}"]`).click()
const submit = (page, group) => page.locator(`[data-form="${group}"] button[type="submit"]`).click()
const fill = async (page, items) => {
  for (const [field, value] of Object.entries(items)) {
    if (field === 'age') await page.getByRole('spinbutton').fill(String(value))
    else await page.locator(`input[name="${field}"][value="${value}"]`).check()
  }
}
const fit = async page => assert.equal(await page.evaluate(() => {
  return document.documentElement.scrollWidth <= innerWidth
}), true, `Unexpected horizontal overflow at ${page.viewportSize().width}px`)
async function assertPart(page, state, width) {
  await stage(page, state)
  await fit(page)
  if (width === 390 && ['pretest', 'chat_followup'].includes(state)) {
    await page.screenshot({ path: `${artifactDir}/${state}-mobile.png` })
  }
}

try {
  await mkdir(artifactDir, { recursive: true })
  const demo = published ? null : createDemoServer()
  if (demo) {
    execFileSync(process.execPath, ['scripts/build-demo.mjs'])
    await new Promise(resolve => demo.listen(0, '127.0.0.1', resolve))
  }
  try {
    const base = published ?? `http://127.0.0.1:${demo.address().port}`
    const styles = {}
    for (const width of [360, 390, 768, 1440]) {
      const condition = width === 390 ? 'B' : 'A'
      const page = await browser.newPage({ viewport: { width, height: 920 }, reducedMotion: width < 500 ? 'reduce' : 'no-preference' })
      const unexpected = []
      page.on('pageerror', error => errors.push(error.message))
      page.on('request', request => { if (!request.url().startsWith(base) || request.method() !== 'GET') unexpected.push(request.url()) })
      await page.goto(base)
      await fit(page)
      if (width === 1440) await page.screenshot({ path: `${artifactDir}/landing-desktop.png` })
      await page.getByRole('link', { name: '시연 시작하기' }).click()
      await assertPart(page, 'screening', width)
      if (condition === 'B') await use(page, 'condition-B')
      assert.equal(await page.locator(':checked').count(), 0)
      await submit(page, 'start')
      await stage(page, 'screening')
      const first = page.getByRole('radio', { name: '동의합니다', exact: true })
      await first.focus()
      await page.keyboard.press('Space')
      assert.ok(await first.isChecked())
      const visibleFocus = await first.evaluate(input => getComputedStyle(input.closest('label')).outlineStyle)
      assert.equal(visibleFocus, 'solid')
      for (const field of ['age_eligible', 'ai_experience_eligible', 'korean_eligible']) {
        await page.locator(`input[name="${field}"][value="1"]`).check()
      }
      await submit(page, 'start')
      await assertPart(page, 'pretest', width)
      assert.equal(await page.locator('fieldset').count(), 6)
      assert.equal(await page.locator(':checked').count(), 0)
      const minTouch = await page.locator('.choice').evaluateAll(choices => Math.min(...choices.map(node => node.getBoundingClientRect().height)))
      assert.ok(minTouch >= 44)
      await fill(page, pretest)
      await submit(page, 'pretest')
      await assertPart(page, 'scenario', width)
      assert.equal(await page.locator('.scenario-prompt p').innerText(), currentPack.scenario_prompt)
      assert.equal(await page.locator('main .notice').first().getAttribute('class'), 'notice scenario-prompt')
      assert.equal(await page.locator('tbody tr').count(), 4)
      await use(page, 'scenario')
      await assertPart(page, 'chat_first_ready', width)
      assert.equal(await page.locator('.conversation').innerText(), '')
      assert.equal(await page.locator('textarea,input[type=file],input[type=text]').count(), 0)
      await use(page, 'first')
      await assertPart(page, 'chat_first_pending', width)
      await page.locator('[data-action="first_continue"]').waitFor()
      assert.deepEqual(await page.locator('.chat-ai p').allTextContents(), [pack.first_reply_opening[condition], ...pack.shared_medical_paragraphs])
      await page.reload()
      await page.locator('[data-action="first_continue"]').waitFor()
      if (width === 1440) {
        const theme = () => page.locator('.chat-ai').evaluate(el => {
          const opening = el.querySelector('p')
          const css = getComputedStyle(opening)
          const shape = el.querySelector('.mark').getBoundingClientRect()
          return { html: el.innerHTML.replace(opening.textContent, ''), color: css.color, font: css.font, lineHeight: css.lineHeight, width: shape.width, height: shape.height }
        })
        styles.A = await theme()
        await page.screenshot({ path: `${artifactDir}/chat-A-desktop.png` })
        await use(page, 'condition-B')
        await stage(page, 'screening')
        assert.equal(await page.locator(':checked').count(), 0)
        await fill(page, screening)
        await submit(page, 'start')
        await fill(page, pretest)
        await submit(page, 'pretest')
        await use(page, 'scenario')
        await use(page, 'first')
        await page.locator('[data-action="first_continue"]').waitFor()
        styles.B = await theme()
        assert.deepEqual(styles.A, styles.B)
        await page.screenshot({ path: `${artifactDir}/chat-B-desktop.png` })
      }
      await use(page, 'first_continue')
      await assertPart(page, 'prs', width)
      assert.equal(await page.locator('fieldset').count(), 6)
      assert.equal(await page.locator('[name="scenario_identification"]').count(), 0)
      await fill(page, prs)
      await submit(page, 'prs')
      await assertPart(page, 'chat_followup', width)
      assert.deepEqual(await page.locator('.disclosure-instructions p').allTextContents(), currentPack.disclosure_hint.split('\n\n'))
      assert.equal(await page.locator('[data-form="disclosure"] button').isDisabled(), true)
      assert.equal(await page.locator(':checked').count(), 0)
      const style = await page.locator('.disclosure .choice').evaluateAll(options => options.map(option => {
        const css = getComputedStyle(option)
        return [option.offsetWidth, option.offsetHeight, css.color, css.backgroundColor, css.fontSize]
      }))
      assert.deepEqual(style[0], style[1])
      assert.equal(await page.locator('[name="scenario_identification"]').count(), 0)
      const disclosure = [360, 390].includes(width) ? 0 : 1
      await fill(page, { disclosure_choice: 1 - disclosure })
      await stage(page, 'chat_followup')
      await fill(page, { disclosure_choice: disclosure })
      await submit(page, 'disclosure')
      await assertPart(page, 'posttest', width)
      assert.equal(await page.locator('fieldset, input[type=number]').count(), 7)
      assert.equal(await page.locator('[name="scenario_identification"]').count(), 7)
      assert.equal(await page.locator('[name="scenario_identification"]:checked').count(), 0)
      assert.match(await page.locator('label').filter({ has: page.locator('[name="scenario_identification"][value="4"]') }).innerText(), /보통이다/)
      await fill(page, posttest)
      await submit(page, 'posttest')
      await stage(page, 'posttest')
      await fill(page, { ...currentPosttest, age: 17 })
      await submit(page, 'posttest')
      await stage(page, 'posttest')
      await fill(page, currentPosttest)
      await submit(page, 'posttest')
      await assertPart(page, 'completed', width)
      assert.equal(await page.locator('textarea').count(), 0)
      assert.match(await page.locator('main h1').innerText(), /완료/)
      assert.equal(await page.locator('.demo-strip').isVisible(), true)
      await use(page, 'reset')
      await stage(page, 'screening')
      assert.equal(await page.locator(':checked').count(), 0)
      await use(page, 'withdraw_confirm')
      await page.getByRole('dialog').waitFor()
      await use(page, 'cancel_withdraw')
      assert.equal(await page.getByRole('dialog').isVisible(), false)
      assert.deepEqual(unexpected, [])
      await page.close()
      const completedCondition = width === 1440 ? 'B' : condition
      console.log(`PASS ${width}px condition ${completedCondition}, disclosure ${disclosure}, full demo`)
    }
  } finally {
    if (demo) await new Promise(resolve => demo.close(resolve))
  }

  const f = await fixture({ secure: false, assign: () => 'A', runPack: {
    ...currentPack, release_status: 'approved', stimulus_version: version, questionnaire_version: 'qa-ko-v11'
  } })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${f.base}/study/pilot#invite=${f.invite('pilot')}`)
    await stage(page, 'screening')
    await fill(page, screening)
    await submit(page, 'start')
    await stage(page, 'pretest')
    assert.equal(new URL(page.url()).hash, '')
    assert.equal(await page.locator('.demo-strip').count(), 0)
    assert.equal(await page.locator('.language-switch').count(), 0)
    await fill(page, pretest)
    await submit(page, 'pretest')
    await stage(page, 'scenario')
    await page.reload()
    await stage(page, 'scenario')
    await use(page, 'scenario')
    await use(page, 'first')
    await page.locator('[data-action="first_continue"]').waitFor()
    await page.reload()
    await page.locator('[data-action="first_continue"]').waitFor()
    await use(page, 'first_continue')
    await page.reload()
    await stage(page, 'prs')
    await fill(page, prs)
    await submit(page, 'prs')
    await stage(page, 'chat_followup')
    await fill(page, { disclosure_choice: 1 })
    assert.equal(exportRows(f.stores.pilot, version, false)[0].disclosure_choice, undefined)
    await page.reload()
    await stage(page, 'chat_followup')
    assert.equal(await page.locator(':checked').count(), 0)
    await fill(page, { disclosure_choice: 0 })
    await submit(page, 'disclosure')
    await stage(page, 'posttest')
    await page.reload()
    await stage(page, 'posttest')
    const route = '**/api/study/pilot/posttest'
    await page.route(route, request => request.abort('internetdisconnected'))
    await fill(page, currentPosttest)
    await submit(page, 'posttest')
    await page.locator('[data-action="retry"]').waitFor()
    await stage(page, 'posttest')
    assert.equal(exportRows(f.stores.pilot, version, false)[0].status, 'in_progress')
    await page.unroute(route)
    await use(page, 'retry')
    await stage(page, 'pilot_feedback')
    await page.reload()
    await stage(page, 'pilot_feedback')
    await fit(page)
    assert.ok(await page.getByText(currentPack.pilot_feedback.question, { exact: true }).isVisible())
    await page.locator('textarea').fill('가상 환자의 상황을 생각했습니다.')
    await submit(page, 'pilot_feedback')
    await stage(page, 'completed')
    await page.reload()
    await stage(page, 'completed')
    const row = exportRows(f.stores.pilot, version, false)[0]
    assert.deepEqual([row.disclosure_choice, row.perceived_empathy, row.scenario_identification, row.pilot_disclosure_reason, row.status],
      [0, 0, 4, '가상 환자의 상황을 생각했습니다.', 'completed'])
    await page.close()
    console.log('PASS F04/F09/F12/S04 — browser study refreshes and offline submit recovery against a temporary database')
  } finally {
    await f.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
