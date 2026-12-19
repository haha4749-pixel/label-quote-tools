'use strict';
// label.js 단위 테스트
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../label.js');

const FULL = {
  productName: '새콤 오이피클', foodType: '절임식품', allergens: ['soy', 'wheat'], noAllergen: false, crossContact: [],
  expiry: '2027.06.30까지', mfgDate: '2026.12.19', storage: '0~10℃ 냉장 보관', netContent: '500g',
  ingredients: '오이(국산), 정제수, 설탕, 양조식초, 간장(대두, 밀)', maker: '예시식품(주) 세종시 예시로 1', today: '2026-12-19'
};
const levelOf = (r, field) => r.items.filter(i => i.field === field).map(i => i.level);

test('알레르기 목록: 현행 19개 항목 + 2028 시행 4개, id 중복 없음', () => {
  const now = L.ALLERGENS.filter(a => !a.from).map(a => a.short);
  assert.deepEqual(now, ['알류', '우유', '메밀', '땅콩', '대두', '밀', '고등어', '게', '새우', '돼지고기', '복숭아', '토마토',
    '아황산류', '호두', '닭고기', '쇠고기', '오징어', '조개류', '잣']);
  assert.deepEqual(L.ALLERGENS.filter(a => a.from).map(a => a.short), ['참깨', '들깨', '아몬드', '캐슈너트']);
  assert.ok(L.ALLERGENS.filter(a => a.from).every(a => a.from === '2028-01-01'));
  assert.equal(new Set(L.ALLERGENS.map(a => a.id)).size, L.ALLERGENS.length);
});

test('모든 항목이 채워지면 오류 0', () => {
  const r = L.check(FULL);
  assert.equal(r.counts.error, 0, JSON.stringify(r.items));
  assert.equal(r.counts.warn, 0, JSON.stringify(r.items));
  assert.equal(r.pass, true);
  assert.equal(r.allergenLine, '대두, 밀 함유');
});

test('필수 5항목이 비면 각각 error', () => {
  const r = L.check({});
  for (const f of L.REQUIRED) assert.ok(levelOf(r, f).includes('error'), f);
  for (const f of L.OPTIONAL) assert.ok(levelOf(r, f).includes('warn'), f);
  assert.equal(r.counts.error, 5);
  assert.equal(r.pass, false);
});

test('알레르기: 해당 없음과 선택이 함께면 error, 해당 없음만이면 ok', () => {
  assert.ok(levelOf(L.check({ ...FULL, noAllergen: true }), 'allergens').includes('error'));
  const r = L.check({ ...FULL, allergens: [], noAllergen: true, ingredients: '오이, 정제수, 설탕' });
  assert.deepEqual(levelOf(r, 'allergens'), ['ok']);
});

test('원재료명에 있는데 표시 안 한 유발물질은 warn (밀·우유·조개류)', () => {
  const r = L.check({ ...FULL, allergens: ['soy'], ingredients: '밀가루, 탈지분유, 굴소스, 오이' });
  const msgs = r.items.filter(i => i.field === 'allergens' && i.level === 'warn').map(i => i.message).join('\n');
  assert.match(msgs, /밀 표시/);
  assert.match(msgs, /우유 표시/);
  assert.match(msgs, /조개류 표시/);
});

test('짧은 낱말 오탐 방지: 굴비·밀감·게맛살 아닌 낱말은 잡지 않는다', () => {
  const d = L.detectAllergens('굴비, 밀감, 게임, 콩나물').map(x => x.id);
  assert.deepEqual(d, []);
  assert.deepEqual(L.detectAllergens('굴, 밀, 게, 잣').map(x => x.id), ['wheat', 'crab', 'shellfish', 'pinenut']);
});

test('2028 항목: 기본은 info, 확대 기준 적용 시 warn', () => {
  const base = { ...FULL, ingredients: '오이, 참기름, 간장(대두, 밀)' };
  const a = L.check(base).items.filter(i => /참깨/.test(i.message));
  assert.equal(a.length, 1);
  assert.equal(a[0].level, 'info');
  const b = L.check({ ...base, apply2028: true }).items.filter(i => /참기름/.test(i.message));
  assert.equal(b[0].level, 'warn');
  const c = L.check({ ...base, today: '2028-01-01' }).items.filter(i => /참기름/.test(i.message));
  assert.equal(c[0].level, 'warn');
});

