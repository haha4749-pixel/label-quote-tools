'use strict';
// 트랙2 0013(0012 협의 ②): 3호 견적 표 입력칸(품명·규격·단위·수량·단가)·과세 구분 select·견적 줄 삭제 버튼 40px → 44px 이상
//  알레르기 체크 칩(label.chip 46개)은 40px 그대로(0011 협의). 실측은 scripts\track2-mobile-e2e.mjs --touch44-0013
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const rules = [];
read('style.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{}]+)\{([^{}]*)\}/g, (m, sel, body) => { rules.push({ sels: sel.trim().split(',').map(s => s.trim().replace(/\s+/g, ' ')), body }); return m; });
const decl = (body, prop) => { const m = new RegExp('(?:^|;)\\s*' + prop + '\\s*:\\s*([^;]+)').exec(body); return m ? m[1].trim() : null; };
const pxOf = v => (v && /^[\d.]+px$/.test(v) ? Number(v.slice(0, -2)) : null);
const minHeights = pred => rules.filter(r => r.sels.some(pred) && decl(r.body, 'min-height')).map(r => [r.sels.join(', '), pxOf(decl(r.body, 'min-height'))]);

test('0013 견적 표: index.html 에 .edit-table(tbody#q-rows), app.js 가 줄마다 입력칸·select·삭제 버튼을 그림', () => {
  assert.match(read('index.html'), /<table class="edit-table">[\s\S]*?<tbody id="q-rows"><\/tbody>/);
  const app = read('app.js');
  assert.match(app, /document\.createElement\('select'\)/);
  assert.match(app, /el\('button', 'btn-del', '삭제'\)/);
});

test('0013 견적 표 입력칸·select(.edit-table input/select) min-height 44px 이상(다른 규칙이 덮어쓰지 않음)', () => {
  const hs = minHeights(s => /^\.edit-table (input|select)$/.test(s));
  assert.ok(hs.length >= 1, '.edit-table input/select min-height 규칙 없음');
  for (const [s, h] of hs) assert.ok(h >= 44, s + ' ' + h + 'px');
});

test('0013 견적 줄 삭제 버튼(.btn-del) min-height 44px 이상(다른 규칙이 덮어쓰지 않음)', () => {
  const hs = minHeights(s => /\.btn-del$/.test(s));
  assert.ok(hs.length >= 1, '.btn-del min-height 규칙 없음');
  for (const [s, h] of hs) assert.ok(h >= 44, s + ' ' + h + 'px');
});

test('0013 위쪽 입력칸(input[type=text] 등)은 원래 44px, 알레르기 체크 칩은 40px 유지', () => {
  const base = rules.find(r => r.sels.includes('input[type=text]') && decl(r.body, 'min-height'));
  assert.equal(decl(base.body, 'min-height'), '44px');
  const c = rules.find(r => r.sels.includes('.chip'));
  assert.equal(decl(c.body, 'min-height'), '40px');
  assert.ok(rules.some(r => r.sels.includes('*') && decl(r.body, 'box-sizing') === 'border-box'), '* { box-sizing: border-box } 없음');
});
