import "@core/zod";
import React from "react";
import ReactDOM from "react-dom/client";
import { AppErrorBoundary } from "@components/AppErrorBoundary";
import { LocaleProvider } from "./i18n";
import { App } from "./App";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary appName="Open-Weight Model Ark">
      <LocaleProvider>
        <App />
      </LocaleProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);
