/**
 * Backend ligero para "Finanzas · Richard" (Google Sheets v2 Limpia)
 * Instalación:
 *  1. En tu Google Sheets v2 → Extensiones → Apps Script.
 *  2. Borrá lo que haya y pegá todo este código.
 *  3. Cambiá SECRET_TOKEN por una clave propia (ej. "richard-2026-fin").
 *  4. Tocá Implementar → Nueva implementación → Tipo: Aplicación web
 *     - Ejecutar como: Yo
 *     - Quién tiene acceso: Cualquier usuario
 *  5. Copiá la URL terminada en /exec y pegala junto con tu SECRET_TOKEN en Datos → Sincronización.
 */

const SECRET_TOKEN = "CAMBIAR_ESTA_CLAVE_POR_LA_TUYA";
const SPREADSHEET_ID = "1gcRZMQ0OBuQk_uJjBCi1sEUfmTz0gFREztQpbMp5ZhA";
const SS = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SPREADSHEET_ID);

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken(token) {
  return String(token || "") === SECRET_TOKEN;
}

function fmtDate(val) {
  if (!val) return "";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val)) {
    return Utilities.formatDate(val, "America/Buenos_Aires", "dd/MM/yyyy");
  }
  return String(val);
}

function fmtMes(val) {
  if (!val) return "Sin mes";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val)) {
    const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    return meses[val.getMonth()] + " " + val.getFullYear();
  }
  return String(val);
}

function toIso(dmy) {
  if (!dmy) return "";
  const p = String(dmy).split("/");
  return p.length === 3 ? `${p[2]}-${p[1].padStart(2, "0")}-${p[0].padStart(2, "0")}` : String(dmy);
}

