# DIGITAL CARD — Vista Pública SSR y Directorio Público (`digital-card-public`)

Repositorio independiente de **Vista Pública Marca Blanca y Directorio Público** (`digitalcard.waltermediastudio.com`) sobre Cloudflare Workers, D1 (`env.digital`) y R2 (`env.card`). **No contiene secretos OAuth ni panel administrativo.**

## Funcionalidades Incluidas
- **Rutas Limpias Perimetrales**:
  - `/{slug}` y `/{slug}?origen=nfc` (Tarjeta Virtual, Tarjeta NFC y Página Web / Mini Sitio Web).
  - `/llavero/{token}` y `/llavero/{token}?origen=nfc` (Si el llavero está `disponible`, redirige directo a la activación sin NIP en `panel.digitalcard.waltermediastudio.com`; si está `activado`, muestra la vista interactiva completa).
  - `/directorio` (Directorio Público con filtros por Categoría, Estado, Municipio y Cobertura, ordenado por estrellas ponderadas y total de opiniones).
  - `/media/*` (Entrega directa desde R2 `env.card` con `Cache-Control: immutable`).
- **Marca Blanca Total y Cero Botones de Edición**: Oculta completamente nombre/logo de DIGITAL CARD en perfiles de clientes y mantiene el encabezado del cliente fijo en **dorado `#D4AF37` sobre negro `#000000`** en los 5 temas compartidos (`corporativo`, `minimalista`, `creativo`, `ejecutivo`, `industrial`).
- **Lectura NFC Sin Fricción**: Registra `?origen=nfc` de forma separada en `profile_metrics.nfc_taps` y limpia inmediatamente la barra de direcciones vía `history.replaceState`.
- **Responsivo + Orientación Horizontal**: Flexbox, CSS Grid, tipografías `clamp()` y reglas `@media (orientation: landscape)`.
- **Doble Votación 1× / 2× (`Cliente con NIP`)**: Límite 1 voto por dispositivo (SHA-256), bloqueo anti-autocalificación del propietario y filtro léxico síncrono sin IA contra D1.
- **vCard `.vcf`, Open Graph dinámico, CTA Cortesía 2x1, Modal LFPDPPP y Buzón de Denuncias SHA-256**.

## Despliegue desde GitHub / Cloudflare
```bash
npm install
npm run deploy
```
