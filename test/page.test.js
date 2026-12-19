'use strict';
// index.html ↔ app.js ↔ style.css 연결 정합성(브라우저 없이 정적 확인)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../label.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));

test('app.js 가 쓰는 $() 대상이 index.html 에 있다', () => {
  const used = new Set([...app.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map(m => m[1]));
  assert.ok(used.size > 25);
  for (const id of used) {
    if (/^(al|cc)-/.test(id)) continue; // 체크박스는 app.js 가 생성
    assert.ok(ids.has(id), `index.html 에 #${id} 없음`);
  }
});

test('app.js 의 id 배열 목록도 index.html 에 있다', () => {
  const arrs = [...app.matchAll(/\[((?:'[a-z0-9-]+',?\s*)+)\]\.forEach/g)].flatMap(m => [...m[1].matchAll(/'([a-z0-9-]+)'/g)].map(x => x[1]));
  const domIds = arrs.filter(x => /^(lb|q)-/.test(x));
  assert.ok(domIds.length >= 12);
  for (const id of domIds) assert.ok(ids.has(id), `#${id} 없음`);
});

test('예시 채우기가 체크하는 알레르기 id 가 목록에 있다', () => {
  for (const m of app.matchAll(/\$\('al-([a-z]+)'\)/g)) assert.ok(L.ALLERGENS.some(a => a.id === m[1]), m[1]);
});

test('인쇄 규칙: @media print 에서 no-print 숨김, 결과·견적표는 no-print 밖', () => {
  assert.match(css, /@media print\s*\{[\s\S]*\.no-print[^{]*\{\s*display:\s*none/);
  const sheet = html.match(/<article class="sheet" id="q-sheet">[\s\S]*?<\/article>/)[0];
  assert.ok(!/no-print/.test(sheet));
  const report = html.match(/<div class="report" id="lb-report"[\s\S]*?<\/div>\s*<\/section>/)[0];
  assert.ok(!/no-print/.test(report));
  assert.match(app, /window\.print\(\)/);
});

test('CSV 내려받기는 Blob(로컬)만 쓰고 네트워크 호출이 없다', () => {
  assert.match(app, /new Blob\(\[csv\]/);
  assert.match(app, /URL\.createObjectURL/);
  assert.doesNotMatch(app, /fetch\(|XMLHttpRequest|https?:\/\//);
});

test('스크립트는 label.js, quote.js, app.js 순서', () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  assert.deepEqual(srcs, ['label.js', 'quote.js', 'app.js']);
});
