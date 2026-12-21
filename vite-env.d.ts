/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WHATSAPP_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
