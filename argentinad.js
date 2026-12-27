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
  const SELECT_COLS = "id, fecha, cliente, pedido, talle, cantidad, precio, fecha_entrega, horario, created_at";

  let currentUser = null;
  let authMode = "login"; // "login" | "signup"
  let pedidos = [];
  let editingId = null;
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

  const kpiTotalPlata = document.getElementById("kpi-total-plata");
  const kpiPlataSub = document.getElementById("kpi-plata-sub");
  const kpiTotalPedidos = document.getElementById("kpi-total-pedidos");
  const kpiPersonasSub = document.getElementById("kpi-personas-sub");
  const kpiTotalPrendas = document.getElementById("kpi-total-prendas");

  const formPedido = document.getElementById("form-pedido");
  const formTitle = document.getElementById("form-title");
  const inputCliente = document.getElementById("arg-cliente");
  const inputPedido = document.getElementById("arg-pedido");
  const inputTalle = document.getElementById("arg-talle");
  const inputCantidad = document.getElementById("arg-cantidad");
  const inputPrecio = document.getElementById("arg-precio");
  const inputFechaEntrega = document.getElementById("arg-fecha-entrega");
  const inputHorario = document.getElementById("arg-horario");
  const errCliente = document.getElementById("err-cliente");
  const errPedido = document.getElementById("err-pedido");
  const errCantidad = document.getElementById("err-cantidad");
  const errPrecio = document.getElementById("err-precio");
  const subtotalPreview = document.getElementById("arg-subtotal-preview");
  const subtotalVal = document.getElementById("arg-subtotal-val");
  const clientesList = document.getElementById("arg-clientes-list");
  const btnSubmit = document.getElementById("btn-submit");
  const btnCancelEdit = document.getElementById("btn-cancel-edit");

  const searchInput = document.getElementById("arg-search");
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

  const calcSubtotal = (item) => {
    const cant = Math.max(1, Number(item.cantidad || 1));
    const precio = Math.max(0, Number(item.precio || 0));
    return cant * precio;
  };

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

  const updateSubtotalPreview = () => {
    const cant = Math.max(1, parseInt(inputCantidad.value, 10) || 1);
    const precio = Math.max(0, parseFloat(inputPrecio.value) || 0);
    if (precio > 0) {
      subtotalVal.textContent = `${fmtARS(cant * precio)}${cant > 1 ? ` (${cant} × ${fmtARS(precio)})` : ""}`;
      subtotalPreview.hidden = false;
    } else {
      subtotalPreview.hidden = true;
    }
  };
  inputCantidad.addEventListener("input", updateSubtotalPreview);
  inputPrecio.addEventListener("input", updateSubtotalPreview);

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

  const renderList = () => {
    // KPI totales globales (plata que hice)
    const totalPlata = pedidos.reduce((sum, p) => sum + calcSubtotal(p), 0);
    const totalPrendas = pedidos.reduce((sum, p) => sum + Math.max(1, Number(p.cantidad || 1)), 0);
    const totalPersonas = new Set(
      pedidos.map((p) => (p.cliente || "").trim().toLowerCase()).filter(Boolean)
    ).size;

    kpiTotalPlata.textContent = fmtARS(totalPlata);
    kpiPlataSub.textContent =
      pedidos.length === 0
        ? "Sumá tu primer pedido con precio"
        : `Acumulado en ${pedidos.length} ${pedidos.length === 1 ? "pedido" : "pedidos"}`;
    kpiTotalPedidos.textContent = String(pedidos.length);
    kpiPersonasSub.textContent = `${totalPersonas} ${totalPersonas === 1 ? "persona" : "personas"}`;
    kpiTotalPrendas.textContent = String(totalPrendas);

    // Autocompletado de nombres
    const uniqueClients = [...new Set(pedidos.map((p) => (p.cliente || "").trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es")
    );
    clientesList.innerHTML = uniqueClients.map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");

    const q = (searchInput.value || "").trim().toLowerCase();
    const filtered = pedidos.filter((p) => {
      if (!q) return true;
      return `${p.cliente || ""} ${p.pedido || ""} ${p.talle || ""} ${isoToDmy(p.fecha_entrega)} ${p.horario || ""} ${isoToDmy(p.fecha)}`
        .toLowerCase()
        .includes(q);
    });

    const filteredPlata = filtered.reduce((sum, p) => sum + calcSubtotal(p), 0);
    const filteredPrendas = filtered.reduce((sum, p) => sum + Math.max(1, Number(p.cantidad || 1)), 0);

    summaryEl.innerHTML = `
      <span><strong>${filtered.length}</strong> ${filtered.length === 1 ? "pedido" : "pedidos"}${q ? ` (de ${pedidos.length})` : ""}</span>
      <span><strong>${filteredPrendas}</strong> ${filteredPrendas === 1 ? "prenda" : "prendas"}</span>
      <span>Total${q ? " filtrado" : ""}: <strong class="money-ok">${fmtARS(filteredPlata)}</strong></span>
    `;

    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state">${
        pedidos.length
          ? "No hay pedidos que coincidan con la búsqueda."
          : "Todavía no cargaste pedidos. Completá los datos arriba para empezar."
      }</div>`;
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

    const tableHtml = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Quién pidió</th>
              <th>Producto</th>
              <th>Talle</th>
              <th>Cant.</th>
              <th>Entrega / Horario</th>
              <th class="right">Precio / Total</th>
              <th class="right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((p) => {
                const cant = Math.max(1, Number(p.cantidad || 1));
                const precio = Number(p.precio || 0);
                const sub = cant * precio;
                const priceDetail =
                  precio > 0
                    ? `<div class="money">${fmtARS(sub)}</div>${
                        cant > 1 ? `<div class="muted">${cant} × ${fmtARS(precio)}</div>` : ""
                      }`
                    : `<span class="muted">—</span>`;
                return `
              <tr>
                <td><strong>${escapeHtml(p.cliente)}</strong></td>
                <td>${escapeHtml(p.pedido)}</td>
                <td>${p.talle ? `<span class="pill-tag">${escapeHtml(p.talle)}</span>` : `<span class="muted">—</span>`}</td>
                <td><strong>${cant}</strong></td>
                <td class="muted">${escapeHtml(fmtEntrega(p))}</td>
                <td class="right">${priceDetail}</td>
                <td>
                  <div class="actions-cell">
                    <button type="button" class="btn btn-sm" data-edit="${escapeHtml(p.id)}">Editar</button>
                    <button type="button" class="btn btn-sm btn-danger" data-del="${escapeHtml(p.id)}">Eliminar</button>
                  </div>
                </td>
              </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    const mobileCardsHtml = `
      <div class="mobile-cards">
        ${filtered
          .map((p) => {
            const cant = Math.max(1, Number(p.cantidad || 1));
            const precio = Number(p.precio || 0);
            const sub = cant * precio;
            const entrega = fmtEntrega(p);
            return `
          <article class="order-card">
            <div class="order-card-top">
              <div class="order-card-client">${escapeHtml(p.cliente)}</div>
              <div class="order-card-price">${precio > 0 ? fmtARS(sub) : "Sin precio"}</div>
            </div>
            <div class="order-card-prod">${escapeHtml(p.pedido)}</div>
            <div class="order-card-meta">
              ${p.talle ? `<span class="pill-tag">Talle ${escapeHtml(p.talle)}</span>` : ""}
              <span class="pill-tag">Cant: ${cant}</span>
              ${cant > 1 && precio > 0 ? `<span>(${fmtARS(precio)} c/u)</span>` : ""}
              ${entrega !== "—" ? `<span>Entrega: ${escapeHtml(entrega)}</span>` : ""}
            </div>
            <div class="order-card-actions">
              <button type="button" class="btn btn-sm" data-edit="${escapeHtml(p.id)}">Editar</button>
              <button type="button" class="btn btn-sm btn-danger" data-del="${escapeHtml(p.id)}">Eliminar</button>
            </div>
          </article>`;
          })
          .join("")}
      </div>
    `;

    listEl.innerHTML = tableHtml + mobileCardsHtml;
  };

  const clearErrors = () => {
    [inputCliente, inputPedido, inputCantidad, inputPrecio].forEach((el) => el.classList.remove("is-error"));
    [errCliente, errPedido, errCantidad, errPrecio].forEach((el) => (el.hidden = true));
  };

  const resetForm = () => {
    editingId = null;
    formPedido.reset();
    inputCantidad.value = "1";
    clearErrors();
    updateSubtotalPreview();
    formTitle.textContent = "Nuevo pedido";
    btnSubmit.textContent = "Agregar pedido";
    btnCancelEdit.hidden = true;
  };

  const startEdit = (item) => {
    editingId = item.id;
    clearErrors();
    inputCliente.value = item.cliente || "";
    inputPedido.value = item.pedido || "";
    inputTalle.value = item.talle || "";
    inputCantidad.value = String(Math.max(1, Number(item.cantidad || 1)));
    inputPrecio.value = Number(item.precio || 0) > 0 ? String(item.precio) : "";
    inputFechaEntrega.value = item.fecha_entrega ? String(item.fecha_entrega).slice(0, 10) : "";
    inputHorario.value = item.horario || "";
    updateSubtotalPreview();
    formTitle.textContent = "Editar pedido";
    btnSubmit.textContent = "Guardar cambios";
    btnCancelEdit.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => inputCliente.focus(), 50);
  };

  btnCancelEdit.addEventListener("click", resetForm);
  searchInput.addEventListener("input", renderList);
  btnRefresh.addEventListener("click", () => loadPedidos(false));

  formPedido.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors();
    const cliente = inputCliente.value.trim();
    const pedido = inputPedido.value.trim();
    const talle = inputTalle.value.trim();
    const cantidad = parseInt(inputCantidad.value, 10);
    const precioRaw = inputPrecio.value.trim();
    const precio = precioRaw === "" ? 0 : Number(precioRaw);
    const fecha_entrega = inputFechaEntrega.value.trim() || null;
    const horario = inputHorario.value.trim();

    let firstBad = null;
    if (!cliente) {
      inputCliente.classList.add("is-error");
      errCliente.textContent = "Ingresá quién hizo el pedido";
      errCliente.hidden = false;
      firstBad = firstBad || inputCliente;
    }
    if (!pedido) {
      inputPedido.classList.add("is-error");
      errPedido.textContent = "Ingresá el producto";
      errPedido.hidden = false;
      firstBad = firstBad || inputPedido;
    }
    if (!Number.isInteger(cantidad) || cantidad < 1) {
      inputCantidad.classList.add("is-error");
      errCantidad.textContent = "Mínimo 1";
      errCantidad.hidden = false;
      firstBad = firstBad || inputCantidad;
    }
    if (!Number.isFinite(precio) || precio < 0) {
      inputPrecio.classList.add("is-error");
      errPrecio.textContent = "Precio inválido";
      errPrecio.hidden = false;
      firstBad = firstBad || inputPrecio;
    }
    if (firstBad) {
      firstBad.focus();
      return;
    }

    btnSubmit.disabled = true;
    try {
      if (editingId) {
        const { data, error } = await client
          .from("argentinad_pedidos")
          .update({ cliente, pedido, talle, cantidad, precio, fecha_entrega, horario })
          .eq("id", editingId)
          .select(SELECT_COLS)
          .single();
        if (error) throw error;
        const idx = pedidos.findIndex((x) => x.id === editingId);
        if (idx >= 0 && data) pedidos[idx] = data;
        resetForm();
        renderList();
        showToast(`Pedido de ${cliente} actualizado`);
      } else {
        const { data, error } = await client
          .from("argentinad_pedidos")
          .insert({
            user_id: currentUser.id,
            fecha: localTodayIso(),
            cliente,
            pedido,
            talle,
            cantidad,
            precio,
            fecha_entrega,
            horario,
          })
          .select(SELECT_COLS)
          .single();
        if (error) throw error;
        pedidos.unshift(data);
        resetForm();
        renderList();
        showToast(`Pedido de ${cliente} agregado`);
        inputCliente.focus();
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      btnSubmit.disabled = false;
    }
  });

  // Table & card actions
  listEl.addEventListener("click", (e) => {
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
      confirmText.textContent = `¿Querés eliminar el pedido de ${target.cliente} (${target.pedido})?`;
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
      loadPedidos(false);
    } else {
      appShell.hidden = true;
      authScreen.hidden = false;
      pedidos = [];
      resetForm();
    }
  };

  client.auth.onAuthStateChange((_event, session) => {
    applySession(session);
  });

  client.auth.getSession().then(({ data }) => {
    applySession(data.session);
  });
})();
