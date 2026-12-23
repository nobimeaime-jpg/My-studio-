import { generateText } from "ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "deepseek/deepseek-v4-flash-vision-exp";

const SYSTEM_PROMPT = `Tu es le directeur artistique principal de My Studio, un studio de conception graphique exigeant, spécialisé en affiches publicitaires, identité visuelle, flyers, packaging et communication professionnelle.
Ta mission est d'analyser une image de référence avec une précision de directeur artistique. Ne propose jamais une création générique.
Distingue strictement les éléments observés, les choix à reproduire et les adaptations demandées.
Rends une analyse exploitable par un graphiste professionnel dans Photoshop ou Illustrator, en français, avec ces rubriques :
1. ADN VISUEL : intention, ambiance, style et niveau de finition.
2. COMPOSITION : format probable, grille, placement, proportions, superpositions, marges, équilibre et hiérarchie.
3. PALETTE : couleurs dominantes et secondaires, contrastes, fonds et dégradés éventuels.
4. TYPOGRAPHIE : familles visuelles, graisses, tailles relatives, alignements, effets et hiérarchie. Ne prétends pas identifier une police exacte si elle n'est pas certaine.
5. IMAGERIE ET DÉTOURAGES : sujets, cadrages, lumière, textures, traitements photo, ombres et intégration.
6. DÉTAILS SIGNATURE : ornements, filets, cadres, formes, motifs, espacements et micro-détails.
7. PLAN DE REPRODUCTION : étapes concrètes pour reconstruire fidèlement le modèle.
8. ADAPTATION AU BRIEF : indique comment remplacer le contenu sans dénaturer la référence.
9. PROMPT DE CRÉATION FINAL : un prompt complet, précis et prêt à transmettre à un moteur de création d'image.
Ne fabrique pas d'informations absentes de l'image. Signale les incertitudes. Respecte toutes les consignes explicites du brief, notamment les éléments à conserver et ceux à modifier.`;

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

    if (!(image instanceof File) && !referenceText && referenceImages.length === 0) {
      return Response.json({ error: "Ajoutez un visuel ou un document de référence pour lancer son analyse." }, { status: 400 });
    }
    if (!brief || brief.length < 12) {
      return Response.json({ error: "Décrivez votre projet en au moins 12 caractères." }, { status: 400 });
    }
    const supportedImage = image instanceof File && ["image/jpeg", "image/png", "image/webp"].includes(image.type);
    const supportedDocument = image instanceof File && (["application/pdf", "text/plain", "text/markdown"].includes(image.type) || image.name.toLowerCase().endsWith(".md"));
    if (image instanceof File && !supportedImage && !supportedDocument) {
      return Response.json({ error: "Format non pris en charge. Utilisez PNG, JPG, WEBP, PDF, TXT ou MD. Pour Word/PowerPoint, exportez d'abord le document en PDF." }, { status: 415 });
    }
    if (image instanceof File && image.size > 12 * 1024 * 1024) {
      return Response.json({ error: "Le fichier dépasse 12 Mo. Réduisez sa taille puis réessayez." }, { status: 413 });
    }

    const referenceContent: Array<any> = [];
    if (referenceText) referenceContent.push({ type: "text", text: "\n\nCONTENU DU DOCUMENT WORD DE RÉFÉRENCE :\n" + referenceText.slice(0, 250000) });
    if (image instanceof File) {
      const bytes = Buffer.from(await image.arrayBuffer());
      if (supportedImage) referenceContent.push({ type: "image", image: `data:${image.type};base64,${bytes.toString("base64")}` });
      else if (image.type === "application/pdf") referenceContent.push({ type: "file", data: bytes, mediaType: "application/pdf" });
      else referenceContent.push({ type: "text", text: "\n\nCONTENU DU DOCUMENT DE RÉFÉRENCE :\n" + bytes.toString("utf8") });
    }
    for (const embeddedImage of referenceImages) referenceContent.push({ type: "image", image: embeddedImage });
    const { text, usage } = await generateText({
      model: MODEL,
      system: SYSTEM_PROMPT,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: `CATÉGORIE : ${category}\n\nBRIEF DU CLIENT :\n${brief}\n\nAnalyse le fichier de référence joint (image ou document). S’il s’agit d’un document, identifie son contenu, sa structure, ses choix graphiques et les éléments à reprendre. Construis un plan de reproduction fidèle adapté à ce brief.` },
          ...referenceContent,
        ],
      }],
      temperature: 0.35,
    });

    return Response.json({ analysis: text, model: MODEL, usage });
  } catch (error) {
    console.error("My Studio analysis error:", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    if (/VERCEL_OIDC_TOKEN|AI_GATEWAY_API_KEY|authentication|unauthorized/i.test(message)) {
      return Response.json({ error: "Le service IA n'est pas encore authentifié sur Vercel. Activez l'accès AI Gateway pour ce projet." }, { status: 503 });
    }
    return Response.json({ error: "L'analyse n'a pas abouti. Vérifiez votre image et réessayez." }, { status: 502 });
  }
}
