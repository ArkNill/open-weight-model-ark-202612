/* Side-by-Side Model VS Comparison Engine (2~4 models, Pure TS) */
import { evaluateModel, resolveWorkbenchConfig } from "./engine";
import { estimatePerformance } from "./perf";
import { getArchFamily } from "./presets";
import type { ArchFamily, CatalogRow, EvalResult, HwSpec, PerfResult, TaxonomyV3, WorkbenchConfig } from "./types";

export interface CompareItem {
  row: CatalogRow;
  ev: EvalResult;
  cfg: WorkbenchConfig | null;
  perf: PerfResult | null;
  arch: ArchFamily | null;
}

export function buildCompareItems(rows: CatalogRow[], hw: HwSpec, tax: TaxonomyV3): CompareItem[] {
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
            wbPromptLen: Math.min(8192, (row.inf.max_ctx_k || 128) * 1024),
          },
          tax,
        )
      : null;
    const perf = cfg ? estimatePerformance(row, cfg, tax) : null;
    const arch = getArchFamily(row, tax);
    return { row, ev, cfg, perf, arch };
  });
}
