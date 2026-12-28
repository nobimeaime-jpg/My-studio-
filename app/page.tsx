"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ArrowUpRight, Aperture, ImagePlus, Layers3, Sparkles, WandSparkles, ScanEye, FileImage, X, CheckCircle2, LoaderCircle, Copy, RotateCcw, Download, Image as ImageIcon, Save, History, Trash2 } from "lucide-react";


type BrandAsset = { id:string; title:string; image:string; updatedAt:number };
type PlannedAsset = { id:string; title:string; instruction:string };
type SavedReference = { id:string; name:string; type:string; size:number; data:Blob; updatedAt:number };
type SavedProject = { brandAssets?:BrandAsset[]; approvedLogoImage?:string; id:string; name:string; category:string; brief:string; analysis:string; adjustments:string; referenceData:string|Blob; referenceName?:string; createdImage:string; updatedAt:number };
type CloudProject = {id:string;title:string;category:string;brief:string;summary:string|null;selected_reference_asset_id:string|null;project_assets:Array<{file_name:string;storage_path:string;asset_role:string;tags:string[];analysis:any}>};
const DB_NAME="my-studio-local"; const STORE_NAME="projects"; const REFERENCE_STORE="references";
function projectDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,2);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE_NAME))req.result.createObjectStore(STORE_NAME,{keyPath:"id"});if(!req.result.objectStoreNames.contains(REFERENCE_STORE))req.result.createObjectStore(REFERENCE_STORE,{keyPath:"id"});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function listProjects():Promise<SavedProject[]>{const db=await projectDb();return new Promise((resolve,reject)=>{const req=db.transaction(STORE_NAME,"readonly").objectStore(STORE_NAME).getAll();req.onsuccess=()=>resolve((req.result as SavedProject[]).sort((a,b)=>b.updatedAt-a.updatedAt));req.onerror=()=>reject(req.error);});}
async function putProject(project:SavedProject){const db=await projectDb();return new Promise<void>((resolve,reject)=>{const req=db.transaction(STORE_NAME,"readwrite").objectStore(STORE_NAME).put(project);req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);});}
async function dropProject(id:string){const db=await projectDb();return new Promise<void>((resolve,reject)=>{const req=db.transaction(STORE_NAME,"readwrite").objectStore(STORE_NAME).delete(id);req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);});}
async function listReferences():Promise<SavedReference[]>{const db=await projectDb();return new Promise((resolve,reject)=>{const req=db.transaction(REFERENCE_STORE,"readonly").objectStore(REFERENCE_STORE).getAll();req.onsuccess=()=>{const unique=new Map<string,SavedReference>();for(const item of (req.result as SavedReference[]).sort((a,b)=>b.updatedAt-a.updatedAt)){const key=item.name.toLowerCase()+"|"+item.size;if(!unique.has(key))unique.set(key,item);}resolve([...unique.values()]);};req.onerror=()=>reject(req.error);});}
async function putReference(reference:SavedReference){const db=await projectDb();return new Promise<void>((resolve,reject)=>{const req=db.transaction(REFERENCE_STORE,"readwrite").objectStore(REFERENCE_STORE).put(reference);req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);});}
function downloadPng(data:string,name:string){const image=new Image();image.crossOrigin="anonymous";image.onload=()=>{try{const canvas=document.createElement("canvas");canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const context=canvas.getContext("2d");if(!context)throw new Error("Canvas indisponible");context.drawImage(image,0,0);const link=document.createElement("a");link.href=canvas.toDataURL("image/png");link.download=name.endsWith(".png")?name:name+".png";link.click();}catch{const link=document.createElement("a");link.href=data;link.target="_blank";link.rel="noopener noreferrer";link.click();}};image.onerror=()=>{const link=document.createElement("a");link.href=data;link.target="_blank";link.rel="noopener noreferrer";link.click();};image.src=data;}
function fileToData(file:File):Promise<Blob>{return Promise.resolve(file.slice(0,file.size,file.type));}

async function compactImage(dataUrl:string):Promise<string>{
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>{
      const scale=Math.min(1,1280/Math.max(image.naturalWidth,image.naturalHeight));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const context=canvas.getContext("2d");
      if(!context){resolve(dataUrl);return;}
      context.drawImage(image,0,0,canvas.width,canvas.height);
      resolve(canvas.toDataURL("image/jpeg",0.72));
    };
    image.onerror=()=>reject(new Error("Une image intégrée au document Word ne peut pas être lue."));
    image.src=dataUrl;
  });
}
async function appendReference(body:FormData,file:File){
  if(!file.name.toLowerCase().endsWith(".docx")){body.append("reference",file);return;}
  const mammoth=await import("mammoth");
  const converted=await mammoth.convertToHtml(
    {arrayBuffer:await file.arrayBuffer()},
    {convertImage:mammoth.images.imgElement(async image=>({src:"data:"+image.contentType+";base64,"+await image.read("base64")}))}
  );
  const html=converted.value;
  const text=html
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi,"\n")
    .replace(/<[^>]+>/g," ")
    .replace(/&nbsp;/g," ")
    .replace(/&amp;/g,"&")
    .replace(/&lt;/g,"<")
    .replace(/&gt;/g,">")
    .replace(/&quot;/g,'"')
    .replace(/&#39;/g,"'")
    .replace(/[ \t]+/g," ")
    .replace(/\n{3,}/g,"\n\n")
    .trim();
  const matches=[...html.matchAll(/<img[^>]+src=["'](data:image\/[^"']+)["'][^>]*>/gi)];
  const images=await Promise.all(matches.map(match=>compactImage(match[1])));
  body.append("referenceText",text.slice(0,250000));
  body.append("referenceImages",JSON.stringify(images));
  body.append("referenceName",file.name);
}
async function dataToFile(data:string|Blob,name:string){const blob=data instanceof Blob?data:await (await fetch(data)).blob();return new File([blob],name,{type:blob.type||"application/octet-stream"});}

