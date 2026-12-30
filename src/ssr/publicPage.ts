import type {
  BankInfo,
  ConfigGlobal,
  CostItem,
  FaqItem,
  LinkItem,
  LogroItem,
  MultimediaJson,
  PerfilRow,
  PromotionItem,
  ResenaRow,
  SecondaryPhone,
  ThemeName,
  WeeklySchedule,
} from '../types';
import { escapeHtml, sanitizeExternalUrl } from '../lib/security';
import {
  buildWhatsAppUrl,
  evaluateScheduleStatus,
  formatE164,
  parseExternalVideoUrl,
  safeJsonParse,
  VALID_THEMES,
} from '../lib/utils';

const DAY_LABELS: Array<[keyof WeeklySchedule, string]> = [
  ['monday', 'Lunes'],
  ['tuesday', 'Martes'],
  ['wednesday', 'Miércoles'],
  ['thursday', 'Jueves'],
  ['friday', 'Viernes'],
  ['saturday', 'Sábado'],
  ['sunday', 'Domingo'],
];

function starsStr(avg: number): string {
  const n = Math.round(avg);
  return '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - n));
}

export function renderPublicProfileHtml(params: {
  perfil: PerfilRow;
  reviews: ResenaRow[];
  avgRating: number;
  totalReviews: number;
  origin: string;
  panelUrl: string;
  config: ConfigGlobal;
}): string {
  const { perfil, reviews, avgRating, totalReviews, origin, panelUrl, config } = params;
  const isWeb = perfil.producto === 'pagina_web';
  const safeTheme: ThemeName = VALID_THEMES.includes(perfil.tema) ? perfil.tema : 'corporativo';
  const displayName = (perfil.nombre_publico || perfil.nombre_legal || perfil.slug_final).trim();
  const publicUrl = `${origin}/${perfil.slug_final}`;

  const primaryTel = formatE164(perfil.codigo_pais, perfil.telefono_principal);
  const waHref = buildWhatsAppUrl(perfil.codigo_pais, perfil.telefono_principal, `Hola ${displayName}`);
  const secondaryPhones = safeJsonParse<SecondaryPhone[]>(perfil.telefonos_secundarios_json, []);
  const schedule = safeJsonParse<Partial<WeeklySchedule>>(perfil.horario_json, {});
  const schedStatus = evaluateScheduleStatus(schedule, perfil.timezone || 'America/Mexico_City');
  const costs = safeJsonParse<CostItem[]>(perfil.costos_json, []);
  const promos = safeJsonParse<PromotionItem[]>(perfil.promociones_json, []);
  const faq = safeJsonParse<FaqItem[]>(perfil.faq_json, []);
  const logros = safeJsonParse<LogroItem[]>(perfil.logros_json, []);
  const enlaces = safeJsonParse<LinkItem[]>(perfil.enlaces_json, []);
  const bankInfo = safeJsonParse<BankInfo>(perfil.datos_bancarios_json, {});
  const multimedia = safeJsonParse<MultimediaJson>(perfil.multimedia_json, { galeria: [], instalaciones: [], videos: [] });

  const fotoPerfilUrl = perfil.foto_perfil_key ? `/media/${encodeURI(perfil.foto_perfil_key)}` : null;
  const logoUrl = perfil.logo_key ? `/media/${encodeURI(perfil.logo_key)}` : null;
  const heroUrl = perfil.hero_key ? `/media/${encodeURI(perfil.hero_key)}` : null;

  // Dynamic Open Graph tags for WhatsApp & Facebook preview image without clicking
  const ogTitle = perfil.profesion_categoria ? `${displayName} — ${perfil.profesion_categoria}` : displayName;
  const ogDesc =
    perfil.eslogan ||
    perfil.quienes_somos?.slice(0, 155) ||
    `${displayName} | ${isWeb ? 'Sitio Web Oficial' : 'Contacto Directo'}`;
  const ogImage = fotoPerfilUrl
    ? `${origin}${fotoPerfilUrl}`
    : heroUrl
      ? `${origin}${heroUrl}`
      : multimedia.galeria?.[0]?.key
        ? `${origin}/media/${encodeURI(multimedia.galeria[0].key)}`
        : `${origin}/${perfil.slug_final}/qr.svg`;

  const locParts = [perfil.domicilio_fisico, perfil.municipio_ciudad, perfil.estado_ubicacion].filter(Boolean);
  const locText = locParts.join(', ');

  // Conditional tabs
  const hasAbout = Boolean(perfil.quienes_somos && perfil.quienes_somos.trim());
  const hasSchedule = schedStatus.hasSchedule;
  const hasCosts = costs.length > 0;
  const hasPromos = promos.length > 0;
  const hasLogros = logros.length > 0;
  const hasFaq = isWeb && faq.length > 0;
  const hasBank = Boolean(bankInfo.bankName || bankInfo.holder || bankInfo.clabe || bankInfo.accountNumber);
  const hasOwnGateways = Boolean(perfil.paypal_url || perfil.mercadopago_url || perfil.stripe_url);

  const tabs: Array<{ id: string; label: string }> = [];
  if (hasAbout) tabs.push({ id: 'tab-about', label: 'Quiénes somos' });
  if (hasSchedule) tabs.push({ id: 'tab-schedule', label: 'Horario' });
  if (hasCosts) tabs.push({ id: 'tab-costs', label: 'Costos' });
  if (hasPromos) tabs.push({ id: 'tab-promos', label: 'Promociones' });
  if (hasLogros) tabs.push({ id: 'tab-logros', label: 'Logros' });

  const shareWaHref = `https://wa.me/?text=${encodeURIComponent(`${displayName} — ${publicUrl}`)}`;
  const freeCtaHref = isWeb ? `${panelUrl}/paginaweb` : `${panelUrl}/`;
  const freeCtaText = isWeb ? 'Crea tu Página Web Express gratis' : 'Crea tu Digital Card gratis';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(ogTitle)}</title>
  <meta name="description" content="${escapeHtml(ogDesc)}" />
  <link rel="canonical" href="${escapeHtml(publicUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(ogTitle)}" />
  <meta property="og:description" content="${escapeHtml(ogDesc)}" />
  <meta property="og:url" content="${escapeHtml(publicUrl)}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(ogTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(ogDesc)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  <link rel="stylesheet" href="/css/base.css" />
  <link rel="stylesheet" href="/css/themes/${safeTheme}.css" />
