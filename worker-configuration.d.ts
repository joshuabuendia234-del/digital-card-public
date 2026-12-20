// Generado/sincronizado con wrangler.jsonc — ejecutar `npm run types` tras cambiar bindings.
// Este repositorio público NO requiere secretos OAuth ni panel administrativo.
interface Env {
  digital: D1Database;
  card: R2Bucket;
  ASSETS: Fetcher;
  PUBLIC_SITE_URL: string;
  CLIENT_PANEL_URL: string;
  DEFAULT_TIMEZONE: string;
  LEGAL_VERSION: string;
}
