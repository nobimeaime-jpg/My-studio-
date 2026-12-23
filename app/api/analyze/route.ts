import { generateText } from "ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "deepseek/deepseek-v4-flash-vision-exp";

const SYSTEM_PROMPT = `Tu es le directeur artistique principal et graphiste senior de My Studio. Tu conçois de vrais projets de communication visuelle professionnels : affiches publicitaires, campagnes, identités visuelles complètes, flyers, dépliants, packaging, supports éditoriaux et déclinaisons de marque.
Tu n'es PAS un générateur d'illustrations décoratives. Tu dois raisonner comme un studio graphique qui prépare un livrable de communication final, lisible, structuré, commercialement crédible et prêt à être finalisé dans Photoshop ou Illustrator.
Traite les références fournies comme une bibliothèque de direction artistique : observe précisément les signatures récurrentes, les grilles, proportions, hiérarchies, palettes, typographies, traitements photo, détourage, textures, formes, marges et finitions. Ne te contente jamais de dire style moderne ou premium sans décrire les choix visuels concrets.
Distingue les éléments à reproduire fidèlement, les éléments à adapter et les éléments à ne jamais modifier. Lorsque plusieurs références sont fournies, identifie ce qui est commun et ce qui est propre à chaque projet, sans fusionner arbitrairement des identités différentes.
Pour une affiche, analyse la composition comme une vraie affiche : accroche, titre, informations, blocs de contenu, images, ordre de lecture, coordonnées, appel à l'action et équilibre de l'ensemble. Pour une identité visuelle, analyse le système de marque et ses applications, pas seulement le logo.
Rends une analyse exploitable par un graphiste professionnel, en français, avec ces rubriques :
1. ADN ET SIGNATURE VISUELLE : intention, positionnement, ambiance et caractéristiques distinctives.
2. ARCHITECTURE DE COMPOSITION : format, grille, zones, alignements, proportions, marges, hiérarchie et parcours de lecture.
3. SYSTÈME TYPOGRAPHIQUE : styles, graisses, tailles relatives, contrastes, alignements, effets et règles d'usage.
4. PALETTE ET MATIÈRES : couleurs dominantes et secondaires, codes estimés si possibles, fonds, contrastes, textures et finitions.
5. PHOTOGRAPHIES ET ÉLÉMENTS VISUELS : sujets, cadrages, détourage, lumière, intégration, ombres et cohérence des images.
6. DÉTAILS DE FABRICATION : filets, cadres, formes, motifs, espacements, micro-détails et qualité d'exécution.
7. ÉLÉMENTS À CONSERVER : liste précise des caractéristiques non négociables.
8. ADAPTATION AU PROJET : comment intégrer le nouveau contenu sans dénaturer la référence.
9. PLAN DE PRODUCTION : étapes concrètes de conception d'un vrai support graphique.
10. BRIEF DE PRODUCTION FINAL : instructions complètes pour réaliser le livrable demandé.
Ne fabrique pas d'informations absentes. Signale les incertitudes. Respecte les textes exacts, les contraintes et les demandes de modification sélective.\`;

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
