/**
 * Walter Media Studio — Public White-Label View Script (Anti-XSS: zero innerHTML)
 */
(function () {
  'use strict';

  const body = document.body;
  const slug = body.dataset.slug || '';
  const publicUrl = body.dataset.publicUrl || window.location.href;

  function getDeviceFingerprint() {
    try {
      let fp = localStorage.getItem('wms_fp_token');
      if (!fp) {
        const arr = new Uint8Array(12);
        crypto.getRandomValues(arr);
        fp = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('wms_fp_token', fp);
      }
      return `${fp}|${screen.width}x${screen.height}|${Intl.DateTimeFormat().resolvedOptions().timeZone || ''}`;
    } catch {
      return `${screen.width}x${screen.height}`;
    }
  }

  // Native Web Share button on /compartir promo OG card
  const promoShareBtn = document.getElementById('btn-native-share-promo');
  if (promoShareBtn) {
    promoShareBtn.addEventListener('click', async () => {
      const shareUrl = body.dataset.shareUrl || window.location.href;
      const dcUrl = body.dataset.dcUrl || '';
      const pwUrl = body.dataset.pwUrl || '';
      const text = `Prueba gratis:\nDigital Card: ${dcUrl}\nPágina Web Express: ${pwUrl}`;
      if (navigator.share) {
        await navigator.share({ title: 'Prueba gratis — Digital Card y Página Web Express', text, url: shareUrl }).catch(() => {});
      } else {
        await navigator.clipboard.writeText(shareUrl).catch(() => {});
        promoShareBtn.textContent = '¡Enlace copiado!';
        setTimeout(() => (promoShareBtn.textContent = 'Compartir enlace'), 2000);
      }
    });
  }

  // Conditional Tabs
  const tabBtns = document.querySelectorAll('.public-tab-btn');
  const tabPanels = document.querySelectorAll('.public-tab-panel');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-tab-target');
      tabBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      tabPanels.forEach((p) => p.classList.toggle('is-active', p.id === targetId));
    });
  });

  // Copy link
  const copyBtn = document.getElementById('btn-copy-profile-link');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(publicUrl).catch(() => {});
      copyBtn.textContent = '¡Enlace copiado!';
      setTimeout(() => (copyBtn.textContent = 'Copiar Enlace'), 2000);
    });
  }

  document.querySelectorAll('[data-copy-text]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy-text') || '';
      await navigator.clipboard.writeText(text).catch(() => {});
      const orig = btn.textContent;
      btn.textContent = 'Copiado';
      setTimeout(() => (btn.textContent = orig), 1500);
    });
  });

  // Modals
  function wireModal(triggerId, modalId) {
    const btn = document.getElementById(triggerId);
    const modal = document.getElementById(modalId);
    if (btn && modal) btn.addEventListener('click', () => modal.showModal());
  }
  wireModal('btn-open-privacy', 'modal-privacy');
  wireModal('btn-open-complaint', 'modal-complaint');

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-modal');
      const dlg = id ? document.getElementById(id) : null;
      if (dlg) dlg.close();
    });
  });

  // Lightbox
  const lightbox = document.getElementById('modal-lightbox');
  const lbImg = document.getElementById('lightbox-img');
  const lbCap = document.getElementById('lightbox-caption');
  document.querySelectorAll('.gallery-item').forEach((fig) => {
    fig.addEventListener('click', () => {
      const img = fig.querySelector('img');
      const cap = fig.querySelector('figcaption');
      if (img && lbImg && lightbox) {
        lbImg.src = img.src;
        lbImg.alt = img.alt || '';
        if (lbCap) lbCap.textContent = cap ? cap.textContent : '';
        lightbox.showModal();
      }
    });
  });

  // Star rating picker + SHA-256 1-per-device submission
  const ratingIn = document.getElementById('review-rating');
  const stars = document.querySelectorAll('.star-btn');
  function paintStars(v) {
    stars.forEach((b) => b.classList.toggle('is-filled', Number(b.getAttribute('data-star')) <= v));
  }
  if (stars.length > 0 && ratingIn) {
    paintStars(5);
    stars.forEach((b) => {
      b.addEventListener('click', () => {
        const val = Number(b.getAttribute('data-star')) || 5;
        ratingIn.value = String(val);
        paintStars(val);
      });
    });
  }

  const revForm = document.getElementById('review-form');
  if (revForm) {
    revForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fb = document.getElementById('review-feedback');
      const authorEl = document.getElementById('review-author');
      const commentEl = document.getElementById('review-comment');
      if (fb) {
        fb.textContent = 'Enviando calificación...';
        fb.className = 'form-feedback';
      }

      const res = await fetch(`/api/public/profile/${encodeURIComponent(slug)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorName: authorEl ? authorEl.value.trim() : '',
          rating: Number(ratingIn ? ratingIn.value : 5),
          comment: commentEl ? commentEl.value.trim() : '',
          deviceFingerprint: getDeviceFingerprint(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (fb) {
          fb.textContent = data.error || 'No se pudo enviar.';
          fb.className = 'form-feedback is-error';
        }
        return;
      }
      if (fb) {
        fb.textContent = '¡Gracias! Tu calificación fue registrada.';
        fb.className = 'form-feedback is-ok';
      }
      if (authorEl) authorEl.value = '';
      if (commentEl) commentEl.value = '';

      const avgEl = document.getElementById('header-rating-avg');
      const totEl = document.getElementById('header-rating-total');
      if (avgEl && data.reputation) avgEl.textContent = Number(data.reputation.average).toFixed(1);
      if (totEl && data.reputation) totEl.textContent = String(data.reputation.total);

      const list = document.getElementById('reviews-list');
      if (list && data.review) {
        const empty = list.querySelector('.empty-reviews');
        if (empty) empty.remove();
        const art = document.createElement('article');
        art.className = 'review-item';
        const head = document.createElement('div');
        head.className = 'review-item-head';
        const strong = document.createElement('strong');
        strong.textContent = data.review.autor;
        const st = document.createElement('span');
        st.className = 'stars-gold';
        st.textContent = '★'.repeat(data.review.calificacion) + '☆'.repeat(5 - data.review.calificacion);
        head.appendChild(strong);
        head.appendChild(st);
        art.appendChild(head);
        if (data.review.comentario) {
          const p = document.createElement('p');
          p.textContent = data.review.comentario;
          art.appendChild(p);
        }
        const t = document.createElement('time');
        t.textContent = String(data.review.fecha || '').slice(0, 10);
        art.appendChild(t);
        list.prepend(art);
      }
    });
  }

  const compForm = document.getElementById('complaint-form');
  if (compForm) {
    compForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const reasonEl = document.getElementById('complaint-reason');
      const detailsEl = document.getElementById('complaint-details');
      const fb = document.getElementById('complaint-feedback');
      if (fb) {
        fb.textContent = 'Enviando denuncia...';
        fb.className = 'form-feedback';
      }

      const res = await fetch(`/api/public/profile/${encodeURIComponent(slug)}/complaint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reasonEl ? reasonEl.value : '',
          details: detailsEl ? detailsEl.value.trim() : '',
          deviceFingerprint: getDeviceFingerprint(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (fb) {
          fb.textContent = data.error || 'No se pudo enviar.';
          fb.className = 'form-feedback is-error';
        }
        return;
      }
      if (fb) {
        fb.textContent = data.message || 'Reporte enviado.';
        fb.className = 'form-feedback is-ok';
      }
      if (detailsEl) detailsEl.value = '';
    });
  }
})();
