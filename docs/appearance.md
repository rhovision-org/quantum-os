# Appearance — Consumer / Standard / IDE × Light / Neutral / Dark

The room can look the way the person using it expects. Appearance is a
**second, independent display layer**: the [Experience tiers](experience-tiers.md)
decide *what is on screen*; appearance decides *how it looks*. Neither changes
what anyone is allowed to do.

Open **Settings → Appearance** (the gear in the header). The choice is per
browser and applies immediately.

## The two axes

### Style

| Style | Feel | Type | Shape | Density |
|---|---|---|---|---|
| **Consumer** | Friendly consumer app | System sans-serif UI; mono for code/ids | 10–16px radii | Roomy controls and rows |
| **Standard** | The current room | SF Mono / Fira Code throughout | 4–10px radii | The current density |
| **IDE** | Dense, code-like | Monospace; uppercase/letter-spaced section labels | 2–6px radii, stronger panel borders | Tight controls and rows |

Consumer keeps the exact code/URI/editor font: only the *UI* becomes sans.

### Style follows the Experience

By default the style is derived from the Experience:

```
Simple → Consumer · Advanced → Standard · Expert → IDE
```

Settings has a **Follow my Experience** checkbox. Picking a style turns it off;
rechecking it snaps back to the tier's style. The explicit choice is remembered
while Follow is on, so nothing is lost if you turn Follow off again.

### Colour scheme

| Scheme | Surfaces | Text | Notes |
|---|---|---|---|
| **Light** | White / pale gray | Dark | `color-scheme: light` |
| **Neutral** | Dim gray | Light | Mid-gray, no blue tint; `color-scheme: dark` |
| **Dark** | Slate | Light | The current room |

Every scheme defines three accent families — Consumer (indigo), Standard
(teal), IDE (blue) — and each style selects one. The palette is contrast-tested:
body text, muted text, links/accents and filled controls meet WCAG AA (4.5:1)
in every style × scheme combination. `--faint` is deliberately below that and is
reserved for decorative or disabled text, never body copy.

## Defaults and migration

- A **new browser** starts **Simple + Consumer + Neutral**.
- An **existing browser** keeps its Experience and gets that tier's style; the
  colour scheme defaults to **Neutral**. That is a deliberate visual change from
  the old dark-only page, so expect it on the first load after upgrading.
- No prompt: appearance has no legacy value to migrate, and the tier's one-time
  chooser remains the only first-run dialog.

## What is themed

The room, sidebar, tabs, composer, toolbar, command palette, Settings, polls,
estimates, governance cards, library, call bar, the rholang editor (including
its syntax palette), and the confirm / prompt / password dialogs all use the
same tokens. The editor and dialogs follow the scheme and font style.

`/render` (`public/render.html`) is a separate canvas artwork with its own
palette and is **not** themed by this layer.

## For developers

The implementation is [`packages/browser/src/appearance.ts`](../packages/browser/src/appearance.ts)
and the marked token region at the top of the inline `<style>` block in
[`packages/browser/index.html`](../packages/browser/index.html).

### State

Appearance is one versioned per-browser preference record (`qos-appearance`,
kind `qos.appearance`, version 1) holding `{ style, follows, scheme }`, owned by
`state/owners/settings-preferences.ts` and written through the cross-tab
PreferenceStore lease/LWW rule. The legacy flat keys below remain the read
fallback and compatibility mirror; a one-time migration writes the record.

| Legacy key | Values | Default |
|---|---|---|
| `qos-style` | `consumer` / `standard` / `ide` | `standard` (ignored while following) |
| `qos-style-follows` | `yes` / `no` | `yes` |
| `qos-scheme` | `light` / `neutral` / `dark` | `neutral` |

`resolveAppearance` / `saveAppearance` / `styleForTier` / `effectiveStyle` /
`withStyle` / `withFollow` / `withScheme` / `applyAppearanceToDocument` are the
pure/legacy API; `SettingsPreferences` is the persistence owner the app uses.
`applyAppearanceToDocument` writes `data-style`, `data-scheme` and
`colorScheme`; it never writes `data-tier` or `data-packs` (those belong to
`tiers.ts`), and `tiers.ts` never writes appearance. Settings changes apply
live and are committed through the owner; **Save settings** retries/confirms
and closes, and a refusal is shown while the modal stays open.

The pre-paint script sets all three attributes before the stylesheet is parsed,
so the first paint is already the chosen look. It reads the versioned records
first (falling back to the legacy keys), and `test/appearance.test.mjs` executes
the inline script with `vm` and compares it to `SettingsPreferences` for both
legacy and versioned fixtures.

### Tokens

The token region is delimited by:

```css
/* qos-appearance-tokens:start */
...
/* qos-appearance-tokens:end */
```

Inside it:

- `:root` holds the Standard type/shape metrics and the **Dark fallback**
  colours.
- `html[data-scheme="…"]` blocks own **colour** (and `color-scheme`) and define
  the three accent families, their on-colours, soft backgrounds and borders.
- `html[data-style="…"]` blocks own **typography, shape and density** and select
  the accent family (`--accent: var(--accent-consumer)` etc.).
- Scheme blocks define no fonts/radii; style blocks define no base colours. The
  test enforces this separation, so the 3×3 matrix stays two blocks rather than
  nine.

Outside the region, use `var(--token)` — no hex/rgb/rgba literals. Generated
dialogs use the shared `.qos-dialog*` classes; the editor uses
`var(--editor-*, fallback)` / `var(--syn-*, fallback)` so it still renders if
the tokens are absent on their own. Poll/group rows use `.list-row`; status
colour comes from `data-state`, not an inline colour.

To add a token: define it in `:root` (fallback), add it to each scheme or style
block as appropriate, use it, and add it to the required-token list in the
appearance test.

### Verify

```bash
corepack pnpm --filter @quantum-os/browser typecheck
node packages/browser/test/appearance.test.mjs
node packages/browser/test/tiers.test.mjs
node packages/browser/test/palette.test.mjs
python3 scripts/doc_network_check.py
corepack pnpm --filter @quantum-os/browser build
```

The appearance test covers unit semantics, pre-paint parity, the no-literal
audit, WCAG contrast for every scheme, and the 9 style × scheme combinations.
