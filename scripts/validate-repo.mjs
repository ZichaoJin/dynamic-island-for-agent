import fs from "node:fs";

const required = [
  ".agents/plugins/marketplace.json",
  ".claude-plugin/marketplace.json",
  "plugins/agent-hitl-island/.claude-plugin/plugin.json",
  "plugins/agent-hitl-island/.codex-plugin/plugin.json",
  "plugins/agent-hitl-island/hooks/hooks.json",
  "plugins/agent-hitl-island/hooks/codex-hooks.json",
  "plugins/agent-hitl-island/hooks/qoderwork-hooks.json",
  "plugins/agent-hitl-island/hooks/scripts/hitl-island-hook.mjs",
  "plugins/agent-hitl-island/hooks/scripts/display-island.mjs",
  "plugins/agent-hitl-island/hooks/scripts/island-ui.swift"
];

for (const file of required) {
  if (!fs.existsSync(file)) {
    throw new Error(`missing required file: ${file}`);
  }
}

for (const file of required.filter((item) => item.endsWith(".json"))) {
  JSON.parse(fs.readFileSync(file, "utf8"));
}

const claudeManifest = JSON.parse(
  fs.readFileSync("plugins/agent-hitl-island/.claude-plugin/plugin.json", "utf8")
);
if (claudeManifest.name !== "agent-hitl-island") {
  throw new Error(".claude-plugin/plugin.json name must be agent-hitl-island");
}

const codexManifest = JSON.parse(
  fs.readFileSync("plugins/agent-hitl-island/.codex-plugin/plugin.json", "utf8")
);
if (codexManifest.name !== "agent-hitl-island") {
  throw new Error(".codex-plugin/plugin.json name must be agent-hitl-island");
}

console.log("repo structure ok");
