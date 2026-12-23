export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "gemini-2.5-flash";
const CATEGORIES = ["Identité visuelle", "Affiche & flyer", "Communication digitale", "Packaging & étiquettes", "Édition & document", "Signalétique & enseigne", "Photographie & retouche", "Illustration", "Publicité & campagne", "Présentation & portfolio", "Typographie & logo", "Autre référence"];

export async function POST(request: Request) {
  try {
    let file: File;
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const input = await request.json();
      const fileUrl = String(input?.fileUrl || "");
      const fileName = String(input?.fileName || "reference");
      const fileType = String(input?.fileType || "application/octet-stream");
      const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!baseUrl) return Response.json({ error: "Configuration Supabase indisponible." }, { status: 503 });
      let parsed: URL;
      try { parsed = new URL(fileUrl); } catch { return Response.json({ error: "Lien de référence invalide." }, { status: 400 }); }
      const base = new URL(baseUrl);
      const storageHost = base.hostname.replace(".supabase.co", ".storage.supabase.co");
      if (parsed.protocol !== "https:" || ![base.hostname, storageHost].includes(parsed.hostname) || !parsed.pathname.startsWith("/storage/v1/object/sign/")) {
        return Response.json({ error: "Le lien de référence ne provient pas du stockage My Studio." }, { status: 400 });
      }
      const download = await fetch(parsed.toString(), { signal: AbortSignal.timeout(45000) });
      if (!download.ok) return Response.json({ error: "Impossible de lire le fichier archivé dans le cloud." }, { status: 502 });
      const bytes = await download.arrayBuffer();
      if (bytes.byteLength > 30 * 1024 * 1024) return Response.json({ error: "Fichier supérieur à 30 Mo." }, { status: 413 });
      file = new File([bytes], fileName, { type: fileType });
    } else {
      const form = await request.formData();
      const uploaded = form.get("file");
      if (!(uploaded instanceof File)) return Response.json({ error: "Fichier manquant." }, { status: 400 });
      file = uploaded;
    }
    if (file.size > 30 * 1024 * 1024) return Response.json({ error: "Fichier supérieur à 30 Mo." }, { status: 413 });
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMIN_KEY_API;
    if (!apiKey) return Response.json({ error: "Clé Gemini non configurée." }, { status: 503 });

    const parts: Array<Record<string, unknown>> = [{
      text: "Tu es archiviste et directeur artistique senior. Classe ce document ou projet graphique pour une bibliothèque de références. Réponds UNIQUEMENT en JSON valide avec les champs : category (choisir exactement une catégorie dans cette liste : " + CATEGORIES.join(" | ") + "), projectTitle (titre court et précis, sans extension), summary (résumé factuel en 2 phrases), tags (5 à 10 mots-clés), visualDNA (description concise de la composition, typographie, palette, style et éléments distinctifs réellement observables). Ne devine pas ce qui n'est pas visible. Si c'est un document multi-pages, identifie le thème dominant. Le nom du fichier est : " + file.name
    }];

    const name = file.name.toLowerCase();
    if (file.type === "application/pdf") {
      parts.push({ inline_data: { mime_type: "application/pdf", data: Buffer.from(await file.arrayBuffer()).toString("base64") } });
    } else if (["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      parts.push({ inline_data: { mime_type: file.type, data: Buffer.from(await file.arrayBuffer()).toString("base64") } });
    } else if (name.endsWith(".docx")) {
      const mammoth = await import("mammoth");
      const converted = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, {
        convertImage: mammoth.images.imgElement(async image => ({ src: "data:" + image.contentType + ";base64," + await image.read("base64") }))
      });
      const html = converted.value;
      const text = html.replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
      parts.push({ text: "CONTENU EXTRAIT DU DOCUMENT WORD :\n" + text.slice(0, 180000) });
      const images = [...html.matchAll(/<img[^>]+src=["'](data:image\/(?:png|jpeg|jpg|webp);base64,[^"']+)["'][^>]*>/gi)].slice(0, 4);
      let includedImages = 0;
      for (const match of images) {
        const value = match[1];
        const found = value.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
        if (found && found[2].length <= 3 * 1024 * 1024 && includedImages < 2) {
          parts.push({ inline_data: { mime_type: found[1], data: found[2] } });
          includedImages++;
        }
      }
    } else if (file.type.startsWith("text/") || name.endsWith(".md")) {
      parts.push({ text: "CONTENU DU DOCUMENT :\n" + Buffer.from(await file.arrayBuffer()).toString("utf8").slice(0, 180000) });
    } else {
      return Response.json({ error: "Format non pris en charge pour le classement automatique." }, { status: 415 });
    }

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent?key=" + encodeURIComponent(apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.2, responseMimeType: "application/json", maxOutputTokens: 1800 } }),
      signal: AbortSignal.timeout(55000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload?.error?.message || "Erreur Gemini";
      if (response.status === 429) return Response.json({ error: "Quota Gemini atteint pendant le classement. Le fichier peut rester archivé et être classé plus tard." }, { status: 429 });
      return Response.json({ error: "Gemini n'a pas pu classer ce fichier : " + message }, { status: 502 });
    }
    const raw = (payload?.candidates?.[0]?.content?.parts || []).map((part: {text?:string}) => part.text || "").join("").trim();
    const fence = String.fromCharCode(96).repeat(3);
    const cleaned = raw.replace(new RegExp("^" + fence + "(?:json)?", "i"), "").replace(new RegExp(fence + "$"), "").trim();
    const parsed = JSON.parse(cleaned);
    const category = CATEGORIES.includes(parsed.category) ? parsed.category : "Autre référence";
    return Response.json({
      category,
      projectTitle: String(parsed.projectTitle || file.name.split(".").slice(0, -1).join(".")).slice(0, 120),
      summary: String(parsed.summary || "").slice(0, 1200),
      tags: Array.isArray(parsed.tags) ? parsed.tags.filter((tag: unknown) => typeof tag === "string").slice(0, 12) : [],
      visualDNA: String(parsed.visualDNA || "").slice(0, 3000),
      model: MODEL
    });
  } catch (error) {
    console.error("My Studio reference classification:", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    if (/timeout|aborted/i.test(message)) return Response.json({ error: "Le classement a pris trop de temps. Le fichier reste archivé ; vous pourrez relancer son analyse." }, { status: 504 });
    return Response.json({ error: "Impossible de classer automatiquement ce fichier. Il reste archivé. " + message }, { status: 502 });
  }
}
