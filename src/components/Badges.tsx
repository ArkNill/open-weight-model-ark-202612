import React from "react";
import type { Modality, PrecisionGroup } from "@core/types";

export const ModBadge: React.FC<{ mod: Modality }> = ({ mod }) => {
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
  return <span className={`badge ${cls}`}>{mod}</span>;
};

export const PrecBadge: React.FC<{ prec: string; grp: PrecisionGroup; wrap?: boolean }> = ({ prec, grp, wrap = false }) => {
  const cls =
    grp === "bf16"
      ? "b-bf16"
      : grp === "native"
        ? "b-nat"
        : grp === "unreleased" || grp === "compound"
          ? "b-priv"
          : "b-data";
  return <span className={`badge ${cls}${wrap ? " badge-wrap" : ""}`}>{prec}</span>;
};
