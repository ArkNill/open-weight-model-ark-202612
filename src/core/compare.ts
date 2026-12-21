/* Side-by-Side Model VS Comparison Engine (2~4 models, Pure TS) */
import { evaluateModel, resolveWorkbenchConfig } from "./engine";
import { estimateCompletionTime, estimatePerformance } from "./perf";
import { getArchFamily } from "./presets";
import type {
  ArchFamily,
  CatalogRow,
  CompletionTimeEstimate,
  EvalResult,
  HwSpec,
  PerfResult,
  TaxonomyV3,
  WorkbenchConfig,
} from "./types";

export interface CompareItem {
  row: CatalogRow;
  ev: EvalResult;
  cfg: WorkbenchConfig | null;
  perf: PerfResult | null;
  completion128: CompletionTimeEstimate | null;
  arch: ArchFamily | null;
}

export function canCompareSpeed(base: CompareItem, other: CompareItem): boolean {
  if (!base.perf || !other.perf) return false;
  if (base.perf.kind !== other.perf.kind) return false;
  if (base.perf.kind === "unsupported") return false;
  if (base.perf.kind === "llm" && other.perf.kind === "llm") {
    return (
      base.perf.promptLen === other.perf.promptLen &&
      Boolean(base.completion128?.fitsContext) &&
      Boolean(other.completion128?.fitsContext)
    );
  }
  return true;
}

export function buildCompareItems(rows: CatalogRow[], hw: HwSpec, tax: TaxonomyV3, promptOverride = 2048): CompareItem[] {
  return rows.slice(0, 4).map((row) => {
    const ev = evaluateModel(row, hw, tax);
    const cfg = row.inf?.runnable
      ? resolveWorkbenchConfig(
          row,
          hw,
          {
            wbScenario: "my_rig",
            wbEngine: null,
            wbQuantId: null,
            wbKv: null,
            wbSpec: null,
            wbAttn: "auto",
            wbPromptLen: Math.min(promptOverride, (row.inf.max_ctx_k || 128) * 1024),
          },
          tax,
        )
      : null;
    const perf = cfg ? estimatePerformance(row, cfg, tax) : null;
    const completion128 =
      perf && perf.kind === "llm" && cfg ? estimateCompletionTime(perf, 128, cfg.ctx) : null;
    const arch = getArchFamily(row, tax);
    return { row, ev, cfg, perf, completion128, arch };
  });
}
