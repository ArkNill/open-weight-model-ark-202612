import React from "react";
import { tGateTag, tMod, tPgrp } from "@core/i18n";
import type { Locale, Modality, PrecisionGroup } from "@core/types";
import { useLocale } from "../i18n";

const PREC_EN_REPLACEMENTS: ReadonlyArray<readonly [string, string]> = [
  ["공식 원본 기준", "Official Ref"],
  ["공식 원본 합산", "Official Combined"],
  ["공식 원본", "Official"],
  ["공식 배포", "Official Release"],
  ["원본 체크포인트", "Original Checkpoint"],
  ["원본 BF16 미공개", "BF16 Unreleased"],
  ["BF16 미공개", "BF16 Unreleased"],
  ["원본 미공개", "Weights Unreleased"],
  ["복합 레포", "Compound Repo"],
  ["단일 선별 필요", "Select Single Variant"],
  ["크기별 선별", "Select by Size"],
  ["판본 선별", "Select Variant"],
  ["핵심 3종 풀셋", "Core 3-File Set"],
  ["단일 최신벌", "Latest Single Set"],
  ["단일 풀셋", "Single Full Set"],
  ["단일벌 추출", "Single Set Extracted"],
  ["단일벌", "Single Set"],
  ["멀티컴포넌트", "Multi-Component"],
  ["인코더 단독", "Encoder Only"],
  ["고유 델타", "Unique Delta"],
  ["Base 제외", "Excl. Base"],
  [".pt 제외", "Excl. .pt"],
  ["2종 합산", "2-Item Total"],
  ["2모드 전체", "Both Modes"],
  ["음성 임베딩 포함", "Incl. Voice Embeds"],
  ["최고 랭크", "Max Rank"],
  ["1.58비트 삼진", "1.58-bit Ternary"],
  ["삼진", "Ternary"],
  ["혼합정밀", "Mixed Prec"],
  ["데이터셋", "Dataset"],
  ["HF 실측", "HF Measured"],
  ["실측", "Measured"],
  ["원본", "Original"],
];

function formatPrecLabel(prec: string, grp: PrecisionGroup, locale: Locale): string {
  if (locale === "ko") return prec;
  let out = prec;
  for (const [koTerm, enTerm] of PREC_EN_REPLACEMENTS) {
    if (out.includes(koTerm)) {
      out = out.replaceAll(koTerm, enTerm);
    }
  }
  return out || tPgrp(grp, locale);
}

export const ModBadge: React.FC<{ mod: Modality }> = ({ mod }) => {
  const { locale } = useLocale();
  const cls =
    mod === "텍스트"
      ? "b-text"
      : mod === "멀티모달"
        ? "b-mm"
        : mod === "음성"
          ? "b-audio"
          : mod === "3D/비전"
            ? "b-3d"
            : mod === "과학/바이오"
              ? "b-sci"
              : "b-img";
  return <span className={`badge ${cls}`}>{tMod(mod, locale)}</span>;
};

export const PrecBadge: React.FC<{ prec: string; grp: PrecisionGroup; wrap?: boolean }> = ({
  prec,
  grp,
  wrap = false,
}) => {
  const { locale } = useLocale();
  const cls =
    grp === "bf16"
      ? "b-bf16"
      : grp === "native"
        ? "b-nat"
        : grp === "unreleased" || grp === "compound"
          ? "b-priv"
          : "b-data";
  const label = formatPrecLabel(prec, grp, locale);
  const groupLabel = tPgrp(grp, locale);
  return (
    <span className={`badge ${cls}${wrap ? " badge-wrap" : ""}`} title={groupLabel}>
      {label}
    </span>
  );
};

export const GateBadge: React.FC<{ lic: string }> = ({ lic }) => {
  const { locale } = useLocale();
  const tags = tGateTag(lic, locale);
  if (!tags.gate) return null;
  return (
    <span className="badge b-warn" title={lic}>
      🔒 {tags.gate}
    </span>
  );
};
