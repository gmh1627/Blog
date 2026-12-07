"""Create the book's portable display and quotation fonts from OFL sources.

python tools/build-book-style-fonts.py LXGWWenKai-Regular.ttf ZCOOLXiaoWei-Regular.ttf
Requires fonttools and brotli; ordinary site builds use the committed WOFF2 files.
"""
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
text = ''.join(chr(code) for code in range(32, 127))
for folder in ('source', 'book'):
    for file in (root / folder).rglob('*'):
        if file.suffix in ('.md', '.html', '.js'):
            text += file.read_text(encoding='utf-8')

for source, name, characters in (
    (sys.argv[1], 'journey-kai', text),
    (sys.argv[2], 'journey-display', '行旅'),
):
    font = TTFont(source)
    options = subset.Options()
    options.flavor = 'woff2'
    options.name_IDs = ['*']
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=characters)
    subsetter.subset(font)
    font.flavor = 'woff2'
    destination = root / f'book/fonts/{name}.woff2'
    font.save(destination)
    print(f'{destination.name}: {destination.stat().st_size:,} bytes')
