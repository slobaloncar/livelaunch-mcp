#!/usr/bin/env node
import { loadEnv } from "./env.js";

loadEnv();

const command = process.argv[2] ?? "mcp";

if (command === "mcp") {
  const { startMcp } = await import("./mcp.js");
  await startMcp();
} else if (command === "demo") {
  const { startDemo } = await import("./demo/server.js");
  await startDemo();
} else {
  console.error("Usage: node src/cli.js mcp|demo");
  process.exit(1);
}
