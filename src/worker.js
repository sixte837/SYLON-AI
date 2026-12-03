const MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const MAX_JSON_BYTES = 16 * 1024 * 1024;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "SYLON image API", model: MODEL });
    }
    if (url.pathname === "/api/image") {
      if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
      if (!env.AI) return json({ error: "Le moteur Workers AI n’est pas relié à ce Worker. Activez le binding AI dans Cloudflare." }, 503);
      const length = Number(request.headers.get("content-length") || 0);
      if (length > MAX_JSON_BYTES) return json({ error: "Requête trop volumineuse (16 Mo maximum)." }, 413);
      let input;
      try { input = await request.json(); } catch { return json({ error: "Données JSON invalides." }, 400); }
      const prompt = String(input.prompt || "").trim();
      if (!prompt || prompt.length > 1200) return json({ error: "La description doit contenir entre 1 et 1 200 caractères." }, 400);
      try {
        const form = new FormData();
        form.append("prompt", prompt);
        form.append("width", "1024");
        form.append("height", "1024");
        if (input.imageBase64) {
          const mime = ["image/jpeg", "image/png", "image/webp"].includes(input.imageMime) ? input.imageMime : "image/jpeg";
          const raw = String(input.imageBase64);
          if (raw.length > 12 * 1024 * 1024) return json({ error: "Photo trop volumineuse." }, 413);
          const binary = atob(raw);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          form.append("input_image_0", new Blob([bytes], { type: mime }), "reference.jpg");
        }
        const serialized = new Response(form);
        const result = await env.AI.run(MODEL, {
          multipart: {
            body: serialized.body,
            contentType: serialized.headers.get("content-type")
          }
        });
        if (!result || !result.image) return json({ error: "FLUX n’a renvoyé aucune image." }, 502);
        return json({ dataURI: `data:image/png;base64,${result.image}`, model: MODEL });
      } catch (error) {
        return json({ error: `Erreur FLUX : ${String(error?.message || error).slice(0, 400)}` }, 502);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
