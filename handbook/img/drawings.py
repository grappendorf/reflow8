#!/usr/bin/env python3
"""Draws the SVG pictures of the handbook into img/.

  pattern.svg: fine net as decoration on the gradient areas
               (cover, chapter title pages, back cover)

Same colours as the app (amber, cyan, violet).
Usage: python3 img/drawings.py   (build.sh calls it)
Never edit the SVGs in img/ by hand, they are overwritten.
The screenshots in img/screens/ do not come from here.
"""
import math
import random
from pathlib import Path

OUT = Path(__file__).resolve().parent
AMBER, CYAN, VIOLET, WHITE = "#F5A524", "#22D3EE", "#A78BFA", "#FFFFFF"


def pattern():
    W, H = 400, 300
    rnd = random.Random(42)
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" '
         f'width="{W}" height="{H}" aria-hidden="true">']
    points = [(rnd.uniform(0, W), rnd.uniform(0, H)) for _ in range(34)]
    for p in points:
        for q in sorted(points, key=lambda q: math.dist(p, q))[1:4]:
            o.append(f'<line x1="{p[0]:.1f}" y1="{p[1]:.1f}" x2="{q[0]:.1f}" y2="{q[1]:.1f}" '
                     f'stroke="{WHITE}" stroke-opacity=".12" stroke-width=".8"/>')
    for i, (x, y) in enumerate(points):
        colour = VIOLET if i % 11 == 3 else (AMBER if i % 7 == 2 else (CYAN if i % 5 == 1 else WHITE))
        bright = colour != WHITE
        o.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{2.6 if bright else 1.8}" '
                 f'fill="{colour}" fill-opacity="{".9" if bright else ".25"}"/>')
    o.append("</svg>")
    return "\n".join(o) + "\n"


if __name__ == "__main__":
    (OUT / "pattern.svg").write_text(pattern(), encoding="utf-8")
