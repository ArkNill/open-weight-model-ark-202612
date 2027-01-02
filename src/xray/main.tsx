import "@core/zod";
import React from "react";
import ReactDOM from "react-dom/client";
import "../index.css";
import { AppErrorBoundary } from "@components/AppErrorBoundary";
import { LocaleProvider } from "../i18n";
import { XrayApp } from "./XrayApp";

const XRAY_DOC_TITLES = {
  ko: "2026-12 오픈웨이트 모델 레이어 · 전문가 해부도 (X-Ray) — 모델 방주",
  en: "2026-12 Open-Weight Model Layer & Expert X-Ray — Model Ark",
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary appName="Model Layer & Expert X-Ray">
      <LocaleProvider docTitleOverride={XRAY_DOC_TITLES}>
        <XrayApp />
      </LocaleProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);
