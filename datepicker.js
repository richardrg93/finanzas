// Synaux Finanzas — Componente reutilizable de calendario (dd/mm/aaaa)
// Reemplaza los datepickers nativos manteniendo el <input type="date"> sincronizado en YYYY-MM-DD.
(() => {
  "use strict";

  const MONTHS = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
  ];
  const DAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"];

  const pad = (n) => String(n).padStart(2, "0");
  const toIso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const isoToDmy = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
  };
  const parseIso = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return null;
    return { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) };
  };
  const todayIso = () => {
    const d = new Date();
    return toIso(d.getFullYear(), d.getMonth(), d.getDate());
  };

  // Single shared popover for the entire app
  const pop = document.createElement("div");
  pop.className = "sy-dp-pop";
  pop.hidden = true;
  document.body.appendChild(pop);

  let activeInput = null;
  let activeDisplay = null;
  let viewYear = new Date().getFullYear();
  let viewMonth = new Date().getMonth();

  const close = () => {
    pop.hidden = true;
    activeInput = null;
    activeDisplay = null;
  };

  const renderPop = () => {
    const sel = activeInput ? parseIso(activeInput.value) : null;
    const tod = parseIso(todayIso());
    const firstDow = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7; // Mon=0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevDays = new Date(viewYear, viewMonth, 0).getDate();

    let cells = "";
    for (let i = firstDow - 1; i >= 0; i--) {
      cells += `<button type="button" class="sy-dp-day out" data-dp-iso="${toIso(viewMonth === 0 ? viewYear - 1 : viewYear, viewMonth === 0 ? 11 : viewMonth - 1, prevDays - i)}">${prevDays - i}</button>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIso(viewYear, viewMonth, d);
      const isSel = sel && sel.y === viewYear && sel.m === viewMonth && sel.d === d;
      const isTod = tod && tod.y === viewYear && tod.m === viewMonth && tod.d === d;
      cells += `<button type="button" class="sy-dp-day${isSel ? " sel" : ""}${isTod ? " tod" : ""}" data-dp-iso="${iso}">${d}</button>`;
    }
    const totalShown = firstDow + daysInMonth;
    const rem = totalShown % 7 === 0 ? 0 : 7 - (totalShown % 7);
    for (let d = 1; d <= rem; d++) {
      cells += `<button type="button" class="sy-dp-day out" data-dp-iso="${toIso(viewMonth === 11 ? viewYear + 1 : viewYear, viewMonth === 11 ? 0 : viewMonth + 1, d)}">${d}</button>`;
    }

    pop.innerHTML = `
      <div class="sy-dp-head">
        <button type="button" class="sy-dp-nav" data-dp-nav="-1" aria-label="Mes anterior">‹</button>
        <strong>${MONTHS[viewMonth]} ${viewYear}</strong>
        <button type="button" class="sy-dp-nav" data-dp-nav="1" aria-label="Mes siguiente">›</button>
      </div>
      <div class="sy-dp-dow">${DAYS.map((x) => `<span>${x}</span>`).join("")}</div>
      <div class="sy-dp-grid">${cells}</div>
      <div class="sy-dp-foot">
        <button type="button" class="btn-link" data-dp-clear="1">Borrar</button>
        <button type="button" class="btn-link sy-dp-today" data-dp-iso="${todayIso()}">Hoy</button>
      </div>
    `;
  };

  const positionPop = (anchor) => {
    const r = anchor.getBoundingClientRect();
    const popW = 268;
    const popH = 296;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - popW - 8);
    const spaceBelow = window.innerHeight - r.bottom;
    const top = spaceBelow >= popH + 8 ? r.bottom + 6 : Math.max(8, r.top - popH - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  };

  const openFor = (input, display) => {
    activeInput = input;
    activeDisplay = display;
    const cur = parseIso(input.value) || parseIso(todayIso());
    viewYear = cur.y;
    viewMonth = cur.m;
    renderPop();
    pop.hidden = false;
    positionPop(display);
  };

  const setValue = (input, display, iso) => {
    input.value = iso || "";
    display.textContent = iso ? isoToDmy(iso) : "Seleccionar fecha";
    display.classList.toggle("empty", !iso);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };

  pop.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-dp-nav]");
    if (nav) {
      e.stopPropagation();
      const d = new Date(viewYear, viewMonth + Number(nav.dataset.dpNav), 1);
      viewYear = d.getFullYear();
      viewMonth = d.getMonth();
      renderPop();
      return;
    }
    const clearBtn = e.target.closest("[data-dp-clear]");
    if (clearBtn && activeInput && activeDisplay) {
      e.stopPropagation();
      setValue(activeInput, activeDisplay, "");
      close();
      return;
    }
    const dayBtn = e.target.closest("[data-dp-iso]");
    if (dayBtn && activeInput && activeDisplay) {
      e.stopPropagation();
      setValue(activeInput, activeDisplay, dayBtn.dataset.dpIso);
      close();
    }
  });

  document.addEventListener("click", (e) => {
    if (pop.hidden) return;
    if (e.target.closest(".sy-dp-pop") || e.target.closest(".sy-dp-trigger")) return;
    close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !pop.hidden) close();
  });
  window.addEventListener("resize", () => { if (!pop.hidden) close(); });

  const enhance = (input) => {
    if (!input || input.dataset.syDpReady === "1") return;
    input.dataset.syDpReady = "1";
    input.classList.add("sy-dp-native");

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "input sy-dp-trigger";
    const textSpan = document.createElement("span");
    const ico = document.createElement("span");
    ico.className = "sy-dp-ico";
    ico.innerHTML = `<svg class="ico-sm" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
    btn.appendChild(textSpan);
    btn.appendChild(ico);

    input.insertAdjacentElement("afterend", btn);

    const syncLabel = () => {
      textSpan.textContent = input.value ? isoToDmy(input.value) : "Seleccionar fecha";
      btn.classList.toggle("empty", !input.value);
    };
    syncLabel();

    // Sync whenever JS programmatically assigns input.value
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    if (desc && desc.set) {
      Object.defineProperty(input, "value", {
        get() { return desc.get.call(this); },
        set(v) {
          desc.set.call(this, v);
          syncLabel();
        },
      });
    }

    btn.addEventListener("click", () => {
      if (!pop.hidden && activeInput === input) close();
      else openFor(input, textSpan);
    });
  };

  const initAll = () => {
    document.querySelectorAll('input[type="date"]').forEach(enhance);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }

  window.SYNAUX_DATEPICKER = { enhance, initAll, close };
})();
