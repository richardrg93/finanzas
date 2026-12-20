// Vercel Serverless Function — Secure AI Proxy for Synaux Finanzas
// Verifies the logged-in Supabase user before calling Gemini with the server-side GEMINI_API_KEY.

const SUPABASE_URL = process.env.SUPABASE_URL || "https://blnrfrgutlgrkuvesjic.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_0i3-1wl_ZGBjGfCmJl89AA_qD9NP_a5";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

module.exports = async (req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método no permitido." });
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return res.status(503).json({
      error: "Falta configurar GEMINI_API_KEY en Vercel → Settings → Environment Variables.",
    });
  }

  // 1. Verificar sesión válida de Supabase
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return res.status(401).json({ error: "Iniciá sesión para usar el asistente IA." });
  }

  try {
    const authRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_KEY,
      },
    });
    if (!authRes.ok) {
      return res.status(401).json({ error: "Sesión vencida o inválida. Volvé a iniciar sesión." });
    }
  } catch (_) {
    return res.status(502).json({ error: "No se pudo validar tu sesión con Supabase." });
  }

  // 2. Validar payload
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = null; }
  }
  const parts = body?.parts;
  if (!Array.isArray(parts) || parts.length === 0) {
    return res.status(400).json({ error: "Falta el contenido a analizar." });
  }

  // 3. Llamar a Gemini desde el servidor con fallback automático ante picos de demanda (503/429/404)
  const models = [GEMINI_MODEL, "gemini-3.5-flash-lite"].filter((m, i, a) => m && a.indexOf(m) === i);
  let lastStatus = 502;
  let lastDetail = "No se pudo consultar Gemini.";
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const gemRes = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ parts }] }),
      });
      const data = await gemRes.json().catch(() => ({}));
      if (gemRes.ok) {
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        return res.status(200).json({ text, model });
      }
      lastStatus = gemRes.status;
      lastDetail = data?.error?.message || `HTTP ${gemRes.status}`;
      if (![404, 429, 500, 503].includes(gemRes.status)) break;
    } catch (err) {
      lastStatus = 502;
      lastDetail = `Error al consultar Gemini: ${err.message}`;
    }
  }
  console.error("Gemini proxy error:", lastStatus, lastDetail);
  const spanishMsg =
    lastStatus === 503
      ? "El servicio de IA está momentáneamente saturado. Probá de nuevo en unos segundos."
      : lastStatus === 429
        ? "Se alcanzó el límite temporal de consultas de la IA. Esperá un momento y volvé a intentar."
        : lastStatus === 401 || lastStatus === 403
          ? "La clave de IA del servidor no es válida o no tiene permisos."
          : lastStatus === 404
            ? "El modelo de IA configurado no está disponible en este momento."
            : lastStatus === 400
              ? "La imagen o el pedido no tienen un formato válido para analizar."
              : "No se pudo analizar con IA en este momento. Intentá de nuevo.";
  return res.status(lastStatus).json({ error: spanishMsg });
};
