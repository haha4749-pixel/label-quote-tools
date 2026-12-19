'use strict';
// 0009: 견적표 모바일 숫자 입력(키보드·붙여넣기)과 견적 한 줄 요약의 실무 보강
//  - 수량·단가 칸: 전각 숫자(１２００)·공백·₩/￦·끝의 '원' 도 받음 (정확한 BigInt 계산은 그대로)
//  - 칸을 벗어나면 콤마 형식으로 정리(groupNum 이 Q.normalizeDec 사용)
//  - 한 줄 요약: '품목 3건(첫 품목명 외 2건)' — 메신저로 받은 사람이 어떤 견적인지 바로 알게
//  - 화면: 텍스트 칸 autocomplete off·enterkeyhint, 견적표 수량·단가는 inputMode decimal, type=number 없음
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Q = require('../quote.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

test('0009 normalizeDec·parseDec: 전각·공백·₩·￦·원 정리, 정밀도·음수·형식 규칙은 그대로', () => {
  const cases = { '₩ 12,000원': '12000', '￦12000': '12000', '１２，０００': '12000', '１２．５': '12.5', ' 1 200 ': '1200', '3원': '3', '': '' };
  for (const [k, v] of Object.entries(cases)) assert.equal(Q.normalizeDec(k), v, k);
  assert.equal(Q.parseDec('₩ 12,000원', 2).scaled, 1200000n);
  assert.equal(Q.parseDec('１２．５', 3).scaled, 12500n);
  assert.equal(Q.parseDec('1,234.567', 2).reason, 'scale');
  assert.equal(Q.parseDec('-1원', 2).reason, 'negative');
  assert.equal(Q.parseDec('12개', 3).reason, 'format', "단위 글자('원' 외)는 받지 않음");
  assert.equal(Q.parseDec('1.2만', 2).reason, 'format', '만 단위는 견적표에서 받지 않음(정확한 금액만)');
});

test('0009 붙여넣은 값으로 계산해도 같은 견적', () => {
  const plain = [{ name: '오이피클(예시)', qty: '12', price: '12000', tax: 'taxable' }, { name: '무절임(예시)', qty: '3.5', price: '8500', tax: 'exempt' }];
  const typed = [{ name: '오이피클(예시)', qty: '１２', price: '₩12,000원', tax: 'taxable' }, { name: '무절임(예시)', qty: '3．5', price: ' 8 500 ', tax: 'exempt' }];
  const a = Q.calcQuote(plain, {}), b = Q.calcQuote(typed, {});
  assert.ok(a.ok && b.ok);
  for (const k of ['taxableSupply', 'exemptSupply', 'vat', 'total']) assert.equal(b[k], a[k], k);
});

test('0009 summaryLine: 첫 품목명 + 외 N건, 긴 이름은 20자 + …', () => {
  const q = Q.calcQuote([{ name: '  새콤   오이피클(예시) ', qty: '10', price: '1,000', tax: 'taxable' }, { name: 'B', qty: '1', price: '500', tax: 'taxable' },
    { name: 'C', qty: '1', price: '500', tax: 'exempt' }], {});
  assert.match(Q.summaryLine(q, {}), /^견적 · 품목 3건\(새콤 오이피클\(예시\) 외 2건\) · 공급가액 /);
  const long = Q.calcQuote([{ name: '가'.repeat(25), qty: '1', price: '100', tax: 'taxable' }], {});
  assert.match(Q.summaryLine(long, {}), new RegExp('품목 1건\\(' + '가'.repeat(20) + '…\\) · '));
  const firstBad = Q.calcQuote([{ name: '빈칸', qty: '', price: '' }, { name: '둘째', qty: '1', price: '100', tax: 'taxable' }], {});
  assert.match(Q.summaryLine(firstBad, {}), /품목 1건\(둘째\)/, '계산된 품목 중 첫 번째');
  assert.equal(Q.calcLine({ name: ' a  b ', qty: '1', price: '1' }).name, 'a b');
});

test('0009 화면: 텍스트 칸 autocomplete off·enterkeyhint, type=number 없음, 견적표 수량·단가 decimal + 칸 벗어나면 정리', () => {
  const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map(m => m[0]);
  const texts = inputs.filter(t => /type="text"/.test(t));
  assert.ok(texts.length >= 10);
  for (const t of texts) { assert.match(t, /autocomplete="off"/, t); assert.match(t, /enterkeyhint="(next|done)"/, t); }
  assert.ok(!inputs.some(t => /type="number"/.test(t)));
  assert.match(app, /if \(k === 'qty' \|\| k === 'price'\) \{\n\s+inp\.inputMode = 'decimal';/);
  assert.match(app, /function groupNum\(v\) \{\n\s+var s = Q\.normalizeDec\(v\);/);
});
