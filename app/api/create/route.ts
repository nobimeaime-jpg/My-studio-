export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "gemini-3.1-flash-image";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("reference");
    const referenceText = String(form.get("referenceText") ?? "").trim();
    const referenceImagesRaw = String(form.get("referenceImages") ?? "[]");
    let referenceImages: string[] = [];
    try {
      const parsed = JSON.parse(referenceImagesRaw);
      if (Array.isArray(parsed)) referenceImages = parsed.filter((v): v is string => typeof v === "string" && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(v));
    } catch {}
    const brief = String(form.get("brief") ?? "").trim();
    const category = String(form.get("category") ?? "Autre création graphique").trim();
    const analysis = String(form.get("analysis") ?? "").trim();
    const adjustments = String(form.get("adjustments") ?? "").trim();

    if (!(image instanceof File) && !referenceText && referenceImages.length === 0) return Response.json({ error: "Ajoutez d'abord votre visuel ou document de référence." }, { status: 400 });
    if (!brief || brief.length < 12) return Response.json({ error: "Votre brief doit contenir au moins 12 caractères." }, { status: 400 });

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMIN_KEY_API;
    if (!apiKey && !process.env.OPENAI_API_KEY) return Response.json({ error: "Aucun moteur d’image n’est configuré. Ajoutez une clé API valide dans les variables Vercel." }, { status: 503 });

    const parts: Array<Record<string, unknown>> = [];
    if (referenceText) parts.push({ text: "CONTENU DU DOCUMENT WORD FOURNI :\n" + referenceText.slice(0, 250000) });
    if (image instanceof File) {
      if (image.size > 30 * 1024 * 1024) return Response.json({ error: "Le fichier dépasse 30 Mo." }, { status: 413 });
      const bytes = Buffer.from(await image.arrayBuffer());
      if (["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
        parts.push({ inline_data: { mime_type: image.type, data: bytes.toString("base64") } });
      } else if (image.type === "application/pdf") {
        parts.push({ inline_data: { mime_type: "application/pdf", data: bytes.toString("base64") } });
      } else if (image.type.startsWith("text/") || image.name.toLowerCase().endsWith(".md")) {
        parts.push({ text: "CONTENU DU DOCUMENT FOURNI :\n" + bytes.toString("utf8").slice(0, 250000) });
      } else {
        return Response.json({ error: "Format non pris en charge. Utilisez PNG, JPG, WEBP, PDF, TXT, MD ou DOCX." }, { status: 415 });
      }
    }
    for (const dataUrl of referenceImages) {
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
      if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }

    const prompt =
      "Tu es un directeur artistique et graphiste senior d’un studio professionnel, expert Photoshop et Illustrator. Conçois un véritable livrable de communication graphique final, pas une illustration décorative, pas un dessin isolé et pas une simple image d’ambiance.\n\n" +
      "CATÉGORIE : " + category + "\n\nBRIEF À INTÉGRER :\n" + brief + "\n\n" +
      (analysis ? "ANALYSE DE LA RÉFÉRENCE À RESPECTER :\n" + analysis + "\n\n" : "") +
      "AJUSTEMENTS EXPLICITES :\n" + (adjustments || "Aucun ajustement supplémentaire.") + "\n\n" +
      "INSTRUCTIONS PRIORITAIRES :\n" +
      "- Considère TOUS les documents, pages et visuels joints comme les pièces d'un même dossier de référence. Analyse leurs relations et leur cohérence d'ensemble avant de créer : logo, affiches, papeterie, packaging, publications, signalétique et autres supports peuvent exprimer une seule identité. Ne traite pas chaque image comme une inspiration indépendante.\n" +
      "- Identifie les invariants communs du projet complet : palette, typographies, grilles, formes, motifs, iconographie, style photographique, hiérarchie, ton et règles de composition. Distingue ces règles des éléments propres à un support particulier.\n" +
      "- Pour le livrable demandé, applique d'abord les codes communs du projet, puis adapte seulement les éléments spécifiques au support. Si plusieurs créations jointes se contredisent, privilégie les codes récurrents plutôt que de mélanger arbitrairement les styles.\n" +
      "- Adapte uniquement les contenus nécessaires au nouveau brief. Ne réinvente pas la direction artistique et ne remplace pas la composition par une mise en page générique.\n" +
      "- Construis une vraie composition de design graphique : format adapté, grille, hiérarchie typographique, titres et textes lisibles, blocs d’informations organisés, images intégrées avec intention, marges et alignements maîtrisés, contraste contrôlé et finitions professionnelles.\n" +
      "- Respecte exactement les noms, textes et informations fournis. N'ajoute aucun texte, logo, chiffre ou marque inventés. Si un texte exact ne peut pas être rendu correctement, privilégie une zone propre plutôt qu'un faux texte illisible.\n" +
      "- Ne déforme pas les personnes, visages, produits ou objets. N'ajoute pas d'éléments non demandés.\n" +
      "- Pour une affiche, compose l’affiche entière. Pour une identité visuelle, présente un système de marque cohérent et exploitable, pas seulement un symbole isolé. N’ajoute pas de mockup 3D si ce n’est pas demandé. Respecte le format et le rapport visuel de la référence lorsque c’est pertinent. Retourne un véritable livrable graphique.";

    parts.unshift({ text: prompt });

    const openAIKey = process.env.OPENAI_API_KEY;
    if (openAIKey) {
      try {
        const imageInputs: string[] = [];
        if (image instanceof File && image.type.startsWith("image/") && image.size <= 15 * 1024 * 1024) {
          const bytes = Buffer.from(await image.arrayBuffer());
          imageInputs.push("data:" + image.type + ";base64," + bytes.toString("base64"));
        }
        for (const dataUrl of referenceImages) {
          if (imageInputs.length >= 16) break;
          if (dataUrl.length <= 20 * 1024 * 1024) imageInputs.push(dataUrl);
        }
        const openAIModel = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare";
        const endpoint = imageInputs.length ? "edits" : "generations";
        const openAIBody: Record<string, unknown> = {
          model: openAIModel, prompt, n: 1, size: "auto", quality: "high", output_format: "png"
        };
        if (imageInputs.length) openAIBody.images = imageInputs.map(image_url => ({ image_url }));
        const openAIResponse = await fetch("https://api.openai.com/v1/images/" + endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + openAIKey },
          body: JSON.stringify(openAIBody),
          export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "gemini-3.1-flash-image";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("reference");
    const referenceText = String(form.get("referenceText") ?? "").trim();
    const referenceImagesRaw = String(form.get("referenceImages") ?? "[]");
    let referenceImages: string[] = [];
    try {
      const parsed = JSON.parse(referenceImagesRaw);
      if (Array.isArray(parsed)) referenceImages = parsed.filter((v): v is string => typeof v === "string" && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(v));
    } catch {}
    const brief = String(form.get("brief") ?? "").trim();
    const category = String(form.get("category") ?? "Autre création graphique").trim();
    const analysis = String(form.get("analysis") ?? "").trim();
    const adjustments = String(form.get("adjustments") ?? "").trim();

    if (!(image instanceof File) && !referenceText && referenceImages.length === 0) return Response.json({ error: "Ajoutez d'abord votre visuel ou document de référence." }, { status: 400 });
    if (!brief || brief.length < 12) return Response.json({ error: "Votre brief doit contenir au moins 12 caractères." }, { status: 400 });

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMIN_KEY_API;
    if (!apiKey && !process.env.OPENAI_API_KEY) return Response.json({ error: "Aucun moteur d’image n’est configuré. Ajoutez une clé API valide dans les variables Vercel." }, { status: 503 });

    const parts: Array<Record<string, unknown>> = [];
    if (referenceText) parts.push({ text: "CONTENU DU DOCUMENT WORD FOURNI :\n" + referenceText.slice(0, 250000) });
    if (image instanceof File) {
      if (image.size > 30 * 1024 * 1024) return Response.json({ error: "Le fichier dépasse 30 Mo." }, { status: 413 });
      const bytes = Buffer.from(await image.arrayBuffer());
      if (["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
        parts.push({ inline_data: { mime_type: image.type, data: bytes.toString("base64") } });
      } else if (image.type === "application/pdf") {
        parts.push({ inline_data: { mime_type: "application/pdf", data: bytes.toString("base64") } });
      } else if (image.type.startsWith("text/") || image.name.toLowerCase().endsWith(".md")) {
        parts.push({ text: "CONTENU DU DOCUMENT FOURNI :\n" + bytes.toString("utf8").slice(0, 250000) });
      } else {
        return Response.json({ error: "Format non pris en charge. Utilisez PNG, JPG, WEBP, PDF, TXT, MD ou DOCX." }, { status: 415 });
      }
    }
    for (const dataUrl of referenceImages) {
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
      if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
    }

    const prompt =
      "Tu es un directeur artistique et graphiste senior d’un studio professionnel, expert Photoshop et Illustrator. Conçois un véritable livrable de communication graphique final, pas une illustration décorative, pas un dessin isolé et pas une simple image d’ambiance.\n\n" +
      "CATÉGORIE : " + category + "\n\nBRIEF À INTÉGRER :\n" + brief + "\n\n" +
      (analysis ? "ANALYSE DE LA RÉFÉRENCE À RESPECTER :\n" + analysis + "\n\n" : "") +
      "AJUSTEMENTS EXPLICITES :\n" + (adjustments || "Aucun ajustement supplémentaire.") + "\n\n" +
      "INSTRUCTIONS PRIORITAIRES :\n" +
      "- Considère TOUS les documents, pages et visuels joints comme les pièces d'un même dossier de référence. Analyse leurs relations et leur cohérence d'ensemble avant de créer : logo, affiches, papeterie, packaging, publications, signalétique et autres supports peuvent exprimer une seule identité. Ne traite pas chaque image comme une inspiration indépendante.\n" +
      "- Identifie les invariants communs du projet complet : palette, typographies, grilles, formes, motifs, iconographie, style photographique, hiérarchie, ton et règles de composition. Distingue ces règles des éléments propres à un support particulier.\n" +
      "- Pour le livrable demandé, applique d'abord les codes communs du projet, puis adapte seulement les éléments spécifiques au support. Si plusieurs créations jointes se contredisent, privilégie les codes récurrents plutôt que de mélanger arbitrairement les styles.\n" +
      "- Adapte uniquement les contenus nécessaires au nouveau brief. Ne réinvente pas la direction artistique et ne remplace pas la composition par une mise en page générique.\n" +
      "- Construis une vraie composition de design graphique : format adapté, grille, hiérarchie typographique, titres et textes lisibles, blocs d’informations organisés, images intégrées avec intention, marges et alignements maîtrisés, contraste contrôlé et finitions professionnelles.\n" +
      "- Respecte exactement les noms, textes et informations fournis. N'ajoute aucun texte, logo, chiffre ou marque inventés. Si un texte exact ne peut pas être rendu correctement, privilégie une zone propre plutôt qu'un faux texte illisible.\n" +
      "- Ne déforme pas les personnes, visages, produits ou objets. N'ajoute pas d'éléments non demandés.\n" +
      "- Pour une affiche, compose l’affiche entière. Pour une identité visuelle, présente un système de marque cohérent et exploitable, pas seulement un symbole isolé. N’ajoute pas de mockup 3D si ce n’est pas demandé. Respecte le format et le rapport visuel de la référence lorsque c’est pertinent. Retourne un véritable livrable graphique.";

    parts.unshift({ text: prompt });

    const openAIKey = process.env.OPENAI_API_KEY;
    if (openAIKey) {
      try {
        const imageInputs: string[] = [];
        if (image instanceof File && image.type.startsWith("image/") && image.size <= 15 * 1024 * 1024) {
          const bytes = Buffer.from(await image.arrayBuffer());
          imageInputs.push("data:" + image.type + ";base64," + bytes.toString("base64"));
        }
        for (const dataUrl of referenceImages) {
          if (imageInputs.length >= 16) break;
          if (dataUrl.length <= 20 * 1024 * 1024) imageInputs.push(dataUrl);
        }
        const openAIModel = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare";
        const endpoint = imageInputs.length ? "edits" : "generations";
        const openAIBody: Record<string, unknown> = {
          model: openAIModel, prompt, n: 1, size: "auto", quality: "high", output_format: "png"
        };
        if (imageInputs.length) openAIBody.images = imageInputs.map(image_url => ({ image_url }));
        const openAIResponse = await fetch("https://api.openai.com/v1/images/" + endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + openAIKey },
          body: JSON.stringify(openAIBody),
          signal: AbortSignal.timeout(35000)
        });
        const openAIPayload = await openAIResponse.json().catch(() => ({}));
        const encoded = openAIPayload?.data?.[0]?.b64_json;
        if (openAIResponse.ok && encoded) {
          return Response.json({
            image: "data:image/png;base64," + encoded,
            mediaType: "image/png",
            note: "Visuel généré avec le moteur OpenAI.",
            model: openAIModel,
            provider: "OpenAI"
          });
        }
      } catch (openAIError) {
        console.error("My Studio OpenAI image fallback error:", openAIError);
      }
    }

    if (!apiKey) return Response.json({ error: "Le moteur OpenAI n’a pas pu générer le visuel et aucune clé Gemini de secours n’est configurée. Aucun fichier image n’a été créé.", code: "NO_IMAGE_PROVIDER" }, { status: 503 });

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent?key=" + encodeURIComponent(apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], temperature: 0.7 }
      }),
      signal: AbortSignal.timeout(20000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const apiMessage = payload?.error?.message || "Gemini n'a pas pu créer l'image.";
      if (response.status === 429 || /quota|resource exhausted|billing/i.test(apiMessage)) {
        return Response.json({
          error: openAIKey
            ? "Aucun moteur d’image n’est actuellement disponible. Le quota Gemini est épuisé et le moteur de secours OpenAI n’a pas pu répondre. Vérifiez la facturation et les limites des fournisseurs avant de relancer."
            : "Le quota de génération d’images Gemini est épuisé pour cette clé. Aucun visuel n’a été créé. Configurez un moteur d’image avec un quota actif, puis réessayez.",
          code: "IMAGE_PROVIDER_QUOTA",
          retryable: true
        }, { status: 503 });
      }
      if (response.status === 400) return Response.json({ error: "Le fichier de référence ou les consignes ne sont pas acceptés. Essayez une référence plus légère.", code: "INVALID_REFERENCE" }, { status: 400 });
      return Response.json({ error: "Le service de génération n’a pas pu traiter cette demande. Aucun visuel n’a été créé.", code: "IMAGE_PROVIDER_ERROR" }, { status: 502 });
    }

    const responseParts = payload?.candidates?.[0]?.content?.parts || [];
    const generated = responseParts.find((part: any) => part?.inlineData?.data || part?.inline_data?.data);
    const imageData = generated?.inlineData || generated?.inline_data;
    if (!imageData?.data) {
      return Response.json({ error: "Le moteur n’a retourné aucun fichier image. Aucun visuel n’a été enregistré. Vous pouvez réessayer avec un brief plus précis.", code: "NO_IMAGE_RETURNED" }, { status: 502 });
    }

    const mediaType = imageData.mimeType || imageData.mime_type || "image/png";
    return Response.json({
      image: "data:" + mediaType + ";base64," + imageData.data,
      mediaType,
      note: responseParts.map((part: any) => part?.text || "").filter(Boolean).join("\\n"),
      model: MODEL,
      provider: "Gemini"
    });
  } catch (error) {
    console.error("My Studio Gemini image creation error:", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    if (/timeout|aborted/i.test(message)) return Response.json({ error: "La génération Gemini a dépassé le délai autorisé. Réessayez avec une référence plus légère." }, { status: 504 });
    return Response.json({ error: "La génération d'image Gemini n'a pas abouti. Vérifiez votre clé API, le quota et le fichier envoyé." }, { status: 502 });
  }
}
