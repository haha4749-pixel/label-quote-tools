#!/usr/bin/env python3
"""식품 표시사항 점검·납품 견적표 생성기 테스트 실행기 (파이썬 표준 라이브러리만 사용).

1) node --test       : label.js·quote.js 단위 테스트 + 화면 연결 정합성 테스트 (Node 22+ 디렉터리 인자 거부 회피, 자동 탐색)
2) 파이썬 독립 재계산 : 같은 입력을 파이썬(Decimal/datetime/csv)으로 따로 계산해 JS 결과와 대조
   - 견적 금액(공급가액 반올림, 부가세 절사/반올림/올림, 합계 기준/품목별) 무작위 600건
   - CSV 를 파이썬 csv 모듈로 다시 읽어 칸 값 대조(쉼표·따옴표·줄바꿈·수식 문자 포함)
   - 금액 한글 표기 무작위 300건
   - 날짜 파싱(존재하지 않는 날짜 거부) 무작위 400건
3) verify.py          : index.html 등 정적 검증

사용: python run_tests.py   (종료 코드 0 = 전부 통과)
"""
import csv
import datetime as dt
import io
import json
import os
import random
import re
import shutil
import subprocess
import sys
from decimal import ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP, Decimal

ROOT = os.path.dirname(os.path.abspath(__file__))


def run_node_tests():
    node = shutil.which("node")
    if not node:
        print("[실패] node 를 찾을 수 없습니다 (Node 20 이상 필요)")
        return False, 0
    proc = subprocess.run([node, "--test"], cwd=ROOT, capture_output=True,
                          text=True, encoding="utf-8", errors="replace")
    out = proc.stdout + proc.stderr
    m_pass = re.search(r"^ℹ pass (\d+)", out, re.M) or re.search(r"^# pass (\d+)", out, re.M)
    m_fail = re.search(r"^ℹ fail (\d+)", out, re.M) or re.search(r"^# fail (\d+)", out, re.M)
    passed = int(m_pass.group(1)) if m_pass else 0
    failed = int(m_fail.group(1)) if m_fail else (0 if proc.returncode == 0 else 1)
    if proc.returncode != 0 or failed:
        print(out)
    print(f"[node --test] pass {passed}, fail {failed}")
    return proc.returncode == 0 and failed == 0 and passed > 0, passed


def node_eval(expr_js):
    """label.js(L)·quote.js(Q) 를 불러 expr 결과를 JSON 으로 받는다(스크립트는 stdin 으로 전달)."""
    script = ("const L=require('./label.js');const Q=require('./quote.js');"
              f"process.stdout.write(JSON.stringify({expr_js}));")
    proc = subprocess.run([shutil.which("node"), "-"], cwd=ROOT, input=script, capture_output=True,
                          text=True, encoding="utf-8")
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr)
    return json.loads(proc.stdout)


# ------------------------------------------------------------ 파이썬 독립 구현
ROUND = {"floor": ROUND_FLOOR, "round": ROUND_HALF_UP, "ceil": ROUND_CEILING}


def py_quote(lines, vat_mode, vat_round, rate=10):
    taxable = exempt = line_vat = Decimal(0)
    out = []
    for qty, price, tax in lines:
        supply = (Decimal(qty) * Decimal(price)).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        vat = (supply * rate / Decimal(100)).quantize(Decimal(1), rounding=ROUND[vat_round]) if tax == "taxable" else Decimal(0)
        out.append((int(supply), int(vat)))
        if tax == "taxable":
            taxable += supply
            line_vat += vat
        else:
            exempt += supply
    vat_total = line_vat if vat_mode == "line" else (taxable * rate / Decimal(100)).quantize(Decimal(1), rounding=ROUND[vat_round])
    return {"lines": out, "taxableSupply": int(taxable), "exemptSupply": int(exempt), "vat": int(vat_total),
            "total": int(taxable + exempt + vat_total)}


def py_korean(n):
    if n == 0:
        return "영"
    digits = "_일이삼사오육칠팔구"
    small = ["", "십", "백", "천"]
    big = ["", "만", "억", "조"]
    s = str(n)
    groups = []
    while s:
        groups.insert(0, s[-4:])
        s = s[:-4]
    out = ""
    for gi, g in enumerate(groups):
        g = g.rjust(4, "0")
        part = "".join(digits[int(c)] + small[3 - i] for i, c in enumerate(g) if c != "0")
        if part:
            out += part + big[len(groups) - 1 - gi]
    return out


def rand_dec(rnd, int_max, scale):
    whole = rnd.randrange(0, int_max)
    if scale and rnd.random() < 0.5:
        frac = str(rnd.randrange(0, 10 ** scale)).rjust(scale, "0").rstrip("0")
        return f"{whole}.{frac}" if frac else str(whole)
    return str(whole)


