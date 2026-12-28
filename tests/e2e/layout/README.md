# Layout tests

Playwright tests for where controls and photo information sit on a photo. They
run on real WordPress pages in a real browser and check the agreed layout rules
on every surface: a slider, a carousel slide, a gallery tile and an open viewer.

Run them with the other e2e tests, or on their own:

```sh
./test.sh --layout
npx playwright test tests/e2e/layout
```

The whole set takes about 7 minutes.

## What is checked

`layout-rules.ts` holds the rules. A failure names the case, the phase and the
rule, for example `profiles/classic-110x100 [revealed] ARROWS-GAP: prev is 2.0 px
from lightbox`.

| Rule | Meaning |
| --- | --- |
| INSIDE | Every control, text box and mosaic over the photo lies inside its surface. |
| OVERLAP | No two controls or text boxes overlap. |
| ROW | A top button stays in the top half, the play button in the bottom half. |
| ARROWS-LEVEL | Both arrows sit at the same height. |
| ARROWS-PAIR | The layout shows both arrows or neither. |
| ESSENTIAL | The layout never hides the way out of a viewer, nor the button that opens one where a control fits. On small video tiles the play button may leave no room for it. |
| EMPTIED | A surface of at least 200x200 px never loses all its buttons and text. |
| ARROWS-GAP | An arrow keeps at least 6 px from a button above or below it. |
| CENTER | Centered text is centered, except in the row of the top buttons. |
| ONE-LINE | Text is one line high when its one line fits its box. |
| MIN-WIDTH | Visible text is at least about three characters wide. |
| COMPACT | The open and download buttons stay side by side, as the CSS places them. |
| EDGE | Left or right aligned text with no button on its side starts at the edge inset. |
| ZOOM | The layout is the same at every browser zoom and display scale. |

ZOOM is checked by `tests/js/layout/layout-subpixel.test.js`, not by these
Playwright tests. At a zoom other than 100 % the browser reports fractional
boxes, so every comparison in the layout code allows `EPSILON` (0.01 px) of
rounding. A new comparison of edges or sizes has to allow it too.

## What is tested

- `situations.spec.ts`: the situations from the layout decision documents
  (collisions, centered, wrapped and corner text, a size ladder from 320 px
  down to 36 px, shrinking height, a slideshow and a mosaic in a small
  viewer, carousel, gallery, and the gallery viewer on a phone and a
  desktop). Every situation is rendered for the Small Set (Classic) and the
  Large Set of controls, at rest, with the controls revealed and, where it
  has one, in its viewer.
- `guide-samples.spec.ts`: every Guide sample at 390, 768 and 1280 px, with
  its viewer on the phone and the desktop. The samples are copied from the
  Guide when the fixtures are seeded, so a new sample is covered
  automatically.

The pages are seeded by `layout-fixtures.php`, which `tests/e2e/setup-fixtures.php`
includes.

## Checking an older revision

`JZSA_LAYOUT_ASSETS_REV=<commit>` serves the plugin's JavaScript and CSS from that
commit instead of the working tree. Use it to prove that a rule catches a bug
that was fixed later:

```sh
JZSA_LAYOUT_ASSETS_REV=3a1b7c7 npx playwright test tests/e2e/layout/situations.spec.ts
```

When a real bug is found, fix it and add the situation that shows it, so the
same bug cannot come back unnoticed.
