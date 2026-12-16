#!/usr/bin/env python3
"""Packs the whole toolkit into ONE html file for a shared drive (no GitHub needed).

    python3 build-single.py <settings.json> <out.html>

The settings file is built in (company data), so the output must NOT be put on GitHub or any public place.
Tabs open from inside the file (iframe srcdoc), the app code is inlined, and saved data goes wherever the
toolkit is pointed: this browser, or a folder on the shared drive (Edge/Chrome), which everyone shares.
Libraries (Excel, PDF, OCR, barcode) still load from the public CDNs, as they do now."""
import json, re, sys, os, datetime
here = os.path.dirname(os.path.abspath(__file__))
rd = lambda f: open(os.path.join(here, f), encoding="utf-8").read()
settings_path, out_path = sys.argv[1], sys.argv[2]
settings = json.load(open(settings_path, encoding="utf-8"))

def script_safe(js):  # inline <script> content can't contain "</script" or "<!--"
    return js.replace("</script", "<\\/script").replace("<!--", "<\\!--")
def jstr(v):           # a JS value inside an inline <script>
    return json.dumps(v, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/").replace("<!--", "<\\!--").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")

tabs = {}
for name in ["recon.html", "truck.html", "renamer.html", "serial.html", "asn.html", "d2s.html", "prio.html", "ledger.html", "usage.html", "guide.html"]:
    h = rd(name)
    # the React tools: their code goes inside the tab
    for app in ["truck-app.js", "recon-app.js"]:
        h = re.sub(r'<script src="%s(\?v=[^"]*)?"></script>' % re.escape(app), lambda m: "<script>" + script_safe(rd(app)) + "</script>", h)
    # OCR language file and barcode reader: from the public copies (nothing sits next to a single file)
    h = h.replace(',langPath:lang+"?f="', "")
    h = h.replace('workerReader(here("zxing-reader.js"),here("zxing_reader.wasm"))', 'Promise.reject(new Error("single-file toolkit: using the public copy"))')
    assert "src=\"truck-app.js" not in h and "src=\"recon-app.js" not in h, name
    tabs[name] = h

idx = rd("index.html")
stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
head = ("<script>window.TOOLKIT_SINGLE=" + jstr(stamp) + ";window.TOOLKIT_DEFAULT_SETTINGS=" + jstr(settings) +
        ";window.TOOLKIT_TABS=" + jstr(tabs) + ";</script>\n<script>" + script_safe(rd("runtime.js")) + "</script>")
idx, n = re.subn(r'<script src="runtime.js(\?v=[^"]*)?"></script>', lambda m: head, idx)
assert n == 1
old = 'f.src=btn.dataset.src+"?v="+BUILD;'
assert old in idx
idx = idx.replace(old, 'if(window.TOOLKIT_TABS&&TOOLKIT_TABS[btn.dataset.src])f.srcdoc=TOOLKIT_TABS[btn.dataset.src];else f.src=btn.dataset.src+"?v="+BUILD;')
open(out_path, "w", encoding="utf-8").write(idx)
print(out_path, round(os.path.getsize(out_path) / 1e6, 2), "MB")