test('아황산류는 10mg/kg 조건 안내와 함께 warn', () => {
  const r = L.check({ ...FULL, ingredients: '건포도, 메타중아황산나트륨, 간장(대두, 밀)' });
  const w = r.items.find(i => /아황산/.test(i.message));
  assert.equal(w.level, 'warn');
  assert.match(w.message, /10mg/);
});

test('혼입 주의: 원재료로 표시한 물질과 겹치면 warn, 문구는 겹치지 않는 것만', () => {
  const r = L.check({ ...FULL, crossContact: ['wheat', 'buckwheat', 'peanut'] });
  assert.ok(levelOf(r, 'crossContact').includes('warn'));
  assert.equal(r.crossContactLine, '이 제품은 알레르기 발생 가능성이 있는 메밀, 땅콩을(를) 사용한 제품과 같은 제조 시설에서 제조하고 있습니다.');
});

test('날짜 파싱: 여러 형식·없는 날짜·형식 오류', () => {
  for (const s of ['2027-06-30', '2027.06.30', '2027/6/30', '20270630', '2027년 6월 30일', '2027.06.30.까지', '2027.6.30 까지'])
    assert.deepEqual(L.parseDate(s), { ok: true, iso: '2027-06-30' }, s);
  assert.equal(L.parseDate('2027.02.29').reason, 'invalid');
  assert.equal(L.parseDate('2028.02.29').ok, true);
  assert.equal(L.parseDate('2100.02.29').reason, 'invalid');
  assert.equal(L.parseDate('내년 여름').reason, 'format');
  assert.equal(L.parseDate('').reason, 'empty');
});

test('소비기한: 제조일 이전·오늘 이전·유통기한 문구·위치 안내', () => {
  assert.ok(levelOf(L.check({ ...FULL, expiry: '2026.12.01', mfgDate: '2026.12.19' }), 'expiry').includes('error'));
  assert.ok(levelOf(L.check({ ...FULL, expiry: '2026.12.10', mfgDate: '' }), 'expiry').includes('warn'));
  assert.ok(levelOf(L.check({ ...FULL, expiry: '유통기한 2027.06.30' }), 'expiry').includes('warn'));
  assert.deepEqual(levelOf(L.check({ ...FULL, expiry: '상단 별도 표기일까지' }), 'expiry'), ['info']);
  assert.ok(levelOf(L.check({ ...FULL, expiry: '2027.13.01' }), 'expiry').includes('error'));
});

test('보관방법: 냉장·냉동 온도 안내는 info', () => {
  assert.deepEqual(levelOf(L.check({ ...FULL, storage: '냉장 보관' }), 'storage'), ['info']);
  assert.deepEqual(levelOf(L.check({ ...FULL, storage: '냉동 보관' }), 'storage'), ['info']);
  assert.deepEqual(levelOf(L.check({ ...FULL, storage: '-18℃ 이하 냉동 보관' }), 'storage'), ['ok']);
  assert.deepEqual(levelOf(L.check({ ...FULL, storage: '직사광선을 피해 서늘한 곳' }), 'storage'), ['ok']);
});

test('내용량 형식', () => {
  for (const s of ['500g', '1.8L', '30g×10개', '2kg (250kcal)', '1,000 ml', '3kg x 4입'])
    assert.deepEqual(levelOf(L.check({ ...FULL, netContent: s }), 'netContent'), ['ok'], s);
  for (const s of ['오백그램', 'g500', '500'])
    assert.deepEqual(levelOf(L.check({ ...FULL, netContent: s }), 'netContent'), ['warn'], s);
});

test('보고서 텍스트에 건수·면책 문구 포함', () => {
  const r = L.check({ ...FULL, storage: '' });
  const t = L.reportText(r, FULL);
  assert.match(t, /누락·오류 1건/);
  assert.match(t, /\[누락·오류\] 보관방법/);
  assert.match(t, /법적 자문이 아닙니다/);
  assert.match(t, /알레르기 표시란 예시: 대두, 밀 함유/);
});
