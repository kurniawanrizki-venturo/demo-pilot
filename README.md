# Demo Pilot

**Demo Pilot** is a lightweight, zero-dependency extension for Firefox (Manifest V2) and Chrome (Manifest V3) that turns any multi-page or multi-app web demo into a repeatable, step-by-step presentation.

- **Floating controller** (Shadow DOM, light/dark theme): Prev / Next / Reset, progress bar, collapsible presenter notes, draggable position, and a jump-to-step popover grouped by page.
- **Automated page actions**: smooth fake cursor, click ripple, highlight badges, typing, file uploads, and automatic SPA navigation across one or more web apps.
- **Profile-driven architecture**: core runner is completely project-agnostic. Profiles are plain JSON files under `profiles/<id>/profile.json`, listed in `profiles/index.json` (no `manifest.json` edit required).
- **MCP server included**: connect Claude Code or any MCP client to `mcp/server.mjs` so an AI assistant can create profiles, author steps, and validate them automatically.
- **Phone companion checklist**: a zero-dependency Node server (`phone/server.mjs`) that mirrors your live demo progress, narration, and talking points to a phone on the same WiFi.

---

## First setup after cloning

Demo profiles and `profiles/index.json` are local-only because they may contain credentials. For a fresh clone, run these commands once from the repository root:

```sh
mkdir -p profiles/example
cp -n profiles/_template/profile.json profiles/example/profile.json
test -f profiles/index.json || echo '["example"]' > profiles/index.json
```

Edit `profiles/example/profile.json` for your application. Keep credentials out of the tracked template. Noova-specific examples and smoke tests below require the local Noova profile.

## Install (Chrome)

1. In the project folder, run `node build-chrome.mjs` (Node 18+).
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the generated `chrome/` folder. Keep that folder in place.
3. Open Demo Pilot from the Extensions menu, select the profile, and configure the app URLs. Refresh existing app tabs.

Edit the original files outside `chrome/`. After source or profile changes (including MCP edits), rerun `node build-chrome.mjs`, click **Reload** on the extension card, then refresh the app tabs. Chrome and Firefox store progress separately.

## Install (Firefox)

1. Open `about:debugging#/runtime/this-firefox` in Firefox.
2. Click **Load Temporary Add-on…** and select `manifest.json` from this folder.
   - After editing files or adding a profile, click **Reload** on the extension card.
3. Click the **Demo Pilot** toolbar icon to open Settings:
   - Choose the active project profile.
   - Override application URLs per profile if your local/staging ports differ.
   - Set or clear the optional phone companion server URL.

The floating widget appears automatically on any browser tab whose origin matches one of the active profile's configured app URLs.

---

## Floating Widget & Keyboard Shortcuts

- **Next**: runs the current step. If the step belongs to another app tab, Demo Pilot switches to that tab and pauses so you can introduce it; if the step targets a different route (`path`), it navigates there first and pauses; the following **Next** runs the step's actions.
- **Prev**: moves back one step without modifying page state.
- **Reset**: requires two clicks (**Sure?**) within 3 seconds to reset progress and generate a fresh `{stamp}` run ID.
- **Step list** (list icon): opens a popover of all steps grouped by `page` with completion checkmarks. Click any step to jump directly to it.
- **Notes toggle**: collapse or expand the presenter narration (`say`).
- **Drag & collapse**: drag the header to reposition the widget; click `–` / `+` to collapse to a pill. Position, collapse states, and visibility are saved in `storage.local`.

### Keyboard Shortcuts

Active on matching app pages whenever focus is **not** inside an `input`, `textarea`, `select`, or `contenteditable` element:

| Shortcut | Action |
| --- | --- |
| `Alt + Shift + →` | Next step |
| `Alt + Shift + ←` | Previous step |
| `Alt + Shift + H` | Hide / show the floating widget |

---

## Creating a New Profile

