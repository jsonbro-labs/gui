#!/usr/bin/env python3
"""Makes the banner and the screenshots of the README.

    pnpm build && cargo build --no-default-features --features web
    python3 images/build.py            # all of them
    python3 images/build.py diff       # only this one

The screenshots are of the app itself, with the documents in examples/. They are taken by
ui/tests/pictures.spec.ts, and this puts the frame around them. macOS only. Needs `resvg`,
`magick`, the fonts Archivo and IBM Plex Mono, and https://github.com/jsonbro-labs/branding
next to this repository.
"""
import base64
import os
import re
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

IMAGES = Path(__file__).resolve().parent
ROOT = IMAGES.parent
BRAND = ROOT.parent / "branding"
FONTS = Path.home() / "Library/Fonts"
ARCHIVO = FONTS / "Archivo-VariableFont_wdth,wght.ttf"
PLEX = FONTS / "IBMPlexMono-Medium.ttf"

INK, BLUE, SKY, WHITE, SLATE = "#0A192F", "#1667F2", "#6BA5FF", "#FFFFFF", "#4A5A70"
TAGLINE = "Format it. Picture it. Compare it."


class Outlines:
    """Text as paths, so that an image does not depend on an installed font."""

    def __init__(self, folder):
        self.tool = folder / "outline"
        source = BRAND / "scripts/outline-text.swift"
        subprocess.run(["swiftc", "-O", source, "-o", self.tool], check=True)

    def text(self, text, x, y, size, fill, font=ARCHIVO, weight=500, tracking=-10):
        """Text with its baseline at y, and the left of its ink at x."""
        args = [self.tool, font, str(weight), "100", str(tracking), text]
        done = subprocess.run(args, check=True, capture_output=True, text=True)
        path = done.stdout.strip().split("\t")[1]
        if font == ARCHIVO:
            left = min(float(at) for at in re.findall(r"(-?[\d.]+) -?[\d.]+", path))
            x -= left * size / 1000
        return (
            f'<path fill="{fill}" d="{path}" '
            f'transform="translate({x:.2f} {y}) scale({size / 1000:.5f})"/>'
        )

    def mono(self, text, x, y, fill, size=60):
        """Text in the font for code, which keeps its cells."""
        return self.text(text, x, y, size, fill, PLEX, 500, 0)


def logo(x, y, height):
    """The white logo."""
    svg = (BRAND / "logo/horizontal/jsonbro-horizontal-white.svg").read_text()
    high = float(re.search(r'viewBox="0 0 [\d.]+ ([\d.]+)"', svg).group(1))
    inner = svg[svg.index(">") + 1 : svg.rindex("</svg>")]
    return f'<g transform="translate({x} {y}) scale({height / high:.5f})">{inner}</g>'


def render(name, svg, wide, high, keep=False):
    """Write an SVG as a PNG, and the SVG too if it is a source."""
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{wide}" height="{high}" '
        f'viewBox="0 0 {wide} {high}">{svg}</svg>\n'
    )
    png = IMAGES / f"{name}.png"
    with tempfile.TemporaryDirectory() as folder:
        source = IMAGES / f"{name}.svg" if keep else Path(folder) / "image.svg"
        source.write_text(svg)
        subprocess.run(["resvg", source, png], check=True)
    # Without a palette, flat colors stay as they are in the brand kit.
    subprocess.run(["magick", png, "-strip", "-define", "png:compression-level=9", png], check=True)
    print(png.relative_to(ROOT))


def picture(file, x, y, wide, high):
    data = base64.b64encode(file.read_bytes()).decode()
    return f'<image x="{x}" y="{y}" width="{wide}" height="{high}" href="data:image/png;base64,{data}"/>'


# --- The images --------------------------------------------------------------


