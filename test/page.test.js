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

test('스크립트는 label.js, quote.js, app.js, (0007) print-report.js 순서', () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  assert.deepEqual(srcs, ['label.js', 'quote.js', 'app.js', 'print-report.js']);
});

test('0002 한 줄 복사 카드: 탭마다 카드, 클립보드 + 폴백 + 복사됨 표시, 인쇄 영역 밖', () => {
  for (const k of ['label', 'quote']) assert.ok(ids.has('cc-' + k) && ids.has('line-' + k) && ids.has('copy-' + k), k);
  assert.ok(html.indexOf('id="cc-label"') < html.indexOf('id="lb-report"'));
  assert.ok(html.indexOf('id="cc-quote"') < html.indexOf('id="q-sheet"'));
  assert.match(app, /navigator\.clipboard\.writeText\(text\)\.then\(function \(\) \{ finish\(true\); \}, fallbackOnce\)/);
  assert.match(app, /setTimeout\(fallbackOnce, 1500\)/);
  assert.match(app, /document\.execCommand\('copy'\)/);
  assert.match(app, /b\.textContent = '복사됨'/);
  assert.match(app, /showLine\('label', touched \? L\.summaryLine\(r, input\) : ''\)/);
  assert.match(app, /showLine\('quote', Q\.summaryLine\(q, meta\)\)/);
  assert.match(css, /\.copy-card \{/);
});

test('0002 모바일 입력: 품목표 수량·단가 decimal 키패드, enterkeyhint, 콤마 정리, Enter 로 다음 칸/새 줄', () => {
  assert.match(app, /inp\.inputMode = 'decimal'/);
  assert.match(app, /inp\.setAttribute\('enterkeyhint', 'next'\)/);
  assert.match(app, /var g = groupNum\(inp\.value\)/);
  assert.match(app, /e\.isComposing/);
  assert.match(app, /cell === 'price' && Number\(el\.getAttribute\('data-row'\)\) === rows\.length - 1/);
  for (const m of html.matchAll(/<input type="text" [^>]*>/g)) assert.match(m[0], /enterkeyhint="(next|done)"/);
  // 콤마가 들어간 단가도 계산은 같다
  const Q = require('../quote.js');
  assert.equal(Q.calcQuote([{ qty: '1,200', price: '1,234.5', tax: 'taxable' }], {}).total,
    Q.calcQuote([{ qty: '1200', price: '1234.5', tax: 'taxable' }], {}).total);
});

test('0002 관련 도구: 허브 위젯 칸(인쇄 제외), 3호 기준 항목 순서', () => {
  const sec = html.match(/<section class="related no-print" id="related-tools"[\s\S]*?<\/section>/)[0];
  assert.match(sec, /data-related-tools data-current="label-quote-tools"/);
  assert.ok(!/href=/.test(sec));
  assert.match(html, /<script src="related-tools\.js" defer><\/script>/);
  const W = require('../related-tools.js');
  const items = W.buildItems('label-quote-tools', { lang: 'ko' }).filter(i => !i.hub); // 0006: 허브 주소가 정해지면 끝에 붙는 허브 줄 제외
  const liveHref = id => { const t = W.DATA.tools.find(x => x.id === id); return t.status === 'live' ? t.url : null; }; // 배포 전이면 null
  assert.deepEqual(items.map(i => i.id), ['import-margin-calc', 'segeumsem', 'food-cost-calc', 'delivery-margin-calc']); // 허브 0004(1~5호)
  assert.equal(items[0].href, liveHref(items[0].id));
  assert.match(items[1].href, /^https:\/\//);
  assert.equal(items[2].href, liveHref(items[2].id));
  assert.equal(items[3].href, liveHref(items[3].id));
});

test('0003 위젯 = 허브 0004 사본: 1~5호, 허브 url 빈 값, 세금셈만 공개', () => {
  const W = require('../related-tools.js');
  assert.ok(W.DATA.hub.url === null || W.DATA.hub.url.startsWith('https://')); // 0006: 공개 뒤에는 허브 주소
  assert.deepEqual(W.DATA.tools.map(t => t.no + ':' + t.id), ['1:segeumsem', '2:import-margin-calc', '3:label-quote-tools', '4:food-cost-calc', '5:delivery-margin-calc']);
  for (const t of W.DATA.tools.filter(t => t.id !== 'segeumsem')) { if (t.status === 'predeploy') assert.equal(t.url, null); else { assert.equal(t.status, 'live'); assert.match(t.url, /^https:\/\//); } }
  assert.equal(W.DATA.tools.find(t => t.id === 'segeumsem').status, 'live');
});
