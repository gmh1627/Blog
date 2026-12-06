"""Subset the official Noto Serif SC source font for this blog's reading edition.

python tools/build-book-font.py path/to/NotoSerifSC[wght].ttf
Requires: fonttools, brotli. The site build does not require Python.
"""
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

root = Path(__file__).resolve().parents[1]
text = ''.join(chr(code) for code in range(32, 127))
for folder in ('source', 'book'):
    for file in (root / folder).rglob('*'):
        if file.suffix in ('.md', '.html', '.js'):
            text += file.read_text(encoding='utf-8')
font = TTFont(sys.argv[1])
if 'fvar' in font:
    font = instantiateVariableFont(font, {'wght': 400}, inplace=True)
options = subset.Options()
options.flavor = 'woff2'
options.name_IDs = ['*']
subsetter = subset.Subsetter(options=options)
subsetter.populate(text=text)
subsetter.subset(font)
font.flavor = 'woff2'
destination = root / 'book/fonts/journey-serif.woff2'
destination.parent.mkdir(parents=True, exist_ok=True)
font.save(destination)
print(f'{destination}: {destination.stat().st_size:,} bytes')
