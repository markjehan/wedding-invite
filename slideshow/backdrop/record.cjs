// Films the video wall one frame at a time: render(t) draws each frame from the clock, so every
// frame is exact and the loop closes perfectly. Frames are drawn at twice the size and shrunk by
// ffmpeg, which keeps the script lettering smooth on the wall.
//
//   1. python -m http.server 8765            (from the slideshow folder)
//   2. chrome --headless=new --remote-debugging-port=9333 --user-data-dir=<empty folder> about:blank
//   3. node record.cjs <frames folder> [seconds]
// Playwright cannot launch Chrome on this computer, so it connects to the one started by hand.
const pw = require(process.env.LOCALAPPDATA + '/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright');
const fs = require('fs');
const [, , out, seconds = '48'] = process.argv;
const FPS = 30;
fs.mkdirSync(out, { recursive: true });

(async () => {
  const b = await pw.chromium.connectOverCDP(process.env.CDP || 'http://127.0.0.1:9333');
  const c = await b.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 2 });
  const p = await c.newPage();
  p.on('pageerror', e => console.log('PAGEERR', String(e).slice(0, 200)));
  await p.goto((process.env.SITE || 'http://127.0.0.1:8765/backdrop/') + '?still');
  await p.evaluate(() => window.ready);
  const n = Math.round(+seconds * FPS), t0 = Date.now();
  for (let i = 0; i < n; i++) {
    await p.evaluate(t => render(t), i / FPS);
    await p.screenshot({ path: `${out}/f${String(i).padStart(5, '0')}.png` });
    if (i % 150 === 0) console.log('frame', i, 'of', n, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  await c.close();
  await b.close().catch(() => {});
})().catch(e => { console.error(e); process.exit(1); });