function parseIsoDate(iso) {
  const p = String(iso || "").split("-");
  if (p.length !== 3) return new Date();
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function readAllState() {
  // 1. Cuentas (Dashboard A8:B13)
  const shDash = SS.getSheetByName("Dashboard");
  const cVals = shDash.getRange("A8:C13").getValues();
  const cuentas = cVals.map((r) => ({
    nombre: String(r[0]),
    saldo: Number(r[1] || 0),
    estado: String(r[2] || "Confirmado"),
    nota: "",
  }));

  // 2. Movimientos
  const shMov = SS.getSheetByName("Movimientos");
  const movLast = shMov.getLastRow();
  const movimientos = [];
  if (movLast >= 2) {
    const mVals = shMov.getRange(2, 1, movLast - 1, 9).getValues();
    mVals.forEach((r, i) => {
      if (!r[0]) return;
      const dStr = fmtDate(r[0]);
      movimientos.push({
        id: "m" + (i + 1),
        row: i + 2,
        fecha: toIso(dStr),
        fechaDisplay: dStr,
        mes: fmtMes(r[1] || r[0]),
        tipo: String(r[2] || ""),
        categoria: String(r[3] || ""),
        subcategoria: String(r[4] || ""),
        detalle: String(r[5] || ""),
        cuenta: String(r[6] || ""),
        importe: Number(r[7] || 0),
        estado: String(r[8] || "Confirmado"),
      });
    });
  }

  // 3. Compromisos (tabla empieza en fila 7)
  const shComp = SS.getSheetByName("Compromisos");
  const compLast = shComp.getLastRow();
  const compromisos = [];
  if (compLast >= 7) {
    const kVals = shComp.getRange(7, 1, compLast - 6, 9).getValues();
    kVals.forEach((r, i) => {
      if (!r[2]) return;
      compromisos.push({
        id: "c" + (i + 1),
        row: i + 7,
        mes: r[0] ? fmtMes(r[0]) : "Sin mes",
        vencimiento: r[1] ? fmtDate(r[1]) : "",
        acreedor: String(r[2] || ""),
        concepto: String(r[3] || ""),
        importe: Number(r[4] || 0),
        estado: String(r[5] || "Pendiente"),
        tipoMonto: String(r[6] || ""),
        bloque: String(r[7] || ""),
        observaciones: String(r[8] || ""),
      });
    });
  }

  // 4. Deudas (dinámico: lee hasta antes de la fila TOTAL)
  const shDeu = SS.getSheetByName("Deudas");
  const deuLast = shDeu.getLastRow();
  const deudas = [];
  if (deuLast >= 2) {
    const dVals = shDeu.getRange(2, 1, deuLast - 1, 11).getValues();
    for (let i = 0; i < dVals.length; i++) {
      const r = dVals[i];
      if (!r[1] || String(r[1]).toUpperCase() === "TOTAL") break;
      deudas.push({
        id: "d" + (i + 1),
        row: i + 2,
        bloque: String(r[0] || ""),
        acreedor: String(r[1] || ""),
        concepto: String(r[2] || ""),
        importeOriginal: r[3] !== "" ? Number(r[3]) : null,
        saldo: Number(r[4] || 0),
        tna: r[6] !== "" ? Number(r[6]) * 100 : null,
        cuota: r[7] !== "" ? Number(r[7]) : null,
        vencimiento: r[8] ? fmtDate(r[8]) : "",
        estado: String(r[9] || ""),
        observaciones: String(r[10] || ""),
      });
    }
  }

  // 5. Bitcoin (crea la pestaña si no existe)
  let shBtc = SS.getSheetByName("Bitcoin");
  const bitcoinHist = [];
  if (shBtc && shBtc.getLastRow() >= 2) {
    const bVals = shBtc.getRange(2, 1, shBtc.getLastRow() - 1, 4).getValues();
    bVals.forEach((r) => {
      if (!r[0]) return;
      let mesStr = String(r[0]);
      if (Object.prototype.toString.call(r[0]) === "[object Date]" && !isNaN(r[0])) {
        mesStr = Utilities.formatDate(r[0], "America/Buenos_Aires", "yyyy-MM");
      }
      bitcoinHist.push({
        mes: mesStr,
        btc: Number(r[1] || 0),
        ars: r[2] !== "" && r[2] != null ? Number(r[2]) : null,
        nota: String(r[3] || ""),
      });
    });
  }

  return { ok: true, cuentas, movimientos, compromisos, deudas, bitcoin: { historial: bitcoinHist } };
}

function getOrCreateBitcoinSheet() {
  let sh = SS.getSheetByName("Bitcoin");
  if (!sh) {
    sh = SS.insertSheet("Bitcoin");
    sh.getRange(1, 1, 1, 4).setValues([["Mes", "BTC", "Ref. ARS", "Nota"]]);
    sh.getRange(1, 1, 1, 4).setFontWeight("bold");
  }
  return sh;
}

function doGet(e) {
  try {
    const token = e && e.parameter ? e.parameter.token : "";
    if (!checkToken(token)) return jsonOut({ ok: false, error: "Token inválido" });
    return jsonOut(readAllState());
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    if (!checkToken(body.token)) return jsonOut({ ok: false, error: "Token inválido" });

    const action = body.action;
    if (action === "addMovimiento") {
      const m = body.data;
      const shMov = SS.getSheetByName("Movimientos");
      const nextRow = shMov.getLastRow() + 1;
      const dt = parseIsoDate(m.fecha);
      shMov.getRange(nextRow, 1).setValue(dt);
      // Columna B tiene ARRAYFORMULA automática
      shMov.getRange(nextRow, 3, 1, 7).setValues([[
        m.tipo, m.categoria, m.subcategoria, m.detalle || "",
        m.cuenta, Number(m.importe), m.estado || "Confirmado",
      ]]);
      return jsonOut({ ok: true, row: nextRow });
    }

    if (action === "toggleCompromiso") {
      const shComp = SS.getSheetByName("Compromisos");
      const row = Number(body.row);
      if (row >= 7) shComp.getRange(row, 6).setValue(body.estado);
      return jsonOut({ ok: true });
    }

    if (action === "updateCompromiso") {
      const shComp = SS.getSheetByName("Compromisos");
      const row = Number(body.row);
      if (row >= 7) {
        if (body.importe != null) shComp.getRange(row, 5).setValue(Number(body.importe));
        if (body.estado) shComp.getRange(row, 6).setValue(String(body.estado));
        if (body.observaciones != null) shComp.getRange(row, 9).setValue(String(body.observaciones));
      }
      return jsonOut({ ok: true });
    }

    if (action === "updateCuenta") {
      const shDash = SS.getSheetByName("Dashboard");
      const idx = Number(body.index); // 0..5 -> filas 8..13
      if (idx >= 0 && idx <= 5) shDash.getRange(8 + idx, 2).setValue(Number(body.saldo));
      return jsonOut({ ok: true });
    }

    if (action === "updateDeuda") {
      const shDeu = SS.getSheetByName("Deudas");
      const row = Number(body.row);
      if (row >= 2 && row < shDeu.getLastRow()) shDeu.getRange(row, 5).setValue(Number(body.saldo));
      return jsonOut({ ok: true });
    }

    if (action === "addDeuda") {
      const d = body.data || {};
      const shDeu = SS.getSheetByName("Deudas");
      // Inserta una fila antes de la fila TOTAL
      let totalRow = shDeu.getLastRow();
      const colB = shDeu.getRange(1, 2, totalRow, 1).getValues();
      for (let i = 1; i < colB.length; i++) {
        if (String(colB[i][0] || "").toUpperCase() === "TOTAL") {
          totalRow = i + 1;
          break;
        }
      }
      shDeu.insertRowBefore(totalRow);
      const vtoVal = d.vencimiento ? parseIsoDate(d.vencimiento) : "";
      shDeu.getRange(totalRow, 1, 1, 11).setValues([[
        d.bloque || "Personal",
        d.acreedor || "",
        d.concepto || "",
        d.importeOriginal != null && d.importeOriginal !== "" ? Number(d.importeOriginal) : Number(d.saldo || 0),
        Number(d.saldo || 0),
        `=IF($E$${totalRow + 1}=0;0;E${totalRow}/$E$${totalRow + 1})`,
        d.tna != null && d.tna !== "" ? Number(d.tna) / 100 : "",
        d.cuota != null && d.cuota !== "" ? Number(d.cuota) : "",
        vtoVal,
        d.estado || "Pendiente",
        d.observaciones || "",
      ]]);
      return jsonOut({ ok: true, row: totalRow });
    }

    if (action === "transferir") {
      const shDash = SS.getSheetByName("Dashboard");
      const iOri = Number(body.iOri);
      const iDes = Number(body.iDes);
      const amt = Number(body.importe);
      if (iOri >= 0 && iOri <= 5 && iDes >= 0 && iDes <= 5 && amt > 0) {
        shDash.getRange(8 + iOri, 2).setValue(Number(body.newSaldoOri));
        shDash.getRange(8 + iDes, 2).setValue(Number(body.newSaldoDes));
      }
      if (body.mov) {
        const shMov = SS.getSheetByName("Movimientos");
        const nextRow = shMov.getLastRow() + 1;
        shMov.getRange(nextRow, 1).setValue(parseIsoDate(body.mov.fecha));
        shMov.getRange(nextRow, 3, 1, 7).setValues([[
          "Transferencia", body.mov.categoria, body.mov.subcategoria,
          body.mov.detalle || "", body.mov.cuenta, amt, "Confirmado",
        ]]);
      }
      return jsonOut({ ok: true });
    }

    if (action === "deleteMovimiento") {
      const shMov = SS.getSheetByName("Movimientos");
      const row = Number(body.row);
      if (row >= 2 && row <= shMov.getLastRow()) {
        shMov.deleteRow(row);
      }
      return jsonOut({ ok: true });
    }

    if (action === "saveBitcoin") {
      const b = body.data || {};
      if (!b.mes) return jsonOut({ ok: false, error: "Mes requerido" });
      const sh = getOrCreateBitcoinSheet();
      const last = sh.getLastRow();
      let targetRow = last + 1;
      if (last >= 2) {
        const meses = sh.getRange(2, 1, last - 1, 1).getValues();
        for (let i = 0; i < meses.length; i++) {
          let mVal = meses[i][0];
          if (Object.prototype.toString.call(mVal) === "[object Date]" && !isNaN(mVal)) {
            mVal = Utilities.formatDate(mVal, "America/Buenos_Aires", "yyyy-MM");
          }
          if (String(mVal) === String(b.mes)) {
            targetRow = i + 2;
            break;
          }
        }
      }
      sh.getRange(targetRow, 1).setNumberFormat("@").setValue(String(b.mes));
      sh.getRange(targetRow, 2, 1, 3).setValues([[
        Number(b.btc || 0),
        b.ars != null && b.ars !== "" ? Number(b.ars) : "",
        String(b.nota || ""),
      ]]);
      return jsonOut({ ok: true, row: targetRow });
    }

    if (action === "deleteBitcoin") {
      const sh = SS.getSheetByName("Bitcoin");
      if (sh && sh.getLastRow() >= 2) {
        const meses = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
        for (let i = 0; i < meses.length; i++) {
          let mVal = meses[i][0];
          if (Object.prototype.toString.call(mVal) === "[object Date]" && !isNaN(mVal)) {
            mVal = Utilities.formatDate(mVal, "America/Buenos_Aires", "yyyy-MM");
          }
          if (String(mVal) === String(body.mes)) {
            sh.deleteRow(i + 2);
            break;
          }
        }
      }
      return jsonOut({ ok: true });
    }

    return jsonOut({ ok: false, error: "Acción desconocida" });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
