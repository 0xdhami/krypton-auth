"""Extract the UI's Remix Icon symbols from ff0l's icons/line/line.ttf."""

import sys
from pathlib import Path
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

NAMES = """
    add-fill layout-masonry-line archive-stack-line arrow-down-s-line
    arrow-left-s-line arrow-right-s-line arrow-up-down-line book-open-line
    check-fill checkbox-circle-line close-fill dashboard-line download-2-line
    file-copy-line file-list-3-line flashlight-line history-line information-line
    key-2-line line-chart-line macbook-line more-line palette-line
    refresh-line search-line shield-check-line side-bar-line terminal-box-line
    upload-2-line
""".split()

font = TTFont(sys.argv[1])
glyphs = font.getGlyphSet()
scale = 24 / font['head'].unitsPerEm
baseline = font['hhea'].ascent * scale
output = Path(__file__).resolve().parent.parent / 'public'

def path_for(name):
    pen = SVGPathPen(glyphs, ntos=lambda value: f'{value:.3f}'.rstrip('0').rstrip('.'))
    glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, 0, baseline)))
    return pen.getCommands()

symbols = [
    f'  <symbol id="{name}" viewBox="0 0 24 24"><path d="{path_for(name)}"/></symbol>'
    for name in NAMES
]
(output / 'console-icons.svg').write_text(
    '<svg xmlns="http://www.w3.org/2000/svg">\n'
    '  <!-- Remix Icon v4.9 glyphs from ff0l, licensed under Remix Icon License v1.0. -->\n'
    + '\n'.join(symbols) + '\n</svg>\n',
    encoding='utf-8',
)
(output / 'select-chevron.svg').write_text(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'
    + f'<path fill="#68717c" d="{path_for("arrow-down-s-line")}"/></svg>\n',
    encoding='utf-8',
)
