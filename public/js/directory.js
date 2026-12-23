// Módulo Independiente de Directorio Público (/directorio) — Anti-XSS (sin innerHTML)
(() => {
  const state = {
    categoria: "Música y Entretenimiento",
    subcategoria: "",
    estado: "",
    municipio: "",
    especialidad: "",
    q: "",
  };

  const QUICK_FILTERS_BY_CAT = {
    "Música y Entretenimiento": [
      { value: "Música", label: "Música (Grupos, Bandas, Solistas, Imitador Musical, Mariachis, DJs)" },
      { value: "Entretenimiento", label: "Entretenimiento (Payasos, Magos, Comediantes, Imitador Show)" },
    ],
    "Profesionistas y Oficios": [
      { value: "Profesionistas", label: "3. Profesionistas" },
      { value: "Oficios", label: "3. Oficios" },
    ],
    Otro: [],
  };

  function el(tag, attrs = {}, children = []) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "className") n.className = String(v);
      else if (k === "text") n.textContent = String(v);
      else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) n.setAttribute(k, "");
      else n.setAttribute(k, String(v));
    }
    const list = Array.isArray(children) ? children : [children];
    for (const c of list) {
      if (c === null || c === undefined || c === false) continue;
      n.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    }
    return n;
  }

  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  const qInput = document.getElementById("dir-q");
  const estadoSel = document.getElementById("dir-estado");
  const municipioSel = document.getElementById("dir-municipio");
  const especialidadSel = document.getElementById("dir-especialidad");
  const quickRow = document.getElementById("dir-quick-filters");
  const cascadeHint = document.getElementById("dir-cascade-hint");
  const bannerWrap = document.getElementById("dir-banner-wrap");
  const loadingBox = document.getElementById("dir-loading");
  const resultsBox = document.getElementById("dir-results");
  const nearbySection = document.getElementById("dir-nearby-section");
  const nearbyTitle = document.getElementById("dir-nearby-title");
  const nearbyGrid = document.getElementById("dir-nearby-grid");

  // Leer parámetros compartibles de URL al cargar (/directorio?categoria=...&estado=...)
  function hydrateFromUrl() {
    const sp = new URLSearchParams(window.location.search);
    const cat = sp.get("categoria");
    if (cat && ["Música y Entretenimiento", "Profesionistas y Oficios", "Otro"].includes(cat)) {
      state.categoria = cat;
    }
    state.subcategoria = sp.get("subcategoria") || "";
    state.estado = sp.get("estado") || "";
    state.municipio = sp.get("municipio") || "";
    state.especialidad = sp.get("especialidad") || "";
    state.q = sp.get("q") || "";
    qInput.value = state.q;
    syncActiveTabVisual();
  }

  function pushUrlParams() {
    const sp = new URLSearchParams();
    if (state.categoria) sp.set("categoria", state.categoria);
    if (state.subcategoria) sp.set("subcategoria", state.subcategoria);
    if (state.estado) sp.set("estado", state.estado);
    if (state.municipio) sp.set("municipio", state.municipio);
    if (state.especialidad) sp.set("especialidad", state.especialidad);
    if (state.q) sp.set("q", state.q);
    const qs = sp.toString();
    window.history.replaceState(null, "", qs ? `/directorio?${qs}` : "/directorio");
  }

  function syncActiveTabVisual() {
    document.querySelectorAll(".dir-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.cat === state.categoria);
    });
  }

  function renderBanner(banner) {
    clearNode(bannerWrap);
    if (!banner) {
      bannerWrap.hidden = true;
      return;
    }
    bannerWrap.hidden = false;
    const link = el("a", {
      className: banner.imagen_url ? "ad-banner-slot" : "ad-banner-slot ad-banner-fallback",
      href: banner.enlace_destino || document.body.dataset.panelUrl || "/",
      target: "_blank",
      rel: "noopener noreferrer",
    });
    if (banner.imagen_url) {
      link.appendChild(el("img", { src: banner.imagen_url, alt: `Banner ${banner.categoria}` }));
    } else {
      link.appendChild(el("span", { text: `DIGITAL CARD — Espacios Publicitarios 800×200 (${banner.categoria})` }));
    }
    bannerWrap.appendChild(link);
  }

  // Renderizar filtros rápidos mostrando únicamente opciones con registros activos (DISTINCT)
  function renderQuickFilters(activeSubcats) {
    clearNode(quickRow);
    const isProf = state.categoria === "Profesionistas y Oficios";

    if (isProf) {
      cascadeHint.textContent = "Flujo en cascada: 1) Estado → 2) Municipio (sin colonia por privacidad) → 3) Profesionistas / Oficios → 4) Especialidad u oficio.";
      cascadeHint.hidden = false;
    } else {
      cascadeHint.hidden = true;
    }

    const defs = QUICK_FILTERS_BY_CAT[state.categoria] || [];
    if (defs.length === 0) return;

    // En Profesionistas y Oficios, los filtros rápidos dependen del Estado/Municipio en cascada
    const visibleDefs = defs.filter((d) => activeSubcats.includes(d.value) || state.subcategoria === d.value);
    if (visibleDefs.length === 0) return;

    const allBtn = el("button", {
      type: "button",
      className: `dir-chip ${!state.subcategoria ? "active" : ""}`,
      text: "Todos",
      onClick: () => {
        state.subcategoria = "";
        state.especialidad = "";
        fetchDirectory();
      },
    });
    quickRow.appendChild(allBtn);

    visibleDefs.forEach((d) => {
      quickRow.appendChild(
        el("button", {
          type: "button",
          className: `dir-chip ${state.subcategoria === d.value ? "active" : ""}`,
          text: d.label,
          onClick: () => {
            state.subcategoria = state.subcategoria === d.value ? "" : d.value;
            state.especialidad = "";
            fetchDirectory();
          },
        })
      );
    });
  }

  function populateSelect(selectNode, placeholder, values, selectedValue) {
    clearNode(selectNode);
    selectNode.appendChild(el("option", { value: "", text: placeholder }));
    values.forEach((val) => {
      selectNode.appendChild(el("option", { value: val, selected: val === selectedValue, text: val }));
    });
    selectNode.value = values.includes(selectedValue) ? selectedValue : "";
  }

  function buildProfileCard(item) {
    const locationLine = [item.municipio, item.estado_origen].filter(Boolean).join(", ");
    const ctaAttrs = {
      className: "action-btn action-gold-cta",
      href: item.url_destino,
      text: item.cta_label,
    };
    if (item.open_new_tab) {
      ctaAttrs.target = "_blank";
      ctaAttrs.rel = "noopener noreferrer";
    }

    return el("article", { className: "module-card dir-profile-card" }, [
      el("div", { style: "display:flex; gap:0.75rem; align-items:center;" }, [
        item.photo_url
          ? el("img", { src: item.photo_url, alt: item.display_name, className: "avatar-img", style: "width:64px; height:64px;" })
          : el("div", {
              className: "avatar-placeholder",
              text: (item.display_name || "D").slice(0, 1).toUpperCase(),
            }),
        el("div", { style: "flex:1; min-width:0;" }, [
          el("div", { className: "row-between", style: "gap:0.35rem;" }, [
            item.especialidad ? el("span", { className: "dir-spec-tag", text: item.especialidad }) : null,
            item.destacado ? el("span", { className: "badge-nip", text: "Destacado" }) : null,
          ]),
          el("strong", { style: "display:block; color:#f8e28c; font-size:1.05rem; margin-top:0.15rem;", text: item.display_name }),
          el("div", {
            style: "color:#d4af37; font-size:0.86rem; font-weight:700;",
            text: `★ ${Number(item.rating_promedio || 0).toFixed(1)} (${item.total_resenas || 0} reseñas)`,
          }),
        ]),
      ]),
      locationLine ? el("div", { className: "muted-line", text: locationLine }) : null,
      item.tagline ? el("p", { style: "font-size:0.88rem; color:#e4e4e7;", text: item.tagline }) : null,
      el("div", { className: "actions-bar", style: "margin-top:auto; padding-top:0.35rem;" }, [
        el("a", ctaAttrs),
        item.whatsapp_url
          ? el("a", {
              className: "action-btn action-wa",
              href: item.whatsapp_url,
              target: "_blank",
              rel: "noopener noreferrer",
              text: "WhatsApp",
            })
          : null,
      ]),
    ]);
  }

  async function fetchDirectory() {
    pushUrlParams();
    loadingBox.hidden = false;

    const params = new URLSearchParams();
    if (state.categoria) params.set("categoria", state.categoria);
    if (state.subcategoria) params.set("subcategoria", state.subcategoria);
    if (state.estado) params.set("estado", state.estado);
    if (state.municipio) params.set("municipio", state.municipio);
    if (state.especialidad) params.set("especialidad", state.especialidad);
    if (state.q) params.set("q", state.q);

    try {
      const res = await fetch(`/api/directorio?${params.toString()}`);
      const data = await res.json();
      loadingBox.hidden = true;

      renderBanner(data.banner);

      const cat = data.catalogos || { estados: [], municipios: [], subcategorias: [], especialidades: [] };
      const isProf = state.categoria === "Profesionistas y Oficios";

      // 1) Estados DISTINCT activos
      populateSelect(estadoSel, isProf ? "1. Selecciona Estado" : "Todos los estados", cat.estados || [], state.estado);
      estadoSel.hidden = (cat.estados || []).length === 0 && !state.estado;

      // 2) Municipios DISTINCT activos (en Profesionistas y Oficios requiere haber elegido Estado primero)
      const showMunicipios = (cat.municipios || []).length > 0 && (!isProf || Boolean(state.estado));
      populateSelect(municipioSel, isProf ? "2. Selecciona Municipio" : "Todos los municipios", cat.municipios || [], state.municipio);
      municipioSel.hidden = !showMunicipios && !state.municipio;

      // 3) Filtros rápidos (en Profesionistas y Oficios después de Estado/Municipio)
      renderQuickFilters(cat.subcategorias || []);

      // 4) Especialidad u oficio DISTINCT activo
      const showEsp = (cat.especialidades || []).length > 0;
      populateSelect(especialidadSel, isProf ? "4. Especialidad u oficio" : "Especialidad / género", cat.especialidades || [], state.especialidad);
      especialidadSel.hidden = !showEsp && !state.especialidad;

      // Render resultados principales
      clearNode(resultsBox);
      if (!data.items || data.items.length === 0) {
        resultsBox.appendChild(
          el("div", { className: "module-card", style: "grid-column:1/-1; text-align:center;" }, [
            el("p", { className: "muted-line", text: "No se encontraron perfiles activos con los filtros seleccionados." }),
          ])
        );
      } else {
        data.items.forEach((item) => resultsBox.appendChild(buildProfileCard(item)));
      }

      // Bloque de Sugerencias de Municipios Cercanos: SIEMPRE visible debajo cuando se filtra por Estado y Municipio
      if (state.estado && state.municipio) {
        nearbySection.hidden = false;
        nearbyTitle.textContent = `Sugerencias de Municipios Cercanos en ${state.estado}`;
        clearNode(nearbyGrid);
        if (!data.sugerencias_cercanas || data.sugerencias_cercanas.length === 0) {
          nearbyGrid.appendChild(
            el("p", {
              className: "muted-line",
              text: `Aún no hay otros municipios con perfiles activos en ${state.estado} para esta categoría.`,
            })
          );
        } else {
          data.sugerencias_cercanas.forEach((item) => nearbyGrid.appendChild(buildProfileCard(item)));
        }
      } else {
        nearbySection.hidden = true;
      }
    } catch {
      loadingBox.hidden = true;
      clearNode(resultsBox);
      resultsBox.appendChild(el("p", { className: "muted-line", text: "No se pudo cargar el directorio en este momento." }));
    }
  }

  // Eventos de UI
  document.querySelectorAll(".dir-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.categoria = btn.dataset.cat;
      state.subcategoria = "";
      state.estado = "";
      state.municipio = "";
      state.especialidad = "";
      syncActiveTabVisual();
      fetchDirectory();
    });
  });

  estadoSel.addEventListener("change", () => {
    state.estado = estadoSel.value;
    state.municipio = "";
    state.especialidad = "";
    fetchDirectory();
  });

  municipioSel.addEventListener("change", () => {
    state.municipio = municipioSel.value;
    state.especialidad = "";
    fetchDirectory();
  });

  especialidadSel.addEventListener("change", () => {
    state.especialidad = especialidadSel.value;
    fetchDirectory();
  });

  document.getElementById("dir-filter-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    state.q = qInput.value.trim();
    fetchDirectory();
  });

  document.getElementById("btn-clear-filters").addEventListener("click", () => {
    state.subcategoria = "";
    state.estado = "";
    state.municipio = "";
    state.especialidad = "";
    state.q = "";
    qInput.value = "";
    fetchDirectory();
  });

  const privacyModal = document.getElementById("privacy-modal");
  document.getElementById("btn-open-privacy")?.addEventListener("click", () => { privacyModal.hidden = false; });
  document.getElementById("btn-close-privacy")?.addEventListener("click", () => { privacyModal.hidden = true; });

  hydrateFromUrl();
  fetchDirectory();
})();
