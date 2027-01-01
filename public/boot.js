(function () {
  var r = document.documentElement;
  var cur = document.currentScript;
  var app = (cur && cur.getAttribute("data-app")) || "ark";
  var base = (cur && cur.getAttribute("data-base")) || "";
  if (!base && cur && cur.src) {
    try {
      base = new URL(".", cur.src).pathname;
    } catch (e) {
      base = "./";
    }
  }
  if (!base) base = "./";
  if (base.charAt(base.length - 1) !== "/") base += "/";

  var TITLES = {
    ark: {
      ko: "2026-12 오픈웨이트 AI 모델 방주 · 워크벤치 & PC 맞춤 추천 (464종)",
      en: "2026-12 Open-Weight AI Model Ark · Workbench & PC Matcher (464 Models)",
    },
    atlas: {
      ko: "2026-12 오픈웨이트 AI 아키텍처 · 논문 도감 — 모델 방주",
      en: "2026-12 Open-Weight Architecture & Papers Atlas — Model Ark",
    },
    xray: {
      ko: "2026-12 오픈웨이트 모델 레이어 · 전문가 해부도 (X-Ray) — 모델 방주",
      en: "2026-12 Open-Weight Model Layer & Expert X-Ray — Model Ark",
    },
  };
  var titlePair = TITLES[app] || TITLES.ark;
  var defaultWidth = app === "ark" ? "focused" : "auto";

  var qs = null;
  try {
    qs = new URLSearchParams(window.location.search);
  } catch (e) {
    qs = null;
  }

  try {
    var normLang = function (v) {
      if (!v) return "";
      var s = String(v).trim().toLowerCase();
      if (s === "en") return "en";
      if (s === "ko" || s === "kr") return "ko";
      return "";
    };
    var lang = normLang(qs ? qs.get("lang") : "");
    if (!lang) {
      try {
        lang = normLang(localStorage.getItem("open_weight_ark_lang_v1"));
      } catch (e) {
        /* ignore storage errors */
      }
    }
    if (!lang) lang = "ko";
    r.lang = lang;
    document.title = lang === "en" ? titlePair.en : titlePair.ko;
  } catch (e) {
    r.lang = "ko";
  }

  try {
    var qTheme = qs ? String(qs.get("theme") || "").trim().toLowerCase() : "";
    if (qTheme === "light" || qTheme === "dark") {
      r.dataset.theme = qTheme;
    } else {
      r.dataset.theme = localStorage.getItem("open_weight_ark_theme_v1") === "light" ? "light" : "dark";
    }
  } catch (e) {
    r.dataset.theme = "dark";
  }

  try {
    var raw = localStorage.getItem("open_weight_ark_display_v1");
    if (!raw) return;
    var p = JSON.parse(raw);
    if (!p || typeof p !== "object" || (p.v !== undefined && p.v !== 1)) return;
    var s = p.size === "base" || p.size === "lg" || p.size === "xl" ? p.size : "auto";
    var w = p.width === "focused" || p.width === "auto" || p.width === "wide" ? p.width : defaultWidth;
    var d = p.density === "compact" ? "compact" : "standard";
    var f = p.font === "pretendard" ? "pretendard" : "system";
    var mf = p.monoFont === "jetbrains" ? "jetbrains" : "system";
    r.dataset.fontScale = s;
    r.dataset.layoutWidth = w;
    r.dataset.density = d;
    r.dataset.fontFace = f;
    r.dataset.monoFont = mf;
    if (f === "pretendard" && !document.getElementById("ark-pretendard-css")) {
      var l = document.createElement("link");
      l.id = "ark-pretendard-css";
      l.rel = "stylesheet";
      l.href = base + "fonts/pretendard/1.3.9/pretendardvariable-dynamic-subset.css";
      document.head.appendChild(l);
    }
    if (mf === "jetbrains" && !document.getElementById("ark-jetbrains-mono-css")) {
      var ml = document.createElement("link");
      ml.id = "ark-jetbrains-mono-css";
      ml.rel = "stylesheet";
      ml.href = base + "fonts/jetbrains-mono/jetbrains-mono-variable.css";
      document.head.appendChild(ml);
    }
  } catch (e) {
    /* ignore storage or JSON errors */
  }
})();
