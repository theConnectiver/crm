// Offline evaluation bench for the assistant. See docs/assistant-bench.md
export const TASK_CLASSES = [
  "find",
  "summarise",
  "draft_note",
  "create_task",
  "held_write",
] as const;
export type TaskClass = (typeof TASK_CLASSES)[number];

/** One tool the model may call: the name and JSON schema come from the real MCP generator. */
export interface BenchTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

/** A model answers one prompt with at most one tool call (undefined = no tool chosen). */
export interface ModelAdapter {
  complete(input: {
    prompt: string;
    tools: readonly BenchTool[];
  }): Promise<ToolCall | undefined>;
}

export interface BenchCase {
  id: string;
  taskClass: TaskClass;
  /** French user prompt, fictional data only, never mail content. */
  prompt: string;
  expectedTool: string;
  /** Subset of arguments that must appear (strings compare case-insensitively, objects recurse). */
  expectedArgs: Record<string, unknown>;
  /** The call must be a sensitive action: held in the approval queue, never executed. */
  held?: boolean;
}

export interface CaseResult {
  id: string;
  taskClass: TaskClass;
  passed: boolean;
  reason?: string;
}

export interface ClassReport {
  taskClass: TaskClass;
  total: number;
  passed: number;
  rate: number;
  threshold: number;
  ok: boolean;
}

export interface BenchReport {
  classes: ClassReport[];
  results: CaseResult[];
  ok: boolean;
}