def banner(outlines, _):
    """The same as the banners of the other repositories, but for what is on the right."""
    parts = [
        f'<rect width="2172" height="724" fill="{INK}"/>',
        logo(120, 168, 150),
        outlines.text("for the desktop", 120, 436, 68, WHITE),
        outlines.text(TAGLINE, 120, 542, 54, SKY),
        # A window, with the document as its title.
        f'<rect x="1012" y="72" width="1040" height="580" rx="28" fill="{WHITE}"/>',
        f'<path fill="{BLUE}" d="M1012 212V100a28 28 0 0 1 28 -28H2024a28 28 0 0 1 28 28V212Z"/>',
        *(f'<circle cx="{x}" cy="142" r="13" fill="{SKY}"/>' for x in (1066, 1106, 1146)),
        outlines.mono("{id:42,paid:True,city:'Rome", 1192, 159, WHITE, 51),
        # The three views, as they are in the bar at the top of the app.
        f'<rect x="1288" y="242" width="216" height="76" rx="38" fill="{BLUE}"/>',
    ]
    parts += [
        outlines.mono(name, x, 294, WHITE if name == "Visual" else SLATE, 48)
        for name, x in (("Format", 1072), ("Visual", 1310), ("Diff", 1548))
    ]
    # Two panes: the values, and the graph of them.
    for x, wide in ((1048, 560), (1632, 384)):
        parts.append(
            f'<rect x="{x}" y="348" width="{wide}" height="268" rx="24" fill="none" stroke="{SKY}" stroke-width="6"/>'
        )
    for row, (key, value) in enumerate([("id", "42"), ("paid", "true"), ("city", '"Rome"')]):
        y = 482 + (row - 1) * 80
        parts += [
            outlines.mono(key, 1096, y + 18, BLUE),
            outlines.mono(value, 1312, y + 18, INK),
            f'<path fill="none" stroke="{SKY}" stroke-width="6" d="M1738 482H1794V{y}H1850"/>',
            f'<rect x="1850" y="{y - 25}" width="122" height="50" rx="12" fill="{SKY}"/>',
        ]
    parts.append(f'<rect x="1676" y="444" width="76" height="76" rx="14" fill="{BLUE}"/>')
    render("banner", "".join(parts), 2172, 724, keep=True)


def page(outlines, name, title, about, inside):
    """The frame all screenshots have: a title, the logo, and a window."""
    svg = (
        f'<clipPath id="window"><rect x="72" y="280" width="2028" height="1284" rx="28"/></clipPath>'
        f'<rect width="2172" height="1636" fill="{INK}"/>{logo(1614, 98, 96)}'
        f"{outlines.text(title, 70, 150, 92, WHITE, weight=600)}{outlines.text(about, 70, 222, 48, SKY)}{inside}"
    )
    render(name, svg, 2172, 1636)


def shot(name, title, about):
    """One window."""

    def make(outlines, folder):
        page(
            outlines,
            name,
            title,
            about,
            f'<g clip-path="url(#window)"><rect x="72" y="280" width="2028" height="16" fill="{BLUE}"/>'
            f'{picture(folder / f"{name}.png", 72, 296, 2028, 1268)}</g>',
        )

    return make


def themes(outlines, folder):
    """The same document in four themes."""
    inside = ""
    for at, name in enumerate(["jsonbro-light", "catppuccin-mocha", "gruvbox-light", "solarized-dark"]):
        x, y = 72 + at % 2 * 1024, 280 + at // 2 * 652
        inside += (
            f'<clipPath id="theme{at}"><rect x="{x}" y="{y}" width="1004" height="632" rx="20"/></clipPath>'
            f'<g clip-path="url(#theme{at})">{picture(folder / f"theme-{name}.png", x, y, 1004, 632)}</g>'
        )
    page(outlines, "themes", "Make it yours.", "18 themes, or one of your own.", inside)


ALL = {
    "banner": banner,
    "format": shot("format", "Format it.", "Broken JSON in, clean JSON out."),
    "visual": shot("visual", "Picture it.", "As a tree, beside its text."),
    "graph": shot("graph", "Picture it.", "As a graph of cards and links."),
    "diff": shot("diff", "Compare it.", "Every change, listed by path."),
    "history": shot("history", "Find it again.", "Files, documents and comparisons."),
    "settings": shot("settings", "Set it up.", "Fonts, sizes, spacing and layout."),
    "themes": themes,
}


def main():
    names = sys.argv[1:] or list(ALL)
    unknown = set(names) - set(ALL)
    if unknown:
        raise SystemExit(f"There is no {', '.join(unknown)}. There are {', '.join(ALL)}.")
    with tempfile.TemporaryDirectory(prefix="jsonbro-") as folder:
        folder = Path(os.path.realpath(folder))
        if names != ["banner"]:
            env = {**os.environ, "PICTURES": str(folder)}
            subprocess.run(["pnpm", "test", "pictures", "-g", "|".join(names)], cwd=ROOT, env=env, check=True)
        outlines = Outlines(folder)
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda name: ALL[name](outlines, folder), names))


if __name__ == "__main__":
    main()
