import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const pack = JSON.parse(await readFile(new URL('../materials/stimuli.ko.json', import.meta.url), 'utf8'))
const output = resolve(process.argv[2] ?? 'dist')
await mkdir(join(output, 'demo'), { recursive: true })
const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
const policy = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; base-uri \'none\'; form-action \'none\'; connect-src \'none\'">'
const page = html.replace('</head>', `${policy}</head>`)
await writeFile(join(output, 'index.html'), page)
await writeFile(join(output, 'demo', 'index.html'), page.replaceAll('="./', '="../'))
await writeFile(join(output, 'demo-material.mjs'), `export default ${JSON.stringify(pack, null, 2)}\n`)
for (const name of ['demo.mjs', 'flow.mjs', 'study-ui.mjs', 'styles.css']) {
  await copyFile(new URL(`../web/${name}`, import.meta.url), join(output, name))
}
console.log(`Static demo built at ${output}`)
