"""Renders the gallery covers from the screenshots in docs/.

    python3 design/covers/build.py

Covers are 1600x1000, the gallery card shape (16:10). Text stays inside the middle 1600x900
band, which the website's 16:9 gallery view keeps.

Choices, so later edits keep them:
- Colors come from Paseo: its dark background (#1F2322 in the screenshots) and its switch
  green (#117E52), written in OKLCH. Neutrals share one hue, about 170°, Paseo's green tint.
  Flat backgrounds, no gradients. Green marks only measured facts or the control to look at.
- Headlines are New York, Apple's serif, for an iPhone-only plugin. Rendering needs macOS,
  which ships it at /System/Library/Fonts/NewYork.ttf. Labels use the system sans.
- The device is the iPhone Duo folded, cover screen up. Its corner radii come from the
  simulator's cover-screen mask: about 5pt on the hinge side and 59pt on the outer edge, at
  466x678pt. One depth cue: a white ring at low opacity.
- 84pt is measured: the composer spans 349pt without the plugin and 433pt with it.
"""

import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "design" / "covers"
DOCS = ROOT / "docs"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

SCREEN_W, SCREEN_H = 466, 678

STYLE = """
/* Chrome can't reach New York by name, so load the macOS system file. */
@font-face {
  font-family: "Cover Serif"; src: url("file:///System/Library/Fonts/NewYork.ttf");
  font-weight: 1 1000;
}
* { box-sizing: border-box; margin: 0; }
body {
  width: 1600px; height: 1000px; overflow: hidden; position: relative;
  background: oklch(0.201 0.005 174); color: oklch(0.962 0.003 170);
  font-family: -apple-system, system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
h1 {
  font-family: "Cover Serif"; font-weight: 600; font-synthesis: none;
  font-size: 92px; line-height: 1.04; letter-spacing: -0.015em; text-wrap: balance;
}
.device {
  position: absolute; background: oklch(0.115 0 0);
  box-shadow: 0 0 0 2px rgb(255 255 255 / 0.12);
}
.device::before {
  content: ""; position: absolute; top: 4%; bottom: 4%; background: oklch(0.294 0.005 174);
  box-shadow: 0 0 0 2px rgb(255 255 255 / 0.12);
}
.screen { position: absolute; overflow: hidden; }
.screen img { display: block; width: 100%; height: 100%; }
.camera { position: absolute; border-radius: 50%; background: oklch(0.157 0.003 174); box-shadow: 0 0 0 3px #000; }
.measure { position: absolute; height: 2px; }
.measure::before, .measure::after {
  content: ""; position: absolute; top: -9px; width: 2px; height: 20px; background: inherit;
}
.measure::before { left: 0; } .measure::after { right: 0; }
.label { position: absolute; font-size: 26px; color: oklch(0.707 0.012 170); }
.label b { font-weight: 600; color: oklch(0.962 0.003 170); }
.accent { color: oklch(0.695 0.139 157); }
"""


def device(src: pathlib.Path, *, left: float, top: float, height: float) -> str:
    """The folded iPhone Duo with `src` on its cover screen; returns HTML."""
    s = height / SCREEN_H
    bezel = 12 * s / 0.944
    width = SCREEN_W * s
    radius = lambda pt: f"{pt * s:.1f}px"  # noqa: E731
    outer = f"{(5 * s) + bezel:.1f}px {(59 * s) + bezel:.1f}px {(59 * s) + bezel:.1f}px {(5 * s) + bezel:.1f}px"
    inner = f"{radius(5)} {radius(59)} {radius(59)} {radius(5)}"
    hinge = 14 * s / 0.944
    camera = 21 * s / 0.944
    return f"""
<div class="device" style="left:{left - bezel}px; top:{top - bezel}px; width:{width + 2 * bezel}px;
  height:{height + 2 * bezel}px; border-radius:{outer};">
  <style>.device::before {{ left: -{hinge}px; width: {hinge}px; border-radius: {hinge * 0.6}px 0 0 {hinge * 0.6}px; }}</style>
  <div class="screen" style="left:{bezel}px; top:{bezel}px; width:{width}px; height:{height}px; border-radius:{inner};">
    <img src="{src.as_uri()}">
  </div>
  <div class="camera" style="left:{bezel + 408 * s}px; top:{bezel + 37 * s}px; width:{camera}px; height:{camera}px;"></div>
</div>"""


