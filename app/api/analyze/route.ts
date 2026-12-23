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
    const brief = String(form.get("brief") ?? "").trim();
    const category = String(form.get("category") ?? "Autre création graphique").trim();

    if (!(image instanceof File)) {
      return Response.json({ error: "Ajoutez un visuel de référence pour lancer son analyse." }, { status: 400 });
    }
    if (!brief || brief.length < 12) {
      return Response.json({ error: "Décrivez votre projet en au moins 12 caractères." }, { status: 400 });
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
      return Response.json({ error: "Format non pris en charge. Utilisez JPG, PNG ou WEBP." }, { status: 415 });
    }
    if (image.size > 8 * 1024 * 1024) {
      return Response.json({ error: "L'image dépasse 8 Mo. Réduisez sa taille puis réessayez." }, { status: 413 });
    }

    const bytes = Buffer.from(await image.arrayBuffer());
    const dataUrl = `data:${image.type};base64,${bytes.toString("base64")}`;
    const { text, usage } = await generateText({
      model: MODEL,
      system: SYSTEM_PROMPT,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: `CATÉGORIE : ${category}\n\nBRIEF DU CLIENT :\n${brief}\n\nAnalyse la référence visuelle jointe et construis un plan de reproduction fidèle adapté à ce brief.` },
          { type: "image", image: dataUrl },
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
