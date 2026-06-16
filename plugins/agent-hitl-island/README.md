# Agent HITL Island

Agent HITL Island is an installable agent plugin for local human-in-the-loop approvals.

When the client reaches a permission approval or user-input stage, the plugin hook opens a macOS top floating island. The island stays hidden during normal agent work and appears only when human action is needed.

On MacBook displays with a camera housing, the Swift UI uses `NSScreen.safeAreaInsets` and the top auxiliary areas to align the overlay around the notch. It does not control the physical notch; it renders a native panel that visually grows from that area and keeps labels and controls below the unsafe camera region.

It supports:

- Permission approvals: the exact choices exposed by the client hook.
- Choice questions: centered command-style option rows using the original option text.
- Text questions: a compact input field and `Send`.

## Supported clients

- Claude Code: installed from `plugins/agent-hitl-island/.claude-plugin/plugin.json` and `hooks/hooks.json`.
- Codex CLI: installed from `.codex-plugin/plugin.json` and `hooks/codex-hooks.json`.
- QoderWork: installed from `hooks/qoderwork-hooks.json`.

This repository follows the structure expected by `openplugin`.

## How it works

1. The client fires a `PermissionRequest` hook when a local agent asks for approval, or a `PreToolUse` hook for question/input tools such as `AskUserQuestion`.
2. The hook command runs `hooks/scripts/hitl-island-hook.mjs`.
3. The hook normalizes the client event into a common request shape.
4. `display-island.mjs` shows a native macOS floating island using Swift.
5. The user's decision or answer is returned as hook JSON:
   - `PermissionRequest`: `hookSpecificOutput.decision.behavior`
   - `PreToolUse` fallback approval: `hookSpecificOutput.permissionDecision`
   - `AskUserQuestion` / input tools: `hookSpecificOutput.updatedInput`

`PreToolUse` is included only as a fallback for clients that do not emit `PermissionRequest`.

## Try the UI locally

```bash
npm run demo
```

## Behavior flags

- `AGENT_HITL_FAIL_CLOSED=1`: deny if the island UI cannot be shown.
- `AGENT_HITL_TIMEOUT_MS=590000`: hook wait timeout in milliseconds.
- `AGENT_HITL_UI_TIMEOUT_MS=580000`: native UI timeout in milliseconds.

If Swift is unavailable on macOS, the plugin falls back to an AppleScript dialog. On other platforms it returns no decision so the client can continue with its native approval UI.
