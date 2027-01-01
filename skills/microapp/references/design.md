# Design

Every microapp with a web UI looks like part of one family: calm, dense enough to be useful, and obvious. Read this before designing a screen.

## Start here

1. **Copy `assets/ui.css`** into the app and load it first. Leave it unchanged, so it can be replaced by a newer copy.
2. **Open `assets/example.html`** to see every part and state. Build from those parts before making a new one.
3. **Put app styles in a separate file,** using the variables from `ui.css`. No hard-coded colors.

If a new part would help other apps, suggest adding it to the shared file. Don't add it unasked.

## What makes it clean

- **The content is the loudest thing on screen.** Controls stay quiet until used.
- **One bar at the top:** what you're looking at on the left, views on the right. A second row only for filters. Never a third.
- **One main button per screen** (`ui-button`). Everything else is `ui-quiet`.
- **Color carries meaning.** A dot for the kind, `--accent` for selected, `--good`, `--warn` and `--bad` for state. Never decoration, and always next to a word.
- **Filters are the legend.** A toggle with a dot names the color and turns it off.
- **Separate with space first,** then a 1px line, then a card. No boxes inside boxes.
- **Weight and `--dim` make the hierarchy,** not more sizes. Use 13, 14, 16 and 20px, nothing smaller than 13.
- **No** gradients, glows, shadows, colored outlines around everything, or icons without a label.

## Show, don't hide

- **Everything people need is visible,** the main thing first and the detail in `--dim`.
- **Cut-off text** can be read in full somewhere without hovering, such as when selected.
- **Hover is never the only way** to find or do something.
- **A filter that empties the screen** says so, and says how to undo it.
- **Two controls never share a name** on one screen.

## Nothing shifts

Toggling, hovering, selecting or updating something never moves or resizes anything around it. Things move only when that's the point, such as opening a fold.

- **States change paint, not size:** color, background, opacity or an inset `box-shadow`. Never font weight, padding, or a border that wasn't there. If a state needs a border, keep it there and make it transparent.
- **Numbers that update** use `tabular-nums`, which `ui.css` sets everywhere. That only keeps digits the same width, so put counts in `ui-count`, which leaves room for more digits.
- **Show it always or reserve its space.** A count, icon or button that appears only when something is on or hovered pushes its neighbors.
- **Text that swaps,** such as "Save" and "Saved", goes in `ui-swap`, which is as wide as the longer one.
- **Short messages** such as "Copied" float over the edge of a panel, or have a line kept for them.
- **Panels that show the selected item** are the same height with nothing, a little or a lot selected.

## Behavior

- **State lives in attributes:** `aria-pressed`, `aria-selected`, `aria-current`, `aria-invalid`, `disabled`. The styles read those, so there's no separate `active` class.
- **Selection is shared.** Picking something in one view keeps it picked, and in sight, in the others.
- **The page fills the window.** Panels scroll inside it.
- **Live updates** don't move focus, scroll position or what's being typed.
- **Every live view** shows loading, empty, live and disconnected.
- **Ask before deleting,** naming the thing. Skip the question if it can be undone.

## Words

- Plain and short, in sentence case. Buttons say what happens: "Save", "Delete job".
- Errors say what went wrong and what to do next.

## Check before you call it done

Look at real screenshots, not just the code:

- Light and dark, at full width and at 400px, with nothing cut off or overlapping
- The longest real text, an empty list and a lost connection
- The whole main task with only the keyboard, with focus always visible
- Toggle, hover and select everything, and let the numbers update. Compare `getBoundingClientRect()` of the controls and panels before and after: nothing else moved
- Squint: the first thing you notice should be the content
