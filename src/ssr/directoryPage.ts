import { escapeHtml } from "../lib/security";

export interface DirectoryBanner {
  image_url: string | null;
  target_url: string;
}

export function renderDirectoryHtml(params: {
  panelUrl: string;
  headerBanner: DirectoryBanner;
  footerBanner: DirectoryBanner;
  privacyNoticeText: string;
}): string {
  const renderBanner = (b: DirectoryBanner) =>
    b.image_url
      ? `<a class="ad-banner-slot" href="${escapeHtml(b.target_url)}" target="_blank" rel="noopener"><img src="${escapeHtml(b.image_url)}" alt="Banner publicitario 800×200"></a>`
      : `<a class="ad-banner-slot ad-banner-fallback" href="${escapeHtml(params.panelUrl)}"><span>DIGITAL CARD — Espacios Publicitarios 800×200</span></a>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Directorio Público — DIGITAL CARD</title>
  <link rel="stylesheet" href="/css/base.css">
</head>
<body class="directory-body">
  <header class="dir-header">
    <div class="dir-header-inner">
      <span class="client-gold-name" style="font-size:clamp(1.2rem,2.4vw,1.8rem);">DIGITAL CARD</span>
      <a class="action-btn action-gold-cta" href="${escapeHtml(params.panelUrl)}">Crear mi Tarjeta o Página Web</a>
    </div>
  </header>

  <main class="web-shell">
    ${renderBanner(params.headerBanner)}

    <section class="module-card">
      <h1>Directorio Público de Profesionistas, Negocios y Artistas</h1>
      <p class="muted-line">Ordenado por calificación ponderada de estrellas (votos 1× y 2× Cliente con NIP) y total de opiniones.</p>
      <form id="dir-filter-form" class="dir-filters">
        <input id="dir-q" type="search" placeholder="Buscar nombre, oficio, servicio o ciudad...">
        <select id="dir-category">
          <option value="">Todas las categorías</option>
          <option value="Artístico y Eventos">Artístico y Eventos</option>
          <option value="Profesionistas y Oficios">Profesionistas y Oficios</option>
          <option value="Otro">Otro</option>
        </select>
        <select id="dir-state">
          <option value="">Todos los estados</option>
        </select>
        <input id="dir-municipality" type="text" placeholder="Municipio / Ciudad">
        <button class="action-btn action-primary" type="submit">Filtrar</button>
      </form>
    </section>

    <section id="dir-results" class="dir-grid"></section>

    ${renderBanner(params.footerBanner)}

    <footer class="public-footer">
      <button id="btn-open-privacy" class="action-btn" type="button">Aviso de Privacidad (LFPDPPP)</button>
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
