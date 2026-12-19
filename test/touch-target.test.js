'use strict';
// 0010: 트랙2 0010 감사 협의 ② 반영 — 휴대폰(390px)에서 손가락으로 누르는 탭 버튼 터치 영역 40px → 44px 이상
//  (실제 브라우저 실측은 저장소 밖 scripts\track2-mobile-e2e.mjs --touch44: 390px CDP 로 버튼 높이를 잰다)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html');

// style.css 규칙을 선택자·본문으로 펼침(@media 안 규칙 포함, 주석 제거)
const css = read('style.css').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [];
css.replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) => { rules.push({ sels: sel.trim().split(',').map(s => s.trim().replace(/\s+/g, ' ')), body }); return m; });
const px = body => { const m = /(?:^|;)\s*min-height\s*:\s*([\d.]+)px/.exec(body); return m ? Number(m[1]) : null; };
// 선택자 끝 요소가 cls 인 규칙들의 min-height(px) 목록
const minHeights = test => rules.filter(r => r.sels.some(test)).map(r => [r.sels.join(', '), px(r.body)]).filter(x => x[1] !== null);

test('0010 탭 버튼이 화면에 2개(role=tab, class=tab)', () => {
  const tabs = [...html.matchAll(/<button\b[^>]*>/g)].map(m => m[0]).filter(t => /\bclass="tab( active)?"/.test(t));
  assert.equal(tabs.length, 2);
  for (const t of tabs) assert.match(t, /role="tab"/);
});

test('0010 탭 버튼(.tab) min-height 44px 이상, 다른 규칙이 44px 아래로 덮어쓰지 않음', () => {
  const hs = minHeights(s => /(^|\s)\.tab$/.test(s));
  assert.ok(hs.length >= 1, '.tab min-height 규칙 없음');
  for (const [sel, h] of hs) assert.ok(h >= 44, sel + ' min-height ' + h + 'px');
});
