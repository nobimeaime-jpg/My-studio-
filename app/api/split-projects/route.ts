import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "gemini-3.5-flash-lite";
const CATEGORIES = ["Affiche événementielle","Affiche publicitaire","Affiche de formation","Affiche institutionnelle & sensibilisation","Identité visuelle (projet complet)","Carrousel réseaux sociaux","Publication réseaux sociaux","Flyer & dépliant","Logo & signature de marque","Packaging & étiquette","Brochure, catalogue & édition","Carte de visite & papeterie","Signalétique & enseigne","Présentation & portfolio","Illustration","Photographie & retouche","Projet multi-supports","Autre création"];

export async function POST(request: Request) {
  try {
    const authorization=request.headers.get("authorization")||"";
    const token=authorization.replace(/^Bearer\s+/i,"");
    if(!token)return Response.json({error:"Connexion requise."},{status:401});
    const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if(!supabaseUrl||!supabaseKey)return Response.json({error:"Configuration Supabase indisponible."},{status:503});
    const supabase=createClient(supabaseUrl,supabaseKey);
    const {data:{user},error:authError}=await supabase.auth.getUser(token);
    if(authError||!user)return Response.json({error:"Session invalide. Reconnectez-vous."},{status:401});
    const input = await request.json();
    const summary = String(input?.summary || "").slice(0, 18000);
    const rawBatches = Array.isArray(input?.partialResults) ? input.partialResults : [];
    if (!summary && !rawBatches.length) return Response.json({ error: "Aucune analyse à organiser." }, { status: 400 });
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMIN_KEY_API;
    if (!apiKey) return Response.json({ error: "Clé Gemini non configurée." }, { status: 503 });

    const batchNotes = rawBatches.slice(0, 40).map((raw: unknown, index: number) => {
      let parsed: any = raw;
      if (typeof parsed === "string") { try { parsed = JSON.parse(parsed); } catch { parsed = { summary: String(raw) }; } }
      const visual = parsed?.visualDNA && typeof parsed.visualDNA === "object" ? JSON.stringify(parsed.visualDNA) : String(parsed?.visualDNA || "");
      return "LOT " + (index + 1) + "\nNom détecté : " + String(parsed?.projectTitle || "") + "\nCatégorie : " + String(parsed?.category || "") + "\nRésumé : " + String(parsed?.summary || "") + "\nADN visuel : " + visual + "\nMots-clés : " + (Array.isArray(parsed?.tags) ? parsed.tags.join(", ") : "");
    }).join("\n\n");

    const prompt = `Tu es archiviste de portfolio et directeur artistique. Organise les créations graphiques détectées dans de vrais projets cohérents.
Ne crée jamais un projet par page, image ou lot. Regroupe ensemble toutes les créations appartenant à la même marque, au même client, au même événement, à la même formation ou à la même campagne, même si leurs supports sont différents. Une identité visuelle doit rester un seul projet avec son logo, ses affiches, ses cartes, sa papeterie, ses packagings et ses autres applications ; ne crée pas un dossier séparé pour chaque support de cette identité. Sépare en revanche les marques, clients ou événements réellement distincts.
Attribue à chaque projet une catégorie principale précise parmi : Affiche événementielle ; Affiche publicitaire ; Affiche de formation ; Affiche institutionnelle & sensibilisation ; Identité visuelle (projet complet) ; Carrousel réseaux sociaux ; Publication réseaux sociaux ; Flyer & dépliant ; Logo & signature de marque ; Packaging & étiquette ; Brochure, catalogue & édition ; Carte de visite & papeterie ; Signalétique & enseigne ; Présentation & portfolio ; Illustration ; Photographie & retouche ; Projet multi-supports ; Autre création.
Règles : un projet qui rassemble un système de marque et plusieurs applications cohérentes doit être « Identité visuelle (projet complet) ». Un événement, une formation ou une campagne avec plusieurs formats garde son identité de projet et peut être « Projet multi-supports » si aucune catégorie principale ne domine. Distingue les affiches événementielles, publicitaires, de formation et institutionnelles/de sensibilisation. Un carrousel multi-slides est différent d'une publication unique.
Utilise les noms réels visibles. Corrige les titres génériques tels que "modèle alimenté IA", "collection", "document" ou "projet" en identifiant les marques ou événements réellement mentionnés. N'invente aucun nom. Si aucun nom n'est lisible, donne un intitulé descriptif précis lié au secteur et au support.
Retourne uniquement un JSON valide sous la forme {"projects":[{"title":"Nom réel du projet ou de la marque","category":"Une catégorie de la liste ci-dessus","summary":"Résumé consolidé de toutes les créations rattachées à ce projet","tags":["mot-clé"],"visualDNA":"Règles graphiques communes et éléments distinctifs"}]}.
Fusionne les occurrences du même projet à travers plusieurs lots. Ne fusionne jamais deux marques différentes simplement parce qu'elles partagent une couleur ou un secteur. Chaque projet doit être utile comme référence pour de futurs briefs.
ANALYSES DE LOTS :
${batchNotes}
RÉSUMÉ GLOBAL :
${summary}`;

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent?key=" + encodeURIComponent(apiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.15, maxOutputTokens: 10000 } }),
      signal: AbortSignal.timeout(55000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return Response.json({ error: payload?.error?.message || "Impossible de séparer les projets détectés." }, { status: response.status });
    const raw = (payload?.candidates?.[0]?.content?.parts || []).map((part: any) => part?.text || "").join("").trim();
    const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, ""));
    const projects = Array.isArray(parsed?.projects) ? parsed.projects.filter((item: any) => item && typeof item.title === "string" && item.title.trim() && typeof item.summary === "string").map((item: any) => ({
      title: item.title.trim().slice(0, 120),
      category: CATEGORIES.includes(String(item.category || "")) ? String(item.category) : "Autre création",
      summary: item.summary.slice(0, 12000),
      tags: Array.isArray(item.tags) ? item.tags.filter((tag: unknown) => typeof tag === "string").slice(0, 20) : [],
      visualDNA: typeof item.visualDNA === "string" ? item.visualDNA.slice(0, 12000) : JSON.stringify(item.visualDNA || {}).slice(0, 12000)
    })) : [];
    const unique = new Map<string, any>();
    for (const item of projects) {
      const key = item.title.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
      if (key && !/^(modele alimente ia|modele alimente|document|collection|projet|reference)$/i.test(key)) {
        const previous = unique.get(key);
        if (previous) {
          previous.summary = (previous.summary + "\n\n" + item.summary).slice(0, 12000);
          previous.tags = [...new Set([...previous.tags, ...item.tags])].slice(0, 20);
        } else unique.set(key, item);
      }
    }
    return Response.json({ projects: [...unique.values()], model: MODEL });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur inconnue.";
    return Response.json({ error: "L'organisation des projets n'a pas abouti : " + message }, { status: 502 });
  }
}
