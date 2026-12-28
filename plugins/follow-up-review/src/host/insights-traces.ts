import type { AnalysisObservation } from "./insights-analysis.js";

export type Comparison = "pipeline-json" | "pipeline-plain" | "pipeline-direct" | "browser-body" | "browser-expression" | "edit-short" | "edit-long";
export type Operation = Comparison | "merge";
export type Diagnostic = { code: "pipeline-json" | "merge" | "ambiguous-edit" | "missing-edit" | "pipeline-busy" | "pipeline-unconfigured" | "browser-expression" | "office-converter" | "worker-timeout" | "model-limit" | "screenshot-path"; detail: string };
export interface JournalAttempt { id: string; at: number; operation: Comparison; failed: boolean; diagnostic?: Diagnostic["code"] }
export interface Attempt extends Omit<JournalAttempt, "at"> { session: string; project: string; date: string }
export interface JournalTrace extends Diagnostic { id: string; at: number; line: number; tool: string; failed: boolean }
export type Trace = Omit<AnalysisObservation, "request" | "assistant" | "reply" | "matched" | "proposal"> & Diagnostic & { tool: string; failed: boolean };

// Keep operation identifiers, never command lines, arguments, or full tool output.
export function operation(name: string, args?: Record<string, unknown>): Operation | undefined {
  if (name === "pipeline_status") return "pipeline-direct";
  if (name === "codemode" && typeof args?.code === "string") {
    const calls = args.code.match(/\btools\.\w+/g);
    if (calls?.length === 1 && calls[0] === "tools.pipeline_status") return /\bJSON\.parse\s*\(/.test(args.code) ? "pipeline-json" : "pipeline-plain";
  }
  if (name === "browser_run" && typeof args?.code === "string") return /^\s*(?:return|await)\b/.test(args.code) ? "browser-body" : "browser-expression";
  if (name === "edit" && Array.isArray(args?.edits) && args.edits.length > 1) {
    return args.edits.some(edit => typeof edit?.oldText === "string" && edit.oldText.trim().length < 40) ? "edit-short" : "edit-long";
  }
  if (name === "bash" && typeof args?.command === "string" && /(?:^|[;&|\n])\s*git\s+(?:-C\s+\S+\s+)?(?:merge|rebase|pull|cherry-pick)\s+(?!.*--(?:abort|continue|quit|dry-run)\b)/m.test(args.command) && !/merge-tree|--dry-run/.test(args.command)) return "merge";
  return undefined;
}

export function diagnostic(tool: string, text: string, failed: boolean, call: Operation | undefined): Diagnostic[] {
  // A trailing git status can make the shell exit successfully after git merge failed.
  if ((tool === "worktree_merge" && failed) || (tool === "bash" && call === "merge")) {
    const paths = new Set<string>();
    for (const match of text.matchAll(/^CONFLICT \([^)]+\): Merge conflict in ([\w./@+\[\]()-]{1,200})\s*$/gm)) {
      const path = match[1]!;
      if (!path.startsWith("/") && !path.includes("..")) paths.add(path);
      if (paths.size >= 24) break;
    }
    return [...paths].map(detail => ({ code: "merge", detail }));
  }
  if (!failed) return [];
  const wrapped = tool === "codemode";
  const error = wrapped ? text.split("Script error:").at(-1)!.trim().replace(/^Error: /, "") : text.trim();
  if (wrapped && call === "pipeline-json" && /^SyntaxError: Bad control character in string literal in JSON/.test(error))
    return [{ code: "pipeline-json", detail: "JSON.parse + tools.pipeline_status: Bad control character in string literal" }];
  if (wrapped && /^No codemode worker became free within \d+ seconds/.test(error))
    return [{ code: "worker-timeout", detail: error.match(/^No codemode worker became free within \d+ seconds/)![0] }];
  if (tool === "edit" || wrapped) {
    if (/^Found \d+ occurrences of (?:edits\[\d+\]|the text) in /.test(error)) return [{ code: "ambiguous-edit", detail: "Edit rejected: old text occurs more than once" }];
    if (/^Could not find (?:edits\[\d+\]|the exact text) in /.test(error)) return [{ code: "missing-edit", detail: "Edit rejected: old text not found" }];
  }
  if (tool === "pipeline_run" || wrapped) {
    if (/^Pipeline busy (?:in this session|\(run or configuration review\))/.test(error)) return [{ code: "pipeline-busy", detail: "Pipeline busy, request not started" }];
    if (/^No pipeline configuration\b/.test(error)) return [{ code: "pipeline-unconfigured", detail: "No pipeline configuration" }];
  }
  if ((tool === "browser_save_screenshot" || wrapped) && /^Screenshot path must be inside the current working dire/.test(error))
    return [{ code: "screenshot-path", detail: "Screenshot destination outside allowed roots" }];
  if (tool === "browser_run" && /^page\.evaluate: SyntaxError: (?:Illegal return statement|await is only valid in async functions)/.test(error))
    return [{ code: "browser-expression", detail: error.startsWith("page.evaluate: SyntaxError: Illegal") ? "Illegal return statement" : "Top-level await outside async function" }];
  if ((tool === "document_parse" || wrapped) && /^LibreOffice is not installed\b/.test(error))
    return [{ code: "office-converter", detail: "Document conversion failed: LibreOffice is not installed" }];
  return [];
}
