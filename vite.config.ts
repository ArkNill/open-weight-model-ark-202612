import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

function normTrailingSlash(p: string): string {
  const s = p.trim();
  if (!s) return "/";
  return s.endsWith("/") ? s : `${s}/`;
}

const ARK_BASE = normTrailingSlash(process.env.VITE_BASE_PATH ?? "/open-weight-model-ark-202612/");
const ARK_ATLAS_PATH = normTrailingSlash(process.env.VITE_ATLAS_PATH ?? `${ARK_BASE}atlas/`);
const ARK_XRAY_PATH = normTrailingSlash(process.env.VITE_XRAY_PATH ?? `${ARK_BASE}xray/`);
const ARK_SITE_ORIGIN = (process.env.VITE_SITE_ORIGIN ?? "https://arknill.github.io").trim().replace(/\/+$/, "");

const PROD_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; font-src \'self\'; connect-src \'self\'; base-uri \'none\'; form-action \'none\'; object-src \'none\'" />';

// Strip Zod v4's `allowsEval` runtime probe (`navigator.userAgent` + `new Function("")`)
// at bundle time so Strict CSP builds emit zero UA probing and zero eval probe code.
// Runtime `z.config({ jitless: true })` in `src/core/zod.ts` also enforces jitless mode everywhere.
const ZOD_ALLOWS_EVAL_RE =
  /export const allowsEval = \/\*\s*@__PURE__\s*\*\/\s*cached\(\(\) => \{[\s\S]*?catch\s*\([^)]*\)\s*\{\s*return false;\s*\}\s*\}\);/;

function arkZodJitlessPlugin(): Plugin {
  return {
    name: "ark-zod-jitless-dead-code",
    enforce: "pre",
    transform(code, id) {
      const normalizedId = id.split("?", 1)[0].replaceAll("\\", "/");
      if (!normalizedId.endsWith("/node_modules/zod/v4/core/util.js")) {
        return null;
      }
      if (!ZOD_ALLOWS_EVAL_RE.test(code)) {
        throw new Error(
          "[ark-zod-jitless] Unexpected zod/v4/core/util.js allowsEval layout; update plugin pattern before building.",
        );
      }
      const next = code.replace(
        ZOD_ALLOWS_EVAL_RE,
        "export const allowsEval = /* @__PURE__*/ cached(() => false);",
      );
      if (/\buserAgent\b/.test(next)) {
        throw new Error(
          "[ark-zod-jitless] Residual userAgent reference found in zod/v4/core/util.js after transform.",
        );
      }
      return { code: next, map: null };
    },
  };
}

function arkHtmlMetaPlugin(): Plugin {
  return {
    name: "ark-html-meta",
    transformIndexHtml(html, ctx) {
      const cspMeta = ctx.server ? "" : PROD_CSP_META;
      return html
        .replaceAll("__ARK_CSP_META__", cspMeta)
        .replaceAll("__ARK_ABS_BASE__", `${ARK_SITE_ORIGIN}${ARK_BASE}`)
        .replaceAll("__ARK_ABS_ATLAS__", `${ARK_SITE_ORIGIN}${ARK_ATLAS_PATH}`)
        .replaceAll("__ARK_ABS_XRAY__", `${ARK_SITE_ORIGIN}${ARK_XRAY_PATH}`)
        .replaceAll("__ARK_ATLAS_PATH__", ARK_ATLAS_PATH)
        .replaceAll("__ARK_XRAY_PATH__", ARK_XRAY_PATH)
        .replaceAll("__ARK_BASE__", ARK_BASE);
    },
  };
}

export default defineConfig({
  // GitHub Pages project URL base (override with VITE_BASE_PATH="/ark/" for portal builds)
  base: ARK_BASE,
  plugins: [arkZodJitlessPlugin(), react(), tailwindcss(), arkHtmlMetaPlugin()],
  resolve: {
    alias: {
      "@core": path.resolve(__dirname, "src/core"),
      "@components": path.resolve(__dirname, "src/components"),
      "@views": path.resolve(__dirname, "src/views"),
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        atlas: path.resolve(__dirname, "atlas/index.html"),
        xray: path.resolve(__dirname, "xray/index.html"),
      },
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom", "react-dom/client"],
          "table-vendor": ["@tanstack/react-table"],
          "zod-vendor": ["zod"],
        },
      },
    },
  },
});