def cross_check():
    fails = 0
    count = 0

    def check(name, ok, detail=""):
        nonlocal fails, count
        count += 1
        if not ok:
            fails += 1
            if fails <= 20:
                print(f"  [불일치] {name} {detail}")

    rnd = random.Random(20261219)
    # 1) 견적 금액
    quotes = []
    for _ in range(600):
        n = rnd.randrange(1, 6)
        lines = []
        for _ in range(n):
            qty = rand_dec(rnd, 5000, 3)
            if Decimal(qty) == 0:
                qty = "1"
            price = rand_dec(rnd, 200000, 2)
            lines.append((qty, price, "taxable" if rnd.random() < 0.75 else "exempt"))
        quotes.append({"lines": lines, "mode": rnd.choice(["total", "line"]), "round": rnd.choice(["floor", "round", "ceil"])})
    js_all = node_eval("%s.map(c=>Q.calcQuote(c.lines.map(l=>({name:'x',qty:l[0],price:l[1],tax:l[2]})),{vatMode:c.mode,vatRound:c['round']}))"
                       % json.dumps(quotes))
    for c, js in zip(quotes, js_all):
        py = py_quote(c["lines"], c["mode"], c["round"])
        ok = js["ok"] and all(js[k] == py[k] for k in ("taxableSupply", "exemptSupply", "vat", "total")) and \
            [(l["supply"], l["vat"]) for l in js["lines"]] == py["lines"]
        check(f"quote{c['lines'][:1]}..{c['mode']}/{c['round']}", ok, f"js={[js[k] for k in ('taxableSupply','exemptSupply','vat','total')]} py={py}")

    # 2) CSV 왕복
    tricky = ['피클, 슬라이스', '3"x4" 규격', '줄\n바꿈', '=SUM(A1:A9)', '+82-10', '-할인', '@멘션', '평범한 품명', '탭\t포함', ' 앞공백']
    csv_lines = [{"name": tricky[i % len(tricky)], "spec": tricky[(i + 3) % len(tricky)], "unit": "박스",
                  "qty": rand_dec(rnd, 100, 3) or "1", "price": rand_dec(rnd, 99999, 2), "tax": "taxable" if i % 3 else "exempt"}
                 for i in range(30)]
    for l in csv_lines:
        if Decimal(l["qty"]) == 0:
            l["qty"] = "2"
    raw = node_eval("(()=>{const ls=%s;const q=Q.calcQuote(ls,{});return [Q.toCSV(q,ls,{client:'가,나\"다(예시)',date:'2026-12-19'}),q]})()"
                    % json.dumps(csv_lines, ensure_ascii=False))
    text, q = raw
    check("csv BOM", text.startswith("\ufeff"))
    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"), newline="")))
    check("csv 수신 칸", rows[1] == ["수신", '가,나"다(예시)'], str(rows[1]))
    hi = rows.index(["번호", "품명", "규격", "단위", "수량", "단가", "공급가액", "부가세", "합계", "과세구분"])
    body = rows[hi + 1: hi + 1 + len(csv_lines)]

    def expect_cell(s):
        return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s

    for i, (l, r, row) in enumerate(zip(csv_lines, q["lines"], body)):
        exp = [str(i + 1), expect_cell(l["name"].strip()), expect_cell(l["spec"].strip()), "박스",
               None, None, str(r["supply"]), str(r["vat"]),
               str(r["total"]), "과세" if l["tax"] == "taxable" else "면세"]
        check(f"csv row {i + 1} 칸 수", len(row) == 10, str(row))
        if len(row) == 10:
            check(f"csv row {i + 1}", all(e is None or e == a for e, a in zip(exp, row))
                  and Decimal(row[4]) == Decimal(l["qty"]) and Decimal(row[5]) == Decimal(l["price"]), f"{row} vs {exp}")
    check("csv 합계 줄", rows[-1] == ["합계금액", str(q["total"])], str(rows[-1]))

    # 3) 금액 한글 표기
    nums = [rnd.randrange(0, 10 ** rnd.randrange(1, 16)) for _ in range(300)] + [0, 1, 10, 10000, 100000000, 10 ** 12, 9007199254740991]
    js_k = node_eval("%s.map(n=>Q.koreanAmount(n))" % json.dumps(nums))
    for n, k in zip(nums, js_k):
        check(f"korean({n})", k == py_korean(n), f"js={k} py={py_korean(n)}")

    # 4) 날짜 파싱: 무작위 연월일(존재하지 않는 날짜 포함)
    dates = []
    for _ in range(400):
        y, m, d = rnd.randrange(1999, 2101), rnd.randrange(1, 14), rnd.randrange(1, 33)
        sep = rnd.choice(["-", ".", "/", "", "년"])
        if sep == "":
            s = f"{y}{m:02d}{d:02d}"
        elif sep == "년":
            s = f"{y}년 {m}월 {d}일"
        else:
            s = f"{y}{sep}{m}{sep}{d}"
        dates.append((s + rnd.choice(["", "까지", " 까지"]), y, m, d))
    js_d = node_eval("%s.map(s=>L.parseDate(s))" % json.dumps([x[0] for x in dates], ensure_ascii=False))
    for (s, y, m, d), r in zip(dates, js_d):
        try:
            iso = dt.date(y, m, d).isoformat()
        except ValueError:
            iso = None
        check(f"parseDate({s})", (r.get("iso") == iso) if iso else (not r["ok"]), json.dumps(r))

    print(f"[파이썬 독립 재계산 대조] {count}건 중 불일치 {fails}건 (견적 {len(quotes)}건, 한글금액 {len(nums)}건, 날짜 {len(dates)}건 포함)")
    return fails == 0, count


def main():
    ok_node, n_node = run_node_tests()
    ok_cross, n_cross = (False, 0)
    if shutil.which("node"):
        try:
            ok_cross, n_cross = cross_check()
        except Exception as e:  # noqa: BLE001
            print(f"[실패] 대조 중 오류: {e}")
    proc = subprocess.run([sys.executable, os.path.join(ROOT, "verify.py")], cwd=ROOT,
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    sys.stdout.write(proc.stdout + proc.stderr)
    ok_verify = proc.returncode == 0
    all_ok = ok_node and ok_cross and ok_verify
    print(f"\n결과: {'전부 통과' if all_ok else '실패 있음'} "
          f"(node {n_node}건, 대조 {n_cross}건, verify {'통과' if ok_verify else '실패'})")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
