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

  // 3. Llamar a Gemini desde el servidor (la clave nunca sale al navegador)
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const gemRes = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ parts }] }),
    });
    const data = await gemRes.json().catch(() => ({}));
    if (!gemRes.ok) {
      const detail = data?.error?.message || `HTTP ${gemRes.status}`;
      return res.status(gemRes.status).json({ error: detail });
    }
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return res.status(200).json({ text });
  } catch (err) {
    return res.status(502).json({ error: `Error al consultar Gemini: ${err.message}` });
  }
};
