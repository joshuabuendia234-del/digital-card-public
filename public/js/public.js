// Lógica pública anti-XSS (PROHIBIDO innerHTML): limpieza ?origen=nfc, pestañas, horario vivo, doble votación 1x/2x y denuncias
(() => {
  // 1. Limpieza visual inmediata de ?origen=nfc tras el conteo en el servidor Cloudflare Edge
  try {
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.has("origen")) {
      currentUrl.searchParams.delete("origen");
      const clean = currentUrl.pathname + (currentUrl.searchParams.toString() ? `?${currentUrl.searchParams.toString()}` : "") + currentUrl.hash;
      window.history.replaceState(null, "", clean);
    }
  } catch {}

  const body = document.body;
  const profileId = body.dataset.profileId || "";
  const displayName = body.dataset.displayName || "Perfil";
  const canonicalUrl = body.dataset.canonicalUrl || window.location.href;
  const reviewsEnabled = body.dataset.reviewsEnabled === "1";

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

  function toast(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(t._timer);
    t._timer = setTimeout(() => { t.hidden = true; }, 3800);
  }

  // Menú hamburguesa en Página Web móvil
  const menuBtn = document.getElementById("btn-mobile-menu");
  const navLinks = document.getElementById("web-nav-links");
  if (menuBtn && navLinks) {
    menuBtn.addEventListener("click", () => navLinks.classList.toggle("open"));
    navLinks.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => navLinks.classList.remove("open"));
    });
  }

  // Pestañas compactas en vista Tarjeta Virtual / Tarjeta NFC / Llavero NFC
  const cardTabs = document.querySelectorAll(".card-tab");
  if (cardTabs.length > 0) {
    cardTabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        cardTabs.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const target = btn.dataset.target;
        document.querySelectorAll("[data-card-tab]").forEach((sec) => {
          sec.hidden = target !== "all" && sec.dataset.cardTab !== target;
        });
      });
    });
  }

  // Indicador dinámico en tiempo real "Abierto" / "Cerrado"
  const openBadge = document.getElementById("live-open-badge");
  if (openBadge) {
    const openStr = openBadge.dataset.open || "";
    const closeStr = openBadge.dataset.close || "";
    if (/^\d{2}:\d{2}$/.test(openStr) && /^\d{2}:\d{2}$/.test(closeStr)) {
      const now = new Date();
      const curMin = now.getHours() * 60 + now.getMinutes();
      const [oh, om] = openStr.split(":").map(Number);
      const [ch, cm] = closeStr.split(":").map(Number);
      const isOpen = curMin >= oh * 60 + om && curMin <= ch * 60 + cm;
      openBadge.textContent = isOpen ? "Abierto ahora" : "Cerrado ahora";
      openBadge.classList.add(isOpen ? "is-open" : "is-closed");
    } else {
      openBadge.hidden = true;
    }
  }

  // Beacons anónimos de clics (llamada, WhatsApp, Maps, redes)
  document.querySelectorAll("[data-event]").forEach((node) => {
    node.addEventListener("click", () => {
      const evType = node.dataset.event;
      if (!profileId || !evType) return;
      fetch(`/api/public/profile/${encodeURIComponent(profileId)}/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: evType }),
        keepalive: true,
      }).catch(() => {});
    });
  });

  // Compartir por WhatsApp y Copiar Enlace limpio (sin ?origen=nfc)
  const shareBtn = document.getElementById("btn-share-wa");
  if (shareBtn) {
    shareBtn.addEventListener("click", () => {
      const msg = `Te comparto la tarjeta digital de ${displayName}: ${canonicalUrl}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
    });
  }
  const copyBtn = document.getElementById("btn-copy-link");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(canonicalUrl);
        toast("Enlace copiado al portapapeles.");
      } catch {
        toast(canonicalUrl);
      }
    });
  }

  // Modal Aviso de Privacidad LFPDPPP
  const privacyModal = document.getElementById("privacy-modal");
  document.getElementById("btn-open-privacy")?.addEventListener("click", () => { privacyModal.hidden = false; });
  document.getElementById("btn-close-privacy")?.addEventListener("click", () => { privacyModal.hidden = true; });

  // Sistema de Doble Votación (1× libre vs 2× NIP de servicio contratado "Cliente con NIP")
  if (reviewsEnabled && profileId) {
    const freeBtn = document.getElementById("mode-free-btn");
    const nipBtn = document.getElementById("mode-nip-btn");
    const modeInput = document.getElementById("review-mode-input");
    const nipInput = document.getElementById("review-nip");

    freeBtn?.addEventListener("click", () => {
      freeBtn.classList.add("active");
      nipBtn.classList.remove("active");
      modeInput.value = "free";
      nipInput.hidden = true;
      nipInput.required = false;
    });

    nipBtn?.addEventListener("click", () => {
      nipBtn.classList.add("active");
      freeBtn.classList.remove("active");
      modeInput.value = "service_nip";
      nipInput.hidden = false;
      nipInput.required = true;
    });

    async function loadReviews() {
      const res = await fetch(`/api/public/profile/${encodeURIComponent(profileId)}/reviews`);
      const data = await res.json().catch(() => ({ items: [], average: 0, total_reviews: 0 }));
      const badge = document.getElementById("reviews-summary-badge");
      if (badge) badge.textContent = `★ ${Number(data.average || 0).toFixed(1)} (${data.total_reviews || 0})`;

      const list = document.getElementById("reviews-list");
      if (!list) return;
      while (list.firstChild) list.removeChild(list.firstChild);

      if (!data.items || data.items.length === 0) {
        list.appendChild(el("p", { className: "muted-line", text: "Aún no hay opiniones registradas. ¡Sé el primero en calificar!" }));
        return;
      }

      data.items.forEach((r) => {
        const stars = "★".repeat(r.rating) + "☆".repeat(5 - r.rating);
        list.appendChild(
          el("article", { className: "review-card" }, [
            el("div", { className: "row-between" }, [
              el("strong", { text: r.author_name }),
              r.badge_label ? el("span", { className: "badge-nip", text: r.badge_label }) : null,
            ]),
            el("div", { style: "color:#d4af37; font-size:0.95rem; margin:0.2rem 0;", text: stars }),
            r.comment ? el("p", { text: r.comment }) : null,
          ])
        );
      });
    }

    document.getElementById("review-form")?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const payload = {
        author_name: document.getElementById("review-author").value,
        rating: Number(document.getElementById("review-rating").value),
        comment: document.getElementById("review-comment").value,
        vote_mode: modeInput.value,
        service_nip: nipInput.value,
      };
      const res = await fetch(`/api/public/profile/${encodeURIComponent(profileId)}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(out.error || "No se pudo registrar tu calificación.");
        return;
      }
      ev.target.reset();
      toast(out.vote_weight === 2 ? "¡Gracias! Calificación registrada como Cliente con NIP (2×)." : "¡Gracias por tu calificación!");
      loadReviews();
    });

    loadReviews();
  }

  // Buzón de Quejas y Denuncias
  document.getElementById("complaint-form")?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const res = await fetch(`/api/public/profile/${encodeURIComponent(profileId)}/complaint`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reason: document.getElementById("complaint-reason").value,
        details: document.getElementById("complaint-details").value,
      }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(out.error || "No se pudo enviar tu reporte.");
      return;
    }
    ev.target.reset();
    toast(out.message || "Reporte recibido.");
  });
})();
