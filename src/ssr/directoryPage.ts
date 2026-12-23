import { escapeHtml } from "../lib/security";

export function renderDirectoryHtml(params: {
  panelUrl: string;
  privacyNoticeText: string;
}): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Directorio Público — DIGITAL CARD</title>
  <link rel="stylesheet" href="/css/base.css">
</head>
<body class="directory-body" data-panel-url="${escapeHtml(params.panelUrl)}">
  <!-- Barra de navegación superior principal: Tarjeta Digital, 2x1, Página Web y Directorio -->
  <header class="dir-header">
    <div class="dir-header-inner">
      <span class="client-gold-name" style="font-size:clamp(1.2rem,2.4vw,1.8rem);">DIGITAL CARD</span>
      <nav class="dir-top-nav" aria-label="Navegación principal">
        <a class="action-btn" href="${escapeHtml(params.panelUrl)}/#plan-virtual">Tarjeta Digital</a>
        <a class="action-btn" href="${escapeHtml(params.panelUrl)}/#plan-2x1">2x1</a>
        <a class="action-btn" href="${escapeHtml(params.panelUrl)}/#plan-web">Página Web</a>
        <a class="action-btn action-gold-cta" href="/directorio" aria-current="page">Directorio</a>
      </nav>
    </div>
  </header>

  <main class="web-shell">
    <!-- Banner publicitario dinámico por categoría (800×200 px; se colapsa sin hueco si modo_respaldo = 'oculto') -->
    <div id="dir-banner-wrap" hidden></div>

    <!-- Barra superior de búsqueda, 3 pestañas principales y filtros dinámicos -->
    <section class="module-card">
      <div class="row-between">
        <div>
          <h1 style="font-size:clamp(1.2rem,2.4vw,1.7rem); color:#f8e28c;">Directorio Público</h1>
          <p class="muted-line">Encuentra talento, profesionistas, oficios y servicios activos cerca de ti.</p>
        </div>
        <button id="btn-clear-filters" class="action-btn" type="button">Limpiar filtros</button>
      </div>

      <!-- 3 Pestañas Principales -->
      <div class="dir-tabs" role="tablist" style="margin-top:0.9rem;">
        <button class="dir-tab active" data-cat="Música y Entretenimiento" type="button">Música y Entretenimiento</button>
        <button class="dir-tab" data-cat="Profesionistas y Oficios" type="button">Profesionistas y Oficios</button>
        <button class="dir-tab" data-cat="Otro" type="button">Otro</button>
      </div>

      <!-- Filtros rápidos independientes (Música / Entretenimiento o Profesionistas / Oficios) -->
      <div id="dir-quick-filters" class="dir-quick-row"></div>

      <!-- Buscador y selectores en cascada (Estado -> Municipio sin colonia -> Especialidad/Oficio DISTINCT) -->
      <form id="dir-filter-form" class="dir-filters">
        <input id="dir-q" type="search" placeholder="Buscar por nombre comercial, especialidad o descripción...">
        <select id="dir-estado" aria-label="Estado">
          <option value="">1. Todos los estados</option>
        </select>
        <select id="dir-municipio" aria-label="Municipio">
          <option value="">2. Todos los municipios</option>
        </select>
        <select id="dir-especialidad" aria-label="Especialidad u oficio" hidden>
          <option value="">Especialidad / Oficio</option>
        </select>
        <button class="action-btn action-gold-cta" type="submit">Buscar</button>
      </form>
      <small id="dir-cascade-hint" class="muted-line" style="display:block; margin-top:0.5rem;" hidden></small>
    </section>

    <!-- Estado de carga y resultados principales -->
    <div id="dir-loading" class="muted-line" style="text-align:center;" hidden>Cargando directorio...</div>
    <section id="dir-results" class="dir-grid"></section>

    <!-- Bloque SIEMPRE renderizado debajo cuando se filtra por Estado y Municipio: Sugerencias de Municipios Cercanos -->
    <section id="dir-nearby-section" class="module-card" hidden>
      <h2 id="dir-nearby-title" style="color:#f8e28c;">Sugerencias de Municipios Cercanos</h2>
      <p class="muted-line" style="margin-bottom:0.85rem;">Otros proveedores activos de esta misma categoría en municipios cercanos del mismo Estado.</p>
      <div id="dir-nearby-grid" class="dir-grid"></div>
    </section>

    <footer class="public-footer">
      <div class="footer-actions">
        <a class="action-btn action-gold-cta" href="${escapeHtml(params.panelUrl)}/cortesia/CORTESIA-2X1-MES">Prueba Gratuita 40 Días sin Costo</a>
        <button id="btn-open-privacy" class="action-btn" type="button">Aviso de Privacidad (LFPDPPP)</button>
      </div>
    </footer>
  </main>

  <div id="privacy-modal" class="modal-backdrop" hidden>
    <div class="modal-card">
      <div class="row-between">
        <h3>Aviso de Privacidad (LFPDPPP — México)</h3>
        <button id="btn-close-privacy" class="action-btn" type="button">Cerrar ×</button>
      </div>
      <p style="margin-top:0.75rem;">${escapeHtml(params.privacyNoticeText)}</p>
    </div>
  </div>

  <script src="/js/directory.js"></script>
</body>
</html>`;
}
