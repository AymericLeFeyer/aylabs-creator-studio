/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL de base de l'API. Vide en dev : Vite proxifie `/api`. */
  readonly VITE_API_URL?: string;
  /** Relais de brainstorming sur le Mac. Défaut : `http://127.0.0.1:4747`. */
  readonly VITE_BRAINSTORM_RELAY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
