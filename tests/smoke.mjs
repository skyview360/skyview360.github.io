// Smoke test for BOTH apps that use the SkyView engine. Opens each preview, opens SkyView over Melbourne and checks that it
// actually builds (the 3D page opens, the loading screen finishes) with no JavaScript errors. Run: node tests/smoke.mjs
import { chromium } from 'playwright';
const APPS = [
  { name: 'SkyView360 preview', url: 'https://skyview360.github.io/preview/?lat=-37.81&lon=144.96&name=Melbourne', open: null },
  { name: 'SkyView360 Lab', url: 'https://skyview360.github.io/lab/?lat=-37.81&lon=144.96&name=Melbourne', open: null },
  { name: 'Weather preview', url: 'https://benwintle73.github.io/throttle/weather-dev/', open: async page => page.evaluate(() => go3D()) },
];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bad = 0;
for (const app of APPS){
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }), errs = [];
  page.on('pageerror', e => errs.push(e.message));
  try {
    await page.goto(app.url, { waitUntil: 'load', timeout: 60000 });
    if (app.open){ await page.waitForFunction(() => typeof go3D === 'function', null, { timeout: 30000 }); await app.open(page); }
    await page.waitForFunction(() => { const p = document.getElementById('r3Page'), m = document.getElementById('r3Msg'); return p && p.classList.contains('open') && m && m.style.display === 'none'; }, null, { timeout: 120000 });
    const info = await page.evaluate(() => ({ engine: window.SkyView && window.SkyView.version, fault: (document.getElementById('r3Fault') || {}).textContent || '' }));
    if (info.fault) errs.push('SkyView fault box: ' + info.fault);
    await page.screenshot({ path: `tests/${app.name.replace(/\W+/g, '-')}.png` });
    console.log(`${errs.length ? '✗' : '✓'} ${app.name}: SkyView ${info.engine} opened${errs.length ? ' with errors:\n  ' + errs.join('\n  ') : ''}`);
  } catch (e){ errs.push(e.message); console.log(`✗ ${app.name}: ${e.message}\n  ${errs.join('\n  ')}`); }
  if (errs.length) bad++;
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