async function syncProjectToCloud(project:SavedProject):Promise<{synced:boolean;error?:string}>{
  try{
    const {data:{user},error:userError}=await supabase.auth.getUser();
    if(userError)throw userError;
    if(!user)return {synced:false};
    const {error:projectError}=await supabase.from("creative_projects").upsert({
      id:project.id,owner_id:user.id,title:project.name,brief:project.brief,workflow_mode:"both_auto",
      status:project.approvedLogoImage?"in_progress":"draft",
      category:project.category,summary:project.analysis.slice(0,12000),
      creative_constraints:{adjustments:project.adjustments,approvedLogo:!!project.approvedLogoImage}
    },{onConflict:"id"});
    if(projectError)throw projectError;
    const uploadAsset=async(assetId:string,fileName:string,blob:Blob,role:"source"|"output")=>{
      const safeName=fileName.replace(/[^a-zA-Z0-9._-]+/g,"-");
      const path=user.id+"/"+project.id+"/"+(role==="source"?"source/":"outputs/")+assetId+"-"+safeName;
      const {error:uploadError}=await supabase.storage.from("studio-assets").upload(path,blob,{upsert:true,contentType:blob.type||"application/octet-stream"});
      if(uploadError)throw uploadError;
      const {error:assetError}=await supabase.from("project_assets").upsert({
        project_id:project.id,owner_id:user.id,asset_role:role,file_name:fileName,storage_path:path,
        mime_type:blob.type||"application/octet-stream",file_size:blob.size,
        analysis:{source:"My Studio",projectName:project.name}
      },{onConflict:"storage_path"});
      if(assetError)throw assetError;
    };
    const source=project.referenceData instanceof Blob?project.referenceData:await (await fetch(project.referenceData)).blob();
    await uploadAsset("reference",project.referenceName||"reference",source,"source");
    if(project.createdImage)await uploadAsset("primary-creation","creation-principale.png",await (await fetch(project.createdImage)).blob(),"output");
    if(project.approvedLogoImage)await uploadAsset("approved-logo","logo-valide.png",await (await fetch(project.approvedLogoImage)).blob(),"output");
    for(const asset of project.brandAssets||[])await uploadAsset(asset.id,asset.title+".png",await (await fetch(asset.image)).blob(),"output");
    return {synced:true};
  }catch(error){return {synced:false,error:error instanceof Error?error.message:"Erreur de synchronisation cloud."};}
}

