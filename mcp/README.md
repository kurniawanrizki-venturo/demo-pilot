# Demo Pilot MCP Server

Zero-dependency JSON-RPC 2.0 MCP server (`mcp/server.mjs`, Node >= 18) that lets AI assistants create, inspect, edit, reorder, and validate Demo Pilot profiles without manually editing JSON files.

## Connect an MCP Client

### Claude Code

```sh
claude mcp add demo-pilot -- node /Users/kurniawanrizki/Code/working/demo-pilot/mcp/server.mjs
```

### Generic MCP Client Config (JSON)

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

`DEMO_PILOT_ROOT` is optional; by default the server uses the parent directory of `mcp/`.

## Recommended Authoring Workflow

1. Use a browser MCP (for example Playwright MCP) to inspect the target web app and collect stable `data-testid`, `id`, or visible text selectors.
2. Call `describe_actions` (optional) to check exact Demo Pilot step fields and action options.
3. Call `create_profile` to scaffold a new profile, then `add_step`, `update_step`, `move_step`, `set_prep`, and `upsert_guide` to build the demo flow.
4. Call `validate_profile` to verify there are no schema errors or missing guide pages.
5. Reload Demo Pilot in Firefox (`about:debugging#/runtime/this-firefox`) and select the profile in Options.

## Available Tools

- `list_profiles`
- `get_profile` (`{ id }`)
- `create_profile` (`{ id, name, apps }`)
- `update_profile_meta` (`{ id, name?, apps?, selectors? }`)
- `list_steps` (`{ id }`)
- `get_step` (`{ id, index }`)
- `add_step` (`{ id, step, index? }`)
- `update_step` (`{ id, index, step }`)
- `remove_step` (`{ id, index }`)
- `move_step` (`{ id, from, to }`)
- `set_prep` (`{ id, prep }`)
- `upsert_guide` (`{ id, page, intro?, points?, warn? }`)
- `validate_profile` (`{ id }`)
- `describe_actions`

Every write validates the full profile first and writes atomically (temp file + rename, 2-space JSON with trailing newline). Invalid writes are rejected with `isError: true` and leave files untouched.

## Self-Check

Run the built-in test suite (operates on an isolated temp copy, never touches real profiles):

```sh
node mcp/test.mjs
```
