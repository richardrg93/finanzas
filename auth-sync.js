// Synaux Finanzas — Supabase Auth & Multi-user Postgres Sync
(() => {
  "use strict";

  const sbUrl = window.SYNAUX_SUPABASE_URL;
  const sbKey = window.SYNAUX_SUPABASE_KEY;
  if (!window.supabase || !sbUrl || !sbKey) {
    window.SYNAUX_SB = { enabled: false };
    return;
  }

  const client = window.supabase.createClient(sbUrl, sbKey);
  let currentUser = null;
  let authMode = "login"; // "login" | "signup"

  const dmyToIso = (dmy) => {
    if (!dmy) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dmy)) return dmy;
    const p = String(dmy).split("/");
    return p.length === 3 ? `${p[2]}-${p[1].padStart(2, "0")}-${p[0].padStart(2, "0")}` : null;
  };
  const isoToDmy = (iso) => {
    if (!iso) return "";
    const p = String(iso).slice(0, 10).split("-");
    return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : String(iso);
  };

  const DEFAULT_ACCOUNTS = [
    "Banco Provincia", "Mercado Pago",
  ];

  async function pullAll() {
    if (!currentUser) return null;
    const [rC, rM, rK, rD, rB, rS, rI, rT] = await Promise.all([
      client.from("cuentas").select("*").order("orden", { ascending: true }),
      client.from("movimientos").select("*").order("fecha", { ascending: false }).order("created_at", { ascending: false }),
      client.from("compromisos").select("*").order("mes", { ascending: true }),
      client.from("deudas").select("*").order("created_at", { ascending: true }),
      client.from("bitcoin_saldos").select("*").order("mes", { ascending: false }),
      client.from("user_settings").select("*").maybeSingle(),
      client.from("inversiones").select("*").order("fecha", { ascending: false }),
      client.from("tarjetas_consumos").select("*").order("fecha", { ascending: false }).order("created_at", { ascending: false }),
    ]);
    if (rC.error) throw rC.error;

    // Seed 6 clean $0 accounts for brand new users
    let cuentas = rC.data || [];
    if (cuentas.length === 0) {
      const seeds = DEFAULT_ACCOUNTS.map((nombre, i) => ({
        user_id: currentUser.id, nombre, saldo: 0, estado: "Confirmado", nota: "", orden: i,
      }));
      const { data: ins, error: eIns } = await client.from("cuentas").insert(seeds).select();
      if (!eIns && ins) cuentas = ins;
    }

    return {
      isEmpty: (rM.data || []).length === 0 && (rK.data || []).length === 0 && (rD.data || []).length === 0,
      cuentas: cuentas.map((c) => ({
        sbId: c.id, nombre: c.nombre, saldo: Number(c.saldo || 0), estado: c.estado, nota: c.nota || "",
      })),
      movimientos: (rM.data || []).map((m) => ({
        id: m.id, sbId: m.id, fecha: m.fecha, fechaDisplay: isoToDmy(m.fecha), mes: m.mes,
        tipo: m.tipo, categoria: m.categoria, subcategoria: m.subcategoria, detalle: m.detalle || "",
        cuenta: m.cuenta, importe: Number(m.importe || 0), estado: m.estado || "Confirmado",
        createdAt: m.created_at || "", custom: true,
      })),
      compromisos: (rK.data || []).map((k) => ({
        id: k.id, sbId: k.id, mes: k.mes || "Sin mes", vencimiento: isoToDmy(k.vencimiento),
        acreedor: k.acreedor, concepto: k.concepto, importe: Number(k.importe || 0),
        estado: k.estado, tipoMonto: k.tipo_monto, bloque: k.bloque, observaciones: k.observaciones || "",
      })),
      deudas: (rD.data || []).map((d) => ({
        id: d.id, sbId: d.id, bloque: d.bloque, acreedor: d.acreedor, concepto: d.concepto,
        importeOriginal: d.importe_original != null ? Number(d.importe_original) : null,
        saldo: Number(d.saldo || 0), tna: d.tna != null ? Number(d.tna) : null,
        cuota: d.cuota != null ? Number(d.cuota) : null, vencimiento: isoToDmy(d.vencimiento),
        estado: d.estado, observaciones: d.observaciones || "",
      })),
      bitcoin: {
        historial: (rB.data || []).map((b) => ({
          sbId: b.id, mes: b.mes, btc: Number(b.btc || 0),
          ars: b.ars != null ? Number(b.ars) : null, nota: b.nota || "",
        })),
      },
      inversiones: (rI?.data || []).map((it) => ({
        id: it.id, sbId: it.id, fecha: it.fecha, fechaDisplay: isoToDmy(it.fecha),
        tipo: it.tipo, activo: it.activo, cantidad: Number(it.cantidad || 0),
        montoArs: Number(it.monto_ars || 0), plataforma: it.plataforma || "Lemon", nota: it.nota || "",
      })),
      tarjetasConsumos: (rT?.data || []).map((t) => ({
        id: t.id, sbId: t.id, fecha: t.fecha, fechaDisplay: isoToDmy(t.fecha),
        tarjeta: t.tarjeta || "Visa", categoria: t.categoria || "Gastos diarios",
        comercio: t.comercio || "", detalle: t.detalle || "",
        importe: Number(t.importe || 0), estado: t.estado || "En curso",
        resumenRef: t.resumen_ref || "", createdAt: t.created_at || "",
      })),
      settings: rS.data || null,
    };
  }

  async function migrateLocalState(st) {
    if (!currentUser) throw new Error("Iniciá sesión primero");
    const uid = currentUser.id;
    // Clear existing rows for clean 1-shot import
    await Promise.all([
      client.from("cuentas").delete().eq("user_id", uid),
      client.from("movimientos").delete().eq("user_id", uid),
      client.from("compromisos").delete().eq("user_id", uid),
      client.from("deudas").delete().eq("user_id", uid),
      client.from("bitcoin_saldos").delete().eq("user_id", uid),
    ]);

    if (st.cuentas?.length) {
      await client.from("cuentas").insert(st.cuentas.map((c, i) => ({
        user_id: uid, nombre: c.nombre, saldo: Number(c.saldo || 0),
        estado: c.estado || "Confirmado", nota: c.nota || "", orden: i,
      })));
    }
    if (st.movimientos?.length) {
      await client.from("movimientos").insert(st.movimientos.map((m) => ({
        user_id: uid, fecha: dmyToIso(m.fecha) || dmyToIso(m.fechaDisplay) || "2026-12-19",
        mes: m.mes || "dic 2026", tipo: m.tipo, categoria: m.categoria, subcategoria: m.subcategoria,
        detalle: m.detalle || "", cuenta: m.cuenta || "Por confirmar",
        importe: Number(m.importe || 0), estado: m.estado || "Confirmado",
      })));
    }
    if (st.compromisos?.length) {
      await client.from("compromisos").insert(st.compromisos.map((k) => ({
        user_id: uid, mes: k.mes || "Sin mes", vencimiento: dmyToIso(k.vencimiento),
        acreedor: k.acreedor, concepto: k.concepto, importe: Number(k.importe || 0),
        estado: k.estado || "Pendiente", tipo_monto: k.tipoMonto || "Confirmado",
        bloque: k.bloque || "Otros", observaciones: k.observaciones || "",
      })));
    }
    if (st.deudas?.length) {
      await client.from("deudas").insert(st.deudas.map((d) => ({
        user_id: uid, bloque: d.bloque || "Otros", acreedor: d.acreedor, concepto: d.concepto,
        importe_original: d.importeOriginal != null ? Number(d.importeOriginal) : null,
        saldo: Number(d.saldo || 0), tna: d.tna != null ? Number(d.tna) : null,
        cuota: d.cuota != null ? Number(d.cuota) : null, vencimiento: dmyToIso(d.vencimiento),
        estado: d.estado || "Pendiente", observaciones: d.observaciones || "",
      })));
    }
    if (st.bitcoin?.historial?.length) {
      await client.from("bitcoin_saldos").insert(st.bitcoin.historial.map((b) => ({
        user_id: uid, mes: b.mes, btc: Number(b.btc || 0),
        ars: b.ars != null ? Number(b.ars) : null, nota: b.nota || "",
      })));
    }
    await client.from("user_settings").upsert({
      user_id: uid,
      sueldo_referencia: Number(st.meta?.sueldoReferencia || 0),
      diferencia_historica: Number(st.meta?.diferenciaHistorica || 0),
      corte: st.meta?.corte || "",
    });
  }

  const SB_QUEUE_KEY = "synaux_sb_queue";
  const getSbQueue = () => {
    try { return JSON.parse(localStorage.getItem(SB_QUEUE_KEY) || "[]"); } catch (_) { return []; }
  };
  const setSbQueue = (q) => {
    try { localStorage.setItem(SB_QUEUE_KEY, JSON.stringify(q)); } catch (_) {}
    const badge = document.getElementById("sb-queue-chip");
    if (badge) {
      badge.hidden = q.length === 0;
      badge.textContent = `${q.length} pend. offline`;
    }
  };
  const enqueueSb = (action, payload) => {
    const q = getSbQueue();
    q.push({ action, payload, ts: Date.now() });
    setSbQueue(q);
  };
  let flushingSb = false;
  async function flushQueue() {
    if (!currentUser || flushingSb || !navigator.onLine) return 0;
    const q = getSbQueue();
    if (!q.length) return 0;
    flushingSb = true;
    const rest = [];
    let sent = 0;
    for (const item of q) {
      const ok = await pushAction(item.action, item.payload, true);
      if (ok) sent++;
      else rest.push(item);
    }
    setSbQueue(rest);
    flushingSb = false;
    return sent;
  }

  async function pushAction(action, payload = {}, fromQueue = false) {
    if (!currentUser) return false;
    if (!navigator.onLine && !fromQueue) {
      enqueueSb(action, payload);
      return false;
    }
    const uid = currentUser.id;
    try {
      if (action === "addMovimiento") {
        const m = payload.data;
        const { data, error } = await client.from("movimientos").insert({
          user_id: uid, fecha: dmyToIso(m.fecha) || new Date().toISOString().slice(0, 10), mes: m.mes || "dic 2026",
          tipo: m.tipo, categoria: m.categoria, subcategoria: m.subcategoria,
          detalle: m.detalle || "", cuenta: m.cuenta, importe: Number(m.importe),
          estado: m.estado || "Confirmado",
        }).select().single();
        if (error) throw error;
        return data;
      }
      if (action === "updateMovimiento" && payload.sbId) {
        const m = payload.data;
        const { error } = await client.from("movimientos").update({
          fecha: dmyToIso(m.fecha) || new Date().toISOString().slice(0, 10),
          mes: m.mes || "dic 2026",
          tipo: m.tipo,
          categoria: m.categoria,
          subcategoria: m.subcategoria,
          detalle: m.detalle || "",
          cuenta: m.cuenta,
          importe: Number(m.importe),
          estado: m.estado || "Confirmado",
        }).eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "deleteMovimiento" && payload.sbId) {
        const { error } = await client.from("movimientos").delete().eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "saveBudgets") {
        const { error } = await client.from("user_settings").upsert({
          user_id: uid,
          presupuestos: payload.presupuestos || {},
        }, { onConflict: "user_id" });
        if (error) throw error;
      }
      if (action === "addCuenta") {
        const c = payload.data;
        const { data, error } = await client.from("cuentas").insert({
          user_id: uid, nombre: c.nombre, saldo: Number(c.saldo || 0),
          estado: c.estado || "Confirmado", nota: c.nota || "", orden: Number(payload.orden || 99),
        }).select().single();
        if (error) throw error;
        return data;
      }
      if (action === "updateCuenta" && payload.sbId) {
        const { error } = await client.from("cuentas").update({ saldo: Number(payload.saldo), updated_at: new Date().toISOString() }).eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "deleteCuenta" && payload.sbId) {
        const { error } = await client.from("cuentas").delete().eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "transferir") {
        if (payload.sbIdOri) await client.from("cuentas").update({ saldo: Number(payload.newSaldoOri) }).eq("id", payload.sbIdOri);
        if (payload.sbIdDes) await client.from("cuentas").update({ saldo: Number(payload.newSaldoDes) }).eq("id", payload.sbIdDes);
        if (payload.mov) {
          const m = payload.mov;
          await client.from("movimientos").insert({
            user_id: uid, fecha: dmyToIso(m.fecha) || "2026-12-19", mes: m.mes || "dic 2026",
            tipo: "Transferencia", categoria: m.categoria, subcategoria: m.subcategoria,
            detalle: m.detalle || "", cuenta: m.cuenta, importe: Number(m.importe), estado: "Confirmado",
          });
        }
      }
      if ((action === "toggleCompromiso" || action === "updateCompromiso") && payload.sbId) {
        const patch = {};
        if (payload.estado) patch.estado = payload.estado;
        if (payload.importe != null) patch.importe = Number(payload.importe);
        if (payload.mes) patch.mes = payload.mes;
        if (payload.vencimiento !== undefined) patch.vencimiento = dmyToIso(payload.vencimiento) || null;
        const { error } = await client.from("compromisos").update(patch).eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "updateDeuda" && payload.sbId) {
        const patch = {};
        if (payload.saldo != null) patch.saldo = Number(payload.saldo);
        if (payload.estado) patch.estado = String(payload.estado);
        const { error } = await client.from("deudas").update(patch).eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "deleteDeuda" && payload.sbId) {
        const { error } = await client.from("deudas").delete().eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "addDeuda") {
        const d = payload.data;
        const { data, error } = await client.from("deudas").insert({
          user_id: uid, bloque: d.bloque, acreedor: d.acreedor, concepto: d.concepto,
          importe_original: d.importeOriginal != null ? Number(d.importeOriginal) : Number(d.saldo),
          saldo: Number(d.saldo), tna: d.tna != null ? Number(d.tna) : null,
          cuota: d.cuota != null ? Number(d.cuota) : null, vencimiento: dmyToIso(d.vencimiento),
          estado: d.estado || "Pendiente", observaciones: d.observaciones || "",
        }).select().single();
        if (error) throw error;
        return data;
      }
      if (action === "saveBitcoin") {
        const b = payload.data;
        const { error } = await client.from("bitcoin_saldos").upsert({
          user_id: uid, mes: b.mes, btc: Number(b.btc || 0),
          ars: b.ars != null ? Number(b.ars) : null, nota: b.nota || "",
        }, { onConflict: "user_id,mes" });
        if (error) throw error;
      }
      if (action === "deleteBitcoin") {
        const { error } = await client.from("bitcoin_saldos").delete().eq("user_id", uid).eq("mes", payload.mes);
        if (error) throw error;
      }
      if (action === "addInversion") {
        const it = payload.data;
        const { data, error } = await client.from("inversiones").insert({
          user_id: uid, fecha: dmyToIso(it.fecha) || new Date().toISOString().slice(0, 10),
          tipo: it.tipo, activo: it.activo, cantidad: Number(it.cantidad || 0),
          monto_ars: Number(it.montoArs || 0), plataforma: it.plataforma || "Lemon", nota: it.nota || "",
        }).select().single();
        if (error) throw error;
        return data;
      }
      if (action === "deleteInversion" && payload.sbId) {
        const { error } = await client.from("inversiones").delete().eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "addCompromiso") {
        const k = payload.data;
        const { data, error } = await client.from("compromisos").insert({
          user_id: uid, mes: k.mes || "Sin mes", vencimiento: dmyToIso(k.vencimiento),
          acreedor: k.acreedor, concepto: k.concepto, importe: Number(k.importe || 0),
          estado: k.estado || "Pendiente", tipo_monto: k.tipoMonto || "Confirmado",
          bloque: k.bloque || "Otros", observaciones: k.observaciones || "",
        }).select().single();
        if (error) throw error;
        return data;
      }
      if (action === "addTarjetaConsumo") {
        const t = payload.data;
        const { data, error } = await client.from("tarjetas_consumos").insert({
          user_id: uid, fecha: dmyToIso(t.fecha) || new Date().toISOString().slice(0, 10),
          tarjeta: t.tarjeta || "Visa", categoria: t.categoria || "Gastos diarios",
          comercio: t.comercio, detalle: t.detalle || "",
          importe: Number(t.importe || 0), estado: t.estado || "En curso",
          resumen_ref: t.resumenRef || "",
        }).select().single();
        if (error) throw error;
        return data;
      }
      if (action === "deleteTarjetaConsumo" && payload.sbId) {
        const { error } = await client.from("tarjetas_consumos").delete().eq("id", payload.sbId);
        if (error) throw error;
      }
      if (action === "cerrarResumenTarjeta" && Array.isArray(payload.sbIds) && payload.sbIds.length) {
        const { error } = await client.from("tarjetas_consumos")
          .update({ estado: "Facturado", resumen_ref: payload.resumenRef || "" })
          .in("id", payload.sbIds);
        if (error) throw error;
      }
      return true;
    } catch (err) {
      console.error("Supabase sync error:", err);
      if (!fromQueue) enqueueSb(action, payload);
      return false;
    }
  }

  // Auth UI bindings
  const initAuthUI = () => {
    const screen = document.getElementById("auth-screen");
    const landing = document.getElementById("auth-landing");
    const formWrap = document.getElementById("auth-form-wrap");
    const subtitleEl = document.getElementById("auth-subtitle");
    const form = document.getElementById("form-auth");
    const emailEl = document.getElementById("auth-email");
    const passEl = document.getElementById("auth-pass");
    const rememberEl = document.getElementById("auth-remember");
    const rememberRow = document.getElementById("auth-remember-row");
    const errEl = document.getElementById("auth-error");
    const submitBtn = document.getElementById("auth-submit");
    const toggleBtn = document.getElementById("auth-toggle-mode");
    const forgotBtn = document.getElementById("auth-forgot");
    const backBtn = document.getElementById("auth-back-landing");
    const landingLogin = document.getElementById("landing-btn-login");
    const landingSignup = document.getElementById("landing-btn-signup");
    const landingHeroLogin = document.getElementById("landing-hero-login");
    const landingHeroSignup = document.getElementById("landing-hero-signup");
    const landingSkip = document.getElementById("landing-skip-local");
    const userBox = document.getElementById("sb-user-email");
    const btnLogout = document.getElementById("btn-sb-logout");
    const sbChip = document.getElementById("sb-status-chip");
    const btnMigrate = document.getElementById("btn-sb-migrate");
    const REMEMBER_KEY = "synaux_remember_email";

    const isMobile = () => window.matchMedia("(max-width: 780px)").matches;

    // Restore remembered email if present
    try {
      const savedEmail = localStorage.getItem(REMEMBER_KEY);
      if (savedEmail && emailEl) emailEl.value = savedEmail;
      if (rememberEl) rememberEl.checked = savedEmail !== null ? Boolean(savedEmail) : true;
    } catch (_) {}

    const setMode = (m) => {
      authMode = m;
      submitBtn.textContent = m === "login" ? "Iniciar sesión" : "Crear cuenta";
      toggleBtn.textContent = m === "login" ? "¿No tenés cuenta? Crear cuenta" : "¿Ya tenés cuenta? Iniciar sesión";
      if (subtitleEl) subtitleEl.textContent = m === "login" ? "Iniciá sesión en tu cuenta" : "Creá tu cuenta gratuita";
      if (passEl) passEl.setAttribute("autocomplete", m === "login" ? "current-password" : "new-password");
      if (rememberRow) rememberRow.hidden = m !== "login";
      if (forgotBtn) forgotBtn.hidden = m !== "login";
      errEl.hidden = true;
    };

    const showLanding = () => {
      if (landing) landing.hidden = false;
      if (formWrap) formWrap.hidden = true;
    };
    const showForm = (mode = "login") => {
      setMode(mode);
      if (landing) landing.hidden = true;
      if (formWrap) formWrap.hidden = false;
    };
    const openAuthView = () => {
      if (screen) screen.hidden = false;
      if (isMobile()) {
        showForm("login");
      } else {
        showLanding();
      }
    };

    if (toggleBtn) toggleBtn.addEventListener("click", () => setMode(authMode === "login" ? "signup" : "login"));
    if (forgotBtn) {
      forgotBtn.addEventListener("click", async () => {
        errEl.hidden = true;
        const email = emailEl.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errEl.style.color = "#B91C1C";
          errEl.textContent = "Escribí tu email arriba y después tocá «¿Olvidaste tu contraseña?».";
          errEl.hidden = false;
          emailEl.focus();
          return;
        }
        try {
          const { error } = await client.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin + "/",
          });
          if (error) throw error;
          errEl.style.color = "#1E8276";
          errEl.textContent = "Te enviamos un enlace para restablecer tu contraseña. Revisá tu email.";
          errEl.hidden = false;
        } catch (err) {
          errEl.style.color = "#B91C1C";
          errEl.textContent = translateAuthError(err.message);
          errEl.hidden = false;
        }
      });
    }
    const translateAuthError = (msg = "") => {
      const m = String(msg).toLowerCase();
      if (m.includes("invalid login credentials")) return "Email o contraseña incorrectos.";
      if (m.includes("user already registered")) return "Ese email ya está registrado. Probá iniciar sesión.";
      if (m.includes("password should be at least")) return "La contraseña debe tener al menos 6 caracteres.";
      if (m.includes("invalid email") || m.includes("unable to validate email")) return "Ingresá un email válido.";
      if (m.includes("email not confirmed")) return "Tu email todavía no está confirmado. Revisá tu casilla.";
      if (m.includes("rate limit") || m.includes("too many")) return "Demasiados intentos. Esperá un momento y probá de nuevo.";
      return msg || "No se pudo completar la operación.";
    };
    if (landingLogin) landingLogin.addEventListener("click", () => showForm("login"));
    if (landingSignup) landingSignup.addEventListener("click", () => showForm("signup"));
    if (landingHeroLogin) landingHeroLogin.addEventListener("click", () => showForm("login"));
    if (landingHeroSignup) landingHeroSignup.addEventListener("click", () => showForm("signup"));
    if (backBtn) backBtn.addEventListener("click", () => showLanding());

    const appShell = document.getElementById("app-shell");
    const bottomNav = document.getElementById("bottom-nav");

    const clearLocalFinanceCache = () => {
      try {
        localStorage.removeItem("finanzas_richard_v2_state");
        localStorage.removeItem(SB_QUEUE_KEY);
      } catch (_) {}
      if (window.SYNAUX_ON_SB_LOGOUT) window.SYNAUX_ON_SB_LOGOUT();
    };

    const checkSynauxAccess = async (user) => {
      if (!user) return false;
      const { data, error } = await client
        .from("synaux_authorized_users")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      return !error && Boolean(data);
    };

    const denySynauxAccess = async () => {
      await client.auth.signOut();
      clearLocalFinanceCache();
      refreshUserUI(null);
      if (screen) screen.hidden = false;
      showForm("login");
      if (errEl) {
        errEl.style.color = "#B91C1C";
        errEl.textContent = "Tu cuenta no tiene permiso para acceder a Synaux Finanzas. Pedile autorización al administrador.";
        errEl.hidden = false;
      }
    };

    const refreshUserUI = (user) => {
      currentUser = user || null;
      if (user) {
        if (screen) screen.hidden = true;
        if (appShell) appShell.hidden = false;
        if (bottomNav) bottomNav.hidden = false;
        if (userBox) { userBox.textContent = user.email; userBox.hidden = false; }
        if (btnLogout) btnLogout.hidden = false;
        if (sbChip) { sbChip.textContent = `Conectado · ${user.email}`; sbChip.className = "chip"; }
      } else {
        if (appShell) appShell.hidden = true;
        if (bottomNav) bottomNav.hidden = true;
        openAuthView();
        if (userBox) userBox.hidden = true;
        if (btnLogout) btnLogout.hidden = true;
        if (sbChip) { sbChip.textContent = "Sin sesión"; sbChip.className = "chip neutral"; }
      }
    };

    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        errEl.hidden = true;
        submitBtn.disabled = true;
        const email = emailEl.value.trim();
        const password = passEl.value;
        emailEl.classList.remove("input-invalid");
        passEl.classList.remove("input-invalid");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          emailEl.classList.add("input-invalid");
          errEl.style.color = "#B91C1C";
          errEl.textContent = "Ingresá un email válido.";
          errEl.hidden = false;
          submitBtn.disabled = false;
          emailEl.focus();
          return;
        }
        if (password.length < 6) {
          passEl.classList.add("input-invalid");
          errEl.style.color = "#B91C1C";
          errEl.textContent = "La contraseña debe tener al menos 6 caracteres.";
          errEl.hidden = false;
          submitBtn.disabled = false;
          passEl.focus();
          return;
        }
        try {
          if (authMode === "login") {
            const { data, error } = await client.auth.signInWithPassword({ email, password });
            if (error) throw error;
            const allowed = await checkSynauxAccess(data.user);
            if (!allowed) {
              await denySynauxAccess();
              return;
            }
            try {
              if (rememberEl && rememberEl.checked) localStorage.setItem(REMEMBER_KEY, email);
              else localStorage.removeItem(REMEMBER_KEY);
            } catch (_) {}
            refreshUserUI(data.user);
            if (window.SYNAUX_ON_SB_LOGIN) await window.SYNAUX_ON_SB_LOGIN();
          } else {
            const { data, error } = await client.auth.signUp({
              email,
              password,
              options: { emailRedirectTo: window.location.origin + "/" },
            });
            if (error) throw error;
            if (data.session) {
              const allowed = await checkSynauxAccess(data.user);
              if (!allowed) {
                await denySynauxAccess();
                return;
              }
              refreshUserUI(data.user);
              if (window.SYNAUX_ON_SB_LOGIN) await window.SYNAUX_ON_SB_LOGIN();
            } else {
              errEl.style.color = "#1E8276";
              errEl.textContent = "Cuenta creada. Necesitás autorización del administrador para ingresar a Synaux Finanzas.";
              errEl.hidden = false;
              setMode("login");
            }
          }
        } catch (err) {
          errEl.style.color = "#B91C1C";
          errEl.textContent = translateAuthError(err.message);
          errEl.hidden = false;
        } finally {
          submitBtn.disabled = false;
        }
      });
    }

    if (btnLogout) {
      btnLogout.addEventListener("click", async () => {
        await client.auth.signOut();
        clearLocalFinanceCache();
        refreshUserUI(null);
      });
    }

    const skipBtn = document.getElementById("auth-skip-local");
    if (skipBtn) {
      skipBtn.addEventListener("click", () => {
        if (screen) screen.hidden = true;
      });
    }
    if (landingSkip) {
      landingSkip.addEventListener("click", () => {
        if (screen) screen.hidden = true;
      });
    }

    if (btnMigrate) {
      btnMigrate.addEventListener("click", async () => {
        if (!currentUser) {
          if (screen) screen.hidden = false;
          return;
        }
        btnMigrate.disabled = true;
        btnMigrate.textContent = "Subiendo datos...";
        try {
          await migrateLocalState(window.SYNAUX_GET_STATE());
          if (window.SYNAUX_ON_SB_LOGIN) await window.SYNAUX_ON_SB_LOGIN();
          alert("¡Datos migrados a tu cuenta de Supabase!");
        } catch (err) {
          alert("Error al migrar: " + err.message);
        } finally {
          btnMigrate.disabled = false;
          btnMigrate.textContent = "Subir mis datos actuales a Supabase";
        }
      });
    }

    // Set initial auth view immediately (direct login form on mobile, landing on desktop)
    openAuthView();

    // Check existing session on load
    client.auth.getSession().then(async ({ data }) => {
      if (data?.session?.user) {
        const allowed = await checkSynauxAccess(data.session.user);
        if (!allowed) {
          await denySynauxAccess();
          return;
        }
        refreshUserUI(data.session.user);
        if (window.SYNAUX_ON_SB_LOGIN) await window.SYNAUX_ON_SB_LOGIN();
      } else {
        refreshUserUI(null);
      }
    });
  };

  window.SYNAUX_SB = {
    enabled: true,
    isSignedIn: () => Boolean(currentUser),
    getUser: () => currentUser,
    getAccessToken: async () => {
      try {
        const { data } = await client.auth.getSession();
        return data?.session?.access_token || "";
      } catch (_) {
        return "";
      }
    },
    pullAll,
    pushAction,
    flushQueue,
    getQueueCount: () => getSbQueue().length,
    migrateLocalState,
    openAuth: () => {
      const s = document.getElementById("auth-screen");
      if (s) s.hidden = false;
    },
    initAuthUI,
  };
})();
