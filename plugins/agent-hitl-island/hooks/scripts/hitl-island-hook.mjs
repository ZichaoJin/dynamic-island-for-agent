#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const displayScript = path.join(scriptDir, "display-island.mjs");

const input = await readStdinJson();
const eventName = String(input.hook_event_name || input.hookEventName || "PreToolUse");
const client = process.env.AGENT_HITL_CLIENT || detectClient(input);
const request = normalizeRequest(input, eventName, client);

if (!shouldShowIsland(eventName, request)) {
  process.exit(0);
}

const decision = runIsland(request);
if (!decision || decision.action === "pass") {
  process.exit(0);
}

process.stdout.write(JSON.stringify(createHookOutput(eventName, decision), null, 2));

async function readStdinJson() {
  let raw = "";
  for await (const chunk of process.stdin) {
    raw += chunk;
  }
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { raw_input: raw };
  }
}

function detectClient(payload) {
  if (process.env.CODEX_CLI) return "codex";
  if (process.env.QODER_WORK) return "qoderwork";
  if (payload.transcript_path || payload.permission_mode) return "claude";
  return "agent";
}

function shouldShowIsland(eventName, request) {
  if (eventName === "PermissionRequest") return true;
  if (request.mode === "choice" || request.mode === "text") return true;
  if (!process.env.AGENT_HITL_PRETOOL_FALLBACK) return false;
  return request.risk !== "low";
}

function normalizeRequest(payload, eventName, client) {
  const toolName = String(payload.tool_name || payload.toolName || payload.permission?.tool_name || "tool");
  const toolInput = payload.tool_input || payload.toolInput || payload.permission?.tool_input || {};
  const question = extractQuestion(toolName, toolInput, payload);
  const permissionChoices = extractPermissionChoices(payload, toolName);
  const command = toolInput.command || toolInput.cmd || "";
  const filePath = toolInput.file_path || toolInput.path || toolInput.filename || "";
  const target =
    question.target ||
    permissionChoices.map((choice) => choice.label).join(" / ") ||
    command ||
    filePath ||
    summarizeValue(toolInput) ||
    payload.message ||
    "Local agent action";
  const cwd = payload.cwd || payload.project_dir || payload.workspace || process.cwd();
  const reason = payload.reason || payload.permission?.reason || payload.message || "";
  const mode = eventName === "PermissionRequest" ? "approval" : question.mode || "approval";

  return {
    id: payload.tool_use_id || payload.request_id || payload.session_id || `${Date.now()}`,
    client,
    eventName,
    sessionId: payload.session_id || "",
    cwd,
    agentName: clientLabel(client),
    title: titleForMode(mode, eventName),
    subtitle: `${toolName} in ${basename(cwd)}`,
    details: question.prompt || reason || `The local agent wants to use ${toolName}.`,
    toolName,
    toolInput,
    mode,
    questionKey: question.key || question.prompt || "",
    choices: mode === "approval" ? permissionChoices.map((choice) => choice.label) : question.choices,
    choiceActions: permissionChoices,
    target,
    risk: inferRisk(toolName, target),
    createdAt: new Date().toISOString()
  };
}

function titleForMode(mode, eventName) {
  if (mode === "choice") return "Agent needs an answer";
  if (mode === "text") return "Agent needs input";
  return eventName === "PermissionRequest" ? "Agent needs approval" : "Review agent action";
}

function clientLabel(client) {
  if (client === "codex") return "Codex";
  if (client === "claude") return "Claude Code";
  if (client === "qoderwork") return "QoderWork";
  return "Local Agent";
}

function basename(value) {
  const cleaned = String(value || "").replace(/\/$/, "");
  return cleaned ? path.basename(cleaned) : "workspace";
}

function summarizeValue(value) {
  if (!value || typeof value !== "object") return "";
  try {
    return JSON.stringify(value).slice(0, 500);
  } catch {
    return "";
  }
}

function inferRisk(toolName, target) {
  const combined = `${toolName} ${target}`.toLowerCase();
  if (/\brm\s+-rf\b|sudo\b|chmod\s+777|curl\b.*\|\s*(sh|bash)|npm\s+publish|git\s+push/.test(combined)) {
    return "high";
  }
  if (/write|edit|apply_patch|mv\b|cp\b|install|delete|network|curl|wget|pip|npm|pnpm|yarn|brew/.test(combined)) {
    return "medium";
  }
  return "low";
}

function runIsland(request) {
  if (process.env.AGENT_HITL_TEST_DECISION) {
    return parseDecisionOutput(process.env.AGENT_HITL_TEST_DECISION);
  }

  const result = spawnSync(process.execPath, [displayScript, JSON.stringify(request)], {
    encoding: "utf8",
    timeout: Number.parseInt(process.env.AGENT_HITL_TIMEOUT_MS || "590000", 10),
    env: process.env
  });

  if (result.error || result.status !== 0) {
    if (process.env.AGENT_HITL_FAIL_CLOSED === "1") return { action: "deny" };
    return { action: "pass" };
  }

  return parseDecisionOutput(result.stdout.trim());
}