def at(x_pt: float, y_pt: float, *, left: float, top: float, height: float) -> tuple[float, float]:
    """A point on the screenshot, in cover pixels, for a device placed with these numbers."""
    s = height / SCREEN_H
    return left + x_pt * s, top + y_pt * s


def before_after() -> str:
    height = 600
    s = height / SCREEN_H
    tops = 210
    left_a, left_b = 650, 1110
    composer_y = tops + height + 70
    return f"""
<h1 style="position:absolute; left:110px; top:250px; width:470px;">Use the whole cover screen</h1>
{device(DOCS / "chat-without-plugin.png", left=left_a, top=tops, height=height)}
{device(DOCS / "chat-with-plugin.png", left=left_b, top=tops, height=height)}
<div class="measure" style="left:{left_a + 16 * s}px; top:{composer_y}px; width:{349 * s}px; background:oklch(0.501 0.013 170);"></div>
<div class="measure" style="left:{left_b + 16 * s}px; top:{composer_y}px; width:{433 * s}px; background:oklch(0.695 0.139 157);"></div>
<div class="label" style="left:{left_a + 16 * s}px; top:{composer_y + 24}px;"><b>Paseo</b> &nbsp;349&nbsp;pt</div>
<div class="label" style="left:{left_b + 16 * s}px; top:{composer_y + 24}px;"><b>Wide chat</b> &nbsp;<span class="accent">433&nbsp;pt</span></div>
"""


def header_buttons() -> str:
    # Large and cropped by the bottom edge: the header and its menu are what this card is about.
    height, left, top = 1040, 820, 120
    return f"""
<h1 style="position:absolute; left:110px; top:300px; width:600px;">Tabs, menu and Explorer back in the header</h1>
{device(DOCS / "header-menu.png", left=left, top=top, height=height)}
"""


def turn_off() -> str:
    # Large and cropped by the top edge, ending on the switch that turns the plugin off.
    height, left = 1040, 140
    top = 900 - 663 * height / SCREEN_H
    x0, y0 = at(17, 593, left=left, top=top, height=height)
    x1, y1 = at(364, 663, left=left, top=top, height=height)
    return f"""
{device(DOCS / "sidebar-setting.png", left=left, top=top, height=height)}
<div style="position:absolute; left:{x0 - 8}px; top:{y0 - 8}px; width:{x1 - x0 + 16}px; height:{y1 - y0 + 16}px;
  border-radius:18px; box-shadow: 0 0 0 3px oklch(0.695 0.139 157);"></div>
<h1 style="position:absolute; left:930px; top:330px; width:560px;">Turn Wide chat off in Settings&nbsp;→ Sidebar</h1>
"""


COVERS = {"before-after": before_after(), "header-buttons": header_buttons(), "turn-off": turn_off()}


def render(name: str, body: str) -> None:
    page = OUT / f"_{name}.html"
    page.write_text(f"<!doctype html><meta charset=utf-8><style>{STYLE}</style>{body}")
    subprocess.run(
        [
            CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
            "--allow-file-access-from-files", "--force-device-scale-factor=1",
            "--window-size=1600,1000", f"--screenshot={OUT / f'{name}.png'}", page.as_uri(),
        ],
        check=True, capture_output=True,
    )
    page.unlink()


for old in OUT.glob("*.png"):
    old.unlink()
for cover_name, cover_body in COVERS.items():
    render(cover_name, cover_body)
    print(OUT / f"{cover_name}.png")
