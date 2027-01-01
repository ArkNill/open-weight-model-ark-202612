import React from "react";

interface Props {
  appName?: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

/** Top-level crash boundary so malformed deep links or unexpected runtime errors render a safe recovery screen. */
export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Keep error details local; never transmit diagnostics externally.
  }

  private handleReset = (): void => {
    try {
      if (window.location.hash) {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/`);
      }
    } catch {
      /* ignore history restriction */
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;
    const isEn = typeof document !== "undefined" && document.documentElement.lang === "en";
    const label = this.props.appName || (isEn ? "Open-Weight Model Ark" : "오픈웨이트 모델 방주");
    return (
      <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-4 px-6 py-12 text-center">
        <h1 className="text-lg font-extrabold text-[var(--text)]">
          {isEn ? `${label} — Unexpected Display Error` : `${label} — 화면 렌더링 오류가 발생했습니다`}
        </h1>
        <p className="text-sm text-[var(--muted)]">
          {isEn
            ? "An invalid URL parameter or unexpected runtime error interrupted rendering. Resetting the view restores the default state safely."
            : "잘못된 URL 파라미터 또는 예기치 않은 런타임 오류로 화면 표시가 중단되었습니다. 초기 화면으로 안전하게 복구할 수 있습니다."}
        </p>
        <button
          type="button"
          onClick={this.handleReset}
          className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--on-accent)] hover:opacity-90"
        >
          {isEn ? "Reset & Reload" : "초기 화면으로 복구"}
        </button>
      </main>
    );
  }
}
