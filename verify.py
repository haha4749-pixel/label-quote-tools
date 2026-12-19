#!/usr/bin/env python3
"""index.html 및 정적 파일 검증 (파이썬 표준 라이브러리만).

- 필수 id(입력칸·결과·버튼·견적표·광고 자리·관련 도구·면책) 존재, id 중복 없음
- 외부 스크립트/스타일/이미지/iframe 없음(로컬 파일만), 인라인 script·이벤트 핸들러 없음
- meta viewport / meta description / charset / title / lang="ko"
- 광고 자리는 빈 placeholder(실제 AdSense 코드·게시자 ID 없음)
- 관련 도구 칸은 트랙2 허브 위젯(data-related-tools, data-current) — 정적 링크 없음
- 한 줄 복사 카드(탭마다, 인쇄 제외 영역 안), 텍스트 입력칸 enterkeyhint
- 면책 문구에 '법적 자문' 아님·'참고용'·'식품 등의 표시기준'·'가상' 예시 안내
- style.css 에 @media print 와 모바일 기준(min-width) 규칙, 외부 리소스 없음
- JS 파일에 네트워크 호출(fetch/XMLHttpRequest/WebSocket/sendBeacon/외부 URL)·eval·innerHTML 없음
- 샘플 데이터에 실제처럼 보이는 연락처·사업자번호 형식 없음
- 저장소에 desktop.ini 없음, test/ 아래에는 *.test.js 만

사용: python verify.py   (종료 코드 0 = 통과)
"""
import os
import re
import subprocess
import sys
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.abspath(__file__))

REQUIRED_IDS = [
    # 공통
    "tab-label", "tab-quote", "panel-label", "panel-quote", "toast",
    "ad-top", "ad-bottom", "related-tools", "disclaimer",
    # ① 표시사항 점검
    "lb-name", "lb-type", "lb-exp", "lb-storage", "lb-allergens", "lb-none", "lb-2028", "lb-cross",
    "lb-net", "lb-mfg", "lb-ing", "lb-maker", "lb-sample", "lb-clear", "lb-copy", "lb-print",
    "lb-report", "lb-summary", "lb-list", "lb-lines",
    # ② 견적표
    "q-client", "q-supplier", "q-contact", "q-date", "q-valid", "q-vatmode", "q-round", "q-note",
    "q-rows", "q-errors", "q-add", "q-sample", "q-clear", "q-csv", "q-print",
    "q-sheet", "qs-title", "qs-meta", "qs-korean", "qs-body", "qs-totals", "qs-note",
    # 한 줄 복사 카드(0002)
    "cc-label", "line-label", "copy-label", "cc-quote", "line-quote", "copy-quote",
]
LOCAL_FILES = ["index.html", "label.js", "quote.js", "app.js", "style.css", "README.md", "run_tests.py", "verify.py",
               "related-tools.js", "related-tools.css"]
WIDGET_JS = "related-tools.js"  # 트랙2 허브 integration/related-tools.js 사본(데이터에 공개 도구 주소가 있어 https 규칙만 제외)
JS_FILES = ["label.js", "quote.js", "app.js"]


class Collector(HTMLParser):
    VOID = ("input", "meta", "link", "br", "img", "hr")

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tags = []
        self.text_by_id = {}
        self._stack = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags.append((tag, a))
        if tag not in self.VOID:
            self._stack.append(a.get("id"))

    def handle_endtag(self, tag):
        if tag not in self.VOID and self._stack:
            self._stack.pop()

    def handle_data(self, data):
        for i in self._stack:
            if i:
                self.text_by_id[i] = self.text_by_id.get(i, "") + data


def is_external(url):
    return bool(re.match(r"^\s*(https?:)?//", url or "", re.I)) or (url or "").strip().lower().startswith("data:text/javascript")


