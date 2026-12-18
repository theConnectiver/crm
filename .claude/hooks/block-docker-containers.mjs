#!/usr/bin/env node
// PreToolUse(Bash) — any caller. This dev container runs docker-in-docker; the
// agent must not launch arbitrary containers. Block commands that create/run/start
// a container (`docker run|create|start`, `docker compose up`, `docker-compose up`)
// with no exception. Inspection/management verbs (ps, logs, stop, rm, exec, …) are
// never blocked.

import { readFileSync } from "node:fs";
import { createHookContext } from "./lib/context.mjs";

const input = JSON.parse(readFileSync(0, "utf8"));
const ctx = createHookContext(input, "block-docker-containers");

const cmd = input.tool_input?.command || "";
if (!cmd) process.exit(0);

// A command that brings a container up: `docker [container] run|create|start`,
// or compose `up` (both `docker compose up` and legacy `docker-compose up`).
const launchesContainer = (c) =>
  /\bdocker\s+(container\s+)?(run|create|start)\b/.test(c) ||
  /\bdocker(-compose|\s+compose)\b[^\n]*\bup\b/.test(c);

if (launchesContainer(cmd)) {
  ctx.block({
    reason:
      "Docker container launch blocked: `docker run|create|start` and `docker compose up` " +
      "are disabled in this dev container. Use `make start-app` for the local stack.",
    log: `cmd=${cmd.slice(0, 120)}`,
  });
}

process.exit(0);
