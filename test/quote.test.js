'use strict';
// quote.js 단위 테스트
const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../quote.js');

const line = (qty, price, tax = 'taxable', name = '품목') => ({ name, spec: '', unit: '개', qty, price, tax });

test('parseDec: 쉼표·소수 자리·음수·형식', () => {
  assert.equal(Q.parseDec('1,234.5', 2).scaled, 123450n);
  assert.equal(Q.parseDec('0.001', 3).scaled, 1n);
  assert.equal(Q.parseDec('0.0001', 3).reason, 'scale');
  assert.equal(Q.parseDec('-1', 2).reason, 'negative');
  assert.equal(Q.parseDec('1e3', 2).reason, 'format');
  assert.equal(Q.parseDec('', 2).reason, 'empty');
});

test('공급가액은 정확히 곱한 뒤 원 단위 반올림(부동소수 오차 없음)', () => {
  assert.equal(Q.calcLine(line('3', '0.35')).supply, 1);          // 1.05 → 1
  assert.equal(Q.calcLine(line('1.5', '0.33')).supply, 0);        // 0.495 → 0
  assert.equal(Q.calcLine(line('1', '0.5')).supply, 1);           // 0.5 → 1 (반올림)
  assert.equal(Q.calcLine(line('12.5', '7980')).supply, 99750);
  assert.equal(Q.calcLine(line('30', '4350.5')).supply, 130515);
  assert.equal(Q.calcLine(line('0.1', '0.07')).supply, 0);        // 0.007
  assert.equal(Q.calcLine(line('1.005', '1000')).supply, 1005);   // float 로는 1004.9999…
});

test('부가세: 과세 10% 절사 기본, 면세 0, 반올림·올림 선택', () => {
  assert.equal(Q.calcLine(line('1', '1234')).vat, 123);
  assert.equal(Q.calcLine(line('1', '1235'), { vatRound: 'round' }).vat, 124);  // 123.5
  assert.equal(Q.calcLine(line('1', '1231'), { vatRound: 'ceil' }).vat, 124);   // 123.1
  assert.equal(Q.calcLine(line('1', '1231'), { vatRound: 'round' }).vat, 123);
  assert.equal(Q.calcLine(line('1', '1230'), { vatRound: 'ceil' }).vat, 123);   // 나누어떨어지면 그대로
  assert.equal(Q.calcLine(line('1', '1234', 'exempt')).vat, 0);
});

test('합계 기준과 품목별 합산의 차이', () => {
  const ls = [line('1', '5'), line('1', '5'), line('1', '5')]; // 품목별 0.5 → 0원씩, 합계 15 → 1원
  assert.equal(Q.calcQuote(ls, { vatMode: 'total' }).vat, 1);
  assert.equal(Q.calcQuote(ls, { vatMode: 'line' }).vat, 0);
  assert.equal(Q.calcQuote(ls, { vatMode: 'line', vatRound: 'round' }).vat, 3);
  const q = Q.calcQuote(ls, {});
  assert.equal(q.vatMode, 'total');
  assert.equal(q.vatRound, 'floor');
  assert.equal(q.lineVatSum, 0);
});

test('샘플 견적 합계', () => {
  const q = Q.calcQuote(Q.SAMPLE.lines, {});
  assert.equal(q.ok, true);
  // 20×18500=370000, 5×41200=206000, 12.5×7980=99750(면세), 30×4350.5=130515
  assert.equal(q.taxableSupply, 370000 + 206000 + 130515);
  assert.equal(q.exemptSupply, 99750);
  assert.equal(q.vat, Math.floor(706515 / 10));
  assert.equal(q.total, 706515 + 99750 + 70651);
});

test('샘플은 예시 표기가 있는 가상 데이터', () => {
  for (const l of Q.SAMPLE.lines) assert.match(l.name, /\(예시\)$/);
  assert.match(Q.SAMPLE.meta.client, /예시/);
});

test('입력 오류는 줄 번호와 함께 모이고 합계에서 빠진다', () => {
  const q = Q.calcQuote([line('2', '1000'), line('', '1000'), line('1', 'abc'), line('1', '10', 'zero-rated'), { qty: '1', price: '1' }, line('0', '5')], {});
  assert.equal(q.ok, false);
  assert.deepEqual(q.errors.map(e => e.index), [1, 2, 3, 4, 5]);
  assert.equal(q.supply, 2000);
  assert.equal(q.total, 2200);
  assert.ok(Q.calcQuote([], {}).errors.length === 1);
  assert.equal(Q.calcQuote([line('1', '1')], { vatRate: 10.5 }).ok, false);
  assert.equal(Q.calcQuote([line('1', '1000')], { vatRate: 0 }).vat, 0);
});

test('koreanAmount', () => {
  assert.equal(Q.koreanAmount(0), '영');
  assert.equal(Q.koreanAmount(1), '일');
  assert.equal(Q.koreanAmount(10), '일십');
  assert.equal(Q.koreanAmount(1234567), '일백이십삼만사천오백육십칠');
  assert.equal(Q.koreanAmount(10000), '일만');
  assert.equal(Q.koreanAmount(100000001), '일억일');
  assert.equal(Q.koreanAmount(1000000000000), '일조');
  assert.equal(Q.koreanAmount(876916), '팔십칠만육천구백일십육');
  assert.throws(() => Q.koreanAmount(-1));
  assert.throws(() => Q.koreanAmount(1.5));
});

test('CSV 칸 이스케이프와 수식 주입 방지', () => {
  assert.equal(Q.csvCell('a,b'), '"a,b"');
  assert.equal(Q.csvCell('3"x4"'), '"3""x4"""');
  assert.equal(Q.csvCell('줄\n바꿈'), '"줄\n바꿈"');
  assert.equal(Q.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(Q.csvCell('+82'), "'+82");
  assert.equal(Q.csvCell('@x,y'), '"\'@x,y"');
  assert.equal(Q.csvCell(-5), '-5');
  assert.equal(Q.csvCell(null), '');
});

test('toCSV: BOM·CRLF·머리글·합계 줄', () => {
  const ls = [line('2', '1000', 'taxable', '피클, 슬라이스'), line('1', '500', 'exempt', '마늘')];
  const q = Q.calcQuote(ls, {});
  const csv = Q.toCSV(q, ls, { client: '가나(예시)', date: '2026-12-19' });
  assert.ok(csv.startsWith('\uFEFF문서,견적서\r\n'));
  assert.ok(csv.endsWith('\r\n'));
  assert.ok(!/[^\r]\n/.test(csv), 'LF 단독 줄바꿈 없음');
  assert.match(csv, /\r\n번호,품명,규격,단위,수량,단가,공급가액,부가세,합계,과세구분\r\n/);
  assert.match(csv, /\r\n1,"피클, 슬라이스",,개,2,1000,2000,200,2200,과세\r\n/);
  assert.match(csv, /\r\n2,마늘,,개,1,500,500,0,500,면세\r\n/);
  assert.match(csv, /\r\n합계금액,2700\r\n$/);
});
