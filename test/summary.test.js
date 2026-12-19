'use strict';
// 0002: 한 줄 요약(label.summaryLine · quote.summaryLine)
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../label.js');
const Q = require('../quote.js');

test('label.summaryLine: 누락 항목 이름을 한 줄에', () => {
  const input = { productName: '  새콤   오이피클 ', allergens: [], today: '2026-12-19' };
  const line = L.summaryLine(L.check(input), input);
  assert.ok(!line.includes('\n'));
  assert.ok(line.startsWith('[표시사항 점검] 새콤 오이피클: 누락·오류 있음 (누락·오류 4 · 확인 필요 3 · 참고 0)'));
  assert.ok(line.includes('누락·오류: 식품유형, 알레르기 유발물질, 소비기한, 보관방법'));
  assert.ok(line.includes(' / 확인 필요: 내용량, 원재료명'));
});

test('label.summaryLine: 다 채우면 누락 없음, 제품명 없으면 표시', () => {
  const full = { productName: '오이피클', foodType: '절임식품', expiry: '2027.12.31까지', storage: '냉장 보관', netContent: '500g',
    ingredients: '오이, 정제수, 식초', maker: '예시식품(주) ○○시', noAllergen: true, allergens: [], today: '2026-12-19' };
  const r = L.check(full);
  const line = L.summaryLine(r, full);
  assert.ok(r.pass);
  assert.match(line, /^\[표시사항 점검\] 오이피클: (누락 없음|필수 항목 통과) \(누락·오류 0 · /);
  assert.ok(!line.includes('누락·오류:'));
  assert.match(L.summaryLine(L.check({ today: '2026-12-19' }), {}), /^\[표시사항 점검\] \(제품명 없음\): /);
  assert.equal(L.summaryLine(null, {}), '');
});

test('quote.summaryLine: 품목 수·공급가액·부가세·합계·유효기간', () => {
  const lines = [{ name: 'A', qty: '10', price: '1,000', tax: 'taxable' }, { name: 'B', qty: '3', price: '2500', tax: 'exempt' },
    { name: '', qty: '', price: '', tax: 'taxable' }];
  const q = Q.calcQuote(lines, {});
  const s = Q.summaryLine(q, { client: ' 가나다마트(예시) ', date: '2026-12-19', validUntil: '2027-01-18' });
  assert.equal(s, '견적 가나다마트(예시) 귀하 · 품목 2건(A 외 1건) · 공급가액 17,500원(면세 7,500원 포함) + 부가세 1,000원 = 합계 18,500원 · 견적일 2026-12-19 · 2027-01-18까지 유효');
  assert.equal(Q.summaryLine(Q.calcQuote([{ name: 'A', qty: '1', price: '100', tax: 'taxable' }], {}), {}),
    '견적 · 품목 1건(A) · 공급가액 100원 + 부가세 10원 = 합계 110원');
});

test('quote.summaryLine: 계산된 품목이 없으면 빈 문자열, 합계는 calcQuote 와 일치(예시 데이터)', () => {
  assert.equal(Q.summaryLine(Q.calcQuote([{ name: '', qty: '', price: '' }], {}), {}), '');
  assert.equal(Q.summaryLine(null, {}), '');
  const q = Q.calcQuote(Q.SAMPLE.lines, { vatMode: 'line', vatRound: 'round' });
  assert.ok(Q.summaryLine(q, {}).includes('= 합계 ' + Q.formatWon(q.total) + '원'));
});
