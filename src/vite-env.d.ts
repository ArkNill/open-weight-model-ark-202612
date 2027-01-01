/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BASE_PATH?: string;
  readonly VITE_ATLAS_PATH?: string;
  readonly VITE_XRAY_PATH?: string;
  readonly VITE_PORTAL_ROOT?: string;
  readonly VITE_TIMELINE_PATH?: string;
  readonly VITE_WEIGHTDOCK_PATH?: string;
  readonly VITE_BLOG_URL?: string;
  readonly VITE_SITE_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
