# Demo Pilot Profiles

Profiles are stored as JSON files under `profiles/<id>/profile.json` and registered in `profiles/index.json` (ordered array of active profile IDs).

You can edit profiles manually or manage them through the MCP server (`mcp/server.mjs`).

## Creating a New Profile Manually

1. Copy `profiles/_template/profile.json` to `profiles/<your-id>/profile.json` (use lowercase letters, digits, and hyphens: `^[a-z0-9-]+$`).
2. Update `id`, `name`, `apps`, `selectors`, `steps`, `prep`, and `guide`.
3. Add `"<your-id>"` to `profiles/index.json`.
4. Reload the extension in Firefox (`about:debugging#/runtime/this-firefox`).
5. Optional phone checklist: `node phone/server.mjs <your-id>`.

---

## Profile Fields

| Field | Required | Type | Description |
| --- | --- | --- | --- |
| `id` | Yes | `string` | Unique identifier matching the folder name under `profiles/` (`^[a-z0-9-]+$`). |
| `name` | Yes | `string` | Display name shown in the floating widget, options page, and phone checklist. |
| `apps` | Yes | `object` | Non-empty map of app keys (e.g. `web`, `admin`, `portal`) to app configs. Steps without `app` default to the first key in `apps`. |
| `selectors` | No | `object` | Optional UI framework selector overrides: `clickable`, `modal`, `modalClose`. |
| `steps` | Yes | `array` | Ordered array of demo steps executed when pressing Next. |
| `prep` | No | `string[]` | Optional pre-demo checklist items shown at the top of the phone companion page. |
| `guide` | No | `object` | Optional presenter talking points keyed by `step.page`: `{ intro: string, points: string[], warn?: string[] }`. |

### App Config (`apps.<key>`)

| Field | Required | Type | Description |
| --- | --- | --- | --- |
| `label` | Yes | `string` | Human-readable app label shown in badges and Options. |
| `url` | Yes | `string` | Default base URL (e.g. `"http://localhost:3000"`). Overridable per profile in Options. |
| `navSelectors` | No | `string[]` | CSS selectors for SPA sidebar/topbar links. Each entry gets `[href="<path>"]` appended unless it contains `{path}`. Defaults to `a[href="<path>"]`. |
| `navGroupSelectors` | No | `string[]` | CSS selectors for collapsed sidebar group links sharing the first path segment. |

### Core Default Selectors (`selectors`)

- `clickable`: `"button, a, [role=button], [role=link], label"`
- `modal`: `"[role=dialog], dialog[open], .modal.show"`
- `modalClose`: `"[aria-label=\"Close\"], .modal .close, button.close"`

---

## Step Fields

| Field | Required | Type | Description |
| --- | --- | --- | --- |
| `page` | Yes | `string` | Logical page/section name used to group steps and look up `guide[page]`. |
| `title` | Yes | `string` | Short step title shown in the widget and phone checklist. |
| `act` | Yes | `array` | Ordered array of actions to execute on the page (`[]` for manual steps). |
| `app` | No | `string` | Key from `profile.apps`. Defaults to the first key in `profile.apps`. |
| `path` | No | `string \| null` | Route pathname (e.g. `"/dashboard"`) or `null` to stay on the current page. When on a different path, pressing Next navigates there and pauses so you can introduce the page; the next press runs `act`. |
| `say` | No | `string` | Presenter narration / talking point shown in the widget and phone checklist. |
| `as` | No | `string` | Optional account identifier metadata (used by external rehearsal scripts for manual login steps). |
| `reload` | No | `boolean` | Set `true` if the final click triggers a full page reload (e.g. logout) so the dropped reply is treated as success. |

---

## Target Syntax (`t`)

- **CSS selector**: `"#submit-btn"`, `"[data-testid=save]"`, `"tbody input[type=checkbox]"`
- **Visible text**: `"text=Save changes"` (case-insensitive; searches the top visible modal first, then the page)
- **Regex on text**: `"re=^Assign to \\d+ user"`
- **Template variable**: `"{stamp}"` in any string field (`t`, `value`, `label`, `row`, `csv`) is replaced with a unique 6-digit run ID per Reset.

---

## Action Reference (`step.act[].do`)

| Action | Required Fields | Optional Fields | Behavior |
| --- | --- | --- | --- |
| `click` | `t` | `nth`, `row`, `timeout`, `optional` | Move fake cursor to target, show click ripple, call `el.click()`. |
| `press` | `t` | `nth`, `row`, `timeout`, `optional` | Dispatch `mousedown` -> `mouseup` -> `click` (for custom selects/dropdowns that open on `mousedown`). |
| `type` | `t`, `value` | `nth`, `row`, `timeout`, `optional` | Focus input/textarea and type `value` gradually, firing `input` and `change` events. |
| `enter` | `t`, `value` | `nth`, `row`, `timeout`, `optional` | Same as `type`, followed by `Enter` `keydown` and `keyup` events. |
| `upload` | `t`, `csv` | `name`, `nth`, `row`, `timeout`, `optional` | Attach a synthetic CSV `File` (default `name`: `"data.csv"`) to `<input type="file">` and dispatch `change`. |
| `hl` | `t` | `label`, `nth`, `row`, `timeout`, `optional` | Move cursor to target and draw an orange highlight outline with an optional floating `label`. |
| `wait` | `t` | `nth`, `row`, `timeout`, `optional` | Wait until target is visible and not disabled, then continue without interacting. |
| `sleep` | `ms` | — | Pause execution for `ms` milliseconds. |

### Common Action Options

- `nth` (`number`, default `0`): 0-based index when multiple elements match a CSS selector.
- `row` (`string`): restrict target lookup to the closest `tr, article, li, .card` containing this text.
- `timeout` (`number`): max ms to wait for target (default `10000`, or `3000` when `optional: true`).
- `optional` (`boolean`): if `true`, skip the action instead of failing the step when the target is not found.
