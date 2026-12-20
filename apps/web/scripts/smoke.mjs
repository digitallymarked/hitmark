// npm run web:test · set SHOTS_DIR for full-page render evidence.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { serveDist } from './serve-dist.mjs';

const shots = process.env.SHOTS_DIR;
if (shots) await mkdir(shots, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ headless: true });
const url = server.base;
const guide = await (await fetch(url + '/llms.txt')).text();
assert.match(guide, /^# hitmark/);
assert.match(guide, /npm install -D hitmark/);

async function run(width, colorScheme) {
  const touch = width < 768;
  const page = await browser.newPage({ viewport: { width, height: touch ? 844 : 900 }, colorScheme,
    reducedMotion: touch ? 'reduce' : 'no-preference', hasTouch: touch, isMobile: touch,
    permissions: ['clipboard-read', 'clipboard-write'] });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  const el = s => page.locator(s);
  const act = s => touch ? el(s).tap() : el(s).click();
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  async function layout(view) {
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => {
      const a = document.querySelector('.brand').getBoundingClientRect();
      const b = document.querySelector('.audience-switch').getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth && a.right <= b.left && b.right <= innerWidth;
    }));
    if (shots && width !== 320) await page.screenshot({ fullPage: true, path: join(shots, `${view}-${width}-${colorScheme}.png`) });
  }
  await page.goto(url + '/');
  await expect(el('.site-header a')).toHaveCount(1);
  await expect(el('.site-header input')).toHaveCount(2);
  await expect(el('#examples article h3')).toHaveText(['Point', 'Area', 'Copy edit', 'History', 'Copy or export']);
  await expect(el('#point .pin')).toBeVisible();
  await expect(el('#area .box')).toBeVisible();
  await expect(el('#rounds summary')).toContainText('Round 1');
  const header = await el('#point header').boundingBox();
  const demo = await el('#point .demo').boundingBox();
  assert(touch ? demo.y >= header.y + header.height : demo.x >= header.x + header.width);
  await layout('human');
  // Export works before any other interaction.
  await act('[data-format=json]');
  await expect(el('#handoff [role=status]')).toHaveText('Copied');
  const seed = JSON.parse(await clip());
  assert.deepEqual(seed.annotations.map(n => n.kind), ['point', 'area', 'text']);
  assert.equal(seed.annotations[1].targets.length, 2);
  if (touch) await act('#point-2');
  else await el('#point-2').press('Enter');
  await expect(el('#point-2')).toHaveAttribute('aria-pressed', 'true');
  await el('#point input').fill('Include tax');
  await act('#area-2');
  await expect(el('#area [aria-pressed=true]')).toHaveCount(3);
  await el('#area-1').press('Space');
  await expect(el('#area [aria-pressed=true]')).toHaveCount(1);
  if (!touch) {
    await el('#area-2').dragTo(el('#area-0'));
    await expect(el('#area [aria-pressed=true]')).toHaveCount(3);
  }
  await el('#edit input').fill('Renews tomorrow');
  await act('#complete');
  await expect(el('#current')).toHaveText('Round 3');
  await el('#edit input').fill('Renews next week');
  await el('summary').first().press('Enter');
  await expect(el('details').first()).toContainText('Renews tomorrow');
  await act('details[open] button');
  await expect.poll(clip).toContain('+ Renews tomorrow');
  await act('[data-format=md]');
  await expect.poll(clip).toContain('+ Renews next week');
  assert.match(await clip(), /Include tax/);
  const download = page.waitForEvent('download');
  await act('[data-format=zip]');
  const path = await (await download).path();
  const file = name => execFileSync('unzip', ['-p', path, name], { encoding: 'utf8' });
  assert.match(file('notes.md'), /Renews next week/);
  const notes = JSON.parse(file('batch.json')).annotations;
  assert.equal(notes[0].targets[0].selector, '#point-2');
  assert.equal(notes[1].targets.length, touch ? 1 : 3);
  assert.equal(notes[2].edit.after, 'Renews next week');
  await el('[role=tab]').first().press('End');
  await expect(el('[role=tabpanel]:visible')).toContainText('npx hitmark serve');
  await page.keyboard.press('Home');
  await expect(el('[role=tabpanel]:visible')).toContainText('import.meta.env.DEV');
  await el('[value=human]').press('ArrowRight');
  await expect(page).toHaveURL(url + '/agent');
  await expect(el('#examples')).toBeHidden();
  await page.keyboard.press('Home');
  await expect(el('#examples')).toBeVisible();
  await page.goBack();
  await expect(el('.agent')).toBeVisible();
  for (const route of ['/agent', '/#agent']) {
    assert.equal((await page.goto(url + route)).status(), 200);
    await expect(el('[value=agent]')).toBeChecked();
    await expect(el('.agent pre')).toBeVisible();
    assert.equal(await el('.agent code').textContent(), guide);
  }
  await layout('agent');
  await act('.agent [data-copy]');
  await expect.poll(clip).toBe(guide);
  await act('[value=human]');
  await expect(el('#rounds summary').first()).toContainText('Round 2');
  await expect(el('#rounds summary')).toHaveCount(2);
  await el('summary').first().press('Enter');
  await expect(el('details').first()).toContainText('Renews tomorrow');
  await page.evaluate(() => { document.documentElement.style.zoom = '200%'; });
  if (!touch) assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.evaluate(() => { document.documentElement.style.zoom = ''; document.documentElement.dir = 'rtl'; });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS ${width} ${colorScheme}: layout, five examples, clipboard, ZIP contents, tabs, routing, guide`);
}
try {
  for (const scheme of ['light', 'dark']) for (const width of [1440, 390, 320]) await run(width, scheme);
} finally {
  await browser.close();
  server.close();
}
