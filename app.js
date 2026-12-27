(() => {
  "use strict";

  const STORAGE_KEY = "finanzas_richard_v2_state";
  const THEME_KEY = "finanzas_richard_theme";
  const PRIVACY_KEY = "finanzas_richard_privacy";
  const AI_KEY = "finanzas_richard_ai_cfg";
  const SYNC_KEY = "finanzas_richard_sync_cfg";
  const QUEUE_KEY = "finanzas_richard_sync_queue";
  const LAST_SYNC_KEY = "finanzas_richard_last_sync";

  // Register PWA Service Worker (works on https/localhost)
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const WALLET_COLORS = {
    "Banco Provincia": "#2563eb",
    "Lemon": "#16a34a",
    "Personal Pay": "#7c3aed",
    "BCSL": "#0891b2",
    "Cuenta DNI": "#0d9488",
    "Mercado Pago": "#0284c7",
  };

  const DONUT_PALETTE = [
    "#153B64", "#2496A7", "#2DB3A3", "#446075", "#1E8276",
    "#2B6CB0", "#38B2AC", "#5A7D95", "#0F766E", "#64748B",
  ];

  const MONTH_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const MONTH_LONG = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
  ];

  // Fecha local de hoy en formato ISO (YYYY-MM-DD), sin desfase UTC
  const localTodayIso = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  // Helpers de meses con clave "dic 2026"
  const parseMesKey = (key) => {
    const match = /^([a-z]{3})\s+(\d{4})$/i.exec(String(key || "").trim());
    if (!match) return null;
    const idx = MONTH_SHORT.indexOf(match[1].toLowerCase());
    return idx < 0 ? null : { y: Number(match[2]), m: idx };
  };
  const mesKeyFrom = (y, m) => {
    const d = new Date(y, m, 1);
    return `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  };
  const mesSortVal = (key) => {
    const p = parseMesKey(key);
    return p ? p.y * 12 + p.m : Number.MAX_SAFE_INTEGER;
  };
  const addMeses = (key, n) => {
    const p = parseMesKey(key);
    return p ? mesKeyFrom(p.y, p.m + n) : key;
  };
  const mesLong = (key) => {
    const p = parseMesKey(key);
    return p ? `${MONTH_LONG[p.m]} ${p.y}` : String(key || "");
  };
  const mesLongCap = (key) => {
    const s = mesLong(key);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const mesNombre = (key) => {
    const p = parseMesKey(key);
    return p ? MONTH_LONG[p.m] : String(key || "");
  };
  const mesAbbr = (key) => {
    const p = parseMesKey(key);
    return p ? MONTH_SHORT[p.m] : String(key || "");
  };
  const mesShort2 = (key) => {
    const p = parseMesKey(key);
    return p ? `${MONTH_SHORT[p.m]} ${String(p.y).slice(2)}` : String(key || "");
  };
  const currentMesKey = () => {
    const d = new Date();
    return mesKeyFrom(d.getFullYear(), d.getMonth());
  };

  // Mes activo del Dashboard / Análisis (por sesión; por defecto el mes actual)
  const ACTIVE_MES_KEY = "synaux_active_mes";
  let activeMes = (() => {
    try {
      const saved = sessionStorage.getItem(ACTIVE_MES_KEY);
      if (saved && parseMesKey(saved)) return saved;
    } catch (_) {}
    return currentMesKey();
  })();

  // Meses para la tira de Compromisos: los que tienen compromisos + mes actual y 3 siguientes
  const compMonthOrder = () => {
    const set = new Set();
    const cur = currentMesKey();
    for (let i = 0; i <= 3; i++) set.add(addMeses(cur, i));
    let hasSinMes = false;
    (state.compromisos || []).forEach((c) => {
      if (parseMesKey(c.mes)) set.add(c.mes);
      else hasSinMes = true;
    });
    const list = [...set].sort((a, b) => mesSortVal(a) - mesSortVal(b));
    if (hasSinMes) list.push("Sin mes");
    return list;
  };

  // Meses disponibles para el selector del Dashboard: con movimientos o compromisos + mes actual
  const dashMonthOptions = () => {
    const set = new Set([currentMesKey(), activeMes]);
    (state.movimientos || []).forEach((m) => parseMesKey(m.mes) && set.add(m.mes));
    (state.compromisos || []).forEach((c) => parseMesKey(c.mes) && set.add(c.mes));
    return [...set].filter(parseMesKey).sort((a, b) => mesSortVal(a) - mesSortVal(b));
  };

  const PRETTY_LABELS = {
    "Reintegros dni": "Reintegro Cuenta DNI",
    "Provincia — Refinanciación": "BP Refinanciación",
    "Provincia — TNA 75 %": "BP Personal (75%)",
    "Provincia — TNA 41,67 %": "BP Personal (41,67%)",
    "Provincia — TNA 106 %": "BP Personal (106%)",
    "SAC": "Aguinaldo (SAC)",
  };
  const prettyLabel = (s) => PRETTY_LABELS[s] || s || "";
  let lastEditedId = null;

  const fmtARS = (n) => {
    const num = Number(n || 0);
    const abs = Math.abs(num).toLocaleString("es-AR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return num < 0 ? `-$ ${abs}` : `$ ${abs}`;
  };

  const fmtPct = (n) =>
    `${Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

  const escapeHtml = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const clone = (o) => JSON.parse(JSON.stringify(o));

  const loadState = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.meta?.revision === window.FINANZAS_BASELINE?.meta?.revision) {
          return parsed;
        }
      }
    } catch (_) {}
    return clone(window.FINANZAS_BASELINE);
  };

  let state = loadState();
  let simExtraIng = 0;
  let simAhorro = 0;
  let showDeudaTotal = false; // Siempre oculto por defecto hasta tocar el ojo del KPI

  const saveState = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  };

  const statusPillClass = (est) => {
    const s = (est || "").toLowerCase();
    if (s === "pagado" || s === "confirmado" || s === "activo") return "ok";
    if (s === "vencido") return "danger";
    if (s === "pendiente" || s === "por confirmar" || s === "estimado") return "warn";
    return "info";
  };

  const nextCompStatus = (current) => {
    const order = ["Pendiente", "Pagado", "Por confirmar", "Programado", "Vencido"];
    return order[(order.indexOf(current) + 1) % order.length];
  };

  const isoToDisplay = (iso) => {
    if (!iso || !iso.includes("-")) return iso || "";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  };

  const isoToMes = (iso) => {
    if (!iso || !iso.includes("-")) return currentMesKey();
    const [y, m] = iso.split("-");
    return `${MONTH_SHORT[Number(m) - 1]} ${y}`;
  };

  const parseDisplayDate = (dmy) => {
    if (!dmy || !dmy.includes("/")) return null;
    const [d, m, y] = dmy.split("/").map(Number);
    if (!d || !m || !y) return null;
    return new Date(y, m - 1, d);
  };

  // Toast with optional Undo
  const toastContainer = document.getElementById("toast-container");
  const showToast = (msg, undoSnapshot = null) => {
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span>${escapeHtml(msg)}</span>${undoSnapshot ? `<button type="button">Deshacer</button>` : ""}`;
    if (undoSnapshot) {
      el.querySelector("button").addEventListener("click", () => {
        state = undoSnapshot;
        saveState();
        renderAll();
        el.remove();
        showToast("Cambio deshecho");
      });
    }
    toastContainer.appendChild(el);
    setTimeout(() => el.remove(), undoSnapshot ? 5500 : 3200);
  };

  // Tooltip for interactive SVG charts
  const tooltip = document.getElementById("chart-tooltip");
  const bindTooltips = (root) => {
    root.querySelectorAll("[data-tip]").forEach((node) => {
      node.addEventListener("mouseenter", (e) => {
        tooltip.innerHTML = node.dataset.tip;
        tooltip.hidden = false;
        positionTooltip(e);
      });
      node.addEventListener("mousemove", positionTooltip);
      node.addEventListener("mouseleave", () => {
        tooltip.hidden = true;
      });
    });
  };
  const positionTooltip = (e) => {
    const x = Math.min(window.innerWidth - tooltip.offsetWidth - 14, e.clientX + 14);
    const y = Math.max(10, e.clientY - tooltip.offsetHeight - 12);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
  };

  // Calculations
  const calc = () => {
    const totalDisponible = state.cuentas.reduce((s, c) => s + Number(c.saldo || 0), 0);

    const movMes = state.movimientos.filter((m) => m.mes === activeMes);
    const sueldoTrabajos = movMes
      .filter((m) => m.tipo === "Ingreso" && (m.subcategoria === "Nómina" || m.subcategoria === "Trabajos"))
      .reduce((s, m) => s + Number(m.importe || 0), 0);
    const sac = movMes
      .filter((m) => m.tipo === "Ingreso" && m.subcategoria === "SAC")
      .reduce((s, m) => s + Number(m.importe || 0), 0);
    const rendimientos = movMes
      .filter((m) => m.tipo === "Ingreso" && m.categoria === "Rendimientos")
      .reduce((s, m) => s + Number(m.importe || 0), 0);
    const otrosIng = movMes
      .filter(
        (m) =>
          m.tipo === "Ingreso" &&
          m.categoria !== "Rendimientos" &&
          !["Nómina", "Trabajos", "SAC"].includes(m.subcategoria)
      )
      .reduce((s, m) => s + Number(m.importe || 0), 0);
    const totalIng = sueldoTrabajos + sac + rendimientos + otrosIng;

    const reintegros = movMes
      .filter((m) => m.tipo === "Reintegro")
      .reduce((s, m) => s + Number(m.importe || 0), 0);

    const deudaPagada = movMes
      .filter((m) => m.tipo === "Egreso" && m.categoria === "Deuda")
      .reduce((s, m) => s + Number(m.importe || 0), 0);
    const vida = movMes
      .filter((m) => m.tipo === "Egreso" && m.categoria !== "Deuda")
      .reduce((s, m) => s + Number(m.importe || 0), 0);
    const totalEgrBrutos = deudaPagada + vida;
    const gastosNetos = totalEgrBrutos - reintegros;
    const resultadoNeto = totalIng + reintegros - totalEgrBrutos;

    const saldoContable =
      state.movimientos.filter((m) => m.tipo === "Ingreso" || m.tipo === "Reintegro").reduce((s, m) => s + m.importe, 0) -
      state.movimientos.filter((m) => m.tipo === "Egreso").reduce((s, m) => s + m.importe, 0);

    const compByMes = {};
    state.compromisos.forEach((c) => {
      if (c.estado !== "Pagado") {
        const key = parseMesKey(c.mes) ? c.mes : "Sin mes";
        compByMes[key] = (compByMes[key] || 0) + Number(c.importe || 0);
      }
    });

    const deudasReales = state.deudas.filter((d) => d.bloque !== "A cobrar");
    const aCobrarList = state.deudas.filter((d) => d.bloque === "A cobrar");
    const totalDeudas = deudasReales.reduce((s, d) => s + Number(d.saldo || 0), 0);
    const totalACobrar = aCobrarList.reduce((s, d) => s + Number(d.saldo || 0), 0);
    const deudasBloques = {};
    deudasReales.forEach((d) => {
      deudasBloques[d.bloque] = (deudasBloques[d.bloque] || 0) + Number(d.saldo || 0);
    });

    const vidaCats = {};
    movMes
      .filter((m) => m.tipo === "Egreso" && m.categoria !== "Deuda")
      .forEach((m) => {
        vidaCats[m.categoria] = (vidaCats[m.categoria] || 0) + Number(m.importe || 0);
      });

    // Daily cumulative flow series for the active month
    const dailyMap = {};
    movMes.forEach((m) => {
      const delta = m.tipo === "Egreso" ? -m.importe : m.tipo === "Ingreso" || m.tipo === "Reintegro" ? m.importe : 0;
      dailyMap[m.fecha] = (dailyMap[m.fecha] || 0) + delta;
    });
    let acc = 0;
    const dailySeries = Object.keys(dailyMap)
      .sort()
      .map((iso) => {
        acc += dailyMap[iso];
        return { iso, label: isoToDisplay(iso).slice(0, 5), delta: dailyMap[iso], total: acc };
      });

    return {
      totalDisponible,
      saldoContable,
      diferencia: totalDisponible - saldoContable,
      sueldoTrabajos,
      sac,
      rendimientos,
      otrosIng,
      totalIng,
      reintegros,
      deudaPagada,
      vida,
      totalEgrBrutos,
      gastosNetos,
      resultadoNeto,
      compByMes,
      totalDeudas,
      totalACobrar,
      deudasBloques,
      vidaCats,
      dailySeries,
    };
  };

  // Reusable SVG Donut generator
  const buildDonutSvg = (entries, total, size = 150) => {
    const r = 52;
    const cx = 75, cy = 75;
    const circ = 2 * Math.PI * r;
    let offset = 0;
    const segs = entries
      .map(([name, val], i) => {
        const pct = total ? val / total : 0;
        const dash = Math.max(pct * circ, 0);
        const color = DONUT_PALETTE[i % DONUT_PALETTE.length];
        const tip = `<strong>${escapeHtml(name)}</strong><br>${fmtARS(val)} (${fmtPct(pct * 100)})`;
        const el = `<circle class="donut-seg" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="20" stroke-dasharray="${dash} ${circ - dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})" data-tip="${tip.replace(/"/g, "&quot;")}" />`;
        offset += dash;
        return el;
      })
      .join("");
    return `<svg viewBox="0 0 150 150" width="${size}" height="${size}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" opacity="0.08" stroke-width="20" />
      ${segs}
      <text x="${cx}" y="${cy - 3}" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.55">TOTAL</text>
      <text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="12" font-weight="800" fill="currentColor">${entries.length} ítems</text>
    </svg>`;
  };

  // Render Dashboard
  const renderDashboard = (c) => {
    const compMes = c.compByMes[activeMes] || 0;
    const remanenteMes = c.totalDisponible - compMes;
    const sueldoRef = state.meta.sueldoReferencia;
    const abbr = mesAbbr(activeMes);

    document.getElementById("badge-mov").textContent = state.movimientos.length;
    document.getElementById("badge-comp-dic").textContent = state.compromisos.filter(
      (x) => x.mes === activeMes && x.estado !== "Pagado"
    ).length;

    document.getElementById("kpi-grid").innerHTML = `
      <div class="kpi green">
        <div class="kpi-label">Disponible confirmado</div>
        <div class="kpi-value money">${fmtARS(c.totalDisponible)}</div>
        <div class="kpi-sub">${state.cuentas.length} cuentas${state.meta.corte ? ` · corte ${escapeHtml(state.meta.corte)}` : ""}</div>
      </div>
      <div class="kpi amber">
        <div class="kpi-label">Compromisos pendientes ${abbr}</div>
        <div class="kpi-value money">${fmtARS(compMes)}</div>
        <div class="kpi-sub">Excluye pagos marcados como Pagado</div>
      </div>
      <div class="kpi indigo">
        <div class="kpi-label">Remanente libre ${abbr}</div>
        <div class="kpi-value money ${remanenteMes < 0 ? "neg" : ""}">${fmtARS(remanenteMes)}</div>
        <div class="kpi-sub">Después de obligaciones de ${mesNombre(activeMes)}</div>
      </div>
      <div class="kpi red">
        <div class="kpi-label">Endeudamiento referencia</div>
        <div class="kpi-val-row">
          <div class="kpi-value money ${showDeudaTotal ? "" : "kpi-masked"}">${fmtARS(c.totalDeudas)}</div>
          <button type="button" class="btn-kpi-eye" id="btn-toggle-deuda-kpi" title="Mostrar / ocultar endeudamiento total" aria-label="Mostrar u ocultar endeudamiento">
            <svg class="ico-sm" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
        </div>
        <div class="kpi-sub">${state.deudas.length} ítems · tocá el ojo para ${showDeudaTotal ? "ocultar" : "ver"}</div>
      </div>
    `;
    const btnDeudaEye = document.getElementById("btn-toggle-deuda-kpi");
    if (btnDeudaEye) {
      btnDeudaEye.addEventListener("click", () => {
        showDeudaTotal = !showDeudaTotal;
        renderDashboard(calc());
      });
    }

    const corteStr = state.meta.corte || "";
    const shortCorte = corteStr ? corteStr.slice(0, 5) : new Date().toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" });
    const corteChip = document.getElementById("chip-cuentas-corte");
    if (corteChip) corteChip.textContent = corteStr ? `Confirmado ${shortCorte}` : "Actualizado";
    const evoTitle = document.getElementById("title-evolucion");
    if (evoTitle) evoTitle.textContent = `Evolución de saldo — ${activeMes}`;
    const flujoTitle = document.getElementById("title-flujo");
    if (flujoTitle) flujoTitle.textContent = `Flujo ${mesLong(activeMes)}`;
    const vtoChip = document.getElementById("chip-vtos-desde");
    if (vtoChip) vtoChip.textContent = `Desde hoy ${isoToDisplay(localTodayIso()).slice(0, 5)}`;
    const proyTitle = document.getElementById("title-proyeccion");
    if (proyTitle) proyTitle.textContent = `Proyección de cobertura y simulador · ${mesShort2(addMeses(activeMes, 1))} a ${mesShort2(addMeses(activeMes, 3))}`;

    // Wallets strip
    document.getElementById("cuentas-conciliacion-desc").innerHTML =
      `Saldo contable: <span class="money">${fmtARS(c.saldoContable)}</span> · Dif. histórica: <span class="money">${fmtARS(c.diferencia)}</span>`;
    document.getElementById("cuentas-grid").innerHTML =
      state.cuentas
        .map((ct, idx) => {
          const pct = c.totalDisponible > 0 ? (ct.saldo / c.totalDisponible) * 100 : 0;
          const col = WALLET_COLORS[ct.nombre] || "#4f46e5";
          return `<div class="wallet-card">
            <div class="wallet-top">
              <span class="wallet-name"><span class="wallet-dot" style="background:${col}"></span>${escapeHtml(ct.nombre)}</span>
              <button class="kv-edit" data-edit-cuenta="${idx}" title="Editar saldo">✎</button>
            </div>
            <div class="wallet-bal money">${fmtARS(ct.saldo)}</div>
            <div class="wallet-bar"><div class="wallet-bar-fill" style="width:${Math.max(pct, ct.saldo > 0 ? 4 : 0)}%;background:${col}"></div></div>
          </div>`;
        })
        .join("") +
      (() => {
        const calcBtc = getEffectiveBtc();
        const qty = calcBtc.qty;
        // No mostrar Lemon Bitcoin fijo en el Dashboard si el usuario no cargó BTC todavía
        if (qty <= 0) return "";
        const estArs = liveBtcArs > 0 ? qty * liveBtcArs : calcBtc.refArs;
        const mainText = estArs > 0 ? fmtARS(estArs) : `${qty.toFixed(6)} BTC`;
        const subText = liveBtcArs > 0 ? `${qty.toFixed(6)} BTC · vivo` : `${qty.toFixed(6)} BTC`;
        return `<div class="wallet-card btc-wallet" data-open-btc="1" style="cursor:pointer" title="Ver o cargar operaciones Bitcoin (separado de ARS)">
          <div class="wallet-top">
            <span class="wallet-name"><span class="wallet-dot" style="background:#f59e0b"></span>Lemon Bitcoin</span>
            <button class="kv-edit" data-open-btc="1" title="Editar saldo BTC">✎</button>
          </div>
          <div class="wallet-bal money" id="btc-wallet-ars">${mainText}</div>
          <div class="wallet-btc-sub" id="btc-wallet-sub">${escapeHtml(subText)}</div>
          <div class="wallet-bar"><div class="wallet-bar-fill" style="width:${qty > 0 ? 100 : 0}%;background:#f59e0b"></div></div>
        </div>`;
      })();

    // Daily evolution line chart
    const ds = c.dailySeries;
    const evoBox = document.getElementById("chart-evolucion");
    if (ds.length > 1) {
      const W = 480, H = 200, pL = 14, pR = 14, pT = 18, pB = 30;
      const maxY = Math.max(...ds.map((p) => p.total), 1);
      const minY = Math.min(...ds.map((p) => p.total), 0);
      const span = Math.max(maxY - minY, 1);
      const xOf = (i) => pL + (i / (ds.length - 1)) * (W - pL - pR);
      const yOf = (v) => pT + ((maxY - v) / span) * (H - pT - pB);
      const pts = ds.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.total).toFixed(1)}`).join(" ");
      const areaPts = `${xOf(0).toFixed(1)},${yOf(0).toFixed(1)} ${pts} ${xOf(ds.length - 1).toFixed(1)},${yOf(0).toFixed(1)}`;
      const dots = ds
        .map((p, i) => {
          const tip = `<strong>${isoToDisplay(p.iso)}</strong><br>Acum.: ${fmtARS(p.total)}<br>Día: ${p.delta >= 0 ? "+" : ""}${fmtARS(p.delta)}`;
          return `<circle class="chart-dot" cx="${xOf(i).toFixed(1)}" cy="${yOf(p.total).toFixed(1)}" r="4" fill="#2496A7" stroke="#fff" stroke-width="1.5" data-tip="${tip.replace(/"/g, "&quot;")}" />`;
        })
        .join("");
      const tickStep = Math.max(Math.ceil(ds.length / 5), 2);
      const xLabels = ds
        .map((p, i) => ({ p, i }))
        .filter(({ i }) => i === 0 || i === ds.length - 1 || (i % tickStep === 0 && ds.length - 1 - i >= 2))
        .map(({ p, i }) => `<text x="${xOf(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.6">${p.label}</text>`)
        .join("");
      const maxPt = ds.reduce((a, b) => (b.total > a.total ? b : a), ds[0]);
      const minPt = ds.reduce((a, b) => (b.total < a.total ? b : a), ds[0]);
      const lastPt = ds[ds.length - 1];
      evoBox.innerHTML = `<svg viewBox="0 0 ${W} ${H}">
        <polygon points="${areaPts}" fill="rgba(45, 179, 163, 0.14)" />
        <polyline points="${pts}" fill="none" stroke="#2496A7" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        ${dots}${xLabels}
      </svg>
      <div class="chart-stats">
        <div class="chart-stat"><div class="chart-stat-lbl">Máximo (${escapeHtml(maxPt.label)})</div><div class="chart-stat-val money">${fmtARS(maxPt.total)}</div></div>
        <div class="chart-stat"><div class="chart-stat-lbl">Mínimo (${escapeHtml(minPt.label)})</div><div class="chart-stat-val money">${fmtARS(minPt.total)}</div></div>
        <div class="chart-stat"><div class="chart-stat-lbl">Acumulado mes</div><div class="chart-stat-val money ${lastPt.total >= 0 ? "pos" : "neg"}">${fmtARS(lastPt.total)}</div></div>
      </div>`;
      bindTooltips(evoBox);
    } else {
      evoBox.innerHTML = `<div class="empty-state">${ds.length === 1 ? "Hay un solo día con movimientos en " : "Todavía no hay movimientos en "}${escapeHtml(mesLong(activeMes))}.</div>`;
    }

    // Flujo del mes activo — 2 bloques claros (Entradas / Salidas) + Balance
    const totalEntradas = Number(c.totalIng || 0) + Number(c.reintegros || 0);
    const totalSalidas = Number(c.totalEgrBrutos || 0);
    const balanceMes = Number(c.resultadoNeto || 0);
    document.getElementById("flujo-dic").innerHTML = `
      <div class="kv-group-lbl">Entradas</div>
      ${c.sueldoTrabajos ? `<div class="kv-row"><span>Sueldo + Trabajos</span><span class="kv-val money">${fmtARS(c.sueldoTrabajos)}</span></div>` : ""}
      ${c.sac ? `<div class="kv-row"><span>Aguinaldo (SAC)</span><span class="kv-val money">${fmtARS(c.sac)}</span></div>` : ""}
      ${c.rendimientos ? `<div class="kv-row"><span>Rendimientos</span><span class="kv-val money">${fmtARS(c.rendimientos)}</span></div>` : ""}
      ${c.otrosIng ? `<div class="kv-row"><span>Otros ingresos</span><span class="kv-val money">${fmtARS(c.otrosIng)}</span></div>` : ""}
      ${c.reintegros ? `<div class="kv-row"><span>Reintegros</span><span class="kv-val pos money">${fmtARS(c.reintegros)}</span></div>` : ""}
      <div class="kv-row subtotal in"><span>Total entradas</span><span class="kv-val money">+${fmtARS(totalEntradas)}</span></div>

      <div class="kv-group-lbl">Salidas</div>
      <div class="kv-row"><span>Gastos del mes</span><span class="kv-val money">${fmtARS(c.vida)}</span></div>
      ${c.deudaPagada ? `<div class="kv-row"><span>Pagos de deuda</span><span class="kv-val money">${fmtARS(c.deudaPagada)}</span></div>` : ""}
      <div class="kv-row subtotal out"><span>Total salidas</span><span class="kv-val money">-${fmtARS(totalSalidas)}</span></div>

      <div class="kv-row result ${balanceMes < 0 ? "neg" : ""}">
        <div class="kv-name"><span>Balance ${escapeHtml(mesLongCap(activeMes))}</span><span class="kv-note">Entradas − Salidas</span></div>
        <span class="kv-val money">${balanceMes >= 0 ? "+" : ""}${fmtARS(balanceMes)}</span>
      </div>
    `;

    // Proyección + Simulator (mes activo + 3 siguientes)
    const proy = [
      { mes: mesShort2(activeMes), ing: c.totalDisponible, comp: compMes },
      ...[1, 2, 3].map((n) => {
        const k = addMeses(activeMes, n);
        return { mes: mesShort2(k), ing: sueldoRef + simExtraIng, comp: Math.max(0, (c.compByMes[k] || 0) - simAhorro) };
      }),
    ];
    const maxVal = Math.max(...proy.flatMap((p) => [p.ing, p.comp]), 1);
    const W = 460, H = 230, padL = 16, padB = 34, padT = 26, chartH = H - padB - padT;
    const grpW = (W - padL * 2) / proy.length;

    const barsSvg = proy
      .map((p, i) => {
        const cx = padL + i * grpW + grpW / 2;
        const bw = 28;
        const hIng = Math.max(3, (p.ing / maxVal) * chartH);
        const hComp = Math.max(3, (p.comp / maxVal) * chartH);
        const diff = p.ing - p.comp;
        const tip = `<strong>${p.mes}</strong><br>Entrada: ${fmtARS(p.ing)}<br>Compromisos: ${fmtARS(p.comp)}<br>Saldo: ${fmtARS(diff)}`;
        return `
          <rect class="chart-bar" x="${cx - bw - 3}" y="${padT + chartH - hIng}" width="${bw}" height="${hIng}" rx="6" fill="#2DB3A3" data-tip="${tip.replace(/"/g, "&quot;")}"/>
          <rect class="chart-bar" x="${cx + 3}" y="${padT + chartH - hComp}" width="${bw}" height="${hComp}" rx="6" fill="#153B64" data-tip="${tip.replace(/"/g, "&quot;")}"/>
          <text x="${cx}" y="${H - 12}" text-anchor="middle" font-size="11.5" font-weight="600" fill="currentColor" opacity="0.75">${p.mes}</text>
        `;
      })
      .join("");

    const proyBox = document.getElementById("chart-proyeccion");
    proyBox.innerHTML = `<svg viewBox="0 0 ${W} ${H}">
      <line x1="${padL}" y1="${padT + chartH}" x2="${W - padL}" y2="${padT + chartH}" stroke="currentColor" opacity="0.14" />
      ${barsSvg}
      <rect x="14" y="4" width="10" height="10" rx="2" fill="#2DB3A3"/><text x="28" y="13" font-size="11" fill="currentColor" opacity="0.8">Disponible / Sueldo sim.</text>
      <rect x="186" y="4" width="10" height="10" rx="2" fill="#153B64"/><text x="200" y="13" font-size="11" fill="currentColor" opacity="0.8">Compromisos</text>
    </svg>`;
    bindTooltips(proyBox);

    document.getElementById("tabla-proyeccion").innerHTML = `
      <table class="table">
        <thead><tr><th>Mes</th><th class="num">Entrada</th><th class="num">Compromisos</th><th class="num">Saldo</th></tr></thead>
        <tbody>
          ${proy
            .map((p) => {
              const diff = p.ing - p.comp;
              return `<tr><td><strong>${p.mes}</strong></td><td class="num money">${fmtARS(p.ing)}</td><td class="num money">${fmtARS(p.comp)}</td><td class="num money ${diff < 0 ? "neg" : "pos"}">${fmtARS(diff)}</td></tr>`;
            })
            .join("")}
        </tbody>
      </table>`;

    document.getElementById("sim-ing-val").textContent = (simExtraIng >= 0 ? "+" : "") + fmtARS(simExtraIng);
    document.getElementById("sim-aho-val").textContent = fmtARS(simAhorro);

    // Upcoming vencimientos timeline (relativo a la fecha de hoy)
    const nowD = new Date();
    const refDate = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate());
    const upcoming = state.compromisos
      .filter((x) => x.estado !== "Pagado" && x.vencimiento)
      .map((x) => {
        const dt = parseDisplayDate(x.vencimiento);
        const days = dt ? Math.round((dt - refDate) / 86400000) : 9999;
        return { ...x, days };
      })
      .filter((x) => x.days >= -15 && x.days <= 45)
      .sort((a, b) => a.days - b.days)
      .slice(0, 6);

    document.getElementById("timeline-vtos").innerHTML = upcoming.length
      ? `<div class="timeline">${upcoming
          .map(
            (u) => `<div class="tl-item" data-pay-comp="${escapeHtml(u.id)}" title="Tocá para registrar pago">
            <div class="tl-left">
              <div class="tl-title">${escapeHtml(u.acreedor)} — ${escapeHtml(u.concepto)}</div>
              <div class="tl-meta">Vto. ${escapeHtml(u.vencimiento)} · ${escapeHtml(u.estado)}</div>
            </div>
            <div class="tl-right" style="display:flex;align-items:center;gap:8px">
              <div>
                <div class="tl-amt money">${fmtARS(u.importe)}</div>
                <div class="tl-days ${u.days <= 10 ? "soon" : "ok"}">${u.days < 0 ? `Hace ${Math.abs(u.days)}d` : u.days === 0 ? "Hoy" : `En ${u.days}d`}</div>
              </div>
              <button type="button" class="btn-pay-mini" data-pay-comp="${escapeHtml(u.id)}">Pagar</button>
            </div>
          </div>`
          )
          .join("")}</div>`
      : `<p class="muted-p">Sin vencimientos próximos registrados.</p>`;

    // Guido consolidado (con botones Pagar individuales y Pagar todo)
    const guidoComp = state.compromisos.filter(
      (x) => x.mes === activeMes && (x.acreedor === "Guido" || x.acreedor === "Alquiler" || x.acreedor === "ABSA")
    );
    const alqDic = guidoComp.find((x) => x.acreedor === "Alquiler" && x.estado !== "Pagado");
    const absas = guidoComp.filter((x) => x.acreedor === "ABSA" && x.estado !== "Pagado");
    const guidoPers = guidoComp.find((x) => x.acreedor === "Guido" && x.estado !== "Pagado");
    const guidoUnpaid = [alqDic, ...absas, guidoPers].filter(Boolean);
    const subViv = (alqDic ? alqDic.importe : 0) + absas.reduce((s, x) => s + x.importe, 0);
    const subPers = guidoPers ? guidoPers.importe : 0;

    // Guido consolidado (oculto si se quitó la tarjeta personal del Dashboard)
    const guidoCardEl = document.getElementById("guido-card");
    if (guidoCardEl) {
      guidoCardEl.innerHTML = guidoUnpaid.length
        ? `
      ${alqDic ? `<div class="kv-row"><span>Alquiler ${escapeHtml(mesNombre(activeMes))}</span><span class="kv-val"><span class="money">${fmtARS(alqDic.importe)}</span> <button type="button" class="btn-pay-mini" data-pay-comp="${escapeHtml(alqDic.id)}">Pagar</button></span></div>` : ""}
      ${absas.map((a) => `<div class="kv-row"><span>ABSA ${escapeHtml(a.concepto)}</span><span class="kv-val"><span class="money">${fmtARS(a.importe)}</span> <button type="button" class="btn-pay-mini" data-pay-comp="${escapeHtml(a.id)}">Pagar</button></span></div>`).join("")}
      <div class="kv-row subtotal"><span>Subtotal vivienda</span><span class="kv-val money">${fmtARS(subViv)}</span></div>
      ${guidoPers ? `<div class="kv-row"><span>Deuda personal (cine)</span><span class="kv-val"><span class="money">${fmtARS(subPers)}</span> <button type="button" class="btn-pay-mini" data-pay-comp="${escapeHtml(guidoPers.id)}">Pagar</button></span></div>` : ""}
      <div class="kv-row total">
        <span>Total a transferir</span>
        <span class="kv-val"><span class="money">${fmtARS(subViv + subPers)}</span> <button type="button" class="btn-pay-mini" id="btn-pay-guido-all">Pagar todo</button></span>
      </div>
      <div class="kv-note" style="margin-top:8px">Ya incluido en Pagos de ${escapeHtml(mesNombre(activeMes))}.</div>
    `
        : guidoComp.length
          ? `<div class="kv-row result"><span>Todo lo de Guido de ${escapeHtml(mesNombre(activeMes))} está pagado</span><span>✓</span></div>`
          : `<p class="muted-p">Sin conceptos de Guido en ${escapeHtml(mesLong(activeMes))}.</p>`;
    }

    // Donut deudas
    document.getElementById("chip-total-deuda").textContent = fmtARS(c.totalDeudas);
    const blkEntries = Object.entries(c.deudasBloques).sort((a, b) => b[1] - a[1]);
    const ddEl = document.getElementById("donut-deudas");
    ddEl.innerHTML = buildDonutSvg(blkEntries, c.totalDeudas, 150);
    bindTooltips(ddEl);
    document.getElementById("deudas-bloques-legend").innerHTML = blkEntries
      .map(
        ([name, val], i) => `<div class="legend-item">
          <span class="legend-left"><span class="legend-dot" style="background:${DONUT_PALETTE[i % DONUT_PALETTE.length]}"></span>${escapeHtml(name)}</span>
          <strong class="money">${fmtPct(c.totalDeudas ? (val / c.totalDeudas) * 100 : 0)}</strong>
        </div>`
      )
      .join("");

    // Alertas automáticas reales (generadas en vivo desde Supabase / estado actual)
    const liveAlerts = [];
    const negCuentas = (state.cuentas || []).filter((ct) => Number(ct.saldo || 0) < -0.01);
    negCuentas.forEach((ct) => liveAlerts.push(`Saldo negativo en ${ct.nombre}: ${fmtARS(ct.saldo)}.`));

    const overdueComps = (state.compromisos || []).filter((x) => {
      if (x.estado === "Pagado") return false;
      if (x.estado === "Vencido") return true;
      const dt = parseDisplayDate(x.vencimiento);
      return dt && Math.round((dt - refDate) / 86400000) < 0;
    });
    if (overdueComps.length) {
      const ovTotal = overdueComps.reduce((s, x) => s + Number(x.importe || 0), 0);
      liveAlerts.push(`${overdueComps.length} compromiso(s) vencido(s) por ${fmtARS(ovTotal)}.`);
    }

    const soonComps = (state.compromisos || []).filter((x) => {
      if (x.estado === "Pagado" || !x.vencimiento) return false;
      const dt = parseDisplayDate(x.vencimiento);
      if (!dt) return false;
      const d = Math.round((dt - refDate) / 86400000);
      return d >= 0 && d <= 5;
    });
    if (soonComps.length) {
      const sTotal = soonComps.reduce((s, x) => s + Number(x.importe || 0), 0);
      liveAlerts.push(`${soonComps.length} compromiso(s) vence(n) en los próximos 5 días (${fmtARS(sTotal)}).`);
    }

    const tcEnCurso = (state.tarjetasConsumos || []).filter((x) => x.estado === "En curso");
    if (tcEnCurso.length) {
      const tcTot = tcEnCurso.reduce((s, x) => s + Number(x.importe || 0), 0);
      liveAlerts.push(`Tarjetas en curso: ${fmtARS(tcTot)} en ${tcEnCurso.length} consumo(s) sin cerrar resumen.`);
    }

    const alertCard = document.querySelector(".alert-banner-card");
    const alertas = liveAlerts.length ? liveAlerts : state.alertas || [];
    if (alertCard) alertCard.hidden = alertas.length === 0;
    document.getElementById("chip-alertas").textContent = `${alertas.length} ${alertas.length === 1 ? "activa" : "activas"}`;
    document.getElementById("alertas-list").innerHTML = alertas.map((a) => `<li>${escapeHtml(a)}</li>`).join("");

    // Onboarding card for brand-new users (no movements, no balance, no pagos)
    const onbCard = document.getElementById("onboarding-card");
    if (onbCard) {
      onbCard.hidden = !(state.movimientos.length === 0 && c.totalDisponible === 0 && state.compromisos.length === 0);
    }

    // Bitcoin (separado del balance ARS)
    renderBitcoin();
  };

  const BTC_RATE_KEY = "synaux_btc_ars_rate";
  let liveBtcArs = 0;
  try {
    const cachedRate = JSON.parse(localStorage.getItem(BTC_RATE_KEY) || "null");
    if (cachedRate && Number(cachedRate.ars) > 0) liveBtcArs = Number(cachedRate.ars);
  } catch (_) {}

  const getEffectiveBtc = () => {
    const ops = (state.inversiones || []).filter((it) => String(it.activo || "").toUpperCase() === "BTC");
    if (ops.length > 0) {
      const qty = ops.reduce((s, it) => s + (it.tipo === "Venta" ? -Number(it.cantidad || 0) : Number(it.cantidad || 0)), 0);
      return { qty: Math.max(qty, 0), refArs: 0, source: "ops" };
    }
    const hist = [...(state.bitcoin?.historial || [])].sort((a, b) => (b.mes || "").localeCompare(a.mes || ""));
    const latest = hist[0];
    return { qty: latest ? Number(latest.btc || 0) : 0, refArs: latest?.ars ? Number(latest.ars) : 0, source: "hist" };
  };

  const fetchBtcArsRate = async (force = false) => {
    try {
      const cached = JSON.parse(localStorage.getItem(BTC_RATE_KEY) || "null");
      if (!force && cached && Number(cached.ars) > 0 && Date.now() - Number(cached.ts || 0) < 5 * 60 * 1000) {
        liveBtcArs = Number(cached.ars);
        return liveBtcArs;
      }
      const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=ars");
      if (!res.ok) return liveBtcArs;
      const json = await res.json();
      const rate = Number(json?.bitcoin?.ars || 0);
      if (rate > 0) {
        liveBtcArs = rate;
        localStorage.setItem(BTC_RATE_KEY, JSON.stringify({ ars: rate, ts: Date.now() }));
        renderBitcoin();
        renderInversiones();
        const btcWalletEl = document.getElementById("btc-wallet-ars");
        const btcWalletSub = document.getElementById("btc-wallet-sub");
        const latestBtc = getEffectiveBtc().qty;
        if (btcWalletEl) {
          btcWalletEl.textContent = latestBtc > 0 ? fmtARS(latestBtc * rate) : "$ 0,00";
        }
        if (btcWalletSub) {
          btcWalletSub.textContent = latestBtc > 0 ? `${latestBtc.toFixed(6)} BTC · vivo` : `1 BTC ≈ ${fmtARS(rate)}`;
        }
      }
    } catch (_) {}
    return liveBtcArs;
  };

  const renderBitcoin = () => {
    const panel = document.getElementById("btc-panel");
    if (!panel) return;
    if (!state.bitcoin) state.bitcoin = { historial: [] };
    const hist = [...state.bitcoin.historial].sort((a, b) => (b.mes || "").localeCompare(a.mes || ""));
    if (!hist.length) {
      panel.innerHTML = `<p class="muted-p">Todavía no cargaste tu saldo actual de Bitcoin. Tocá <strong>+ Cargar saldo BTC</strong> para registrar el de ${escapeHtml(mesLong(currentMesKey()))}.</p>`;
      return;
    }
    const latest = hist[0];
    const prev = hist[1];
    const diffBtc = prev ? latest.btc - prev.btc : null;
    const liveVal = liveBtcArs > 0 ? Number(latest.btc) * liveBtcArs : 0;
    panel.innerHTML = `
      <div class="btc-top">
        <div class="btc-big money">${Number(latest.btc).toLocaleString("es-AR", { minimumFractionDigits: 8, maximumFractionDigits: 8 })} BTC</div>
        ${liveVal > 0 ? `<div class="btc-sub money">≈ ${fmtARS(liveVal)} (cotiz. actual)</div>` : latest.ars ? `<div class="btc-sub money">≈ ${fmtARS(latest.ars)} (ref.)</div>` : ""}
        ${diffBtc !== null ? `<div class="btc-sub ${diffBtc >= 0 ? "pos" : "neg"}">${diffBtc >= 0 ? "+" : ""}${diffBtc.toFixed(8)} BTC vs mes ant.</div>` : ""}
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Mes</th><th class="num">Saldo (BTC)</th><th class="num">Ref. ARS</th><th>Nota</th><th></th></tr></thead>
          <tbody>
            ${hist
              .map(
                (h) => `<tr>
                  <td><strong>${escapeHtml(h.mes)}</strong></td>
                  <td class="num money">${Number(h.btc).toFixed(8)} BTC</td>
                  <td class="num money">${h.ars ? fmtARS(h.ars) : "—"}</td>
                  <td class="muted-cell">${escapeHtml(h.nota || "")}</td>
                  <td><button class="btn-icon" data-del-btc="${escapeHtml(h.mes)}" title="Eliminar">✕</button></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  };

  // Populate filter selects
  const populateFilters = () => {
    const fill = (id, items, placeholder) => {
      const el = document.getElementById(id);
      const prev = el.value;
      el.innerHTML = `<option value="">${placeholder}</option>` + items.map((x) => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("");
      el.value = prev;
    };
    fill("mov-filter-tipo", state.catalogos.tipos, "Todos los tipos");
    fill("mov-filter-cat", state.catalogos.categorias, "Todas las categorías");
    fill("mov-filter-cuenta", state.catalogos.cuentas, "Todas las cuentas");
    fill("mov-filter-estado", state.catalogos.estadosMov, "Todos los estados");
    fill("comp-filter-mes", compMonthOrder(), "Todos los meses");
    fill("comp-filter-estado", state.catalogos.estadosComp, "Todos los estados");
    fill("comp-filter-bloque", [...new Set(state.compromisos.map((x) => x.bloque))], "Todos los bloques");

    const fillPlain = (id, items) => {
      document.getElementById(id).innerHTML = items.map((x) => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("");
    };
    fillPlain("f-tipo", state.catalogos.tipos);
    fillPlain("f-categoria", state.catalogos.categorias);
    fillPlain("f-cuenta", state.catalogos.cuentas);
    fillPlain("f-estado", state.catalogos.estadosMov);
    if (document.getElementById("tc-categoria")) fillPlain("tc-categoria", state.catalogos.categorias);
  };

  const renderMovimientos = () => {
    const q = document.getElementById("mov-search").value.trim().toLowerCase();
    const fTipo = document.getElementById("mov-filter-tipo").value;
    const fCat = document.getElementById("mov-filter-cat").value;
    const fCuenta = document.getElementById("mov-filter-cuenta").value;
    const fEst = document.getElementById("mov-filter-estado").value;

    const list = state.movimientos
      .filter((m) => {
        if (fTipo && m.tipo !== fTipo) return false;
        if (fCat && m.categoria !== fCat) return false;
        if (fCuenta && m.cuenta !== fCuenta) return false;
        if (fEst && m.estado !== fEst) return false;
        if (q && !`${m.fechaDisplay} ${m.categoria} ${m.subcategoria} ${m.detalle} ${m.cuenta}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const byFecha = (b.fecha || "").localeCompare(a.fecha || "");
        if (byFecha !== 0) return byFecha;
        const byCreated = (b.createdAt || "").localeCompare(a.createdAt || "");
        if (byCreated !== 0) return byCreated;
        return String(b.id || "").localeCompare(String(a.id || ""));
      });

    const sumIng = list.filter((m) => m.tipo === "Ingreso").reduce((s, m) => s + m.importe, 0);
    const sumRei = list.filter((m) => m.tipo === "Reintegro").reduce((s, m) => s + m.importe, 0);
    const sumEgr = list.filter((m) => m.tipo === "Egreso").reduce((s, m) => s + m.importe, 0);

    document.getElementById("mov-summary").innerHTML = `
      <span>Mostrando <strong>${list.length}</strong> movimientos</span>
      <span>Ingresos: <strong class="pos money">${fmtARS(sumIng)}</strong></span>
      <span>Reintegros: <strong class="pos money">${fmtARS(sumRei)}</strong></span>
      <span>Egresos: <strong class="neg money">${fmtARS(sumEgr)}</strong></span>
    `;

    const movAmtFmt = (m) => {
      if (m.tipo === "Ingreso" || m.tipo === "Reintegro") return `+${fmtARS(m.importe)}`;
      if (m.tipo === "Egreso") return `-${fmtARS(m.importe)}`;
      return fmtARS(m.importe);
    };
    const movTipoPill = (tipo) => {
      if (tipo === "Ingreso" || tipo === "Reintegro") return "ok";
      if (tipo === "Transferencia") return "info";
      return "muted-pill";
    };

    // Grouped view (Por fecha / Por tipo desplegable) con botones Editar/Eliminar visibles
    const movGrp = document.getElementById("mov-grouped");
    if (movGrp) {
      const mode = window.__movViewMode || "fecha";
      const renderRow = (m) => {
        const amtCls = m.tipo === "Ingreso" || m.tipo === "Reintegro" ? "pos" : "";
        return `<div class="grp-row ${m.id === lastEditedId ? "flash-row" : ""}" data-more-mov="${escapeHtml(m.id)}">
          <div class="grp-row-main">
            <div class="grp-row-title">
              <span>${escapeHtml(prettyLabel(m.subcategoria))}</span>
              ${m.estado !== "Confirmado" ? `<span class="pill ${statusPillClass(m.estado)}">${escapeHtml(m.estado)}</span>` : ""}
            </div>
            <div class="grp-row-meta">${mode === "tipo" ? `${escapeHtml(m.fechaDisplay)} · ` : ""}${escapeHtml(m.cuenta)} · ${escapeHtml(m.categoria)}${m.detalle ? ` · ${escapeHtml(m.detalle)}` : ""}</div>
          </div>
          <div class="grp-row-right">
            <span class="grp-row-amt money ${amtCls}">${movAmtFmt(m)}</span>
            ${m.tipo !== "Transferencia" ? `<button type="button" class="act-btn" data-edit-mov="${escapeHtml(m.id)}" title="Editar" aria-label="Editar">✎</button>` : ""}
            ${m.custom || m.row ? `<button type="button" class="act-btn danger" data-del-mov="${escapeHtml(m.id)}" title="Eliminar" aria-label="Eliminar">✕</button>` : ""}
          </div>
        </div>`;
      };

      if (!list.length) {
        movGrp.innerHTML = `<div class="empty-state">No hay movimientos para este filtro.</div>`;
      } else if (mode === "tipo") {
        const order = ["Egreso", "Ingreso", "Reintegro", "Transferencia"];
        const groups = {};
        list.forEach((m) => {
          const k = m.tipo || "Egreso";
          if (!groups[k]) groups[k] = [];
          groups[k].push(m);
        });
        movGrp.innerHTML = order
          .filter((k) => groups[k]?.length)
          .map((k, idx) => {
            const arr = groups[k];
            const sum = arr.reduce((s, x) => s + Number(x.importe || 0), 0);
            const label = k === "Egreso" ? "Egresos" : k === "Ingreso" ? "Ingresos" : k === "Reintegro" ? "Reintegros" : "Transferencias";
            return `<details class="grp-block" ${idx < 2 ? "open" : ""}>
              <summary class="grp-head">
                <span class="grp-head-left"><span>${label}</span><span class="grp-count">${arr.length}</span></span>
                <strong class="money ${k === "Ingreso" || k === "Reintegro" ? "pos" : ""}">${fmtARS(sum)}</strong>
              </summary>
              <div class="grp-rows">${arr.map(renderRow).join("")}</div>
            </details>`;
          })
          .join("");
      } else {
        const byDate = [];
        const map = {};
        list.forEach((m) => {
          const key = m.fechaDisplay || m.fecha || "Sin fecha";
          if (!map[key]) { map[key] = []; byDate.push(key); }
          map[key].push(m);
        });
        movGrp.innerHTML = byDate
          .map((day, idx) => {
            const arr = map[day];
            const net = arr.reduce((s, x) => s + (x.tipo === "Egreso" ? -x.importe : x.tipo === "Ingreso" || x.tipo === "Reintegro" ? x.importe : 0), 0);
            return `<details class="grp-block" ${idx < 3 ? "open" : ""}>
              <summary class="grp-head">
                <span class="grp-head-left"><span>${escapeHtml(day)}</span><span class="grp-count">${arr.length}</span></span>
                <strong class="money ${net > 0 ? "pos" : net < 0 ? "neg" : ""}">${net > 0 ? "+" : ""}${fmtARS(net)}</strong>
              </summary>
              <div class="grp-rows">${arr.map(renderRow).join("")}</div>
            </details>`;
          })
          .join("");
      }
    }
  };

  const renderCompromisos = (c) => {
    const activeCompMes = document.getElementById("comp-filter-mes").value;
    document.getElementById("comp-months").innerHTML = compMonthOrder().map(
      (m) => `<button class="month-pill ${activeCompMes === m ? "active" : ""}" data-pick-mes="${escapeHtml(m)}">
        <div class="mp-label">${escapeHtml(m)}</div>
        <div class="mp-val money">${fmtARS(c.compByMes[m] || 0)}</div>
      </button>`
    ).join("");

    const q = document.getElementById("comp-search").value.trim().toLowerCase();
    const fEst = document.getElementById("comp-filter-estado").value;
    const fBlk = document.getElementById("comp-filter-bloque").value;

    const list = state.compromisos.filter((x) => {
      if (activeCompMes && x.mes !== activeCompMes) return false;
      if (fEst && x.estado !== fEst) return false;
      if (fBlk && x.bloque !== fBlk) return false;
      if (q && !`${x.acreedor} ${x.concepto} ${x.observaciones}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const totalPend = list.filter((x) => x.estado !== "Pagado").reduce((s, x) => s + x.importe, 0);
    const totalPag = list.filter((x) => x.estado === "Pagado").reduce((s, x) => s + x.importe, 0);
    document.getElementById("comp-summary").innerHTML = `
      <span>Mostrando <strong>${list.length}</strong> pagos</span>
      <span>Pendiente / prog.: <strong class="neg money">${fmtARS(totalPend)}</strong></span>
      <span>Pagado: <strong class="pos money">${fmtARS(totalPag)}</strong></span>
    `;

    // Grouped view (Por estado desplegable / Por mes) para Pagos
    const compGrp = document.getElementById("comp-grouped");
    if (compGrp) {
      const mode = window.__compViewMode || "estado";
      const renderCompRow = (x) => `<div class="grp-row" data-more-comp="${escapeHtml(x.id)}">
        <div class="grp-row-main">
          <div class="grp-row-title">
            <span>${escapeHtml(x.acreedor)} — ${escapeHtml(x.concepto)}</span>
            <span class="chip neutral">${escapeHtml(x.bloque)}</span>
          </div>
          <div class="grp-row-meta">${escapeHtml(x.mes)}${x.vencimiento ? ` · Vto. ${escapeHtml(x.vencimiento)}` : ""}${x.observaciones ? ` · ${escapeHtml(x.observaciones)}` : ""}</div>
        </div>
        <div class="grp-row-right">
          <span class="grp-row-amt money">${fmtARS(x.importe)}</span>
          ${x.estado !== "Pagado"
            ? `<button type="button" class="btn-pay-mini" data-pay-comp="${escapeHtml(x.id)}">Pagar</button>`
            : `<span class="pill ok">Pagado</span>`}
        </div>
      </div>`;

      if (!list.length) {
        compGrp.innerHTML = `<div class="empty-state">No hay pagos para este filtro.</div>`;
      } else if (mode === "mes") {
        const byMes = {};
        const order = [];
        list.forEach((x) => {
          const k = x.mes || "Sin mes";
          if (!byMes[k]) { byMes[k] = []; order.push(k); }
          byMes[k].push(x);
        });
        order.sort((a, b) => mesSortVal(a) - mesSortVal(b));
        compGrp.innerHTML = order
          .map((m) => {
            const arr = byMes[m];
            const pend = arr.filter((x) => x.estado !== "Pagado").reduce((s, x) => s + x.importe, 0);
            return `<details class="grp-block" ${pend > 0 ? "open" : ""}>
              <summary class="grp-head">
                <span class="grp-head-left"><span>${escapeHtml(m)}</span><span class="grp-count">${arr.length}</span></span>
                <strong class="money ${pend > 0 ? "" : "pos"}">${pend > 0 ? fmtARS(pend) : "Al día ✓"}</strong>
              </summary>
              <div class="grp-rows">${arr.map(renderCompRow).join("")}</div>
            </details>`;
          })
          .join("");
      } else {
        const estOrder = ["Vencido", "Pendiente", "Por confirmar", "Programado", "Pagado"];
        const byEst = {};
        list.forEach((x) => {
          const k = estOrder.includes(x.estado) ? x.estado : "Pendiente";
          if (!byEst[k]) byEst[k] = [];
          byEst[k].push(x);
        });
        compGrp.innerHTML = estOrder
          .filter((k) => byEst[k]?.length)
          .map((k) => {
            const arr = byEst[k];
            const sum = arr.reduce((s, x) => s + Number(x.importe || 0), 0);
            return `<details class="grp-block" ${k !== "Pagado" ? "open" : ""}>
              <summary class="grp-head">
                <span class="grp-head-left"><span class="pill ${statusPillClass(k)}">${k}</span><span class="grp-count">${arr.length}</span></span>
                <strong class="money">${fmtARS(sum)}</strong>
              </summary>
              <div class="grp-rows">${arr.map(renderCompRow).join("")}</div>
            </details>`;
          })
          .join("");
      }
    }

  };

  const renderDeudas = (c) => {
    document.getElementById("deudas-total-chip").textContent = `Total: ${fmtARS(c.totalDeudas)}`;
    const entries = Object.entries(c.deudasBloques).sort((a, b) => b[1] - a[1]);
    document.getElementById("deudas-resumen-bars").innerHTML = entries
      .map(([b, v], i) => {
        const pct = c.totalDeudas ? (v / c.totalDeudas) * 100 : 0;
        return `<div class="bar-row">
          <div class="bar-meta"><span>${escapeHtml(b)}</span><strong class="money">${fmtARS(v)} (${fmtPct(pct)})</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(pct, 1.2)}%;background:${DONUT_PALETTE[i % DONUT_PALETTE.length]}"></div></div>
        </div>`;
      })
      .join("");

    const acChip = document.getElementById("acobrar-total-chip");
    if (acChip) acChip.textContent = `A cobrar: ${fmtARS(c.totalACobrar || 0)}`;
    const tab = window.__deudasTab || "debo";
    const distCard = document.getElementById("deudas-dist-card");
    const listCard = document.getElementById("deudas-list-card");
    const acCard = document.getElementById("acobrar-list-card");
    if (distCard) distCard.hidden = tab === "cobrar";
    if (listCard) listCard.hidden = tab === "cobrar";
    if (acCard) acCard.hidden = tab !== "cobrar";
    if (acChip) acChip.hidden = tab !== "cobrar" && !(c.totalACobrar > 0);

    // Render "Me deben"
    const acGrp = document.getElementById("acobrar-grouped");
    if (acGrp) {
      const acIndexed = state.deudas
        .map((d, idx) => ({ d, idx }))
        .filter(({ d }) => d.bloque === "A cobrar");
      if (!acIndexed.length) {
        acGrp.innerHTML = `<div class="empty-state">No tenés plata pendiente a cobrar. Tocá <strong>Agregar</strong> para anotar un préstamo, gasto compartido o devolución pendiente (ej. Uber).</div>`;
      } else {
        const pend = acIndexed.filter(({ d }) => Number(d.saldo || 0) > 0 && !/cobrad|saldad|cancelad/i.test(d.estado || ""));
        const done = acIndexed.filter(({ d }) => !pend.some((p) => p.idx === acIndexed.find((z) => z.d === d)?.idx));
        const renderAcRow = ({ d, idx }) => {
          const isDone = Number(d.saldo || 0) <= 0 || /cobrad|saldad|cancelad/i.test(d.estado || "");
          return `<div class="grp-row" data-more-deuda="${idx}">
            <div class="grp-row-main">
              <div class="grp-row-title">
                <span>${escapeHtml(d.acreedor)}</span>
                <span class="pill ${isDone ? "ok" : "info"}">${escapeHtml(d.estado || (isDone ? "Cobrado" : "Por cobrar"))}</span>
              </div>
              <div class="grp-row-meta">${escapeHtml(d.concepto)}${d.observaciones ? ` · ${escapeHtml(d.observaciones)}` : ""}</div>
            </div>
            <div class="grp-row-right">
              <span class="grp-row-amt money ${isDone ? "" : "pos"}">${fmtARS(d.saldo)}</span>
              ${!isDone ? `<button type="button" class="btn-pay-mini" data-pay-deuda="${idx}">Cobrar</button>` : ""}
              <button type="button" class="act-btn" data-edit-deuda="${idx}" title="Editar saldo" aria-label="Editar saldo">✎</button>
              <button type="button" class="act-btn danger" data-del-deuda="${idx}" title="Eliminar" aria-label="Eliminar">✕</button>
            </div>
          </div>`;
        };
        const sumPend = pend.reduce((s, x) => s + Number(x.d.saldo || 0), 0);
        acGrp.innerHTML =
          (pend.length
            ? `<details class="grp-block" open><summary class="grp-head"><span class="grp-head-left"><span>Por cobrar</span><span class="grp-count">${pend.length}</span></span><strong class="money pos">${fmtARS(sumPend)}</strong></summary><div class="grp-rows">${pend.map(renderAcRow).join("")}</div></details>`
            : "") +
          (done.length
            ? `<details class="grp-block"><summary class="grp-head"><span class="grp-head-left"><span>Cobrado</span><span class="grp-count">${done.length}</span></span><strong class="money">${done.length} ítem(s)</strong></summary><div class="grp-rows">${done.map(renderAcRow).join("")}</div></details>`
            : "");
      }
    }

    const deuGrp = document.getElementById("deudas-grouped");
    if (deuGrp) {
      const q = (document.getElementById("deudas-search")?.value || "").trim().toLowerCase();
      const mode = window.__deudasViewMode || "bloque";
      const indexed = state.deudas
        .map((d, idx) => ({ d, idx }))
        .filter(({ d }) => d.bloque !== "A cobrar")
        .filter(({ d }) => !q || `${d.acreedor} ${d.concepto} ${d.bloque} ${d.estado}`.toLowerCase().includes(q));

      const renderDeuRow = ({ d, idx }) => {
        const pct = c.totalDeudas ? (d.saldo / c.totalDeudas) * 100 : 0;
        const metaParts = [
          mode === "estado" ? d.bloque : null,
          d.concepto,
          fmtPct(pct),
          d.tna != null ? `TNA ${fmtPct(d.tna)}` : null,
          d.cuota != null ? `Cuota ${fmtARS(d.cuota)}` : null,
          d.vencimiento ? `Vto. ${d.vencimiento}` : null,
        ].filter(Boolean);
        return `<div class="grp-row" data-more-deuda="${idx}">
          <div class="grp-row-main">
            <div class="grp-row-title">
              <span>${escapeHtml(d.acreedor)}</span>
              <span class="pill ${statusPillClass(d.estado)}">${escapeHtml(d.estado)}</span>
            </div>
            <div class="grp-row-meta">${escapeHtml(metaParts.join(" · "))}</div>
          </div>
          <div class="grp-row-right">
            <span class="grp-row-amt money">${fmtARS(d.saldo)}</span>
            ${Number(d.saldo || 0) > 0 && !/saldad|cancelad|pagad/i.test(d.estado || "")
              ? `<button type="button" class="btn-pay-mini" data-pay-deuda="${idx}">Pagar</button>
                 <button type="button" class="act-btn" data-sched-deuda="${idx}" title="Programar en Pagos" aria-label="Programar en Pagos">📅</button>`
              : ""}
            <button type="button" class="act-btn" data-edit-deuda="${idx}" title="Editar saldo" aria-label="Editar saldo">✎</button>
            <button type="button" class="act-btn danger" data-del-deuda="${idx}" title="Eliminar deuda" aria-label="Eliminar deuda">✕</button>
          </div>
        </div>`;
      };

      if (!indexed.length) {
        deuGrp.innerHTML = `<div class="empty-state">No hay deudas para este filtro.</div>`;
      } else {
        const groups = {};
        const order = [];
        indexed.forEach((item) => {
          const k = mode === "estado" ? (item.d.estado || "Activa") : (item.d.bloque || "Otros");
          if (!groups[k]) { groups[k] = []; order.push(k); }
          groups[k].push(item);
        });
        order.sort((a, b) => {
          const sumA = groups[a].reduce((s, x) => s + Number(x.d.saldo || 0), 0);
          const sumB = groups[b].reduce((s, x) => s + Number(x.d.saldo || 0), 0);
          return sumB - sumA;
        });
        deuGrp.innerHTML = order
          .map((k, i) => {
            const arr = groups[k];
            const sum = arr.reduce((s, x) => s + Number(x.d.saldo || 0), 0);
            const pct = c.totalDeudas ? (sum / c.totalDeudas) * 100 : 0;
            const isClosed = mode === "estado" && /cancelad|pagad|saldad/i.test(k);
            return `<details class="grp-block" ${!isClosed && i < 4 ? "open" : ""}>
              <summary class="grp-head">
                <span class="grp-head-left">
                  ${mode === "estado" ? `<span class="pill ${statusPillClass(k)}">${escapeHtml(k)}</span>` : `<span>${escapeHtml(k)}</span>`}
                  <span class="grp-count">${arr.length}</span>
                </span>
                <strong class="money">${fmtARS(sum)} <span class="kv-note">(${fmtPct(pct)})</span></strong>
              </summary>
              <div class="grp-rows">${arr.map(renderDeuRow).join("")}</div>
            </details>`;
          })
          .join("");
      }
    }
  };

  const renderTarjetas = () => {
    const kpiEl = document.getElementById("tc-kpi-grid");
    const gridEl = document.getElementById("tc-cards-grid");
    const tcGrp = document.getElementById("tc-grouped");
    const sumEl = document.getElementById("tc-summary");
    const filterTarj = document.getElementById("tc-filter-tarjeta");
    if (!kpiEl || !gridEl || !tcGrp) return;
    if (!state.tarjetasConsumos) state.tarjetasConsumos = [];

    const all = state.tarjetasConsumos;
    const enCurso = all.filter((x) => x.estado === "En curso");
    const facturados = all.filter((x) => x.estado === "Facturado");
    const totalEnCurso = enCurso.reduce((s, x) => s + Number(x.importe || 0), 0);
    const totalFact = facturados.reduce((s, x) => s + Number(x.importe || 0), 0);

    // Populate filter options dynamically
    if (filterTarj) {
      const prev = filterTarj.value;
      const names = [...new Set(["Visa", "Mastercard", "Naranja", "Mercado Pago", ...all.map((x) => x.tarjeta)])];
      filterTarj.innerHTML = `<option value="">Todas las tarjetas</option>` + names.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("");
      filterTarj.value = prev;
    }

    kpiEl.innerHTML = `
      <div class="kpi amber">
        <div class="kpi-label">Total en curso (próximo resumen)</div>
        <div class="kpi-value money">${fmtARS(totalEnCurso)}</div>
        <div class="kpi-sub">${enCurso.length} consumo(s) sin facturar · no resta del banco</div>
      </div>
      <div class="kpi indigo">
        <div class="kpi-label">Tarjetas activas con consumos</div>
        <div class="kpi-value">${new Set(enCurso.map((x) => x.tarjeta)).size}</div>
        <div class="kpi-sub">Estimado separado por tarjeta</div>
      </div>
      <div class="kpi green">
        <div class="kpi-label">Ya pasados a Compromisos</div>
        <div class="kpi-value money">${fmtARS(totalFact)}</div>
        <div class="kpi-sub">${facturados.length} consumo(s) facturado(s)</div>
      </div>
    `;

    // Cards grouped by tarjeta (only En curso totals + quick Cerrar resumen button)
    const byTarj = {};
    enCurso.forEach((it) => {
      const k = it.tarjeta || "Otra";
      if (!byTarj[k]) byTarj[k] = { total: 0, count: 0 };
      byTarj[k].total += Number(it.importe || 0);
      byTarj[k].count += 1;
    });
    const tarjKeys = Object.keys(byTarj).sort();
    gridEl.innerHTML = tarjKeys.length
      ? tarjKeys
          .map(
            (k) => `<div class="wallet-card">
              <div class="wallet-top">
                <span class="wallet-name"><span class="wallet-dot" style="background:#153B64"></span>${escapeHtml(k)}</span>
                <span class="kv-note">${byTarj[k].count} cons.</span>
              </div>
              <div class="wallet-bal money">${fmtARS(byTarj[k].total)}</div>
              <div style="margin-top:10px">
                <button type="button" class="btn btn-sm" style="width:100%;justify-content:center" data-close-tc="${escapeHtml(k)}">Cerrar resumen</button>
              </div>
            </div>`
          )
          .join("")
      : `<div class="empty-state" style="grid-column:1/-1">No tenés consumos en curso. Tocá <strong>Gasto con tarjeta</strong> para ir llevando tu aproximado del mes sin descontarlo del banco todavía.</div>`;

    // Filtered list
    const q = (document.getElementById("tc-search")?.value || "").trim().toLowerCase();
    const fTarj = filterTarj?.value || "";
    const fEst = document.getElementById("tc-filter-estado")?.value ?? "En curso";
    const list = all
      .filter((it) => {
        if (fTarj && it.tarjeta !== fTarj) return false;
        if (fEst && it.estado !== fEst) return false;
        if (q && !`${it.comercio} ${it.tarjeta} ${it.detalle} ${it.categoria} ${it.fechaDisplay}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const byF = (b.fecha || "").localeCompare(a.fecha || "");
        if (byF !== 0) return byF;
        return (b.createdAt || "").localeCompare(a.createdAt || "");
      });

    if (sumEl) {
      const sumList = list.reduce((s, x) => s + Number(x.importe || 0), 0);
      sumEl.innerHTML = `<span>Mostrando <strong>${list.length}</strong> consumo(s)</span><span>Subtotal: <strong class="money">${fmtARS(sumList)}</strong></span>`;
    }

    const mode = window.__tcViewMode || "fecha";
    const renderTcRow = (it) => `<div class="grp-row">
      <div class="grp-row-main">
        <div class="grp-row-title">
          <span>${escapeHtml(it.comercio)}</span>
          <span class="pill ${it.estado === "En curso" ? "warn" : "ok"}">${escapeHtml(it.estado)}</span>
        </div>
        <div class="grp-row-meta">${mode === "tarjeta" ? `${escapeHtml(it.fechaDisplay || isoToDisplay(it.fecha))} · ` : `${escapeHtml(it.tarjeta)} · `}${escapeHtml(it.categoria)}${it.detalle ? ` · ${escapeHtml(it.detalle)}` : ""}</div>
      </div>
      <div class="grp-row-right">
        <span class="grp-row-amt money">${fmtARS(it.importe)}</span>
        <button type="button" class="act-btn danger" data-del-tc="${escapeHtml(it.id)}" title="Eliminar" aria-label="Eliminar">✕</button>
      </div>
    </div>`;

    if (!list.length) {
      tcGrp.innerHTML = `<div class="empty-state">Sin consumos para este filtro.</div>`;
    } else {
      const groups = {};
      const order = [];
      list.forEach((it) => {
        const k = mode === "tarjeta" ? (it.tarjeta || "Otra") : (it.fechaDisplay || isoToDisplay(it.fecha) || "Sin fecha");
        if (!groups[k]) { groups[k] = []; order.push(k); }
        groups[k].push(it);
      });
      tcGrp.innerHTML = order
        .map((k, idx) => {
          const arr = groups[k];
          const sum = arr.reduce((s, x) => s + Number(x.importe || 0), 0);
          return `<details class="grp-block" ${idx < 3 ? "open" : ""}>
            <summary class="grp-head">
              <span class="grp-head-left"><span>${escapeHtml(k)}</span><span class="grp-count">${arr.length}</span></span>
              <strong class="money">${fmtARS(sum)}</strong>
            </summary>
            <div class="grp-rows">${arr.map(renderTcRow).join("")}</div>
          </details>`;
        })
        .join("");
    }
  };

  const renderInversiones = () => {
    const kpiEl = document.getElementById("inv-kpi-grid");
    const gridEl = document.getElementById("inv-activos-grid");
    const invGrp = document.getElementById("inv-grouped");
    const sumEl = document.getElementById("inv-summary");
    if (!kpiEl || !gridEl || !invGrp) return;
    if (!state.inversiones) state.inversiones = [];

    const allOps = state.inversiones;
    const btcInfo = getEffectiveBtc();
    const btcArsVal = liveBtcArs > 0 && btcInfo.qty > 0 ? btcInfo.qty * liveBtcArs : btcInfo.refArs;
    const comprasArs = allOps.filter((x) => x.tipo === "Compra").reduce((s, x) => s + Number(x.montoArs || 0), 0);
    const ventasArs = allOps.filter((x) => x.tipo === "Venta").reduce((s, x) => s + Number(x.montoArs || 0), 0);
    const reintBtc = allOps
      .filter((x) => x.tipo === "Reintegro" && String(x.activo || "").toUpperCase() === "BTC")
      .reduce((s, x) => s + Number(x.cantidad || 0), 0);
    const reintArs = liveBtcArs > 0 ? reintBtc * liveBtcArs : allOps.filter((x) => x.tipo === "Reintegro").reduce((s, x) => s + Number(x.montoArs || 0), 0);

    kpiEl.innerHTML = `
      <div class="kpi amber">
        <div class="kpi-label">Bitcoin acumulado</div>
        <div class="kpi-value money">${btcInfo.qty.toFixed(8)} BTC</div>
        <div class="kpi-sub">${btcArsVal > 0 ? `≈ ${fmtARS(btcArsVal)} (cotiz. actual)` : btcInfo.source === "ops" ? "Calculado desde operaciones" : "Cargá tu primera operación"}</div>
      </div>
      <div class="kpi indigo">
        <div class="kpi-label">Invertido neto (ARS)</div>
        <div class="kpi-value money">${fmtARS(comprasArs - ventasArs)}</div>
        <div class="kpi-sub">Compras ${fmtARS(comprasArs)} · Ventas ${fmtARS(ventasArs)}</div>
      </div>
      <div class="kpi green">
        <div class="kpi-label">Reintegros cripto (Lemon)</div>
        <div class="kpi-value money">${reintBtc.toFixed(8)} BTC</div>
        <div class="kpi-sub">${reintArs > 0 ? `≈ ${fmtARS(reintArs)} ganados en cashback` : "Cashback separado de ARS"}</div>
      </div>
    `;

    // Holdings separados por tipo: Criptomonedas vs Acciones / CEDEAR / FCI
    const CRYPTO_SET = new Set(["BTC", "USDT", "ETH", "SOL", "USDC", "DAI", "BNB", "ADA"]);
    const cryptoMap = {};
    const stockMap = {};
    allOps.forEach((op) => {
      const k = String(op.activo || "Otro").trim();
      const targetMap = CRYPTO_SET.has(k.toUpperCase()) ? cryptoMap : stockMap;
      if (!targetMap[k]) targetMap[k] = { qty: 0, ars: 0, ops: 0 };
      targetMap[k].qty += op.tipo === "Venta" ? -Number(op.cantidad || 0) : Number(op.cantidad || 0);
      targetMap[k].ars += op.tipo === "Venta" ? -Number(op.montoArs || 0) : Number(op.montoArs || 0);
      targetMap[k].ops += 1;
    });
    const cryptoKeys = Object.keys(cryptoMap);
    gridEl.innerHTML = cryptoKeys.length
      ? cryptoKeys
          .map((k) => {
            const a = cryptoMap[k];
            const isBtc = k.toUpperCase() === "BTC";
            const est = isBtc && liveBtcArs > 0 && a.qty > 0 ? fmtARS(a.qty * liveBtcArs) : "";
            return `<div class="wallet-card ${isBtc ? "btc-wallet" : ""}">
              <div class="wallet-top">
                <span class="wallet-name"><span class="wallet-dot" style="background:${isBtc ? "#f59e0b" : "#2496A7"}"></span>${escapeHtml(k)}</span>
                <span class="kv-note">${a.ops} op.</span>
              </div>
              <div class="wallet-bal money">${a.qty.toFixed(isBtc ? 8 : 4)}</div>
              ${est ? `<div class="wallet-btc-sub">≈ ${est}</div>` : `<div class="wallet-btc-sub">En cartera</div>`}
            </div>`;
          })
          .join("")
      : `<div class="empty-state" style="grid-column:1/-1">Todavía no cargaste criptomonedas. Tocá <strong>Nueva operación</strong> para sumar tus compras, ventas o reintegros cripto.</div>`;

    const stockCard = document.getElementById("inv-acciones-card");
    const stockGrid = document.getElementById("inv-acciones-grid");
    const stockKeys = Object.keys(stockMap);
    if (stockCard && stockGrid) {
      stockCard.hidden = stockKeys.length === 0;
      stockGrid.innerHTML = stockKeys
        .map((k) => {
          const a = stockMap[k];
          return `<div class="wallet-card">
            <div class="wallet-top">
              <span class="wallet-name"><span class="wallet-dot" style="background:#153B64"></span>${escapeHtml(k)}</span>
              <span class="kv-note">${a.ops} op.</span>
            </div>
            <div class="wallet-bal money">${a.ars > 0 ? fmtARS(a.ars) : a.qty.toFixed(2)}</div>
            <div class="wallet-btc-sub">${a.qty.toFixed(2)} nominales</div>
          </div>`;
        })
        .join("");
    }

    // Filtered list
    const q = (document.getElementById("inv-search")?.value || "").trim().toLowerCase();
    const fTipo = document.getElementById("inv-filter-tipo")?.value || "";
    const fAct = document.getElementById("inv-filter-activo")?.value || "";
    const list = allOps
      .filter((it) => {
        if (fTipo && it.tipo !== fTipo) return false;
        if (fAct && it.activo !== fAct) return false;
        if (q && !`${it.activo} ${it.plataforma} ${it.nota} ${it.fechaDisplay}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const byFecha = (b.fecha || "").localeCompare(a.fecha || "");
        if (byFecha !== 0) return byFecha;
        const byCreated = (b.createdAt || "").localeCompare(a.createdAt || "");
        if (byCreated !== 0) return byCreated;
        return String(b.id || "").localeCompare(String(a.id || ""));
      });

    if (sumEl) {
      sumEl.innerHTML = `<span>Mostrando <strong>${list.length}</strong> operaciones</span><span>Compras: <strong>${list.filter((x) => x.tipo === "Compra").length}</strong></span><span>Ventas: <strong>${list.filter((x) => x.tipo === "Venta").length}</strong></span><span>Reintegros: <strong class="pos">${list.filter((x) => x.tipo === "Reintegro").length}</strong></span>`;
    }

    const tipoPill = (t) => (t === "Reintegro" ? "ok" : t === "Compra" ? "info" : "warn");
    const invMode = window.__invViewMode || "fecha";
    const renderInvRow = (it) => `<div class="grp-row">
      <div class="grp-row-main">
        <div class="grp-row-title">
          <span>${escapeHtml(it.activo)}</span>
          <span class="pill ${tipoPill(it.tipo)}">${escapeHtml(it.tipo)}</span>
        </div>
        <div class="grp-row-meta">${invMode === "activo" ? `${escapeHtml(it.fechaDisplay || isoToDisplay(it.fecha))} · ` : ""}${escapeHtml(it.plataforma || "Lemon")}${Number(it.montoArs || 0) > 0 ? ` · ${fmtARS(it.montoArs)}` : ""}${it.nota ? ` · ${escapeHtml(it.nota)}` : ""}</div>
      </div>
      <div class="grp-row-right">
        <span class="grp-row-amt money ${it.tipo === "Venta" ? "neg" : "pos"}">${it.tipo === "Venta" ? "-" : "+"}${Number(it.cantidad).toFixed(it.activo === "BTC" ? 8 : 4)}</span>
        <button type="button" class="act-btn danger" data-del-inv="${escapeHtml(it.id)}" title="Eliminar" aria-label="Eliminar">✕</button>
      </div>
    </div>`;

    if (!list.length) {
      invGrp.innerHTML = `<div class="empty-state">Sin operaciones registradas.</div>`;
    } else {
      const groups = {};
      const order = [];
      list.forEach((it) => {
        const k = invMode === "activo" ? (it.activo || "Otro") : (it.fechaDisplay || isoToDisplay(it.fecha) || "Sin fecha");
        if (!groups[k]) { groups[k] = []; order.push(k); }
        groups[k].push(it);
      });
      invGrp.innerHTML = order
        .map((k, idx) => {
          const arr = groups[k];
          const sumArs = arr.reduce((s, x) => s + Number(x.montoArs || 0), 0);
          return `<details class="grp-block" ${idx < 3 ? "open" : ""}>
            <summary class="grp-head">
              <span class="grp-head-left"><span>${escapeHtml(k)}</span><span class="grp-count">${arr.length}</span></span>
              <strong class="money">${sumArs > 0 ? fmtARS(sumArs) : `${arr.length} op.`}</strong>
            </summary>
            <div class="grp-rows">${arr.map(renderInvRow).join("")}</div>
          </details>`;
        })
        .join("");
    }
  };

  const renderAnalisis = (c) => {
    document.getElementById("an-vida-total").textContent = `Total: ${fmtARS(c.vida)}`;
    const entries = Object.entries(c.vidaCats).sort((a, b) => b[1] - a[1]);
    const dvEl = document.getElementById("donut-vida");
    dvEl.innerHTML = buildDonutSvg(entries, c.vida, 200);
    bindTooltips(dvEl);

    document.getElementById("an-vida-bars").innerHTML = entries
      .map(([cat, val], i) => {
        const pct = c.vida ? (val / c.vida) * 100 : 0;
        return `<div class="bar-row">
          <div class="bar-meta"><span>${escapeHtml(cat)}</span><strong class="money">${fmtARS(val)} (${fmtPct(pct)})</strong></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(pct, 1.5)}%;background:${DONUT_PALETTE[i % DONUT_PALETTE.length]}"></div></div>
        </div>`;
      })
      .join("");

    const maxComp = Math.max(c.totalIng, c.totalEgrBrutos, 1);
    document.getElementById("an-composicion").innerHTML = `
      <div class="bar-row">
        <div class="bar-meta"><span>Total Ingresos (Sueldo + SAC + Rend.)</span><strong class="money">${fmtARS(c.totalIng)}</strong></div>
        <div class="bar-track"><div class="bar-fill green" style="width:${(c.totalIng / maxComp) * 100}%"></div></div>
      </div>
      <div class="bar-row">
        <div class="bar-meta"><span>Pagos de Deuda realizados</span><strong class="money">${fmtARS(c.deudaPagada)} (${c.totalEgrBrutos ? fmtPct((c.deudaPagada / c.totalEgrBrutos) * 100) : "0%"})</strong></div>
        <div class="bar-track"><div class="bar-fill amber" style="width:${(c.deudaPagada / maxComp) * 100}%"></div></div>
      </div>
      <div class="bar-row">
        <div class="bar-meta"><span>Gastos de vida (sin deuda)</span><strong class="money">${fmtARS(c.vida)} (${c.totalEgrBrutos ? fmtPct((c.vida / c.totalEgrBrutos) * 100) : "0%"})</strong></div>
        <div class="bar-track"><div class="bar-fill" style="width:${(c.vida / maxComp) * 100}%"></div></div>
      </div>
      <div class="bar-row">
        <div class="bar-meta"><span>Reintegros (separados)</span><strong class="money">${fmtARS(c.reintegros)}</strong></div>
        <div class="bar-track"><div class="bar-fill green" style="width:${Math.max((c.reintegros / maxComp) * 100, 1.5)}%"></div></div>
      </div>
      <div class="kv-row result" style="margin-top:16px"><span>Resultado Neto ${escapeHtml(mesLongCap(activeMes))}</span><span class="money">${fmtARS(c.resultadoNeto)}</span></div>
    `;
    const anChip = document.getElementById("an-mes-chip");
    if (anChip) anChip.textContent = mesLongCap(activeMes);

    // Topes / presupuestos por categoría
    const budEl = document.getElementById("an-budgets");
    if (budEl) {
      let budgets = {};
      try { budgets = JSON.parse(localStorage.getItem("synaux_budgets_ars") || "{}"); } catch (_) {}
      const activeBuds = Object.entries(budgets).filter(([, lim]) => Number(lim) > 0);
      budEl.innerHTML = activeBuds.length
        ? activeBuds
            .map(([cat, lim]) => {
              const spent = Number(c.vidaCats[cat] || 0);
              const pct = (spent / Number(lim)) * 100;
              const cls = pct > 100 ? "danger" : pct >= 80 ? "amber" : "green";
              return `<div class="bar-row">
                <div class="bar-meta"><span>${escapeHtml(cat)}</span><strong class="money">${fmtARS(spent)} / ${fmtARS(lim)} (${fmtPct(pct)})</strong></div>
                <div class="bar-track"><div class="bar-fill ${cls}" style="width:${Math.min(Math.max(pct, 1), 100)}%"></div></div>
              </div>`;
            })
            .join("")
        : `<p class="muted-p">Todavía no configuraste topes mensuales. Tocá <strong>Editar topes</strong> para controlar tus gastos por categoría.</p>`;
    }

    // Comparativa mes a mes (activeMes vs mes anterior)
    const momEl = document.getElementById("an-mom");
    const momChip = document.getElementById("an-mom-chip");
    if (momEl) {
      const prevKey = addMeses(activeMes, -1);
      if (momChip) momChip.textContent = `vs. ${mesAbbr(prevKey)}`;
      const prevCats = {};
      state.movimientos
        .filter((m) => m.mes === prevKey && m.tipo === "Egreso" && m.categoria !== "Deuda")
        .forEach((m) => {
          prevCats[m.categoria] = (prevCats[m.categoria] || 0) + Number(m.importe || 0);
        });
      const allKeys = [...new Set([...Object.keys(c.vidaCats), ...Object.keys(prevCats)])]
        .sort((a, b) => (c.vidaCats[b] || 0) - (c.vidaCats[a] || 0));
      momEl.innerHTML = allKeys.length
        ? `<div class="table-wrap"><table class="table">
            <thead><tr><th>Categoría</th><th class="num">${escapeHtml(mesAbbr(prevKey))}</th><th class="num">${escapeHtml(mesAbbr(activeMes))}</th><th class="num">Var.</th></tr></thead>
            <tbody>${allKeys
              .map((cat) => {
                const pv = prevCats[cat] || 0;
                const cv = c.vidaCats[cat] || 0;
                let badge = "—";
                let cls = "";
                if (pv > 0) {
                  const diff = ((cv - pv) / pv) * 100;
                  badge = `${diff > 0 ? "+" : ""}${fmtPct(diff)}`;
                  cls = diff > 2 ? "neg" : diff < -2 ? "pos" : "";
                } else if (cv > 0) {
                  badge = "Nuevo";
                }
                return `<tr><td><strong>${escapeHtml(cat)}</strong></td><td class="num money">${fmtARS(pv)}</td><td class="num money">${fmtARS(cv)}</td><td class="num ${cls}"><strong>${badge}</strong></td></tr>`;
              })
              .join("")}</tbody>
          </table></div>`
        : `<p class="muted-p">Todavía no hay gastos de vida para comparar entre ${escapeHtml(mesLong(prevKey))} y ${escapeHtml(mesLong(activeMes))}.</p>`;
    }
  };

  const renderDatos = () => {
    const dcList = document.getElementById("datos-cuentas-list");
    if (dcList) {
      let defCuenta = "";
      try { defCuenta = localStorage.getItem("synaux_last_cuenta") || ""; } catch (_) {}
      dcList.innerHTML = (state.cuentas || [])
        .map(
          (ct, idx) => {
            const isDef = ct.nombre === defCuenta;
            return `<span class="chip ${isDef ? "" : "neutral"}" style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px">
              <button type="button" class="btn-icon" data-default-cuenta="${escapeHtml(ct.nombre)}" title="${isDef ? "Cuenta principal por defecto" : "Marcar como cuenta principal"}" style="padding:0 2px;font-size:13px;color:${isDef ? "#f59e0b" : "inherit"}">${isDef ? "★" : "☆"}</button>
              <strong>${escapeHtml(ct.nombre)}</strong>
              <button type="button" class="btn-icon" data-del-cuenta="${idx}" title="Eliminar cuenta" style="padding:0 2px;font-size:12px">✕</button>
            </span>`;
          }
        )
        .join("");
    }
    document.getElementById("params-list").innerHTML = `
      <div class="kv-row"><span>Sueldo neto mensual referencia</span><span class="kv-val money">${fmtARS(state.meta.sueldoReferencia)}</span></div>
      <div class="kv-row"><span>Alquiler actual (hasta feb 2027)</span><span class="kv-val money">${fmtARS(250000)}</span></div>
      <div class="kv-row"><span>Alquiler desde marzo 2027</span><span class="kv-val money">${fmtARS(650000)}</span></div>
      <div class="kv-row"><span>Cuota Banco Provincia vigente</span><span class="kv-val money">${fmtARS(977048.64)}</span></div>
      <div class="kv-row"><span>Cuota BP desde junio 2027</span><span class="kv-val money">${fmtARS(963569.09)}</span></div>
      <div class="kv-row"><span>Diferencia histórica (12/12)</span><span class="kv-val money">${fmtARS(state.meta.diferenciaHistorica)}</span></div>
    `;
    const bitBody = document.getElementById("bitacora-tbody");
    if (bitBody) {
      bitBody.innerHTML = (state.bitacora || [])
        .map(
          (b) => `<tr><td><strong>${escapeHtml(b.fecha)}</strong></td><td>${escapeHtml(b.hito)}</td><td class="muted-cell" style="max-width:none">${escapeHtml(b.resumen)}</td></tr>`
        )
        .join("");
    }
  };

  // Selector de mes activo (Dashboard + Análisis)
  const fillMesPickers = () => {
    const opts = dashMonthOptions();
    document.querySelectorAll(".mes-picker").forEach((sel) => {
      sel.innerHTML = opts
        .map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(mesLongCap(k))}${k === currentMesKey() ? " (actual)" : ""}</option>`)
        .join("");
      sel.value = activeMes;
    });
    const idx = opts.indexOf(activeMes);
    document.querySelectorAll('[data-mes-step="-1"]').forEach((b) => (b.disabled = idx <= 0));
    document.querySelectorAll('[data-mes-step="1"]').forEach((b) => (b.disabled = idx < 0 || idx >= opts.length - 1));
    document.querySelectorAll(".btn-mes-hoy").forEach((b) => (b.hidden = activeMes === currentMesKey()));
  };
  const setActiveMes = (key) => {
    if (!parseMesKey(key) || key === activeMes) return;
    activeMes = key;
    try {
      sessionStorage.setItem(ACTIVE_MES_KEY, key);
    } catch (_) {}
    renderAll();
  };
  document.addEventListener("change", (e) => {
    if (e.target && e.target.classList && e.target.classList.contains("mes-picker")) setActiveMes(e.target.value);
  });
  document.addEventListener("click", (e) => {
    const stepBtn = e.target.closest("[data-mes-step]");
    if (stepBtn) {
      const opts = dashMonthOptions();
      const next = opts[opts.indexOf(activeMes) + Number(stepBtn.dataset.mesStep)];
      if (next) setActiveMes(next);
      return;
    }
    if (e.target.closest(".btn-mes-hoy")) setActiveMes(currentMesKey());
  });

  const renderAll = () => {
    const c = calc();
    fillMesPickers();
    const corteEl = document.getElementById("corte-date");
    if (corteEl) corteEl.textContent = state.meta.corte;
    const sheetEl = document.getElementById("sheet-link");
    if (sheetEl && state.meta.sheetUrl) sheetEl.href = state.meta.sheetUrl;
    renderDashboard(c);
    renderMovimientos();
    renderCompromisos(c);
    renderDeudas(c);
    renderTarjetas();
    renderInversiones();
    renderAnalisis(c);
    renderDatos();
  };

  // Navigation helper
  const TITLES = {
    dashboard: ["Dashboard", "Resumen financiero conciliado en pesos argentinos (ARS)"],
    movimientos: ["Movimientos", "Historial de ingresos, egresos y reintegros con filtros"],
    compromisos: ["Pagos", "Calendario mensual de pagos (clic en estado para cambiar)"],
    deudas: ["Deudas", "Endeudamiento consolidado por bloque"],
    tarjetas: ["Tarjetas", "Gastos con tarjeta en curso y cierre de resúmenes"],
    inversiones: ["Inversiones", "Compras, ventas y reintegros cripto (cashback BTC)"],
    analisis: ["Análisis", "Distribución real de gastos de vida vs. deuda"],
    datos: ["Datos y Control", "Respaldos JSON/CSV, parámetros y bitácora"],
  };

  const switchView = (view, fromHistory = false) => {
    document.querySelectorAll(".nav-item, #bottom-nav button").forEach((b) =>
      b.classList.toggle("active", b.dataset.view === view)
    );
    document.querySelectorAll(".view").forEach((v) =>
      v.classList.toggle("active", v.id === `view-${view}`)
    );
    document.getElementById("page-title").textContent = TITLES[view][0];
    document.getElementById("page-sub").textContent = TITLES[view][1];
    document.getElementById("sidebar").classList.remove("open");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (!fromHistory) {
      if (view === "dashboard") {
        if (history.state && history.state.synaux === "view") history.replaceState({ synaux: "root" }, "");
      } else {
        history.pushState({ synaux: "view", view }, "");
      }
    }
  };

  document.getElementById("nav").addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-item");
    if (btn) switchView(btn.dataset.view);
  });
  document.getElementById("bottom-nav").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-view]");
    if (btn) switchView(btn.dataset.view);
  });
  document.getElementById("btn-menu").addEventListener("click", (e) => {
    e.stopPropagation();
    document.getElementById("sidebar").classList.toggle("open");
  });
  document.querySelector(".content").addEventListener("click", () => {
    document.getElementById("sidebar").classList.remove("open");
  });

  // Navbar "+ Agregar" dropdown menu
  const btnActionMenu = document.getElementById("btn-action-menu");
  const actionDropdown = document.getElementById("action-dropdown");
  const closeActionDropdown = () => {
    actionDropdown.hidden = true;
    btnActionMenu.setAttribute("aria-expanded", "false");
  };
  btnActionMenu.addEventListener("click", (e) => {
    e.stopPropagation();
    const willOpen = actionDropdown.hidden;
    actionDropdown.hidden = !willOpen;
    btnActionMenu.setAttribute("aria-expanded", String(willOpen));
  });
  actionDropdown.addEventListener("click", () => closeActionDropdown());
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".action-menu-wrap")) closeActionDropdown();
  });

  // Theme & Privacy
  if (localStorage.getItem(THEME_KEY) === "dark") document.body.classList.add("dark");
  document.getElementById("btn-theme").addEventListener("click", () => {
    document.body.classList.toggle("dark");
    localStorage.setItem(THEME_KEY, document.body.classList.contains("dark") ? "dark" : "light");
  });

  if (localStorage.getItem(PRIVACY_KEY) === "1") document.body.classList.add("privacy");
  document.getElementById("btn-privacy").addEventListener("click", () => {
    document.body.classList.toggle("privacy");
    const on = document.body.classList.contains("privacy");
    localStorage.setItem(PRIVACY_KEY, on ? "1" : "0");
    showToast(on ? "Modo privacidad activado (pasá el mouse para ver)" : "Montos visibles");
  });

  // Simulator sliders
  document.getElementById("sim-ing").addEventListener("input", (e) => {
    simExtraIng = Number(e.target.value);
    renderDashboard(calc());
  });
  document.getElementById("sim-aho").addEventListener("input", (e) => {
    simAhorro = Number(e.target.value);
    renderDashboard(calc());
  });
  document.getElementById("sim-reset").addEventListener("click", () => {
    simExtraIng = 0;
    simAhorro = 0;
    document.getElementById("sim-ing").value = "0";
    document.getElementById("sim-aho").value = "0";
    renderDashboard(calc());
  });

  // Modern Edit Modal
  const modalEdit = document.getElementById("modal-edit");
  let editCallback = null;
  const openEditModal = (title, label, initial, cb) => {
    document.getElementById("edit-title").textContent = title;
    document.getElementById("edit-label").textContent = label;
    document.getElementById("edit-input").value = Number(initial || 0).toFixed(2);
    editCallback = cb;
    modalEdit.hidden = false;
    setTimeout(() => document.getElementById("edit-input").select(), 30);
  };
  const closeEdit = () => (modalEdit.hidden = true);
  document.getElementById("edit-close").addEventListener("click", closeEdit);
  document.getElementById("edit-cancel").addEventListener("click", closeEdit);
  modalEdit.addEventListener("click", (e) => {
    if (e.target === modalEdit) closeEdit();
  });
  // Inline form validation helpers
  const clearFormErrors = (form) => {
    if (!form) return;
    form.querySelectorAll(".input-invalid").forEach((el) => el.classList.remove("input-invalid"));
    form.querySelectorAll(".field-err, .field-warn").forEach((el) => el.remove());
  };
  const setFieldError = (el, msg) => {
    if (!el) return;
    el.classList.add("input-invalid");
    const host = el.closest(".pw-wrap") || el;
    const next = host.nextElementSibling;
    if (next && next.classList.contains("field-err")) {
      next.textContent = msg;
      return;
    }
    const span = document.createElement("span");
    span.className = "field-err";
    span.textContent = msg;
    host.insertAdjacentElement("afterend", span);
  };
  const focusFirstError = (form) => {
    const first = form?.querySelector(".input-invalid");
    if (first && typeof first.focus === "function") first.focus();
  };
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el && el.classList && el.classList.contains("input-invalid")) {
      el.classList.remove("input-invalid");
      const host = el.closest(".pw-wrap") || el;
      const next = host.nextElementSibling;
      if (next && next.classList.contains("field-err")) next.remove();
    }
  });
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (el && el.classList && el.classList.contains("input-invalid")) {
      el.classList.remove("input-invalid");
      const host = el.closest(".pw-wrap") || el;
      const next = host.nextElementSibling;
      if (next && next.classList.contains("field-err")) next.remove();
    }
  });
  document.getElementById("form-edit").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    clearFormErrors(form);
    const input = document.getElementById("edit-input");
    const raw = input.value.trim();
    const val = parseFloat(raw);
    if (!raw || Number.isNaN(val)) {
      setFieldError(input, "Ingresá un importe numérico válido.");
      return focusFirstError(form);
    }
    if (val < 0) {
      setFieldError(input, "El importe no puede ser negativo.");
      return focusFirstError(form);
    }
    if (editCallback) editCallback(val);
    closeEdit();
  });

  // Slide-in drawer: Nueva deuda / préstamo de amigo
  const modalDeuda = document.getElementById("modal-deuda");
  const openDeudaModal = () => {
    document.getElementById("d-bloque").value = "Personal";
    document.getElementById("d-acreedor").value = "";
    document.getElementById("d-concepto").value = "";
    document.getElementById("d-saldo").value = "";
    document.getElementById("d-cuota").value = "";
    document.getElementById("d-vto").value = "";
    document.getElementById("d-obs").value = "";
    modalDeuda.hidden = false;
    setTimeout(() => document.getElementById("d-acreedor").focus(), 40);
  };
  const closeDeuda = () => (modalDeuda.hidden = true);
  document.getElementById("btn-new-deuda").addEventListener("click", openDeudaModal);
  document.getElementById("deuda-close").addEventListener("click", closeDeuda);
  document.getElementById("deuda-cancel").addEventListener("click", closeDeuda);
  modalDeuda.addEventListener("click", (e) => {
    if (e.target === modalDeuda) closeDeuda();
  });

  document.getElementById("form-deuda").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    clearFormErrors(form);
    const acrEl = document.getElementById("d-acreedor");
    const conEl = document.getElementById("d-concepto");
    const salEl = document.getElementById("d-saldo");
    const cuoEl = document.getElementById("d-cuota");
    const saldo = parseFloat(salEl.value);
    const acreedor = acrEl.value.trim();
    const concepto = conEl.value.trim();
    const cuotaRaw = cuoEl.value.trim();
    let bad = false;
    if (!acreedor) { setFieldError(acrEl, "Ingresá el nombre del acreedor o persona."); bad = true; }
    if (!concepto) { setFieldError(conEl, "Ingresá un concepto."); bad = true; }
    if (!salEl.value.trim() || Number.isNaN(saldo) || saldo <= 0) {
      setFieldError(salEl, "Ingresá un saldo pendiente mayor a 0.");
      bad = true;
    }
    if (cuotaRaw && (Number.isNaN(parseFloat(cuotaRaw)) || parseFloat(cuotaRaw) < 0)) {
      setFieldError(cuoEl, "La cuota no puede ser negativa.");
      bad = true;
    }
    if (bad) return focusFirstError(form);

    const vtoIso = document.getElementById("d-vto").value;
    const obs = document.getElementById("d-obs").value.trim();

    const snap = clone(state);
    const newDeuda = {
      id: `d${Date.now()}`,
      bloque: document.getElementById("d-bloque").value,
      acreedor,
      concepto,
      importeOriginal: saldo,
      saldo,
      tna: null,
      cuota: cuotaRaw ? parseFloat(cuotaRaw) : null,
      vencimiento: vtoIso ? isoToDisplay(vtoIso) : "",
      estado: "Pendiente",
      observaciones: obs,
    };

    state.deudas.push(newDeuda);
    saveState();
    closeDeuda();
    renderAll();
    showToast(`Deuda agregada: ${acreedor} (${fmtARS(saldo)})`, snap);

    const deudaPayload = {
      bloque: newDeuda.bloque,
      acreedor: newDeuda.acreedor,
      concepto: newDeuda.concepto,
      importeOriginal: newDeuda.importeOriginal,
      saldo: newDeuda.saldo,
      tna: newDeuda.tna,
      cuota: newDeuda.cuota,
      vencimiento: vtoIso || "",
      estado: newDeuda.estado,
      observaciones: newDeuda.observaciones,
    };
    await pushToSheets("addDeuda", { data: deudaPayload });
    if (deudaPayload.sbId) {
      newDeuda.sbId = deudaPayload.sbId;
      newDeuda.id = deudaPayload.sbId;
      saveState();
    }
  });

  // Pagar deuda / préstamo O Cobrar "Me deben" (total o parcial)
  const modalPayDeuda = document.getElementById("modal-pay-deuda");
  let activePayDeudaIdx = -1;

  const setPdMode = (mode) => {
    const d = state.deudas[activePayDeudaIdx];
    const btnTot = document.getElementById("pd-mode-total");
    const btnPar = document.getElementById("pd-mode-parcial");
    const impEl = document.getElementById("pd-importe");
    btnTot.classList.toggle("btn-primary", mode === "total");
    btnPar.classList.toggle("btn-primary", mode === "parcial");
    if (d && mode === "total") {
      impEl.value = Number(d.saldo || 0).toFixed(2);
    } else if (mode === "parcial") {
      impEl.value = d && d.cuota ? Number(Math.min(d.cuota, d.saldo)).toFixed(2) : "";
      impEl.focus();
    }
  };

  const openPayDeudaModal = (idx) => {
    const d = state.deudas[idx];
    if (!d || !modalPayDeuda) return;
    activePayDeudaIdx = idx;
    const isCobro = d.bloque === "A cobrar";
    const tEl = document.getElementById("pd-title");
    if (tEl) tEl.textContent = isCobro ? "Cobrar deuda / devolución" : "Pagar deuda / préstamo";
    document.getElementById("pd-mode-total").textContent = isCobro ? "Cobro total" : "Pago total";
    document.getElementById("pd-mode-parcial").textContent = isCobro ? "Cobro parcial" : "Pago parcial";
    document.getElementById("pd-submit").textContent = isCobro ? "Confirmar cobro" : "Confirmar pago";
    const cmLbl = document.getElementById("pd-create-mov-lbl");
    const dbLbl = document.getElementById("pd-deduct-bal-lbl");
    if (cmLbl) cmLbl.textContent = isCobro ? "Registrar reintegro en Movimientos" : "Registrar egreso en Movimientos";
    if (dbLbl) dbLbl.textContent = isCobro ? "Sumar al saldo de la cuenta" : "Descontar del saldo de la cuenta";
    document.getElementById("pd-sub").textContent = `${d.acreedor} — ${d.concepto} · Saldo actual: ${fmtARS(d.saldo)}`;
    document.getElementById("pd-fecha").value = localTodayIso();
    document.getElementById("pd-nota").value = "";
    const ctaSel = document.getElementById("pd-cuenta");
    ctaSel.innerHTML = state.cuentas
      .map((ct) => `<option value="${escapeHtml(ct.nombre)}">${escapeHtml(ct.nombre)} (${fmtARS(ct.saldo)})</option>`)
      .join("");
    let best = state.cuentas[0];
    state.cuentas.forEach((ct) => { if (ct.saldo > best.saldo) best = ct; });
    if (best) ctaSel.value = best.nombre;
    document.getElementById("pd-create-mov").checked = true;
    document.getElementById("pd-deduct-bal").checked = true;
    setPdMode("total");
    modalPayDeuda.hidden = false;
  };
  const closePayDeuda = () => { if (modalPayDeuda) modalPayDeuda.hidden = true; };

  if (modalPayDeuda) {
    document.getElementById("pd-close").addEventListener("click", closePayDeuda);
    document.getElementById("pd-cancel").addEventListener("click", closePayDeuda);
    document.getElementById("pd-mode-total").addEventListener("click", () => setPdMode("total"));
    document.getElementById("pd-mode-parcial").addEventListener("click", () => setPdMode("parcial"));
    modalPayDeuda.addEventListener("click", (e) => { if (e.target === modalPayDeuda) closePayDeuda(); });

    document.getElementById("form-pay-deuda").addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = state.deudas[activePayDeudaIdx];
      if (!d) return;
      const isCobro = d.bloque === "A cobrar";
      const form = e.currentTarget;
      clearFormErrors(form);
      const impEl = document.getElementById("pd-importe");
      const fechaEl = document.getElementById("pd-fecha");
      const ctaEl = document.getElementById("pd-cuenta");
      const nota = document.getElementById("pd-nota").value.trim();
      const importe = parseFloat(impEl.value);
      const fecha = fechaEl.value;
      const cuentaName = ctaEl.value;
      const createMov = document.getElementById("pd-create-mov").checked;
      const deductBal = document.getElementById("pd-deduct-bal").checked;

      let bad = false;
      if (!impEl.value.trim() || Number.isNaN(importe) || importe <= 0) {
        setFieldError(impEl, "Ingresá un importe mayor a 0.");
        bad = true;
      }
      if (!fecha) { setFieldError(fechaEl, "Elegí la fecha."); bad = true; }
      if (!cuentaName) { setFieldError(ctaEl, "Elegí la cuenta."); bad = true; }
      if (bad) return focusFirstError(form);

      const snap = clone(state);
      const newSaldo = Math.max(0, Math.round((Number(d.saldo || 0) - importe) * 100) / 100);
      const isTotal = newSaldo <= 0.01;
      const newEstado = isTotal ? (isCobro ? "Cobrado" : "Saldada") : (d.estado || (isCobro ? "Por cobrar" : "Activo"));

      d.saldo = isTotal ? 0 : newSaldo;
      d.estado = newEstado;

      let newEntry = null;
      if (createMov) {
        newEntry = {
          id: `pd${Date.now()}`,
          fecha,
          fechaDisplay: isoToDisplay(fecha),
          mes: isoToMes(fecha),
          tipo: isCobro ? "Reintegro" : "Egreso",
          categoria: isCobro ? "Reintegros" : bloqueToCat(d.bloque),
          subcategoria: d.acreedor,
          detalle: nota || `${d.concepto} (${isTotal ? (isCobro ? "cobro total" : "pago total") : (isCobro ? "cobro parcial" : "pago parcial")})`,
          cuenta: cuentaName,
          importe,
          estado: "Confirmado",
          custom: true,
          createdAt: new Date().toISOString(),
        };
        state.movimientos.push(newEntry);
      }

      let updatedCtIdx = -1;
      let updatedCtSaldo = 0;
      if (deductBal) {
        updatedCtIdx = state.cuentas.findIndex((c) => c.nombre === cuentaName);
        if (updatedCtIdx >= 0) {
          const delta = isCobro ? importe : -importe;
          state.cuentas[updatedCtIdx].saldo = Math.round((state.cuentas[updatedCtIdx].saldo + delta) * 100) / 100;
          updatedCtSaldo = state.cuentas[updatedCtIdx].saldo;
        }
      }

      saveState();
      closePayDeuda();
      renderAll();
      showToast(
        isCobro
          ? (isTotal ? `Cobrado: ${d.acreedor} (${fmtARS(importe)})` : `Cobro parcial: ${d.acreedor} (${fmtARS(importe)} · queda ${fmtARS(d.saldo)})`)
          : (isTotal ? `Deuda saldada: ${d.acreedor} (${fmtARS(importe)})` : `Pago parcial: ${d.acreedor} (${fmtARS(importe)} · queda ${fmtARS(d.saldo)})`),
        snap
      );

      const rowNum = d.row || activePayDeudaIdx + 2;
      await pushToSheets("updateDeuda", { row: rowNum, saldo: d.saldo, estado: d.estado, sbId: d.sbId });
      if (newEntry) await pushToSheets("addMovimiento", { data: newEntry });
      if (updatedCtIdx >= 0) await pushToSheets("updateCuenta", { index: updatedCtIdx, saldo: updatedCtSaldo });
    });
  }

  // Modal: Nuevo "Me deben" / Dividir gasto
  const modalCobrarNew = document.getElementById("modal-cobrar-new");
  const updateCbPreview = () => {
    const tot = parseFloat(document.getElementById("cb-total")?.value || "0") || 0;
    const div = Math.max(1, parseInt(document.getElementById("cb-div")?.value || "1", 10) || 1);
    const share = div > 1 ? Math.round((tot / div) * 100) / 100 : tot;
    const pv = document.getElementById("cb-split-preview");
    if (pv) pv.textContent = div > 1 ? `Total ${fmtARS(tot)} ÷ ${div} → Te deben: ${fmtARS(share)}` : `Te deben: ${fmtARS(share)}`;
  };
  const openCobrarNew = () => {
    if (!modalCobrarNew) return;
    document.getElementById("cb-persona").value = "";
    document.getElementById("cb-concepto").value = "";
    document.getElementById("cb-total").value = "";
    document.getElementById("cb-div").value = "1";
    updateCbPreview();
    modalCobrarNew.hidden = false;
    setTimeout(() => document.getElementById("cb-persona").focus(), 40);
  };
  const closeCobrarNew = () => { if (modalCobrarNew) modalCobrarNew.hidden = true; };
  if (modalCobrarNew) {
    document.getElementById("btn-new-cobrar")?.addEventListener("click", openCobrarNew);
    document.getElementById("cb-close").addEventListener("click", closeCobrarNew);
    document.getElementById("cb-cancel").addEventListener("click", closeCobrarNew);
    document.getElementById("cb-total").addEventListener("input", updateCbPreview);
    document.getElementById("cb-div").addEventListener("input", updateCbPreview);
    modalCobrarNew.addEventListener("click", (e) => { if (e.target === modalCobrarNew) closeCobrarNew(); });
    document.getElementById("form-cobrar-new").addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      clearFormErrors(form);
      const pEl = document.getElementById("cb-persona");
      const cEl = document.getElementById("cb-concepto");
      const tEl = document.getElementById("cb-total");
      const persona = pEl.value.trim();
      const concepto = cEl.value.trim();
      const tot = parseFloat(tEl.value);
      const div = Math.max(1, parseInt(document.getElementById("cb-div").value || "1", 10) || 1);
      let bad = false;
      if (!persona) { setFieldError(pEl, "Ingresá la persona o comercio."); bad = true; }
      if (!concepto) { setFieldError(cEl, "Ingresá un concepto."); bad = true; }
      if (!tEl.value.trim() || Number.isNaN(tot) || tot <= 0) { setFieldError(tEl, "Ingresá un monto mayor a 0."); bad = true; }
      if (bad) return focusFirstError(form);

      const saldo = div > 1 ? Math.round((tot / div) * 100) / 100 : Math.round(tot * 100) / 100;
      const obs = div > 1 ? `Dividido ${fmtARS(tot)} ÷ ${div}` : "";
      const snap = clone(state);
      const entry = {
        id: `ac${Date.now()}`,
        bloque: "A cobrar",
        acreedor: persona,
        concepto,
        importeOriginal: saldo,
        saldo,
        tna: null,
        cuota: null,
        vencimiento: "",
        estado: "Por cobrar",
        observaciones: obs,
      };
      state.deudas.push(entry);
      saveState();
      closeCobrarNew();
      renderAll();
      showToast(`Anotado: ${persona} te debe ${fmtARS(saldo)}`, snap);
      await pushToSheets("addDeuda", { data: entry });
    });
  }

  // Safe "Registrar pago / Cambiar estado" Modal (prevents accidental 1-click flips)
  const modalPay = document.getElementById("modal-pay");
  let activePayComp = null;

  const bloqueToCat = (bloque) => {
    if (bloque === "Alquiler") return "Vivienda";
    if (bloque === "Servicio") return "Servicios básicos";
    if (bloque === "Préstamo bancario" || bloque === "Financiación" || bloque === "Tarjeta") return "Deuda";
    if (bloque === "Educación") return "Otros Gastos";
    return "Otros Gastos";
  };

  const syncPayExtraVisibility = () => {
    const isPaying = document.getElementById("pay-estado").value === "Pagado";
    const extra = document.getElementById("pay-extra-fields");
    const resched = document.getElementById("pay-resched-fields");
    const submitBtn = document.getElementById("pay-submit");
    extra.hidden = !isPaying;
    if (resched) resched.hidden = isPaying;
    submitBtn.textContent = isPaying ? "Confirmar pago" : "Guardar cambio";
  };

  const dmyToIsoLocal = (dmy) => {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dmy || "").trim());
    return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
  };
  const mesLabelToYm = (label) => {
    const idx = MONTH_SHORT.findIndex((n) => String(label || "").toLowerCase().startsWith(n));
    const yr = /\b(20\d{2})\b/.exec(String(label || ""));
    return idx >= 0 && yr ? `${yr[1]}-${String(idx + 1).padStart(2, "0")}` : "";
  };

  const openPayModal = (item) => {
    activePayComp = item;
    document.getElementById("pay-title").textContent = item.estado === "Pagado" ? "Cambiar estado / reprogramar" : "Registrar pago";
    document.getElementById("pay-sub").textContent = `${item.acreedor} — ${item.concepto} (${item.mes})`;

    const estSel = document.getElementById("pay-estado");
    estSel.innerHTML = state.catalogos.estadosComp
      .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
      .join("");
    estSel.value = item.estado === "Pagado" ? "Pendiente" : "Pagado";

    const today = localTodayIso();
    document.getElementById("pay-fecha").value = today;
    const newVtoEl = document.getElementById("pay-new-vto");
    const newMesEl = document.getElementById("pay-new-mes");
    if (newVtoEl) newVtoEl.value = dmyToIsoLocal(item.vencimiento);
    if (newMesEl) newMesEl.value = mesLabelToYm(item.mes) || today.slice(0, 7);
    document.getElementById("pay-importe").value = Number(item.importe || 0).toFixed(2);

    const ctaSel = document.getElementById("pay-cuenta");
    ctaSel.innerHTML = state.cuentas
      .map((ct) => `<option value="${escapeHtml(ct.nombre)}">${escapeHtml(ct.nombre)} (${fmtARS(ct.saldo)})</option>`)
      .join("");
    // Suggest account with highest balance
    let best = state.cuentas[0];
    state.cuentas.forEach((ct) => {
      if (ct.saldo > best.saldo) best = ct;
    });
    if (best) ctaSel.value = best.nombre;

    document.getElementById("pay-create-mov").checked = true;
    document.getElementById("pay-deduct-bal").checked = true;
    syncPayExtraVisibility();
    modalPay.hidden = false;
  };
  const closePay = () => (modalPay.hidden = true);
  const payNewVtoEl = document.getElementById("pay-new-vto");
  if (payNewVtoEl) {
    payNewVtoEl.addEventListener("change", () => {
      const ym = payNewVtoEl.value ? payNewVtoEl.value.slice(0, 7) : "";
      const mEl = document.getElementById("pay-new-mes");
      if (ym && mEl) mEl.value = ym;
    });
  }
  document.getElementById("pay-estado").addEventListener("change", syncPayExtraVisibility);
  document.getElementById("pay-close").addEventListener("click", closePay);
  document.getElementById("pay-cancel").addEventListener("click", closePay);
  modalPay.addEventListener("click", (e) => {
    if (e.target === modalPay) closePay();
  });

  document.getElementById("form-pay").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activePayComp) return;
    const item = activePayComp;
    const newEstado = document.getElementById("pay-estado").value;
    const snap = clone(state);
    const rowNum = item.row || Number(String(item.id).replace("c", "")) + 6;

    if (newEstado === "Pagado") {
      const form = e.currentTarget;
      clearFormErrors(form);
      const fechaEl = document.getElementById("pay-fecha");
      const impEl = document.getElementById("pay-importe");
      const ctEl = document.getElementById("pay-cuenta");
      const fecha = fechaEl.value;
      const importe = parseFloat(impEl.value);
      const cuentaName = ctEl.value;
      const createMov = document.getElementById("pay-create-mov").checked;
      const deductBal = document.getElementById("pay-deduct-bal").checked;
      let bad = false;
      if (!fecha) { setFieldError(fechaEl, "Elegí la fecha de pago."); bad = true; }
      if (!impEl.value.trim() || Number.isNaN(importe) || importe <= 0) {
        setFieldError(impEl, "Ingresá un importe pagado mayor a 0.");
        bad = true;
      }
      if (!cuentaName) { setFieldError(ctEl, "Elegí la cuenta de pago."); bad = true; }
      if (bad) return focusFirstError(form);
      const selCt = state.cuentas.find((c) => c.nombre === cuentaName);
      if (deductBal && selCt && importe > selCt.saldo + 0.001) {
        showToast(`Aviso: ${cuentaName} quedará con saldo negativo (${fmtARS(selCt.saldo - importe)})`);
      }

      item.estado = "Pagado";
      let newEntry = null;
      if (createMov) {
        newEntry = {
          id: `p${Date.now()}`,
          fecha,
          fechaDisplay: isoToDisplay(fecha),
          mes: isoToMes(fecha),
          tipo: "Egreso",
          categoria: bloqueToCat(item.bloque),
          subcategoria: item.acreedor,
          detalle: `${item.concepto} (pago registrado desde Compromisos)`,
          cuenta: cuentaName,
          importe,
          estado: "Confirmado",
          custom: true,
        };
        state.movimientos.push(newEntry);
      }

      let updatedCtIdx = -1;
      let updatedCtSaldo = 0;
      if (deductBal) {
        updatedCtIdx = state.cuentas.findIndex((c) => c.nombre === cuentaName);
        if (updatedCtIdx >= 0) {
          state.cuentas[updatedCtIdx].saldo = Math.round((state.cuentas[updatedCtIdx].saldo - importe) * 100) / 100;
          updatedCtSaldo = state.cuentas[updatedCtIdx].saldo;
        }
      }

      saveState();
      closePay();
      renderAll();
      showToast(`Pago registrado: ${item.acreedor} (${fmtARS(importe)})`, snap);

      await pushToSheets("toggleCompromiso", { row: rowNum, estado: "Pagado", sbId: item.sbId });
      if (newEntry) await pushToSheets("addMovimiento", { data: newEntry });
      if (updatedCtIdx >= 0) await pushToSheets("updateCuenta", { index: updatedCtIdx, saldo: updatedCtSaldo });
    } else {
      const newVtoIso = document.getElementById("pay-new-vto")?.value || "";
      const newMesYm = document.getElementById("pay-new-mes")?.value || "";
      item.estado = newEstado;
      if (newVtoIso) item.vencimiento = isoToDisplay(newVtoIso);
      if (newMesYm) item.mes = isoToMes(`${newMesYm}-01`);
      else if (newVtoIso) item.mes = isoToMes(newVtoIso);
      saveState();
      closePay();
      populateFilters();
      renderAll();
      showToast(`${item.acreedor}: ${newEstado}${item.vencimiento ? ` · vto. ${item.vencimiento}` : ""} (${item.mes})`, snap);
      await pushToSheets("updateCompromiso", {
        row: rowNum,
        estado: item.estado,
        mes: item.mes,
        vencimiento: item.vencimiento,
        sbId: item.sbId,
      });
    }
  });

  // Modern Detail ("Ver más") Modal
  const modalDetail = document.getElementById("modal-detail");
  const openDetailModal = (title, rows, actionsHtml = "") => {
    document.getElementById("detail-title").textContent = title;
    document.getElementById("detail-body").innerHTML = rows
      .filter(([, v]) => v !== "" && v != null)
      .map(
        ([k, v]) => `<div class="kv-row"><span class="kv-note">${escapeHtml(k)}</span><span class="kv-val" style="text-align:right;white-space:normal">${v}</span></div>`
      )
      .join("");
    document.getElementById("detail-actions").innerHTML =
      actionsHtml + `<button type="button" class="btn" id="detail-ok">Cerrar</button>`;
    document.getElementById("detail-ok").addEventListener("click", closeDetail);
    modalDetail.hidden = false;
  };
  const closeDetail = () => (modalDetail.hidden = true);
  document.getElementById("detail-close").addEventListener("click", closeDetail);
  modalDetail.addEventListener("click", (e) => {
    if (e.target === modalDetail) closeDetail();
  });

  // Modern Confirm Modal (with optional checkbox, e.g. revert account balance on delete)
  const modalConfirm = document.getElementById("modal-confirm");
  const confirmOptWrap = document.getElementById("confirm-opt-wrap");
  const confirmOptCheck = document.getElementById("confirm-opt-check");
  const confirmOptLabel = document.getElementById("confirm-opt-label");
  let confirmCallback = null;
  const openConfirmModal = (title, msg, cb, optLabel = "", optDefault = false) => {
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-msg").textContent = msg;
    if (confirmOptWrap && confirmOptCheck && confirmOptLabel) {
      if (optLabel) {
        confirmOptLabel.textContent = optLabel;
        confirmOptCheck.checked = optDefault;
        confirmOptWrap.hidden = false;
      } else {
        confirmOptWrap.hidden = true;
        confirmOptCheck.checked = false;
      }
    }
    confirmCallback = cb;
    modalConfirm.hidden = false;
  };
  const closeConfirm = () => (modalConfirm.hidden = true);
  document.getElementById("confirm-close").addEventListener("click", closeConfirm);
  document.getElementById("confirm-cancel").addEventListener("click", closeConfirm);
  modalConfirm.addEventListener("click", (e) => {
    if (e.target === modalConfirm) closeConfirm();
  });
  document.getElementById("confirm-ok").addEventListener("click", () => {
    const checked = confirmOptCheck ? confirmOptCheck.checked : false;
    if (confirmCallback) confirmCallback(checked);
    closeConfirm();
  });

  // Command Palette (Ctrl+K)
  const modalCmd = document.getElementById("modal-cmd");
  const cmdInput = document.getElementById("cmd-input");
  const cmdList = document.getElementById("cmd-list");
  const openCmd = () => {
    modalCmd.hidden = false;
    cmdInput.value = "";
    renderCmdList("");
    setTimeout(() => cmdInput.focus(), 20);
  };
  const closeCmd = () => (modalCmd.hidden = true);
  const renderCmdList = (q) => {
    const query = q.trim().toLowerCase();
    const actions = [
      { label: "Ir a Dashboard", tag: "Vista", run: () => switchView("dashboard") },
      { label: "Ir a Movimientos", tag: "Vista", run: () => switchView("movimientos") },
      { label: "Ir a Compromisos", tag: "Vista", run: () => switchView("compromisos") },
      { label: "Ir a Deudas", tag: "Vista", run: () => switchView("deudas") },
      { label: "Ir a Tarjetas (consumos en curso)", tag: "Vista", run: () => switchView("tarjetas") },
      { label: "Ir a Inversiones (BTC / Lemon)", tag: "Vista", run: () => switchView("inversiones") },
      { label: "Ir a Análisis", tag: "Vista", run: () => switchView("analisis") },
      { label: "Ir a Datos y Respaldos", tag: "Vista", run: () => switchView("datos") },
      { label: "+ Nuevo movimiento", tag: "Acción", run: () => openModal() },
      { label: "+ Nueva deuda / préstamo", tag: "Acción", run: () => openDeudaModal() },
      { label: "Asistente rápido (IA por texto)", tag: "IA", run: () => openAiCmdModal() },
      { label: "Movimientos del día (capturas múltiples)", tag: "IA", run: () => openBatchModal() },
      { label: "⇄ Transferir entre cuentas", tag: "Acción", run: () => openTransferModal() },
      { label: "Alternar modo privacidad", tag: "Acción", run: () => document.getElementById("btn-privacy").click() },
      { label: "Alternar tema claro / oscuro", tag: "Acción", run: () => document.getElementById("btn-theme").click() },
    ];
    const movMatches = query
      ? state.movimientos
          .filter((m) => `${m.subcategoria} ${m.detalle} ${m.categoria}`.toLowerCase().includes(query))
          .slice(0, 5)
          .map((m) => ({
            label: `${m.subcategoria} · ${fmtARS(m.importe)}`,
            tag: m.fechaDisplay,
            run: () => {
              switchView("movimientos");
              document.getElementById("mov-search").value = m.subcategoria;
              renderMovimientos();
            },
          }))
      : [];
    const items = [...actions.filter((a) => !query || a.label.toLowerCase().includes(query)), ...movMatches];
    cmdList.innerHTML = items.length
      ? items.map((it, i) => `<button class="cmd-item" data-cmd-idx="${i}"><span>${escapeHtml(it.label)}</span><span class="cmd-tag">${escapeHtml(it.tag)}</span></button>`).join("")
      : `<div style="padding:14px;color:var(--muted);font-size:13px">Sin resultados</div>`;
    cmdList.querySelectorAll("[data-cmd-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeCmd();
        items[Number(btn.dataset.cmdIdx)].run();
      });
    });
  };
  document.getElementById("btn-cmd").addEventListener("click", openCmd);
  cmdInput.addEventListener("input", () => renderCmdList(cmdInput.value));
  modalCmd.addEventListener("click", (e) => {
    if (e.target === modalCmd) closeCmd();
  });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      modalCmd.hidden ? openCmd() : closeCmd();
    } else if (e.key === "Escape") {
      closeCmd();
      closeEdit();
      closeConfirm();
      closeModal();
      closeDetail();
      closePay();
      closeDeuda();
      closeAiCmd();
      closeTransfer();
      closeBatch();
      closeBtc();
      closeHelp();
    }
  });

  // Filters
  ["mov-search", "mov-filter-tipo", "mov-filter-cat", "mov-filter-cuenta", "mov-filter-estado"].forEach((id) => {
    document.getElementById(id).addEventListener("input", renderMovimientos);
    document.getElementById(id).addEventListener("change", renderMovimientos);
  });
  ["comp-search", "comp-filter-mes", "comp-filter-estado", "comp-filter-bloque"].forEach((id) => {
    document.getElementById(id).addEventListener("input", () => renderCompromisos(calc()));
    document.getElementById(id).addEventListener("change", () => renderCompromisos(calc()));
  });

  // Agregar nueva cuenta / billetera personalizada desde Datos
  const formAddCuenta = document.getElementById("form-add-cuenta");
  if (formAddCuenta) {
    formAddCuenta.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearFormErrors(formAddCuenta);
      const nomEl = document.getElementById("ac-nombre");
      const salEl = document.getElementById("ac-saldo");
      const nombre = nomEl.value.trim();
      const saldo = parseFloat(salEl.value || "0");
      if (!nombre) { setFieldError(nomEl, "Ingresá el nombre de la cuenta."); return focusFirstError(formAddCuenta); }
      if (state.cuentas.some((c) => c.nombre.toLowerCase() === nombre.toLowerCase())) {
        setFieldError(nomEl, "Ya tenés una cuenta con ese nombre.");
        return focusFirstError(formAddCuenta);
      }
      if (Number.isNaN(saldo)) { setFieldError(salEl, "Ingresá un saldo válido."); return focusFirstError(formAddCuenta); }

      const snap = clone(state);
      const newCt = { nombre, saldo: Math.round(saldo * 100) / 100, estado: "Confirmado", nota: "" };
      state.cuentas.push(newCt);
      if (!state.catalogos.cuentas.includes(nombre)) state.catalogos.cuentas.splice(Math.max(0, state.catalogos.cuentas.length - 1), 0, nombre);
      nomEl.value = "";
      salEl.value = "0";
      saveState();
      populateFilters();
      renderAll();
      showToast(`Cuenta agregada: ${nombre}`, snap);
      await pushToSheets("addCuenta", { data: newCt, orden: state.cuentas.length - 1 });
    });
  }

  // Topes mensuales por categoría (localStorage)
  const BUDGET_KEY = "synaux_budgets_ars";
  const modalBudgets = document.getElementById("modal-budgets");
  const openBudgetsModal = () => {
    if (!modalBudgets) return;
    let budgets = {};
    try { budgets = JSON.parse(localStorage.getItem(BUDGET_KEY) || "{}"); } catch (_) {}
    const vidaCats = (state.catalogos.categorias || []).filter((c) => !["Sueldo", "Rendimientos", "Reintegros", "Deuda"].includes(c));
    document.getElementById("budgets-inputs").innerHTML = vidaCats
      .map(
        (cat) => `<label><span>${escapeHtml(cat)}</span><input type="number" class="input bud-input" data-bud-cat="${escapeHtml(cat)}" min="0" step="100" value="${budgets[cat] ? Number(budgets[cat]) : ""}" placeholder="Sin tope" /></label>`
      )
      .join("");
    modalBudgets.hidden = false;
  };
  const closeBudgets = () => { if (modalBudgets) modalBudgets.hidden = true; };
  const btnEditBudgets = document.getElementById("btn-edit-budgets");
  if (btnEditBudgets) btnEditBudgets.addEventListener("click", openBudgetsModal);
  const budClose = document.getElementById("bud-close");
  if (budClose) budClose.addEventListener("click", closeBudgets);
  const budCancel = document.getElementById("bud-cancel");
  if (budCancel) budCancel.addEventListener("click", closeBudgets);
  if (modalBudgets) modalBudgets.addEventListener("click", (e) => { if (e.target === modalBudgets) closeBudgets(); });
  const formBudgets = document.getElementById("form-budgets");
  if (formBudgets) {
    formBudgets.addEventListener("submit", (e) => {
      e.preventDefault();
      const next = {};
      formBudgets.querySelectorAll(".bud-input").forEach((inp) => {
        const v = parseFloat(inp.value);
        if (!Number.isNaN(v) && v > 0) next[inp.dataset.budCat] = v;
      });
      try { localStorage.setItem(BUDGET_KEY, JSON.stringify(next)); } catch (_) {}
      closeBudgets();
      renderAnalisis(calc());
      showToast("Topes mensuales guardados");
      pushToSheets("saveBudgets", { presupuestos: next });
    });
  }

  // Copiar compromisos fijos al mes siguiente (evita duplicados)
  const FIXED_BLOQUES = new Set(["Alquiler", "Servicio", "Préstamo bancario", "Financiación", "Educación"]);
  const btnCopyFixed = document.getElementById("btn-copy-fixed");
  if (btnCopyFixed) {
    btnCopyFixed.addEventListener("click", () => {
      const srcMes = document.getElementById("comp-filter-mes")?.value || activeMes;
      const dstMes = addMeses(srcMes, 1);
      const srcItems = (state.compromisos || []).filter((x) => x.mes === srcMes && FIXED_BLOQUES.has(x.bloque));
      if (!srcItems.length) {
        showToast(`No hay fijos para copiar desde ${srcMes}`);
        return;
      }
      const existsInDst = (it) =>
        (state.compromisos || []).some(
          (x) => x.mes === dstMes && x.acreedor.toLowerCase() === it.acreedor.toLowerCase() && x.concepto.toLowerCase() === it.concepto.toLowerCase()
        );
      const toCopy = srcItems.filter((it) => !existsInDst(it));
      if (!toCopy.length) {
        showToast(`Los fijos de ${srcMes} ya están en ${dstMes}`);
        return;
      }
      openConfirmModal(
        `Copiar fijos a ${dstMes}`,
        `Se copiarán ${toCopy.length} compromiso(s) fijo(s) desde ${srcMes} hacia ${dstMes} como Pendiente (sin duplicar los ya existentes).`,
        async () => {
          const snap = clone(state);
          const created = toCopy.map((it, i) => ({
            id: `c${Date.now()}_${i}`,
            mes: dstMes,
            vencimiento: "",
            acreedor: it.acreedor,
            concepto: it.concepto,
            importe: Number(it.importe || 0),
            estado: "Pendiente",
            tipoMonto: "Estimado",
            bloque: it.bloque,
            observaciones: `Copiado desde ${srcMes}`,
          }));
          state.compromisos.push(...created);
          saveState();
          populateFilters();
          renderAll();
          showToast(`Copiados ${created.length} fijo(s) a ${dstMes}`, snap);
          for (const entry of created) {
            await pushToSheets("addCompromiso", { data: entry });
          }
        }
      );
    });
  }

  // Panel lateral: Nuevo pago (único / cuotas / mensual)
  const modalCompNew = document.getElementById("modal-comp");
  const syncCnFrecuencia = () => {
    const freqEl = document.getElementById("cn-frecuencia");
    const lblEl = document.getElementById("cn-cuotas-lbl");
    const cuoEl = document.getElementById("cn-cuotas");
    if (!freqEl || !lblEl || !cuoEl) return;
    if (freqEl.value === "mensual") {
      lblEl.textContent = "Repetir por (meses)";
      if (Number(cuoEl.value || 1) <= 1) cuoEl.value = "12";
    } else {
      lblEl.textContent = "Cantidad de cuotas";
      if (Number(cuoEl.value || 1) === 12) cuoEl.value = "1";
    }
  };
  const openCompNewModal = (prefill = null) => {
    if (!modalCompNew) return;
    clearFormErrors(document.getElementById("form-comp-new"));
    const today = localTodayIso();
    document.getElementById("cn-mes").value = today.slice(0, 7);
    document.getElementById("cn-vto").value = today;
    document.getElementById("cn-acreedor").value = prefill?.acreedor || "";
    document.getElementById("cn-bloque").value = prefill?.bloque || "Tarjeta";
    document.getElementById("cn-concepto").value = prefill?.concepto || "";
    const freqEl = document.getElementById("cn-frecuencia");
    if (freqEl) freqEl.value = "unico";
    const cnCuotas = document.getElementById("cn-cuotas");
    if (cnCuotas) cnCuotas.value = "1";
    syncCnFrecuencia();
    document.getElementById("cn-importe").value = prefill?.importe != null && Number(prefill.importe) > 0 ? Number(prefill.importe).toFixed(2) : "";
    document.getElementById("cn-estado").value = "Pendiente";
    document.getElementById("cn-obs").value = prefill?.obs || "";
    modalCompNew.hidden = false;
    setTimeout(() => document.getElementById(prefill ? "cn-importe" : "cn-acreedor").focus(), 40);
  };
  const closeCompNew = () => { if (modalCompNew) modalCompNew.hidden = true; };
  const cnFreqEl = document.getElementById("cn-frecuencia");
  if (cnFreqEl) cnFreqEl.addEventListener("change", syncCnFrecuencia);
  const btnNewComp = document.getElementById("btn-new-comp");
  if (btnNewComp) btnNewComp.addEventListener("click", () => openCompNewModal());
  const compNewClose = document.getElementById("comp-new-close");
  if (compNewClose) compNewClose.addEventListener("click", closeCompNew);
  const compNewCancel = document.getElementById("comp-new-cancel");
  if (compNewCancel) compNewCancel.addEventListener("click", closeCompNew);
  if (modalCompNew) modalCompNew.addEventListener("click", (e) => { if (e.target === modalCompNew) closeCompNew(); });

  const formCompNew = document.getElementById("form-comp-new");
  if (formCompNew) {
    formCompNew.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearFormErrors(formCompNew);
      const mesEl = document.getElementById("cn-mes");
      const acrEl = document.getElementById("cn-acreedor");
      const conEl = document.getElementById("cn-concepto");
      const impEl = document.getElementById("cn-importe");
      const mesIso = mesEl.value;
      const acreedor = acrEl.value.trim();
      const concepto = conEl.value.trim();
      const importe = parseFloat(impEl.value);
      let bad = false;
      if (!mesIso) { setFieldError(mesEl, "Seleccioná el mes de pago."); bad = true; }
      if (!acreedor) { setFieldError(acrEl, "Ingresá el acreedor o tarjeta."); bad = true; }
      if (!concepto) { setFieldError(conEl, "Ingresá un concepto."); bad = true; }
      if (!impEl.value.trim() || Number.isNaN(importe) || importe <= 0) {
        setFieldError(impEl, "Ingresá un importe mayor a 0.");
        bad = true;
      }
      if (bad) return focusFirstError(formCompNew);

      const vtoIso = document.getElementById("cn-vto").value;
      const isMensual = document.getElementById("cn-frecuencia")?.value === "mensual";
      const cuotasCount = Math.min(36, Math.max(1, parseInt(document.getElementById("cn-cuotas")?.value || "1", 10) || 1));
      const baseMes = isoToMes(`${mesIso}-01`);
      const snap = clone(state);
      const created = [];
      for (let i = 0; i < cuotasCount; i++) {
        let vtoDisplay = "";
        if (vtoIso) {
          const [vy, vm, vd] = vtoIso.split("-").map(Number);
          const dt = new Date(vy, vm - 1 + i, vd);
          vtoDisplay = isoToDisplay(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
        }
        const obsBase = document.getElementById("cn-obs").value.trim();
        const entry = {
          id: `c${Date.now()}_${i}`,
          mes: addMeses(baseMes, i),
          vencimiento: vtoDisplay,
          acreedor,
          concepto: !isMensual && cuotasCount > 1 ? `${concepto} (cuota ${i + 1}/${cuotasCount})` : concepto,
          importe,
          estado: document.getElementById("cn-estado").value,
          tipoMonto: "Confirmado",
          bloque: document.getElementById("cn-bloque").value,
          observaciones: isMensual ? (obsBase ? `${obsBase} · Mensual` : "Pago mensual") : obsBase,
        };
        created.push(entry);
        state.compromisos.push(entry);
      }
      saveState();
      closeCompNew();
      populateFilters();
      renderAll();
      showToast(
        cuotasCount > 1
          ? isMensual
            ? `Pago mensual programado por ${cuotasCount} meses: ${acreedor} (${fmtARS(importe)}/mes)`
            : `${cuotasCount} cuotas agregadas para ${acreedor} (${fmtARS(importe)} c/u)`
          : `Pago agregado: ${acreedor} (${fmtARS(importe)})`,
        snap
      );
      for (const entry of created) {
        await pushToSheets("addCompromiso", { data: entry });
      }
    });
  }

  // Tarjetas: filtros, nuevo consumo y cierre de resumen → Compromisos
  ["tc-search", "tc-filter-tarjeta", "tc-filter-estado"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", renderTarjetas);
    if (el) el.addEventListener("change", renderTarjetas);
  });

  const modalTc = document.getElementById("modal-tc");
  const openTcModal = () => {
    if (!modalTc) return;
    clearFormErrors(document.getElementById("form-tc"));
    document.getElementById("tc-fecha").value = localTodayIso();
    document.getElementById("tc-comercio").value = "";
    document.getElementById("tc-detalle").value = "";
    document.getElementById("tc-importe").value = "";
    modalTc.hidden = false;
    setTimeout(() => document.getElementById("tc-comercio").focus(), 40);
  };
  const closeTc = () => { if (modalTc) modalTc.hidden = true; };
  const btnNewTc = document.getElementById("btn-new-tc");
  if (btnNewTc) btnNewTc.addEventListener("click", openTcModal);
  const tcCloseBtn = document.getElementById("tc-close");
  if (tcCloseBtn) tcCloseBtn.addEventListener("click", closeTc);
  const tcCancelBtn = document.getElementById("tc-cancel");
  if (tcCancelBtn) tcCancelBtn.addEventListener("click", closeTc);
  if (modalTc) modalTc.addEventListener("click", (e) => { if (e.target === modalTc) closeTc(); });

  const formTc = document.getElementById("form-tc");
  if (formTc) {
    formTc.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearFormErrors(formTc);
      const fechaEl = document.getElementById("tc-fecha");
      const comEl = document.getElementById("tc-comercio");
      const impEl = document.getElementById("tc-importe");
      const fecha = fechaEl.value;
      const comercio = comEl.value.trim();
      const importe = parseFloat(impEl.value);
      let bad = false;
      if (!fecha) { setFieldError(fechaEl, "Seleccioná la fecha."); bad = true; }
      if (!comercio) { setFieldError(comEl, "Ingresá el comercio."); bad = true; }
      if (!impEl.value.trim() || Number.isNaN(importe) || importe <= 0) {
        setFieldError(impEl, "Ingresá un importe mayor a 0.");
        bad = true;
      }
      if (bad) return focusFirstError(formTc);

      if (!state.tarjetasConsumos) state.tarjetasConsumos = [];
      const snap = clone(state);
      const entry = {
        id: `tc${Date.now()}`,
        fecha,
        fechaDisplay: isoToDisplay(fecha),
        tarjeta: document.getElementById("tc-tarjeta").value,
        categoria: document.getElementById("tc-categoria").value,
        comercio,
        detalle: document.getElementById("tc-detalle").value.trim(),
        importe,
        estado: "En curso",
        resumenRef: "",
        createdAt: new Date().toISOString(),
      };
      state.tarjetasConsumos.push(entry);
      saveState();
      closeTc();
      renderAll();
      showToast(`Consumo en ${entry.tarjeta}: ${fmtARS(importe)}`, snap);
      await pushToSheets("addTarjetaConsumo", { data: entry });
    });
  }

  let activeCloseTarj = "";
  const modalTcClose = document.getElementById("modal-tc-close");
  const openCloseTcModal = (tarjetaName) => {
    if (!modalTcClose) return;
    activeCloseTarj = tarjetaName;
    const pending = (state.tarjetasConsumos || []).filter((x) => x.tarjeta === tarjetaName && x.estado === "En curso");
    const est = Math.round(pending.reduce((s, x) => s + Number(x.importe || 0), 0) * 100) / 100;
    document.getElementById("tcc-title").textContent = `Cerrar resumen · ${tarjetaName}`;
    document.getElementById("tcc-sub").textContent = `Se pasarán ${pending.length} consumo(s) (estimado ${fmtARS(est)}) a Facturado y se creará 1 compromiso en Compromisos.`;
    const today = localTodayIso();
    document.getElementById("tcc-mes").value = today.slice(0, 7);
    document.getElementById("tcc-vto").value = today;
    document.getElementById("tcc-total").value = est.toFixed(2);
    clearFormErrors(document.getElementById("form-tc-close"));
    modalTcClose.hidden = false;
  };
  const closeTcClose = () => { if (modalTcClose) modalTcClose.hidden = true; };
  const tccCloseBtn = document.getElementById("tcc-close");
  if (tccCloseBtn) tccCloseBtn.addEventListener("click", closeTcClose);
  const tccCancelBtn = document.getElementById("tcc-cancel");
  if (tccCancelBtn) tccCancelBtn.addEventListener("click", closeTcClose);
  if (modalTcClose) modalTcClose.addEventListener("click", (e) => { if (e.target === modalTcClose) closeTcClose(); });

  const formTcClose = document.getElementById("form-tc-close");
  if (formTcClose) {
    formTcClose.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearFormErrors(formTcClose);
      const mesIso = document.getElementById("tcc-mes").value;
      const vtoIso = document.getElementById("tcc-vto").value;
      const totalEl = document.getElementById("tcc-total");
      const total = parseFloat(totalEl.value);
      if (!mesIso || !vtoIso || Number.isNaN(total) || total <= 0) {
        setFieldError(totalEl, "Completá mes, vencimiento y un monto mayor a 0.");
        return focusFirstError(formTcClose);
      }

      const pending = (state.tarjetasConsumos || []).filter((x) => x.tarjeta === activeCloseTarj && x.estado === "En curso");
      const resumenMes = isoToMes(`${mesIso}-01`);
      const snap = clone(state);

      pending.forEach((p) => {
        p.estado = "Facturado";
        p.resumenRef = resumenMes;
      });

      const newComp = {
        id: `c${Date.now()}`,
        mes: resumenMes,
        vencimiento: isoToDisplay(vtoIso),
        acreedor: activeCloseTarj,
        concepto: `Resumen ${resumenMes} (${pending.length} consumos)`,
        importe: total,
        estado: "Pendiente",
        tipoMonto: "Confirmado",
        bloque: "Tarjeta",
        observaciones: `Cerrado desde Tarjetas`,
      };
      state.compromisos.push(newComp);
      saveState();
      closeTcClose();
      populateFilters();
      renderAll();
      showToast(`Resumen ${activeCloseTarj} cerrado → agregado a Compromisos`, snap);

      const sbIds = pending.map((p) => p.sbId).filter(Boolean);
      if (sbIds.length) {
        await pushToSheets("cerrarResumenTarjeta", { sbIds, resumenRef: resumenMes });
      }
      await pushToSheets("addCompromiso", { data: newComp });
    });
  }

  ["inv-search", "inv-filter-tipo", "inv-filter-activo"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", renderInversiones);
    if (el) el.addEventListener("change", renderInversiones);
  });

  // Panel lateral: Nueva operación de inversión / reintegro cripto
  const btnOnbDatos = document.getElementById("btn-onb-datos");
  if (btnOnbDatos) btnOnbDatos.addEventListener("click", () => switchView("datos"));
  const btnOnbGasto = document.getElementById("btn-onb-gasto");
  if (btnOnbGasto) btnOnbGasto.addEventListener("click", () => openModal("egreso"));

  const modalInv = document.getElementById("modal-inv");
  const syncInvClaseUI = () => {
    const clase = document.getElementById("i-clase")?.value || "cripto";
    const cWrap = document.getElementById("i-cripto-wrap");
    const aWrap = document.getElementById("i-accion-wrap");
    const qLbl = document.getElementById("i-cantidad-label");
    const arsLbl = document.getElementById("i-ars-label");
    const platEl = document.getElementById("i-plataforma");
    const tipoEl = document.getElementById("i-tipo");
    if (clase === "accion") {
      if (cWrap) cWrap.hidden = true;
      if (aWrap) aWrap.hidden = false;
      if (qLbl) qLbl.textContent = "Cantidad de acciones / nominales";
      if (arsLbl) arsLbl.textContent = "Monto invertido (ARS)";
      if (platEl && platEl.value === "Lemon") platEl.value = "";
      if (tipoEl) {
        tipoEl.innerHTML = `<option value="Compra">Compra</option><option value="Venta">Venta</option>`;
      }
    } else {
      if (cWrap) cWrap.hidden = false;
      if (aWrap) aWrap.hidden = true;
      if (qLbl) qLbl.textContent = "Cantidad (ej. 0.00001250 BTC)";
      if (arsLbl) arsLbl.textContent = "Monto en ARS (opcional en reintegros)";
      if (platEl && !platEl.value) platEl.value = "Lemon";
      if (tipoEl) {
        tipoEl.innerHTML = `<option value="Reintegro">Reintegro (cashback BTC)</option><option value="Compra">Compra</option><option value="Venta">Venta</option>`;
      }
    }
  };
  const iClaseEl = document.getElementById("i-clase");
  if (iClaseEl) iClaseEl.addEventListener("change", syncInvClaseUI);

  const openInvModal = () => {
    if (!modalInv) return;
    const f = document.getElementById("form-inv");
    clearFormErrors(f);
    if (iClaseEl) iClaseEl.value = "cripto";
    syncInvClaseUI();
    document.getElementById("i-fecha").value = localTodayIso();
    document.getElementById("i-tipo").value = "Reintegro";
    document.getElementById("i-activo").value = "BTC";
    const accEl = document.getElementById("i-accion-nombre");
    if (accEl) accEl.value = "";
    document.getElementById("i-plataforma").value = "Lemon";
    document.getElementById("i-cantidad").value = "";
    document.getElementById("i-monto-ars").value = "";
    document.getElementById("i-nota").value = "";
    modalInv.hidden = false;
    setTimeout(() => document.getElementById("i-cantidad").focus(), 40);
  };
  const closeInv = () => { if (modalInv) modalInv.hidden = true; };
  const btnNewInv = document.getElementById("btn-new-inv");
  if (btnNewInv) btnNewInv.addEventListener("click", openInvModal);
  const invClose = document.getElementById("inv-close");
  if (invClose) invClose.addEventListener("click", closeInv);
  const invCancel = document.getElementById("inv-cancel");
  if (invCancel) invCancel.addEventListener("click", closeInv);
  if (modalInv) modalInv.addEventListener("click", (e) => { if (e.target === modalInv) closeInv(); });
  const btnRefreshBtc = document.getElementById("btn-inv-refresh-btc");
  if (btnRefreshBtc) btnRefreshBtc.addEventListener("click", async () => {
    await fetchBtcArsRate(true);
    showToast(liveBtcArs > 0 ? `BTC actualizado: ${fmtARS(liveBtcArs)}` : "No se pudo actualizar la cotización");
  });

  const formInv = document.getElementById("form-inv");
  if (formInv) {
    formInv.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearFormErrors(formInv);
      const fechaEl = document.getElementById("i-fecha");
      const qtyEl = document.getElementById("i-cantidad");
      const arsEl = document.getElementById("i-monto-ars");
      const fecha = fechaEl.value;
      const cantidad = parseFloat(qtyEl.value);
      const arsRaw = arsEl.value.trim();
      const montoArs = arsRaw ? parseFloat(arsRaw) : 0;
      let bad = false;
      if (!fecha) { setFieldError(fechaEl, "Seleccioná la fecha."); bad = true; }
      if (!qtyEl.value.trim() || Number.isNaN(cantidad) || cantidad <= 0) {
        setFieldError(qtyEl, "Ingresá una cantidad mayor a 0.");
        bad = true;
      }
      if (arsRaw && (Number.isNaN(montoArs) || montoArs < 0)) {
        setFieldError(arsEl, "El monto en ARS no puede ser negativo.");
        bad = true;
      }
      const clase = document.getElementById("i-clase")?.value || "cripto";
      const accEl = document.getElementById("i-accion-nombre");
      const activoName = clase === "accion" ? (accEl?.value || "").trim() : document.getElementById("i-activo").value;
      if (clase === "accion" && !activoName) {
        setFieldError(accEl, "Ingresá el nombre o ticker (ej. Coca-Cola / KO).");
        bad = true;
      }
      if (bad) return focusFirstError(formInv);

      if (!state.inversiones) state.inversiones = [];
      const snap = clone(state);
      const entry = {
        id: `inv${Date.now()}`,
        fecha,
        fechaDisplay: isoToDisplay(fecha),
        tipo: document.getElementById("i-tipo").value,
        activo: activoName,
        cantidad,
        montoArs,
        plataforma: document.getElementById("i-plataforma").value.trim() || (clase === "accion" ? "Broker" : "Lemon"),
        nota: document.getElementById("i-nota").value.trim(),
      };
      state.inversiones.push(entry);
      saveState();
      closeInv();
      renderAll();
      showToast(`${entry.tipo} registrado: ${entry.cantidad} ${entry.activo}`, snap);
      await pushToSheets("addInversion", { data: entry });
    });
  }

  // View toggles (Movimientos: Por fecha / Por tipo · Pagos: Por estado / Por mes)
  const movToggle = document.getElementById("mov-view-toggle");
  if (movToggle) {
    movToggle.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-mov-mode]");
      if (!btn) return;
      window.__movViewMode = btn.dataset.movMode;
      movToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderMovimientos();
    });
  }
  const compToggle = document.getElementById("comp-view-toggle");
  if (compToggle) {
    compToggle.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-comp-mode]");
      if (!btn) return;
      window.__compViewMode = btn.dataset.compMode;
      compToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderCompromisos(calc());
    });
  }
  const deudasTabToggle = document.getElementById("deudas-tab-toggle");
  if (deudasTabToggle) {
    deudasTabToggle.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-deudas-tab]");
      if (!btn) return;
      window.__deudasTab = btn.dataset.deudasTab;
      deudasTabToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderDeudas(calc());
    });
  }
  const deudasToggle = document.getElementById("deudas-view-toggle");
  if (deudasToggle) {
    deudasToggle.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-deudas-mode]");
      if (!btn) return;
      window.__deudasViewMode = btn.dataset.deudasMode;
      deudasToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderDeudas(calc());
    });
  }
  const deudasSearch = document.getElementById("deudas-search");
  if (deudasSearch) {
    deudasSearch.addEventListener("input", () => renderDeudas(calc()));
  }
  const tcToggle = document.getElementById("tc-view-toggle");
  if (tcToggle) {
    tcToggle.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tc-mode]");
      if (!btn) return;
      window.__tcViewMode = btn.dataset.tcMode;
      tcToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderTarjetas();
    });
  }
  const invToggle = document.getElementById("inv-view-toggle");
  if (invToggle) {
    invToggle.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-inv-mode]");
      if (!btn) return;
      window.__invViewMode = btn.dataset.invMode;
      invToggle.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      renderInversiones();
    });
  }

  // Delegated clicks
  document.addEventListener("click", (e) => {
    const mesBtn = e.target.closest("[data-pick-mes]");
    if (mesBtn) {
      const sel = document.getElementById("comp-filter-mes");
      sel.value = sel.value === mesBtn.dataset.pickMes ? "" : mesBtn.dataset.pickMes;
      renderCompromisos(calc());
      return;
    }

    const payBtn = e.target.closest("[data-pay-comp]");
    if (payBtn) {
      e.stopPropagation();
      const item = state.compromisos.find((x) => x.id === payBtn.dataset.payComp);
      if (item) openPayModal(item);
      return;
    }

    if (e.target.closest("#btn-pay-guido-all")) {
      const guidoUnpaid = state.compromisos.filter(
        (x) =>
          x.mes === activeMes &&
          x.estado !== "Pagado" &&
          (x.acreedor === "Guido" || x.acreedor === "Alquiler" || x.acreedor === "ABSA")
      );
      if (!guidoUnpaid.length) return;
      const total = Math.round(guidoUnpaid.reduce((s, x) => s + Number(x.importe || 0), 0) * 100) / 100;
      const best = [...state.cuentas].sort((a, b) => b.saldo - a.saldo)[0];
      openConfirmModal(
        `Pagar todo lo de Guido (${fmtARS(total)})`,
        `Se marcarán ${guidoUnpaid.length} conceptos como Pagado, se creará el egreso en Movimientos y se descontará de ${best ? best.nombre : "tu cuenta"}.`,
        async () => {
          const snap = clone(state);
          const today = new Date();
          const fecha = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
          const ctIdx = best ? state.cuentas.findIndex((c) => c.nombre === best.nombre) : -1;
          const entries = [];

          guidoUnpaid.forEach((it, i) => {
            it.estado = "Pagado";
            const entry = {
              id: `g${Date.now()}_${i}`,
              fecha,
              fechaDisplay: isoToDisplay(fecha),
              mes: isoToMes(fecha),
              tipo: "Egreso",
              categoria: bloqueToCat(it.bloque),
              subcategoria: it.acreedor,
              detalle: `${it.concepto} (pago Guido consolidado)`,
              cuenta: best ? best.nombre : "Lemon",
              importe: Number(it.importe || 0),
              estado: "Confirmado",
              custom: true,
            };
            entries.push(entry);
            state.movimientos.push(entry);
          });

          let newSaldo = 0;
          if (ctIdx >= 0) {
            state.cuentas[ctIdx].saldo = Math.round((state.cuentas[ctIdx].saldo - total) * 100) / 100;
            newSaldo = state.cuentas[ctIdx].saldo;
          }

          saveState();
          renderAll();
          showToast(`Pagado todo Guido: ${fmtARS(total)}`, snap);

          for (const it of guidoUnpaid) {
            await pushToSheets("toggleCompromiso", { row: it.row || Number(String(it.id).replace("c", "")) + 6, estado: "Pagado", sbId: it.sbId });
          }
          for (const en of entries) {
            await pushToSheets("addMovimiento", { data: en });
          }
          if (ctIdx >= 0) await pushToSheets("updateCuenta", { index: ctIdx, saldo: newSaldo });
        }
      );
      return;
    }

    const toggleComp = e.target.closest("[data-toggle-comp]");
    if (toggleComp) {
      e.stopPropagation();
      const item = state.compromisos.find((x) => x.id === toggleComp.dataset.toggleComp);
      if (item) openPayModal(item);
      return;
    }

    const editMovBtn = e.target.closest("[data-edit-mov]");
    if (editMovBtn) {
      e.stopPropagation();
      const target = state.movimientos.find((x) => x.id === editMovBtn.dataset.editMov);
      if (target) openEditMovModal(target);
      return;
    }

    const delMov = e.target.closest("[data-del-mov]");
    if (delMov) {
      e.stopPropagation();
      const target = state.movimientos.find((x) => x.id === delMov.dataset.delMov);
      if (!target) return;
      const canRevert = target.tipo !== "Transferencia" && state.cuentas.some((c) => c.nombre === target.cuenta);
      const revSign = target.tipo === "Egreso" ? "+" : "-";
      openConfirmModal(
        "Eliminar movimiento",
        `¿Querés eliminar "${prettyLabel(target.subcategoria)}" (${fmtARS(target.importe)})?`,
        (revertBal) => {
          const snap = clone(state);
          state.movimientos = state.movimientos.filter((x) => x.id !== target.id);
          let updIdx = -1;
          let updSaldo = 0;
          if (revertBal && canRevert) {
            updIdx = state.cuentas.findIndex((c) => c.nombre === target.cuenta);
            if (updIdx >= 0) {
              const revDelta = target.tipo === "Egreso" ? Number(target.importe || 0) : -Number(target.importe || 0);
              state.cuentas[updIdx].saldo = Math.round((Number(state.cuentas[updIdx].saldo || 0) + revDelta) * 100) / 100;
              updSaldo = state.cuentas[updIdx].saldo;
            }
          }
          saveState();
          renderAll();
          showToast(updIdx >= 0 ? `Eliminado · ${target.cuenta}: ${fmtARS(updSaldo)}` : "Movimiento eliminado", snap);
          if (target.row || target.sbId) pushToSheets("deleteMovimiento", { row: target.row, sbId: target.sbId });
          if (updIdx >= 0) pushToSheets("updateCuenta", { index: updIdx, saldo: updSaldo });
        },
        canRevert ? `Revertir también el saldo en ${target.cuenta} (${revSign}${fmtARS(target.importe)})` : "",
        false
      );
      return;
    }

    const editCt = e.target.closest("[data-edit-cuenta]");
    if (editCt) {
      const idx = Number(editCt.dataset.editCuenta);
      const ct = state.cuentas[idx];
      openEditModal(`Saldo — ${ct.nombre}`, "Nuevo saldo confirmado (ARS)", ct.saldo, (val) => {
        const snap = clone(state);
        ct.saldo = val;
        saveState();
        renderAll();
        showToast(`${ct.nombre} actualizado`, snap);
        pushToSheets("updateCuenta", { index: idx, saldo: val });
      });
      return;
    }

    const payDeu = e.target.closest("[data-pay-deuda]");
    if (payDeu) {
      e.stopPropagation();
      openPayDeudaModal(Number(payDeu.dataset.payDeuda));
      return;
    }

    const schedDeu = e.target.closest("[data-sched-deuda]");
    if (schedDeu) {
      e.stopPropagation();
      const d = state.deudas[Number(schedDeu.dataset.schedDeuda)];
      if (d) {
        openCompNewModal({
          acreedor: d.acreedor,
          concepto: d.concepto,
          bloque: d.bloque || "Personal",
          importe: d.cuota || d.saldo,
          obs: "Programado desde Deudas",
        });
      }
      return;
    }

    const delDeu = e.target.closest("[data-del-deuda]");
    if (delDeu) {
      e.stopPropagation();
      const idx = Number(delDeu.dataset.delDeuda);
      const d = state.deudas[idx];
      if (d) {
        openConfirmModal("Eliminar deuda", `¿Querés eliminar "${d.acreedor} — ${d.concepto}" (${fmtARS(d.saldo)})?`, () => {
          const snap = clone(state);
          state.deudas.splice(idx, 1);
          saveState();
          renderAll();
          showToast("Deuda eliminada", snap);
          if (d.sbId) pushToSheets("deleteDeuda", { sbId: d.sbId });
        });
      }
      return;
    }

    const editDeu = e.target.closest("[data-edit-deuda]");
    if (editDeu) {
      e.stopPropagation();
      const idx = Number(editDeu.dataset.editDeuda);
      const d = state.deudas[idx];
      openEditModal(`${d.acreedor} — ${d.concepto}`, "Nuevo saldo pendiente (ARS)", d.saldo, (val) => {
        const snap = clone(state);
        d.saldo = val;
        saveState();
        renderAll();
        showToast(`Deuda actualizada`, snap);
        const rowNum = d.row || idx + 2;
        pushToSheets("updateDeuda", { row: rowNum, saldo: val, sbId: d.sbId });
      });
      return;
    }

    const moreMov = e.target.closest("[data-more-mov]");
    if (moreMov) {
      const m = state.movimientos.find((x) => x.id === moreMov.dataset.moreMov);
      if (m) {
        const editBtn = m.tipo !== "Transferencia" ? `<button type="button" class="btn btn-primary" id="dm-edit">Editar</button>` : "";
        const delBtn = m.custom || m.row ? `<button type="button" class="btn btn-danger" id="dm-del">Eliminar</button>` : "";
        openDetailModal(
          m.subcategoria,
          [
            ["Fecha", escapeHtml(m.fechaDisplay)],
            ["Tipo", escapeHtml(m.tipo)],
            ["Categoría", escapeHtml(m.categoria)],
            ["Detalle", escapeHtml(m.detalle || "—")],
            ["Cuenta", escapeHtml(m.cuenta)],
            ["Estado", `<span class="pill ${statusPillClass(m.estado)}">${escapeHtml(m.estado)}</span>`],
            ["Importe", `<strong class="money">${fmtARS(m.importe)}</strong>`],
          ],
          `${delBtn} ${editBtn}`
        );
        const eBtn = document.getElementById("dm-edit");
        if (eBtn) {
          eBtn.addEventListener("click", () => {
            closeDetail();
            openEditMovModal(m);
          });
        }
        const btn = document.getElementById("dm-del");
        if (btn) {
          btn.addEventListener("click", () => {
            closeDetail();
            const canRevert = m.tipo !== "Transferencia" && state.cuentas.some((c) => c.nombre === m.cuenta);
            const revSign = m.tipo === "Egreso" ? "+" : "-";
            openConfirmModal(
              "Eliminar movimiento",
              `¿Querés eliminar "${prettyLabel(m.subcategoria)}" (${fmtARS(m.importe)})?`,
              (revertBal) => {
                const snap = clone(state);
                state.movimientos = state.movimientos.filter((x) => x.id !== m.id);
                let updIdx = -1;
                let updSaldo = 0;
                if (revertBal && canRevert) {
                  updIdx = state.cuentas.findIndex((c) => c.nombre === m.cuenta);
                  if (updIdx >= 0) {
                    const revDelta = m.tipo === "Egreso" ? Number(m.importe || 0) : -Number(m.importe || 0);
                    state.cuentas[updIdx].saldo = Math.round((Number(state.cuentas[updIdx].saldo || 0) + revDelta) * 100) / 100;
                    updSaldo = state.cuentas[updIdx].saldo;
                  }
                }
                saveState();
                renderAll();
                showToast(updIdx >= 0 ? `Eliminado · ${m.cuenta}: ${fmtARS(updSaldo)}` : "Movimiento eliminado", snap);
                if (m.row || m.sbId) pushToSheets("deleteMovimiento", { row: m.row, sbId: m.sbId });
                if (updIdx >= 0) pushToSheets("updateCuenta", { index: updIdx, saldo: updSaldo });
              },
              canRevert ? `Revertir también el saldo en ${m.cuenta} (${revSign}${fmtARS(m.importe)})` : "",
              false
            );
          });
        }
      }
      return;
    }

    const moreComp = e.target.closest("[data-more-comp]");
    if (moreComp) {
      const x = state.compromisos.find((it) => it.id === moreComp.dataset.moreComp);
      if (x) {
        openDetailModal(
          x.acreedor,
          [
            ["Concepto", escapeHtml(x.concepto)],
            ["Mes de pago", escapeHtml(x.mes)],
            ["Vencimiento", escapeHtml(x.vencimiento || "—")],
            ["Bloque", escapeHtml(x.bloque)],
            ["Estado", `<span class="pill ${statusPillClass(x.estado)}">${escapeHtml(x.estado)}</span>`],
            ["Importe", `<strong class="money">${fmtARS(x.importe)}</strong>`],
            ["Observaciones", escapeHtml(x.observaciones || "—")],
          ],
          x.estado === "Pagado" ? "" : `<button type="button" class="btn btn-primary" id="dc-toggle">Cambiar estado</button>`
        );
        const dcToggle = document.getElementById("dc-toggle");
        if (dcToggle) {
          dcToggle.addEventListener("click", () => {
            closeDetail();
            openPayModal(x);
          });
        }
      }
      return;
    }

    const moreDeu = e.target.closest("[data-more-deuda]");
    if (moreDeu) {
      const idx = Number(moreDeu.dataset.moreDeuda);
      const d = state.deudas[idx];
      if (d) {
        const tot = state.deudas.reduce((s, item) => s + Number(item.saldo || 0), 0);
        openDetailModal(
          `${d.acreedor}`,
          [
            ["Concepto", escapeHtml(d.concepto)],
            ["Bloque", escapeHtml(d.bloque)],
            ["Saldo pendiente", `<strong class="money">${fmtARS(d.saldo)}</strong>`],
            ["% del total", fmtPct(tot ? (d.saldo / tot) * 100 : 0)],
            ["TNA", d.tna != null ? fmtPct(d.tna) : "—"],
            ["Cuota ref.", d.cuota != null ? fmtARS(d.cuota) : "—"],
            ["Vto. final", escapeHtml(d.vencimiento || "—")],
            ["Estado", `<span class="pill ${statusPillClass(d.estado)}">${escapeHtml(d.estado)}</span>`],
            ["Observaciones", escapeHtml(d.observaciones || "—")],
          ],
          `<button type="button" class="btn btn-primary" id="dd-edit">Editar saldo</button>`
        );
        document.getElementById("dd-edit").addEventListener("click", () => {
          closeDetail();
          openEditModal(`${d.acreedor} — ${d.concepto}`, "Nuevo saldo pendiente (ARS)", d.saldo, (val) => {
            const snap = clone(state);
            d.saldo = val;
            saveState();
            renderAll();
            showToast("Deuda actualizada", snap);
            pushToSheets("updateDeuda", { row: d.row || idx + 2, saldo: val, sbId: d.sbId });
          });
        });
      }
      return;
    }

    const defCuentaBtn = e.target.closest("[data-default-cuenta]");
    if (defCuentaBtn) {
      const name = defCuentaBtn.dataset.defaultCuenta;
      try { localStorage.setItem("synaux_last_cuenta", name); } catch (_) {}
      renderDatos();
      showToast(`Cuenta principal: ${name}`);
      return;
    }

    const delCuenta = e.target.closest("[data-del-cuenta]");
    if (delCuenta) {
      const idx = Number(delCuenta.dataset.delCuenta);
      const ct = state.cuentas[idx];
      if (ct) {
        openConfirmModal("Eliminar cuenta", `¿Querés eliminar la cuenta "${ct.nombre}" de tus cuentas?`, () => {
          const snap = clone(state);
          state.cuentas.splice(idx, 1);
          state.catalogos.cuentas = state.catalogos.cuentas.filter((n) => n !== ct.nombre);
          saveState();
          populateFilters();
          renderAll();
          showToast(`Cuenta eliminada: ${ct.nombre}`, snap);
          if (ct.sbId) pushToSheets("deleteCuenta", { sbId: ct.sbId });
        });
      }
      return;
    }

    const delTc = e.target.closest("[data-del-tc]");
    if (delTc) {
      e.stopPropagation();
      const target = (state.tarjetasConsumos || []).find((x) => x.id === delTc.dataset.delTc);
      if (target) {
        openConfirmModal("Eliminar consumo", `¿Querés eliminar ${target.comercio} (${fmtARS(target.importe)}) de ${target.tarjeta}?`, () => {
          const snap = clone(state);
          state.tarjetasConsumos = (state.tarjetasConsumos || []).filter((x) => x.id !== target.id);
          saveState();
          renderAll();
          showToast("Consumo eliminado", snap);
          pushToSheets("deleteTarjetaConsumo", { sbId: target.sbId });
        });
      }
      return;
    }

    const closeTcBtn = e.target.closest("[data-close-tc]");
    if (closeTcBtn) {
      openCloseTcModal(closeTcBtn.dataset.closeTc);
      return;
    }

    const delInv = e.target.closest("[data-del-inv]");
    if (delInv) {
      e.stopPropagation();
      const target = (state.inversiones || []).find((x) => x.id === delInv.dataset.delInv);
      if (target) {
        openConfirmModal("Eliminar operación", `¿Querés eliminar ${target.tipo} de ${target.cantidad} ${target.activo}?`, () => {
          const snap = clone(state);
          state.inversiones = (state.inversiones || []).filter((x) => x.id !== target.id);
          saveState();
          renderAll();
          showToast("Operación eliminada", snap);
          pushToSheets("deleteInversion", { sbId: target.sbId });
        });
      }
      return;
    }

    const openBtcCard = e.target.closest("[data-open-btc]");
    if (openBtcCard) {
      openBtcModal();
      return;
    }

    const delBtc = e.target.closest("[data-del-btc]");
    if (delBtc) {
      const mes = delBtc.dataset.delBtc;
      const snap = clone(state);
      state.bitcoin.historial = (state.bitcoin?.historial || []).filter((h) => h.mes !== mes);
      saveState();
      renderBitcoin();
      showToast(`Saldo BTC ${mes} eliminado`, snap);
      pushToSheets("deleteBitcoin", { mes });
    }
  });

  // Bitcoin modal
  const modalBtc = document.getElementById("modal-btc");
  const openBtcModal = () => {
    document.getElementById("btc-mes").value = "2026-12";
    document.getElementById("btc-cantidad").value = "";
    document.getElementById("btc-ars").value = "";
    document.getElementById("btc-nota").value = "Lemon";
    modalBtc.hidden = false;
  };
  const closeBtc = () => (modalBtc.hidden = true);
  document.getElementById("btn-add-btc").addEventListener("click", openBtcModal);
  document.getElementById("btc-close").addEventListener("click", closeBtc);
  document.getElementById("btc-cancel").addEventListener("click", closeBtc);
  modalBtc.addEventListener("click", (e) => {
    if (e.target === modalBtc) closeBtc();
  });
  document.getElementById("form-btc").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    clearFormErrors(form);
    const mesEl = document.getElementById("btc-mes");
    const btcEl = document.getElementById("btc-cantidad");
    const arsEl = document.getElementById("btc-ars");
    const mes = mesEl.value;
    const btc = parseFloat(btcEl.value);
    const arsRaw = arsEl.value.trim();
    const ars = arsRaw ? parseFloat(arsRaw) : null;
    const nota = document.getElementById("btc-nota").value.trim();
    let bad = false;
    if (!mes) { setFieldError(mesEl, "Seleccioná el mes."); bad = true; }
    if (!btcEl.value.trim() || Number.isNaN(btc) || btc < 0) {
      setFieldError(btcEl, "Ingresá una cantidad de BTC válida (0 o más).");
      bad = true;
    }
    if (arsRaw && (Number.isNaN(ars) || ars < 0)) {
      setFieldError(arsEl, "El valor en ARS no puede ser negativo.");
      bad = true;
    }
    if (bad) return focusFirstError(form);

    if (!state.bitcoin) state.bitcoin = { historial: [] };
    const snap = clone(state);
    const existing = state.bitcoin.historial.findIndex((h) => h.mes === mes);
    const entry = { mes, btc, ars, nota };
    if (existing >= 0) state.bitcoin.historial[existing] = entry;
    else state.bitcoin.historial.push(entry);
    saveState();
    closeBtc();
    renderBitcoin();
    showToast(existing >= 0 ? `Saldo BTC ${mes} actualizado` : `Saldo BTC ${mes} guardado`, snap);
    pushToSheets("saveBitcoin", { data: entry });
  });

  // Batch "Movimientos del día" modal (multiple screenshots, excludes transfers, detects duplicates)
  const modalBatch = document.getElementById("modal-batch");
  const batchDropzone = document.getElementById("batch-dropzone");
  const batchFileInput = document.getElementById("batch-file-input");
  const batchStatus = document.getElementById("batch-status");
  const batchResults = document.getElementById("batch-results");
  const batchEmptyGuide = document.getElementById("batch-empty-guide");
  const batchSummary = document.getElementById("batch-summary");
  const batchTbody = document.getElementById("batch-tbody");
  const btnBatchImport = document.getElementById("btn-batch-import");
  let batchItems = [];

  const openBatchModal = () => {
    batchItems = [];
    batchStatus.hidden = true;
    batchResults.hidden = true;
    if (batchEmptyGuide) batchEmptyGuide.hidden = false;
    batchFileInput.value = "";
    btnBatchImport.disabled = true;
    btnBatchImport.textContent = "Importar seleccionados (0)";
    modalBatch.hidden = false;
  };
  const closeBatch = () => (modalBatch.hidden = true);

  document.getElementById("btn-batch-mov").addEventListener("click", openBatchModal);
  document.getElementById("batch-close").addEventListener("click", closeBatch);
  document.getElementById("batch-cancel").addEventListener("click", closeBatch);
  modalBatch.addEventListener("click", (e) => {
    if (e.target === modalBatch) closeBatch();
  });

  const normalizeKey = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");

  const isDuplicateMov = (item, existingList) => {
    const amt = Math.round(Number(item.importe || 0) * 100);
    const subKey = normalizeKey(item.subcategoria + " " + (item.detalle || ""));
    return existingList.some((ex) => {
      if (ex.tipo === "Transferencia") return false;
      const exAmt = Math.round(Number(ex.importe || 0) * 100);
      if (exAmt !== amt) return false;
      if (ex.fecha === item.fecha) return true;
      const exKey = normalizeKey(ex.subcategoria + " " + (ex.detalle || ""));
      if (subKey && exKey && (subKey.includes(exKey) || exKey.includes(subKey))) return true;
      return false;
    });
  };

  const normalizeCuentaAlias = (rawCuenta) => {
    const raw = String(rawCuenta || "").trim();
    const low = raw.toLowerCase();
    const userCuentas = (state.cuentas || []).map((c) => c.nombre).filter(Boolean);
    const hasBP = userCuentas.find((n) => n.toLowerCase() === "banco provincia");
    if (hasBP && /cuenta\s*dni|cta\.?\s*dni|bapro|\bbp\b|banco\s*provincia/.test(low)) {
      return hasBP;
    }
    const exact = userCuentas.find((n) => n.toLowerCase() === low);
    if (exact) return exact;
    return state.catalogos.cuentas.includes(raw) ? raw : "Por confirmar";
  };

  const buildBatchPrompt = () => {
    const cuentasList = (state.cuentas && state.cuentas.length ? state.cuentas.map((c) => c.nombre) : state.catalogos.cuentas);
    return (
      `Analizá estas capturas de "últimos movimientos" de billeteras/bancos de Argentina (puede haber una o varias imágenes superpuestas). ` +
      `Extraé TODOS los movimientos reales visibles: gastos/compras, rendimientos, reintegros/devoluciones e ingresos.\n` +
      `REGLAS OBLIGATORIAS:\n` +
      `1. EXCLUÍ COMPLETAMENTE todas las transferencias (enviadas o recibidas, propias o a terceros). NO las incluyas en el JSON.\n` +
      `2. Si un mismo movimiento aparece repetido en dos capturas, incluilo UNA sola vez.\n` +
      `3. Ignorá pagos rechazados o cancelados.\n` +
      `4. La fecha de HOY es ${localTodayIso()}. Si dice "Hoy" usá ${localTodayIso()}, si no se ve el año usá ${localTodayIso().slice(0, 4)}, y si no se ve la fecha completa NO inventes 01-01: usá ${localTodayIso()}.\n` +
      `5. Cuenta DNI (y BAPRO) son la misma cuenta que "Banco Provincia": si la captura es de Cuenta DNI, usá SIEMPRE "Banco Provincia".\n` +
      `Respondé ÚNICAMENTE con un array JSON válido (sin markdown ni texto extra) con objetos de esta forma:\n` +
      `[{"fecha":"YYYY-MM-DD","hora":"HH:MM o null","tipo":"Ingreso"|"Egreso"|"Reintegro","categoria":uno de [${state.catalogos.categorias.map((c) => `"${c}"`).join(", ")}],"subcategoria":"comercio/rubro corto","detalle":"descripción breve con hora si se ve","cuenta":uno de [${cuentasList.map((c) => `"${c}"`).join(", ")}],"importe":1234.56}]`
    );
  };

  const updateBatchBtnCount = () => {
    const count = batchItems.filter((it) => it.selected).length;
    btnBatchImport.disabled = count === 0;
    btnBatchImport.textContent = `Importar seleccionados (${count})`;
  };

  const renderBatchTable = () => {
    const totalNuevos = batchItems.filter((it) => !it.dup).length;
    const totalDups = batchItems.filter((it) => it.dup).length;
    batchSummary.innerHTML = `
      <span>Detectados: <strong>${batchItems.length}</strong> (sin transferencias)</span>
      <span>Nuevos: <strong class="pos">${totalNuevos}</strong></span>
      <span>Duplicados omitidos: <strong class="neg">${totalDups}</strong></span>
    `;
    batchTbody.innerHTML = batchItems
      .map(
        (it, i) => `<label class="grp-row" style="${it.dup ? "opacity:0.58" : ""}">
          <input type="checkbox" data-batch-chk="${i}" ${it.selected ? "checked" : ""} style="width:18px;height:18px;accent-color:#2496A7;flex-shrink:0" />
          <div class="grp-row-main">
            <div class="grp-row-title">
              <span>${escapeHtml(it.subcategoria)}</span>
              <span class="pill ${it.dup ? "warn" : "ok"}">${it.dup ? "Duplicado" : "Nuevo"}</span>
            </div>
            <div class="grp-row-meta">${escapeHtml(isoToDisplay(it.fecha))} · ${escapeHtml(it.tipo)} · ${escapeHtml(it.cuenta)}${it.detalle && it.detalle !== it.subcategoria ? ` · ${escapeHtml(it.detalle)}` : ""}</div>
          </div>
          <div class="grp-row-right">
            <span class="grp-row-amt money ${it.tipo === "Ingreso" || it.tipo === "Reintegro" ? "pos" : ""}">${it.tipo === "Egreso" ? "-" : "+"}${fmtARS(it.importe)}</span>
          </div>
        </label>`
      )
      .join("");
    batchTbody.querySelectorAll("[data-batch-chk]").forEach((chk) => {
      chk.addEventListener("change", () => {
        batchItems[Number(chk.dataset.batchChk)].selected = chk.checked;
        updateBatchBtnCount();
      });
    });
    batchResults.hidden = false;
    if (batchEmptyGuide) batchEmptyGuide.hidden = true;
    updateBatchBtnCount();
  };

  const readFileAsDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("No se pudo leer el archivo de imagen."));
      r.readAsDataURL(file);
    });

  // Redimensiona y comprime capturas pesadas a JPEG (máx. 1600px) para evitar errores de tamaño / 413
  const compressImageToDataUrl = async (file, maxSide = 1600, quality = 0.82) => {
    const type = (file.type || "").toLowerCase();
    if (!type.startsWith("image/")) {
      throw new Error(`Formato no soportado (${file.name || "archivo"}). Subí una imagen PNG, JPG o WebP.`);
    }
    if (type.includes("heic") || type.includes("heif")) {
      throw new Error("Formato HEIC no soportado por el navegador. Convertila o sacá una captura JPG/PNG.");
    }
    const rawUrl = await readFileAsDataUrl(file);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxSide / Math.max(w, h, 1));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        const compressed = canvas.toDataURL("image/jpeg", quality);
        resolve({ dataUrl: compressed, mimeType: "image/jpeg", base64: compressed.split(",")[1] });
      };
      img.onerror = () => {
        resolve({ dataUrl: rawUrl, mimeType: file.type || "image/jpeg", base64: rawUrl.split(",")[1] });
      };
      img.src = rawUrl;
    });
  };

  // Extrae el error de Gemini o Claude y lo muestra siempre en español claro (el detalle técnico va a consola)
  const formatAiHttpError = async (res, provider) => {
    let detail = "";
    try {
      const body = await res.json();
      detail = body?.error?.message || body?.message || "";
    } catch (_) {
      try { detail = (await res.text()).slice(0, 180); } catch (__) {}
    }
    const name = provider === "anthropic" ? "Claude" : "Gemini";
    if (detail) console.error(`Error ${name} (HTTP ${res.status}):`, detail);
    if (res.status === 413) return `La imagen es demasiado pesada para ${name}. Probá con menos capturas juntas.`;
    if (res.status === 401 || res.status === 403) return `La API Key de ${name} no es válida o no tiene permisos.`;
    if (res.status === 404) return `El modelo de ${name} no está disponible en este momento.`;
    if (res.status === 429) return `Se alcanzó el límite temporal de consultas de ${name}. Esperá unos minutos y volvé a intentar.`;
    if (res.status === 503) return `El servicio de ${name} está momentáneamente saturado. Probá de nuevo en unos segundos.`;
    if (res.status === 400) return `La imagen o el pedido no tienen un formato válido para ${name}.`;
    return `No se pudo analizar con ${name} en este momento. Intentá de nuevo.`;
  };

  // Helper: usa proxy seguro en Vercel (/api/ai) si el usuario inició sesión sin clave local
  const canUseAi = () => {
    const cfg = getAiCfg();
    return Boolean((cfg && cfg.key) || (window.SYNAUX_SB && window.SYNAUX_SB.isSignedIn()));
  };
  const callGeminiOrProxy = async (parts, cfg) => {
    if (cfg && cfg.key) {
      const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
      let lastErr = null;
      for (const model of models) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cfg.key)}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contents: [{ parts }] }),
        });
        if (res.ok) {
          const data = await res.json();
          return data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        }
        lastErr = new Error(await formatAiHttpError(res, cfg.provider));
        if (![404, 429, 500, 503].includes(res.status)) break;
      }
      throw lastErr || new Error("No se pudo consultar Gemini.");
    }
    const jwt = window.SYNAUX_SB && window.SYNAUX_SB.getAccessToken ? await window.SYNAUX_SB.getAccessToken() : "";
    if (!jwt) throw new Error("Iniciá sesión o configurá tu API Key en Datos → Lector de capturas con IA.");
    const res = await fetch("/api/ai", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${jwt}`,
      },
      body: JSON.stringify({ parts }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error del servidor IA (HTTP ${res.status}).`);
    return data.text || "";
  };

  const analyzeBatchFiles = async (files) => {
    const cfg = getAiCfg();
    if (!canUseAi()) {
      batchStatus.hidden = false;
      batchStatus.textContent = "Iniciá sesión o configurá tu API Key en Datos → Lector de capturas con IA.";
      showToast("Iniciá sesión o configurá tu API Key");
      return;
    }
    const imgs = [...files].filter((f) => (f.type || "").startsWith("image/"));
    if (!imgs.length) {
      batchStatus.hidden = false;
      batchStatus.textContent = "El archivo seleccionado no es una imagen válida (usá PNG, JPG o WebP).";
      showToast("Subí una imagen válida");
      return;
    }

    batchStatus.hidden = false;
    batchResults.hidden = true;
    if (batchEmptyGuide) batchEmptyGuide.hidden = false;
    batchStatus.innerHTML = `<span class="sy-loader"><span class="sy-spinner"></span><span>Analizando ${imgs.length} captura(s) con ${cfg && cfg.key && cfg.provider === "anthropic" ? "Claude" : "Gemini"}... esperá unos segundos</span></span>`;

    try {
      const encoded = await Promise.all(imgs.map((f) => compressImageToDataUrl(f)));

      let rawText = "";
      if (cfg && cfg.key && cfg.provider === "anthropic") {
        const content = [
          ...encoded.map((im) => ({
            type: "image",
            source: { type: "base64", media_type: im.mimeType, data: im.base64 },
          })),
          { type: "text", text: buildBatchPrompt() },
        ];
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": cfg.key,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({
            model: "claude-sonnet-5-5",
            max_tokens: 1800,
            messages: [{ role: "user", content }],
          }),
        });
        if (!res.ok) throw new Error(await formatAiHttpError(res, cfg.provider));
        const data = await res.json();
        rawText = data.content?.map((c) => c.text || "").join("") || "";
      } else {
        const parts = [
          { text: buildBatchPrompt() },
          ...encoded.map((im) => ({ inline_data: { mime_type: im.mimeType, data: im.base64 } })),
        ];
        rawText = await callGeminiOrProxy(parts, cfg);
      }

      const match = rawText.match(/\[[\s\S]*\]/);
      if (!match) throw new Error("La IA no devolvió una lista válida");
      const arr = JSON.parse(match[0]);

      // Filter out any transfers just in case + deduplicate against existing & inside batch
      const seenBatch = [];
      batchItems = [];
      for (const raw of arr) {
        if (!raw || raw.importe == null || Number(raw.importe) <= 0) continue;
        if (String(raw.tipo || "").toLowerCase().includes("transfer")) continue;
        const todayIso = localTodayIso();
        let parsedFecha = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.fecha || "")) ? String(raw.fecha) : todayIso;
        if (parsedFecha.endsWith("-01-01") && !todayIso.endsWith("-01-01")) parsedFecha = todayIso;
        const item = {
          fecha: parsedFecha,
          tipo: ["Ingreso", "Egreso", "Reintegro"].includes(raw.tipo) ? raw.tipo : "Egreso",
          categoria: state.catalogos.categorias.includes(raw.categoria) ? raw.categoria : "Otros Gastos",
          subcategoria: String(raw.subcategoria || "Movimiento").trim(),
          detalle:
            raw.hora && !String(raw.detalle || "").includes(raw.hora)
              ? `${String(raw.detalle || "").trim()} (${raw.hora})`.trim()
              : String(raw.detalle || "").trim(),
          cuenta: normalizeCuentaAlias(raw.cuenta),
          importe: Math.round(Number(raw.importe) * 100) / 100,
        };
        const dupInBatch = isDuplicateMov(item, seenBatch);
        if (dupInBatch) continue;
        seenBatch.push(item);
        const dupInHistory = isDuplicateMov(item, state.movimientos);
        batchItems.push({ ...item, dup: dupInHistory, selected: !dupInHistory });
      }

      if (!batchItems.length) {
        batchStatus.textContent = "No se detectaron movimientos nuevos (se excluyeron transferencias).";
        return;
      }
      batchStatus.textContent = `Listo · revisá antes de importar (${imgs.length} captura/s leídas).`;
      renderBatchTable();
    } catch (err) {
      batchStatus.textContent = err.message || "Error leyendo las capturas.";
      showToast(err.message || "No se pudieron leer las capturas");
    }
  };

  batchDropzone.addEventListener("click", () => batchFileInput.click());
  batchFileInput.addEventListener("change", (e) => {
    if (e.target.files?.length) analyzeBatchFiles(e.target.files);
  });
  batchDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    batchDropzone.classList.add("drag");
  });
  batchDropzone.addEventListener("dragleave", () => batchDropzone.classList.remove("drag"));
  batchDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    batchDropzone.classList.remove("drag");
    if (e.dataTransfer?.files?.length) analyzeBatchFiles(e.dataTransfer.files);
  });

  btnBatchImport.addEventListener("click", async () => {
    const chosen = batchItems.filter((it) => it.selected);
    if (!chosen.length) return;
    const snap = clone(state);
    const created = chosen.map((it, i) => ({
      id: `b${Date.now()}_${i}`,
      fecha: it.fecha,
      fechaDisplay: isoToDisplay(it.fecha),
      mes: isoToMes(it.fecha),
      tipo: it.tipo,
      categoria: it.categoria,
      subcategoria: it.subcategoria,
      detalle: it.detalle,
      cuenta: it.cuenta,
      importe: it.importe,
      estado: "Confirmado",
      custom: true,
      createdAt: new Date().toISOString(),
    }));
    state.movimientos.push(...created);

    // Actualizar saldos de las cuentas afectadas (Egreso resta, Ingreso/Reintegro suma)
    const touchedAccounts = new Set();
    created.forEach((en) => {
      if (en.tipo === "Transferencia") return;
      const idx = state.cuentas.findIndex((c) => c.nombre === en.cuenta);
      if (idx >= 0) {
        const delta = en.tipo === "Egreso" ? -Number(en.importe || 0) : Number(en.importe || 0);
        state.cuentas[idx].saldo = Math.round((Number(state.cuentas[idx].saldo || 0) + delta) * 100) / 100;
        touchedAccounts.add(idx);
      }
    });

    saveState();
    closeBatch();
    populateFilters();
    renderAll();
    showToast(
      touchedAccounts.size
        ? `Importados ${created.length} movimiento(s) · saldos actualizados`
        : `Importados ${created.length} movimiento(s)`,
      snap
    );
    for (const entry of created) {
      await pushToSheets("addMovimiento", { data: entry });
    }
    for (const idx of touchedAccounts) {
      await pushToSheets("updateCuenta", { index: idx, saldo: state.cuentas[idx].saldo });
    }
  });

  // Transfer modal
  const modalTransfer = document.getElementById("modal-transfer");
  const tOrigen = document.getElementById("t-origen");
  const tDestino = document.getElementById("t-destino");
  const tImporte = document.getElementById("t-importe");
  const tDispLabel = document.getElementById("t-disp-label");

  const updateTransferDisp = () => {
    const src = state.cuentas[Number(tOrigen.value)];
    tDispLabel.textContent = `Disponible: ${fmtARS(src ? src.saldo : 0)}`;
  };

  const openTransferModal = () => {
    const opts = state.cuentas
      .map((ct, i) => `<option value="${i}">${escapeHtml(ct.nombre)} (${fmtARS(ct.saldo)})</option>`)
      .join("");
    tOrigen.innerHTML = opts;
    tDestino.innerHTML = opts;
    // Default origin = account with highest balance
    let maxIdx = 0;
    state.cuentas.forEach((ct, i) => {
      if (ct.saldo > state.cuentas[maxIdx].saldo) maxIdx = i;
    });
    tOrigen.value = String(maxIdx);
    tDestino.value = String((maxIdx + 1) % state.cuentas.length);
    tImporte.value = "";
    document.getElementById("t-nota").value = "";
    updateTransferDisp();
    modalTransfer.hidden = false;
  };
  const closeTransfer = () => (modalTransfer.hidden = true);

  document.getElementById("btn-open-transfer").addEventListener("click", openTransferModal);
  document.getElementById("transfer-close").addEventListener("click", closeTransfer);
  document.getElementById("transfer-cancel").addEventListener("click", closeTransfer);
  modalTransfer.addEventListener("click", (e) => {
    if (e.target === modalTransfer) closeTransfer();
  });
  tOrigen.addEventListener("change", updateTransferDisp);

  modalTransfer.querySelectorAll("[data-pct]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const src = state.cuentas[Number(tOrigen.value)];
      if (!src) return;
      const pct = Number(btn.dataset.pct);
      tImporte.value = (src.saldo * pct).toFixed(2);
    });
  });

  document.getElementById("form-transfer").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    clearFormErrors(form);
    const iOri = Number(tOrigen.value);
    const iDes = Number(tDestino.value);
    const amount = parseFloat(tImporte.value);
    const src = state.cuentas[iOri];
    const dst = state.cuentas[iDes];
    let bad = false;
    if (iOri === iDes) {
      setFieldError(tDestino, "Elegí una cuenta destino distinta a la de origen.");
      bad = true;
    }
    if (!src || src.saldo <= 0) {
      setFieldError(tOrigen, "Esta cuenta no tiene saldo disponible para transferir.");
      bad = true;
    }
    if (!tImporte.value.trim() || Number.isNaN(amount) || amount <= 0) {
      setFieldError(tImporte, "Ingresá un importe mayor a 0.");
      bad = true;
    } else if (src && amount > src.saldo + 0.001) {
      setFieldError(tImporte, `Saldo insuficiente en ${src.nombre} (disp. ${fmtARS(src.saldo)}).`);
      bad = true;
    }
    if (bad) return focusFirstError(form);

    const snap = clone(state);
    const finalAmt = Math.min(amount, src.saldo);
    src.saldo = Math.round((src.saldo - finalAmt) * 100) / 100;
    dst.saldo = Math.round((dst.saldo + finalAmt) * 100) / 100;

    const todayIso = localTodayIso();
    const nota = document.getElementById("t-nota").value.trim();
    const newMov = {
      id: `t${Date.now()}`,
      fecha: todayIso,
      fechaDisplay: isoToDisplay(todayIso),
      mes: isoToMes(todayIso),
      tipo: "Transferencia",
      categoria: "Transferencia propia",
      subcategoria: "Entre cuentas",
      detalle: nota ? `${src.nombre} → ${dst.nombre} · ${nota}` : `${src.nombre} → ${dst.nombre}`,
      cuenta: `${src.nombre} → ${dst.nombre}`,
      importe: finalAmt,
      estado: "Confirmado",
      custom: true,
    };
    state.movimientos.push(newMov);
    saveState();
    closeTransfer();
    renderAll();
    showToast(`Transferidos ${fmtARS(finalAmt)} a ${dst.nombre}`, snap);
    pushToSheets("transferir", {
      iOri,
      iDes,
      importe: finalAmt,
      newSaldoOri: src.saldo,
      newSaldoDes: dst.saldo,
      mov: newMov,
    });
  });

  // Modal Nuevo movimiento
  const modal = document.getElementById("modal-mov");
  const aiDropzone = document.getElementById("ai-dropzone");
  const aiFileInput = document.getElementById("ai-file-input");
  const aiDropContent = document.getElementById("ai-drop-content");
  const aiPreview = document.getElementById("ai-preview");
  const aiPreviewImg = document.getElementById("ai-preview-img");
  const aiPreviewStatus = document.getElementById("ai-preview-status");

  const resetAiDropzone = () => {
    aiDropContent.hidden = false;
    aiPreview.hidden = true;
    aiFileInput.value = "";
  };

  const LAST_CUENTA_KEY = "synaux_last_cuenta";
  const ING_CATS = ["Sueldo", "Rendimientos", "Reintegros", "Otros ingresos"];
  const EXCLUDE_GASTO_CATS = ["Sueldo", "Rendimientos", "Reintegros", "Deuda"];

  const getFrequentSubcats = (mode) => {
    const counts = {};
    (state.movimientos || []).forEach((m) => {
      const isIng = m.tipo === "Ingreso" || m.tipo === "Reintegro";
      if (mode === "ingreso" && !isIng) return;
      if (mode !== "ingreso" && (m.tipo !== "Egreso" || m.categoria === "Deuda")) return;
      const sub = String(m.subcategoria || "").trim();
      if (!sub) return;
      if (!counts[sub]) counts[sub] = { sub, cat: m.categoria, tipo: m.tipo, n: 0 };
      counts[sub].n += 1;
    });
    return Object.values(counts)
      .sort((a, b) => b.n - a.n)
      .slice(0, mode === "ingreso" ? 4 : 6);
  };

  let editingMov = null;
  const openEditMovModal = (m) => {
    editingMov = m;
    const fTipo = document.getElementById("f-tipo");
    const fCat = document.getElementById("f-categoria");
    const fCuenta = document.getElementById("f-cuenta");
    const fSub = document.getElementById("f-subcat");
    const titleEl = document.getElementById("mov-modal-title");
    const subLabelEl = document.getElementById("f-subcat-label");
    const submitBtn = document.getElementById("btn-submit-mov");
    const moreOpts = document.getElementById("mov-more-opts");
    const chipsBox = document.getElementById("mov-quick-chips");

    clearFormErrors(document.getElementById("form-mov"));
    if (titleEl) titleEl.textContent = "Editar movimiento";
    if (subLabelEl) subLabelEl.textContent = "Comercio / concepto";
    if (submitBtn) submitBtn.textContent = "Guardar cambios";
    if (chipsBox) chipsBox.hidden = true;
    if (moreOpts) moreOpts.open = true;
    const fTipoWrap = document.getElementById("f-tipo-wrap");
    if (fTipoWrap) fTipoWrap.hidden = false;

    fTipo.innerHTML = ["Ingreso", "Egreso", "Reintegro"].map((x) => `<option value="${x}">${x}</option>`).join("");
    fTipo.value = m.tipo;
    const allCats = [...new Set([...(state.catalogos.categorias || []), m.categoria].filter(Boolean))];
    fCat.innerHTML = allCats.map((x) => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("");
    fCat.value = m.categoria;
    document.getElementById("f-fecha").value = m.fecha || localTodayIso();
    fSub.value = m.subcategoria || "";
    document.getElementById("f-detalle").value = m.detalle || "";
    fCuenta.value = m.cuenta;
    document.getElementById("f-estado").value = m.estado || "Confirmado";
    document.getElementById("f-importe").value = Number(m.importe || 0).toFixed(2);
    const updEl = document.getElementById("f-update-bal");
    if (updEl) updEl.checked = true;
    resetAiDropzone();
    const aiAllowed = canUseAi();
    if (aiDropzone) aiDropzone.hidden = !aiAllowed;
    modal.hidden = false;
    setTimeout(() => document.getElementById("f-importe").select(), 40);
  };

  const openModal = (mode = "egreso") => {
    editingMov = null;
    const mMode = mode === "ingreso" ? "ingreso" : "egreso";
    const fTipo = document.getElementById("f-tipo");
    const fCat = document.getElementById("f-categoria");
    const fCuenta = document.getElementById("f-cuenta");
    const fSub = document.getElementById("f-subcat");
    const titleEl = document.getElementById("mov-modal-title");
    const subLabelEl = document.getElementById("f-subcat-label");
    const submitBtn = document.getElementById("btn-submit-mov");
    const moreOpts = document.getElementById("mov-more-opts");
    const chipsBox = document.getElementById("mov-quick-chips");
    const dl = document.getElementById("subcat-datalist");

    clearFormErrors(document.getElementById("form-mov"));
    if (moreOpts) moreOpts.open = false;

    // Filtrar tipos y categorías según intención (Gasto rápido vs Ingreso / Reintegro)
    const fTipoWrap = document.getElementById("f-tipo-wrap");
    if (mMode === "ingreso") {
      if (fTipoWrap) fTipoWrap.hidden = false;
      if (titleEl) titleEl.textContent = "Ingreso / Reintegro";
      if (subLabelEl) subLabelEl.textContent = "¿De qué fue? (Concepto)";
      if (submitBtn) submitBtn.textContent = "Guardar ingreso";
      if (fSub) fSub.placeholder = "Ej: Sueldo, Reintegro Cuenta DNI...";
      fTipo.innerHTML = ["Ingreso", "Reintegro"].map((x) => `<option value="${x}">${x}</option>`).join("");
      fTipo.value = "Ingreso";
      fCat.innerHTML = ING_CATS.map((x) => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("");
      fCat.value = "Sueldo";
    } else {
      if (fTipoWrap) fTipoWrap.hidden = true; // Redundante en Gasto rápido: siempre es Egreso
      if (titleEl) titleEl.textContent = "Gasto rápido";
      if (subLabelEl) subLabelEl.textContent = "¿Qué fue? (Comercio / servicio)";
      if (submitBtn) submitBtn.textContent = "Guardar gasto";
      if (fSub) fSub.placeholder = "Ej: Supermercados, Farmacia, SUBE...";
      fTipo.innerHTML = `<option value="Egreso">Egreso</option>`;
      fTipo.value = "Egreso";
      const gastoCats = (state.catalogos.categorias || []).filter((c) => !EXCLUDE_GASTO_CATS.includes(c));
      fCat.innerHTML = gastoCats.map((x) => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join("");
      fCat.value = gastoCats.includes("Gastos diarios") ? "Gastos diarios" : gastoCats[0] || "";
    }

    // Recordar última cuenta usada (o primera cuenta con saldo)
    let preferredCuenta = "";
    try { preferredCuenta = localStorage.getItem(LAST_CUENTA_KEY) || ""; } catch (_) {}
    if (!preferredCuenta || !state.catalogos.cuentas.includes(preferredCuenta)) {
      const richest = [...(state.cuentas || [])].sort((a, b) => Number(b.saldo || 0) - Number(a.saldo || 0))[0];
      preferredCuenta = richest ? richest.nombre : "Banco Provincia";
    }

    document.getElementById("f-fecha").value = localTodayIso();
    fSub.value = "";
    document.getElementById("f-detalle").value = "";
    fCuenta.value = preferredCuenta;
    document.getElementById("f-estado").value = "Confirmado";
    document.getElementById("f-importe").value = "";
    const updEl = document.getElementById("f-update-bal");
    if (updEl) updEl.checked = true;

    // Autocompletado de subcategorías desde el historial
    if (dl) {
      const uniq = [...new Set((state.movimientos || []).map((m) => String(m.subcategoria || "").trim()).filter(Boolean))].sort();
      dl.innerHTML = uniq.map((s) => `<option value="${escapeHtml(s)}"></option>`).join("");
    }

    // Atajos rápidos (frecuentes) de 1 toque
    if (chipsBox) {
      const freqs = getFrequentSubcats(mMode);
      if (freqs.length) {
        chipsBox.innerHTML = freqs
          .map(
            (it) => `<button type="button" class="quick-chip" data-qc-sub="${escapeHtml(it.sub)}" data-qc-cat="${escapeHtml(it.cat)}" data-qc-tipo="${escapeHtml(it.tipo)}">${escapeHtml(prettyLabel(it.sub))}</button>`
          )
          .join("");
        chipsBox.hidden = false;
        chipsBox.querySelectorAll(".quick-chip").forEach((btn) => {
          btn.addEventListener("click", () => {
            chipsBox.querySelectorAll(".quick-chip").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            fSub.value = btn.dataset.qcSub;
            if ([...fCat.options].some((o) => o.value === btn.dataset.qcCat)) fCat.value = btn.dataset.qcCat;
            if ([...fTipo.options].some((o) => o.value === btn.dataset.qcTipo)) fTipo.value = btn.dataset.qcTipo;
            document.getElementById("f-importe").focus();
          });
        });
      } else {
        chipsBox.hidden = true;
      }
    }

    resetAiDropzone();
    const aiAllowed = canUseAi();
    if (aiDropzone) aiDropzone.hidden = !aiAllowed;
    modal.hidden = false;
    setTimeout(() => document.getElementById("f-importe").focus(), 40);
  };
  const closeModal = () => (modal.hidden = true);

  // AI settings (stored ONLY locally in browser, never exported)
  const getAiCfg = () => {
    try {
      return JSON.parse(localStorage.getItem(AI_KEY) || "null");
    } catch (_) {
      return null;
    }
  };
  const refreshAiStatus = () => {
    const cfg = getAiCfg();
    const chip = document.getElementById("ai-status-chip");
    const prov = document.getElementById("ai-provider");
    const keyInput = document.getElementById("ai-key");
    if (cfg && cfg.key) {
      chip.textContent = cfg.provider === "anthropic" ? "Claude listo (local)" : "Gemini listo (local)";
      chip.className = "chip";
      prov.value = cfg.provider;
      keyInput.value = cfg.key;
    } else if (window.SYNAUX_SB && window.SYNAUX_SB.isSignedIn()) {
      chip.textContent = "Activo en servidor (sin clave local)";
      chip.className = "chip";
      keyInput.value = "";
    } else {
      chip.textContent = "Sin configurar";
      chip.className = "chip neutral";
      keyInput.value = "";
    }
    const aiOn = canUseAi();
    const btnAiCmd = document.getElementById("btn-ai-cmd");
    if (btnAiCmd) btnAiCmd.hidden = !aiOn;
    const btnBatchMov = document.getElementById("btn-batch-mov");
    if (btnBatchMov) btnBatchMov.hidden = !aiOn;
  };
  document.getElementById("btn-save-ai").addEventListener("click", () => {
    const provider = document.getElementById("ai-provider").value;
    const key = document.getElementById("ai-key").value.trim();
    if (!key) {
      showToast("Pegá una API Key válida");
      return;
    }
    localStorage.setItem(AI_KEY, JSON.stringify({ provider, key }));
    refreshAiStatus();
    showToast("Clave guardada solo en este navegador");
  });
  document.getElementById("btn-clear-ai").addEventListener("click", () => {
    localStorage.removeItem(AI_KEY);
    refreshAiStatus();
    showToast("Clave eliminada");
  });
  refreshAiStatus();

  // Receipt / Screenshot AI extraction
  const buildReceiptPrompt = () =>
    `Analizá este comprobante o captura bancaria/billetera de Argentina. ` +
    `Respondé ÚNICAMENTE con un objeto JSON válido (sin markdown ni texto extra) con estas claves exactas:\n` +
    `{\n` +
    `  "fecha": "YYYY-MM-DD" (si no es visible, null),\n` +
    `  "hora": "HH:MM" (si no es visible, null),\n` +
    `  "tipo": uno de [${state.catalogos.tipos.map((t) => `"${t}"`).join(", ")}],\n` +
    `  "categoria": uno de [${state.catalogos.categorias.map((c) => `"${c}"`).join(", ")}],\n` +
    `  "subcategoria": "comercio o rubro corto",\n` +
    `  "detalle": "descripción breve incluyendo hora y nro de operación si se ven",\n` +
    `  "cuenta": uno de [${state.catalogos.cuentas.map((c) => `"${c}"`).join(", ")}],\n` +
    `  "importe": numero decimal positivo (ej: 12500.50)\n` +
    `}`;

  const analyzeReceiptFile = async (file) => {
    const cfg = getAiCfg();
    if (!canUseAi()) {
      showToast("Iniciá sesión o configurá tu API Key en Datos → Lector de capturas");
      return;
    }
    aiDropContent.hidden = true;
    aiPreview.hidden = false;
    aiPreviewStatus.innerHTML = `<span class="sy-loader"><span class="sy-spinner"></span><span>Analizando imagen con ${cfg && cfg.key && cfg.provider === "anthropic" ? "Claude" : "Gemini"}... esperá unos segundos</span></span>`;

    try {
      const { dataUrl, mimeType, base64 } = await compressImageToDataUrl(file);
      aiPreviewImg.src = dataUrl;

      let rawText = "";
      if (cfg && cfg.key && cfg.provider === "anthropic") {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": cfg.key,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({
            model: "claude-sonnet-5-5",
            max_tokens: 400,
            messages: [
              {
                role: "user",
                content: [
                  { type: "image", source: { type: "base64", media_type: mimeType, data: base64 } },
                  { type: "text", text: buildReceiptPrompt() },
                ],
              },
            ],
          }),
        });
        if (!res.ok) throw new Error(await formatAiHttpError(res, cfg.provider));
        const data = await res.json();
        rawText = data.content?.map((c) => c.text || "").join("") || "";
      } else {
        const parts = [
          { text: buildReceiptPrompt() },
          { inline_data: { mime_type: mimeType, data: base64 } },
        ];
        rawText = await callGeminiOrProxy(parts, cfg);
      }

        const match = rawText.match(/\{[\s\S]*\}/);
        if (!match) throw new Error("Sin JSON válido en la respuesta");
        const parsed = JSON.parse(match[0]);

        if (parsed.fecha) document.getElementById("f-fecha").value = parsed.fecha;
        if (parsed.tipo && state.catalogos.tipos.includes(parsed.tipo)) {
          document.getElementById("f-tipo").value = parsed.tipo;
        }
        if (parsed.categoria && state.catalogos.categorias.includes(parsed.categoria)) {
          document.getElementById("f-categoria").value = parsed.categoria;
        }
        if (parsed.subcategoria) document.getElementById("f-subcat").value = parsed.subcategoria;
        if (parsed.detalle) {
          document.getElementById("f-detalle").value =
            parsed.hora && !parsed.detalle.includes(parsed.hora)
              ? `${parsed.detalle} (${parsed.hora})`
              : parsed.detalle;
        } else if (parsed.hora) {
          document.getElementById("f-detalle").value = `Hora: ${parsed.hora}`;
        }
        if (parsed.cuenta) {
          const normCt = normalizeCuentaAlias(parsed.cuenta);
          if (normCt !== "Por confirmar") document.getElementById("f-cuenta").value = normCt;
        }
        if (parsed.importe != null && !Number.isNaN(Number(parsed.importe))) {
          document.getElementById("f-importe").value = Number(parsed.importe).toFixed(2);
        }
        document.getElementById("f-estado").value = "Confirmado";

        aiPreviewStatus.textContent = "Listo · revisá los datos y guardá";
        showToast("Comprobante leído con IA");
      } catch (err) {
        aiPreviewStatus.textContent = err.message || "Error al leer la imagen.";
        showToast(err.message || "No se pudo leer la captura");
      }
  };

  aiDropzone.addEventListener("click", () => aiFileInput.click());
  aiFileInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) analyzeReceiptFile(file);
  });
  aiDropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    aiDropzone.classList.add("drag");
  });
  aiDropzone.addEventListener("dragleave", () => aiDropzone.classList.remove("drag"));
  aiDropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    aiDropzone.classList.remove("drag");
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith("image/")) analyzeReceiptFile(file);
  });
  document.addEventListener("paste", (e) => {
    if (modal.hidden) return;
    const item = [...(e.clipboardData?.items || [])].find((it) => it.type.startsWith("image/"));
    if (item) {
      const file = item.getAsFile();
      if (file) analyzeReceiptFile(file);
    }
  });

  document.getElementById("btn-new-mov").addEventListener("click", () => openModal("egreso"));
  const btnNewIngreso = document.getElementById("btn-new-ingreso");
  if (btnNewIngreso) btnNewIngreso.addEventListener("click", () => openModal("ingreso"));
  const btnQuickTc = document.getElementById("btn-quick-tc");
  if (btnQuickTc) btnQuickTc.addEventListener("click", () => {
    const dd = document.getElementById("action-dropdown");
    if (dd) dd.hidden = true;
    openTcModal();
  });
  document.getElementById("modal-close").addEventListener("click", closeModal);
  document.getElementById("btn-cancel-mov").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  document.getElementById("form-mov").addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    clearFormErrors(form);
    const fechaEl = document.getElementById("f-fecha");
    const subEl = document.getElementById("f-subcat");
    const impEl = document.getElementById("f-importe");
    const fecha = fechaEl.value;
    const subcat = subEl.value.trim();
    const importe = parseFloat(impEl.value);
    let bad = false;
    if (!fecha) { setFieldError(fechaEl, "Seleccioná una fecha."); bad = true; }
    if (!subcat) { setFieldError(subEl, "Ingresá el comercio o subcategoría."); bad = true; }
    if (!impEl.value.trim() || Number.isNaN(importe) || importe <= 0) {
      setFieldError(impEl, "Ingresá un importe mayor a 0.");
      bad = true;
    }
    if (bad) return focusFirstError(form);

    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;
    const snap = clone(state);
    const updateBal = document.getElementById("f-update-bal")?.checked !== false;

    if (editingMov) {
      const m = editingMov;
      const oldTipo = m.tipo;
      const oldCuenta = m.cuenta;
      const oldImporte = Number(m.importe || 0);

      m.fecha = fecha;
      m.fechaDisplay = isoToDisplay(fecha);
      m.mes = isoToMes(fecha);
      m.tipo = document.getElementById("f-tipo").value;
      m.categoria = document.getElementById("f-categoria").value;
      m.subcategoria = subcat;
      m.detalle = document.getElementById("f-detalle").value.trim();
      m.cuenta = document.getElementById("f-cuenta").value;
      m.importe = importe;
      m.estado = document.getElementById("f-estado").value;
      lastEditedId = m.id;

      // Ajustar saldos: revertir efecto anterior y aplicar el nuevo
      const touched = new Set();
      if (updateBal) {
        if (oldTipo !== "Transferencia") {
          const oldIdx = state.cuentas.findIndex((c) => c.nombre === oldCuenta);
          if (oldIdx >= 0) {
            const revDelta = oldTipo === "Egreso" ? oldImporte : -oldImporte;
            state.cuentas[oldIdx].saldo = Math.round((Number(state.cuentas[oldIdx].saldo || 0) + revDelta) * 100) / 100;
            touched.add(oldIdx);
          }
        }
        if (m.tipo !== "Transferencia") {
          const newIdx = state.cuentas.findIndex((c) => c.nombre === m.cuenta);
          if (newIdx >= 0) {
            const newDelta = m.tipo === "Egreso" ? -importe : importe;
            state.cuentas[newIdx].saldo = Math.round((Number(state.cuentas[newIdx].saldo || 0) + newDelta) * 100) / 100;
            touched.add(newIdx);
          }
        }
      }

      editingMov = null;
      saveState();
      closeModal();
      if (submitBtn) submitBtn.disabled = false;
      renderAll();
      showToast(`Movimiento actualizado: ${subcat}`, snap);
      pushToSheets("updateMovimiento", { sbId: m.sbId, data: m });
      for (const idx of touched) {
        pushToSheets("updateCuenta", { index: idx, saldo: state.cuentas[idx].saldo });
      }
      return;
    }

    const newEntry = {
      id: `u${Date.now()}`,
      fecha,
      fechaDisplay: isoToDisplay(fecha),
      mes: isoToMes(fecha),
      tipo: document.getElementById("f-tipo").value,
      categoria: document.getElementById("f-categoria").value,
      subcategoria: subcat,
      detalle: document.getElementById("f-detalle").value.trim(),
      cuenta: document.getElementById("f-cuenta").value,
      importe,
      estado: document.getElementById("f-estado").value,
      createdAt: new Date().toISOString(),
      custom: true,
    };
    state.movimientos.push(newEntry);
    lastEditedId = newEntry.id;
    try { localStorage.setItem(LAST_CUENTA_KEY, newEntry.cuenta); } catch (_) {}

    // Actualizar saldo de la cuenta elegida automáticamente (Egreso resta, Ingreso/Reintegro suma)
    let updatedCtIdx = -1;
    let updatedCtSaldo = 0;
    if (updateBal && newEntry.tipo !== "Transferencia") {
      updatedCtIdx = state.cuentas.findIndex((c) => c.nombre === newEntry.cuenta);
      if (updatedCtIdx >= 0) {
        const delta = newEntry.tipo === "Egreso" ? -importe : importe;
        state.cuentas[updatedCtIdx].saldo = Math.round((Number(state.cuentas[updatedCtIdx].saldo || 0) + delta) * 100) / 100;
        updatedCtSaldo = state.cuentas[updatedCtIdx].saldo;
      }
    }

    saveState();
    closeModal();
    if (submitBtn) submitBtn.disabled = false;
    renderAll();
    showToast(
      updatedCtIdx >= 0
        ? `Movimiento registrado · ${newEntry.cuenta}: ${fmtARS(updatedCtSaldo)}`
        : "Movimiento registrado",
      snap
    );
    pushToSheets("addMovimiento", { data: newEntry });
    if (updatedCtIdx >= 0) {
      pushToSheets("updateCuenta", { index: updatedCtIdx, saldo: updatedCtSaldo });
    }
  });

  // Export / Import / Reset
  const download = (name, content, mime) => {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  document.getElementById("btn-export-json").addEventListener("click", () => {
    download("finanzas-richard-backup.json", JSON.stringify(state, null, 2), "application/json");
    showToast("Respaldo JSON descargado");
  });

  document.getElementById("input-import-json").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed.cuentas || !parsed.movimientos || !parsed.compromisos || !parsed.deudas) {
          showToast("El archivo JSON no tiene el formato válido");
          return;
        }
        const snap = clone(state);
        state = parsed;
        saveState();
        populateFilters();
        renderAll();
        refreshAiStatus();
        showToast("Respaldo importado", snap);
      } catch (_) {
        showToast("Error al leer el archivo JSON");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  document.getElementById("btn-export-csv").addEventListener("click", () => {
    const header = ["Fecha", "Mes", "Tipo", "Categoría", "Subcategoría", "Detalle", "Cuenta", "Importe", "Estado"];
    const rows = state.movimientos.map((m) =>
      [m.fechaDisplay, m.mes, m.tipo, m.categoria, m.subcategoria, m.detalle, m.cuenta, m.importe.toFixed(2), m.estado]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
        .join(",")
    );
    download("movimientos-richard.csv", [header.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
    showToast("CSV exportado");
  });

  const btnReset = document.getElementById("btn-reset");
  if (btnReset) btnReset.addEventListener("click", () => {
    openConfirmModal(
      "Restaurar corte 19/12/2026",
      "Se restaurarán los datos originales y se perderán los cambios guardados solo en este navegador.",
      () => {
        const snap = clone(state);
        localStorage.removeItem(STORAGE_KEY);
        state = clone(window.FINANZAS_BASELINE);
        renderAll();
        showToast("Datos restaurados al 19/12/2026", snap);
      }
    );
  });

  // Friendly Spanish error messages for AI calls
  const friendlyAiError = (msg) => {
    const s = String(msg || "");
    if (s.includes("401") || s.includes("403")) return "API Key inválida o sin permisos. Revisala en Datos.";
    if (s.includes("429")) return "Se alcanzó el límite gratuito temporal. Probá en 1 minuto.";
    if (s.includes("Failed to fetch")) return "Sin conexión o el navegador bloqueó la petición.";
    return s;
  };

  // Text AI Assistant (#modal-ai-cmd)
  const modalAiCmd = document.getElementById("modal-ai-cmd");
  const aiCmdInput = document.getElementById("aicmd-input");
  const aiCmdPreview = document.getElementById("aicmd-preview");
  const aiCmdPreviewText = document.getElementById("aicmd-preview-text");
  const aiCmdRun = document.getElementById("aicmd-run");
  let pendingAiAction = null;

  const openAiCmdModal = () => {
    pendingAiAction = null;
    aiCmdInput.value = "";
    aiCmdPreview.hidden = true;
    aiCmdRun.disabled = false;
    aiCmdRun.textContent = "Analizar pedido";
    modalAiCmd.hidden = false;
    setTimeout(() => aiCmdInput.focus(), 30);
  };
  const closeAiCmd = () => (modalAiCmd.hidden = true);

  document.getElementById("btn-ai-cmd").addEventListener("click", openAiCmdModal);
  document.getElementById("aicmd-close").addEventListener("click", closeAiCmd);
  const aicmdCancel = document.getElementById("aicmd-cancel");
  if (aicmdCancel) aicmdCancel.addEventListener("click", closeAiCmd);
  document.getElementById("aicmd-discard").addEventListener("click", () => {
    pendingAiAction = null;
    aiCmdPreview.hidden = true;
  });
  modalAiCmd.addEventListener("click", (e) => {
    if (e.target === modalAiCmd) closeAiCmd();
  });
  modalAiCmd.querySelectorAll("[data-ai-ex]").forEach((btn) => {
    btn.addEventListener("click", () => {
      aiCmdInput.value = btn.dataset.aiEx;
      aiCmdInput.focus();
    });
  });

  document.getElementById("form-ai-cmd").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    clearFormErrors(form);
    const text = aiCmdInput.value.trim();
    if (text.length < 4) {
      setFieldError(aiCmdInput, "Escribí un pedido más claro (mínimo 4 caracteres).");
      return focusFirstError(form);
    }
    const cfg = getAiCfg();
    if (!canUseAi()) {
      setFieldError(aiCmdInput, "Iniciá sesión o configurá tu API Key en Datos → Lector de capturas con IA.");
      return focusFirstError(form);
    }

    aiCmdRun.disabled = true;
    aiCmdRun.textContent = "Analizando...";
    aiCmdPreview.hidden = true;

    const compBrief = state.compromisos
      .slice(0, 35)
      .map((c, idx) => `${idx}: ${c.acreedor} | ${c.concepto} | ${c.mes} | ${c.importe} | ${c.estado}`)
      .join("\n");
    const deudaBrief = state.deudas
      .map((d, idx) => `${idx}: ${d.acreedor} | ${d.concepto} | ${d.saldo}`)
      .join("\n");

    const prompt =
      `Sos un asistente financiero personal en Argentina. Traducí el pedido del usuario a UNA sola acción JSON válida (sin markdown):\n` +
      `Acciones soportadas:\n` +
      `1) {"action":"addMovimiento","resumen":"...","fecha":"YYYY-MM-DD","tipo":"Ingreso"|"Egreso"|"Reintegro","categoria":uno de [${state.catalogos.categorias.map((c) => `"${c}"`).join(", ")}],"subcategoria":"...","detalle":"...","cuenta":uno de [${state.catalogos.cuentas.map((c) => `"${c}"`).join(", ")}],"importe":123.45}\n` +
      `2) {"action":"transferir","resumen":"...","origen":"nombre cuenta","destino":"nombre cuenta","importe":123.45}\n` +
      `3) {"action":"updateCompromiso","resumen":"...","index":numero,"importe":123.45,"estado":"Pagado"|"Pendiente"|"Programado"|"Vencido"|"Por confirmar"}\n` +
      `4) {"action":"updateDeuda","resumen":"...","index":numero,"saldo":123.45}\n\n` +
      `Cuentas disponibles: ${state.cuentas.map((c) => `${c.nombre} (${c.saldo})`).join(", ")}\n` +
      `Compromisos (index):\n${compBrief}\n` +
      `Deudas (index):\n${deudaBrief}\n\n` +
      `Fecha de referencia (hoy): ${localTodayIso()}.\n` +
      `Pedido: "${text}"`;

    try {
      let rawText = "";
      if (cfg && cfg.key && cfg.provider === "anthropic") {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": cfg.key,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({
            model: "claude-sonnet-5-5",
            max_tokens: 350,
            messages: [{ role: "user", content: prompt }],
          }),
        });
        if (!res.ok) throw new Error(await formatAiHttpError(res, cfg.provider));
        const data = await res.json();
        rawText = data.content?.map((c) => c.text || "").join("") || "";
      } else {
        rawText = await callGeminiOrProxy([{ text: prompt }], cfg);
      }

      const match = rawText.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("No se entendió el pedido, probá ser más específico.");
      pendingAiAction = JSON.parse(match[0]);
      aiCmdPreviewText.textContent = pendingAiAction.resumen || JSON.stringify(pendingAiAction);
      aiCmdPreview.hidden = false;
    } catch (err) {
      const msg = err.message || "No se pudo analizar el pedido.";
      setFieldError(aiCmdInput, msg);
      showToast(msg);
    } finally {
      aiCmdRun.disabled = false;
      aiCmdRun.textContent = "Analizar pedido";
    }
  });

  document.getElementById("aicmd-apply").addEventListener("click", async () => {
    const a = pendingAiAction;
    if (!a) return;
    const snap = clone(state);

    if (a.action === "addMovimiento") {
      const entry = {
        id: `ai${Date.now()}`,
        fecha: a.fecha || localTodayIso(),
        fechaDisplay: isoToDisplay(a.fecha || localTodayIso()),
        mes: isoToMes(a.fecha || localTodayIso()),
        tipo: a.tipo || "Egreso",
        categoria: state.catalogos.categorias.includes(a.categoria) ? a.categoria : "Otros Gastos",
        subcategoria: String(a.subcategoria || "Movimiento"),
        detalle: String(a.detalle || ""),
        cuenta: normalizeCuentaAlias(a.cuenta),
        importe: Number(a.importe || 0),
        estado: "Confirmado",
        createdAt: new Date().toISOString(),
        custom: true,
      };
      state.movimientos.push(entry);
      // Actualizar saldo de cuenta automáticamente desde Asistente IA
      let aiCtIdx = -1;
      let aiCtSaldo = 0;
      if (entry.tipo !== "Transferencia" && entry.importe > 0) {
        aiCtIdx = state.cuentas.findIndex((c) => c.nombre === entry.cuenta);
        if (aiCtIdx >= 0) {
          const delta = entry.tipo === "Egreso" ? -entry.importe : entry.importe;
          state.cuentas[aiCtIdx].saldo = Math.round((Number(state.cuentas[aiCtIdx].saldo || 0) + delta) * 100) / 100;
          aiCtSaldo = state.cuentas[aiCtIdx].saldo;
        }
      }
      saveState();
      renderAll();
      closeAiCmd();
      showToast(
        aiCtIdx >= 0
          ? `Registrado: ${entry.subcategoria} · ${entry.cuenta}: ${fmtARS(aiCtSaldo)}`
          : `Registrado: ${entry.subcategoria}`,
        snap
      );
      await pushToSheets("addMovimiento", { data: entry });
      if (aiCtIdx >= 0) {
        await pushToSheets("updateCuenta", { index: aiCtIdx, saldo: aiCtSaldo });
      }
    } else if (a.action === "transferir") {
      const iOri = state.cuentas.findIndex((c) => c.nombre.toLowerCase() === String(a.origen || "").toLowerCase());
      const iDes = state.cuentas.findIndex((c) => c.nombre.toLowerCase() === String(a.destino || "").toLowerCase());
      const amt = Number(a.importe || 0);
      if (iOri < 0 || iDes < 0 || iOri === iDes || amt <= 0 || amt > state.cuentas[iOri].saldo + 0.001) {
        showToast("Transferencia inválida o saldo insuficiente");
        return;
      }
      const src = state.cuentas[iOri];
      const dst = state.cuentas[iDes];
      src.saldo = Math.round((src.saldo - amt) * 100) / 100;
      dst.saldo = Math.round((dst.saldo + amt) * 100) / 100;
      const mov = {
        id: `ait${Date.now()}`,
        fecha: localTodayIso(),
        fechaDisplay: isoToDisplay(localTodayIso()),
        mes: isoToMes(localTodayIso()),
        tipo: "Transferencia",
        categoria: "Transferencia propia",
        subcategoria: "Entre cuentas",
        detalle: `${src.nombre} → ${dst.nombre}`,
        cuenta: `${src.nombre} → ${dst.nombre}`,
        importe: amt,
        estado: "Confirmado",
        createdAt: new Date().toISOString(),
        custom: true,
      };
      state.movimientos.push(mov);
      saveState();
      renderAll();
      closeAiCmd();
      showToast(`Transferidos ${fmtARS(amt)} a ${dst.nombre}`, snap);
      await pushToSheets("transferir", { iOri, iDes, importe: amt, newSaldoOri: src.saldo, newSaldoDes: dst.saldo, mov });
    } else if (a.action === "updateCompromiso") {
      const item = state.compromisos[Number(a.index)];
      if (!item) {
        showToast("No se encontró ese compromiso");
        return;
      }
      if (a.importe != null) item.importe = Number(a.importe);
      if (a.estado) item.estado = a.estado;
      saveState();
      renderAll();
      closeAiCmd();
      showToast(`Actualizado: ${item.acreedor}`, snap);
      const rowNum = item.row || Number(String(item.id).replace("c", "")) + 6;
      await pushToSheets("updateCompromiso", { row: rowNum, importe: item.importe, estado: item.estado, sbId: item.sbId });
    } else if (a.action === "updateDeuda") {
      const d = state.deudas[Number(a.index)];
      if (!d) {
        showToast("No se encontró esa deuda");
        return;
      }
      d.saldo = Number(a.saldo);
      saveState();
      renderAll();
      closeAiCmd();
      showToast(`Deuda actualizada: ${d.acreedor}`, snap);
      await pushToSheets("updateDeuda", { row: d.row || Number(a.index) + 2, saldo: d.saldo, sbId: d.sbId });
    }
    pendingAiAction = null;
  });

  // Quick Help modal (?)
  const modalHelp = document.getElementById("modal-help");
  const openHelp = () => (modalHelp.hidden = false);
  const closeHelp = () => (modalHelp.hidden = true);
  document.getElementById("btn-help").addEventListener("click", openHelp);
  document.getElementById("help-close").addEventListener("click", closeHelp);
  document.getElementById("help-ok").addEventListener("click", closeHelp);
  modalHelp.addEventListener("click", (e) => {
    if (e.target === modalHelp) closeHelp();
  });

  // Google Sheets Sync (via Apps Script Web App) + Offline Queue + Auto-sync + Magic Link
  const pushToSheets = async (action, payload = {}) => {
    if (!window.SYNAUX_SB || !window.SYNAUX_SB.isSignedIn()) return;
    const sbPayload = { ...payload };
    if (action === "updateCuenta" && state.cuentas[payload.index]?.sbId) {
      sbPayload.sbId = state.cuentas[payload.index].sbId;
    }
    if (action === "transferir") {
      sbPayload.sbIdOri = state.cuentas[payload.iOri]?.sbId;
      sbPayload.sbIdDes = state.cuentas[payload.iDes]?.sbId;
    }
    if ((action === "toggleCompromiso" || action === "updateCompromiso") && !sbPayload.sbId && activePayComp?.sbId) {
      sbPayload.sbId = activePayComp.sbId;
    }
    if (action === "updateDeuda" && !sbPayload.sbId) {
      const dObj = state.deudas.find((x) => (x.row || 0) === payload.row);
      if (dObj?.sbId) sbPayload.sbId = dObj.sbId;
    }
    const sbRes = await window.SYNAUX_SB.pushAction(action, sbPayload);
    if (sbRes && typeof sbRes === "object" && sbRes.id && payload.data) {
      payload.data.sbId = sbRes.id;
      payload.data.id = sbRes.id;
      saveState();
    }
  };

  // Auto-sync when returning to tab or unlocking phone (from Supabase, throttled 15s)
  let lastSbSyncTs = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && window.SYNAUX_SB && window.SYNAUX_SB.isSignedIn()) {
      if (Date.now() - lastSbSyncTs > 15000) {
        lastSbSyncTs = Date.now();
        window.SYNAUX_ON_SB_LOGIN(true);
      }
    }
  });
  window.addEventListener("online", async () => {
    if (window.SYNAUX_SB && window.SYNAUX_SB.isSignedIn()) {
      if (window.SYNAUX_SB.flushQueue) {
        const sent = await window.SYNAUX_SB.flushQueue();
        if (sent > 0) showToast(`Sincronizados ${sent} cambio(s) pendiente(s)`);
      }
      window.SYNAUX_ON_SB_LOGIN(true);
    }
  });

  // Password reveal eye toggles
  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.togglePw);
      if (!input) return;
      input.type = input.type === "password" ? "text" : "password";
    });
  });

  // Paritarias PBA (Ley 10.430) — tarjeta opcional en Dashboard con caché de 12 hs
  const PAR_ENABLED_KEY = "synaux_paritarias_enabled";
  const PAR_CACHE_KEY = "synaux_paritarias_cache";
  const PAR_TTL_MS = 12 * 60 * 60 * 1000;
  const parCard = document.getElementById("paritarias-card");
  const parToggle = document.getElementById("toggle-paritarias");
  const parRefreshBtn = document.getElementById("btn-refresh-paritarias");

  const isParEnabled = () => {
    try { return localStorage.getItem(PAR_ENABLED_KEY) === "1"; } catch (_) { return false; }
  };

  const renderParitariasData = (d) => {
    if (!d) return;
    const estEl = document.getElementById("paritarias-estado");
    const updEl = document.getElementById("paritarias-updated");
    const pctEl = document.getElementById("par-pct");
    const impEl = document.getElementById("par-imp");
    const estBox = document.getElementById("par-est");
    const resEl = document.getElementById("par-resumen");
    const fEl = document.getElementById("par-fuentes");
    if (estEl) {
      estEl.textContent = d.estado || "Sin oferta";
      estEl.className = "pill " + (/acuerdo|cerrado/i.test(d.estado) ? "ok" : /oferta/i.test(d.estado) ? "info" : "warn");
    }
    if (pctEl) pctEl.textContent = d.porcentaje || "—";
    if (impEl) impEl.textContent = d.impacto || "—";
    if (estBox) estBox.textContent = d.estado || "—";
    if (resEl) resEl.textContent = d.resumen || "";
    if (updEl && d.checkedAt) {
      const dt = new Date(d.checkedAt);
      updEl.textContent = `Actualizado: ${dt.toLocaleDateString("es-AR")} ${dt.toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}`;
    }
    if (fEl) {
      const list = Array.isArray(d.fuentes) ? d.fuentes : [];
      fEl.innerHTML = list
        .filter((f) => f && f.url)
        .map((f) => `<a class="chip neutral" href="${escapeHtml(f.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">${escapeHtml(f.titulo || "Fuente")} ↗</a>`)
        .join("");
    }
  };

  const loadParitarias = async (force = false) => {
    if (!parCard || !isParEnabled()) {
      if (parCard) parCard.hidden = true;
      return;
    }
    parCard.hidden = false;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(PAR_CACHE_KEY) || "null"); } catch (_) {}
    if (cached && !force && cached.checkedAt && Date.now() - new Date(cached.checkedAt).getTime() < PAR_TTL_MS) {
      renderParitariasData(cached);
      return;
    }
    if (cached) renderParitariasData(cached);
    const jwt = window.SYNAUX_SB && window.SYNAUX_SB.getAccessToken ? await window.SYNAUX_SB.getAccessToken() : "";
    if (!jwt) return;
    if (parRefreshBtn) { parRefreshBtn.disabled = true; parRefreshBtn.textContent = "Buscando..."; }
    try {
      const res = await fetch("/api/paritarias", {
        method: "GET",
        headers: { Authorization: `Bearer ${jwt}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error (${res.status})`);
      try { localStorage.setItem(PAR_CACHE_KEY, JSON.stringify(data)); } catch (_) {}
      renderParitariasData(data);
    } catch (err) {
      if (!cached) {
        const resEl = document.getElementById("par-resumen");
        if (resEl) resEl.textContent = err.message || "No se pudo consultar paritarias.";
      }
    } finally {
      if (parRefreshBtn) { parRefreshBtn.disabled = false; parRefreshBtn.textContent = "Actualizar"; }
    }
  };

  if (parToggle) {
    parToggle.checked = isParEnabled();
    parToggle.addEventListener("change", () => {
      try { localStorage.setItem(PAR_ENABLED_KEY, parToggle.checked ? "1" : "0"); } catch (_) {}
      loadParitarias(false);
    });
  }
  if (parRefreshBtn) {
    parRefreshBtn.addEventListener("click", () => loadParitarias(true));
  }
  setTimeout(() => loadParitarias(false), 1200);

  // Mobile hardware Back / swipe-back navigation (History API)
  const getOpenModals = () => [...document.querySelectorAll(".modal-backdrop")].filter((el) => !el.hidden);
  let pushedModalDepth = 0;
  let ignorePop = false;

  const initMobileBackNav = () => {
    if (!history.state) history.replaceState({ synaux: "root" }, "");

    // Automatically push/pop history whenever ANY modal/drawer opens or closes
    const obs = new MutationObserver((mutations) => {
      if (ignorePop) return;
      for (const m of mutations) {
        if (m.type !== "attributes" || m.attributeName !== "hidden") continue;
        const el = m.target;
        if (!el.hidden) {
          history.pushState({ synaux: "modal", id: el.id }, "");
          pushedModalDepth++;
        } else if (pushedModalDepth > 0 && history.state && history.state.synaux === "modal" && history.state.id === el.id) {
          pushedModalDepth--;
          ignorePop = true;
          history.back();
          setTimeout(() => { ignorePop = false; }, 50);
        }
      }
    });
    document.querySelectorAll(".modal-backdrop").forEach((el) => {
      obs.observe(el, { attributes: true, attributeFilter: ["hidden"] });
    });

    window.addEventListener("popstate", (e) => {
      if (ignorePop) return;
      // 1. Close action dropdown or mobile sidebar first
      const dd = document.getElementById("action-dropdown");
      if (dd && !dd.hidden) {
        dd.hidden = true;
        return;
      }
      const sb = document.getElementById("sidebar");
      if (sb && sb.classList.contains("open")) {
        sb.classList.remove("open");
        return;
      }
      // 2. Close topmost open modal/drawer
      const open = getOpenModals();
      if (open.length > 0) {
        ignorePop = true;
        open[open.length - 1].hidden = true;
        pushedModalDepth = Math.max(0, pushedModalDepth - 1);
        setTimeout(() => { ignorePop = false; }, 50);
        return;
      }
      // 3. Navigate back to previous view or Dashboard
      const st = e.state;
      if (st && st.synaux === "view" && st.view) {
        switchView(st.view, true);
      } else {
        const activeView = document.querySelector(".view.active");
        if (activeView && activeView.id !== "view-dashboard") {
          switchView("dashboard", true);
        }
      }
    });
  };

  // Expose hooks for Supabase multi-user auth & sync
  window.SYNAUX_GET_STATE = () => state;
  window.SYNAUX_ON_SB_LOGOUT = () => {
    state = clone(window.FINANZAS_BASELINE);
    populateFilters();
    renderAll();
  };
  window.SYNAUX_ON_SB_LOGIN = async (silent = false) => {
    if (!window.SYNAUX_SB || !window.SYNAUX_SB.isSignedIn()) return;
    try {
      const sbData = await window.SYNAUX_SB.pullAll();
      if (!sbData) return;
      if (!sbData.isEmpty) {
        state.cuentas = sbData.cuentas;
        sbData.cuentas.forEach((ct) => {
          if (ct.nombre && !state.catalogos.cuentas.includes(ct.nombre)) {
            state.catalogos.cuentas.splice(Math.max(0, state.catalogos.cuentas.length - 1), 0, ct.nombre);
          }
        });
        state.movimientos = sbData.movimientos;
        state.compromisos = sbData.compromisos;
        state.deudas = sbData.deudas;
        state.bitcoin = sbData.bitcoin;
        state.inversiones = sbData.inversiones || [];
        state.tarjetasConsumos = sbData.tarjetasConsumos || [];
        if (sbData.settings) {
          state.meta.sueldoReferencia = Number(sbData.settings.sueldo_referencia || state.meta.sueldoReferencia);
          state.meta.diferenciaHistorica = Number(sbData.settings.diferencia_historica || 0);
          if (sbData.settings.corte) state.meta.corte = sbData.settings.corte;
          if (sbData.settings.presupuestos && typeof sbData.settings.presupuestos === "object") {
            try { localStorage.setItem(BUDGET_KEY, JSON.stringify(sbData.settings.presupuestos)); } catch (_) {}
          }
        }
        saveState();
        populateFilters();
        renderAll();
        refreshAiStatus();
        if (!silent) showToast("Datos cargados desde Supabase");
      } else {
        // Brand-new user gets clean empty workspace (Richard can click "Subir mis datos actuales" in Datos)
        state.cuentas = sbData.cuentas;
        sbData.cuentas.forEach((ct) => {
          if (ct.nombre && !state.catalogos.cuentas.includes(ct.nombre)) {
            state.catalogos.cuentas.splice(Math.max(0, state.catalogos.cuentas.length - 1), 0, ct.nombre);
          }
        });
        state.movimientos = [];
        state.compromisos = [];
        state.deudas = [];
        state.bitcoin = { historial: [] };
        state.inversiones = [];
        state.tarjetasConsumos = [];
        state.alertas = [];
        saveState();
        populateFilters();
        renderAll();
        refreshAiStatus();
        showToast("Cuenta lista · empezá cargando tus datos");
      }
    } catch (err) {
      showToast(`Error Supabase: ${err.message}`);
    }
  };

  // Limpiar configuración vieja de Google Sheets para que nunca pise los datos de Supabase
  if (window.SYNAUX_SB && window.SYNAUX_SB.enabled) {
    try {
      localStorage.removeItem(SYNC_KEY);
      localStorage.removeItem(QUEUE_KEY);
      localStorage.removeItem(LAST_SYNC_KEY);
    } catch (_) {}
  }

  initMobileBackNav();

  populateFilters();
  renderAll();
  fetchBtcArsRate();
  if (window.SYNAUX_SB && window.SYNAUX_SB.enabled) {
    window.SYNAUX_SB.initAuthUI();
  }
})();
