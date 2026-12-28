// Argentinad — Pedidos de ropa (sesión Supabase independiente de Synaux Finanzas)
(() => {
  "use strict";

  const sbUrl = window.SYNAUX_SUPABASE_URL;
  const sbKey = window.SYNAUX_SUPABASE_KEY;
  if (!window.supabase || !sbUrl || !sbKey) {
    alert("Error de configuración de Supabase.");
    return;
  }

  // Clave de sesión propia para que el login de Argentinad no interfiera con Synaux Finanzas
  const client = window.supabase.createClient(sbUrl, sbKey, {
    auth: {
      storageKey: "argentinad_sb_auth",
      persistSession: true,
      autoRefreshToken: true,
    },
  });

  const THEME_KEY = "argentinad_theme";
  const REMEMBER_KEY = "argentinad_remember_email";
  const SELECT_COLS = "id, fecha, cliente, pedido, talle, cantidad, precio, fecha_entrega, horario, items, pagado, created_at";

  let currentUser = null;
  let authMode = "login"; // "login" | "signup"
  let pedidos = [];
  let activeTab = "pendiente"; // "pendiente" | "pagado" | ""
  let editingId = null;
  let modalMode = "new"; // "new" | "edit"
  let draftItems = [];
  let itemModalTarget = null; // { kind: "draft", idx: number|null } | { kind: "order", orderId: string }
  let editingPersonKey = null;
  let pendingConfirmFn = null;

  // DOM
  const authScreen = document.getElementById("auth-screen");
  const appShell = document.getElementById("app-shell");
  const authSubtitle = document.getElementById("auth-subtitle");
  const formAuth = document.getElementById("form-auth");
  const authEmail = document.getElementById("auth-email");
  const authPass = document.getElementById("auth-pass");
  const authRemember = document.getElementById("auth-remember");
  const authRememberRow = document.getElementById("auth-remember-row");
  const authMsg = document.getElementById("auth-msg");
  const authSubmit = document.getElementById("auth-submit");
  const authToggleMode = document.getElementById("auth-toggle-mode");
  const authForgot = document.getElementById("auth-forgot");
  const btnPwToggle = document.getElementById("btn-pw-toggle");

  const userEmailPill = document.getElementById("user-email-pill");
  const btnTheme = document.getElementById("btn-theme");
  const btnLogout = document.getElementById("btn-logout");
  const btnRefresh = document.getElementById("btn-refresh");
  const btnNewPedido = document.getElementById("btn-new-pedido");
  const btnNewPedidoTop = document.getElementById("btn-new-pedido-top");
  const modalPedido = document.getElementById("modal-pedido");
  const btnClosePedido = document.getElementById("btn-close-pedido");

  const kpiCajaActual = document.getElementById("kpi-caja-actual");
  const kpiCajaSub = document.getElementById("kpi-caja-sub");
  const kpiMeDeben = document.getElementById("kpi-me-deben");
  const kpiDebenSub = document.getElementById("kpi-deben-sub");
  const kpiTotalPedidos = document.getElementById("kpi-total-pedidos");
  const kpiPersonasSub = document.getElementById("kpi-personas-sub");
  const kpiTotalPrendas = document.getElementById("kpi-total-prendas");

  const formPedido = document.getElementById("form-pedido");
  const formTitle = document.getElementById("form-title");
  const personFields = document.getElementById("arg-person-fields");
  const itemsSection = document.getElementById("arg-items-section");
  const itemsTitle = document.getElementById("arg-items-title");
  const pagadoRow = document.getElementById("arg-pagado-row");
  const inputCliente = document.getElementById("arg-cliente");
  const inputFechaEntrega = document.getElementById("arg-fecha-entrega");
  const inputHorario = document.getElementById("arg-horario");
  const inputPagado = document.getElementById("arg-pagado");
  const errCliente = document.getElementById("err-cliente");
  const errItems = document.getElementById("err-items");
  const itemsContainer = document.getElementById("arg-items-container");
  const btnAddItem = document.getElementById("btn-add-item");
  const subtotalPreview = document.getElementById("arg-subtotal-preview");
  const subtotalLabel = document.getElementById("arg-subtotal-label");
  const subtotalVal = document.getElementById("arg-subtotal-val");
  const clientesList = document.getElementById("arg-clientes-list");
  const btnSubmit = document.getElementById("btn-submit");
  const btnCancelEdit = document.getElementById("btn-cancel-edit");

  const modalPersona = document.getElementById("modal-persona");
  const formPersona = document.getElementById("form-persona");
  const inputPersonaNombre = document.getElementById("persona-nombre");
  const inputPersonaFecha = document.getElementById("persona-fecha");
  const inputPersonaHorario = document.getElementById("persona-horario");
  const errPersonaNombre = document.getElementById("err-persona-nombre");
  const btnClosePersona = document.getElementById("btn-close-persona");
  const btnCancelPersona = document.getElementById("btn-cancel-persona");
  const btnSavePersona = document.getElementById("btn-save-persona");

  const modalItem = document.getElementById("modal-item");
  const formItem = document.getElementById("form-item");
  const itemModalTitle = document.getElementById("item-modal-title");
  const itemModalSub = document.getElementById("item-modal-sub");
  const inputItemProducto = document.getElementById("modal-item-producto");
  const inputItemTalle = document.getElementById("modal-item-talle");
  const inputItemCantidad = document.getElementById("modal-item-cantidad");
  const inputItemPrecio = document.getElementById("modal-item-precio");
  const errItemProducto = document.getElementById("err-item-producto");
  const itemModalSubtotal = document.getElementById("modal-item-subtotal");
  const itemModalSubtotalVal = document.getElementById("modal-item-subtotal-val");
  const btnCloseItem = document.getElementById("btn-close-item");
  const btnCancelItem = document.getElementById("btn-cancel-item");
  const btnSaveItem = document.getElementById("btn-save-item");

  const searchInput = document.getElementById("arg-search");
  const tabsWrap = document.getElementById("arg-tabs");
  const tabCntPendiente = document.getElementById("tab-cnt-pendiente");
  const tabCntPagado = document.getElementById("tab-cnt-pagado");
  const tabCntTodos = document.getElementById("tab-cnt-todos");
  const summaryEl = document.getElementById("arg-summary");
  const listEl = document.getElementById("arg-list");

  const modalConfirm = document.getElementById("modal-confirm");
  const confirmText = document.getElementById("confirm-text");
  const confirmCancel = document.getElementById("confirm-cancel");
  const confirmOk = document.getElementById("confirm-ok");
  const toastWrap = document.getElementById("toast-wrap");

  // Helpers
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

  const isoToDmy = (iso) => {
    if (!iso) return "";
    const p = String(iso).slice(0, 10).split("-");
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso);
  };

  const localTodayIso = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  // Normaliza pedidos viejos (1 producto) y nuevos (múltiples productos en items[])
  const getOrderItems = (order) => {
    if (Array.isArray(order.items) && order.items.length > 0) {
      return order.items.map((it) => ({
        producto: String(it.producto || "").trim(),
        talle: String(it.talle || "").trim(),
        cantidad: Math.max(1, parseInt(it.cantidad, 10) || 1),
        precio: Math.max(0, Number(it.precio || 0)),
      }));
    }
    return [
      {
        producto: String(order.pedido || "").trim(),
        talle: String(order.talle || "").trim(),
        cantidad: Math.max(1, parseInt(order.cantidad, 10) || 1),
        precio: Math.max(0, Number(order.precio || 0)),
      },
    ];
  };

  const calcOrderTotal = (order) =>
    getOrderItems(order).reduce((sum, it) => sum + it.cantidad * it.precio, 0);

  const calcOrderQty = (order) =>
    getOrderItems(order).reduce((sum, it) => sum + it.cantidad, 0);

  const showToast = (msg) => {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    toastWrap.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  };

  const setAuthMessage = (text, isOk = false) => {
    authMsg.textContent = text;
    authMsg.className = `auth-msg ${isOk ? "ok" : "error"}`;
    authMsg.hidden = !text;
  };

  // Renderiza la lista compacta de productos en el Modal 1 (se agregan de a uno con el Modal 2)
  const updateSubtotalPreview = () => {
    const total = draftItems.reduce((sum, it) => sum + it.cantidad * it.precio, 0);
    const totalQty = draftItems.reduce((sum, it) => sum + it.cantidad, 0);
    if (draftItems.length > 0 && (total > 0 || draftItems.length > 0)) {
      subtotalLabel.textContent = `Total del pedido (${totalQty} ${totalQty === 1 ? "prenda" : "prendas"})`;
      subtotalVal.textContent = fmtARS(total);
      subtotalPreview.hidden = false;
    } else {
      subtotalPreview.hidden = true;
    }
  };

  const renderDraftItems = () => {
    if (!draftItems.length) {
      itemsContainer.innerHTML = `<div class="draft-items-empty">Todavía no agregaste productos.<br>Tocá <strong>«+ Agregar producto»</strong> para sumar el primero.</div>`;
      updateSubtotalPreview();
      return;
    }
    itemsContainer.innerHTML = draftItems
      .map((it, idx) => {
        const sub = it.cantidad * it.precio;
        const priceTxt = it.precio > 0 ? `<strong>${fmtARS(sub)}</strong>${it.cantidad > 1 ? ` (${it.cantidad} × ${fmtARS(it.precio)})` : ""}` : "Sin precio";
        return `
        <div class="draft-item-card">
          <div class="draft-item-info">
            <div class="draft-item-name">${escapeHtml(it.producto)}</div>
            <div class="draft-item-meta">
              ${it.talle ? `<span class="pill-tag">Talle ${escapeHtml(it.talle)}</span>` : ""}
              <span class="pill-tag">×${it.cantidad}</span>
              <span>${priceTxt}</span>
            </div>
          </div>
          <div class="draft-item-acts">
            <button type="button" class="btn btn-sm" data-edit-draft="${idx}" title="Editar producto" style="padding:4px 8px;font-size:0.76rem">Editar</button>
            <button type="button" class="btn btn-sm btn-danger" data-remove-draft="${idx}" title="Quitar producto" style="padding:4px 8px;font-size:0.76rem">✕</button>
          </div>
        </div>`;
      })
      .join("");
    updateSubtotalPreview();
  };

  const updateItemModalSubtotal = () => {
    const cant = Math.max(1, parseInt(inputItemCantidad.value, 10) || 1);
    const precio = Math.max(0, parseFloat(inputItemPrecio.value) || 0);
    if (precio > 0) {
      itemModalSubtotalVal.textContent = fmtARS(cant * precio);
      itemModalSubtotal.hidden = false;
    } else {
      itemModalSubtotal.hidden = true;
    }
  };

  const openItemModal = (target, item = null) => {
    itemModalTarget = target;
    inputItemProducto.classList.remove("is-error");
    inputItemCantidad.classList.remove("is-error");
    inputItemPrecio.classList.remove("is-error");
    errItemProducto.hidden = true;
    inputItemProducto.value = item?.producto || "";
    inputItemTalle.value = item?.talle || "";
    inputItemCantidad.value = String(Math.max(1, parseInt(item?.cantidad, 10) || 1));
    inputItemPrecio.value = Number(item?.precio || 0) > 0 ? String(item.precio) : "";
    const isEditingDraft = target.kind === "draft" && target.idx !== null;
    if (target.kind === "order") {
      const ord = pedidos.find((p) => p.id === target.orderId);
      itemModalTitle.textContent = "Agregar producto";
      itemModalSub.textContent = ord ? `Sumar al pedido de ${ord.cliente}` : "Cargá un solo producto a la vez.";
      btnSaveItem.textContent = "Agregar al pedido";
    } else if (isEditingDraft) {
      itemModalTitle.textContent = "Editar producto";
      itemModalSub.textContent = "Actualizá los datos de este producto.";
      btnSaveItem.textContent = "Guardar";
    } else {
      itemModalTitle.textContent = "Agregar producto";
      itemModalSub.textContent = "Cargá un solo producto a la vez.";
      btnSaveItem.textContent = "Agregar";
    }
    updateItemModalSubtotal();
    modalItem.hidden = false;
    setTimeout(() => inputItemProducto.focus(), 40);
  };

  const closeItemModal = () => {
    modalItem.hidden = true;
    itemModalTarget = null;
  };

  btnAddItem.addEventListener("click", () => {
    errItems.hidden = true;
    openItemModal({ kind: "draft", idx: null }, null);
  });

  btnCloseItem.addEventListener("click", closeItemModal);
  btnCancelItem.addEventListener("click", closeItemModal);
  modalItem.addEventListener("click", (e) => {
    if (e.target === modalItem) closeItemModal();
  });
  inputItemCantidad.addEventListener("input", updateItemModalSubtotal);
  inputItemPrecio.addEventListener("input", updateItemModalSubtotal);

  formItem.addEventListener("submit", async (e) => {
    e.preventDefault();
    inputItemProducto.classList.remove("is-error");
    inputItemCantidad.classList.remove("is-error");
    inputItemPrecio.classList.remove("is-error");
    errItemProducto.hidden = true;

    const producto = inputItemProducto.value.trim();
    const talle = inputItemTalle.value.trim();
    const cantidad = parseInt(inputItemCantidad.value, 10);
    const precioRaw = inputItemPrecio.value.trim();
    const precio = precioRaw === "" ? 0 : Number(precioRaw);

    if (!producto) {
      inputItemProducto.classList.add("is-error");
      errItemProducto.textContent = "Ingresá el nombre del producto";
      errItemProducto.hidden = false;
      inputItemProducto.focus();
      return;
    }
    if (!Number.isInteger(cantidad) || cantidad < 1) {
      inputItemCantidad.classList.add("is-error");
      errItemProducto.textContent = "La cantidad mínima es 1";
      errItemProducto.hidden = false;
      inputItemCantidad.focus();
      return;
    }
    if (!Number.isFinite(precio) || precio < 0) {
      inputItemPrecio.classList.add("is-error");
      errItemProducto.textContent = "El precio no puede ser negativo";
      errItemProducto.hidden = false;
      inputItemPrecio.focus();
      return;
    }

    const newItem = { producto, talle, cantidad, precio };
    if (!itemModalTarget) return;

    if (itemModalTarget.kind === "draft") {
      if (itemModalTarget.idx !== null) {
        draftItems[itemModalTarget.idx] = newItem;
      } else {
        draftItems.push(newItem);
      }
      errItems.hidden = true;
      renderDraftItems();
      closeItemModal();
      return;
    }

    // Agregar directo a un pedido ya existente
    const target = pedidos.find((x) => x.id === itemModalTarget.orderId);
    if (!target) {
      closeItemModal();
      return;
    }
    btnSaveItem.disabled = true;
    try {
      const combinedItems = [...getOrderItems(target), newItem];
      const totalQty = combinedItems.reduce((s, it) => s + it.cantidad, 0);
      const totalMoney = combinedItems.reduce((s, it) => s + it.cantidad * it.precio, 0);
      const summaryPedido = combinedItems.map((it) => it.producto).join(", ");
      const summaryTalle = [...new Set(combinedItems.map((it) => it.talle).filter(Boolean))].join(", ");
      const avgUnitPrice = totalQty > 0 ? Math.round((totalMoney / totalQty) * 100) / 100 : 0;

      const { data, error } = await client
        .from("argentinad_pedidos")
        .update({
          pedido: summaryPedido,
          talle: summaryTalle,
          cantidad: totalQty,
          precio: avgUnitPrice,
          items: combinedItems,
        })
        .eq("id", target.id)
        .select(SELECT_COLS)
        .single();
      if (error) throw error;
      const idx = pedidos.findIndex((x) => x.id === target.id);
      if (idx >= 0 && data) pedidos[idx] = data;
      closeItemModal();
      renderList();
      showToast(`Producto agregado a ${target.cliente}`);
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      btnSaveItem.disabled = false;
    }
  });

  itemsContainer.addEventListener("click", (e) => {
    const editBtn = e.target.closest("[data-edit-draft]");
    if (editBtn) {
      const idx = parseInt(editBtn.dataset.editDraft, 10);
      if (draftItems[idx]) openItemModal({ kind: "draft", idx }, draftItems[idx]);
      return;
    }
    const rmBtn = e.target.closest("[data-remove-draft]");
    if (!rmBtn) return;
    const idx = parseInt(rmBtn.dataset.removeDraft, 10);
    if (!Number.isNaN(idx)) {
      draftItems.splice(idx, 1);
      renderDraftItems();
    }
  });

  // Theme
  const applyTheme = (theme) => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch (_) {}
  };
  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === "dark" || savedTheme === "light") applyTheme(savedTheme);
  } catch (_) {}
  btnTheme.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  // Auth UI
  try {
    const savedEmail = localStorage.getItem(REMEMBER_KEY);
    if (savedEmail) authEmail.value = savedEmail;
  } catch (_) {}

  btnPwToggle.addEventListener("click", () => {
    authPass.type = authPass.type === "password" ? "text" : "password";
  });

  const setAuthMode = (mode) => {
    authMode = mode;
    const isLogin = mode === "login";
    authSubmit.textContent = isLogin ? "Iniciar sesión" : "Crear cuenta";
    authToggleMode.textContent = isLogin
      ? "¿No tenés cuenta? Crear cuenta"
      : "¿Ya tenés cuenta? Iniciar sesión";
    authSubtitle.textContent = isLogin
      ? "Iniciá sesión en la cuenta de pedidos"
      : "Creá una cuenta propia para Argentinad";
    authPass.setAttribute("autocomplete", isLogin ? "current-password" : "new-password");
    authRememberRow.hidden = !isLogin;
    authForgot.hidden = !isLogin;
    setAuthMessage("");
  };

  authToggleMode.addEventListener("click", () => {
    setAuthMode(authMode === "login" ? "signup" : "login");
  });

  authForgot.addEventListener("click", async () => {
    const email = authEmail.value.trim();
    if (!email) {
      setAuthMessage("Ingresá tu email arriba para recuperar la contraseña.");
      authEmail.focus();
      return;
    }
    setAuthMessage("");
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname,
    });
    if (error) {
      setAuthMessage(error.message);
    } else {
      setAuthMessage("Te enviamos un enlace para restablecer la contraseña.", true);
    }
  });

  formAuth.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = authEmail.value.trim();
    const password = authPass.value;
    if (!email || !password) return;

    setAuthMessage("");
    authSubmit.disabled = true;
    try {
      if (authMode === "login") {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        try {
          if (authRemember.checked) localStorage.setItem(REMEMBER_KEY, email);
          else localStorage.removeItem(REMEMBER_KEY);
        } catch (_) {}
      } else {
        const { data, error } = await client.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) {
          setAuthMessage("Cuenta creada. Revisá tu email para confirmarla e iniciá sesión.", true);
          setAuthMode("login");
        }
      }
    } catch (err) {
      const msg = String(err?.message || err);
      if (/invalid login credentials/i.test(msg)) {
        setAuthMessage("Email o contraseña incorrectos.");
      } else if (/already registered/i.test(msg)) {
        setAuthMessage("Ese email ya está registrado. Probá iniciar sesión.");
      } else {
        setAuthMessage(msg);
      }
    } finally {
      authSubmit.disabled = false;
    }
  });

  btnLogout.addEventListener("click", async () => {
    await client.auth.signOut();
  });

  // Pedidos CRUD
  const loadPedidos = async (silent = false) => {
    if (!currentUser) return;
    if (!silent) {
      listEl.innerHTML = `<div class="empty-state">Cargando pedidos...</div>`;
    }
    const { data, error } = await client
      .from("argentinad_pedidos")
      .select(SELECT_COLS)
      .order("created_at", { ascending: false });
    if (error) {
      showToast(`Error al cargar: ${error.message}`);
      listEl.innerHTML = `<div class="empty-state">No se pudieron cargar los pedidos.</div>`;
      return;
    }
    pedidos = data || [];
    renderList();
  };

  const renderItemLineHtml = (it) => {
    const sub = it.cantidad * it.precio;
    const pricePart =
      it.precio > 0
        ? `<span class="muted">${fmtARS(sub)}${it.cantidad > 1 ? ` (${it.cantidad} × ${fmtARS(it.precio)})` : ""}</span>`
        : "";
    return `
      <div class="prod-line">
        <strong>${escapeHtml(it.producto)}</strong>
        ${it.talle ? `<span class="pill-tag">Talle ${escapeHtml(it.talle)}</span>` : ""}
        <span class="pill-tag">×${it.cantidad}</span>
        ${pricePart}
      </div>
    `;
  };

  const renderList = () => {
    // KPI globales: Caja actual (pagados) vs Me deben (pendientes)
    const pagadosList = pedidos.filter((p) => Boolean(p.pagado));
    const pendientesList = pedidos.filter((p) => !p.pagado);
    const cajaActual = pagadosList.reduce((sum, p) => sum + calcOrderTotal(p), 0);
    const meDeben = pendientesList.reduce((sum, p) => sum + calcOrderTotal(p), 0);
    const totalPrendas = pedidos.reduce((sum, p) => sum + calcOrderQty(p), 0);
    const totalPersonas = new Set(
      pedidos.map((p) => (p.cliente || "").trim().toLowerCase()).filter(Boolean)
    ).size;

    kpiCajaActual.textContent = fmtARS(cajaActual);
    kpiCajaSub.textContent = `${pagadosList.length} ${pagadosList.length === 1 ? "pagado" : "pagados"}`;
    kpiMeDeben.textContent = fmtARS(meDeben);
    kpiDebenSub.textContent = `${pendientesList.length} ${pendientesList.length === 1 ? "pendiente" : "pendientes"}`;
    kpiTotalPedidos.textContent = String(pedidos.length);
    kpiPersonasSub.textContent = `${totalPersonas} ${totalPersonas === 1 ? "persona" : "personas"}`;
    kpiTotalPrendas.textContent = String(totalPrendas);

    // Autocompletado de nombres
    const uniqueClients = [...new Set(pedidos.map((p) => (p.cliente || "").trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es")
    );
    clientesList.innerHTML = uniqueClients.map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");

    // Contadores de pestañas
    if (tabCntPendiente) tabCntPendiente.textContent = String(pendientesList.length);
    if (tabCntPagado) tabCntPagado.textContent = String(pagadosList.length);
    if (tabCntTodos) tabCntTodos.textContent = String(pedidos.length);
    if (tabsWrap) {
      tabsWrap.querySelectorAll("[data-arg-tab]").forEach((btn) => {
        const isAct = btn.dataset.argTab === activeTab;
        btn.classList.toggle("active", isAct);
        btn.setAttribute("aria-selected", isAct ? "true" : "false");
      });
    }

    const q = (searchInput.value || "").trim().toLowerCase();
    const estadoVal = activeTab;
    const filtered = pedidos.filter((p) => {
      if (estadoVal === "pagado" && !p.pagado) return false;
      if (estadoVal === "pendiente" && p.pagado) return false;
      if (!q) return true;
      const itemsText = getOrderItems(p)
        .map((it) => `${it.producto} ${it.talle}`)
        .join(" ");
      const estadoTxt = p.pagado ? "pagado entregado" : "pendiente debe";
      return `${p.cliente || ""} ${itemsText} ${isoToDmy(p.fecha_entrega)} ${p.horario || ""} ${isoToDmy(p.fecha)} ${estadoTxt}`
        .toLowerCase()
        .includes(q);
    });

    const filteredCaja = filtered.filter((p) => p.pagado).reduce((sum, p) => sum + calcOrderTotal(p), 0);
    const filteredDeben = filtered.filter((p) => !p.pagado).reduce((sum, p) => sum + calcOrderTotal(p), 0);
    const filteredPrendas = filtered.reduce((sum, p) => sum + calcOrderQty(p), 0);

    summaryEl.innerHTML = `
      <span><strong>${filtered.length}</strong> ${filtered.length === 1 ? "pedido" : "pedidos"}${q || estadoVal ? ` (de ${pedidos.length})` : ""}</span>
      <span><strong>${filteredPrendas}</strong> ${filteredPrendas === 1 ? "prenda" : "prendas"}</span>
      <span>Caja: <strong class="money-ok">${fmtARS(filteredCaja)}</strong></span>
      <span>Me deben: <strong class="money-warn">${fmtARS(filteredDeben)}</strong></span>
    `;

    if (!filtered.length) {
      const emptyMsg = !pedidos.length
        ? "Todavía no cargaste pedidos. Tocá «Nuevo pedido» para empezar."
        : q
          ? "No hay pedidos que coincidan con tu búsqueda."
          : activeTab === "pendiente"
            ? "¡Al día! No hay pedidos pendientes."
            : activeTab === "pagado"
              ? "Todavía no hay pedidos entregados."
              : "No hay pedidos para mostrar.";
      listEl.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
      return;
    }

    const fmtEntrega = (p) => {
      const f = isoToDmy(p.fecha_entrega);
      const h = (p.horario || "").trim();
      if (f && h) return `${f} · ${h}`;
      if (f) return f;
      if (h) return h;
      return "—";
    };

    // Agrupar pedidos por cliente (manteniendo orden de aparición más reciente)
    const groupsMap = new Map();
    filtered.forEach((p) => {
      const rawName = (p.cliente || "Sin nombre").trim() || "Sin nombre";
      const key = rawName.toLowerCase();
      if (!groupsMap.has(key)) {
        groupsMap.set(key, { name: rawName, orders: [] });
      }
      groupsMap.get(key).orders.push(p);
    });

    const groupsHtml = [...groupsMap.values()]
      .map((grp) => {
        const grpTotal = grp.orders.reduce((s, p) => s + calcOrderTotal(p), 0);
        const grpPending = grp.orders.filter((p) => !p.pagado).reduce((s, p) => s + calcOrderTotal(p), 0);
        const grpQty = grp.orders.reduce((s, p) => s + calcOrderQty(p), 0);
        const allPaid = grp.orders.every((p) => Boolean(p.pagado));
        const statusPill = allPaid
          ? `<span class="client-status-pill ok">✓ Al día</span>`
          : `<span class="client-status-pill warn">Debe ${fmtARS(grpPending)}</span>`;

        const ordersHtml = grp.orders
          .map((p) => {
            const items = getOrderItems(p);
            const total = calcOrderTotal(p);
            const qty = calcOrderQty(p);
            const entrega = fmtEntrega(p);
            const isPaid = Boolean(p.pagado);
            return `
          <article class="order-card">
            <div class="order-card-top">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span class="status-badge ${isPaid ? "pagado" : "pendiente"}">${isPaid ? "✓ Pagado" : "Pendiente"}</span>
                <span class="muted">${qty} ${qty === 1 ? "prenda" : "prendas"}${entrega !== "—" ? ` · Entrega: ${escapeHtml(entrega)}` : ""}</span>
              </div>
              <div class="order-card-price" style="color:${isPaid ? "var(--ok)" : "var(--warn)"}">${total > 0 ? fmtARS(total) : "Sin precio"}</div>
            </div>
            <div class="order-card-items">
              ${items.map(renderItemLineHtml).join("")}
            </div>
            <div class="order-card-actions">
              <button type="button" class="btn btn-sm ${isPaid ? "btn-warn" : "btn-ok"}" data-toggle-paid="${escapeHtml(p.id)}">${isPaid ? "Volver a pendiente" : "✓ Entregado / Pagado"}</button>
              <button type="button" class="btn btn-sm btn-soft" data-add-prod="${escapeHtml(p.id)}">+ Producto</button>
              <button type="button" class="btn btn-sm" data-edit="${escapeHtml(p.id)}">Editar</button>
              <button type="button" class="btn btn-sm btn-danger" data-del="${escapeHtml(p.id)}">Eliminar</button>
            </div>
          </article>`;
          })
          .join("");

        return `
        <details class="client-group" open>
          <summary class="client-group-head">
            <div class="client-head-left">
              <svg class="client-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
              <span class="client-name">${escapeHtml(grp.name)}</span>
              <span class="client-count-pill">${grp.orders.length} ${grp.orders.length === 1 ? "pedido" : "pedidos"} · ${grpQty} ${grpQty === 1 ? "prenda" : "prendas"}</span>
            </div>
            <div class="client-head-right">
              ${statusPill}
              <span class="client-total">${fmtARS(grpTotal)}</span>
              <button type="button" class="btn-head-edit" data-edit-person="${escapeHtml(grp.name.toLowerCase())}">Editar persona</button>
            </div>
          </summary>
          <div class="client-group-body">
            ${ordersHtml}
          </div>
        </details>`;
      })
      .join("");

    listEl.innerHTML = `<div class="clients-list">${groupsHtml}</div>`;
  };

  const clearErrors = () => {
    inputCliente.classList.remove("is-error");
    errCliente.hidden = true;
    errItems.hidden = true;
    itemsContainer.querySelectorAll(".is-error").forEach((el) => el.classList.remove("is-error"));
  };

  const resetForm = () => {
    editingId = null;
    modalMode = "new";
    draftItems = [];
    formPedido.reset();
    inputPagado.checked = false;
    personFields.hidden = false;
    pagadoRow.hidden = false;
    itemsSection.style.marginTop = "";
    itemsSection.style.paddingTop = "";
    itemsSection.style.borderTop = "";
    itemsTitle.textContent = "Productos del pedido";
    renderDraftItems();
    clearErrors();
    formTitle.textContent = "Nuevo pedido";
    btnSubmit.textContent = "Guardar pedido";
  };

  const openNewPedidoModal = () => {
    resetForm();
    modalPedido.hidden = false;
    setTimeout(() => inputCliente.focus(), 40);
  };

  const closePedidoModal = () => {
    closeItemModal();
    modalPedido.hidden = true;
    resetForm();
  };

  const startAddProduct = (item) => {
    openItemModal({ kind: "order", orderId: item.id }, null);
  };

  const startEdit = (item) => {
    resetForm();
    editingId = item.id;
    modalMode = "edit";
    inputCliente.value = item.cliente || "";
    inputFechaEntrega.value = item.fecha_entrega ? String(item.fecha_entrega).slice(0, 10) : "";
    inputHorario.value = item.horario || "";
    inputPagado.checked = Boolean(item.pagado);
    draftItems = getOrderItems(item);
    renderDraftItems();
    formTitle.textContent = `Editar pedido · ${item.cliente}`;
    btnSubmit.textContent = "Guardar cambios";
    modalPedido.hidden = false;
    setTimeout(() => inputCliente.focus(), 50);
  };

  const openEditPersonModal = (personKey) => {
    const personOrders = pedidos.filter((p) => ((p.cliente || "").trim().toLowerCase() || "sin nombre") === personKey);
    if (!personOrders.length) return;
    editingPersonKey = personKey;
    const latest = personOrders[0];
    inputPersonaNombre.value = latest.cliente || "";
    inputPersonaFecha.value = latest.fecha_entrega ? String(latest.fecha_entrega).slice(0, 10) : "";
    inputPersonaHorario.value = latest.horario || "";
    inputPersonaNombre.classList.remove("is-error");
    errPersonaNombre.hidden = true;
    modalPersona.hidden = false;
    setTimeout(() => inputPersonaNombre.focus(), 40);
  };

  const closeEditPersonModal = () => {
    modalPersona.hidden = true;
    editingPersonKey = null;
  };

  btnClosePersona.addEventListener("click", closeEditPersonModal);
  btnCancelPersona.addEventListener("click", closeEditPersonModal);
  modalPersona.addEventListener("click", (e) => {
    if (e.target === modalPersona) closeEditPersonModal();
  });

  formPersona.addEventListener("submit", async (e) => {
    e.preventDefault();
    inputPersonaNombre.classList.remove("is-error");
    errPersonaNombre.hidden = true;
    const newName = inputPersonaNombre.value.trim();
    const newFecha = inputPersonaFecha.value.trim() || null;
    const newHorario = inputPersonaHorario.value.trim();
    if (!newName) {
      inputPersonaNombre.classList.add("is-error");
      errPersonaNombre.textContent = "Ingresá el nombre de la persona";
      errPersonaNombre.hidden = false;
      inputPersonaNombre.focus();
      return;
    }
    const targets = pedidos.filter((p) => ((p.cliente || "").trim().toLowerCase() || "sin nombre") === editingPersonKey);
    if (!targets.length) {
      closeEditPersonModal();
      return;
    }
    btnSavePersona.disabled = true;
    try {
      const ids = targets.map((t) => t.id);
      const { error } = await client
        .from("argentinad_pedidos")
        .update({ cliente: newName, fecha_entrega: newFecha, horario: newHorario })
        .in("id", ids);
      if (error) throw error;
      targets.forEach((t) => {
        t.cliente = newName;
        t.fecha_entrega = newFecha;
        t.horario = newHorario;
      });
      closeEditPersonModal();
      renderList();
      showToast(`Datos de ${newName} actualizados`);
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      btnSavePersona.disabled = false;
    }
  });

  btnNewPedido.addEventListener("click", openNewPedidoModal);
  btnNewPedidoTop.addEventListener("click", openNewPedidoModal);
  btnClosePedido.addEventListener("click", closePedidoModal);
  btnCancelEdit.addEventListener("click", closePedidoModal);
  modalPedido.addEventListener("click", (e) => {
    if (e.target === modalPedido) closePedidoModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!modalConfirm.hidden) closeConfirm();
      else if (!modalItem.hidden) closeItemModal();
      else if (!modalPersona.hidden) closeEditPersonModal();
      else if (!modalPedido.hidden) closePedidoModal();
    }
  });
  searchInput.addEventListener("input", renderList);
  tabsWrap?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-arg-tab]");
    if (!btn) return;
    activeTab = btn.dataset.argTab;
    renderList();
  });
  btnRefresh.addEventListener("click", () => loadPedidos(false));

  formPedido.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors();

    const cliente = inputCliente.value.trim();
    const fecha_entrega = inputFechaEntrega.value.trim() || null;
    const horario = inputHorario.value.trim();
    const pagado = Boolean(inputPagado.checked);

    let firstBad = null;
    if (!cliente) {
      inputCliente.classList.add("is-error");
      errCliente.textContent = "Ingresá quién hizo el pedido";
      errCliente.hidden = false;
      firstBad = inputCliente;
    }

    if (!draftItems.length) {
      errItems.textContent = "Agregá al menos un producto tocando «+ Agregar producto».";
      errItems.hidden = false;
      firstBad = firstBad || btnAddItem;
    }

    if (firstBad) {
      firstBad.focus();
      return;
    }

    btnSubmit.disabled = true;
    try {
      const items = draftItems.map((it) => ({ ...it }));
      const totalQty = items.reduce((s, it) => s + it.cantidad, 0);
      const totalMoney = items.reduce((s, it) => s + it.cantidad * it.precio, 0);
      const summaryPedido = items.map((it) => it.producto).join(", ");
      const summaryTalle = [...new Set(items.map((it) => it.talle).filter(Boolean))].join(", ");
      const avgUnitPrice = totalQty > 0 ? Math.round((totalMoney / totalQty) * 100) / 100 : 0;

      if (editingId) {
        const { data, error } = await client
          .from("argentinad_pedidos")
          .update({
            cliente,
            pedido: summaryPedido,
            talle: summaryTalle,
            cantidad: totalQty,
            precio: avgUnitPrice,
            fecha_entrega,
            horario,
            items,
            pagado,
          })
          .eq("id", editingId)
          .select(SELECT_COLS)
          .single();
        if (error) throw error;
        const idx = pedidos.findIndex((x) => x.id === editingId);
        if (idx >= 0 && data) pedidos[idx] = data;
        closePedidoModal();
        renderList();
        showToast(`Pedido de ${cliente} actualizado`);
      } else {
        const { data, error } = await client
          .from("argentinad_pedidos")
          .insert({
            user_id: currentUser.id,
            fecha: localTodayIso(),
            cliente,
            pedido: summaryPedido,
            talle: summaryTalle,
            cantidad: totalQty,
            precio: avgUnitPrice,
            fecha_entrega,
            horario,
            items,
            pagado,
          })
          .select(SELECT_COLS)
          .single();
        if (error) throw error;
        pedidos.unshift(data);
        closePedidoModal();
        renderList();
        showToast(`Pedido de ${cliente} agregado`);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      btnSubmit.disabled = false;
    }
  });

  // Table & card actions
  listEl.addEventListener("click", async (e) => {
    const editPersonBtn = e.target.closest("[data-edit-person]");
    if (editPersonBtn) {
      e.preventDefault();
      e.stopPropagation();
      openEditPersonModal(editPersonBtn.dataset.editPerson);
      return;
    }
    const paidBtn = e.target.closest("[data-toggle-paid]");
    if (paidBtn) {
      const target = pedidos.find((x) => x.id === paidBtn.dataset.togglePaid);
      if (!target) return;
      const nextPaid = !Boolean(target.pagado);
      paidBtn.disabled = true;
      const { error } = await client
        .from("argentinad_pedidos")
        .update({ pagado: nextPaid })
        .eq("id", target.id);
      if (error) {
        paidBtn.disabled = false;
        showToast(`Error: ${error.message}`);
        return;
      }
      target.pagado = nextPaid;
      renderList();
      showToast(
        nextPaid
          ? `Pedido de ${target.cliente} marcado como Pagado (sumado a Caja actual)`
          : `Pedido de ${target.cliente} vuelto a Pendiente (Me deben)`
      );
      return;
    }
    const addProdBtn = e.target.closest("[data-add-prod]");
    if (addProdBtn) {
      const target = pedidos.find((x) => x.id === addProdBtn.dataset.addProd);
      if (target) startAddProduct(target);
      return;
    }
    const editBtn = e.target.closest("[data-edit]");
    if (editBtn) {
      const target = pedidos.find((x) => x.id === editBtn.dataset.edit);
      if (target) startEdit(target);
      return;
    }
    const delBtn = e.target.closest("[data-del]");
    if (delBtn) {
      const target = pedidos.find((x) => x.id === delBtn.dataset.del);
      if (!target) return;
      const qty = calcOrderQty(target);
      confirmText.textContent = `¿Querés eliminar el pedido de ${target.cliente} (${qty} ${qty === 1 ? "prenda" : "prendas"})?`;
      pendingConfirmFn = async () => {
        const { error } = await client
          .from("argentinad_pedidos")
          .delete()
          .eq("id", target.id);
        if (error) {
          showToast(`Error al eliminar: ${error.message}`);
          return;
        }
        if (editingId === target.id) resetForm();
        pedidos = pedidos.filter((x) => x.id !== target.id);
        renderList();
        showToast("Pedido eliminado");
      };
      modalConfirm.hidden = false;
    }
  });

  const closeConfirm = () => {
    modalConfirm.hidden = true;
    pendingConfirmFn = null;
  };
  confirmCancel.addEventListener("click", closeConfirm);
  modalConfirm.addEventListener("click", (e) => {
    if (e.target === modalConfirm) closeConfirm();
  });
  confirmOk.addEventListener("click", async () => {
    const fn = pendingConfirmFn;
    closeConfirm();
    if (fn) await fn();
  });

  // Session handling
  const applySession = (session) => {
    currentUser = session?.user || null;
    if (currentUser) {
      authScreen.hidden = true;
      appShell.hidden = false;
      userEmailPill.textContent = currentUser.email || "";
      closePedidoModal();
      loadPedidos(false);
    } else {
      appShell.hidden = true;
      authScreen.hidden = false;
      pedidos = [];
      closePedidoModal();
    }
  };

  client.auth.onAuthStateChange((_event, session) => {
    applySession(session);
  });

  client.auth.getSession().then(({ data }) => {
    applySession(data.session);
  });
})();
