import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createDemoServer } from '../scripts/demo-server.mjs'
import { currentPosttest, pack, pretest, prs, screening } from './fixture.mjs'

const chinese = JSON.parse(await readFile(new URL('../materials/stimuli.zh-CN.demo.json', import.meta.url), 'utf8'))
let server
let browser

try {
  let base = process.argv[2]
  if (!base) {
    execFileSync(process.execPath, ['scripts/build-demo.mjs'])
    server = createDemoServer()
    await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject))
    base = `http://127.0.0.1:${server.address().port}/`
  }
  const { origin } = new URL(base)
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
  await mkdir('test-results', { recursive: true })

  for (const [width, condition, disclosure] of [[360, 'B', 0], [1440, 'A', 1]]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'zh-CN' })
    try {
      const page = await context.newPage()
      const issues = []
      page.on('pageerror', error => issues.push(error.message))
      page.on('console', message => { if (message.type() === 'error') issues.push(message.text()) })
      page.on('requestfailed', request => issues.push(`Failed: ${request.url()}`))
      page.on('response', response => { if (!response.ok() && response.status() >= 400) issues.push(response.url()) })
      page.on('request', request => {
        if (request.method() !== 'GET' || new URL(request.url()).origin !== origin) issues.push(request.url())
      })
      const fit = async () => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      const stage = async name => {
        await page.locator(`[data-stage="${name}"]`).waitFor()
        await fit()
      }
      const language = async key => {
        const lang = key === 'zh' ? 'zh-CN' : 'ko'
        const button = page.locator(`button[data-language="${key}"]`)
        await button.click()
        assert.equal(await button.getAttribute('aria-pressed'), 'true')
        assert.equal(await page.locator('html').getAttribute('lang'), lang)
        if (key === 'zh') {
          assert.doesNotMatch((await page.locator('body').innerText()).replace('한국어', ''), /[가-힣]/u)
        }
        await fit()
      }
      const radio = (name, value) => page.locator(`input[type="radio"][name="${name}"][value="${value}"]`)
      const check = async values => {
        for (const [name, value] of Object.entries(values)) {
          if (name === 'age') await page.locator('#age').fill(String(value))
          else await radio(name, value).check()
        }
      }
      const act = name => page.locator(`button[data-action="${name}"]`).click()
      const submit = name => page.locator(`[data-form="${name}"] button[type="submit"]`).click()

      await page.goto(base)
      await page.getByRole('link', { name: '시연 시작하기' }).waitFor()
      assert.equal(await page.locator('html').getAttribute('lang'), 'ko')
      await language('zh')
      if (width === 1440) await page.screenshot({ path: 'test-results/bilingual-home-desktop.png' })
      await page.getByRole('link', { name: '开始演示' }).click()
      await stage('screening')
      assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
      if (condition === 'B') await act('condition-B')
      assert.equal(await page.locator('input:checked').count(), 0)
      await radio('consent', 1).check()
      await submit('start')
      await stage('screening')
      assert.equal(await page.locator('#status').innerText(), chinese.ui.required)
      await language('ko')
      assert.equal(await page.locator('#status').innerText(), pack.ui.required)
      assert.ok(await radio('consent', 1).isChecked())
      await language('zh')
      await check(screening)
      await submit('start')
      await stage('pretest')
      await radio('orientation', 1).check()
      await language('ko')
      assert.ok(await radio('orientation', 1).isChecked())
      assert.ok(await page.getByText(pack.pretest[0].text, { exact: true }).isVisible())
      await language('zh')
      await check(pretest)
      await submit('pretest')
      await stage('scenario')
      assert.equal(await page.locator('main .report-table tbody tr').count(), 4)
      assert.deepEqual(await page.locator('main .report-table thead th').allTextContents(), ['检查项目', '检查结果', '单位', '参考范围', '判定'])
      await act('open_report')
      assert.ok(await page.locator('#report-dialog').isVisible())
      await page.keyboard.press('Escape')
      await page.locator('[name="scenario_confirmed"]').check()
      await language('ko')
      assert.ok(await page.locator('[name="scenario_confirmed"]').isChecked())
      await language('zh')
      await act('scenario')
      await stage('chat_first_ready')
      await act('first')
      await page.locator('[data-action="first_continue"]').waitFor()
      await language('ko')
      assert.deepEqual(await page.locator('.ai-text p').allTextContents(), [
        pack.first_reply_opening[condition], ...pack.shared_medical_paragraphs
      ])
      await language('zh')
      assert.deepEqual(await page.locator('.ai-text p').allTextContents(), [
        chinese.first_reply_opening[condition], ...chinese.shared_medical_paragraphs
      ])
      await act('first_continue')
      await stage('prs')
      await check(prs)
      await submit('prs')
      await stage('chat_followup')
      await page.locator('.composer.second').waitFor()
      assert.equal(await page.locator('[data-form="disclosure"] button').isDisabled(), true)
      await radio('disclosure_choice', disclosure).check()
      await language('ko')
      assert.ok(await radio('disclosure_choice', disclosure).isChecked())
      assert.equal(await page.locator('[data-form="disclosure"] button').isEnabled(), true)
      await language('zh')
      if (width === 360) await page.locator('.composer.second').screenshot({ path: 'test-results/bilingual-disclosure-mobile.png' })
      await submit('disclosure')
      await stage('posttest')
      await page.reload()
      await stage('posttest')
      assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
      assert.equal(await page.locator(`[data-action="condition-${condition}"]`).getAttribute('aria-pressed'), 'true')
      await check({ ...currentPosttest, age: 128 })
      await language('ko')
      assert.equal(await page.locator('#age').inputValue(), '128')
      assert.ok(await radio('perceived_empathy', 0).isChecked())
      await language('zh')
      assert.equal(await page.locator('#age-check').innerText(), chinese.ui.age_invalid)
      await submit('posttest')
      await stage('posttest')
      await page.locator('#age').fill('18')
      await submit('posttest')
      await stage('completed')
      assert.ok(await page.getByRole('heading', { name: chinese.ui.complete }).isVisible())
      await language('ko')
      assert.ok(await page.getByRole('heading', { name: pack.ui.complete }).isVisible())
      assert.ok(await page.evaluate(() => !localStorage.length && !sessionStorage.length))
      assert.deepEqual(await context.cookies(), [])
      assert.deepEqual(issues, [])
      console.log(`PASS ${width}px bilingual condition ${condition}, disclosure ${disclosure}, drafts and refresh`)
    } finally {
      await context.close()
    }
  }
} finally {
  if (browser) await browser.close()
  if (server) await new Promise(resolve => server.close(resolve))
}
