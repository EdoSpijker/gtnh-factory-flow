# Editing plans as an agent: tips

Things learned editing `plans/*.json` from outside the app. They are meant to save time on the next edit.

## Workflow

1. **Edit the plan file, not the browser.** The plan lives in `plans/<slug>--<id>.json` (`{schema, meta, plan}`). Write a small Node script and run it. Then bump both `meta.updatedAt` and `meta.metaUpdatedAt` to the same ISO time, or the sync ignores the change.
2. **Back up first.** Copy the file to `scratch/<name>.before-<step>.json` before each script. `scratch/` is gitignored.
3. **Re-read the file before every edit.** The user edits in the app between turns (deletes drawers, adds cards, changes tiers, sets units). Scripts must find things by recipe id suffix or resource id, never assume a node exists, and fail loudly when it is missing.
4. **Wait about 35 s, then read the result.** The app polls the folder every 30 s. Use `get_page_text` on the Overview (inputs, outputs, Forced, machine counts) instead of screenshots.
5. **Never commit or push without asking.**

## Data shapes

- **Wire handles:**
  - Card ports: `output:<kind>:<encodeURIComponent(id)>:<slotIndex>` and `input:...:<slotIndex>`.
  - Drawer ends have **no index**: `output:<kind>:<id>` and `input:<kind>:<id>`.
- **Drawer (`storages[]`):**
  - `targetPerSecond` is negative for an input and positive for an output.
  - `targetMode` is `exact`, `at-least`, `at-most` or `ignore`.
  - Leave `poolSide` out for wired drawers; the app only uses it in pool mode.
- **Card power:**
  - The tier shown is `hatchVoltageTier`. Set `overclockTier`, `hatchVoltageTier`, `hatchAmps: 1`, `powerEuT` (HV 512, EV 2048) and `powerInputMode: "amps"` together.
  - Each tier up divides an LCR's machine count by 4.
- **Port rate on a card:** `node.portRates[handle] = perSecond`. Remove it when a drawer takes over the target.
- **Box:** `annotations[]` gets `{id, kind:"box", text, position, size}`. Cards are 320 wide and 160 to 240 tall; drawers are 116×48.
- **New card:** copy the defaults from an existing card of the same machine. Drop `id`, `recipeId`, `position`, `recipeInputOverrides` and `portRates`. Fetch the recipe and push it into `plan.recipes`.

## Dataset API (dev server, `stable-2.9.2`)

- Recipes that make a resource: `/api/datasets/stable-2.9.2/recipes?resourceKind=&resourceId=&mode=recipes&allMaps=1&limit=200`. Use `mode=uses` for recipes that use it.
- One recipe: `/recipes/<encoded id>`.
- Resource lookup (icon, name): `/resources?query=<name>&limit=20`. Then match `kind` and `id` exactly.

## Solver behaviour

- **Drawers left on "plan decides" (`ignore`, no target) are skipped** whenever the solver can force a flow or import some other way. It forced Platinum Concentrate and Ammonium Chloride instead of using such a drawer.
  - When a drawer must be used, set `exact` to the computed rate.
  - `at-least` only gives the minimum.
- **Recycle loops:** pin the fresh input, not the total throughput. Pinning the total pushes the recycled amount out as Forced.
  - Fresh = gross minus recycled. In the platline, 1.5/s gross minus 1.27/s recycled = 0.23/s fresh, because the sifter returns 95%.
- **Fixed rates don't scale.** Every `exact` input must be recomputed when the output target changes. Tell the user which ones.
- **"Forced" in the Overview** means flow is forced at a wired port. Its sub-rows name the root resources (for example Chlorine and Hydrochloric Acid under Ammonium Chloride).

## Layout

- **Arrange** toggles a live layout. Click it again to stop and save.
  - It can flow right to left and mixes drawers in among cards.
  - For "inputs at the start, outputs at the end": mirror x, put drawers in columns outside the card bounds, then box the cards.
- The DOM node transforms in the board can be stale. Read positions from the plan file instead.

## Browser pane

- On first load, dismiss the mod announcement ("Dismiss") and the tour prompt ("Not now"). Otherwise they cover the plan tabs.
- After a dev server restart, use `preview_start` with the URL if `navigate` says there is no page.
