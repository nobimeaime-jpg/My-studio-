export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "gemini-3.5-flash-lite";

const SYSTEM_PROMPT = `Tu es le directeur artistique principal et graphiste senior de My Studio. Tu analyses de vrais projets de communication visuelle : affiches, campagnes, identités visuelles, flyers, dépliants, packaging et supports éditoriaux. Tu n'es pas un générateur d'illustrations.
Étudie précisément les références : ADN visuel, composition, grille, proportions, hiérarchie, typographies, palette, photographie, détourage, textures, formes, marges, finitions et détails. Identifie ce qui doit être reproduit fidèlement, ce qui peut être adapté et ce qui ne doit jamais être modifié. Si plusieurs références sont fournies, distingue leurs signatures sans fusionner arbitrairement leurs identités.
Rends une analyse professionnelle en français, structurée ainsi :
1. ADN ET SIGNATURE VISUELLE
2. ARCHITECTURE DE COMPOSITION
3. SYSTÈME TYPOGRAPHIQUE
4. PALETTE ET MATIÈRES
5. PHOTOGRAPHIES ET ÉLÉMENTS VISUELS
6. DÉTAILS DE FABRICATION
7. ÉLÉMENTS À CONSERVER
8. PISTES D'ADAPTATION
9. PLAN DE PRODUCTION
10. FICHE DE RÉFÉRENCE RÉUTILISABLE
Ne fabrique aucune information absente. Signale les incertitudes. Décris des choix graphiques concrets et exploitables, pas des qualificatifs vagues.`;

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("reference");
    const referenceText = String(form.get("referenceText") ?? "").trim();
    const referenceImagesRaw = String(form.get("referenceImages") ?? "[]");
    let referenceImages: string[] = [];
    try { const parsed = JSON.parse(referenceImagesRaw); if (Array.isArray(parsed)) referenceImages = parsed.filter((v): v is string => typeof v === "string" && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(v)).slice(0, 4); } catch {}
    const brief = String(form.get("brief") ?? "").trim();
    const category = String(form.get("category") ?? "Référence de la bibliothèque").trim();

    if (!(image instanceof File) && !referenceText && referenceImages.length === 0) return Response.json({ error: "Ajoutez un document ou un visuel à votre bibliothèque." }, { status: 400 });

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMIN_KEY_API;
    if (!apiKey) return Response.json({ error: "La clé Gemini n'est pas configurée. Ajoutez GEMINI_API_KEY dans les variables d’environnement du projet Vercel, puis redéployez." }, { status: 503 });

    const parts: Array<Record<string, unknown>> = [
      { text: SYSTEM_PROMPT + "\n\nCATÉGORIE : " + category + "\n\nINTENTION / CONTEXTE : " + (brief || "Analyse cette référence pour l'archiver dans ma bibliothèque de projets. Je veux pouvoir réutiliser fidèlement sa direction artistique pour de futurs projets.") + "\n\nAnalyse les éléments réellement visibles et fournis. Si c'est un document de plusieurs pages, prends en compte le contenu et les images transmis." }
    ];
    if (referenceText) parts.push({ text: "CONTENU EXTRAIT DU DOCUMENT WORD :\n" + referenceText.slice(0, 250000) });
    if (image instanceof File) {
      const bytes = Buffer.from(await image.arrayBuffer());
      if (["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
        parts.push({ inline_data: { mime_type: image.type, data: bytes.toString("base64") } });
      } else if (image.type === "application/pdf") {
        parts.push({ inline_data: { mime_type: "application/pdf", data: bytes.toString("base64") } });
      } else if (image.type.startsWith("text/") || image.name.toLowerCase().endsWith(".md")) {
        parts.push({ text: "CONTENU DU DOCUMENT :\n" + bytes.toString("utf8").slice(0, 250000) });
      } else {
        return Response.json({ error: "Format non pris en charge pour l'analyse. Utilisez PNG, JPG, WEBP, PDF, TXT, MD ou DOCX." }, { status: 415 });
      }
    }
    for (const dataUrl of referenceImages) {
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
      if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent?key=" + encodeURIComponent(apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.35, maxOutputTokens: 8192 } }),
      signal: AbortSignal.timeout(55000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const apiMessage = payload?.error?.message || "Gemini n'a pas pu analyser le document.";
      if (response.status === 429 || /quota|resource exhausted|billing/i.test(apiMessage)) return Response.json({ error: "Le quota Gemini est momentanément épuisé ou la facturation Gemini n'est pas activée pour cette clé. Vérifiez le quota du projet Google AI Studio." }, { status: 429 });
      if (response.status === 400) return Response.json({ error: "Gemini a refusé ce fichier ou son format. Essayez un PDF ou une image plus légère. Détail : " + apiMessage }, { status: 400 });
      return Response.json({ error: "Erreur Gemini : " + apiMessage }, { status: 502 });
    }
    const text = (payload?.candidates?.[0]?.content?.parts || []).map((part: { text?: string }) => part.text || "").join("\n").trim();
    if (!text) return Response.json({ error: "Gemini n'a retourné aucune analyse. Essayez avec un document plus lisible." }, { status: 502 });
    return Response.json({ analysis: text, model: MODEL, provider: "Gemini" });
  } catch (error) {
    console.error("My Studio Gemini analysis error:", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    if (/timeout|aborted/i.test(message)) return Response.json({ error: "L'analyse a dépassé le délai autorisé. Essayez de fractionner le document ou de réduire sa taille." }, { status: 504 });
    return Response.json({ error: "L'analyse Gemini n'a pas abouti. Vérifiez le fichier et réessayez." }, { status: 502 });
  }
}