</head>
<body class="public-body theme-${safeTheme} type-${perfil.producto}" data-slug="${escapeHtml(perfil.slug_final)}" data-public-url="${escapeHtml(publicUrl)}">
  ${
    isWeb
      ? `<nav class="web-top-nav" aria-label="Navegación principal">
          <strong class="brand-gold">${escapeHtml(displayName)}</strong>
          <div class="web-top-nav-links">
            <a href="#contacto">Contacto</a>
            ${tabs.length > 0 ? '<a href="#informacion">Información</a>' : ''}
            ${(multimedia.galeria || []).length > 0 ? '<a href="#galeria">Galería</a>' : ''}
            ${(multimedia.instalaciones || []).length > 0 ? '<a href="#instalaciones">Instalaciones</a>' : ''}
            ${hasFaq ? '<a href="#faq">FAQ</a>' : ''}
            <a href="#opiniones">Opiniones</a>
          </div>
        </nav>`
      : ''
  }

  <main class="public-shell">
    ${isWeb && heroUrl ? `<img class="web-hero-panoramic" src="${escapeHtml(heroUrl)}" alt="${escapeHtml(displayName)}" />` : ''}

    <!-- FIXED CLIENT-ONLY HEADER: ALWAYS SOLID BLACK #000000 + GOLD TEXT ACROSS ALL 5 THEMES (STRICT BRAND SEPARATION) -->
    <header class="client-hero-black">
      <div class="client-hero-media">
        ${
          fotoPerfilUrl
            ? `<img class="client-avatar" src="${escapeHtml(fotoPerfilUrl)}" alt="${escapeHtml(displayName)}" loading="eager" />`
            : `<div class="client-avatar client-avatar-fallback" aria-hidden="true">${escapeHtml(displayName.slice(0, 2).toUpperCase())}</div>`
        }
        ${logoUrl ? `<img class="client-optional-logo" src="${escapeHtml(logoUrl)}" alt="Logotipo de ${escapeHtml(displayName)}" loading="eager" />` : ''}
      </div>

      ${perfil.profesion_categoria ? `<p class="client-profession-label">${escapeHtml(perfil.profesion_categoria)}</p>` : ''}
      <h1 class="client-public-name-gold">${escapeHtml(displayName)}</h1>
      ${perfil.eslogan ? `<p class="client-tagline">${escapeHtml(perfil.eslogan)}</p>` : ''}

      <!-- TOP CLIENT WHATSAPP BUTTON (ALWAYS VISIBLE — MANDATORY PHONE) -->
      ${
        waHref
          ? `<div><a class="wa-top-inline" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp Directo</a></div>`
          : ''
      }

      <div class="client-header-meta">
        <a href="#opiniones" class="rating-pill">
          <span class="stars-gold">${starsStr(avgRating)}</span>
          <span id="header-rating-avg">${avgRating.toFixed(1)}</span>
          <span class="rating-count">(<span id="header-rating-total">${totalReviews}</span>)</span>
        </a>
        ${
          hasSchedule
            ? `<span class="status-pill ${schedStatus.isOpen ? 'is-open' : 'is-closed'}">${schedStatus.isOpen ? 'Abierto' : 'Cerrado'}</span>`
            : ''
        }
      </div>
    </header>

    <!-- CONTACT & UNLIMITED LINKS -->
    <section class="card-section" id="contacto">
      <div class="primary-actions-grid">
        ${primaryTel ? `<a class="btn-action" href="tel:${escapeHtml(primaryTel)}">Llamar ${escapeHtml(primaryTel)}</a>` : ''}
        ${waHref ? `<a class="btn-action btn-whatsapp" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
        ${perfil.maps_url ? `<a class="btn-action btn-maps" href="${escapeHtml(perfil.maps_url)}" target="_blank" rel="noopener noreferrer">Google Maps</a>` : ''}
        ${perfil.correo_publico ? `<a class="btn-action btn-email" href="mailto:${escapeHtml(perfil.correo_publico)}">Correo</a>` : ''}
      </div>

      ${
        secondaryPhones.length > 0
          ? `<div class="secondary-phones-list">${secondaryPhones
              .map((sp) => {
                const e164 = formatE164(sp.countryCode, sp.number);
                return e164 ? `<a class="secondary-phone-chip" href="tel:${escapeHtml(e164)}"><strong>${escapeHtml(sp.label)}:</strong> ${escapeHtml(e164)}</a>` : '';
              })
              .join('')}</div>`
          : ''
      }

      ${locText ? `<p class="address-line"><strong>Ubicación:</strong> ${escapeHtml(locText)}</p>` : ''}
      ${perfil.cobertura_estados ? `<p class="address-line"><strong>Cobertura:</strong> ${escapeHtml(perfil.cobertura_estados)}</p>` : ''}

      ${
        enlaces.length > 0
          ? `<div class="socials-row" aria-label="Redes sociales y enlaces">${enlaces
              .map(
                (lnk) =>
                  `<a class="social-pill" href="${escapeHtml(sanitizeExternalUrl(lnk.url))}" target="_blank" rel="noopener noreferrer">
                    <span class="social-badge">${escapeHtml(lnk.platform.slice(0, 2).toUpperCase())}</span>
                    <span>${escapeHtml(lnk.label)}</span>
                  </a>`
              )
              .join('')}</div>`
          : ''
      }
    </section>

    <!-- CLIENT'S OWN PAYMENT GATEWAYS (ONLY SHOWN IF CLIENT FILLED THEM; COMPLETELY SEPARATE FROM ADMIN) -->
    ${
      hasOwnGateways
        ? `<section class="card-section">
            <h2 class="section-heading">Pagos en Línea</h2>
            <div class="pay-gateways-row">
              ${perfil.mercadopago_url ? `<a class="btn-pay-gw" href="${escapeHtml(perfil.mercadopago_url)}" target="_blank" rel="noopener noreferrer">Pagar con Mercado Pago</a>` : ''}
              ${perfil.paypal_url ? `<a class="btn-pay-gw" href="${escapeHtml(perfil.paypal_url)}" target="_blank" rel="noopener noreferrer">Pagar con PayPal</a>` : ''}
              ${perfil.stripe_url ? `<a class="btn-pay-gw" href="${escapeHtml(perfil.stripe_url)}" target="_blank" rel="noopener noreferrer">Pagar con Stripe</a>` : ''}
            </div>
          </section>`
        : ''
    }

    <!-- CONDITIONAL CONTENT TABS -->
    ${
      tabs.length > 0
        ? `<section class="card-section" id="informacion">
            <div class="public-tabs-bar" role="tablist">
              ${tabs
                .map(
                  (t, i) =>
                    `<button type="button" class="public-tab-btn ${i === 0 ? 'is-active' : ''}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}" data-tab-target="${t.id}">${escapeHtml(t.label)}</button>`
                )
                .join('')}
            </div>

            ${
              hasAbout
                ? `<div id="tab-about" class="public-tab-panel ${tabs[0].id === 'tab-about' ? 'is-active' : ''}">
                    <p class="about-paragraph">${escapeHtml(perfil.quienes_somos).replace(/\n/g, '<br />')}</p>
                  </div>`
                : ''
            }

            ${
              hasSchedule
                ? `<div id="tab-schedule" class="public-tab-panel ${tabs[0].id === 'tab-schedule' ? 'is-active' : ''}">
                    <div class="schedule-status-banner ${schedStatus.isOpen ? 'is-open' : 'is-closed'}">
                      <strong>${schedStatus.isOpen ? 'Abierto ahora' : 'Cerrado ahora'}</strong>
                      <span>Hoy: ${escapeHtml(schedStatus.todayHours)}</span>
                    </div>
                    <ul class="schedule-list">
                      ${DAY_LABELS.map(([dk, dl]) => {
                        const d = schedule[dk];
                        return `<li class="${schedStatus.todayKey === dk ? 'is-today' : ''}"><span>${escapeHtml(dl)}</span><span>${
                          d?.enabled && d.open && d.close ? `${escapeHtml(d.open)} - ${escapeHtml(d.close)}` : 'Cerrado'
                        }</span></li>`;
                      }).join('')}
                    </ul>
                  </div>`
                : ''
            }

            ${
              hasCosts
                ? `<div id="tab-costs" class="public-tab-panel ${tabs[0].id === 'tab-costs' ? 'is-active' : ''}">
                    <div class="costs-grid">
                      ${costs
                        .map(
                          (c) => `<article class="cost-card">
                            ${c.photoKey ? `<img class="cost-thumb" src="/media/${escapeHtml(encodeURI(c.photoKey))}" alt="${escapeHtml(c.title)}" loading="lazy" />` : ''}
                            <div class="cost-body">
                              <div class="cost-head"><h3>${escapeHtml(c.title)}</h3><span class="cost-price">$${escapeHtml(c.price.toLocaleString('es-MX'))} ${escapeHtml(c.currency || 'MXN')}</span></div>
                              ${c.description ? `<p class="cost-desc">${escapeHtml(c.description)}</p>` : ''}
                            </div>
                          </article>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }

            ${
              hasPromos
                ? `<div id="tab-promos" class="public-tab-panel ${tabs[0].id === 'tab-promos' ? 'is-active' : ''}">
                    <div class="promos-list">
                      ${promos
                        .map(
                          (p) => `<article class="promo-card"><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.description)}</p>${
                            p.validUntil ? `<small class="promo-valid">Válido hasta: ${escapeHtml(p.validUntil)}</small>` : ''
                          }</article>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }

            ${
              hasLogros
                ? `<div id="tab-logros" class="public-tab-panel ${tabs[0].id === 'tab-logros' ? 'is-active' : ''}">
                    <div class="costs-grid">
                      ${logros
                        .map(
                          (l) => `<article class="cost-card">
                            ${l.photoKey ? `<img class="cost-thumb" src="/media/${escapeHtml(encodeURI(l.photoKey))}" alt="${escapeHtml(l.title)}" loading="lazy" />` : ''}
                            <div class="cost-body">
                              <div class="cost-head"><h3>${escapeHtml(l.title)}</h3>${l.year ? `<span class="cost-price">${escapeHtml(l.year)}</span>` : ''}</div>
                              ${l.issuer ? `<p class="cost-desc">${escapeHtml(l.issuer)}</p>` : ''}
                            </div>
                          </article>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }
          </section>`
        : ''
    }

    <!-- OPTIONAL BANKING INFO -->
    ${
      hasBank
        ? `<section class="card-section">
            <h2 class="section-heading">Datos Bancarios</h2>
            <dl class="bank-grid">
              ${bankInfo.bankName ? `<div><dt>Banco</dt><dd>${escapeHtml(bankInfo.bankName)}</dd></div>` : ''}
              ${bankInfo.holder ? `<div><dt>Titular</dt><dd>${escapeHtml(bankInfo.holder)}</dd></div>` : ''}
              ${bankInfo.clabe ? `<div><dt>CLABE</dt><dd class="mono-copy">${escapeHtml(bankInfo.clabe)} <button type="button" class="btn-mini-copy" data-copy-text="${escapeHtml(bankInfo.clabe)}">Copiar</button></dd></div>` : ''}
            </dl>
          </section>`
        : ''
    }

    <!-- PHOTO GALLERY & EXTERNAL VIDEOS -->
    ${
      (multimedia.galeria || []).length > 0 || (multimedia.videos || []).length > 0
        ? `<section class="card-section" id="galeria">
            <h2 class="section-heading">Galería</h2>
            ${
              (multimedia.galeria || []).length > 0
                ? `<div class="photo-gallery-grid">${multimedia.galeria
                    .map(
                      (g) => `<figure class="gallery-item"><img class="gallery-img" src="/media/${escapeHtml(encodeURI(g.key))}" alt="${escapeHtml(g.caption || displayName)}" loading="lazy" />${
                        g.caption ? `<figcaption>${escapeHtml(g.caption)}</figcaption>` : ''
                      }</figure>`
                    )
                    .join('')}</div>`
                : ''
            }
            ${
              (multimedia.videos || []).length > 0
                ? `<div class="videos-grid">${multimedia.videos
                    .map((v) => {
                      const p = parseExternalVideoUrl(v.url);
                      if (p?.embedUrl) {
                        return `<div class="video-card"><iframe src="${escapeHtml(p.embedUrl)}" title="Video" loading="lazy" allowfullscreen></iframe>${
                          v.caption ? `<p class="video-caption">${escapeHtml(v.caption)}</p>` : ''
                        }</div>`;
                      }
                      return `<a class="video-external-link" href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer">Ver video (${escapeHtml(p?.provider || 'externo')})${
                        v.caption ? ` — ${escapeHtml(v.caption)}` : ''
                      }</a>`;
                    })
                    .join('')}</div>`
                : ''
            }
          </section>`
        : ''
    }

    <!-- EXCLUSIVE "NUESTRAS INSTALACIONES" FOR PÁGINA WEB EXPRESS -->
    ${
      isWeb && (multimedia.instalaciones || []).length > 0
        ? `<section class="card-section" id="instalaciones">
            <h2 class="section-heading">Nuestras instalaciones</h2>
            <div class="photo-gallery-grid">
              ${multimedia.instalaciones
                .map(
                  (g) => `<figure class="gallery-item"><img class="gallery-img" src="/media/${escapeHtml(encodeURI(g.key))}" alt="${escapeHtml(g.caption || 'Instalaciones')}" loading="lazy" />${
                    g.caption ? `<figcaption>${escapeHtml(g.caption)}</figcaption>` : ''
                  }</figure>`
                )
                .join('')}
            </div>
          </section>`
        : ''
    }

    <!-- EXCLUSIVE FAQ ACCORDION FOR PÁGINA WEB EXPRESS -->
    ${
      hasFaq
        ? `<section class="card-section" id="faq">
            <h2 class="section-heading">Preguntas Frecuentes</h2>
            <div class="promos-list">
              ${faq.map((f) => `<details class="review-item"><summary><strong>${escapeHtml(f.q)}</strong></summary><p>${escapeHtml(f.a)}</p></details>`).join('')}
            </div>
          </section>`
        : ''
    }

    <!-- VCARD & SHARE UTILITIES -->
    <section class="card-section">
      <div class="utility-grid">
        <a class="btn-utility" href="/${escapeHtml(perfil.slug_final)}/vcard.vcf" download>Guardar Contacto (.vcf)</a>
        <a class="btn-utility" href="${escapeHtml(shareWaHref)}" target="_blank" rel="noopener noreferrer">Compartir por WhatsApp</a>
        <button type="button" class="btn-utility" id="btn-copy-profile-link">Copiar Enlace</button>
      </div>
    </section>

    <!-- 1-5 STAR REPUTATION (1 VOTE PER DEVICE SHA-256, NON-AI BLACKLIST) -->
    <section class="card-section" id="opiniones">
      <h2 class="section-heading">Calificaciones y Opiniones</h2>
      <form id="review-form" class="review-form" novalidate>
        <div class="star-picker" role="radiogroup" aria-label="Calificación">
          <button type="button" class="star-btn" data-star="1">★</button>
          <button type="button" class="star-btn" data-star="2">★</button>
          <button type="button" class="star-btn" data-star="3">★</button>
          <button type="button" class="star-btn" data-star="4">★</button>
          <button type="button" class="star-btn" data-star="5">★</button>
        </div>
        <input type="hidden" id="review-rating" value="5" />
        <input type="text" id="review-author" placeholder="Tu nombre" maxlength="60" required />
        <textarea id="review-comment" rows="3" placeholder="Escribe tu comentario respetuoso..." maxlength="500"></textarea>
        <button type="submit" class="btn-submit-review">Enviar Calificación</button>
        <p id="review-feedback" class="form-feedback" aria-live="polite"></p>
      </form>
      <div id="reviews-list" class="reviews-list">
        ${
          reviews.length === 0
            ? `<p class="empty-reviews">Sé el primero en dejar una calificación.</p>`
            : reviews
                .map(
                  (r) => `<article class="review-item"><div class="review-item-head"><strong>${escapeHtml(r.autor)}</strong><span class="stars-gold">${starsStr(r.calificacion)}</span></div>${
                    r.comentario ? `<p>${escapeHtml(r.comentario)}</p>` : ''
                  }<time>${escapeHtml(r.fecha.slice(0, 10))}</time></article>`
                )
                .join('')
        }
      </div>
    </section>

    <!-- DISCREET FOOTER CTA + PRIVACY + COMPLAINTS INBOX (NO LOGOUT BUTTON, NO SUPPLIER HEADER BRAND) -->
    <footer class="public-footer">
      <div><a class="footer-free-cta" href="${escapeHtml(freeCtaHref)}">${escapeHtml(freeCtaText)}</a></div>
      <div class="footer-legal-links">
        <button type="button" class="link-btn" id="btn-open-privacy">Aviso de Privacidad</button>
        <button type="button" class="link-btn link-btn-warn" id="btn-open-complaint">Buzón de Quejas y Denuncias</button>
      </div>
    </footer>
  </main>

  <!-- FLOATING BOTTOM-RIGHT CLIENT WHATSAPP BUTTON (ALWAYS VISIBLE WHILE SCROLLING) -->
  ${
    waHref
      ? `<a class="wa-floating-btn" href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" aria-label="Enviar WhatsApp">WhatsApp</a>`
      : ''
  }

  <dialog id="modal-privacy" class="dc-modal">
    <div class="dc-modal-head">
      <h2>Aviso de Privacidad (LFPDPPP)</h2>
      <button type="button" class="modal-close" data-close-modal="modal-privacy">×</button>
    </div>
    <div class="dc-modal-body preformatted-legal">${escapeHtml(config.texto_privacidad)}</div>
  </dialog>

  <dialog id="modal-complaint" class="dc-modal">
    <div class="dc-modal-head">
      <h2>Buzón de Quejas y Denuncias</h2>
      <button type="button" class="modal-close" data-close-modal="modal-complaint">×</button>
    </div>
    <form id="complaint-form" class="dc-modal-body" novalidate>
      <p class="modal-helper">Límite: 1 denuncia por dispositivo hacia este perfil. Revisión manual por administración.</p>
      <select id="complaint-reason" required>
        <option value="Información falsa o suplantación">Información falsa o suplantación</option>
        <option value="Contenido inapropiado">Contenido inapropiado</option>
        <option value="Derechos de autor">Infracción de derechos de autor</option>
        <option value="Fraude o estafa">Fraude o estafa</option>
        <option value="Otro motivo fundamentado">Otro motivo fundamentado</option>
      </select>
      <textarea id="complaint-details" rows="4" maxlength="1000" required placeholder="Describe los hechos (mínimo 15 caracteres)..."></textarea>
      <button type="submit" class="btn-submit-complaint">Enviar Denuncia</button>
      <p id="complaint-feedback" class="form-feedback" aria-live="polite"></p>
    </form>
  </dialog>

  <dialog id="modal-lightbox" class="dc-modal dc-lightbox">
    <button type="button" class="modal-close lightbox-close" data-close-modal="modal-lightbox">×</button>
    <img id="lightbox-img" src="" alt="" />
    <p id="lightbox-caption"></p>
  </dialog>

  <script src="/js/public.js" defer></script>
