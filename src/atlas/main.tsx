import "@core/zod";
import React from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import { AppErrorBoundary } from "@components/AppErrorBoundary";
import { LocaleProvider } from "../i18n";
import { AtlasApp } from "./AtlasApp";

const ATLAS_DOC_TITLES = {
  ko: "2026-12 오픈웨이트 AI 아키텍처 · 논문 도감 — 모델 방주",
  en: "2026-12 Open-Weight Architecture & Papers Atlas — Model Ark",
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary appName="Architecture & Papers Atlas">
      <LocaleProvider docTitleOverride={ATLAS_DOC_TITLES}>
        <AtlasApp />
      </LocaleProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);
