#!/usr/bin/env node
/**
 * Fail if this repo's tool count or tool text drifts from a live tools/list.
 * No API key. Does not call transaction tools.
 *
 *   node scripts/check-tools.mjs
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MCP_URL = "https://livelaunch.fun/mcp";
const SERVER_NAME = "io.github.slobaloncar/livelaunch";

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

async function toolsList() {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    }),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${await res.text()}`);
  }
  const contentType = res.headers.get("content-type") || "";
  let payload;
  if (contentType.includes("text/event-stream")) {
    const text = await res.text();
    const dataLines = text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    payload = JSON.parse(dataLines.at(-1));
  } else {
    payload = await res.json();
  }
  if (payload.error) throw new Error(JSON.stringify(payload.error));
  const tools = payload.result?.tools;
  if (!Array.isArray(tools) || tools.length === 0) {
    throw new Error("tools/list returned no tools");
  }
  return tools;
}

function kind(tool) {
  if (tool.name.startsWith("build_")) return "Unsigned tx";
  if (tool.annotations?.readOnlyHint === true) return "Read";
  return "Upload";
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function section(markdown, start, end) {
  const from = markdown.indexOf(start);
  if (from < 0) throw new Error(`Missing heading ${start}`);
  const to = markdown.indexOf(end, from + start.length);
  if (to < 0) throw new Error(`Missing heading ${end} after ${start}`);
  return markdown.slice(from, to);
}

function parseToolTable(markdown) {
  const rows = [];
  for (const line of markdown.split("\n")) {
    if (!line.startsWith("| `")) continue;
    const cells = line.split("|").map((cell) => cell.trim());
    // | name | title | kind | description |
    if (cells.length < 5) fail(`Tool row has too few cells: ${line}`);
    const name = cells[1].replace(/^`|`$/g, "");
    rows.push({
      name,
      title: cells[2],
      kind: cells[3],
      description: cells[4],
    });
  }
  return rows;
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const tools = await toolsList();
const count = tools.length;
console.log(`live tools/list: ${count}`);

const server = JSON.parse(read("server.json"));
if (server.name !== SERVER_NAME) {
  fail(`server.json name is ${server.name}, expected ${SERVER_NAME}`);
}
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(server.version ?? "")) {
  fail(`server.json version must be a specific semver, not a range (got ${server.version})`);
}
if (typeof server.description !== "string" || server.description.length < 1 || server.description.length > 100) {
  fail(`server.json description must be 1–100 characters (got ${server.description?.length})`);
}
if (!server.description.startsWith(`${count} tools`)) {
  fail(`server.json description must start with "${count} tools"`);
}
if (/\b9 tools\b/i.test(server.description) || /\bfree\b/i.test(server.description)) {
  fail(`server.json description is stale or calls launching free: ${server.description}`);
}
const remote = server.remotes?.[0];
if (remote?.type !== "streamable-http" || remote?.url !== MCP_URL) {
  fail(`server.json remote must be streamable-http ${MCP_URL}`);
}

const readme = read("README.md");
const toolsSection = section(readme, "## Tools", "### Example: buy flow");
if (!toolsSection.includes(`${count} tools`)) {
  fail(`README tools section must state ${count} tools`);
}
const rows = parseToolTable(toolsSection);
if (rows.length !== count) {
  fail(`README tool table has ${rows.length} rows, live list has ${count}`);
}
tools.forEach((tool, index) => {
  const row = rows[index];
  if (row.name !== tool.name) fail(`README tool ${index} is ${row.name}, live list has ${tool.name}`);
  if (row.title !== tool.title) fail(`README title for ${tool.name} is not the live title`);
  if (row.kind !== kind(tool)) fail(`README kind for ${tool.name} is ${row.kind}, expected ${kind(tool)}`);
  if (row.description !== tool.description) {
    fail(`README description for ${tool.name} does not match tools/list`);
  }
});

const orderedNames = tools.map((tool) => tool.name).join(", ");
const cordis = read("cordis.patch.yml");
if (!cordis.includes(orderedNames)) {
  fail("cordis.patch.yml must list the live tool names in tools/list order");
}
if (!cordis.includes(`${count} tools`)) {
  fail(`cordis.patch.yml must state ${count} tools`);
}

const pkg = JSON.parse(read("package.json"));
if (!String(pkg.description).includes(`${count} tools`)) {
  fail(`package.json description must state ${count} tools`);
}

for (const rel of [
  "examples/langchain/SKILL.md",
  "examples/crewai/SKILL.md",
  "examples/autogen/SKILL.md",
  "examples/openai-agents/SKILL.md",
  "examples/README.md",
]) {
  const text = read(rel);
  if (!text.includes(`${count} tools`)) fail(`${rel} must state ${count} tools`);
}

const staleCount = /\b(?:9|nine) tools\b/i;
for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file);
  if (rel === "scripts/check-tools.mjs") continue;
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (text.includes("\0")) continue;
  if (staleCount.test(text)) fail(`${rel} still says 9 tools`);
  if (rel === "LICENSE") continue;
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    if (!/\bfree\b/i.test(line)) return;
    if (line.includes("Sign this free message to set the public links for a token you created.")) return;
    if (line.includes("A free Analyst key (the Long Tail hackathon access form)")) return;
    fail(`${rel}:${index + 1} says "free". Launch cost is: no platform launch fee; about 0.035 SOL network rent.`);
  });
}

if (process.exitCode) {
  process.exit(process.exitCode);
}
console.log(`ok: ${count} tools match server.json, README, and the DSH bundle`);
