#!/usr/bin/env python3
"""重做官網粉圓體子集：掃描官網會出現的固定文字，只打包用到的字。
用法（在 business-sites 資料夾）：python3 tools/make_font_subset.py <jf-openhuninn-2.1.ttf 路徑>
字型：jf open 粉圓 2.1（SIL OFL 1.1）。依授權「保留字型名稱」條款，修改版改名為 BanjiaRound。
新增或修改標題、按鈕、分頁文字後要重跑，否則缺的字會用黑體顯示。"""
import sys, os
from fontTools import subset
SRC = sys.argv[1]
ROOT = os.path.join(os.path.dirname(__file__), '..', 'moving')
FILES = ['index.html', 'faq.html', 'quote.html', 'app.js', 'content.js', 'data/content.json']
text = ''.join(open(os.path.join(ROOT, f), encoding='utf-8').read() for f in FILES)
text += ''.join(chr(i) for i in range(32, 127)) + '０１２３４５６７８９＋－／：（）「」，。！？、・★✓→'
o = subset.Options(); o.flavor = 'woff'; o.layout_features = ['*']; o.drop_tables += ['meta']
f = subset.load_font(SRC, o)
s = subset.Subsetter(o); s.populate(text=text); s.subset(f)
for rec in f['name'].names:
    if rec.nameID in (1, 3, 4, 6, 16, 17, 18):
        rec.string = {1: 'BanjiaRound', 3: 'BanjiaRound-Subset', 4: 'BanjiaRound', 6: 'BanjiaRound',
                      16: 'BanjiaRound', 17: 'Regular', 18: 'BanjiaRound'}[rec.nameID]
out = os.path.join(ROOT, 'fonts', 'brand-round-subset.woff')
os.makedirs(os.path.dirname(out), exist_ok=True)
subset.save_font(f, out, o)
print('ok', out, os.path.getsize(out) // 1024, 'KB')
