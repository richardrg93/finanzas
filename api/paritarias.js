// Vercel Serverless Function — Novedades de Paritarias PBA (Ley 10.430 / UPCN / DPSIT)
// Usa Gemini con Google Search grounding para devolver estado, porcentaje e impacto en formato corto.

const SUPABASE_URL = process.env.SUPABASE_URL || "https://blnrfrgutlgrkuvesjic.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_0i3-1wl_ZGBjGfCmJl89AA_qD9NP_a5";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Método no permitido." });
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return res.status(503).json({
      error: "Falta configurar GEMINI_API_KEY en Vercel.",
    });
  }

  // 1. Verificar sesión válida de Supabase
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return res.status(401).json({ error: "Iniciá sesión para consultar paritarias." });
  }
  try {
    const authRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_KEY },
    });
    if (!authRes.ok) {
      return res.status(401).json({ error: "Sesión vencida o inválida." });
    }
  } catch (_) {
    return res.status(502).json({ error: "No se pudo validar tu sesión." });
  }

  const today = new Date().toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const prompt =
    `Hoy es ${today} (Argentina). Buscá las ÚLTIMAS noticias sobre paritarias de estatales de la Provincia de Buenos Aires ` +
    `(Ley 10.430, UPCN, ATE, FEGEPPBA, Gobierno bonaerense, aumento salarial, bono de fin de año).\n` +
    `Respondé ÚNICAMENTE con un objeto JSON válido (sin markdown ni texto extra) con esta forma exacta:\n` +
    `{\n` +
    `  "estado": "Acuerdo cerrado" | "Nueva oferta" | "Cuarto intermedio" | "Sin oferta",\n` +
    `  "porcentaje": "ej: 3% nov · 26% anual (o el último porcentaje confirmado/ofertado)",\n` +
    `  "impacto": "ej: Haberes diciembre (cobro enero 2027)",\n` +
    `  "resumen": "1 o 2 oraciones MUY cortas en español rioplatense con lo último concreto",\n` +
    `  "fuentes": [{"titulo": "Nombre medio", "url": "https://..."}]\n` +
    `}\n` +
    `Priorizá 0221, Infocielo, Infoplatense, El Día, gba.gob.ar. Máximo 3 fuentes reales.`;

  const models = [GEMINI_MODEL, "gemini-3.5-flash-lite"].filter((m, i, a) => m && a.indexOf(m) === i);
  let lastStatus = 502;
  let lastDetail = "No se pudo consultar paritarias.";

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const gemRes = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
        }),
      });
      const data = await gemRes.json().catch(() => ({}));
      if (gemRes.ok) {
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const match = text.match(/\{[\s\S]*\}/);
        if (!match) {
          lastDetail = "Respuesta sin formato JSON válido.";
          continue;
        }
        const parsed = JSON.parse(match[0]);
        const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const groundedSources = chunks
          .map((c) => c?.web)
          .filter((w) => w && w.uri)
          .slice(0, 3)
          .map((w) => ({ titulo: w.title || "Fuente", url: w.uri }));
        const fuentes =
          Array.isArray(parsed.fuentes) && parsed.fuentes.length
            ? parsed.fuentes.slice(0, 3)
            : groundedSources;
        return res.status(200).json({
          estado: String(parsed.estado || "Sin oferta"),
          porcentaje: String(parsed.porcentaje || "Sin datos"),
          impacto: String(parsed.impacto || "A confirmar"),
          resumen: String(parsed.resumen || ""),
          fuentes,
          checkedAt: new Date().toISOString(),
          model,
        });
      }
      lastStatus = gemRes.status;
      lastDetail = data?.error?.message || `HTTP ${gemRes.status}`;
      if (![404, 429, 500, 503].includes(gemRes.status)) break;
    } catch (err) {
      lastStatus = 502;
      lastDetail = err.message;
    }
  }

  console.error("Paritarias proxy error:", lastStatus, lastDetail);
  return res.status(lastStatus).json({
    error: "No se pudieron consultar las paritarias en este momento. Intentá más tarde.",
  });
};
