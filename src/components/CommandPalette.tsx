import React, { useEffect, useMemo, useRef, useState } from "react";
import { fmtGB } from "@core/presets";
import type { CatalogRow } from "@core/types";
import { ModBadge } from "./Badges";

interface Props {
  open: boolean;
  rows: CatalogRow[];
  onClose: () => void;
  onOpenWorkbench: (row: CatalogRow) => void;
  onAddCompare: (row: CatalogRow) => void;
}

export const CommandPalette: React.FC<Props> = ({ open, rows, onClose, onOpenWorkbench, onAddCompare }) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows.filter((r) => r.inf?.runnable).slice(0, 14);
    return rows
      .filter((r) =>
        `${r.model} ${r.cat} ${r.mod} ${r.sub} ${r.link_txt} ${r.arch?.family || ""}`.toLowerCase().includes(q),
      )
      .slice(0, 18);
  }, [query, rows]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <span className="text-sm text-[var(--muted)]">🔍</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="모델명, 아키텍처, 도메인(OCR/GUI/3D/MoE), HF 리포 즉시 검색... (ESC 닫기)"
            className="w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
          />
          <kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">ESC</kbd>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-[var(--border)]">
          {hits.length === 0 ? (
            <div className="p-6 text-center text-sm text-[var(--muted)]">일치하는 항목이 없습니다.</div>
          ) : (
            hits.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 hover:bg-[var(--surface2)]">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-sm">{r.model}</span>
                    <ModBadge mod={r.mod} />
                    <span className="text-xs text-[var(--muted)]">{r.cat}</span>
                  </div>
                  <div className="truncate text-xs text-[var(--muted)]">
                    {r.sub} · 원본 {fmtGB(r.orig_gb)} GB · {r.link_txt}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {r.inf?.runnable && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenWorkbench(r);
                          onClose();
                        }}
                        className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--on-accent)] hover:opacity-90"
                      >
                        🔬 워크벤치
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onAddCompare(r);
                          onClose();
                        }}
                        className="rounded-lg border border-[var(--border)] px-2 py-1 text-xs font-semibold hover:bg-[var(--surface)]"
                      >
                        + VS 비교
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