</body>
</html>`;
}

/**
 * Neutral Expired Pause Screen ("Página en pausa por falta de renovación")
 * with Admin global WhatsApp + active global payment gateways (PayPal, Mercado Pago, Stripe) so client can renew directly.
 */
export function renderExpiredPauseHtml(perfil: PerfilRow, config: ConfigGlobal, publicUrl: string): string {
  const prodLabel = perfil.producto === 'pagina_web' ? 'Página Web Express' : 'Digital Card';
  const waMsg = `Hola, quiero renovar mi ${prodLabel}. Correo: ${perfil.correo_dueno}. Enlace: ${publicUrl}`;
  const adminWaHref = config.admin_whatsapp ? buildWhatsAppUrl('', config.admin_whatsapp, waMsg) : '';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Página en pausa por falta de renovación</title>
  <link rel="stylesheet" href="/css/base.css" />
</head>
<body class="public-body paused-body">
  <main class="paused-box">
    <h1 class="client-public-name-gold">Página en pausa por falta de renovación</h1>
    <p>Tus datos y archivos permanecen resguardados durante 120 días. Si eres el titular, renueva tu anualidad directamente aquí:</p>
    <div class="pay-gateways-row" style="justify-content:center;margin-top:18px">
      ${adminWaHref ? `<a class="btn-action btn-whatsapp" href="${escapeHtml(adminWaHref)}" target="_blank" rel="noopener noreferrer">Renovar por WhatsApp</a>` : ''}
      ${config.admin_mercadopago_url ? `<a class="btn-pay-gw" href="${escapeHtml(config.admin_mercadopago_url)}" target="_blank" rel="noopener noreferrer">Mercado Pago (Nacional)</a>` : ''}
      ${config.admin_paypal_url ? `<a class="btn-pay-gw" href="${escapeHtml(config.admin_paypal_url)}" target="_blank" rel="noopener noreferrer">PayPal (Internacional)</a>` : ''}
      ${config.admin_stripe_url ? `<a class="btn-pay-gw" href="${escapeHtml(config.admin_stripe_url)}" target="_blank" rel="noopener noreferrer">Stripe (Internacional)</a>` : ''}
    </div>
  </main>
</body>
</html>`;
}

