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

  const formPedido = document.getElementById("form-pedido");
  const formTitle = document.getElementById("form-title");
  const inputCliente = document.getElementById("arg-cliente");
  const inputPedido = document.getElementById("arg-pedido");
  const errCliente = document.getElementById("err-cliente");
  const errPedido = document.getElementById("err-pedido");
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
      .select("id, fecha, cliente, pedido, created_at")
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
    // Autocompletado de nombres
    const uniqueClients = [...new Set(pedidos.map((p) => (p.cliente || "").trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es")
    );
    clientesList.innerHTML = uniqueClients.map((c) => `<option value="${escapeHtml(c)}"></option>`).join("");

    const q = (searchInput.value || "").trim().toLowerCase();
    const filtered = pedidos.filter((p) => {
      if (!q) return true;
      return `${p.cliente || ""} ${p.pedido || ""} ${isoToDmy(p.fecha)}`.toLowerCase().includes(q);
    });

    const personasCount = new Set(
      filtered.map((p) => (p.cliente || "").trim().toLowerCase()).filter(Boolean)
    ).size;

    summaryEl.innerHTML = `
      <span><strong>${filtered.length}</strong> ${filtered.length === 1 ? "pedido" : "pedidos"}${q ? ` (de ${pedidos.length})` : ""}</span>
      <span><strong>${personasCount}</strong> ${personasCount === 1 ? "persona" : "personas"}</span>
    `;

    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state">${
        pedidos.length
          ? "No hay pedidos que coincidan con la búsqueda."
          : "Todavía no cargaste pedidos. Completá quién te pidió y qué te pidió arriba."
      }</div>`;
      return;
    }

    listEl.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Quién pidió</th>
              <th>Qué pidió</th>
              <th>Fecha</th>
              <th class="right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (p) => `
              <tr>
                <td><strong>${escapeHtml(p.cliente)}</strong></td>
                <td>${escapeHtml(p.pedido)}</td>
                <td class="muted">${escapeHtml(isoToDmy(p.fecha))}</td>
                <td>
                  <div class="actions-cell">
                    <button type="button" class="btn btn-sm" data-edit="${escapeHtml(p.id)}">Editar</button>
                    <button type="button" class="btn btn-sm btn-danger" data-del="${escapeHtml(p.id)}">Eliminar</button>
                  </div>
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  };

  const clearErrors = () => {
    inputCliente.classList.remove("is-error");
    inputPedido.classList.remove("is-error");
    errCliente.hidden = true;
    errPedido.hidden = true;
  };

  const resetForm = () => {
    editingId = null;
    formPedido.reset();
    clearErrors();
    formTitle.textContent = "Nuevo pedido";
    btnSubmit.textContent = "Agregar pedido";
    btnCancelEdit.hidden = true;
  };

  const startEdit = (item) => {
    editingId = item.id;
    clearErrors();
    inputCliente.value = item.cliente || "";
    inputPedido.value = item.pedido || "";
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
    let invalid = false;

    if (!cliente) {
      inputCliente.classList.add("is-error");
      errCliente.textContent = "Ingresá quién hizo el pedido";
      errCliente.hidden = false;
      invalid = true;
    }
    if (!pedido) {
      inputPedido.classList.add("is-error");
      errPedido.textContent = "Ingresá qué pidió";
      errPedido.hidden = false;
      invalid = true;
    }
    if (invalid) {
      ( !cliente ? inputCliente : inputPedido ).focus();
      return;
    }

    btnSubmit.disabled = true;
    try {
      if (editingId) {
        const { error } = await client
          .from("argentinad_pedidos")
          .update({ cliente, pedido })
          .eq("id", editingId);
        if (error) throw error;
        const target = pedidos.find((x) => x.id === editingId);
        if (target) {
          target.cliente = cliente;
          target.pedido = pedido;
        }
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
          })
          .select("id, fecha, cliente, pedido, created_at")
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

  // Table actions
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
