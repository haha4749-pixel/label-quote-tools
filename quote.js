/* B2B 납품단가표·견적표 계산(순수 함수). 브라우저(window.QuoteCalc)·Node(require) 공용. 네트워크 호출 없음.
 *
 * 금액 규칙(README와 동일):
 *  - 수량은 소수 셋째 자리, 단가는 소수 둘째 자리까지 받는다. 쉼표(1,200)는 허용.
 *  - 0009: 모바일 키보드·붙여넣기 값도 받는다 — 전각 숫자(１２００)·전각 마침표/쉼표, 공백, 앞의 ₩·￦, 끝의 '원'(예: "₩ 12,000원" → 12000).
 *  - 공급가액 = 수량 × 단가 를 정수(BigInt)로 정확히 곱한 뒤 원 단위 반올림(0.5원 이상 올림).
 *  - 부가세(과세 품목만, 기본 10%) 원 미만 처리 기본값은 절사. 반올림·올림 선택 가능.
 *  - 부가세 계산 방식: 'total'(기본) = 과세 공급가액 합계 × 세율, 'line' = 품목별 부가세를 구해 합산.
 *  - 면세 품목은 부가세 0원.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.QuoteCalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var QTY_SCALE = 3, PRICE_SCALE = 2;
  var MAX_QTY = 1e9, MAX_PRICE = 1e12;
  var TAX_TYPES = { taxable: '과세', exempt: '면세' };
  var ROUND_MODES = { floor: '절사', round: '반올림', ceil: '올림' };
  var VAT_MODES = { total: '합계 기준', line: '품목별 합산' };

  /** 0009: 사람이 친 수량·단가 문자열 정리(숫자로 바꾸지는 않음). 전각 숫자·마침표·쉼표 → 반각, 공백·쉼표 제거, 앞 ₩·￦·끝 '원' 제거. */
  function normalizeDec(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[\uFF10-\uFF19]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFF10 + 48); })
      .replace(/\uFF0E/g, '.').replace(/\uFF0C/g, ',')
      .replace(/[\s,]/g, '').replace(/^[₩￦]+/, '').replace(/원$/, '');
  }

  /** "1,234.5" → { ok, scaled: BigInt(값 × 10^scale), value: Number } */
  function parseDec(raw, scale) {
    var s = normalizeDec(raw);
    if (s === '') return { ok: false, reason: 'empty' };
    var m = s.match(/^(\d+)(?:\.(\d*))?$/);
    if (!m) return { ok: false, reason: /^-/.test(s) ? 'negative' : 'format' };
    var frac = m[2] || '';
    if (frac.length > scale) return { ok: false, reason: 'scale' };
    while (frac.length < scale) frac += '0';
    var scaled = BigInt(m[1] + frac);
    return { ok: true, scaled: scaled, value: Number(m[1] + '.' + (frac || '0')) };
  }

  function divRound(num, den, mode) { // num ≥ 0, den > 0 (BigInt)
    var q = num / den, r = num % den;
    if (r === 0n) return q;
    if (mode === 'ceil') return q + 1n;
    if (mode === 'round') return r * 2n >= den ? q + 1n : q;
    return q; // floor
  }

  function vatOf(supply, ratePct, mode) { // supply: BigInt 원, ratePct: 정수 %
    return divRound(supply * BigInt(ratePct), 100n, mode);
  }

  /** 품목 1줄 계산 → { ok, errors:[...], supply, vat, total, qty, price } (금액은 Number 원) */
  function calcLine(line, opt) {
    var o = opt || {};
    var rate = o.vatRate == null ? 10 : o.vatRate;
    var mode = o.vatRound || 'floor';
    var l = line || {};
    var errors = [];
    if (!String(l.name || '').trim()) errors.push('품명이 비어 있습니다.');
    var q = parseDec(l.qty, QTY_SCALE);
    var p = parseDec(l.price, PRICE_SCALE);
    if (!q.ok) errors.push(q.reason === 'scale' ? '수량은 소수 셋째 자리까지 입력하세요.' : q.reason === 'negative' ? '수량은 음수가 될 수 없습니다.' : '수량을 숫자로 입력하세요.');
    else if (q.scaled === 0n) errors.push('수량은 0보다 커야 합니다.');
    else if (q.value > MAX_QTY) errors.push('수량이 너무 큽니다.');
    if (!p.ok) errors.push(p.reason === 'scale' ? '단가는 소수 둘째 자리까지 입력하세요.' : p.reason === 'negative' ? '단가는 음수가 될 수 없습니다.' : '단가를 숫자로 입력하세요.');
    else if (p.value > MAX_PRICE) errors.push('단가가 너무 큽니다.');
    var tax = l.tax === 'exempt' ? 'exempt' : l.tax === 'taxable' || l.tax == null || l.tax === '' ? 'taxable' : null;
    if (tax === null) errors.push('과세 구분은 과세 또는 면세여야 합니다.');
    if (errors.length) return { ok: false, errors: errors };
    var supplyBig = divRound(q.scaled * p.scaled, BigInt(Math.pow(10, QTY_SCALE + PRICE_SCALE)), 'round');
    var vatBig = tax === 'taxable' ? vatOf(supplyBig, rate, mode) : 0n;
    return {
      ok: true, errors: [], name: String(l.name).trim().replace(/\s+/g, ' '), tax: tax, qty: q.value, price: p.value,
      supply: Number(supplyBig), vat: Number(vatBig), total: Number(supplyBig + vatBig), _supplyBig: supplyBig, _vatBig: vatBig
    };
  }

  /**
   * 견적 전체 계산.
   * opt: { vatRate:10, vatRound:'floor'|'round'|'ceil', vatMode:'total'|'line' }
   * 반환: { ok, lines:[{index, ...calcLine}], errors:[{index, messages}], taxableSupply, exemptSupply, supply, vat, total, lineVatSum }
   */
  function calcQuote(lines, opt) {
    var o = opt || {};
    var rate = o.vatRate == null ? 10 : o.vatRate;
    var mode = ROUND_MODES[o.vatRound] ? o.vatRound : 'floor';
    var vmode = VAT_MODES[o.vatMode] ? o.vatMode : 'total';
    var errs = [];
    var rateOk = Number.isInteger(rate) && rate >= 0 && rate <= 100;
    if (!rateOk) { errs.push({ index: -1, messages: ['부가세율은 0~100 사이 정수(%)여야 합니다.'] }); rate = 10; }
    var res = [];
    var taxable = 0n, exempt = 0n, lineVat = 0n;
    (lines || []).forEach(function (ln, i) {
      var r = calcLine(ln, { vatRate: rate, vatRound: mode });
      r.index = i;
      res.push(r);
      if (!r.ok) { errs.push({ index: i, messages: r.errors }); return; }
      if (r.tax === 'taxable') { taxable += r._supplyBig; lineVat += r._vatBig; } else exempt += r._supplyBig;
    });
    if (!res.length) errs.push({ index: -1, messages: ['품목을 1개 이상 입력하세요.'] });
    var vat = vmode === 'line' ? lineVat : vatOf(taxable, rate, mode);
    var total = taxable + exempt + vat;
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) errs.push({ index: -1, messages: ['합계가 너무 큽니다.'] });
    res.forEach(function (r) { delete r._supplyBig; delete r._vatBig; });
    return {
      ok: errs.length === 0, lines: res, errors: errs, vatRate: rate, vatRound: mode, vatMode: vmode,
      taxableSupply: Number(taxable), exemptSupply: Number(exempt), supply: Number(taxable + exempt),
      vat: Number(vat), lineVatSum: Number(lineVat), total: Number(total)
    };
  }

  function formatWon(n) {
    var s = String(Math.round(Math.abs(n)));
    return (n < 0 ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function formatNum(v) { // 수량·단가 표시(소수 유지)
    var parts = String(v).split('.');
    return parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts[1] ? '.' + parts[1] : '');
  }

  var DIGITS = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  var SMALL = ['', '십', '백', '천'];
  var BIG = ['', '만', '억', '조', '경'];
  /** 1234567 → "일백이십삼만사천오백육십칠" (견적서 금액 한글 표기, 0 → "영") */
  function koreanAmount(n) {
    if (!(Number.isInteger(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER)) throw new RangeError('0 이상 정수만 가능');
    if (n === 0) return '영';
    var s = String(n), out = '', groups = [];
    while (s.length) { groups.unshift(s.slice(-4)); s = s.slice(0, -4); }
    groups.forEach(function (g, gi) {
      var big = BIG[groups.length - 1 - gi], part = '';
      g = ('0000' + g).slice(-4);
      for (var i = 0; i < 4; i++) {
        var d = +g[i];
        if (d) part += DIGITS[d] + SMALL[3 - i];
      }
      if (part) out += part + big;
    });
    return out;
  }

  // ------------------------------------------------------------------ CSV
  /** CSV 칸 하나: 쉼표·따옴표·줄바꿈이면 따옴표로 감싸고 "는 "" 로. 수식 시작 문자(= + - @ 탭 CR)는 ' 를 붙여 엑셀 수식 실행을 막는다. */
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function csvRow(cells) { return cells.map(csvCell).join(','); }

  /** 견적 CSV(UTF-8 BOM, CRLF). meta: { title, client, supplier, date, validUntil } */
  function toCSV(quote, rawLines, meta) {
    var m = meta || {};
    var rows = [];
    rows.push(csvRow(['문서', m.title || '견적서']));
    if (m.client) rows.push(csvRow(['수신', m.client]));
    if (m.supplier) rows.push(csvRow(['공급자', m.supplier]));
    if (m.date) rows.push(csvRow(['견적일', m.date]));
    if (m.validUntil) rows.push(csvRow(['유효기간', m.validUntil]));
    rows.push(csvRow(['부가세', (quote.vatRate) + '% · ' + VAT_MODES[quote.vatMode] + ' · 원 미만 ' + ROUND_MODES[quote.vatRound]]));
    rows.push('');
    rows.push(csvRow(['번호', '품명', '규격', '단위', '수량', '단가', '공급가액', '부가세', '합계', '과세구분']));
    quote.lines.forEach(function (r, i) {
      var l = (rawLines || [])[i] || {};
      if (!r.ok) return;
      rows.push(csvRow([i + 1, String(l.name || '').trim(), String(l.spec || '').trim(), String(l.unit || '').trim(),
        r.qty, r.price, r.supply, r.vat, r.total, TAX_TYPES[r.tax]]));
    });
    rows.push('');
    rows.push(csvRow(['과세 공급가액', quote.taxableSupply]));
    rows.push(csvRow(['면세 공급가액', quote.exemptSupply]));
    rows.push(csvRow(['부가세', quote.vat]));
    rows.push(csvRow(['합계금액', quote.total]));
    return '\uFEFF' + rows.join('\r\n') + '\r\n';
  }

  /** 가상 샘플(실제 거래처·단가 아님) */
  var SAMPLE = {
    meta: { title: '견적서', client: '가나다마트(예시)', supplier: '예시식품(주)', contact: '영업팀 홍길동 · 000-0000-0000',
      validDays: 30, note: '예시 데이터입니다. 실제 거래 조건과 무관합니다.' },
    lines: [
      { name: '오이피클 슬라이스(예시)', spec: '3kg×4입', unit: '박스', qty: '20', price: '18500', tax: 'taxable' },
      { name: '할라피뇨 피클(예시)', spec: '2.8kg×6입', unit: '박스', qty: '5', price: '41200', tax: 'taxable' },
      { name: '깐마늘(예시)', spec: '1kg', unit: 'kg', qty: '12.5', price: '7980', tax: 'exempt' },
      { name: '단무지 반달(예시)', spec: '2.7kg', unit: '봉', qty: '30', price: '4350.5', tax: 'taxable' }
    ]
  };

  /**
   * 한 줄 요약(거래처 메신저·사내 보고용). 계산된 품목이 없으면 ''.
   * 예) "견적 ○○마트 구매팀 귀하 · 품목 3건 · 공급가액 1,234,000원 + 부가세 123,400원 = 합계 1,357,400원 · 견적일 2026-12-19 · 2027-01-18까지 유효"
   */
  function summaryLine(quote, meta) {
    if (!quote || !quote.lines) return '';
    var n = quote.lines.filter(function (r) { return r.ok; }).length;
    if (!n) return '';
    var m = meta || {};
    var parts = [];
    var client = m.client ? String(m.client).trim().replace(/\s+/g, ' ') : '';
    parts.push(client ? '견적 ' + client + ' 귀하' : '견적');
    // 0009: 받는 사람이 어떤 견적인지 바로 알게 첫 품목명을 붙인다. 예) "품목 3건(새콤 오이피클 외 2건)"
    var first = quote.lines.filter(function (r) { return r.ok; })[0];
    var fname = first && first.name ? (first.name.length > 20 ? first.name.slice(0, 20) + '…' : first.name) : '';
    parts.push('품목 ' + n + '건' + (fname ? '(' + fname + (n > 1 ? ' 외 ' + (n - 1) + '건' : '') + ')' : ''));
    parts.push('공급가액 ' + formatWon(quote.supply) + '원' + (quote.exemptSupply ? '(면세 ' + formatWon(quote.exemptSupply) + '원 포함)' : '') +
      ' + 부가세 ' + formatWon(quote.vat) + '원 = 합계 ' + formatWon(quote.total) + '원');
    if (m.date) parts.push('견적일 ' + m.date);
    if (m.validUntil) parts.push(m.validUntil + '까지 유효');
    return parts.join(' · ');
  }

  return {
    summaryLine: summaryLine,
    TAX_TYPES: TAX_TYPES, ROUND_MODES: ROUND_MODES, VAT_MODES: VAT_MODES, QTY_SCALE: QTY_SCALE, PRICE_SCALE: PRICE_SCALE,
    normalizeDec: normalizeDec, parseDec: parseDec, calcLine: calcLine, calcQuote: calcQuote, formatWon: formatWon, formatNum: formatNum,
    koreanAmount: koreanAmount, csvCell: csvCell, csvRow: csvRow, toCSV: toCSV, SAMPLE: SAMPLE
  };
});
