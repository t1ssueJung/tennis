import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const docs = path.join(root, 'docs');
const source = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const scriptPath = source.match(/src="(\/assets\/[^\"]+\.js)"/)?.[1];
const cssPath = source.match(/href="(\/assets\/[^\"]+\.css)"/)?.[1];
if (!scriptPath || !cssPath) throw new Error('빌드 결과에서 JS 또는 CSS를 찾지 못했습니다.');
const script = fs.readFileSync(path.join(dist, scriptPath.slice(1)), 'utf8').replaceAll('</script', '<\\/script');
const css = fs.readFileSync(path.join(dist, cssPath.slice(1)), 'utf8').replaceAll('</style', '<\\/style');
const result = source
  .replace(/<link rel="stylesheet" crossorigin href="\/assets\/[^\"]+\.css">/, () => `<style>${css}</style>`)
  .replace(/<script type="module" crossorigin src="\/assets\/[^\"]+\.js"><\/script>/, () => `<script>window.COURT_PAGES_DEMO = true;</script>\n    <script type="module">${script}</script>`);
fs.mkdirSync(docs, { recursive: true });
fs.writeFileSync(path.join(docs, 'index.html'), result);
console.log(`Created docs/index.html (${(Buffer.byteLength(result) / 1024).toFixed(0)} KB)`);
