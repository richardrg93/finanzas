// ARGENTIDAD — Catálogo público para clientes (sin login, pedido directo por WhatsApp)
(() => {
  "use strict";

  const WA_NUMBER = "5492216905085";
  const sbUrl = window.SYNAUX_SUPABASE_URL;
  const sbKey = window.SYNAUX_SUPABASE_KEY;
  if (!window.supabase || !sbUrl || !sbKey) {
    document.getElementById("store-grid").innerHTML = `<div class="empty-state">Error de configuración.</div>`;
    return;
  }

  // Cliente público anónimo (no toca sesiones de Synaux ni de Argentidad Admin)
  const client = window.supabase.createClient(sbUrl, sbKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let products = [];
  let activeCategory = "";
  let cart = [];
  let activeDetail = null;
  let selectedSize = "";

  const searchEl = document.getElementById("store-search");
  const catsEl = document.getElementById("store-cats");
  const gridEl = document.getElementById("store-grid");

  const cartBar = document.getElementById("cart-bar");
  const cartBarCount = document.getElementById("cart-bar-count");
  const cartBarTotal = document.getElementById("cart-bar-total");
  const btnOpenCart = document.getElementById("btn-open-cart");

  const modalDetail = document.getElementById("modal-detail");
  const detailName = document.getElementById("detail-name");
  const detailCat = document.getElementById("detail-cat");
  const detailImg = document.getElementById("detail-img");
  const detailPrice = document.getElementById("detail-price");
  const detailDesc = document.getElementById("detail-desc");
  const detailSizesWrap = document.getElementById("detail-sizes-wrap");
  const detailSizes = document.getElementById("detail-sizes");
  const btnCloseDetail = document.getElementById("btn-close-detail");
  const btnDetailAdd = document.getElementById("btn-detail-add");
  const btnDetailWa = document.getElementById("btn-detail-wa");

  const modalCart = document.getElementById("modal-cart");
  const btnCloseCart = document.getElementById("btn-close-cart");
  const cartItemsList = document.getElementById("cart-items-list");
  const cartCustomerName = document.getElementById("cart-customer-name");
  const cartModalTotal = document.getElementById("cart-modal-total");
  const btnClearCart = document.getElementById("btn-clear-cart");
  const btnSendWa = document.getElementById("btn-send-wa");
  const toastWrap = document.getElementById("toast-wrap");

  const escapeHtml = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const fmtARS = (n) => {
    const val = Number(n || 0);
    const hasDecimals = Math.abs(val % 1) > 0.001;
    return (
      "$ " +
      val.toLocaleString("es-AR", {
        minimumFractionDigits: hasDecimals ? 2 : 0,
        maximumFractionDigits: 2,
      })
    );
  };

  const parseSizes = (tallesStr) =>
    String(tallesStr || "")
      .split(/[,/|-]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const showToast = (msg) => {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    toastWrap.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  };

  const openWhatsApp = (message) => {
    const url = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank", "noopener");
  };

  const renderCategories = () => {
    const cats = [...new Set(products.map((p) => (p.categoria || "General").trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es")
    );
    const allBtn = `<button type="button" class="cat-pill ${activeCategory === "" ? "active" : ""}" data-cat="">Todos (${products.length})</button>`;
    const btns = cats
      .map(
        (c) =>
          `<button type="button" class="cat-pill ${activeCategory === c ? "active" : ""}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`
      )
      .join("");
    catsEl.innerHTML = allBtn + btns;
  };

  const renderGrid = () => {
    const q = (searchEl.value || "").trim().toLowerCase();
    const filtered = products.filter((p) => {
      if (activeCategory && (p.categoria || "General").trim() !== activeCategory) return false;
      if (!q) return true;
      return `${p.nombre || ""} ${p.categoria || ""} ${p.talles || ""} ${p.descripcion || ""}`
        .toLowerCase()
        .includes(q);
    });

    if (!filtered.length) {
      gridEl.innerHTML = `<div class="empty-state">${
        products.length
          ? "No encontramos prendas con esa búsqueda."
          : "Próximamente vamos a estar subiendo nuestras prendas disponibles."
      }</div>`;
      return;
    }

    gridEl.innerHTML = `<div class="products-grid">${filtered
      .map((p) => {
        const sizes = parseSizes(p.talles);
        const imgHtml = p.imagen_url
          ? `<img src="${escapeHtml(p.imagen_url)}" alt="${escapeHtml(p.nombre)}" loading="lazy" />`
          : `<span class="prod-img-empty">ARGENTIDAD</span>`;
        return `
        <article class="prod-card">
          <div class="prod-img-wrap" data-open-detail="${escapeHtml(p.id)}">
            ${imgHtml}
            <span class="prod-cat-badge">${escapeHtml(p.categoria || "General")}</span>
          </div>
          <div class="prod-body">
            <div class="prod-name" data-open-detail="${escapeHtml(p.id)}">${escapeHtml(p.nombre)}</div>
            <div class="prod-price">${Number(p.precio || 0) > 0 ? fmtARS(p.precio) : "Consultar"}</div>
            ${p.descripcion ? `<div class="prod-desc">${escapeHtml(p.descripcion)}</div>` : ""}
            ${
              sizes.length
                ? `<div class="talles-row">${sizes.map((s) => `<span class="talle-chip">${escapeHtml(s)}</span>`).join("")}</div>`
                : ""
            }
            <div class="prod-actions">
              <button type="button" class="btn btn-dark btn-sm btn-add" data-quick-add="${escapeHtml(p.id)}">+ Sumar</button>
              <button type="button" class="btn btn-wa btn-sm btn-wa-ico" data-quick-wa="${escapeHtml(p.id)}" title="Pedir por WhatsApp" aria-label="Pedir por WhatsApp">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
              </button>
            </div>
          </div>
        </article>`;
      })
      .join("")}</div>`;
  };

  // Cart logic
  const updateCartBar = () => {
    const qty = cart.reduce((s, it) => s + it.qty, 0);
    const total = cart.reduce((s, it) => s + it.qty * Number(it.precio || 0), 0);
    cartBar.hidden = qty === 0;
    cartBarCount.textContent = `${qty} ${qty === 1 ? "prenda" : "prendas"} en tu pedido`;
    cartBarTotal.textContent = total > 0 ? fmtARS(total) : "A consultar";
  };

  const addToCart = (prod, size = "") => {
    const key = `${prod.id}__${size}`;
    const existing = cart.find((x) => x.key === key);
    if (existing) existing.qty += 1;
    else {
      cart.push({
        key,
        id: prod.id,
        nombre: prod.nombre,
        talle: size,
        precio: Number(prod.precio || 0),
        qty: 1,
      });
    }
    updateCartBar();
    showToast(`${prod.nombre}${size ? ` (${size})` : ""} sumado al pedido`);
  };

  const renderCartModal = () => {
    if (!cart.length) {
      cartItemsList.innerHTML = `<div class="empty-state" style="padding:20px;box-shadow:none">No tenés prendas agregadas.</div>`;
      cartModalTotal.textContent = "$ 0";
      btnSendWa.disabled = true;
      return;
    }
    btnSendWa.disabled = false;
    const total = cart.reduce((s, it) => s + it.qty * it.precio, 0);
    cartModalTotal.textContent = total > 0 ? fmtARS(total) : "A consultar";
    cartItemsList.innerHTML = cart
      .map(
        (it) => `
      <div class="cart-item-row">
        <div>
          <div style="font-weight:800;font-size:14px">${escapeHtml(it.nombre)}</div>
          <div style="font-size:12.5px;color:var(--muted)">${it.talle ? `Talle ${escapeHtml(it.talle)} · ` : ""}${it.precio > 0 ? fmtARS(it.precio * it.qty) : "Consultar"}</div>
        </div>
        <div class="cart-qty-ctrl">
          <button type="button" class="qty-btn" data-cart-dec="${escapeHtml(it.key)}">−</button>
          <strong style="min-width:20px;text-align:center">${it.qty}</strong>
          <button type="button" class="qty-btn" data-cart-inc="${escapeHtml(it.key)}">+</button>
        </div>
      </div>`
      )
      .join("");
  };

  // Detail modal
  const openDetail = (prod) => {
    activeDetail = prod;
    const sizes = parseSizes(prod.talles);
    selectedSize = sizes[0] || "";
    detailName.textContent = prod.nombre;
    detailCat.textContent = prod.categoria || "General";
    detailPrice.textContent = Number(prod.precio || 0) > 0 ? fmtARS(prod.precio) : "Consultar precio";
    detailDesc.textContent = prod.descripcion || "";
    detailDesc.hidden = !prod.descripcion;
    if (prod.imagen_url) {
      detailImg.src = prod.imagen_url;
      detailImg.alt = prod.nombre;
      detailImg.hidden = false;
    } else {
      detailImg.hidden = true;
    }
    if (sizes.length) {
      detailSizesWrap.hidden = false;
      detailSizes.innerHTML = sizes
        .map(
          (s) =>
            `<button type="button" class="size-opt ${s === selectedSize ? "active" : ""}" data-size="${escapeHtml(s)}">${escapeHtml(s)}</button>`
        )
        .join("");
    } else {
      detailSizesWrap.hidden = true;
      detailSizes.innerHTML = "";
    }
    modalDetail.hidden = false;
  };

  const closeDetail = () => {
    modalDetail.hidden = true;
    activeDetail = null;
  };

  detailSizes.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-size]");
    if (!btn) return;
    selectedSize = btn.dataset.size;
    detailSizes.querySelectorAll(".size-opt").forEach((b) => b.classList.toggle("active", b === btn));
  });

  btnCloseDetail.addEventListener("click", closeDetail);
  modalDetail.addEventListener("click", (e) => {
    if (e.target === modalDetail) closeDetail();
  });

  btnDetailAdd.addEventListener("click", () => {
    if (!activeDetail) return;
    addToCart(activeDetail, selectedSize);
    closeDetail();
  });

  btnDetailWa.addEventListener("click", () => {
    if (!activeDetail) return;
    const p = activeDetail;
    const msg = `Hola ARGENTIDAD! Quiero pedir:\n• ${p.nombre}${selectedSize ? ` (Talle ${selectedSize})` : ""}${
      Number(p.precio || 0) > 0 ? ` — ${fmtARS(p.precio)}` : ""
    }`;
    openWhatsApp(msg);
  });

  // Grid & Filter events
  searchEl.addEventListener("input", renderGrid);
  catsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cat]");
    if (!btn) return;
    activeCategory = btn.dataset.cat;
    renderCategories();
    renderGrid();
  });

  gridEl.addEventListener("click", (e) => {
    const openBtn = e.target.closest("[data-open-detail]");
    if (openBtn) {
      const prod = products.find((x) => x.id === openBtn.dataset.openDetail);
      if (prod) openDetail(prod);
      return;
    }
    const addBtn = e.target.closest("[data-quick-add]");
    if (addBtn) {
      const prod = products.find((x) => x.id === addBtn.dataset.quickAdd);
      if (!prod) return;
      const sizes = parseSizes(prod.talles);
      if (sizes.length > 1) openDetail(prod);
      else addToCart(prod, sizes[0] || "");
      return;
    }
    const waBtn = e.target.closest("[data-quick-wa]");
    if (waBtn) {
      const prod = products.find((x) => x.id === waBtn.dataset.quickWa);
      if (!prod) return;
      const sizes = parseSizes(prod.talles);
      if (sizes.length > 1) {
        openDetail(prod);
      } else {
        const msg = `Hola ARGENTIDAD! Quiero consultar/pedir:\n• ${prod.nombre}${sizes[0] ? ` (Talle ${sizes[0]})` : ""}${
          Number(prod.precio || 0) > 0 ? ` — ${fmtARS(prod.precio)}` : ""
        }`;
        openWhatsApp(msg);
      }
    }
  });

  // Cart Modal events
  btnOpenCart.addEventListener("click", () => {
    renderCartModal();
    modalCart.hidden = false;
  });
  btnCloseCart.addEventListener("click", () => (modalCart.hidden = true));
  modalCart.addEventListener("click", (e) => {
    if (e.target === modalCart) modalCart.hidden = true;
  });
  btnClearCart.addEventListener("click", () => {
    cart = [];
    updateCartBar();
    renderCartModal();
  });
  cartItemsList.addEventListener("click", (e) => {
    const inc = e.target.closest("[data-cart-inc]");
    if (inc) {
      const it = cart.find((x) => x.key === inc.dataset.cartInc);
      if (it) it.qty += 1;
      updateCartBar();
      renderCartModal();
      return;
    }
    const dec = e.target.closest("[data-cart-dec]");
    if (dec) {
      const idx = cart.findIndex((x) => x.key === dec.dataset.cartDec);
      if (idx >= 0) {
        cart[idx].qty -= 1;
        if (cart[idx].qty <= 0) cart.splice(idx, 1);
      }
      updateCartBar();
      renderCartModal();
    }
  });
  btnSendWa.addEventListener("click", () => {
    if (!cart.length) return;
    const customer = cartCustomerName.value.trim();
    const lines = cart.map((it) => {
      const sub = it.qty * it.precio;
      return `• ${it.qty}× ${it.nombre}${it.talle ? ` (Talle ${it.talle})` : ""}${sub > 0 ? ` — ${fmtARS(sub)}` : ""}`;
    });
    const total = cart.reduce((s, it) => s + it.qty * it.precio, 0);
    let msg = `Hola ARGENTIDAD!${customer ? ` Soy ${customer}.` : ""} Quiero hacer este pedido:\n\n${lines.join("\n")}`;
    if (total > 0) msg += `\n\nTotal estimado: ${fmtARS(total)}`;
    openWhatsApp(msg);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!modalDetail.hidden) closeDetail();
      else if (!modalCart.hidden) modalCart.hidden = true;
    }
  });

  // Load public catalog
  const loadProducts = async () => {
    gridEl.innerHTML = `<div class="empty-state">Cargando catálogo...</div>`;
    const { data, error } = await client
      .from("argentidad_catalogo")
      .select("id, nombre, categoria, descripcion, talles, precio, imagen_url")
      .eq("disponible", true)
      .order("created_at", { ascending: false });
    if (error) {
      gridEl.innerHTML = `<div class="empty-state">No se pudo cargar el catálogo. Intentá recargar.</div>`;
      return;
    }
    products = data || [];
    renderCategories();
    renderGrid();
  };

  loadProducts();
})();
