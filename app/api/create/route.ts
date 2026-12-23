import { generateText } from "ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "google/gemini-3.1-flash-image";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("reference");
    const referenceText = String(form.get("referenceText") ?? "").trim();
    const referenceImagesRaw = String(form.get("referenceImages") ?? "[]");
    let referenceImages: string[] = [];
    try { const parsed = JSON.parse(referenceImagesRaw); if (Array.isArray(parsed)) referenceImages = parsed.filter((value): value is string => typeof value === "string" && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(value)).slice(0, 4); } catch { /* ignore malformed optional image list */ }
    const brief = String(form.get("brief") ?? "").trim();
    const category = String(form.get("category") ?? "Autre création graphique").trim();
    const analysis = String(form.get("analysis") ?? "").trim();
    const adjustments = String(form.get("adjustments") ?? "").trim();

    if (!(image instanceof File) && !referenceText && referenceImages.length === 0) return Response.json({ error: "Ajoutez d'abord votre visuel ou document de référence." }, { status: 400 });
    if (!brief || brief.length < 12) return Response.json({ error: "Votre brief doit contenir au moins 12 caractères." }, { status: 400 });
    const supportedImage = image instanceof File && ["image/jpeg", "image/png", "image/webp"].includes(image.type);
    const supportedDocument = image instanceof File && (["application/pdf", "text/plain", "text/markdown"].includes(image.type) || image.name.toLowerCase().endsWith(".md"));
    if (image instanceof File && !supportedImage && !supportedDocument) return Response.json({ error: "Format non pris en charge. Utilisez PNG, JPG, WEBP, PDF, TXT, MD ou DOCX." }, { status: 415 });
    if (image instanceof File && image.size > 12 * 1024 * 1024) return Response.json({ error: "Le fichier dépasse 12 Mo. Réduisez sa taille puis réessayez." }, { status: 413 });

    const referenceParts: Array<any> = [];
    if (referenceText) referenceParts.push({ type: "text", text: "\n\nCONTENU DU DOCUMENT WORD FOURNI :\n" + referenceText.slice(0, 250000) });
    if (image instanceof File) {
      const bytes = Buffer.from(await image.arrayBuffer());
      if (supportedImage) referenceParts.push({ type: "file", data: bytes, mediaType: image.type });
      else if (image.type === "application/pdf") referenceParts.push({ type: "file", data: bytes, mediaType: "application/pdf" });
      else referenceParts.push({ type: "text", text: "\n\nCONTENU DU DOCUMENT FOURNI :\n" + bytes.toString("utf8") });
    }
    for (const embeddedImage of referenceImages) referenceParts.push({ type: "image", image: embeddedImage });

    const prompt =
      "Tu es un directeur artistique et graphiste senior d’un studio professionnel, expert Photoshop et Illustrator. Conçois un véritable livrable de communication graphique final, pas une illustration décorative, pas un dessin isolé et pas une simple image d’ambiance.\n\n" +
      "CATÉGORIE : " + category + "\n\nBRIEF À INTÉGRER :\n" + brief + "\n\n" +
      (analysis ? "ANALYSE DE LA RÉFÉRENCE À RESPECTER :\n" + analysis + "\n\n" : "") +
      "AJUSTEMENTS EXPLICITES :\n" + (adjustments || "Aucun ajustement supplémentaire.") + "\n\n" +
      "INSTRUCTIONS PRIORITAIRES :\n" +
      "- Utilise le fichier joint comme référence principale. S’il s’agit d’une image, reproduis fidèlement son langage graphique : composition, hiérarchie, placement, proportions, rythme, palette, typographie, superpositions, formes, lumière et textures. S’il s’agit d’un document, exploite sa direction artistique, son contenu et sa structure sans inventer d’informations.\n" +
      "- Adapte uniquement les contenus nécessaires au nouveau brief. Ne réinvente pas la direction artistique et ne remplace pas la composition par une mise en page générique.\n" +
      "- Conserve les caractéristiques qui font l'identité du modèle. Les changements explicitement demandés priment uniquement sur les éléments concernés.\n" +
      "- Construis une vraie composition de design graphique : format adapté au support, grille, hiérarchie typographique, titres et textes lisibles, blocs d’informations organisés, images intégrées avec intention, marges et alignements maîtrisés, contraste contrôlé et finitions professionnelles. Le résultat doit ressembler à une affiche, une identité visuelle ou un support de communication réellement conçu par un graphiste, jamais à une illustration IA posée seule sur une page.\n" +
      "- Respecte exactement les noms, textes et informations fournis. N'ajoute aucun texte, logo, chiffre ou marque inventés. Si un texte exact ne peut pas être rendu correctement, privilégie une zone propre plutôt qu'un faux texte illisible.\n" +
      "- Ne déforme pas les personnes, visages, produits ou objets. N'ajoute pas d'éléments non demandés.\n" +
      "- Produis un livrable graphique complet et abouti correspondant exactement à la catégorie demandée. Pour une affiche, compose l’affiche entière avec sa hiérarchie et toutes ses informations. Pour une identité visuelle, présente un système de marque cohérent et exploitable, pas seulement un symbole ou un logo isolé. N’ajoute pas de mockup 3D si ce n’est pas demandé. Respecte le format et le rapport visuel de la référence lorsque c’est pertinent. Retourne l’image créée.";

    const result = await generateText({
      model: MODEL,
      messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...referenceParts] }],
    });

    const generated = result.files.find((file) => file.mediaType.startsWith("image/"));
    if (!generated) return Response.json({ error: result.text || "Le moteur n'a pas retourné d'image. Reformulez légèrement les consignes puis réessayez." }, { status: 502 });

    const base64 = Buffer.from(generated.uint8Array).toString("base64");
    return Response.json({ image: "data:" + generated.mediaType + ";base64," + base64, mediaType: generated.mediaType, note: result.text || "", model: MODEL });
  } catch (error) {
    console.error("My Studio image creation error:", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    if (/VERCEL_OIDC_TOKEN|AI_GATEWAY_API_KEY|authentication|unauthorized/i.test(message)) return Response.json({ error: "Le service de création IA n'est pas authentifié. Vérifiez l'accès AI Gateway du projet Vercel." }, { status: 503 });
    if (/credit|budget|payment|billing|insufficient/i.test(message)) return Response.json({ error: "Le crédit ou le budget AI Gateway est insuffisant pour créer cette image." }, { status: 402 });
    return Response.json({ error: "La création n'a pas abouti. Réessayez avec une image plus légère ou des consignes plus précises." }, { status: 502 });
  }
}
