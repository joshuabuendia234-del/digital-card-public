// Directorio Público anti-XSS (sin innerHTML)
(() => {
  const MX_STATES = [
    "Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas",
    "Chihuahua", "Ciudad de México", "Coahuila", "Colima", "Durango", "Estado de México",
    "Guanajuato", "Guerrero", "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit",
    "Nuevo León", "Oaxaca", "Puebla", "Querétaro", "Quintana Roo", "San Luis Potosí",
    "Sinaloa", "Sonora", "Tabasco", "Tamaulipas", "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas",
  ];

  function el(tag, attrs = {}, children = []) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "className") n.className = String(v);
      else if (k === "text") n.textContent = String(v);
      else n.setAttribute(k, String(v));
    }
    const list = Array.isArray(children) ? children : [children];
    for (const c of list) {
      if (c === null || c === undefined || c === false) continue;
      n.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    }
    return n;
  }

  const stateSelect = document.getElementById("dir-state");
  MX_STATES.forEach((st) => stateSelect.appendChild(el("option", { value: st, text: st })));

  const privacyModal = document.getElementById("privacy-modal");
  document.getElementById("btn-open-privacy")?.addEventListener("click", () => { privacyModal.hidden = false; });
  document.getElementById("btn-close-privacy")?.addEventListener("click", () => { privacyModal.hidden = true; });

  async function loadDirectory() {
    const params = new URLSearchParams();
    const q = document.getElementById("dir-q").value.trim();
    const cat = document.getElementById("dir-category").value;
    const st = stateSelect.value;
    const mun = document.getElementById("dir-municipality").value.trim();
    if (q) params.set("q", q);
    if (cat) params.set("category", cat);
    if (st) params.set("state", st);
    if (mun) params.set("municipality", mun);

    const res = await fetch(`/api/public/directory?${params.toString()}`);
    const data = await res.json().catch(() => ({ items: [] }));
    const box = document.getElementById("dir-results");
    while (box.firstChild) box.removeChild(box.firstChild);

    if (!data.items || data.items.length === 0) {
      box.appendChild(el("p", { className: "muted-line", text: "No se encontraron perfiles con esos filtros." }));
      return;
    }

    data.items.forEach((item) => {
      box.appendChild(
        el("article", { className: "module-card", style: "display:flex; flex-direction:column; gap:0.55rem;" }, [
          el("div", { style: "display:flex; gap:0.75rem; align-items:center;" }, [
            item.photo_url
              ? el("img", { src: item.photo_url, alt: item.display_name, className: "avatar-img", style: "width:60px; height:60px;" })
              : null,
            el("div", {}, [
              el("strong", { style: "color:#f8e28c; font-size:1.02rem;", text: item.display_name }),
              item.profession_or_category ? el("div", { className: "muted-line", text: item.profession_or_category }) : null,
              el("div", { style: "color:#d4af37; font-size:0.86rem; font-weight:700;", text: `★ ${item.avg_rating.toFixed(1)} (${item.total_reviews} opiniones)` }),
            ]),
          ]),
          el("div", { className: "muted-line", text: `${item.directory_category} • ${[item.municipality_name, item.state_name].filter(Boolean).join(", ") || "México"}` }),
          item.tagline ? el("p", { style: "font-size:0.88rem;", text: item.tagline }) : null,
          el("a", { className: "action-btn action-gold-cta", href: item.url, text: item.profile_type === "web" ? "Ver Página Web" : "Ver Tarjeta" }),
        ])
      );
    });
  }

  document.getElementById("dir-filter-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    loadDirectory();
  });

  loadDirectory();
})();
