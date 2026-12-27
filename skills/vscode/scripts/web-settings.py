"""Print the desktop VS Code settings with extras for the web version, colored like the current T3 theme."""
import json
import re
import sys
from pathlib import Path

T3 = Path.home() / ".t3/userdata"


def mix(a, b, amount):
    """Blend hex color a towards b."""
    pairs = zip(bytes.fromhex(a[1:]), bytes.fromhex(b[1:]))
    return "#" + "".join(f"{round(x + (y - x) * amount):02x}" for x, y in pairs)


def t3_colors():
    """VS Code colors from the T3 theme, or {} if it's built in or doesn't use plain hex colors."""
    try:
        theme_id = json.loads((T3 / "settings.json").read_text())["defaultTheme"]
        theme = json.loads((T3 / "themes" / f"{theme_id}.json").read_text())
    except (OSError, KeyError, ValueError):
        return {}
    dark = theme.get("appearance") == "dark"
    roles = {**theme, **theme.get("colors", {})}
    is_hex = lambda c: isinstance(c, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", c)
    canvas, accent = roles.get("canvas"), roles.get("accent")
    if not (is_hex(canvas) and is_hex(accent)):
        return {}
    text = roles.get("text") if is_hex(roles.get("text")) else ("#d8dee6" if dark else "#1f2328")
    side = roles.get("sidebar") if is_hex(roles.get("sidebar")) else mix(canvas, "#000000", 0.1)
    border, raised = mix(canvas, text, 0.14), mix(canvas, text, 0.07)
    muted, clear = mix(canvas, text, 0.62), "#00000000"
    groups = {
        canvas: "editor editorGutter editorPane editorGroupHeader.tabs editorGroupHeader.noTabs breadcrumb "
        "tab.active panel terminal editorStickyScroll titleBar.active titleBar.inactive modernUI.shell",
        side: "sideBar sideBarSectionHeader activityBar tab.inactive statusBar statusBar.noFolder",
        raised: "input dropdown editorWidget editorHoverWidget editorSuggestWidget quickInput menu notifications "
        "button.secondary list.hover list.inactiveSelection tab.hover",
    }
    colors = {f"{key}Background" if "." in key else f"{key}.background": color
              for color, keys in groups.items() for key in keys.split()}
    for key in ("sideBar", "activityBar", "panel", "editorGroup", "tab", "titleBar", "statusBar", "input", "dropdown",
                "menu", "editorWidget", "surface", "modernPanel", "sideBarSectionHeader"):
        colors[f"{key}.border"] = border
    colors.update({
        "foreground": text, "editor.foreground": text, "sideBar.foreground": text, "tab.activeForeground": text,
        "sideBarTitle.foreground": text, "activityBar.foreground": text, "terminal.foreground": text,
        "descriptionForeground": muted, "tab.inactiveForeground": muted, "activityBar.inactiveForeground": muted,
        "editorLineNumber.foreground": mix(canvas, text, 0.35), "editorLineNumber.activeForeground": text,
        "editor.lineHighlightBackground": mix(canvas, text, 0.04), "editor.lineHighlightBorder": clear,
        "list.activeSelectionBackground": mix(canvas, accent, 0.3), "list.activeSelectionForeground": text,
        "focusBorder": accent, "button.background": accent, "button.foreground": "#ffffff",
        "button.hoverBackground": mix(accent, "#ffffff", 0.12), "badge.background": accent, "badge.foreground": "#ffffff",
        "activityBarBadge.background": accent, "activityBarBadge.foreground": "#ffffff",
        "progressBar.background": accent, "textLink.foreground": accent,
    })
    return {"[*Dark*]" if dark else "[*Light*]": colors}


extras = {
    "window.autoDetectColorScheme": True,
    "workbench.startupEditor": "none",
    "workbench.experimental.modernUI": False,  # square, edge-to-edge panels
}
if colors := t3_colors():
    extras["workbench.colorCustomizations"] = colors

# The desktop file may have comments, so splice into its text. Extras go first: if it sets the same key, it wins.
desktop = Path(sys.argv[1])
head, brace, rest = (desktop.read_text() if desktop.exists() else "{}").partition("{")
print(head + brace + json.dumps(extras, indent=2)[1:-1].rstrip() + "," + rest)
