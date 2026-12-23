export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  try {
    const { brief = "", category = "", analysis = "" } = await request.json();
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMIN_KEY_API;
    if (!apiKey) return Response.json({ error: "Clé Gemini non configurée." }, { status: 503 });
    const prompt = `Tu es directeur artistique senior. À partir du brief et de l'analyse des références, établis le plan de production réellement nécessaire pour réaliser le projet graphique complet. Ne pars d'aucune liste prédéfinie et n'impose aucun nombre de livrables. Le nombre, la nature et le niveau de détail doivent découler du projet. Inclus uniquement les supports pertinents, sans doublons ni éléments hors sujet. Si le projet est une identité de marque, pense aux éléments constitutifs et aux applications réellement utiles selon l'activité. Retourne uniquement un JSON valide de forme {"deliverables":[{"id":"identifiant-court-en-minuscules","title":"Nom précis","instruction":"Consigne concrète de création"}]}. Les identifiants doivent être uniques et stables. Prévois un plan complet mais réaliste, et au moins un élément.\nCATÉGORIE : ${String(category).slice(0,300)}\nBRIEF : ${String(brief).slice(0,12000)}\nANALYSE DES RÉFÉRENCES : ${String(analysis).slice(0,16000)}`;
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.35 } }),
      signal: AbortSignal.timeout(25000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return Response.json({ error: payload?.error?.message || "Impossible de préparer le plan du projet." }, { status: response.status });
    const raw = payload?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("") || "";
    const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ""));
    const deliverables = Array.isArray(parsed.deliverables) ? parsed.deliverables.filter((item: any) => item && typeof item.id === "string" && typeof item.title === "string" && typeof item.instruction === "string").slice(0, 18) : [];
    if (!deliverables.length) return Response.json({ error: "Le plan proposé ne contient aucun livrable exploitable." }, { status: 502 });
    return Response.json({ deliverables });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Erreur de préparation du projet." }, { status: 502 });
  }
}