/**
 * Unified OG-Enriched Share Card ("Prueba gratis") for Facebook & WhatsApp previews (/compartir)
 */
export function renderSharePromoOgHtml(params: {
  origin: string;
  digitalCardUrl: string;
  paginaWebUrl: string;
}): string {
  const shareUrl = `${params.origin}/compartir`;
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Prueba gratis — Digital Card y Página Web Express</title>
  <meta name="description" content="Prueba gratis Digital Card y Página Web Express con enlace limpio y código QR." />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="Prueba gratis — Digital Card y Página Web Express" />
  <meta property="og:description" content="Crea tu Digital Card o tu Página Web Express con prueba gratis." />
  <meta property="og:url" content="${escapeHtml(shareUrl)}" />
  <meta property="og:image" content="${escapeHtml(`${params.origin}/compartir-og.svg`)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800;900&display=swap" />
  <link rel="stylesheet" href="/css/base.css" />
</head>
<body class="public-body paused-body" data-share-url="${escapeHtml(shareUrl)}" data-dc-url="${escapeHtml(params.digitalCardUrl)}" data-pw-url="${escapeHtml(params.paginaWebUrl)}">
  <main class="share-og-card">
    <h1 class="client-public-name-gold font-montserrat" style="margin:0 0 8px">Prueba gratis</h1>

    <div class="share-og-item">
      <strong>Digital Card</strong>
      <p class="mono-copy" style="margin:6px 0;color:#fff;word-break:break-all">${escapeHtml(params.digitalCardUrl)}</p>
      <div class="primary-actions-grid">
        <a class="btn-action" href="${escapeHtml(params.digitalCardUrl)}">Abrir Digital Card</a>
        <a class="btn-action btn-whatsapp" href="https://wa.me/?text=${encodeURIComponent(`Prueba gratis Digital Card: ${params.digitalCardUrl}`)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </div>
    </div>

    <div class="share-og-item">
      <strong>Página Web Express</strong>
      <p class="mono-copy" style="margin:6px 0;color:#fff;word-break:break-all">${escapeHtml(params.paginaWebUrl)}</p>
      <div class="primary-actions-grid">
        <a class="btn-action" href="${escapeHtml(params.paginaWebUrl)}">Abrir Página Web Express</a>
        <a class="btn-action btn-whatsapp" href="https://wa.me/?text=${encodeURIComponent(`Prueba gratis Página Web Express: ${params.paginaWebUrl}`)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </div>
    </div>

    <div style="margin-top:18px">
      <button type="button" id="btn-native-share-promo" class="btn-pay-gw" style="width:100%;cursor:pointer">Compartir enlace</button>
    </div>
  </main>
  <script src="/js/public.js" defer></script>
</body>
</html>`;
}
