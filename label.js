/* 식품 표시사항 누락 점검 로직(순수 함수). 브라우저(window.LabelCheck)·Node(require) 공용. 네트워크 호출 없음.
 *
 * 알레르기 유발물질 목록 근거: 「식품 등의 표시·광고에 관한 법률 시행규칙」 [별표 2] Ⅰ.1.가
 *  - 현행 19개 항목(조개류의 굴·전복·홍합을 따로 세면 22종)
 *  - 2026.11.26 개정(총리령 제2173호)으로 참깨·들깨(씨앗만)·아몬드·캐슈너트 추가, 2028.1.1 시행(조기 적용 가능)
 * 원재료명 키워드 대조는 "확인 권장" 힌트일 뿐이며 법적 판단이 아니다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LabelCheck = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // exact: 원재료 토큰과 정확히 같아야 하는 짧은 낱말(오탐 방지: 굴비·밀감·게맛 등), contains: 토큰 안에 들어 있으면 힌트
  var ALLERGENS = [
    { id: 'egg', name: '알류(가금류)', short: '알류', exact: ['알', '난'], contains: ['계란', '달걀', '전란', '난백', '난황', '메추리알', '오리알', '마요네즈'] },
    { id: 'milk', name: '우유', short: '우유', exact: [], contains: ['우유', '분유', '유청', '버터', '치즈', '연유', '카제인', '유당', '요구르트', '요거트', '생크림', '유크림'] },
    { id: 'buckwheat', name: '메밀', short: '메밀', exact: [], contains: ['메밀'] },
    { id: 'peanut', name: '땅콩', short: '땅콩', exact: [], contains: ['땅콩', '피넛'] },
    { id: 'soy', name: '대두', short: '대두', exact: ['콩'], contains: ['대두', '두부', '두유', '간장', '된장', '청국장', '춘장'] },
    { id: 'wheat', name: '밀', short: '밀', exact: ['밀'], contains: ['밀가루', '소맥', '통밀', '글루텐', '빵가루'] },
    { id: 'mackerel', name: '고등어', short: '고등어', exact: [], contains: ['고등어'] },
    { id: 'crab', name: '게', short: '게', exact: ['게'], contains: ['꽃게', '대게', '홍게', '게살', '크랩'] },
    { id: 'shrimp', name: '새우', short: '새우', exact: [], contains: ['새우'] },
    { id: 'pork', name: '돼지고기', short: '돼지고기', exact: [], contains: ['돼지', '돈육', '라드'] },
    { id: 'peach', name: '복숭아', short: '복숭아', exact: [], contains: ['복숭아', '황도'] },
    { id: 'tomato', name: '토마토', short: '토마토', exact: [], contains: ['토마토', '케첩', '케찹'] },
    { id: 'sulfite', name: '아황산류', short: '아황산류', exact: [], contains: ['아황산', '이산화황'],
      note: '첨가하여 최종 제품에 이산화황이 1kg당 10mg 이상인 경우만 표시 대상' },
    { id: 'walnut', name: '호두', short: '호두', exact: [], contains: ['호두'] },
    { id: 'chicken', name: '닭고기', short: '닭고기', exact: [], contains: ['닭', '계육'] },
    { id: 'beef', name: '쇠고기', short: '쇠고기', exact: [], contains: ['쇠고기', '소고기', '우육', '우지'] },
    { id: 'squid', name: '오징어', short: '오징어', exact: [], contains: ['오징어'] },
    { id: 'shellfish', name: '조개류(굴·전복·홍합 포함)', short: '조개류', exact: ['굴'], contains: ['조개', '생굴', '굴소스', '전복', '홍합', '바지락', '가리비', '꼬막', '재첩', '대합', '모시조개'] },
    { id: 'pinenut', name: '잣', short: '잣', exact: ['잣'], contains: ['잣가루'] },
    // 2028.1.1 시행 예정(2026.11.26 개정)
    { id: 'sesame', name: '참깨(씨앗)', short: '참깨', exact: ['깨'], contains: ['참깨', '참기름', '통깨'], from: '2028-01-01' },
    { id: 'perilla', name: '들깨(씨앗)', short: '들깨', exact: [], contains: ['들깨', '들기름'], from: '2028-01-01' },
    { id: 'almond', name: '아몬드', short: '아몬드', exact: [], contains: ['아몬드'], from: '2028-01-01' },
    { id: 'cashew', name: '캐슈너트', short: '캐슈너트', exact: [], contains: ['캐슈'], from: '2028-01-01' }
  ];
  var FUTURE_DATE = '2028-01-01';
  var BY_ID = {};
  ALLERGENS.forEach(function (a) { BY_ID[a.id] = a; });

  var FIELD_LABELS = {
    productName: '제품명', foodType: '식품유형', allergens: '알레르기 유발물질', expiry: '소비기한',
    storage: '보관방법', netContent: '내용량', ingredients: '원재료명', maker: '영업소 명칭(상호)·소재지',
    crossContact: '혼입 가능 주의 문구', mfgDate: '제조일자'
  };
  var REQUIRED = ['productName', 'foodType', 'allergens', 'expiry', 'storage'];
  var OPTIONAL = ['netContent', 'ingredients', 'maker'];

  // ------------------------------------------------------------------ 날짜
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isValidYmd(y, m, d) {
    if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1)) return false;
    var dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    return d <= dim;
  }
  /** 'YYYY-MM-DD' | 'YYYY.MM.DD' | 'YYYY/MM/DD' | 'YYYYMMDD' | 'YYYY년 M월 D일' (+ '까지') → {ok, iso} | {ok:false, reason} */
  function parseDate(raw) {
    var s = String(raw == null ? '' : raw).trim().replace(/\s*까지\s*$/, '').trim();
    if (!s) return { ok: false, reason: 'empty' };
    var m = s.match(/^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?$/) ||
      s.match(/^(\d{4})(\d{2})(\d{2})$/) ||
      s.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일$/);
    if (!m) return { ok: false, reason: 'format' };
    var y = +m[1], mo = +m[2], d = +m[3];
    if (!isValidYmd(y, mo, d)) return { ok: false, reason: 'invalid' };
    return { ok: true, iso: y + '-' + pad(mo) + '-' + pad(d) };
  }

  // ------------------------------------------------------------------ 원재료 토큰·알레르기 힌트
  function tokenize(text) {
    return String(text || '')
      .split(/[,，、()（）\[\]{}<>〈〉\/·:;|\n\r\t]+|\s+/)
      .map(function (t) { return t.replace(/[0-9.%]+/g, '').replace(/^[-*※]+/, '').trim(); })
      .filter(function (t) { return t.length > 0; });
  }
  /** 원재료명 문자열에서 알레르기 유발물질 후보를 찾는다 → [{id, name, matched:[토큰...]}] (목록 순서) */
  function detectAllergens(ingredients) {
    var tokens = tokenize(ingredients);
    var out = [];
    ALLERGENS.forEach(function (a) {
      var hit = [];
      tokens.forEach(function (tok) {
        var ok = a.exact.indexOf(tok) >= 0 || a.contains.some(function (k) { return tok.indexOf(k) >= 0; });
        if (ok && hit.indexOf(tok) < 0) hit.push(tok);
      });
      if (hit.length) out.push({ id: a.id, name: a.name, matched: hit, future: !!a.from });
    });
    return out;
  }

  function uniq(list) {
    var seen = {};
    return (list || []).filter(function (x) { if (!BY_ID[x] || seen[x]) return false; seen[x] = 1; return true; });
  }
  function orderIds(ids) {
    var set = {};
    uniq(ids).forEach(function (x) { set[x] = 1; });
    return ALLERGENS.filter(function (a) { return set[a.id]; }).map(function (a) { return a.id; });
  }
  /** 알레르기 표시란 문구: "밀, 대두, 우유 함유" (목록 순서) */
  function allergenLine(ids) {
    var o = orderIds(ids);
    if (!o.length) return '';
    return o.map(function (id) { return BY_ID[id].short; }).join(', ') + ' 함유';
  }
  /** 혼입 주의 문구 */
  function crossContactLine(ids) {
    var o = orderIds(ids);
    if (!o.length) return '';
    return '이 제품은 알레르기 발생 가능성이 있는 ' + o.map(function (id) { return BY_ID[id].short; }).join(', ') +
      '을(를) 사용한 제품과 같은 제조 시설에서 제조하고 있습니다.';
  }

  var NET_RE = /^\d{1,6}(?:[.,]\d{1,3})?\s*(?:g|kg|mg|ml|mL|ML|l|L|ℓ|㎖|㎏|㎎|그램|킬로그램|밀리리터|리터)(?:\s*[x×*]\s*\d{1,4}\s*(?:개|입|봉|팩|매|포|병|캔|EA|ea)?)?(?:\s*[(（][^()（）]*[)）])?$/;

  /**
   * 점검 실행.
   * input: { productName, foodType, allergens:[id], noAllergen:bool, crossContact:[id], expiry, mfgDate, storage,
   *          netContent, ingredients, maker, today:'YYYY-MM-DD'(선택), apply2028:bool }
   * 반환: { items:[{field,label,level:'error'|'warn'|'info'|'ok',message}], counts:{error,warn,info,ok}, pass:bool,
   *         allergenLine, crossContactLine, detected }
   */
  function check(input) {
    var x = input || {};
    var items = [];
    function add(field, level, message) { items.push({ field: field, label: FIELD_LABELS[field] || field, level: level, message: message }); }
    function str(v) { return String(v == null ? '' : v).trim(); }

    // 제품명
    var pn = str(x.productName);
    if (!pn) add('productName', 'error', '제품명이 비어 있습니다.');
    else if (pn.length > 100) add('productName', 'warn', '제품명이 100자를 넘습니다. 표시면 글자 크기·배치를 확인하세요.');
    else add('productName', 'ok', '입력됨');

    // 식품유형
    var ft = str(x.foodType);
    if (!ft) add('foodType', 'error', '식품유형이 비어 있습니다. 식품공전상 유형을 적으세요(예: 절임식품).');
    else if (ft.length < 2) add('foodType', 'warn', '식품유형이 너무 짧습니다. 식품공전상 유형명을 그대로 적었는지 확인하세요.');
    else if (pn && ft === pn) add('foodType', 'warn', '식품유형이 제품명과 같습니다. 식품공전상 유형명인지 확인하세요.');
    else add('foodType', 'ok', '입력됨');

    // 알레르기
    var sel = orderIds(x.allergens);
    var detected = detectAllergens(x.ingredients);
    var future = !!x.apply2028 || (str(x.today) && str(x.today) >= FUTURE_DATE);
    if (!sel.length && !x.noAllergen) add('allergens', 'error', '알레르기 유발물질을 고르거나 "해당 없음"을 체크하세요.');
    else if (sel.length && x.noAllergen) add('allergens', 'error', '"해당 없음"과 유발물질 선택이 함께 되어 있습니다. 하나만 고르세요.');
    else add('allergens', 'ok', sel.length ? '표시: ' + allergenLine(sel) : '해당 없음으로 확인');
    detected.forEach(function (d) {
      if (sel.indexOf(d.id) >= 0) return;
      var a = BY_ID[d.id];
      var words = d.matched.map(function (w) { return "'" + w + "'"; }).join(', ');
      if (d.future && !future) {
        add('allergens', 'info', '원재료명에 ' + words + '이(가) 있습니다. ' + a.short + '은(는) ' + FUTURE_DATE + '부터 표시 대상입니다(조기 적용 가능).');
      } else if (d.id === 'sulfite') {
        add('allergens', 'warn', '원재료명에 ' + words + '이(가) 있습니다. ' + a.note + '이므로 잔류량을 확인하세요.');
      } else {
        add('allergens', 'warn', '원재료명에 ' + words + '이(가) 있는데 ' + a.short + ' 표시가 선택되지 않았습니다. 확인하세요.');
      }
    });
    if (!future) {
      sel.forEach(function (id) {
        if (BY_ID[id].from) add('allergens', 'info', BY_ID[id].short + '은(는) ' + BY_ID[id].from + ' 시행 항목입니다(조기 표시 가능).');
      });
    }

    // 혼입 주의
    var cc = orderIds(x.crossContact);
    var dupCc = cc.filter(function (id) { return sel.indexOf(id) >= 0; });
    if (dupCc.length) {
      add('crossContact', 'warn', '원재료로 이미 표시한 ' + dupCc.map(function (id) { return BY_ID[id].short; }).join(', ') +
        '은(는) 혼입 주의 문구에 다시 적지 않습니다.');
    }

    // 소비기한
    var exRaw = str(x.expiry);
    var ex = parseDate(exRaw);
    var mfg = str(x.mfgDate) ? parseDate(x.mfgDate) : null;
    if (!exRaw) add('expiry', 'error', '소비기한이 비어 있습니다.');
    else if (/유통\s*기한/.test(exRaw)) add('expiry', 'warn', "'유통기한' 문구가 있습니다. 2023년 1월 1일부터 소비기한 표시제가 시행되었습니다(일부 냉장 우유류 제외). 확인하세요.");
    else if (!ex.ok && /(별도|상단|하단|측면|뒷면|윗면|아랫면|밑면|용기|포장).*(표시|표기)/.test(exRaw)) {
      add('expiry', 'info', '표시 위치 안내 문구로 확인했습니다. 그 위치에 실제 날짜가 인쇄되는지 확인하세요.');
    } else if (!ex.ok) {
      add('expiry', 'error', ex.reason === 'invalid' ? '존재하지 않는 날짜입니다.' : '날짜 형식을 알 수 없습니다(예: 2027.06.30까지).');
    } else {
      var bad = false;
      if (mfg && mfg.ok && ex.iso <= mfg.iso) { add('expiry', 'error', '소비기한이 제조일자(' + mfg.iso + ')보다 늦지 않습니다.'); bad = true; }
      if (str(x.today) && ex.iso < str(x.today)) { add('expiry', 'warn', '소비기한(' + ex.iso + ')이 오늘(' + str(x.today) + ')보다 이전입니다.'); bad = true; }
      if (!bad) add('expiry', 'ok', ex.iso + '까지');
    }
    if (mfg && !mfg.ok) add('mfgDate', 'warn', '제조일자 형식을 알 수 없어 소비기한과 비교하지 않았습니다.');

    // 보관방법
    var st = str(x.storage);
    if (!st) add('storage', 'error', '보관방법이 비어 있습니다(예: 직사광선을 피해 서늘한 곳에 보관).');
    else if (/냉장/.test(st) && !/\d\s*(?:~|-|∼)?\s*-?\d*\s*(?:℃|°C|도)/.test(st)) add('storage', 'info', '냉장 보관 온도 범위를 함께 적으면 좋습니다(예: 0~10℃).');
    else if (/냉동/.test(st) && !/-\s*\d+\s*(?:℃|°C|도)/.test(st)) add('storage', 'info', '냉동 보관 온도를 함께 적으면 좋습니다(예: -18℃ 이하).');
    else add('storage', 'ok', '입력됨');

    // 기타 항목(누락은 경고)
    var nc = str(x.netContent);
    if (!nc) add('netContent', 'warn', '내용량이 비어 있습니다.');
    else if (!NET_RE.test(nc)) add('netContent', 'warn', '내용량 형식을 확인하세요(예: 500g, 1.8L, 30g×10개).');
    else add('netContent', 'ok', nc);
    var ing = str(x.ingredients);
    if (!ing) add('ingredients', 'warn', '원재료명이 비어 있어 알레르기 대조를 하지 못했습니다.');
    else add('ingredients', 'ok', tokenize(ing).length + '개 낱말 확인, 알레르기 후보 ' + detected.length + '건');
    var mk = str(x.maker);
    if (!mk) add('maker', 'warn', '영업소 명칭(상호)과 소재지가 비어 있습니다.');
    else if (mk.length < 4) add('maker', 'warn', '영업소 명칭과 소재지를 함께 적었는지 확인하세요.');
    else add('maker', 'ok', '입력됨');

    var counts = { error: 0, warn: 0, info: 0, ok: 0 };
    items.forEach(function (it) { counts[it.level]++; });
    return {
      items: items, counts: counts, pass: counts.error === 0,
      allergenLine: allergenLine(sel), crossContactLine: crossContactLine(cc.filter(function (id) { return sel.indexOf(id) < 0; })),
      detected: detected
    };
  }

  var LEVEL_TEXT = { error: '누락·오류', warn: '확인 필요', info: '참고', ok: '확인' };
  /** 복사·인쇄용 텍스트 보고서 */
  function reportText(result, input) {
    var x = input || {};
    var lines = ['[식품 표시사항 점검 결과] ' + (x.productName ? String(x.productName).trim() : '(제품명 없음)'),
      '누락·오류 ' + result.counts.error + '건 / 확인 필요 ' + result.counts.warn + '건 / 참고 ' + result.counts.info + '건'];
    result.items.forEach(function (it) {
      lines.push('- [' + LEVEL_TEXT[it.level] + '] ' + it.label + ': ' + it.message);
    });
    if (result.allergenLine) lines.push('알레르기 표시란 예시: ' + result.allergenLine);
    if (result.crossContactLine) lines.push('혼입 주의 예시: ' + result.crossContactLine);
    lines.push('※ 참고용 점검이며 법적 자문이 아닙니다. 최신 법령·고시와 관할 기관 안내를 확인하세요.');
    return lines.join('\n');
  }

  /**
   * 한 줄 요약(메신저·메일 보고용). 예)
   * "[표시사항 점검] 새콤 오이피클: 누락·오류 2 · 확인 필요 1 · 참고 0 — 누락·오류: 식품유형, 보관방법 / 확인 필요: 내용량"
   */
  function summaryLine(result, input) {
    if (!result || !result.counts) return '';
    var x = input || {};
    var name = x.productName ? String(x.productName).trim().replace(/\s+/g, ' ') : '(제품명 없음)';
    var c = result.counts;
    var line = '[표시사항 점검] ' + name + ': ' + (result.pass ? (c.warn ? '필수 항목 통과' : '누락 없음') : '누락·오류 있음') +
      ' (누락·오류 ' + c.error + ' · 확인 필요 ' + c.warn + ' · 참고 ' + c.info + ')';
    function labels(level) {
      var seen = [];
      (result.items || []).forEach(function (it) { if (it.level === level && seen.indexOf(it.label) < 0) seen.push(it.label); });
      return seen;
    }
    var parts = [];
    var e = labels('error'), w = labels('warn');
    if (e.length) parts.push('누락·오류: ' + e.join(', '));
    if (w.length) parts.push('확인 필요: ' + w.join(', '));
    return parts.length ? line + ' — ' + parts.join(' / ') : line;
  }

  return {
    summaryLine: summaryLine,
    ALLERGENS: ALLERGENS, FUTURE_DATE: FUTURE_DATE, FIELD_LABELS: FIELD_LABELS, REQUIRED: REQUIRED, OPTIONAL: OPTIONAL,
    LEVEL_TEXT: LEVEL_TEXT, parseDate: parseDate, tokenize: tokenize, detectAllergens: detectAllergens,
    allergenLine: allergenLine, crossContactLine: crossContactLine, check: check, reportText: reportText
  };
});