function createHookOutput(eventName, decision) {
  if (decision.action === "answer" || decision.action === "choose") {
    if (eventName === "PermissionRequest") {
      return createPermissionChoiceOutput(decision);
    }

    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: "Answered from Agent HITL Island",
        updatedInput: buildUpdatedInput(input.tool_input || input.toolInput || {}, request, decision.value)
      }
    };
  }

  if (eventName === "PermissionRequest") {
    return {
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: {
          behavior: decision.action === "approve" ? "allow" : "deny",
          message: decision.action === "approve" ? "Approved from Agent HITL Island" : "Denied from Agent HITL Island"
        }
      }
    };
  }

  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: decision.action === "approve" ? "allow" : "deny",
      permissionDecisionReason:
        decision.action === "approve" ? "Approved from Agent HITL Island" : "Denied from Agent HITL Island"
    }
  };
}

function createPermissionChoiceOutput(decision) {
  const choice = resolvePermissionChoice(decision);
  const behavior = choice?.behavior || (decision.value === "deny" ? "deny" : "allow");
  const output = {
    hookSpecificOutput: {
      hookEventName: "PermissionRequest",
      decision: {
        behavior
      }
    }
  };
  if (behavior === "deny") {
    output.hookSpecificOutput.decision.message = choice?.label || "Denied from Agent HITL Island";
  }
  if (behavior === "allow" && choice?.updatedPermissions?.length) {
    output.hookSpecificOutput.decision.updatedPermissions = choice.updatedPermissions;
  }
  return output;
}

function resolvePermissionChoice(decision) {
  const choices = request.choiceActions || [];
  if (Number.isInteger(decision.index) && choices[decision.index]) return choices[decision.index];
  return choices.find((choice) => choice.label === decision.value);
}

function extractQuestion(toolName, toolInput, payload) {
  const normalizedName = String(toolName).toLowerCase();
  const questions = Array.isArray(toolInput.questions) ? toolInput.questions : [];
  const firstQuestion = questions[0] || {};
  const prompt =
    firstQuestion.question ||
    firstQuestion.prompt ||
    firstQuestion.text ||
    toolInput.question ||
    toolInput.prompt ||
    toolInput.message ||
    payload.question ||
    "";
  const choices = extractChoices(firstQuestion.options || firstQuestion.choices || toolInput.options || toolInput.choices);
  const isQuestion =
    /askuserquestion|request_user_input|user_question|input|select|choice/.test(normalizedName) ||
    questions.length > 0 ||
    Boolean(prompt && choices.length);

  if (!isQuestion) return { mode: "", choices: [], prompt: "", target: "" };

  return {
    mode: choices.length ? "choice" : "text",
    prompt: prompt || "The agent needs your input.",
    key: firstQuestion.question || firstQuestion.prompt || toolInput.question || toolInput.prompt || prompt,
    choices,
    target: choices.length ? choices.join(" / ") : "Type a response"
  };
}

function extractPermissionChoices(payload, toolName) {
  const explicit = extractExplicitActions(payload);
  if (explicit.length) return explicit;

  const suggestions = Array.isArray(payload.permission_suggestions) ? payload.permission_suggestions : [];
  return suggestions.map((suggestion) => ({
    label: labelPermissionSuggestion(suggestion, toolName),
    behavior: suggestion.behavior || "allow",
    updatedPermissions: [suggestion]
  }));
}

function extractExplicitActions(payload) {
  const values = payload.actions || payload.choices || payload.options || payload.permission_choices || [];
  if (!Array.isArray(values)) return [];
  return values
    .map((item) => {
      if (typeof item === "string") {
        return { label: item, behavior: inferChoiceBehavior(item) };
      }
      if (!item || typeof item !== "object") return null;
      const label = item.label || item.value || item.name || item.title || item.text;
      if (!label) return null;
      return {
        label,
        behavior: item.behavior || item.action || inferChoiceBehavior(label),
        updatedPermissions: item.updatedPermissions || item.permissionUpdates || []
      };
    })
    .filter(Boolean)
    .slice(0, 5);
}

function labelPermissionSuggestion(suggestion, toolName) {
  const rules = Array.isArray(suggestion.rules) ? suggestion.rules : [];
  const first = rules[0] || {};
  const ruleText = first.ruleContent || first.toolName || toolName;
  const behavior = suggestion.behavior || "allow";
  const destination = suggestion.destination ? ` (${suggestion.destination})` : "";
  return `${capitalize(behavior)} ${ruleText}${destination}`;
}

function inferChoiceBehavior(label) {
  return /deny|reject|block|cancel/i.test(label) ? "deny" : "allow";
}

function capitalize(value) {
  const text = String(value || "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function extractChoices(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      if (!item || typeof item !== "object") return "";
      return item.label || item.value || item.name || item.title || "";
    })
    .filter(Boolean)
    .slice(0, 4);
}

function parseDecisionOutput(raw) {
  if (!raw) return { action: "pass" };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed;
  } catch {}
  if (raw === "approve" || raw === "allow") return { action: "approve" };
  if (raw === "deny" || raw === "reject" || raw === "block") return { action: "deny" };
  if (raw.startsWith("answer:")) return { action: "answer", value: raw.slice("answer:".length) };
  return { action: "pass" };
}

function buildUpdatedInput(originalInput, currentRequest, value) {
  const updated = { ...originalInput };
  if (Array.isArray(originalInput.questions)) {
    updated.questions = originalInput.questions;
    const key = currentRequest.questionKey || originalInput.questions[0]?.question || originalInput.questions[0]?.prompt || "answer";
    updated.answers = {
      ...(originalInput.answers || {}),
      [key]: value
    };
  }
  updated.answer = value;
  updated.response = value;
  return updated;
}