Adding a new web project requires no build step, no `manifest.json` edit, and no core changes. You can either use the [MCP server](#mcp-server-ai-authoring) or edit JSON directly:

1. **Copy the template**:
   ```sh
   mkdir -p profiles/my-app
   cp profiles/_template/profile.json profiles/my-app/profile.json
   ```
2. **Edit `profiles/my-app/profile.json`**: set `id`, `name`, `apps`, optional `selectors`, `steps`, `prep`, and `guide`. See [`profiles/README.md`](profiles/README.md) for the full field schema.
3. **Register the profile ID in `profiles/index.json`**:
   ```json
   [
     "noova",
     "my-app"
   ]
   ```
4. **Reload the extension** in `about:debugging`, open Settings, and select **My App Demo**.

---

## MCP Server (AI Authoring)

Demo Pilot ships a zero-dependency JSON-RPC 2.0 MCP server at `mcp/server.mjs` (Node >= 18) so AI assistants can create and edit profiles safely with built-in validation. See [`mcp/README.md`](mcp/README.md) for full details.

### Connect Claude Code

```sh
claude mcp add demo-pilot -- node /Users/kurniawanrizki/Code/working/demo-pilot/mcp/server.mjs
```

### Generic MCP Client Config

```json
{
  "mcpServers": {
    "demo-pilot": {
      "command": "node",
      "args": ["/Users/kurniawanrizki/Code/working/demo-pilot/mcp/server.mjs"],
      "env": {
        "DEMO_PILOT_ROOT": "/Users/kurniawanrizki/Code/working/demo-pilot"
      }
    }
  }
}
```

### Recommended Workflow

1. Use a browser MCP (e.g. Playwright MCP) to inspect the target web app and find stable `data-testid` / `id` selectors.
2. Author the profile and steps via Demo Pilot MCP (`create_profile`, `add_step`, `update_step`, `move_step`, `upsert_guide`).
3. Run `validate_profile` to verify schema and guide coverage.
4. Reload Demo Pilot in Firefox (`about:debugging`).

### Run MCP Self-Check

```sh
node mcp/test.mjs
```

---

## Step & Action Reference

### Step Fields

| Field | Required | Description |
| --- | --- | --- |
| `title` | Yes | Short step title shown in the widget and phone checklist. |
| `page` | Yes | Logical page/section name used to group steps and look up `guide[page]`. |
| `act` | Yes | Ordered array of actions to execute (`[]` for manual steps). |
| `app` | No | Key from `profile.apps`. Defaults to the first app in `profile.apps`. |
| `path` | No | Route pathname (e.g. `"/dashboard"`) or `null` to stay on the current page. |
| `say` | No | Presenter narration shown in the widget and phone checklist. |
| `reload` | No | Set `true` if the final click triggers a full page reload (e.g. logout). |

### Target Syntax (`t`)

- **CSS selector**: `"#save-btn"`, `"[data-testid=submit]"`, `"tbody input[type=checkbox]"`
- **Text match**: `"text=Create account"` (case-insensitive; searches the top visible modal first, then the page)
- **Regex text match**: `"re=^Assign to \\d+ user"`
- **Run ID variable**: `"{stamp}"` in any string field (`t`, `value`, `label`, `row`, `csv`) is replaced with a unique 6-digit run ID per Reset.

### Actions (`do`)

| Action | Fields | Behavior |
| --- | --- | --- |
| `click` | `t` | Moves fake cursor to target, shows ripple, calls `el.click()`. |
| `press` | `t` | Dispatches `mousedown` → `mouseup` → `click` (for custom selects/dropdowns that open on mousedown). |
| `type` | `t`, `value` | Focuses input/textarea and types `value` gradually, firing `input` and `change` events. |
| `enter` | `t`, `value` | Same as `type`, then dispatches `Enter` `keydown`/`keyup`. |
| `upload` | `t`, `csv`, `name?` | Attaches a synthetic CSV `File` (default name `data.csv`) to `<input type="file">` and fires `change`. |
| `hl` | `t`, `label?` | Moves cursor to target and highlights it with an orange outline and optional badge. |
| `wait` | `t` | Waits until target is visible and enabled, then continues. |
| `sleep` | `ms` | Pauses for `ms` milliseconds. |

### Common Action Options

- `nth` (number, default `0`): index when multiple elements match a CSS selector.
- `row` (string): restricts target lookup to the closest `tr, article, li, .card` containing this text.
- `timeout` (number): max milliseconds to wait (default `10000`, or `3000` when `optional: true`).
- `optional` (boolean): skip the action instead of failing the step if the target is not found.

---

## Phone Companion Checklist

Run the built-in Node server (no `npm install` needed):

```sh
node phone/server.mjs noova
```

- Pass the profile ID as the first CLI argument, or set `DEMO_PROFILE=<id>` (defaults to the first profile under `profiles/`).
- Override the port with `PORT=8799 node phone/server.mjs noova` (default `8787`).
- Open the printed WiFi URL (e.g. `en0` on macOS) on your phone. The page is view-only and live-updates as you advance steps in Firefox.
- Profile edits show up immediately on browser refresh.

---

## Local Noova Profile

The local `profiles/noova/profile.json` is excluded from Git. For local test accounts, seed snapshots, and `reset-demo.sh`, refer to the `local/` directory inside `demo-pic-tenant-ext/`.
