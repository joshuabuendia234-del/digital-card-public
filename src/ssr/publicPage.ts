import { escapeHtml, isAllowedExternalUrl, isValidGoogleMapsUrl } from "../lib/security";
import { safeJsonParse } from "../lib/utils";

export interface PublicProfileData {
  profile: Record<string, unknown>;
  ownerLegalName: string;
  media: Array<Record<string, unknown>>;
  metrics: { visits: number; nfc_taps: number; vcard_downloads: number };
  ratingAvg: number;
  ratingCount: number;
  privacyNoticeText: string;
  courtesyUrl: string;
  canonicalUrl: string;
  fromNfc: boolean;
}

const VALID_THEMES = new Set(["corporativo", "minimalista", "creativo", "ejecutivo", "industrial"]);

export function renderPausedOrSuspendedPage(status: string, displayName: string, panelUrl: string): string {
  const title = status === "suspended" ? "Perfil Suspendido" : "Servicio En Pausa";
  const msg =
    status === "suspended"
      ? "Este perfil ha sido suspendido por el administrador de la plataforma."
      : "Este servicio se encuentra temporalmente En Pausa. Sus datos, fotos, código QR y enlace NFC permanecen intactos hasta su renovación.";
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(displayName)} — ${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/css/base.css">
</head>
<body class="status-page">
  <main class="credential-shell">
    <section class="client-name-hero">
      <h1 class="client-gold-name">${escapeHtml(displayName)}</h1>
    </section>
    <div class="module-card" style="text-align:center;">
      <h2>${escapeHtml(title)}</h2>
      <p style="margin:0.75rem 0;">${escapeHtml(msg)}</p>
      <a class="action-btn action-primary" href="${escapeHtml(panelUrl)}">Acceso para Titular</a>
    </div>
  </main>
</body>
</html>`;
}

/**
 * Renderizado SSR estrictamente Marca Blanca:
 * - Oculta por completo el nombre y logotipo de DIGITAL CARD.
 * - Encabezado del cliente SIEMPRE fijo en letras doradas (#D4AF37) sobre fondo negro (#000000) en los 5 temas.
 * - Cero botones de edición ni scripts administrativos en pantalla.
 * - Renderizado condicional total: cualquier sección vacía se omite sin huecos.
 * - Maquetación diferenciada: Credencial compacta (<=480px) para Virtual/NFC/Llavero vs Sitio Web completo (<=1160px) para Página Web.
 */
export function renderPublicProfileHtml(data: PublicProfileData): string {
  const p = data.profile;
  const isWeb = p.profile_type === "web";
  const theme = VALID_THEMES.has(String(p.theme || "")) ? String(p.theme) : "corporativo";
  const displayName = String(p.public_alias || data.ownerLegalName || "Perfil Profesional");
  const profession = String(p.profession_or_category || "");
  const tagline = String(p.tagline || "");
  const about = String(p.about_text || "");
  const address = String(p.address_text || "");
  const mapsUrl = isValidGoogleMapsUrl(String(p.maps_url || "")) ? String(p.maps_url) : "";
  const emailPublic = String(p.email_public || "");
  const phoneCC = String(p.phone_country_code || "52").replace(/\D/g, "");
  const phoneNum = String(p.phone_number || "").replace(/\D/g, "");
  const waCC = String(p.whatsapp_country_code || phoneCC || "52").replace(/\D/g, "");
  const waNum = String(p.whatsapp_number || phoneNum || "").replace(/\D/g, "");

  const secondaryPhones = safeJsonParse<Array<{ label?: string; number?: string }>>(
    String(p.secondary_phones_json || "[]"),
    []
  ).filter((sp) => sp && sp.number);
  const schedule = safeJsonParse<{ summary?: string; open_hour?: string; close_hour?: string }>(
    String(p.schedule_json || "{}"),
    {}
  );
  const costs = safeJsonParse<Array<{ title?: string; price?: string; description?: string }>>(
    String(p.costs_json || "[]"),
    []
  ).filter((c) => c && c.title);
  const promos = safeJsonParse<string[]>(String(p.promotions_json || "[]"), []).filter(Boolean);
  const faqs = safeJsonParse<Array<{ q?: string; a?: string }>>(String(p.faq_json || "[]"), []).filter(
    (f) => f && f.q && f.a
  );
  const socials = safeJsonParse<Record<string, string>>(String(p.socials_json || "{}"), {});
  const coverageStates = safeJsonParse<string[]>(String(p.coverage_states_json || "[]"), []);

  const gallery = data.media.filter((m) => m.media_type === "gallery" && m.r2_key);
  const facilities = isWeb ? data.media.filter((m) => m.media_type === "facilities" && m.r2_key) : [];
  const certifications = data.media.filter((m) => m.media_type === "certifications" && m.r2_key);
  const videos = data.media.filter((m) => m.media_type === "video" && m.external_url);

  const photoUrl = p.profile_photo_key ? `/media/${encodeURIComponent(String(p.profile_photo_key))}` : "";
  const logoUrl = p.logo_key ? `/media/${encodeURIComponent(String(p.logo_key))}` : "";
  const heroImgUrl = isWeb && p.hero_image_key ? `/media/${encodeURIComponent(String(p.hero_image_key))}` : "";
  const ogImage = heroImgUrl || photoUrl || logoUrl;
  const ogDesc = tagline || about.slice(0, 155) || profession || displayName;

  const waHref = waNum
    ? `https://wa.me/${waCC}${waNum}?text=${encodeURIComponent(`Hola ${displayName}`)}`
    : "";
  const telHref = phoneNum ? `tel:+${phoneCC}${phoneNum}` : "";

  // Redes sociales activas (solo las que tienen contenido)
  const socialDefs: Array<[string, string]> = [
    ["facebook", "Facebook"],
    ["tiktok", "TikTok"],
    ["youtube", "YouTube"],
    ["instagram", "Instagram"],
    ["x", "X"],
    ["linkedin", "LinkedIn"],
  ];
  const socialLinksHtml = [
    ...socialDefs
      .filter(([key]) => socials[key] && isAllowedExternalUrl(socials[key]))
      .map(
        ([key, label]) =>
          `<a class="social-pill" data-event="social" href="${escapeHtml(socials[key])}" target="_blank" rel="noopener">${escapeHtml(label)}</a>`
      ),
    waHref
      ? `<a class="social-pill social-wa" data-event="whatsapp" href="${escapeHtml(waHref)}" target="_blank" rel="noopener">WhatsApp</a>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const hasSchedule = Boolean(schedule.summary || (schedule.open_hour && schedule.close_hour));
  const hasLocation = Boolean(address || mapsUrl || p.state_name || coverageStates.length > 0);
  const reviewsEnabled = Number(p.reviews_enabled) === 1;

  // Navegación dinámica para Página Web (suprimiendo automáticamente toda sección vacía)
  const webNavItems: Array<[string, string]> = [["#inicio", "Inicio"]];
  if (about) webNavItems.push(["#quienes-somos", "Quiénes somos"]);
  if (gallery.length > 0 || videos.length > 0) webNavItems.push(["#galeria", "Galería"]);
  if (facilities.length > 0) webNavItems.push(["#instalaciones", "Nuestras instalaciones"]);
  if (costs.length > 0) webNavItems.push(["#costos", "Costos"]);
  if (promos.length > 0) webNavItems.push(["#promociones", "Promociones"]);
  if (hasSchedule) webNavItems.push(["#horario", "Horario"]);
  if (faqs.length > 0) webNavItems.push(["#faq", "FAQ"]);
  if (certifications.length > 0) webNavItems.push(["#certificaciones", "Logros y Certificaciones"]);
  webNavItems.push(["#contacto", "Contacto"]);
  if (reviewsEnabled) webNavItems.push(["#opiniones", "Opiniones"]);
  webNavItems.push(["#denuncias", "Denuncias"]);

  const webNavbarHtml = isWeb
    ? `<header class="web-navbar">
        <div class="web-nav-inner">
          <a class="web-nav-brand" href="#inicio">${escapeHtml(displayName)}</a>
          <button id="btn-mobile-menu" class="hamburger-btn" type="button" aria-label="Abrir menú">☰</button>
          <nav id="web-nav-links" class="web-nav-links">
            ${webNavItems.map(([href, label]) => `<a href="${href}">${escapeHtml(label)}</a>`).join("")}
          </nav>
        </div>
      </header>`
    : "";

  const heroCtaUrl = isAllowedExternalUrl(String(p.hero_cta_url || "")) ? String(p.hero_cta_url) : waHref;
  const webHeroHtml =
    isWeb && (heroImgUrl || tagline || p.hero_cta_text)
      ? `<section class="web-hero">
          ${heroImgUrl ? `<img class="web-hero-img" src="${escapeHtml(heroImgUrl)}" alt="Portada ${escapeHtml(displayName)}">` : ""}
          <div class="web-hero-overlay">
            ${tagline ? `<p class="web-hero-tagline">${escapeHtml(tagline)}</p>` : ""}
            ${heroCtaUrl ? `<a class="action-btn action-primary" data-event="whatsapp" href="${escapeHtml(heroCtaUrl)}" target="_blank" rel="noopener">${escapeHtml(p.hero_cta_text || "Contactar ahora")}</a>` : ""}
          </div>
        </section>`
      : "";

  // Encabezado del cliente SIEMPRE fijo en letras doradas sobre fondo negro en los 5 temas
  const headerStarsHtml = reviewsEnabled
    ? `<div class="header-stars">★ ${data.ratingAvg.toFixed(1)} <span>(${data.ratingCount} opiniones)</span></div>`
    : "";

  const identityHeaderHtml = `<section id="inicio" class="client-name-hero">
      <div class="client-hero-flex">
        ${photoUrl ? `<img class="avatar-img" src="${escapeHtml(photoUrl)}" alt="${escapeHtml(displayName)}">` : ""}
        <div class="client-hero-text">
          ${profession ? `<div class="client-profession">${escapeHtml(profession)}</div>` : ""}
          <h1 class="client-gold-name">${escapeHtml(displayName)}</h1>
          ${!isWeb && tagline ? `<p class="client-tagline">${escapeHtml(tagline)}</p>` : ""}
          ${headerStarsHtml}
        </div>
        ${logoUrl ? `<img class="client-logo-img" src="${escapeHtml(logoUrl)}" alt="Logotipo ${escapeHtml(displayName)}">` : ""}
      </div>
    </section>`;

  // Botones de acción rápida (Contacto E.164, WhatsApp, vCard, Compartir, Copiar)
  const quickActionsHtml = `<section id="contacto" class="module-card actions-bar">
      ${telHref ? `<a class="action-btn" data-event="call" href="${escapeHtml(telHref)}">Llamar</a>` : ""}
      ${waHref ? `<a class="action-btn action-wa" data-event="whatsapp" href="${escapeHtml(waHref)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      <a class="action-btn action-primary" href="/api/public/profile/${encodeURIComponent(String(p.slug))}/vcard">Guardar Contacto (.vcf)</a>
      <button id="btn-share-wa" class="action-btn" type="button">Compartir</button>
      <button id="btn-copy-link" class="action-btn" type="button">Copiar enlace</button>
      ${secondaryPhones
        .map(
          (sp) =>
            `<a class="action-btn" data-event="call" href="tel:+${escapeHtml(String(sp.number).replace(/\D/g, ""))}">${escapeHtml(sp.label || "Teléfono")}: ${escapeHtml(sp.number)}</a>`
        )
        .join("")}
      ${emailPublic ? `<a class="action-btn" href="mailto:${escapeHtml(emailPublic)}">${escapeHtml(emailPublic)}</a>` : ""}
    </section>`;

  // Módulos condicionales (se omiten totalmente si están vacíos)
  const aboutHtml = about
    ? `<section id="quienes-somos" class="module-card" data-card-tab="info">
        <h2>Quiénes somos</h2>
        <p class="pre-text">${escapeHtml(about)}</p>
      </section>`
    : "";

  const scheduleHtml = hasSchedule
    ? `<section id="horario" class="module-card" data-card-tab="info">
        <div class="row-between">
          <h2>Horario</h2>
          <span id="live-open-badge" class="open-badge" data-open="${escapeHtml(schedule.open_hour || "")}" data-close="${escapeHtml(schedule.close_hour || "")}">Consultando...</span>
        </div>
        ${schedule.summary ? `<p>${escapeHtml(schedule.summary)}</p>` : ""}
      </section>`
    : "";

  const locationHtml = hasLocation
    ? `<section id="ubicacion" class="module-card" data-card-tab="info">
        <h2>Ubicación y Cobertura</h2>
        ${address ? `<p>${escapeHtml(address)}</p>` : ""}
        ${p.state_name || p.municipality_name ? `<p class="muted-line">${escapeHtml([p.municipality_name, p.state_name].filter(Boolean).join(", "))}</p>` : ""}
        ${coverageStates.length > 0 ? `<p class="muted-line">Cobertura en: ${escapeHtml(coverageStates.join(", "))}</p>` : ""}
        ${mapsUrl ? `<a class="action-btn" style="margin-top:0.6rem;" data-event="maps" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener">Abrir en Google Maps</a>` : ""}
      </section>`
    : "";

  const costsHtml =
    costs.length > 0
      ? `<section id="costos" class="module-card" data-card-tab="servicios">
          <h2>Costos y Servicios</h2>
          <div class="${isWeb ? "grid-3" : "stack-list"}">
            ${costs
              .map(
                (c) => `<article class="service-item">
                  <div class="row-between"><strong>${escapeHtml(c.title)}</strong>${c.price ? `<span class="price-pill">${escapeHtml(c.price)}</span>` : ""}</div>
                  ${c.description ? `<p class="muted-line">${escapeHtml(c.description)}</p>` : ""}
                </article>`
              )
              .join("")}
          </div>
        </section>`
      : "";

  const promosHtml =
    promos.length > 0
      ? `<section id="promociones" class="module-card" data-card-tab="servicios">
          <h2>Promociones</h2>
          <ul class="promo-list">${promos.map((pr) => `<li>${escapeHtml(pr)}</li>`).join("")}</ul>
        </section>`
      : "";

  const galleryHtml =
    gallery.length > 0 || videos.length > 0
      ? `<section id="galeria" class="module-card" data-card-tab="galeria">
          <h2>Galería</h2>
          ${
            gallery.length > 0
              ? `<div class="${isWeb ? "gallery-grid-web" : "gallery-grid-card"}">
                  ${gallery
                    .map(
                      (g) =>
                        `<figure class="gallery-fig"><img loading="lazy" src="/media/${encodeURIComponent(String(g.r2_key))}" alt="${escapeHtml(g.caption || displayName)}">${g.caption ? `<figcaption>${escapeHtml(g.caption)}</figcaption>` : ""}</figure>`
                    )
                    .join("")}
                </div>`
              : ""
          }
          ${
            videos.length > 0
              ? `<div class="video-grid">
                  ${videos
                    .map(
                      (v) =>
                        `<div class="video-wrap"><iframe src="${escapeHtml(v.external_url)}" title="${escapeHtml(v.caption || "Video")}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>`
                    )
                    .join("")}
                </div>`
              : ""
          }
        </section>`
      : "";

  const facilitiesHtml =
    facilities.length > 0
      ? `<section id="instalaciones" class="module-card">
          <h2>Nuestras instalaciones</h2>
          <div class="gallery-grid-web">
            ${facilities
              .map(
                (f) =>
                  `<figure class="gallery-fig"><img loading="lazy" src="/media/${encodeURIComponent(String(f.r2_key))}" alt="${escapeHtml(f.caption || "Instalaciones")}">${f.caption ? `<figcaption>${escapeHtml(f.caption)}</figcaption>` : ""}</figure>`
              )
              .join("")}
          </div>
        </section>`
      : "";

  const certsHtml =
    certifications.length > 0
      ? `<section id="certificaciones" class="module-card" data-card-tab="certificaciones">
          <h2>Logros y Certificaciones</h2>
          <div class="${isWeb ? "gallery-grid-web" : "gallery-grid-card"}">
            ${certifications
              .map(
                (c) =>
                  `<figure class="gallery-fig"><img loading="lazy" src="/media/${encodeURIComponent(String(c.r2_key))}" alt="${escapeHtml(c.caption || "Certificación")}">${c.caption ? `<figcaption>${escapeHtml(c.caption)}</figcaption>` : ""}</figure>`
              )
              .join("")}
          </div>
        </section>`
      : "";

  const faqHtml =
    isWeb && faqs.length > 0
      ? `<section id="faq" class="module-card">
          <h2>Preguntas Frecuentes</h2>
          <div class="faq-accordion">
            ${faqs
              .map(
                (f) => `<details class="faq-item"><summary>${escapeHtml(f.q)}</summary><p>${escapeHtml(f.a)}</p></details>`
              )
              .join("")}
          </div>
        </section>`
      : "";

  const socialsSectionHtml = socialLinksHtml
    ? `<section class="module-card">
        <h2>Redes Sociales</h2>
        <div class="socials-row">${socialLinksHtml}</div>
      </section>`
    : "";

  // Sistema de Doble Votación (1× libre vs 2× NIP de servicio contratado "Cliente con NIP")
  const reviewsHtml = reviewsEnabled
    ? `<section id="opiniones" class="module-card">
        <div class="row-between">
          <h2>Opiniones y Estrellas</h2>
          <strong id="reviews-summary-badge">★ ${data.ratingAvg.toFixed(1)} (${data.ratingCount})</strong>
        </div>
        <div class="vote-mode-tabs">
          <button id="mode-free-btn" class="vote-tab active" type="button">Votar libremente (1×)</button>
          <button id="mode-nip-btn" class="vote-tab" type="button">Votar con NIP de servicio contratado (2×)</button>
        </div>
        <form id="review-form" class="public-form">
          <input id="review-mode-input" type="hidden" value="free">
          <input id="review-author" type="text" required maxlength="80" placeholder="Tu nombre">
          <select id="review-rating" required>
            <option value="5">★★★★★ (5 estrellas)</option>
            <option value="4">★★★★☆ (4 estrellas)</option>
            <option value="3">★★★☆☆ (3 estrellas)</option>
            <option value="2">★★☆☆☆ (2 estrellas)</option>
            <option value="1">★☆☆☆☆ (1 estrella)</option>
          </select>
          <input id="review-nip" type="text" placeholder="Código NIP de servicio contratado (ej. SRV-AB12CD)" hidden>
          <textarea id="review-comment" rows="3" maxlength="600" placeholder="Comparte tu experiencia..."></textarea>
          <button class="action-btn action-primary" type="submit">Enviar calificación</button>
        </form>
        <div id="reviews-list" class="reviews-list"></div>
      </section>`
    : "";

  // Buzón de Quejas y Denuncias (no editable por el cliente)
  const complaintsHtml = `<section id="denuncias" class="module-card">
      <h2>Buzón de Quejas y Denuncias</h2>
      <p class="muted-line">Si detectas contenido ilícito, engañoso o suplantación de identidad, repórtalo de forma anónima (1 reporte por dispositivo).</p>
      <form id="complaint-form" class="public-form">
        <select id="complaint-reason" required>
          <option value="Información engañosa o falsa">Información engañosa o falsa</option>
          <option value="Suplantación de identidad">Suplantación de identidad</option>
          <option value="Contenido ilícito o prohibido">Contenido ilícito o prohibido</option>
          <option value="Fraude o extorsión">Fraude o extorsión</option>
          <option value="Otro motivo grave">Otro motivo grave</option>
        </select>
        <textarea id="complaint-details" rows="2" required minlength="10" maxlength="1000" placeholder="Describe brevemente los hechos..."></textarea>
        <button class="action-btn" type="submit">Enviar Reporte</button>
      </form>
    </section>`;

  // Pestañas compactas solo en vista Credencial (Virtual / NFC / Llavero) cuando existen módulos
  const cardTabsHtml = !isWeb
    ? `<nav id="card-compact-tabs" class="card-tabs" aria-label="Secciones de la tarjeta">
        <button class="card-tab active" data-target="all" type="button">Todo</button>
        ${about || hasSchedule || hasLocation ? `<button class="card-tab" data-target="info" type="button">Info</button>` : ""}
        ${costs.length > 0 || promos.length > 0 ? `<button class="card-tab" data-target="servicios" type="button">Servicios</button>` : ""}
        ${gallery.length > 0 || videos.length > 0 ? `<button class="card-tab" data-target="galeria" type="button">Galería</button>` : ""}
        ${certifications.length > 0 ? `<button class="card-tab" data-target="certificaciones" type="button">Logros</button>` : ""}
      </nav>`
    : "";

  const totalVisits = data.metrics.visits + data.metrics.nfc_taps;
  const counterHtml =
    Number(p.show_visit_counter) === 1
      ? `<div class="visit-counter">Visitas totales: <strong>${totalVisits}</strong> (Toques NFC: ${data.metrics.nfc_taps})</div>`
      : "";

  const floatingWaHtml =
    Number(p.show_floating_whatsapp) !== 0 && waHref
      ? `<a class="floating-wa" data-event="whatsapp" href="${escapeHtml(waHref)}" target="_blank" rel="noopener" aria-label="WhatsApp">WhatsApp</a>`
      : "";

  // Footer Marca Blanca (sin logotipo ni encabezado de DIGITAL CARD, con CTA cortesía 2x1 y modal Aviso de Privacidad LFPDPPP)
  const footerHtml = `<footer class="public-footer">
      ${counterHtml}
      <div class="footer-actions">
        <a class="action-btn action-gold-cta" href="${escapeHtml(data.courtesyUrl)}">¿Quieres tu Paquete Integral 2x1 gratuito?</a>
        <button id="btn-open-privacy" class="action-btn" type="button">Aviso de Privacidad (LFPDPPP)</button>
      </div>
    </footer>`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(displayName)}${profession ? ` — ${escapeHtml(profession)}` : ""}</title>
  <meta name="description" content="${escapeHtml(ogDesc)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(displayName)}">
  <meta property="og:description" content="${escapeHtml(ogDesc)}">
  <meta property="og:url" content="${escapeHtml(data.canonicalUrl)}">
  ${ogImage ? `<meta property="og:image" content="${escapeHtml(new URL(ogImage, data.canonicalUrl).toString())}">` : ""}
  <meta name="twitter:card" content="summary_large_image">
  <link rel="stylesheet" href="/css/base.css">
  <link rel="stylesheet" href="/css/themes/${escapeHtml(theme)}.css">
</head>
<body class="${isWeb ? "layout-web" : "layout-card"} theme-${escapeHtml(theme)}"
      data-profile-id="${escapeHtml(p.id)}"
      data-display-name="${escapeHtml(displayName)}"
      data-canonical-url="${escapeHtml(data.canonicalUrl)}"
      data-reviews-enabled="${reviewsEnabled ? "1" : "0"}">
  ${webNavbarHtml}
  <main class="${isWeb ? "web-shell" : "credential-shell"}">
    ${identityHeaderHtml}
    ${webHeroHtml}
    ${quickActionsHtml}
    ${cardTabsHtml}
    ${aboutHtml}
    ${scheduleHtml}
    ${costsHtml}
    ${promosHtml}
    ${galleryHtml}
    ${facilitiesHtml}
    ${certsHtml}
    ${faqHtml}
    ${locationHtml}
    ${socialsSectionHtml}
    ${reviewsHtml}
    ${complaintsHtml}
    ${footerHtml}
  </main>

  ${floatingWaHtml}

  <div id="privacy-modal" class="modal-backdrop" hidden>
    <div class="modal-card">
      <div class="row-between">
        <h3>Aviso de Privacidad (LFPDPPP — México)</h3>
        <button id="btn-close-privacy" class="action-btn" type="button">Cerrar ×</button>
      </div>
      <p style="margin-top:0.75rem;">${escapeHtml(data.privacyNoticeText)}</p>
    </div>
  </div>

  <div id="toast" class="toast" hidden></div>

  <script src="/js/public.js"></script>
</body>
</html>`;
}
