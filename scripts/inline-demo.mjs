// Turns client/dist-demo into one self-contained HTML page (reports/demo/index.html).
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'client/dist-demo/assets';
const files = readdirSync(dir);
const js = files.filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
const css = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
const safeJs = js.replace(/<\/script/gi, '<\\/script');
const html = `<meta charset="utf-8">
<title>AI World Demo</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0e1623">
<style>
html,body{height:100%;background:#0e1623;color:#e8eef6}
${css.replace(/<\/style/gi, '<\\/style')}
</style>
<div id="root"></div>
<script type="module">
${safeJs}
</script>
`;
mkdirSync('reports/demo', { recursive: true });
writeFileSync('reports/demo/index.html', html);
console.log(`reports/demo/index.html ${(html.length / 1024).toFixed(0)} KB`);
