// Fast checks run before every release and in GitHub Actions: every script parses, the preview shell matches the main shell,
// and every element the engine looks up exists in the SkyView markup (so the engine and its UI never drift apart).
import { readFileSync, existsSync, readdirSync } from 'node:fs';
const fail = m => { console.error('✗ ' + m); process.exitCode = 1; };
import { Script } from 'node:vm';
const parse = (name, code) => { try { new Script(code.replace(/\bimport\(/g, 'imp('), { filename: name }); } catch (e) { fail(`${name}: ${e.message}`); } };   // parsed as a real script (a stray top-level `return` fails here, as it would in the browser)
const dirs = ['engine/next', ...readdirSync('engine').filter(d => /^\d+\.\d+\.\d+$/.test(d)).map(d => 'engine/' + d)];
for (const d of dirs){
  for (const f of ['skyview-engine.js', 'skyview-ui.js', 'skyview.css']) if (!existsSync(`${d}/${f}`)) fail(`${d}/${f} missing`);
  const eng = readFileSync(`${d}/skyview-engine.js`, 'utf8'), ui = readFileSync(`${d}/skyview-ui.js`, 'utf8');
  parse(`${d}/skyview-engine.js`, eng); parse(`${d}/skyview-ui.js`, ui);
  const ids = new Set([...ui.matchAll(/id="([A-Za-z0-9]+)"/g)].map(m => m[1]));
  const made = new Set([...eng.matchAll(/\.id = '([A-Za-z0-9]+)'|id="([A-Za-z0-9]+)"/g)].map(m => m[1] || m[2]));   // elements the engine creates itself
  for (const m of new Set([...eng.matchAll(/getElementById\('([A-Za-z0-9]+)'\)/g)].map(m => m[1]))) if (!ids.has(m) && !made.has(m)) fail(`${d}: engine uses #${m} but the markup has no such element`);
  const ver = (ui.match(/const VERSION = '([^']+)'/) || [])[1]; if (ver !== d.split('/')[1]) fail(`${d}: skyview-ui.js says VERSION '${ver}'`);
}
for (const h of ['shell/index.html', 'preview/index.html', 'index.html']){
  if (!existsSync(h)){ fail(h + ' missing'); continue; }
  const s = readFileSync(h, 'utf8'); [...s.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].forEach((m, i) => parse(`${h} script ${i}`, m[1]));
}
// the Lab copy (lab/): its own engine copy and page must parse too
if (existsSync('lab/engine/skyview-ui.js')){
  for (const f of ['skyview-engine.js', 'skyview-ui.js']) parse('lab/engine/' + f, readFileSync('lab/engine/' + f, 'utf8'));
  const s = readFileSync('lab/index.html', 'utf8'); [...s.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].forEach((m, i) => parse(`lab/index.html script ${i}`, m[1]));
}
if (existsSync('preview/index.html') && readFileSync('preview/index.html', 'utf8') !== readFileSync('shell/index.html', 'utf8')) fail('preview/index.html differs from shell/index.html (run tools/build.sh)');
// a "// comment" that has swallowed the code after it (a lost line break): the script still parses, but that code never runs.
// This has silently switched off a setting and a light before, so it fails the check.
for (const f of ['engine/next/skyview-engine.js', 'engine/next/skyview-ui.js', 'shell/index.html', 'lab/index.html', 'lab/engine/skyview-engine.js', 'lab/engine/skyview-ui.js']){
  if (!existsSync(f)) continue;
  readFileSync(f, 'utf8').split('\n').forEach((l, i) => { const m = l.match(/(?<![:'"`\/])\s\/\/\s(.*)$/); if (m && /[;}]\s*$/.test(m[1]) && /( = |\w\(|=> )/.test(m[1])) fail(`${f}:${i + 1}: code after a // comment never runs: …${m[1].slice(-70)}`); });
}
const st = JSON.parse(readFileSync('engine/stable.json', 'utf8')); if (!existsSync(`engine/${st.version}/skyview-engine.js`)) fail(`stable.json points at ${st.version}, which isn't released`);
console.log(process.exitCode ? 'checks FAILED' : `checks passed (${dirs.join(', ')})`);
