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
import json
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
LOCAL_FILES = ["index.html", "label.js", "quote.js", "app.js", "style.css", "README.md", "run_tests.py", "verify.py", "print-report.js", "print-report.css",
               "related-tools.js", "related-tools.css",
               "privacy.html", "robots.txt", "ads.txt"]
WIDGET_JS = "related-tools.js"  # 트랙2 허브 integration/related-tools.js 사본(데이터에 공개 도구 주소가 있어 https 규칙만 제외)
JS_FILES = ["label.js", "quote.js", "app.js", "print-report.js"]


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

    scripts = [a for t, a in p.tags if t == "script" and a.get("type") != "application/ld+json"]  # 0009: JSON-LD 는 실행 스크립트가 아님(아래 따로 검사)
    check([s.get("src") for s in scripts] == ["label.js", "quote.js", "app.js", "print-report.js", WIDGET_JS], "script 순서(label.js, quote.js → app.js → print-report.js → related-tools.js) 잘못됨")
    # 0007 1장 보고서(인쇄·PDF)·보고용 텍스트
    check(len(re.findall(r"data-print-report", html)) == 1 and 'id="report-bar"' in html, "0007: 보고서 칸(#report-bar[data-print-report]) 1개 없음")
    check('<link rel="stylesheet" href="print-report.css">' in html, "0007: print-report.css 링크 없음")
    prcss = open(os.path.join(ROOT, "print-report.css"), encoding="utf-8").read()
    check("@media print" in prcss and "@page { size: A4 portrait; margin: 12mm; }" in prcss and re.search(r"@import|url\(", prcss) is None,
          "0007: print-report.css 에 A4 1장 인쇄 규칙이 없거나 외부 리소스가 있음")
    prjs = open(os.path.join(ROOT, "print-report.js"), encoding="utf-8").read()
    check("innerHTML" not in prjs and "VERSION = '0008'" in prjs, "0007: print-report.js 는 innerHTML 없이 DOM 으로만 그림")
    # 0008 CSV(엑셀) 내려받기: UTF-8 BOM·브라우저 안 Blob·임시 주소 해제, 테스트 파일
    check(os.path.exists(os.path.join(ROOT, "test", "csv-export.test.js")) and "function toCsv(" in prjs and "'\\uFEFF'" in prjs and "revokeObjectURL" in prjs and "pr-csv" in prjs, "0008: CSV(엑셀) 내려받기(BOM·Blob·주소 해제)·test/csv-export.test.js 없음")
    check('data-sheet="off"' in html, "0007: 3호는 자체 인쇄 양식(결과 인쇄·견적표)을 쓰므로 보고서 시트 off")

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
            if attr in a and not (t == "link" and a.get("rel") == "canonical") and not (t == "a" and re.fullmatch(r"https://technotehq\.com/posts/[a-z0-9-]+\.html", a[attr] or "")):  # canonical 은 주소 표기, 0009 테크노트 글 링크는 이동만(아래 따로 검사)
                check(not is_external(a[attr]), f"외부 리소스: <{t} {attr}={a[attr]}>")
        if t in ("iframe", "object", "embed", "img", "form"):
            errors.append(f"허용하지 않는 태그: <{t}>")
        for attr in a:
            if attr.startswith("on"):
                errors.append(f"인라인 이벤트 핸들러 금지: <{t} {attr}>")
    # 0009: 테크노트 실무 가이드 슬롯의 글 링크(https://technotehq.com/posts/<slug>.html)는 제휴 링크가 아니라 아래 0009 검사에서 따로 본다
    a_hrefs = sorted(a.get("href") or "" for t, a in p.tags if t == "a" and not re.fullmatch(r"https://technotehq\.com/posts/[a-z0-9-]+\.html", a.get("href") or ""))
    check(a_hrefs == ["#disclaimer", "privacy.html"], f"링크(<a>)는 하단 안내의 privacy.html·#disclaimer 2개만(가짜 제휴 링크 금지): {a_hrefs}")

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
    check('"food-cost-calc"' in wsrc and '"delivery-margin-calc"' in wsrc and re.search(r'"hub": \{[^}]*"url": (null|"https://[^"]+/")', wsrc) is not None,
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

    # 공개 준비(0004): 하단 안내·privacy.html·SEO 메타·robots.txt·ads.txt. 공개 주소(위젯 데이터의 이 도구 url)가
    # 없으면 canonical·og:url·sitemap.xml·Sitemap 줄을 두지 않는다(가짜 주소 금지). 문의는 자리표시만(연락처 형식 금지).
    def meta_of(src, key):
        mm = re.search(r'<meta\s+(?:name|property)="%s"\s+content="([^"]*)"' % re.escape(key), src)
        return mm.group(1) if mm else None
    title_m = re.search(r"<title>([^<]+)</title>", html)
    check(meta_of(html, "robots") == "index,follow", "meta robots index,follow 없음")
    check(meta_of(html, "og:type") == "website" and meta_of(html, "og:site_name") == "식품 표시사항 점검·납품 견적표 생성기" and meta_of(html, "og:locale") == "ko_KR",
          "og:type·og:site_name·og:locale(ko_KR) 없음 또는 다름")
    check(title_m is not None and meta_of(html, "og:title") == title_m.group(1), "og:title 이 title 과 다름")
    check(desc is not None and meta_of(html, "og:description") == desc.get("content"), "og:description 이 description 과 다름")
    check(meta_of(html, "twitter:card") == "summary", "twitter:card summary 없음")
    with open(os.path.join(ROOT, WIDGET_JS), encoding="utf-8") as fh:
        wdm = re.search(r"var DATA = (\{.*?\n  \});", fh.read(), re.S)
    wdata = json.loads(wdm.group(1)) if wdm else {"tools": [], "hub": {}}
    me = next((t for t in wdata["tools"] if t.get("id") == "label-quote-tools"), None)
    check(me is not None, "위젯 데이터에 이 도구 없음")
    seg = next((t for t in wdata["tools"] if t.get("id") == "segeumsem"), {})
    check("food-cost-calc" in (seg.get("related") or []) and (wdata["hub"].get("url") is None or str(wdata["hub"].get("url")).startswith("https://")),
          "related-tools.js 가 허브 0005 사본이 아님(세금셈 관련 목록에 4호 없음) 또는 hub.url 이 빈 값이 아님")
    canon = re.search(r'<link rel="canonical" href="([^"]+)">', html)
    with open(os.path.join(ROOT, "robots.txt"), encoding="utf-8") as fh:
        robots_txt = fh.read()
    check(re.search(r"^User-agent: \*$", robots_txt, re.M) and re.search(r"^Allow: /$", robots_txt, re.M), "robots.txt 전체 허용 아님")
    if me is not None and me.get("url") is None:
        check(canon is None and meta_of(html, "og:url") is None, "공개 주소가 없는데 canonical·og:url 이 있음")
        check(not os.path.exists(os.path.join(ROOT, "sitemap.xml")), "공개 주소가 없는데 sitemap.xml 이 있음")
        check(re.search(r"^Sitemap:", robots_txt, re.M) is None, "공개 주소가 없는데 robots.txt 에 Sitemap 줄이 있음")
    elif me is not None:
        check(canon is not None and canon.group(1) == me["url"] and meta_of(html, "og:url") == me["url"], "canonical·og:url 이 공개 주소와 다름")
        # 0006 launch-switch 로 공개한 뒤: sitemap.xml 에 공개 주소, robots.txt 에 Sitemap 줄
        sm_path = os.path.join(ROOT, "sitemap.xml")
        sm_txt = open(sm_path, encoding="utf-8").read() if os.path.exists(sm_path) else ""
        check(("<loc>%s</loc>" % me["url"]) in sm_txt, "공개 주소가 있는데 sitemap.xml 에 그 주소가 없음")
        check(re.search(r"^Sitemap: %ssitemap\.xml$" % re.escape(me["url"]), robots_txt, re.M) is not None, "공개 주소가 있는데 robots.txt Sitemap 줄이 없거나 다름")
    with open(os.path.join(ROOT, "ads.txt"), encoding="utf-8") as fh:
        ads_lines = fh.read().split("\n")
    check(all((not l.strip()) or l.startswith("#") for l in ads_lines) and not any(re.search(r"pub-\d", l) for l in ads_lines),
          "ads.txt 는 승인 전 주석만(가짜 게시자 ID 금지)")
    fm = re.search(r'</main>\s*<footer class="site-footer[^"]*" id="site-footer">(.*?)</footer>', html, re.S)
    check(fm is not None, "</main> 바로 뒤 하단 안내(footer#site-footer) 없음")
    if fm:
        check(re.search(r'<a href="privacy\.html"[^>]*>', fm.group(1)) and re.search(r'<a href="#disclaimer"[^>]*>', fm.group(1))
              and "haha4749@gmail.com" in fm.group(1) and "https://github.com/haha4749-pixel/track2-hub/issues" in fm.group(1), "하단 안내에 개인정보처리방침·면책·문의 창구 없음")
    with open(os.path.join(ROOT, "privacy.html"), encoding="utf-8") as fh:
        priv = fh.read()
    check(re.search(r'<html lang="ko">', priv) and all(('<h2 id="pv-%d">%d. ' % (n, n)) in priv for n in range(1, 10)),
          "privacy.html: lang ko·1~9항 없음")
    check("운영자 문의 창구: haha4749@gmail.com · GitHub Issues(https://github.com/haha4749-pixel/track2-hub/issues)" in priv and "Google AdSense" in priv and "쿠키를 쓰지 않고" in priv, "privacy.html: 문의 창구·광고 도입 고지·쿠키 문구 없음")
    check(re.search(r"<script\b", priv) is None and re.search(r'(src|href)="(https?:)?//', priv) is None and "mailto:" not in priv and "tel:" not in priv, "privacy.html: 스크립트·외부 리소스 금지")
    for name, src in (("index.html", html), ("privacy.html", priv)):
        check(all(e == "haha4749@gmail.com" for e in re.findall(r"[\w.+-]+@[\w-]+\.[\w.]+", src)), f"{name}: 정한 문의 창구 외 이메일 금지")
        check(re.search(r"\b0\d{1,2}-\d{3,4}-\d{4}\b", src) is None, f"{name}: 전화번호 형식 금지")
        check(re.search(r"adsbygoogle|ca-pub-|pagead2\.googlesyndication|googletagmanager|gtag\(|data-ad-client", src, re.I) is None, f"{name}: 실제 광고/추적 코드 흔적")

    # 0009 SEO: JSON-LD(SoftwareApplication·FAQPage, 주소 없음)·화면 FAQ 와 같은 글자·format-detection·테크노트 슬롯(technotehq.com 글만, 추적 파라미터 없음)
    def _plain(s):
        import html as _h
        return re.sub(r"\s+", " ", _h.unescape(re.sub(r"<[^>]+>", "", s))).strip()
    ld_blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
    check(len(ld_blocks) == 1 and html.index(ld_blocks[0]) < html.index("</head>"), "0009: <head> 안 JSON-LD 1개 없음")
    try:
        ld = json.loads(ld_blocks[0]) if ld_blocks else {}
    except ValueError:
        ld = {}
        errors.append("0009: JSON-LD 가 JSON 으로 읽히지 않음")
    nodes = ld.get("@graph", []) if isinstance(ld, dict) else []
    app = next((n for n in nodes if n.get("@type") == "SoftwareApplication"), {})
    faq_ld = next((n for n in nodes if n.get("@type") == "FAQPage"), {})
    check(ld.get("@context") == "https://schema.org" and app.get("name") == meta_of(html, "og:site_name") and app.get("description") == (desc.get("content") if desc else None)
          and app.get("operatingSystem") == "Web" and app.get("inLanguage") == "ko-KR" and (app.get("offers") or {}).get("price") == "0", "0009: SoftwareApplication(이름=og:site_name·설명=description·Web·ko-KR·무료) 아님")
    check(ld_blocks and re.search(r"https?://", ld_blocks[0].replace('"https://schema.org"', "")) is None, "0009: JSON-LD 에 주소가 있음(공개 주소는 launch-switch 가 canonical·og:url 로만 넣음)")
    fsec = re.search(r'<section class="faq-section" id="faq".*?</section>', html, re.S)
    faq_html = [(_plain(q), _plain(a)) for q, a in re.findall(r"<details class=\"faq-item\"><summary[^>]*>(.*?)</summary>\s*<p[^>]*>(.*?)</p></details>", fsec.group(0) if fsec else "", re.S)]
    faq_json = [(e.get("name"), (e.get("acceptedAnswer") or {}).get("text")) for e in faq_ld.get("mainEntity", [])]
    check(len(faq_html) >= 3 and faq_html == faq_json, "0009: 화면 FAQ(section#faq) 와 FAQPage JSON-LD 가 다름")
    check(meta_of(html, "format-detection") == "telephone=no", "0009: meta format-detection telephone=no 없음")
    tn = re.findall(r"<!-- BEGIN:TECHNOTE [^>]*-->(.*?)<!-- END:TECHNOTE -->", html, re.S)
    check(len(tn) == 1 and 'data-technote-slot="label-quote-tools"' in tn[0], "0009: 테크노트 슬롯(BEGIN:TECHNOTE, data-technote-slot) 1개 없음")
    tn_links = re.findall(r'<a href="([^"]+)"', tn[0]) if tn else []
    check(2 <= len(tn_links) <= 4 and all(re.fullmatch(r"https://technotehq\.com/posts/[a-z0-9-]+\.html", u) for u in tn_links) and not re.search(r"target=|utm_", tn[0] if tn else ""),
          "0009: 테크노트 링크는 https://technotehq.com/posts/<slug>.html 2~4개만(쿼리·추적·target 금지)")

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
