export const runtime = "nodejs";
export const maxDuration = 60;

const MODEL = "gemini-3.5-flash-lite";
const CATEGORIES = ["Affiche événementielle", "Affiche publicitaire", "Affiche de formation", "Affiche institutionnelle & sensibilisation", "Identité visuelle (projet complet)", "Carrousel réseaux sociaux", "Publication réseaux sociaux", "Flyer & dépliant", "Logo & signature de marque", "Packaging & étiquette", "Brochure, catalogue & édition", "Carte de visite & papeterie", "Signalétique & enseigne", "Présentation & portfolio", "Illustration", "Photographie & retouche", "Projet multi-supports", "Autre création"];

export async function POST(request: Request) {
  try {
    let file: File;
    let requestedBatchIndex: number | null = null;
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const input = await request.json();
      if (Number.isInteger(input?.batchIndex)) requestedBatchIndex = Number(input.batchIndex);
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

    const basePrompt = "Tu es archiviste de portfolio et directeur artistique senior. Analyse toutes les informations et toutes les images fournies. Classe la création graphique réellement visible, pas seulement le type de fichier. Réponds UNIQUEMENT en JSON valide avec category (choisir exactement une catégorie : " + CATEGORIES.join(" | ") + "), projectTitle (nom réel et distinctif de la marque, du client, de l'événement, de la formation ou de la campagne ; ne jamais utiliser un titre générique si un nom est visible), summary (résumé factuel), tags (5 à 10 mots-clés), visualDNA (composition, typographie, palette, style, éléments distinctifs). RÈGLES DE CLASSEMENT : une affiche annonçant un événement est « Affiche événementielle » ; une affiche destinée à vendre ou promouvoir un produit, service, marque ou offre est « Affiche publicitaire » ; une affiche annonçant une formation, un atelier, un cours ou une session pédagogique est « Affiche de formation » ; une affiche institutionnelle ou de sensibilisation qui informe sur un droit, une cause ou un enjeu public sans annoncer un événement ni vendre une offre est « Affiche institutionnelle & sensibilisation » ; un carrousel composé de plusieurs slides destinés à défiler sur les réseaux sociaux est « Carrousel réseaux sociaux » ; une publication unique pour réseaux sociaux est « Publication réseaux sociaux ». Utilise « Identité visuelle (projet complet) » uniquement lorsqu'un ensemble cohérent présente le système d'une même marque (logo, palette, typographies et plusieurs applications comme papeterie, packaging ou supports) ; pour un logo isolé, choisis « Logo & signature de marque ». Ne classe pas toutes les affiches dans une catégorie générique. Si plusieurs créations appartiennent à la même marque, au même événement ou à la même campagne, conserve le même projectTitle et signale leurs liens dans summary ; ne les sépare pas artificiellement. Si le document contient plusieurs clients ou projets distincts, nomme chacun et distingue-les clairement. Ne confonds jamais les différentes créations d'un même projet avec plusieurs projets. Si aucun nom n'est lisible, donne un intitulé descriptif précis lié au secteur et au support. Ne devine pas ce qui n'est pas visible. Nom du fichier : " + file.name;
    const name = file.name.toLowerCase();
    const documentTextParts: string[] = [];
    const imageParts: Array<{mime_type:string;data:string}> = [];
    if (file.type === "application/pdf" || name.endsWith(".pdf")) {
      // Gemini reçoit le PDF complet : il peut examiner toutes les pages et les visuels intégrés.
      documentTextParts.push("Le PDF complet est joint. Examine toutes ses pages et toutes les images, pas seulement la première.");
      imageParts.push({mime_type:"application/pdf",data:Buffer.from(await file.arrayBuffer()).toString("base64")});
    } else if (["image/png","image/jpeg","image/webp"].includes(file.type) || /\.(png|jpe?g|webp)$/i.test(name)) {
      imageParts.push({mime_type:file.type|| (name.endsWith(".png")?"image/png":name.endsWith(".webp")?"image/webp":"image/jpeg"),data:Buffer.from(await file.arrayBuffer()).toString("base64")});
    } else if (name.endsWith(".docx")) {
      const mammoth = await import("mammoth");
      const converted = await mammoth.convertToHtml({buffer:Buffer.from(await file.arrayBuffer())}, {
        convertImage:mammoth.images.imgElement(async image=>{
          const data=await image.read("base64");
          imageParts.push({mime_type:image.contentType,data});
          return {src:"data:"+image.contentType+";base64,"+data};
        })
      });
      const html=converted.value;
      const text=html.replaceAll("</p>","\n").replaceAll("</div>","\n").replaceAll("</li>","\n").replaceAll("</tr>","\n").replace(/<[^>]+>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim();
      documentTextParts.push("CONTENU EXTRAIT DU DOCUMENT WORD :\n"+text.slice(0,180000));
      documentTextParts.push("Nombre total d'images extraites du Word : "+imageParts.length+". Analyse chaque image fournie et tiens compte de chacune.");
    } else if(file.type.startsWith("text/")||name.endsWith(".md")){
      documentTextParts.push("CONTENU DU DOCUMENT :\n"+Buffer.from(await file.arrayBuffer()).toString("utf8").slice(0,180000));
    } else {
      return Response.json({error:"Format non pris en charge pour le classement automatique."},{status:415});
    }

    // Répartir toutes les images en lots pour éviter une seule requête géante.
    const batches:Array<Array<{mime_type:string;data:string}>>=[];
    let batch:Array<{mime_type:string;data:string}>=[];
    let batchBytes=0;
    for(const item of imageParts){
      const bytes=Math.ceil(item.data.length*3/4);
      if(batch.length&&(batch.length>=20||batchBytes+bytes>15*1024*1024)){batches.push(batch);batch=[];batchBytes=0;}
      batch.push(item);batchBytes+=bytes;
    }
    if(batch.length)batches.push(batch);
    const totalBatches=Math.max(1,batches.length);
    if(requestedBatchIndex!==null&& (requestedBatchIndex<0||requestedBatchIndex>=totalBatches)) return Response.json({error:"Numéro de lot invalide.",totalBatches},{status:400});
    const analyses:string[]=new Array(totalBatches);
    const concurrency=requestedBatchIndex===null?3:1;
    const firstOffset=requestedBatchIndex===null?0:requestedBatchIndex;
    const lastOffset=requestedBatchIndex===null?totalBatches:requestedBatchIndex+1;
    for(let offset=firstOffset;offset<lastOffset;offset+=concurrency){
      const end=Math.min(lastOffset,offset+concurrency);
      const results=await Promise.all(Array.from({length:end-offset},async(_,slot)=>{
        const index=offset+slot;
        const parts:Array<Record<string,unknown>>=[{text:basePrompt+"\n"+documentTextParts.join("\n")+"\nLot visuel "+(index+1)+"/"+totalBatches+". Analyse tous les visuels de ce lot. Indique précisément les éléments propres à chaque image."}];
        for(const image of batches[index]||[])parts.push({inline_data:{mime_type:image.mime_type,data:image.data}});
        let response:Response;
        let payload:any={};
        for(let attempt=0;attempt<5;attempt++){
          response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+MODEL+":generateContent?key="+encodeURIComponent(apiKey),{
            method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({contents:[{role:"user",parts}],generationConfig:{temperature:0.2,responseMimeType:"application/json",maxOutputTokens:1800}}),
            signal:AbortSignal.timeout(50000)
          });
          payload=await response.json().catch(()=>({}));
          if(response.ok)break;
          const message=payload?.error?.message||"Erreur Gemini";
          const temporary=[500,502,503,504].includes(response.status)||/high demand|temporarily|try again later|overloaded/i.test(message);
          const quota=response.status===429&&!/quota|resource exhausted|billing/i.test(message);
          if(attempt<4&&(temporary||quota)){
            const delay=Math.min(12000,2000*Math.pow(2,attempt));
            await new Promise(resolve=>setTimeout(resolve,delay));
            continue;
          }
          if(response.status===429)throw new Error("Quota Gemini atteint au lot "+(index+1)+"/"+totalBatches+". Toutes les images restent archivées ; relancez l'analyse.");
          throw new Error("Gemini n'a pas pu analyser le lot "+(index+1)+"/"+totalBatches+" : "+message);
        }
        if(!response!.ok)throw new Error("Gemini n'a pas pu analyser le lot "+(index+1)+"/"+totalBatches+". Réessayez l'analyse ; les images restent archivées.");
        const raw=(payload?.candidates?.[0]?.content?.parts||[]).map((part:{text?:string})=>part.text||"").join("").trim();
        const fence=String.fromCharCode(96).repeat(3);
        return raw.replace(new RegExp("^"+fence+"(?:json)?","i"),"").replace(new RegExp(fence+"$"),"").trim();
      }));
      results.forEach((value,slot)=>{analyses[offset+slot]=value;});
    }
    if(requestedBatchIndex!==null){
      return Response.json({batchIndex:requestedBatchIndex,totalBatches,imageCount:imageParts.length,batchResult:analyses[requestedBatchIndex]||"",model:MODEL});
    }
    const parsedResults=analyses.map(value=>{let parsed:any=value;for(let attempt=0;attempt<3&&typeof parsed==="string";attempt++){try{parsed=JSON.parse(parsed)}catch{return {summary:String(parsed)}}}return parsed&&typeof parsed==="object"?parsed:{summary:String(parsed??"")};});
    const primary=parsedResults[0]||{};
    const category=CATEGORIES.includes(primary.category)?primary.category:"Autre création";
    const allTags=[...new Set(parsedResults.flatMap(item=>Array.isArray(item.tags)?item.tags.filter((tag:unknown)=>typeof tag==="string"):[]))].slice(0,30);
    const summaries=parsedResults.map((item,index)=>"Analyse visuelle "+(index+1)+" : "+String(item.summary||item.visualDNA||"")).filter(value=>!value.endsWith(": "));
    const visualDescriptions=parsedResults.map((item,index)=>"Lot "+(index+1)+" : "+String(item.visualDNA||item.summary||"")).filter(value=>!value.endsWith(": "));
    return Response.json({
      category,
      projectTitle:String(primary.projectTitle||file.name.split(".").slice(0,-1).join(".")).slice(0,120),
      summary:(summaries.join("\n\n")||String(primary.summary||"")).slice(0,12000),
      tags:allTags.length?allTags:(Array.isArray(primary.tags)?primary.tags:[]),
      visualDNA:(visualDescriptions.join("\n\n")||String(primary.visualDNA||"")).slice(0,12000),
      imageCount:imageParts.length,
      analyzedBatches:totalBatches,
      partialResults:analyses,
      model:MODEL
    });
  } catch (error) {
    console.error("My Studio reference classification:", error);
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    if (/timeout|aborted/i.test(message)) return Response.json({ error: "Le classement a pris trop de temps. Le fichier reste archivé ; vous pourrez relancer son analyse." }, { status: 504 });
    return Response.json({ error: "Impossible de classer automatiquement ce fichier. Il reste archivé. " + message }, { status: 502 });
  }
}
