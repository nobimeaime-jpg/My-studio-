import { generateText } from "ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "google/gemini-3.1-flash-image";

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const image = form.get("reference");
    const brief = String(form.get("brief") ?? "").trim();
    const category = String(form.get("category") ?? "Autre création graphique").trim();
    const analysis = String(form.get("analysis") ?? "").trim();
    const adjustments = String(form.get("adjustments") ?? "").trim();

    if (!(image instanceof File)) return Response.json({ error: "Ajoutez d'abord votre visuel de référence." }, { status: 400 });
    if (!brief || brief.length < 12) return Response.json({ error: "Votre brief doit contenir au moins 12 caractères." }, { status: 400 });
    if (!["image/jpeg", "image/png", "image/webp"].includes(image.type)) return Response.json({ error: "Format non pris en charge. Utilisez JPG, PNG ou WEBP." }, { status: 415 });
    if (image.size > 8 * 1024 * 1024) return Response.json({ error: "L'image dépasse 8 Mo. Réduisez sa taille puis réessayez." }, { status: 413 });

    const bytes = Buffer.from(await image.arrayBuffer());
    const dataUrl = "data:" + image.type + ";base64," + bytes.toString("base64");
    const prompt =
      "Tu es un directeur artistique et graphiste senior travaillant dans Photoshop et Illustrator. Crée maintenant un véritable visuel final, pas une description ni une maquette textuelle.\n\n" +
      "CATÉGORIE : " + category + "\n\nBRIEF À INTÉGRER :\n" + brief + "\n\n" +
      (analysis ? "ANALYSE DE LA RÉFÉRENCE À RESPECTER :\n" + analysis + "\n\n" : "") +
      "AJUSTEMENTS EXPLICITES :\n" + (adjustments || "Aucun ajustement supplémentaire.") + "\n\n" +
      "INSTRUCTIONS PRIORITAIRES :\n" +
      "- Utilise l'image jointe comme référence visuelle principale et reproduis fidèlement son langage graphique : composition, hiérarchie, placement, proportions, rythme, palette, style typographique, superpositions, cadres, formes, lumière, textures et détails distinctifs.\n" +
      "- Adapte uniquement les contenus nécessaires au nouveau brief. Ne réinvente pas la direction artistique et ne remplace pas la composition par une mise en page générique.\n" +
      "- Conserve les caractéristiques qui font l'identité du modèle. Les changements explicitement demandés priment uniquement sur les éléments concernés.\n" +
      "- Crée un rendu professionnel, réaliste, propre, net et cohérent, comparable à un travail abouti de studio graphique.\n" +
      "- Respecte exactement les noms, textes et informations fournis. N'ajoute aucun texte, logo, chiffre ou marque inventés. Si un texte exact ne peut pas être rendu correctement, privilégie une zone propre plutôt qu'un faux texte illisible.\n" +
      "- Ne déforme pas les personnes, visages, produits ou objets. N'ajoute pas d'éléments non demandés.\n" +
      "- Produis une seule proposition aboutie, dans le format et le rapport visuel de la référence lorsque c'est pertinent. Retourne l'image créée.";

    const result = await generateText({
      model: MODEL,
      messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image", image: dataUrl }] }],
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
