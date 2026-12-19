/* 화면 연결부. 점검·계산 로직은 label.js(LabelCheck)·quote.js(QuoteCalc)에 있다. 네트워크 호출·저장 없음. */
(function () {
  'use strict';
  var L = window.LabelCheck;
  var Q = window.QuoteCalc;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function todayIso(offsetDays) {
    var d = new Date(Date.now() + (offsetDays || 0) * 86400000);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }
  function copyText(text, done) {
    done = done || function (ok) { toast(ok ? '복사했습니다' : '복사하지 못했습니다. 직접 선택해 복사하세요'); };
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      done(ok);
    }
    // 권한 창·백그라운드 탭에서 writeText 가 끝나지 않는 경우가 있어 1.5초 안에 답이 없으면 폴백으로 넘긴다
    var settled = false;
    function finish(ok) { if (settled) return; settled = true; clearTimeout(timer); done(ok); }
    function fallbackOnce() { if (settled) return; settled = true; clearTimeout(timer); fallback(); }
    var timer = null;
    if (navigator.clipboard && window.isSecureContext) {
      timer = setTimeout(fallbackOnce, 1500);
      navigator.clipboard.writeText(text).then(function () { finish(true); }, fallbackOnce);
    } else fallback();
  }

  // ---------------------------------------------------------------- 한 줄 복사 카드
  var lastLine = { label: '', quote: '' };
  var EMPTY_LINE = { label: '항목을 입력하면 요약이 나옵니다', quote: '품목을 1개 이상 계산하면 요약이 나옵니다' };
  function showLine(k, text) {
    lastLine[k] = text || '';
    var p = $('line-' + k), b = $('copy-' + k);
    p.textContent = text || EMPTY_LINE[k];
    p.classList.toggle('is-empty', !text);
    b.disabled = !text;
  }
  function selectText(node) { // 복사가 막힌 브라우저: 길게 눌러 복사할 수 있게 문장을 선택해 둔다
    try {
      var range = document.createRange();
      range.selectNodeContents(node);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) { /* 무시 */ }
  }
  function copyLine(k) {
    var text = lastLine[k];
    var b = $('copy-' + k);
    if (!text) return;
    copyText(text, function (ok) {
      if (!ok) { selectText($('line-' + k)); toast('복사하지 못했습니다. 선택된 문장을 길게 눌러 복사하세요'); return; }
      b.textContent = '복사됨';
      b.classList.add('copied');
      toast('복사했습니다');
      clearTimeout(b._t);
      b._t = setTimeout(function () { b.textContent = '한 줄 복사'; b.classList.remove('copied'); }, 2000);
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-copy-line]'), function (b) {
    b.addEventListener('click', function () { copyLine(b.getAttribute('data-copy-line')); });
  });

  // ---------------------------------------------------------------- 모바일 입력 편의
  // Enter(키패드의 '다음') → 다음 입력칸. 견적 품목표 마지막 줄 단가에서 Enter 면 새 줄을 만들고 품명으로 이동.
  function nextField(el) {
    var scope = el.closest('[role=tabpanel]');
    if (!scope) return null;
    var list = Array.prototype.filter.call(scope.querySelectorAll('input[type=text], input[type=date], select'), function (x) {
      return !x.disabled && x.offsetParent !== null;
    });
    var i = list.indexOf(el);
    return i >= 0 && i < list.length - 1 ? list[i + 1] : null;
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing) return;
    var el = e.target;
    if (!el || el.tagName !== 'INPUT' || (el.type !== 'text' && el.type !== 'date')) return;
    e.preventDefault();
    var cell = el.getAttribute('data-row-key');
    if (cell === 'price' && Number(el.getAttribute('data-row')) === rows.length - 1) {
      rows.push(blankRow());
      renderRows();
      runQuote();
      var first = $('q-rows').querySelector('input[data-row="' + (rows.length - 1) + '"][data-row-key="name"]');
      if (first) first.focus();
      return;
    }
    var n = cell ? $('q-rows').querySelector('input[data-row="' + el.getAttribute('data-row') + '"][data-row-key="' +
      ROW_KEYS[ROW_KEYS.indexOf(cell) + 1] + '"]') : null;
    n = n || nextField(el);
    if (n) n.focus(); else el.blur();
  });

  // ---------------------------------------------------------------- 탭
  function setTab(name) {
    ['label', 'quote'].forEach(function (n) {
      var on = n === name;
      $('tab-' + n).classList.toggle('active', on);
      $('tab-' + n).setAttribute('aria-selected', on ? 'true' : 'false');
      $('panel-' + n).hidden = !on;
    });
  }
  $('tab-label').addEventListener('click', function () { setTab('label'); });
  $('tab-quote').addEventListener('click', function () { setTab('quote'); });

  // ---------------------------------------------------------------- ① 표시사항 점검
  var LB_TEXT = ['lb-name', 'lb-type', 'lb-exp', 'lb-storage', 'lb-net', 'lb-mfg', 'lb-ing', 'lb-maker'];
  function buildChips(boxId, prefix) {
    var box = $(boxId);
    L.ALLERGENS.forEach(function (a) {
      var lab = el('label', 'chip' + (a.from ? ' chip-future' : ''));
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = a.id;
      cb.id = prefix + a.id;
      lab.appendChild(cb);
      lab.appendChild(document.createTextNode(' ' + a.short + (a.from ? ' (2028~)' : '')));
      if (a.note) lab.title = a.note;
      box.appendChild(lab);
    });
  }
  buildChips('lb-allergens', 'al-');
  buildChips('lb-cross', 'cc-');

  function checkedIds(boxId) {
    return Array.prototype.slice.call($(boxId).querySelectorAll('input:checked')).map(function (c) { return c.value; });
  }
  function labelInput() {
    return {
      productName: $('lb-name').value, foodType: $('lb-type').value, expiry: $('lb-exp').value, storage: $('lb-storage').value,
      netContent: $('lb-net').value, mfgDate: $('lb-mfg').value, ingredients: $('lb-ing').value, maker: $('lb-maker').value,
      allergens: checkedIds('lb-allergens'), crossContact: checkedIds('lb-cross'),
      noAllergen: $('lb-none').checked, apply2028: $('lb-2028').checked, today: todayIso()
    };
  }
  var lastLabel = null;
  function runLabel() {
    var input = labelInput();
    var r = L.check(input);
    lastLabel = { input: input, result: r };
    $('lb-summary').textContent = (r.pass ? '필수 항목 누락 없음' : '누락·오류가 있습니다') +
      ' — 누락·오류 ' + r.counts.error + ' · 확인 필요 ' + r.counts.warn + ' · 참고 ' + r.counts.info;
    $('lb-summary').className = 'summary ' + (r.pass ? (r.counts.warn ? 'is-warn' : 'is-ok') : 'is-error');
    var list = $('lb-list');
    list.textContent = '';
    var order = { error: 0, warn: 1, info: 2, ok: 3 };
    r.items.slice().sort(function (a, b) { return order[a.level] - order[b.level]; }).forEach(function (it) {
      var li = el('li', 'lv-' + it.level);
      li.appendChild(el('span', 'badge', L.LEVEL_TEXT[it.level]));
      li.appendChild(el('strong', null, ' ' + it.label + ': '));
      li.appendChild(document.createTextNode(it.message));
      list.appendChild(li);
    });
    var lines = $('lb-lines');
    lines.textContent = '';
    if (r.allergenLine) lines.appendChild(el('p', 'allergen-line', '알레르기 표시란 예시: ' + r.allergenLine));
    if (r.crossContactLine) lines.appendChild(el('p', 'cross-line', '혼입 주의 예시: ' + r.crossContactLine));
    var touched = LB_TEXT.some(function (id) { return $(id).value.trim(); }) || input.allergens.length || input.noAllergen;
    showLine('label', touched ? L.summaryLine(r, input) : '');
  }
  LB_TEXT.forEach(function (id) { $(id).addEventListener('input', runLabel); });
  ['lb-allergens', 'lb-cross'].forEach(function (id) { $(id).addEventListener('change', runLabel); });
  $('lb-none').addEventListener('change', runLabel);
  $('lb-2028').addEventListener('change', runLabel);
  $('lb-copy').addEventListener('click', function () { runLabel(); copyText(L.reportText(lastLabel.result, lastLabel.input)); });
  $('lb-print').addEventListener('click', function () { runLabel(); window.print(); });
  $('lb-clear').addEventListener('click', function () {
    LB_TEXT.forEach(function (id) { $(id).value = ''; });
    Array.prototype.forEach.call(document.querySelectorAll('#panel-label input[type=checkbox]'), function (c) { c.checked = false; });
    runLabel();
  });
  $('lb-sample').addEventListener('click', function () {
    $('lb-name').value = '새콤 오이피클(예시)';
    $('lb-type').value = '절임식품';
    $('lb-exp').value = todayIso(365).replace(/-/g, '.') + '까지';
    $('lb-storage').value = '직사광선을 피해 서늘한 곳에 보관, 개봉 후 0~10℃ 냉장 보관';
    $('lb-net').value = '500g';
    $('lb-mfg').value = todayIso().replace(/-/g, '.');
    $('lb-ing').value = '오이(국산), 정제수, 설탕, 양조식초, 정제소금, 간장(대두, 밀), 혼합제제';
    $('lb-maker').value = '예시식품(주) ○○시 ○○로 00';
    Array.prototype.forEach.call(document.querySelectorAll('#panel-label input[type=checkbox]'), function (c) { c.checked = false; });
    $('al-soy').checked = true;
    runLabel();
    toast('예시를 채웠습니다(가상 제품)');
  });

  // ---------------------------------------------------------------- ② 납품 견적표
  var rows = [];
  /** "1234567.5" → "1,234,567.5". 숫자 형식이 아니면 그대로 둔다(오류 표시는 calcQuote 가 함). */
  function groupNum(v) {
    var s = Q.normalizeDec(v); // 0009: 전각 숫자·₩·원·공백도 정리해 콤마 형식으로 보여 줌
    if (!/^\d+(\.\d*)?$/.test(s)) return String(v == null ? '' : v);
    return Q.formatNum(s.replace(/^0+(?=\d)/, ''));
  }
  var ROW_KEYS = ['name', 'spec', 'unit', 'qty', 'price'];
  function blankRow() { return { name: '', spec: '', unit: '', qty: '', price: '', tax: 'taxable' }; }
  function quoteOpt() { return { vatRate: 10, vatMode: $('q-vatmode').value, vatRound: $('q-round').value }; }

  function renderRows() {
    var tb = $('q-rows');
    tb.textContent = '';
    rows.forEach(function (r, i) {
      var tr = el('tr');
      ROW_KEYS.forEach(function (k) {
        var td = el('td');
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.value = r[k];
        inp.setAttribute('aria-label', { name: '품명', spec: '규격', unit: '단위', qty: '수량', price: '단가' }[k] + ' ' + (i + 1));
        inp.setAttribute('autocomplete', 'off');
        inp.setAttribute('enterkeyhint', 'next');
        inp.setAttribute('data-row', String(i));
        inp.setAttribute('data-row-key', k);
        if (k === 'qty' || k === 'price') {
          inp.inputMode = 'decimal';
          inp.className = 'num';
          // 입력을 마치면 천단위 콤마로 정리(1234567 → 1,234,567). 계산은 parseDec 가 콤마를 무시하므로 같다.
          inp.addEventListener('blur', function () {
            var g = groupNum(inp.value);
            if (g !== inp.value) { inp.value = g; rows[i][k] = g; }
          });
        }
        inp.addEventListener('input', function () { rows[i][k] = inp.value; runQuote(); });
        td.appendChild(inp);
        tr.appendChild(td);
      });
      var tdTax = el('td');
      var sel = document.createElement('select');
      sel.setAttribute('aria-label', '과세 구분 ' + (i + 1));
      Object.keys(Q.TAX_TYPES).forEach(function (k) {
        var o = document.createElement('option');
        o.value = k;
        o.textContent = Q.TAX_TYPES[k];
        sel.appendChild(o);
      });
      sel.value = r.tax;
      sel.addEventListener('change', function () { rows[i].tax = sel.value; runQuote(); });
      tdTax.appendChild(sel);
      tr.appendChild(tdTax);
      tr.appendChild(el('td', 'num supply-cell', ''));
      var tdDel = el('td');
      var del = el('button', 'btn-del', '삭제');
      del.type = 'button';
      del.setAttribute('aria-label', (i + 1) + '번 품목 삭제');
      del.addEventListener('click', function () { rows.splice(i, 1); if (!rows.length) rows.push(blankRow()); renderRows(); runQuote(); });
      tdDel.appendChild(del);
      tr.appendChild(tdDel);
      tb.appendChild(tr);
    });
  }

  var lastQuote = null;
  function metaText() {
    return {
      title: '견적서', client: $('q-client').value.trim(), supplier: $('q-supplier').value.trim(),
      contact: $('q-contact').value.trim(), date: $('q-date').value, validUntil: $('q-valid').value, note: $('q-note').value.trim()
    };
  }
  function addRowCells(tr, cells, cls) {
    cells.forEach(function (c, idx) { tr.appendChild(el('td', cls && cls[idx] ? cls[idx] : null, c)); });
  }
  function runQuote() {
    var q = Q.calcQuote(rows, quoteOpt());
    var meta = metaText();
    lastQuote = { quote: q, meta: meta };
    // 편집표 공급가액 칸
    var cells = $('q-rows').querySelectorAll('.supply-cell');
    q.lines.forEach(function (r, i) { if (cells[i]) cells[i].textContent = r.ok ? Q.formatWon(r.supply) : '-'; });
    // 오류
    var eb = $('q-errors');
    eb.textContent = '';
    q.errors.forEach(function (e) {
      var blank = e.index >= 0 && ROW_KEYS.every(function (k) { return !String(rows[e.index][k]).trim(); });
      if (blank) return; // 빈 줄은 조용히 건너뜀(계산·CSV 에서 제외)
      eb.appendChild(el('p', null, (e.index >= 0 ? (e.index + 1) + '번 품목: ' : '') + e.messages.join(' ')));
    });
    // 인쇄용 견적표
    var mb = $('qs-meta');
    mb.textContent = '';
    [['수신', meta.client ? meta.client + ' 귀하' : ''], ['공급자', meta.supplier], ['담당·연락처', meta.contact],
      ['견적일', meta.date], ['유효기간', meta.validUntil ? meta.validUntil + '까지' : '']].forEach(function (p) {
      if (!p[1]) return;
      var row = el('div', 'meta-row');
      row.appendChild(el('span', 'k', p[0]));
      row.appendChild(el('span', 'v', p[1]));
      mb.appendChild(row);
    });
    $('qs-korean').textContent = '합계금액: 일금 ' + Q.koreanAmount(q.total) + '원정 (₩' + Q.formatWon(q.total) + ', 부가세 포함)';
    var body = $('qs-body');
    body.textContent = '';
    var n = 0;
    q.lines.forEach(function (r, i) {
      if (!r.ok) return;
      n++;
      var tr = el('tr');
      var l = rows[i];
      addRowCells(tr, [String(n), l.name.trim(), l.spec.trim(), l.unit.trim(), Q.formatNum(r.qty), Q.formatNum(r.price),
        Q.formatWon(r.supply), Q.formatWon(r.vat), Q.TAX_TYPES[r.tax]], [null, null, null, null, 'num', 'num', 'num', 'num', null]);
      body.appendChild(tr);
    });
    var tt = $('qs-totals');
    tt.textContent = '';
    [['과세 공급가액', q.taxableSupply], ['면세 공급가액', q.exemptSupply], ['부가세(' + q.vatRate + '%, ' + Q.VAT_MODES[q.vatMode] + ', ' + Q.ROUND_MODES[q.vatRound] + ')', q.vat],
      ['합계금액', q.total]].forEach(function (p, idx) {
      var row = el('div', 'row' + (idx === 3 ? ' strong' : ''));
      row.appendChild(el('span', null, p[0]));
      row.appendChild(el('span', 'v', Q.formatWon(p[1]) + '원'));
      tt.appendChild(row);
    });
    $('qs-note').textContent = (meta.note ? '비고: ' + meta.note + ' · ' : '') + '단가는 부가세 별도 금액입니다.';
    showLine('quote', Q.summaryLine(q, meta));
  }
  ['q-client', 'q-supplier', 'q-contact', 'q-date', 'q-valid', 'q-note'].forEach(function (id) { $(id).addEventListener('input', runQuote); });
  ['q-vatmode', 'q-round'].forEach(function (id) { $(id).addEventListener('change', runQuote); });
  $('q-add').addEventListener('click', function () { rows.push(blankRow()); renderRows(); runQuote(); });
  $('q-clear').addEventListener('click', function () {
    rows = [blankRow()];
    ['q-client', 'q-supplier', 'q-contact', 'q-note'].forEach(function (id) { $(id).value = ''; });
    renderRows();
    runQuote();
  });
  $('q-sample').addEventListener('click', function () {
    var s = Q.SAMPLE;
    rows = s.lines.map(function (l) { return { name: l.name, spec: l.spec, unit: l.unit, qty: l.qty, price: l.price, tax: l.tax }; });
    $('q-client').value = s.meta.client;
    $('q-supplier').value = s.meta.supplier;
    $('q-contact').value = s.meta.contact;
    $('q-note').value = s.meta.note;
    $('q-date').value = todayIso();
    $('q-valid').value = todayIso(s.meta.validDays);
    renderRows();
    runQuote();
    toast('예시를 채웠습니다(가상 거래처·단가)');
  });
  $('q-csv').addEventListener('click', function () {
    runQuote();
    var q = lastQuote.quote;
    if (!q.lines.some(function (r) { return r.ok; })) { toast('계산된 품목이 없습니다'); return; }
    var csv = Q.toCSV(q, rows, lastQuote.meta);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '견적서_' + (lastQuote.meta.date || todayIso()) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('CSV를 만들었습니다(엑셀에서 바로 열림)');
  });
  $('q-print').addEventListener('click', function () { runQuote(); window.print(); });

  // ---------------------------------------------------------------- 시작
  $('q-date').value = todayIso();
  $('q-valid').value = todayIso(30);
  rows = [blankRow()];
  renderRows();
  runLabel();
  runQuote();
})();
