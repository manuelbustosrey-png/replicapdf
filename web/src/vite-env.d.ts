/// <reference types="vite/client" />

declare const __APP_VERSION__: string

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string
  readonly VITE_GITHUB_REPO?: string
  readonly VITE_APK_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
