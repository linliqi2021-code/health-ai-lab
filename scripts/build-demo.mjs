import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const { pilot_feedback, ...pack } = JSON.parse(await readFile(new URL('../materials/stimuli.ko.v1.3.json', import.meta.url), 'utf8'))
const chineseCopy = JSON.parse(await readFile(new URL('../materials/stimuli.zh-CN.demo.json', import.meta.url), 'utf8'))
const retainedKeys = new Set([
  'locale', 'brand', 'stimulus_version', 'questionnaire_version', 'presentation_version', 'release_status',
  'id', 'type', 'scale', 'reference'
])

function translateCopy(source, translation, path) {
  if (typeof source === 'string' && typeof translation === 'string' && translation.trim()) return translation
  if (Array.isArray(source) && Array.isArray(translation) && source.length === translation.length) {
    return source.map((entry, index) => translateCopy(entry, translation[index], `${path}[${index}]`))
  }
  if (source && typeof source === 'object' && !Array.isArray(source) &&
      translation && typeof translation === 'object' && !Array.isArray(translation)) {
    const keys = Object.keys(source).filter(key => !retainedKeys.has(key) && !(key === 'unit' && path.startsWith('stimuli.report.rows[')) &&
      typeof source[key] !== 'number' && typeof source[key] !== 'boolean')
    if (Object.keys(translation).length === keys.length && keys.every(key => Object.hasOwn(translation, key))) {
      return { ...source, ...Object.fromEntries(keys.map(key => [
        key, translateCopy(source[key], translation[key], `${path}.${key}`)
      ])) }
    }
  }
  throw new Error(`Missing or invalid Chinese demo copy at ${path}`)
}

const chinesePack = { ...translateCopy(pack, chineseCopy, 'stimuli'), locale: 'zh-CN' }
const output = resolve(process.argv[2] ?? 'dist')
await mkdir(join(output, 'demo'), { recursive: true })
await mkdir(join(output, 'preview'), { recursive: true })
const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; base-uri \'none\'; form-action \'none\'; connect-src \'none\'">'
const page = html.replace('</head>', `${policy}</head>`)
await writeFile(join(output, 'index.html'), page)
await writeFile(join(output, 'demo', 'index.html'), page.replaceAll('="./', '="../'))
const preview = page.replaceAll('="./', '="../')
  .replaceAll('생성형 AI와 커뮤니케이션 연구 · Health AI Lab · liogi', 'AI 건강정보 상담 경험 연구')
  .replace('가상의 AI 건강정보 상담을 체험하는 Health AI Lab 연구 시연', 'AI 건강정보 상담 경험 연구')
await writeFile(join(output, 'preview', 'index.html'), preview)
await writeFile(join(output, 'demo-material.mjs'), `export default ${JSON.stringify(pack, null, 2)}\nexport const chinese = ${JSON.stringify(chinesePack, null, 2)}\n`)
for (const name of ['demo.mjs', 'flow.mjs', 'study-ui.mjs', 'styles.css']) {
  await copyFile(new URL(`../web/${name}`, import.meta.url), join(output, name))
}
console.log(`Static demo built at ${output}`)