export default function Home() {
  const [reference,setReference]=useState<File|null>(null);
  const [brief,setBrief]=useState("");
  const [category,setCategory]=useState("Affiche & publicité");
  const [analysis,setAnalysis]=useState("");
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [copied,setCopied]=useState(false);
  const [adjustments,setAdjustments]=useState("");
  const [createdImage,setCreatedImage]=useState("");
  const [createError,setCreateError]=useState("");
  const [creating,setCreating]=useState(false);
  const [savedProjects,setSavedProjects]=useState<SavedProject[]>([]);
  const [savedReferences,setSavedReferences]=useState<SavedReference[]>([]);
  const [cloudProjects,setCloudProjects]=useState<CloudProject[]>([]);
  const [saving,setSaving]=useState(false);
  const [activeProjectId,setActiveProjectId]=useState("");
  const [historyError,setHistoryError]=useState("");
  const [approvedLogoImage,setApprovedLogoImage]=useState("");
  const [brandAssets,setBrandAssets]=useState<BrandAsset[]>([]);
  const [deliverablePlan,setDeliverablePlan]=useState<PlannedAsset[]>([]);
  const [brandAssetBusy,setBrandAssetBusy]=useState("");
  const [brandBatchProgress,setBrandBatchProgress]=useState("");
  const resumeStarted=useRef(false);
  const resumeAttempted=useRef("");

  useEffect(()=>{listProjects().then(setSavedProjects).catch(()=>setHistoryError("L’historique local n’est pas accessible sur ce navigateur."));listReferences().then(setSavedReferences).catch(()=>setHistoryError("La bibliothèque de références n’est pas accessible sur ce navigateur."));const params=new URLSearchParams(window.location.search);const cloudUrl=params.get("referenceUrl");const cloudName=params.get("referenceName")||"reference-my-studio";const referenceTitle=params.get("referenceTitle");const referenceCategory=params.get("referenceCategory");const referenceSummary=params.get("referenceSummary");if(referenceTitle){setBrief("Projet de référence sélectionné : "+referenceTitle+(referenceSummary?"\n\nContexte extrait : "+referenceSummary:""));}if(referenceSummary)setAnalysis(referenceSummary);if(referenceCategory)setCategory(referenceCategory);if(referenceSummary&&!cloudUrl){setReference(new File([referenceSummary],(referenceTitle||"reference-projet").replace(/[^a-zA-Z0-9._-]+/g,"-")+".txt",{type:"text/plain"}));setCreatedImage("");setError("");}else if(cloudUrl){fetch(cloudUrl).then(r=>{if(!r.ok)throw new Error("Téléchargement impossible");return r.blob();}).then(blob=>{setReference(new File([blob],cloudName,{type:blob.type||"application/octet-stream"}));setCreatedImage("");setError("");}).catch(()=>setError("La référence du tableau de bord n’a pas pu être chargée. Retournez au tableau de bord et réessayez."));window.history.replaceState({}, "", window.location.pathname);}},[]);

  useEffect(()=>{
    let active=true;
    const loadCloudProjects=async()=>{
      const {data:{user}}=await supabase.auth.getUser();
      if(!user)return;
      const {data,error:queryError}=await supabase.from("creative_projects")
        .select("id,title,category,brief,summary,selected_reference_asset_id,project_assets!project_assets_project_owner_fkey(file_name,storage_path,asset_role,tags,analysis)")
        .eq("owner_id",user.id).order("updated_at",{ascending:false});
      if(active&&!queryError)setCloudProjects((data||[]) as CloudProject[]);
    };
    void loadCloudProjects();
    return ()=>{active=false;};
  },[]);

  const suggestedProjects=useMemo(()=>{
    const stop=new Set(["avec","pour","dans","une","des","les","sur","par","aux","est","sont","projet","faire","créer","creation","mon","mes","the","and"]);
    const terms=brief.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").match(/[a-z0-9]{3,}/g)?.filter(word=>!stop.has(word))||[];
    if(terms.length<2)return [];
    const items=[...savedProjects.map(project=>({id:project.id,title:project.name,category:project.category,brief:project.brief,summary:project.analysis,local:project,cloud:null as CloudProject|null})),
      ...cloudProjects.map(project=>({id:project.id,title:project.title,category:project.category,brief:project.brief,summary:project.summary,local:null as SavedProject|null,cloud:project}))];
    const unique=new Map<string,typeof items[number]>();
    for(const item of items)unique.set(item.id,item);
    return [...unique.values()].map(item=>{
      const text=(item.title+" "+item.category+" "+item.brief+" "+(item.summary||"")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
      const matches=terms.filter(term=>text.includes(term));
      return {...item,score:matches.length,matched:matches.slice(0,4)};
    }).filter(item=>item.score>=2).sort((a,b)=>b.score-a.score).slice(0,3);
  },[brief,savedProjects,cloudProjects]);

  const useSuggestedProject=async(item:(typeof suggestedProjects)[number])=>{
    let selectedAnalysis="";
    try{
      if(item.local){
        setReference(await dataToFile(item.local.referenceData,item.local.referenceName||"reference-my-studio"));selectedAnalysis=item.local.analysis||"";
      }else if(item.cloud){
        let source=item.cloud.project_assets.find(asset=>asset.asset_role==="source"||asset.asset_role==="reference")||null;
        if(!source&&item.cloud.selected_reference_asset_id){
          const {data:linkedAsset,error:linkedError}=await supabase.from("project_assets").select("file_name,storage_path,asset_role,tags,analysis").eq("id",item.cloud.selected_reference_asset_id).single();
          if(linkedError||!linkedAsset)throw linkedError||new Error("La référence source du projet n’est plus disponible.");
          source=linkedAsset;
        }
        if(!source)source=item.cloud.project_assets.find(asset=>asset.asset_role==="inspiration"||asset.asset_role==="guide")||null;
        if(!source)source=item.cloud.project_assets.find(asset=>asset.asset_role==="output")||null;
        if(!source)throw new Error("Aucun fichier source ou de référence n’est associé à ce projet.");
        const batchContext=item.cloud.project_assets.map(asset=>asset.analysis?.visualDNA||asset.analysis?.summary||"").filter(Boolean).join("\n\n");
        selectedAnalysis=[item.cloud.summary,batchContext].filter(Boolean).join("\n\n").slice(0,24000);
        const {data,error:signedError}=await supabase.storage.from("studio-assets").createSignedUrl(source.storage_path,300);
        if(signedError||!data?.signedUrl)throw signedError||new Error("Lien cloud indisponible.");
        const response=await fetch(data.signedUrl);
        if(!response.ok)throw new Error("Le fichier de référence n’a pas pu être téléchargé.");
        const blob=await response.blob();
        setReference(new File([blob],source.file_name,{type:blob.type||"application/octet-stream"}));
      }
      setActiveProjectId("");setCreatedImage("");setAnalysis(selectedAnalysis);setApprovedLogoImage("");setBrandAssets([]);
      setHistoryError("Projet ancien sélectionné comme inspiration graphique. Son visuel source et son analyse guideront la nouvelle création ; ton brief reste prioritaire.");
    }catch(error){setHistoryError(error instanceof Error?error.message:"Impossible de réutiliser cette référence.");}
  };

  const rememberReference=async(file:File)=>{const existing=savedReferences.find(item=>item.name===file.name&&item.size===file.size);const item:SavedReference={id:existing?.id||crypto.randomUUID(),name:file.name,type:file.type,size:file.size,data:file.slice(0,file.size,file.type),updatedAt:Date.now()};await putReference(item);setSavedReferences(await listReferences());};
  const useSavedReference=(item:SavedReference)=>{setActiveProjectId("");setReference(new File([item.data],item.name,{type:item.type||"application/octet-stream"}));setCreatedImage("");setAnalysis("");setApprovedLogoImage("");setBrandAssets([]);setError("");setHistoryError("");};

  const saveProject=async()=>{
    if(!reference){setHistoryError("Ajoutez une référence avant d’enregistrer le projet.");return;}
    setSaving(true);setHistoryError("");
    try{
      const id=activeProjectId||crypto.randomUUID();
      const project:SavedProject={id,name:brief.trim().split("\n")[0].slice(0,64)||"Projet sans titre",category,brief,analysis,adjustments,referenceData:await fileToData(reference),referenceName:reference.name,createdImage,approvedLogoImage,brandAssets,updatedAt:Date.now()};
      await putProject(project);setActiveProjectId(id);setSavedProjects(await listProjects());
      const cloud=await syncProjectToCloud(project);
      if(cloud.error)setHistoryError("Projet enregistré localement ; synchronisation cloud en échec : "+cloud.error);
      else if(cloud.synced)setHistoryError("");
    }catch{setHistoryError("Impossible d’enregistrer ce projet. Vérifiez l’espace de stockage du navigateur.");}
    finally{setSaving(false);}
  };

  const openProject=async(project:SavedProject)=>{
    try{resumeAttempted.current="";setReference(await dataToFile(project.referenceData,project.referenceName||"reference-my-studio.png"));setBrief(project.brief);setCategory(project.category);setAnalysis(project.analysis);setAdjustments(project.adjustments);setCreatedImage(project.createdImage);setApprovedLogoImage(project.approvedLogoImage||"");setBrandAssets(project.brandAssets||[]);setActiveProjectId(project.id);setError("");setCreateError("");setHistoryError("");}
    catch{setHistoryError("Ce projet n’a pas pu être restauré.");}
  };

  const deleteProject=async(id:string)=>{
    try{await dropProject(id);setSavedProjects(await listProjects());if(activeProjectId===id)setActiveProjectId("");}
    catch{setHistoryError("Impossible de supprimer ce projet.");}
  };

  const persistProjectSnapshot=async(overrides:Partial<SavedProject>={}):Promise<string>=>{
    if(!reference)return "";
    const id=activeProjectId||crypto.randomUUID();
    setActiveProjectId(id);
    const snapshot:SavedProject={id,name:brief.trim().split("\n")[0].slice(0,64)||"Projet sans titre",category,brief,analysis,adjustments,referenceData:await fileToData(reference),referenceName:reference.name,createdImage,approvedLogoImage,brandAssets,updatedAt:Date.now(),...overrides};
    await putProject(snapshot);
    setSavedProjects(await listProjects());
    const cloud=await syncProjectToCloud(snapshot);
    if(cloud.error)setHistoryError("Projet conservé localement ; synchronisation cloud en échec : "+cloud.error);
    else if(cloud.synced)setHistoryError("");
    return id;
  };

  const createFullIdentity=async(logoData:string,existingAssets:BrandAsset[]=brandAssets)=>{
    if(brandAssetBusy||resumeStarted.current)return;
    resumeStarted.current=true;
    let completedAssets=[...existingAssets];
    setBrandAssetBusy("all");setBrandBatchProgress("Préparation des livrables…");setCreateError("");
    try{
      const projectId=await persistProjectSnapshot({approvedLogoImage:logoData,brandAssets:completedAssets});
      resumeAttempted.current=projectId;
      let deliverables=deliverablePlan;
      if(!deliverables.length){
        setBrandBatchProgress("Définition des supports nécessaires au projet…");
        const planResponse=await fetch("/api/plan-project",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({brief,category,analysis})});
        const planData=await planResponse.json();
        if(!planResponse.ok||!Array.isArray(planData.deliverables)||!planData.deliverables.length)throw new Error(planData.error||"Impossible de définir les supports du projet.");
        deliverables=planData.deliverables;
        setDeliverablePlan(deliverables);
      }
      for(let index=0;index<deliverables.length;index++){
        const asset=deliverables[index];
        if(completedAssets.some(item=>item.id===asset.id))continue;
        setBrandBatchProgress("Création du livrable — "+asset.title);
        const body=new FormData();
        if(reference)await appendReference(body,reference);
        const attached=(()=>{try{const value=JSON.parse(String(body.get("referenceImages")||"[]"));return Array.isArray(value)?value.filter((item):item is string=>typeof item==="string"):[];}catch{return [];}})();
        body.set("referenceImages",JSON.stringify([...attached,logoData]));
        body.append("category","Identité visuelle & logo");
        body.append("brief","PROJET D'IDENTITÉ VISUELLE COMPLET — "+brief+". LIVRABLE À PRODUIRE : "+asset.title+". "+asset.instruction+" IMPORTANT : toutes les images et pages jointes proviennent du même projet de référence. Étudie-les ensemble pour retrouver le système graphique global, les constantes et les variations entre supports. Le logo joint en complément est le logo officiel validé : respecter fidèlement son dessin, ses proportions, ses couleurs et sa typographie. Décliner le projet complet, pas une image isolée.");
        body.append("analysis",analysis+"\n\nRÉFÉRENCE GLOBALE : utiliser l'ensemble des supports et visuels du document source comme un seul corpus de direction artistique. Identifier les règles communes de marque et les appliquer au livrable demandé.");
        body.append("adjustments","Le logo joint est validé et non modifiable. Ne pas se limiter au logo : conserver la cohérence avec toutes les créations du projet source (composition, palette, typographies, motifs, iconographie, rythme et ton). Chaque livrable doit être un vrai support graphique professionnel, propre, lisible et prêt à être finalisé pour impression ou publication.");
        const response=await fetch("/api/create",{method:"POST",body});
        const data=await response.json();
        if(!response.ok||!data.image)throw new Error(asset.title+" : "+(data.error||"création impossible"));
        completedAssets=[{id:asset.id,title:asset.title,image:data.image,updatedAt:Date.now()},...completedAssets.filter(item=>item.id!==asset.id)];
        setBrandAssets(completedAssets);
        await persistProjectSnapshot({approvedLogoImage:logoData,brandAssets:completedAssets});
      }
      setBrandBatchProgress("Identité visuelle complète créée.");
    }catch(e){setCreateError(e instanceof Error?e.message:"La création automatique de l'identité a été interrompue.");}
    finally{setBrandAssetBusy("");resumeStarted.current=false;}
  };
  const approveLogo=()=>{if(createdImage){resumeAttempted.current="";setApprovedLogoImage(createdImage);setBrandAssets([]);setHistoryError("");void createFullIdentity(createdImage,[]);}};
  const resumeMissingDeliverables=()=>{if(!activeProjectId||!approvedLogoImage||brandAssetBusy)return;resumeAttempted.current="";void createFullIdentity(approvedLogoImage,brandAssets);};

  useEffect(()=>{
    if(!activeProjectId||!approvedLogoImage||brandAssetBusy||resumeStarted.current||resumeAttempted.current===activeProjectId)return;
    void createFullIdentity(approvedLogoImage,brandAssets);
  },[activeProjectId,approvedLogoImage,brandAssets,brandAssetBusy]);

  const createBrandAsset=async(asset:{id:string;title:string;instruction:string})=>{
    if(!approvedLogoImage||brandAssetBusy)return;
    setBrandAssetBusy(asset.id);setCreateError("");
    try{
      const body=new FormData();
      if(reference)await appendReference(body,reference);
      const attached=(()=>{try{const value=JSON.parse(String(body.get("referenceImages")||"[]"));return Array.isArray(value)?value.filter((item):item is string=>typeof item==="string"):[];}catch{return [];}})();
      body.set("referenceImages",JSON.stringify([...attached,approvedLogoImage]));
      body.append("category","Identité visuelle & logo");
      body.append("brief","IDENTITÉ DE MARQUE VALIDÉE — "+brief+". Concevoir le support suivant : "+asset.title+". "+asset.instruction+". Toutes les pages et images jointes forment un seul projet complet : étudier leurs liens et leur système graphique commun avant de concevoir le support. Utiliser le logo fourni en complément comme logo officiel, sans le modifier. Présenter un rendu professionnel de studio, réaliste et exploitable.");
      body.append("analysis",analysis+"\n\nRÉFÉRENCE GLOBALE : exploiter tous les supports joints comme corpus de direction artistique, pas seulement le logo.");
      body.append("adjustments","Le logo joint est déjà validé. Ne pas le redessiner, ne pas changer ses couleurs, ses proportions ni sa typographie. Ne pas se limiter au logo : reprendre les codes communs des créations du projet source et construire un support cohérent avec l'ensemble de l'identité.");
      const response=await fetch("/api/create",{method:"POST",body});
      const data=await response.json();
      if(!response.ok||!data.image)throw new Error(data.error||"Le support n’a pas été généré.");
      const nextAssets=[{id:asset.id,title:asset.title,image:data.image,updatedAt:Date.now()},...brandAssets.filter(item=>item.id!==asset.id)];
      setBrandAssets(nextAssets);
      await persistProjectSnapshot({approvedLogoImage,brandAssets:nextAssets});
    }catch(e){setCreateError(e instanceof Error?e.message:"Impossible de créer ce support.");}
    finally{setBrandAssetBusy("");}
  };

  const submit=async()=>{
    if(!reference) return;
    setLoading(true);setError("");setAnalysis("");
    try{
      const body=new FormData();await appendReference(body,reference);body.append("brief",brief.trim() || "Analyse cette référence pour l’archiver dans ma bibliothèque de projets et en extraire une fiche de direction artistique réutilisable.");body.append("category",category);
      const response=await fetch("/api/analyze",{method:"POST",body});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||"Une erreur est survenue.");
      setAnalysis(data.analysis||"Aucune analyse reçue.");
      await persistProjectSnapshot({analysis:data.analysis||""});
    }catch(e){setError(e instanceof Error?e.message:"Impossible de lancer l'analyse.");}
    finally{setLoading(false);}
  };

  const create=async(source:File|null=reference)=>{
    if(creating)return;
    
    if(brief.trim().length<12){setCreateError("Décrivez le nouveau projet en au moins 12 caractères avant de lancer la création.");return;}
    setCreating(true);setCreateError("");
    try{
      const body=new FormData();
      if(source) await appendReference(body,source);
      body.append("brief",brief.trim());body.append("category",category);body.append("analysis",analysis);body.append("adjustments",adjustments);
      const response=await fetch("/api/create",{method:"POST",body});
      const data=await response.json().catch(()=>({error:"Le serveur a renvoyé une réponse illisible. Réessayez dans un instant."}));
      if(!response.ok)throw new Error(data.error||("Le serveur a refusé la création (HTTP "+response.status+")."));
      if(typeof data.image!=="string"||!data.image)throw new Error("Le moteur n’a retourné aucun fichier image. Le projet précédent a été conservé.");
      setCreatedImage(data.image);
      await persistProjectSnapshot({createdImage:data.image});
    }catch(e){setCreateError(e instanceof Error?e.message:"Impossible de créer le visuel. Vérifiez votre connexion et réessayez.");}
    finally{setCreating(false);}
  };

  const refine=async()=>{
    if(!createdImage) return;
    try{
      const blob=await (await fetch(createdImage)).blob();
      const extension=blob.type.includes("jpeg")?"jpg":(blob.type.split("/")[1]||"png");
      const source=new File([blob],"my-studio-proposition."+extension,{type:blob.type||"image/png"});
      await create(source);
    }catch{setCreateError("Impossible de récupérer le visuel précédent pour le retoucher.");}
  };

  return <main className="shell">
    <nav className="nav"><a className="brand" href="#"><span className="brandmark"><Aperture size={21}/></span><span>my<span className="brand-light">studio</span><small>CREATIVE WORKSPACE</small></span></a><div className="nav-right"><a className="dashboard-link" href="/dashboard">Tableau de bord <ArrowUpRight size={14}/></a><span className="status"><i/> Espace de création</span><div className="avatar">A</div></div></nav>
    <section className="hero"><div className="eyebrow"><span/> VOTRE ASSISTANT DE DIRECTION ARTISTIQUE</div><h1>Une idée. Une référence.<br/><em>Une création maîtrisée.</em></h1><p className="intro">Importez vos projets de référence et vos documents. My Studio construit des affiches, identités visuelles et supports de communication complets, en respectant votre direction artistique — pas des illustrations décoratives.</p>
      <div className="workspace"><div className="workspace-head"><div><div className="section-kicker">BIBLIOTHÈQUE DE PROJETS</div><h2>Ajoutez vos références à votre base graphique.</h2></div><span className="step">01 <b>/</b> 03</span></div>
        <div className="form-grid"><div className="field-block"><label>01 — RÉFÉRENCE GRAPHIQUE / DOCUMENT <span>Obligatoire</span></label><label className="upload" htmlFor="ref-upload">{reference?<><div className="file-icon"><FileImage/></div><div className="upload-copy"><strong>{reference.name}</strong><small>{(reference.size/1024/1024).toFixed(2)} Mo · Document de référence ajouté</small></div><button type="button" className="remove" onClick={e=>{e.preventDefault();setActiveProjectId("");setReference(null);setCreatedImage("");setAnalysis("");setApprovedLogoImage("");setBrandAssets([]);}}><X size={17}/></button></>:<><div className="upload-icon"><ImagePlus size={24}/></div><strong>Importer une référence</strong><small>PNG, JPG, WEBP, PDF, TXT, MD · 12 Mo maximum · DOCX · 30 Mo</small></>}<input id="ref-upload" type="file" accept="image/png,image/jpeg,image/webp,application/pdf,text/plain,text/markdown,.md,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={async e=>{const file=e.target.files?.[0]||null;if(file&&file.size>(file.name.toLowerCase().endsWith(".docx")?30:12)*1024*1024){setError(file.name.toLowerCase().endsWith(".docx")?"Le document Word dépasse la limite de 30 Mo.":"Ce fichier dépasse la limite de 12 Mo.");setReference(null);return;}setError("");setActiveProjectId("");setReference(file);setCreatedImage("");setAnalysis("");setApprovedLogoImage("");setBrandAssets([]);if(file){try{await rememberReference(file);}catch{setHistoryError("La référence est chargée, mais sa mémorisation locale a échoué.");}}}} hidden/></label><div className="hint"><ScanEye size={14}/> Word DOCX : jusqu’à 30 Mo, avec extraction du texte et des images intégrées. Les autres formats conservent leur limite actuelle.</div></div>
        {savedReferences.length>0&&<section className="reference-library"><div className="section-kicker">BIBLIOTHÈQUE PERSONNELLE</div><h3>Mes références mémorisées</h3><p>Retrouvez vos affiches, identités visuelles et documents de référence pour les réutiliser dans de nouveaux projets.</p><div className="history-list">{savedReferences.map(item=><div className="history-item" key={item.id}><button className="history-open" onClick={()=>useSavedReference(item)}><span className="history-thumb"><FileImage size={18}/></span><span className="history-copy"><b>{item.name}</b><small>{(item.size/1024/1024).toFixed(1)} Mo · {new Date(item.updatedAt).toLocaleDateString("fr-FR")}</small></span></button><span className="history-copy"><small>Référence enregistrée</small></span></div>)}</div></section>}
        <div className="field-block"><label>02 — VOTRE BRIEF <span>Les détails font la différence</span></label><textarea value={brief} onChange={e=>setBrief(e.target.value)} placeholder="Décrivez le nouveau projet : support, texte exact, format, couleurs, éléments à conserver et modifications souhaitées. (12 caractères minimum pour créer)"/><div className="field-bottom"><span>{brief.length} caractères</span><span>Brief obligatoire pour lancer une création · 12 caractères minimum</span></div>{suggestedProjects.length>0&&<div className="reference-suggestions"><div className="section-kicker">ANCIENS PROJETS PERTINENTS</div><p>À partir de ton nouveau brief, voici des projets de ta bibliothèque qui peuvent servir de références.</p>{suggestedProjects.map(item=><button type="button" className="reference-suggestion" key={item.id} onClick={()=>void useSuggestedProject(item)}><span><b>{item.title}</b><small>{item.category} · Correspondances : {item.matched.join(", ")}</small></span><span>Utiliser comme inspiration <ArrowUpRight size={14}/></span></button>)}</div>}</div></div>
        <div className="options"><div className="option"><label>CATÉGORIE DU PROJET</label><select value={category} onChange={e=>setCategory(e.target.value)}><option>Affiche & publicité</option><option>Identité visuelle & logo</option><option>Flyer & dépliant</option><option>Packaging & étiquette</option><option>Réseaux sociaux</option><option>Communication événementielle</option><option>Autre création graphique</option></select></div><div className="option"><label>MÉTHODE DE TRAVAIL</label><div className="mode"><span className="mode-icon"><WandSparkles size={16}/></span><div><b>Both Auto</b><small>Analyser la référence + adapter au brief</small></div><CheckCircle2 size={17} className="check"/></div></div></div>
        <button type="button" className="create-button create-button-primary" disabled={brief.trim().length<12||creating} onClick={()=>void create()}>
          {creating?<><LoaderCircle className="spin" size={17}/> Création du visuel en cours…</>:<><WandSparkles size={18}/> LANCER LA CRÉATION DU PROJET <ArrowUpRight size={18}/></>}
        </button>
        <p className="creation-note creation-launch-note">{brief.trim().length<12?"Décrivez votre projet (12 caractères minimum) pour activer le bouton.":"Votre brief est prêt. Une référence est facultative : vous pouvez créer à partir de votre idée seule."}</p>
        <button className="start" disabled={!reference||loading} onClick={submit}>{loading?<><LoaderCircle className="spin" size={17}/> Analyse visuelle en cours…</>:<><Sparkles size={17}/> Archiver et analyser ma référence <ArrowUpRight size={18}/></>}</button><p className="privacy">L'analyse identifie les caractéristiques visuelles à préserver et les adaptations nécessaires.</p>
        {error&&<div className="error-box"><b>Analyse non disponible</b><span>{error}</span></div>}
        {analysis&&<section className="analysis-result"><div className="result-head"><div><div className="section-kicker">ANALYSE TERMINÉE</div><h2>Votre direction artistique</h2></div><button className="copy-button" onClick={async()=>{await navigator.clipboard.writeText(analysis);setCopied(true);setTimeout(()=>setCopied(false),1800)}}><Copy size={15}/>{copied?"Copié":"Copier l'analyse"}</button></div><div className="analysis-text">{analysis}</div></section>}
        <section className="creation-panel"><div className="creation-heading"><div><div className="section-kicker">ÉTAPE SUIVANTE · CRÉATION GRAPHIQUE</div><h2>Concevoir le vrai livrable graphique.</h2><p>My Studio doit produire une composition de communication complète : format, hiérarchie, textes, typographie, images, alignements et finitions professionnelles.</p></div><span className="creation-symbol"><ImageIcon size={22}/></span></div>
          <div className="field-block adjustment-field"><label>CONSIGNES DE RETOUCHE (FACULTATIF)</label><textarea className="adjustment-input" value={adjustments} onChange={e=>setAdjustments(e.target.value)} placeholder="Ex. : remplacer uniquement les photos par les miennes, conserver exactement la disposition, réduire le contraste, changer la couleur du fond…"/></div>
          <button className="create-button" disabled={creating} onClick={()=>create()}>{creating?<><LoaderCircle className="spin" size={17}/> Création du visuel en cours…</>:<><WandSparkles size={17}/> Concevoir mon projet graphique <ArrowUpRight size={18}/></>}</button>
          <p className="creation-note">La référence est facultative. Décrivez simplement votre idée ; vous pouvez aussi joindre des visuels pour guider la création. Le visuel n’est créé qu’après votre validation ; si aucun moteur ne répond, aucun faux résultat n’est affiché.</p>
          {createError&&<div className="error-box"><b>Création non disponible</b><span>{createError}</span></div>}
          {createdImage&&<div className="generated-result"><div className="result-head"><div><div className="section-kicker">LIVRABLE GRAPHIQUE</div><h2>Votre projet graphique</h2></div><a className="download-button" href="#" onClick={e=>{e.preventDefault();downloadPng(createdImage,"my-studio-creation.png");}}><Download size={15}/> Télécharger PNG</a></div><div className="generated-frame"><img src={createdImage} alt="Proposition graphique créée par My Studio"/></div><div className="generated-actions"><button className="reset-button" onClick={refine}><WandSparkles size={14}/> Retoucher cette proposition</button><button className="reset-button" onClick={()=>create(reference)}><RotateCcw size={14}/> Générer une autre proposition</button></div></div>}
        </section>
        {createdImage&&<section className="brand-studio"><div className="brand-studio-head"><div><div className="section-kicker">SUITE DU PROJET · IDENTITÉ VISUELLE COMPLÈTE</div><h2>Déployer le système complet de marque.</h2><p>Validez d’abord votre logo. My Studio utilisera ensuite cette version comme référence officielle pour créer les autres éléments, sans réinventer l’identité.</p></div></div>{!approvedLogoImage?<div className="logo-approval"><div><b>Le logo vous convient ?</b><small>Cette validation fixe le logo comme base de toutes les prochaines créations.</small></div><button className="approve-logo" onClick={approveLogo}><CheckCircle2 size={16}/> Valider le logo et continuer</button></div>:<><div className="approved-note"><CheckCircle2 size={16}/> Logo validé — direction artistique verrouillée pour les supports suivants.</div><div className="approved-note"><Layers3 size={16}/> Supports définis selon votre projet. {brandAssets.length}{deliverablePlan.length?" / "+deliverablePlan.length:""} créés. {brandBatchProgress}</div>{deliverablePlan.length>0&&!brandAssetBusy&&brandAssets.length<deliverablePlan.length&&<button className="approve-logo" onClick={resumeMissingDeliverables}>Reprendre les créations restantes ({deliverablePlan.length-brandAssets.length})</button>}<div className="brand-asset-grid">{deliverablePlan.map(asset=>{const done=brandAssets.find(item=>item.id===asset.id);return <div className="brand-asset" key={asset.id}><div className="brand-asset-top"><span>{done?<CheckCircle2 size={16}/>:<Layers3 size={16}/>}</span><b>{asset.title}</b></div>{done?<img src={done.image} alt={asset.title}/>:<p>Créer ce livrable en respectant le logo et la direction artistique validés.</p>}<button disabled={!!brandAssetBusy} onClick={()=>createBrandAsset(asset)}>{brandAssetBusy==="all"?<><LoaderCircle className="spin" size={14}/> Suite en cours…</>:brandAssetBusy===asset.id?<><LoaderCircle className="spin" size={14}/> Création…</>:done?"Régénérer ce support":"Créer ce support"}</button>{done&&<a href="#" onClick={e=>{e.preventDefault();downloadPng(done.image,"my-studio-"+asset.id+".png");}}><Download size={13}/> Télécharger PNG</a>}</div>})}</div></>}</section>}
        <div className="project-actions"><button className="save-project" disabled={!brief.trim()||saving} onClick={saveProject}>{saving?<LoaderCircle className="spin" size={15}/>:<Save size={15}/>} {saving?"Enregistrement…":activeProjectId?"Mettre à jour le projet":"Enregistrer le projet"}</button><span>Enregistrement local et synchronisation cloud si connecté</span></div>
        <button className="reset-button project-reset" onClick={()=>{setActiveProjectId("");setAnalysis("");setCreatedImage("");setError("");setCreateError("");setAdjustments("");setApprovedLogoImage("");setBrandAssets([]);setDeliverablePlan([]);setBrief("");setReference(null);}}> <RotateCcw size={14}/> Réinitialiser le projet</button>
      </div>
      <section className="history-panel"><div className="history-head"><div><div className="section-kicker">VOTRE ESPACE DE TRAVAIL</div><h2><History size={18}/> Projets enregistrés</h2></div><span>{savedProjects.length} projet{savedProjects.length>1?"s":""}</span></div>{historyError&&<p className="history-error">{historyError}</p>}{savedProjects.length? <div className="history-list">{savedProjects.map(project=><div className={"history-item "+(activeProjectId===project.id?"active":"")} key={project.id}><button className="history-open" onClick={()=>openProject(project)}><span className="history-thumb">{project.createdImage?<img src={project.createdImage} alt=""/>:<FileImage size={18}/>}</span><span className="history-copy"><b>{project.name}</b><small>{project.category} · {new Date(project.updatedAt).toLocaleDateString("fr-FR")}</small></span></button><button className="history-delete" aria-label="Supprimer le projet" onClick={()=>deleteProject(project.id)}><Trash2 size={15}/></button></div>)}</div>:<p className="history-empty">Vos projets enregistrés apparaîtront ici. La bibliothèque de références conserve aussi les fichiers que vous importez pour les réutiliser.</p>}</section>
      <div className="principles"><div><span className="principle-icon"><ScanEye/></span><b>Analyser avec précision</b><p>Décrypter la structure, la hiérarchie, les couleurs, les typographies et les détails.</p></div><div><span className="principle-icon"><Layers3/></span><b>Reproduire fidèlement</b><p>Respecter l'esprit graphique et les choix de composition de la référence.</p></div><div><span className="principle-icon"><WandSparkles/></span><b>Adapter intelligemment</b><p>Intégrer votre contenu sans perdre la cohérence visuelle du modèle.</p></div></div>
    </section><footer><span>MY STUDIO © 2026</span><span>IMAGINER · ANALYSER · CRÉER</span></footer></main>;
}