def main():
    errors = []
    checks = 0

    def check(cond, msg):
        nonlocal checks
        checks += 1
        if not cond:
            errors.append(msg)

    for f in LOCAL_FILES:
        check(os.path.isfile(os.path.join(ROOT, f)), f"파일 없음: {f}")

    with open(os.path.join(ROOT, "index.html"), encoding="utf-8") as fh:
        html = fh.read()
    p = Collector()
    p.feed(html)

    ids = [a.get("id") for _, a in p.tags if a.get("id")]
    dup = sorted({i for i in ids if ids.count(i) > 1})
    check(not dup, f"id 중복: {dup}")
    for rid in REQUIRED_IDS:
        check(rid in ids, f"필수 id 없음: #{rid}")

    html_tag = next((a for t, a in p.tags if t == "html"), {})
    check(html_tag.get("lang") == "ko", "html lang=\"ko\" 아님")
    metas = [a for t, a in p.tags if t == "meta"]
    vp = next((m for m in metas if m.get("name") == "viewport"), None)
    check(vp is not None and "width=device-width" in (vp.get("content") or ""), "meta viewport(width=device-width) 없음")
    desc = next((m for m in metas if m.get("name") == "description"), None)
    check(desc is not None and 50 <= len(desc.get("content") or "") <= 160, "meta description 없음 또는 길이(50~160자) 벗어남")
    check(any(m.get("charset", "").lower() == "utf-8" for m in metas), "meta charset utf-8 없음")
    check(re.search(r"<title>[^<]{10,}</title>", html) is not None, "title 없음")

    scripts = [a for t, a in p.tags if t == "script"]
    check([s.get("src") for s in scripts] == ["label.js", "quote.js", "app.js", WIDGET_JS], "script 순서(label.js, quote.js → app.js → related-tools.js) 잘못됨")
    check("defer" in next((s for s in scripts if s.get("src") == WIDGET_JS), {}), "related-tools.js 는 defer")
    check("related-tools.css" in [a.get("href") for t, a in p.tags if t == "link"], "related-tools.css 링크 없음")
    for s in scripts:
        src = s.get("src")
        check(src is not None, "인라인 script 금지(파일로 분리)")
        check(not is_external(src), f"외부 스크립트: {src}")
        if src:
            check(os.path.isfile(os.path.join(ROOT, src)), f"스크립트 파일 없음: {src}")
    for t, a in p.tags:
        for attr in ("href", "src", "action", "data", "poster"):
            if attr in a:
                check(not is_external(a[attr]), f"외부 리소스: <{t} {attr}={a[attr]}>")
        if t in ("iframe", "object", "embed", "img", "form"):
            errors.append(f"허용하지 않는 태그: <{t}>")
        for attr in a:
            if attr.startswith("on"):
                errors.append(f"인라인 이벤트 핸들러 금지: <{t} {attr}>")
    check(not any(t == "a" for t, _ in p.tags), "링크(<a>) 없음이어야 함(가짜 제휴 링크 금지)")

    # 광고 자리: 빈 placeholder 만
    ad_slots = [a for t, a in p.tags if "ad-slot" in (a.get("class") or "").split()]
    check(len(ad_slots) >= 2, "광고 placeholder(.ad-slot) 2개 이상 필요")
    for a in ad_slots:
        check(a.get("data-ad-placeholder"), f"광고 자리 data-ad-placeholder 없음: #{a.get('id')}")
        check("no-print" in (a.get("class") or ""), f"광고 자리는 인쇄 제외(no-print)여야 함: #{a.get('id')}")
    low = html.lower()
    for bad in ("adsbygoogle", "ca-pub-", "pagead2.googlesyndication", "googletagmanager", "gtag(", "data-ad-client"):
        check(bad not in low, f"실제 광고/추적 코드 흔적: {bad}")
    m = re.search(r'<section[^>]*id="related-tools".*?</section>', html, re.S)
    check(m is not None and "data-related-tools" in m.group(0) and 'data-current="label-quote-tools"' in m.group(0)
          and "href" not in m.group(0) and "no-print" in m.group(0), "관련 도구 칸: 위젯 속성·정적 링크 없음·인쇄 제외")

    # 한 줄 복사 카드: 입력 영역(no-print) 안, 인쇄 대상(#lb-report, #q-sheet) 밖
    for k, before in (("label", 'id="lb-report"'), ("quote", 'id="q-sheet"')):
        pos = html.find('id="cc-%s"' % k)
        check(0 < pos < html.find(before), f"#cc-{k}: 결과(인쇄 영역)보다 앞, 입력 영역 안에 있어야 함")
        check(re.search(r'<div class="copy-card" id="cc-%s">\s*<p class="copy-line" id="line-%s"[^>]*></p>\s*<button type="button" class="btn-copy-line" id="copy-%s" data-copy-line="%s">' % (k, k, k, k), html) is not None,
              f"#cc-{k}: 카드 구조")
    texts = [a for t, a in p.tags if t == "input" and a.get("type") == "text"]
    check(len(texts) >= 11 and all(a.get("enterkeyhint") in ("next", "done") for a in texts), "텍스트 입력칸 enterkeyhint 누락")

    # 면책
    dis = p.text_by_id.get("disclaimer", "")
    for word in ("법적 자문", "참고용", "식품 등의 표시기준", "별표 2", "가상"):
        check(word in dis, f"면책 문구에 '{word}' 없음")

    # 인쇄 대상은 no-print 밖, 입력 영역은 no-print 안
    check(re.search(r'<article class="sheet" id="q-sheet">', html) is not None, "견적표(#q-sheet)는 class=sheet 만(인쇄 대상)")
    check(re.search(r'<div class="report" id="lb-report"', html) is not None, "점검 결과(#lb-report)는 인쇄 대상")

    # CSS
    with open(os.path.join(ROOT, "style.css"), encoding="utf-8") as fh:
        css = fh.read()
    check("@media print" in css, "style.css 에 @media print 없음")
    check(re.search(r"@media\s*\(min-width", css) is not None, "style.css 에 반응형(min-width) 규칙 없음")
    check(re.search(r"@import|url\(\s*['\"]?(https?:)?//", css) is None, "style.css 외부 리소스")

    # JS 네트워크·위험 패턴 금지
    for f in JS_FILES + [WIDGET_JS]:
        with open(os.path.join(ROOT, f), encoding="utf-8") as fh:
            src = fh.read()
        for pat in (r"\bfetch\s*\(", r"XMLHttpRequest", r"WebSocket", r"sendBeacon", r"https?://", r"\bimport\s*\(",
                    r"\beval\s*\(", r"new Function", r"innerHTML", r"outerHTML", r"document\.write", r"localStorage", r"document\.cookie"):
            if f == WIDGET_JS and pat == r"https?://":
                continue  # 위젯 데이터의 공개 도구 주소(링크 대상일 뿐 요청 아님)
            check(re.search(pat, src) is None, f"{f}: 금지 패턴 {pat}")
    with open(os.path.join(ROOT, WIDGET_JS), encoding="utf-8") as fh:
        wsrc = fh.read()
    check("BEGIN GENERATED DATA" in wsrc and '"label-quote-tools"' in wsrc, "related-tools.js 가 허브 위젯 사본이 아님")
    check('"food-cost-calc"' in wsrc and '"delivery-margin-calc"' in wsrc and re.search(r'"hub": \{[^}]*"url": null', wsrc) is not None,
          "related-tools.js 가 1~5호를 포함한 허브 0004 사본이 아니거나 hub.url 이 빈 값이 아님")
    check(all(u.startswith("https://") for u in re.findall(r"https?://[^\s\"']+", wsrc)), "related-tools.js: https 아닌 주소")

    # 샘플 데이터: 실제처럼 보이는 전화번호·사업자번호·이메일 형식 금지(000-0000-0000 같은 자리표시만 허용)
    with open(os.path.join(ROOT, "quote.js"), encoding="utf-8") as fh:
        qsrc = fh.read()
    sample = qsrc[qsrc.find("var SAMPLE"):]
    check(re.search(r"0\d{1,2}-[1-9]\d{2,3}-\d{4}", sample) is None, "샘플에 실제 형식 전화번호")
    check(re.search(r"\d{3}-\d{2}-\d{5}", sample) is None, "샘플에 사업자번호 형식")
    check(re.search(r"[\w.]+@[\w-]+\.\w+", sample) is None, "샘플에 이메일")
    check(sample.count("(예시)") >= 5, "샘플 품목·거래처에 (예시) 표기")

    # 저장소 위생
    test_dir = os.path.join(ROOT, "test")
    for name in os.listdir(test_dir):
        if name.lower() == "desktop.ini":
            continue  # 작업 폴더에만 있을 수 있음(커밋 여부는 아래 git 검사)
        check(name.endswith(".test.js"), f"test/ 아래 테스트 아닌 파일: {name}")
    try:
        tracked = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
        if tracked.returncode == 0 and tracked.stdout.strip():
            files = tracked.stdout.split()
            check(not any(os.path.basename(x).lower() == "desktop.ini" for x in files), "desktop.ini 가 커밋됨")
            check(not any(x.startswith("test/") and not x.endswith(".test.js") for x in files), "test/ 아래 테스트 아닌 파일이 커밋됨")
    except FileNotFoundError:
        pass

    if errors:
        print(f"[verify.py] 실패 {len(errors)}건 / 검사 {checks}건")
        for e in errors:
            print("  - " + e)
        return 1
    print(f"[verify.py] 통과: 검사 {checks}건")
    return 0


if __name__ == "__main__":
    sys.exit(main())
