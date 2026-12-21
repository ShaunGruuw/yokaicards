// Dev helper: screenshots the running dev server in a headless browser.
//
//   npm run shots -- gallery [all]      gallery screen (all = reveal every card)
//   npm run shots -- battle             Yokai battle mat on a phone: setup, then Auto plays (battle-*.png)
//   npm run shots -- flow               home → open → reveal → new cards → home → gallery → card viewer
//   COUNT=10 npm run shots -- flow      same with Open 10
//   FROM_BACK=1 npm run shots -- flow   open the pack from its back (cards come out face down)
//   PACK=2 npm run shots -- flow        pick the second pack design on the home carousel first
//
// Needs the admin dev server running (npm run dev; URL=http://localhost:3001/ for another port). Uses the installed Edge or Chrome (no browser download).

import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';

const BASE = process.env.URL ?? 'http://localhost:3000/';
const mode = process.argv[2] ?? 'flow';
const out = 'shots';
mkdirSync(out, { recursive: true });

const browsers = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
];
const executablePath = browsers.find((p) => existsSync(p));
if (!executablePath) throw new Error('No Chrome/Edge found');

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
page.on('console', (m) => console.log(`[page] ${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => console.log(`[page error] ${e.message}`));
// DAY=1 starts the app in day mode.
if (process.env.DAY === '1') await page.evaluateOnNewDocument(() => {
  try {
    // Every game's theme key (storagePrefix + ':theme').
    for (const prefix of ['yokai-cards']) localStorage.setItem(`${prefix}:theme`, 'day');
  } catch {
    /* about:blank before navigation */
  }
});
// LANG_ID=ja starts the app in that language.
if (process.env.LANG_ID) await page.evaluateOnNewDocument((lang) => {
  try {
    for (const prefix of ['yokai-cards']) localStorage.setItem(`${prefix}:language`, lang);
  } catch {
    /* about:blank before navigation */
  }
}, process.env.LANG_ID);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Drag horizontally. `hold` pauses before letting go (no fling), like turning something deliberately. */
async function drag(x, y, dx, steps, hold = 0) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x + (dx * i) / steps, y);
    await wait(16);
  }
  if (hold) await wait(hold);
  await page.mouse.up();
}

try {
  if (mode === 'pack') {
    // npm run shots -- pack     the unopened pack, straight on and turned a little
    const w = Number(process.env.W ?? 390), h = Number(process.env.H ?? 844);
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
    await page.goto(`${BASE}#/open?count=1&pack=${process.env.PACK_ID ?? 'set1-fire'}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('body[data-state="PackFocused"]', { timeout: 20000 });
    await wait(800);
    await page.screenshot({ path: `${out}/pack-front.png` });
    await page.mouse.move(w * 0.02, h * 0.5);
    await wait(900);
    await page.screenshot({ path: `${out}/pack-tilted.png` });
    await page.mouse.move(w * 0.98, h * 0.5);
    await wait(900);
    await page.screenshot({ path: `${out}/pack-tilted-other.png` });
    // Mid-spin: grab the pack body and hold it partly turned.
    await page.mouse.move(w / 2, h * 0.6);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(w / 2 + i * 6, h * 0.6);
      await wait(20);
    }
    await wait(200);
    await page.screenshot({ path: `${out}/pack-spin-a.png` });
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(w / 2 + 48 + i * 6, h * 0.6);
      await wait(20);
    }
    await wait(200);
    await page.screenshot({ path: `${out}/pack-spin-b.png` });
    await page.mouse.up();
    console.log(`saved ${out}/pack-*.png`);
  } else if (mode === 'battle') {
    // npm run shots -- battle      the battle mat on a phone (W/H for viewport size): setup, then
    // Auto plays; shots at a few moments (battle-1… ).
    const w = Number(process.env.W ?? 390), h = Number(process.env.H ?? 844);
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: w < h, hasTouch: false });
    await page.goto(`${BASE}#/battle`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.bt3-mode.random', { timeout: 20000 });
    await page.click('.bt3-mode.random');
    await page.waitForSelector('[data-level]', { timeout: 20000 });
    await page.click('[data-level]');
    await page.waitForSelector('.bt3-start', { timeout: 20000 });
    await page.screenshot({ path: `${out}/battle-pick.png` });
    await page.click('.bt3-start');
    await wait(2500);
    await page.screenshot({ path: `${out}/battle-1.png` });
    await page.click('.bt3-menu');
    await page.click('[data-auto]');
    const shots = Number(process.env.SHOTS ?? 4);
    for (let i = 2; i < 2 + shots; i++) {
      await wait(Number(process.env.MS ?? 2600));
      await page.screenshot({ path: `${out}/battle-${i}.png` });
    }
    console.log(`saved ${out}/battle-pick.png, ${out}/battle-1…${1 + shots}.png`);
  } else if (mode === 'battle-play') {
    // npm run shots -- battle-play     plays the mat by hand with the mouse: drags a yokai to the
    // Active spot, Ready, then each turn drags yokai to the Bench and ki to the Active, taps it and
    // attacks. Uses the screen's dev-only window.__battle handle to find the cards. Shots: play-*.png.
    const w = Number(process.env.W ?? 390), h = Number(process.env.H ?? 844);
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await page.goto(`${BASE}#/battle`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.bt3-mode.random', { timeout: 20000 });
    await page.click('.bt3-mode.random');
    await page.waitForSelector('[data-level]', { timeout: 20000 });
    await page.click('[data-level]');
    await page.waitForSelector('.bt3-start', { timeout: 20000 });
    await page.click('.bt3-start');
    // You VS NPC, then the roll for who goes first, then setup.
    await page.waitForSelector('.bt3-dice.on', { timeout: 20000 });
    await wait(1500);
    await page.screenshot({ path: `${out}/play-0-dice.png` });
    await page.waitForFunction(() => window.__battle.battle.state.phase === 'setup' && !window.__battle.busy, { timeout: 20000 });
    await wait(700);
    await page.screenshot({ path: `${out}/play-0-setup.png` });
    const S = (fn, ...a) => page.evaluate(fn, ...a);
    const center = (sel) => S((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
    const drag = async (from, to) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
      await wait(120);
      await page.mouse.up();
      await wait(700);
    };
    /** A hand card of this kind: its screen position. */
    const handCard = (kind) => S((kind) => {
      const B = window.__battle;
      const items = B.handItems();
      for (const it of items) {
        const i = B.handIndex(it.key);
        if (B.battle.def(B.battle.state.players[0].hand[i]).kind === kind) { const r = B.table.rectOf('hand', it.key); return { x: r.x - r.w * 0.3, y: r.y }; }
      }
      return null;
    }, kind);
    const state = () => S(() => { const b = window.__battle.battle; const s = b.state; return { phase: s.phase, turn: s.turn, current: s.current, mine: !window.__battle.busy && s.phase !== 'over' && (s.phase === 'promote' ? s.promote.players[0] === 0 : s.current === 0), bench: s.players[0].bench.length, ki: s.players[0].ki, msg: document.querySelector('.bt3-msg')?.textContent }; });
    const shot = async (name) => { await page.screenshot({ path: `${out}/play-${name}.png` }); console.log('shot', name, JSON.stringify(await state())); };

    let y = await handCard('yokai');
    let endAsked = 0;
    await drag(y, await center('[data-zone="me-active"]'));
    // A second yokai on the far Bench spot: it should stay there after Ready.
    if ((y = await handCard('yokai'))) await drag(y, await center('[data-zone="me-bench-2"]'));
    await shot('1-setup');
    await page.click('.bt3-end');
    await wait(1100);
    await shot('1-start');
    for (let step = 0; step < 60; step++) {
      await wait(900);
      // Close anything shown to the player (a reveal, a card).
      if (await page.$('.bt3-ov')) { await shot('4-reveal'); await page.click('.bt3-ov [data-close]'); }
      const st = await state();
      if (st.phase === 'over') break;
      if (!st.mine) continue;
      if (st.phase === 'promote') {
        await page.click('.bt3-slot.pick');
        continue;
      }
      if (st.bench < 3 && (y = await handCard('yokai'))) await drag(y, await center(`[data-zone="me-bench-${st.bench}"]`));
      if ((await state()).ki) await drag(await center('[data-info="0"] .bt3-kinow'), await center('[data-zone="me-active"]'));
      if (st.turn < 9) await shot(`2-turn${st.turn}`);
      await page.click('[data-zone="me-active"]');
      await wait(400);
      const attack = await page.$('.bt3-focus.on .bt3-frow.go[data-attack]');
      if (st.turn < 9) await shot(`3-sheet${st.turn}`);
      if (attack) {
        await attack.click();
        // An attack gets the same question, since it ends the turn.
        await wait(300);
        if (await page.$('.bt3-ov [data-end]')) {
          if (!endAsked++) await shot('4-attackq');
          await page.click('.bt3-ov [data-end]');
        }
        // SEQ=1: a run of shots through the attack (jump, call, dice, hit, HP drain, next turn).
        if (process.env.SEQ && st.turn < 9) for (let k = 0; k < 8; k++) { await wait(450); await shot(`5-attack${st.turn}-${k}`); }
        await wait(300);
        // An attack that needs a target: tap the NPC's Active.
        if (await page.$('.bt3-slot.pick')) await page.click('.bt3-slot.pick');
      } else {
        if (await page.$('.bt3-focus.on')) await page.click('.bt3-focus.on > [data-close]');
        await page.click('.bt3-end');
        // "End your turn?" when something's still possible: shoot it once, then OK.
        await wait(300);
        if (await page.$('.bt3-ov [data-end]')) {
          if (!endAsked++) await shot('4-endturn');
          await page.click('.bt3-ov [data-end]');
        }
      }
    }
    await wait(3500);
    await shot('9-end');
    const mine = await S(() => window.__battle.battle.state.log.map((l) => l.text).filter((t) => /^Player (attaches|puts|slides|plays|retreats|moves)|^[^—].* uses /.test(t)));
    console.log(mine.join('\n'));
  } else if (mode === 'gallery') {
    // npm run shots -- gallery [all]
    await page.setViewport({ width: 1400, height: 1000, deviceScaleFactor: 1 });
    await page.goto(`${BASE}#/gallery${process.argv[3] === 'all' ? '?all' : ''}`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.gallery-grid .g-card', { timeout: 20000 });
    // The gallery scrolls inside the screen, so grow the viewport to fit it all, then wait for thumbnails.
    const height = await page.evaluate(() => document.querySelector('.gallery-screen').scrollHeight);
    await page.setViewport({ width: 1400, height, deviceScaleFactor: 1 });
    await page.waitForFunction(
      () => [...document.querySelectorAll('.g-card img')].every((i) => i.complete && i.naturalWidth > 0),
      { timeout: 120000 },
    );
    await page.screenshot({ path: `${out}/gallery.png` });
    console.log(`saved ${out}/gallery.png`);
  } else {
    // npm run shots -- flow      (COUNT=10 for the ten-pack flow, W/H for viewport size)
    const count = Number(process.env.COUNT ?? 1);
    // FROM_BACK=1 tears the pack open from its back, so the cards come out face down.
    const fromBack = process.env.FROM_BACK === '1';
    const w = Number(process.env.W ?? 390), h = Number(process.env.H ?? 844);
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: w < h, hasTouch: false });
    await page.goto(`${BASE}?reset#/`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.home .pack-label strong', { timeout: 20000 });
    await wait(1400);
    await page.screenshot({ path: `${out}/00-home.png` });

    // Spin the pack on the home carousel to see its back.
    const stageBox = await page.evaluate(() => {
      const r = document.querySelector('.pack-stage').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await drag(stageBox.x - 140, stageBox.y, 140, 10);
    await page.screenshot({ path: `${out}/00b-home-spinning.png` });
    await drag(stageBox.x, stageBox.y, 150, 10, 150);
    await wait(900);
    await page.screenshot({ path: `${out}/00c-home-back.png` });

    // PACK=2 picks the second pack design: swipe the empty space beside the pack once.
    const packIndex = Number(process.env.PACK ?? 1);
    for (let i = 1; i < packIndex; i++) {
      await drag(w * 0.92, stageBox.y + 120, -260, 10);
      await wait(800);
    }
    if (packIndex > 1) await page.screenshot({ path: `${out}/00d-home-pack${packIndex}.png` });
    // CLICK_BACK=1: click the neighbouring pack (to the left) to switch back to it.
    if (process.env.CLICK_BACK === '1') {
      await page.mouse.click(stageBox.x - 240, stageBox.y);
      await wait(900);
      await page.screenshot({ path: `${out}/00e-home-clicked-back.png` });
    }

    await page.click(`[data-open="${count}"]`);
    await page.waitForSelector('body[data-state="PackFocused"]', { timeout: 20000 });
    await wait(600);
    await page.screenshot({ path: `${out}/01-pack.png` });
    // Pack follows the pointer: move to the side to see it at an angle.
    await page.mouse.move(w * 0.95, h * 0.2);
    await wait(700);
    await page.screenshot({ path: `${out}/01b-pack-angle.png` });

    // Turn the unopened pack around, then back to the front.
    await drag(w / 2 - 140, h * 0.55, 290, 14, 150);
    await wait(900);
    await page.screenshot({ path: `${out}/01c-pack-back.png` });
    if (!fromBack) await drag(w / 2 - 140, h * 0.55, 290, 14, 150);
    await page.waitForFunction(() => window.__debug?.settled?.(), { timeout: 5000 });
    await wait(200);

    // Where the tear line is, in screen pixels (exposed by the app for testing).
    const tear = await page.evaluate(() => window.__debug?.tearLine());
    await page.mouse.move(tear.x0 + 5, tear.y);
    await page.mouse.down();
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(tear.x0 + ((tear.x1 - tear.x0) * 0.95 * i) / 24, tear.y);
      await wait(16);
      if (i === 11) await page.screenshot({ path: `${out}/02-tearing.png` });
    }
    await page.mouse.up();
    await wait(450);
    await page.screenshot({ path: `${out}/03-torn.png` });

    for (let p = 0; p < count; p++) {
      await page.waitForSelector('body[data-state="Revealing"]', { timeout: 60000 });
      await wait(250);
      if (p < 2) await page.screenshot({ path: `${out}/04-pack${p + 1}-stack.png` });
      if (p === 0) await page.screenshot({ path: `${out}/04b-face-down.png` });
      if (p === 0) {
        // Turn the whole stack by dragging beside it (below the cards), hold, screenshot, release.
        await page.mouse.move(w * 0.25, h * 0.86);
        await page.mouse.down();
        for (let k = 1; k <= 10; k++) {
          await page.mouse.move(w * 0.25 + k * 14, h * 0.86 - k * 2);
          await wait(16);
        }
        await wait(250);
        await page.screenshot({ path: `${out}/04f-stack-turned.png` });
        await page.mouse.up();
        await wait(700);
      }
      for (let i = 0; i < 5; i++) {
        if (p === 0) {
          // First pack: tap to flip, then a real drag gesture to send it away.
          const cx = w / 2, cy = h / 2;
          if (fromBack) {
            if (i === 0) {
              // Peek: drag the face-down card sideways to see its tier-coloured edge.
              await page.mouse.move(cx, cy);
              await page.mouse.down();
              for (let k = 1; k <= 8; k++) {
                await page.mouse.move(cx + k * 8, cy);
                await wait(16);
              }
              await wait(100);
              await page.screenshot({ path: `${out}/04e-peek.png` });
              await page.mouse.up();
              await wait(450);
            }
            if (i === 1) {
              // Slide to reveal: drag the face-down card most of the way across.
              await page.mouse.move(cx, cy);
              await page.mouse.down();
              for (let k = 1; k <= 12; k++) {
                await page.mouse.move(cx + k * 13, cy);
                await wait(16);
              }
              await page.screenshot({ path: `${out}/04g-slide-turning.png` });
              await wait(120);
              await page.mouse.up();
              await wait(500);
              await page.screenshot({ path: `${out}/04h-slid-face-up.png` });
            } else {
              await page.mouse.click(cx, cy);
              await wait(i === 0 ? 220 : 520);
            }
            if (i === 0) {
              await page.screenshot({ path: `${out}/04c-flipping.png` });
              await wait(300);
              await page.screenshot({ path: `${out}/04d-flipped.png` });
            }
          }
          await page.mouse.move(cx, cy);
          await page.mouse.down();
          for (let s = 1; s <= 6; s++) {
            await page.mouse.move(cx + s * 30, cy + s * 2);
            await wait(16);
          }
          if (i === 0) await page.screenshot({ path: `${out}/05-flick-drag.png` });
          await page.mouse.up();
        } else {
          // Keyboard through the rest: keep pressing until this pack is finished (the counter moves
          // on or the recap appears). Robust to slow rendering, where a press can land mid-slide.
          const nextLabel = `Pack ${p + 2} /`;
          for (let k = 0; k < 40; k++) {
            const done = await page.evaluate(
              (label) => !!document.querySelector('.recap') || !!document.querySelector('.pill')?.textContent?.startsWith(label),
              nextLabel,
            );
            if (done) break;
            await page.keyboard.press('ArrowRight');
            await wait(350);
          }
          break;
        }
        await wait(380);
        if (p === 0 && i === 4) await page.screenshot({ path: `${out}/06-pack-done.png` });
      }
    }

    // Recap of everything pulled, then Continue.
    await page.waitForSelector('.recap-continue', { timeout: 15000 });
    await wait(1600);
    await page.screenshot({ path: `${out}/06b-recap.png` });
    await page.evaluate(() => {
      const sc = document.querySelector('.recap-scroll');
      sc.scrollTo(0, sc.scrollHeight);
    });
    await wait(400);
    await page.screenshot({ path: `${out}/06c-recap-bottom.png` });
    await page.click('.recap-continue');

    // New cards fly into their gallery slots (or straight home if nothing was new).
    await page.waitForSelector('.gallery-screen, .home', { timeout: 15000 });
    if (await page.$('.gallery-footer')) {
      await wait(900);
      await page.screenshot({ path: `${out}/07-placing.png` });
      await page.waitForFunction(() => document.querySelector('.gallery-footer .btn')?.textContent === 'Continue', { timeout: 180000 });
      await page.evaluate(() => document.querySelector('.gallery-screen').scrollTo(0, 0));
      await wait(500);
      await page.screenshot({ path: `${out}/07-placed.png` });
      await page.click('.gallery-footer .btn');
    }
    await page.waitForSelector('.home', { timeout: 10000 });
    await wait(300);
    await page.screenshot({ path: `${out}/08-home-after.png` });

    await page.click('[data-nav="gallery"]');
    // Thumbnails load as they scroll into view, so bring the first owned card on screen.
    await page.waitForSelector('.g-card.owned', { timeout: 20000 });
    await page.evaluate(() => document.querySelector('.g-card.owned').scrollIntoView({ block: 'center' }));
    await page.waitForSelector('.g-card.owned img[src]', { timeout: 20000 });
    await wait(800);
    await page.screenshot({ path: `${out}/09-gallery.png` });

    await page.click('.g-card.owned');
    await wait(900);
    await page.screenshot({ path: `${out}/10-inspect.png` });
    await page.mouse.move(w / 2, h / 2);
    await page.mouse.down();
    for (let s = 1; s <= 10; s++) {
      await page.mouse.move(w / 2 + s * 12, h / 2 + s * 3);
      await wait(16);
    }
    await page.screenshot({ path: `${out}/11-inspect-turned.png` });
    await page.mouse.up();
    console.log(`saved flow screenshots to ${out}/`);
  }
} finally {
  await browser.close();
}
