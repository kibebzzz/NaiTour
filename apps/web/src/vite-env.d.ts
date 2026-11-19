/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MAP_TILE_URL?: string;
  readonly VITE_MAP_TILE_ATTRIBUTION_TEXT?: string;
  readonly VITE_MAP_TILE_ATTRIBUTION_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
