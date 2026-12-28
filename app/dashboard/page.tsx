"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ArrowLeft, ArrowUpRight, Aperture, Archive, CloudUpload, FileImage, FolderOpen, Image as ImageIcon, LoaderCircle, LogOut, Plus, Search, Trash2, Tags, CheckCircle2, AlertCircle, Target, Sparkles, FolderKanban, Clock3, Database, ArrowRight } from "lucide-react";
import { Upload } from "tus-js-client";

type Asset = { id:string; file_name:string; file_size:number|null; mime_type:string|null; storage_path:string; created_at:string; tags:string[]; analysis:any };
type Project = { id:string; title:string; category:string; summary:string|null; status:string; created_at:string; selected_reference_asset_id:string|null; referenceAsset?:Asset; project_assets:Asset[] };
type Classification = { category:string; projectTitle:string; summary:string; tags:string[]; visualDNA:string; model:string; imageCount?:number; analyzedBatches?:number; partialResults?:string[] };
const CATEGORIES=["Toutes les catégories","Affiche événementielle","Affiche publicitaire","Affiche de formation","Affiche institutionnelle & sensibilisation","Identité visuelle (projet complet)","Carrousel réseaux sociaux","Publication réseaux sociaux","Flyer & dépliant","Logo & signature de marque","Packaging & étiquette","Brochure, catalogue & édition","Carte de visite & papeterie","Signalétique & enseigne","Présentation & portfolio","Illustration","Photographie & retouche","Projet multi-supports","Autre création","À classer"];
const MAX_FILE = 30 * 1024 * 1024;
const accepted = ".png,.jpg,.jpeg,.webp,.pdf,.docx,.txt,.md";

function sizeLabel(size:number|null){ if(!size)return "Taille inconnue"; return size>=1024*1024?(size/1024/1024).toFixed(1)+" Mo":Math.max(1,Math.round(size/1024))+" Ko"; }
function parseBatchClassification(value:unknown):any{
  let parsed=value;
  for(let attempt=0;attempt<3&&typeof parsed==="string";attempt++){
    try{parsed=JSON.parse(parsed);}catch{return {summary:parsed};}
  }
  return parsed&&typeof parsed==="object"?parsed:{summary:String(parsed??"")};
}
function visualText(value:any){return typeof value==="string"?value:value&&typeof value==="object"?JSON.stringify(value):String(value??"");}
function needsProjectSplit(summary:string,partialResults:unknown[]){return partialResults.length>1||/plusieurs projets|plusieurs identités|univers professionnels différents|projets distincts|collection variée|clients différents|plusieurs clients/i.test(summary);}
function readableProjectTitle(item:any,index:number,fileName:string){
  const raw=String(item?.projectTitle||"").replace(/[_-]+/g," ").trim();
  const generic=/^(modele alimente ia|modele alimente|modele|document|reference|projet|collection)$/i.test(raw);
  if(raw&&!generic)return raw;
  const summary=String(item?.summary||"");
  const named=[...summary.matchAll(/[«“'"]([^»”'"]{3,55})[»”'"]/g)].map(match=>match[1].trim()).filter(name=>!/^ce projet|ce document|le projet|la marque$/i.test(name));
  if(named.length)return named.slice(0,2).join(" · ");
  return fileName.replace(/\\.[^.]+$/,"")+" — sélection "+(index+1);
}

export default function Dashboard(){
  const [sessionReady,setSessionReady]=useState(false);
  const [user,setUser]=useState<any>(null);
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [authMode,setAuthMode]=useState<"login"|"signup">("login");
  const [authBusy,setAuthBusy]=useState(false);
  const [authMessage,setAuthMessage]=useState("");
  const [projects,setProjects]=useState<Project[]>([]);
  const [loading,setLoading]=useState(false);
  const [uploading,setUploading]=useState(false);
  const [uploadProgress,setUploadProgress]=useState("");
  const [uploadPercent,setUploadPercent]=useState(0);
  const [uploadPhase,setUploadPhase]=useState<"idle"|"upload"|"classify"|"done">("idle");
  const [retryingAsset,setRetryingAsset]=useState<string|null>(null);
  const [bulkReclassifying,setBulkReclassifying]=useState(false);
  const [projectTitle,setProjectTitle]=useState("");
  const [categoryFilter,setCategoryFilter]=useState("Toutes les catégories");
  const [search,setSearch]=useState("");
  const [error,setError]=useState("");
  const fileInput=useRef<HTMLInputElement>(null);
  const autoRetryStarted=useRef(false);
  const autoSplitStarted=useRef(false);

  useEffect(()=>{
    supabase.auth.getSession().then(({data})=>{setUser(data.session?.user??null);setSessionReady(true);});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>setUser(session?.user??null));
    return ()=>subscription.unsubscribe();
  },[]);

  const loadProjects=useCallback(async()=>{
    if(!user)return;
    setLoading(true);
    try{
      const {data,error:queryError}=await supabase.from("creative_projects").select("id,title,category,summary,status,created_at,selected_reference_asset_id,project_assets!project_assets_project_owner_fkey(id,file_name,file_size,mime_type,storage_path,created_at,tags,analysis)").eq("owner_id",user.id).order("created_at",{ascending:false});
      if(queryError)throw queryError;
      const rows=(data||[]) as Project[];
      const referenceIds=[...new Set(rows.map(project=>project.selected_reference_asset_id).filter((id):id is string=>!!id))];
      let referenceAssets:Asset[]=[];
      if(referenceIds.length){
        const {data:linkedAssets,error:linkedError}=await supabase.from("project_assets").select("id,file_name,file_size,mime_type,storage_path,created_at,tags,analysis").in("id",referenceIds).eq("owner_id",user.id);
        if(linkedError)throw linkedError;
        referenceAssets=(linkedAssets||[]) as Asset[];
      }
      const referenceById=new Map(referenceAssets.map(asset=>[asset.id,asset]));
      setProjects(rows.map(project=>({...project,referenceAsset:project.selected_reference_asset_id?referenceById.get(project.selected_reference_asset_id):undefined})));
      setError("");
    }catch(queryError){
      const message=queryError instanceof Error?queryError.message:"Erreur inconnue";
      setError("Impossible de charger la bibliothèque : "+message);
    }finally{setLoading(false);}
  },[user]);

  useEffect(()=>{if(user)void loadProjects();else setProjects([]);},[user,loadProjects]);

  const assetsFor=(project:Project)=>project.project_assets?.length?project.project_assets:project.referenceAsset?[project.referenceAsset]:[];
  const libraryAssets=useMemo(()=>{const unique=new Map<string,Asset>();for(const project of projects)for(const asset of assetsFor(project))unique.set(asset.id,asset);return [...unique.values()];},[projects]);
  const totals=useMemo(()=>({projects:projects.length,assets:libraryAssets.length,analyzed:libraryAssets.filter(asset=>asset.analysis?.status==="completed").length,pending:libraryAssets.filter(asset=>asset.analysis?.status!=="completed").length}),[projects,libraryAssets]);
  const visible=useMemo(()=>projects.filter(p=>(categoryFilter==="Toutes les catégories"||p.category===categoryFilter||p.project_assets.some(a=>a.analysis?.category===categoryFilter))&&(p.title+" "+p.category+" "+(p.summary||"")+" "+p.project_assets.map(a=>a.file_name+" "+(a.analysis?.category||"")+" "+(a.tags||[]).join(" ")).join(" ")).toLowerCase().includes(search.toLowerCase())),[projects,search,categoryFilter]);

  const authenticate=async()=>{
    setAuthBusy(true);setAuthMessage("");setError("");
    try{
      const result=authMode==="login"
        ? await supabase.auth.signInWithPassword({email:email.trim(),password})
        : await supabase.auth.signUp({email:email.trim(),password});
      if(result.error)throw result.error;
      if(authMode==="signup"&&!result.data.session)setAuthMessage("Compte créé. Vérifiez votre boîte mail si Supabase demande une confirmation, puis connectez-vous.");
      else setAuthMessage("Connexion réussie.");
    }catch(e){setAuthMessage(e instanceof Error?e.message:"Connexion impossible.");}
    finally{setAuthBusy(false);}
  };

  const splitDetectedProjects=async(projectId:string,asset:{id:string;file_name:string;analysis?:any},summary:string,partialResults:string[])=>{
    if(!user||!partialResults.length||!needsProjectSplit(summary,partialResults))return;
    const {data:{session}}=await supabase.auth.getSession();
    if(!session?.access_token)throw new Error("Session expirée. Reconnectez-vous pour organiser les projets.");
    const response=await fetch("/api/split-projects",{method:"POST",headers:{"Content-Type":"application/json",authorization:"Bearer "+session.access_token},body:JSON.stringify({summary,partialResults})});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Séparation des projets impossible.");
    const candidates=Array.isArray(result.projects)?result.projects:[];
    if(!candidates.length)throw new Error("Aucun nom de projet fiable n’a été retourné. Les analyses originales restent conservées et pourront être relancées.");
    const names:string[]=[];
    const {data:parent}=await supabase.from("creative_projects").select("title").eq("id",projectId).eq("owner_id",user.id).single();
    const parentTitle=String(parent?.title||"");
    if(/^(modèle alimenté ia|modele alimente ia|document|collection)$/i.test(parentTitle.trim())){
      const sourceTitle=asset.file_name.replace(/\.[^.]+$/,"").slice(0,72);
      await supabase.from("creative_projects").update({title:"Collection multi-projets — "+sourceTitle}).eq("id",projectId).eq("owner_id",user.id);
    }
    for(const candidate of candidates){
      const title=String(candidate.title||"").trim();
      const key=title.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ");
      if(!title||title.toLocaleLowerCase("fr")===parentTitle.toLocaleLowerCase("fr")||names.some(name=>name.toLocaleLowerCase("fr")===title.toLocaleLowerCase("fr")))continue;
      if(/^(modele alimente ia|modele alimente|document|collection|projet|reference)$/i.test(key))continue;
      names.push(title);
      const {data:existing,error:findError}=await supabase.from("creative_projects").select("id,summary,category,selected_reference_asset_id").eq("owner_id",user.id).ilike("title",title).limit(1).maybeSingle();
      if(findError)throw findError;
      const mergedSummary=existing?.summary?.includes(candidate.summary)?existing.summary:[existing?.summary,candidate.summary].filter(Boolean).join("\n\n").slice(0,12000);
      if(existing){
        const {error:updateError}=await supabase.from("creative_projects").update({category:candidate.category||existing.category,summary:mergedSummary,selected_reference_asset_id:existing.selected_reference_asset_id||asset.id,}).eq("id",existing.id).eq("owner_id",user.id);
        if(updateError)throw updateError;
      }else{
        const {error:createError}=await supabase.from("creative_projects").insert({owner_id:user.id,title,brief:"",workflow_mode:"both_auto",status:"archived",category:candidate.category||"Autre création",summary:candidate.summary||"",selected_reference_asset_id:asset.id,creative_constraints:{sourceProjectId:projectId,sourceFileName:asset.file_name,tags:candidate.tags||[],visualDNA:candidate.visualDNA||""}});
        if(createError)throw createError;
      }
    }
    const {data:currentAsset,error:readAssetError}=await supabase.from("project_assets").select("analysis").eq("id",asset.id).eq("owner_id",user.id).single();
    if(readAssetError)throw readAssetError;
    const visualDNA=partialResults.map((raw,index)=>{const item=parseBatchClassification(raw);return "Lot "+(index+1)+" : "+visualText(item.visualDNA||item.summary||"");}).filter(value=>!value.endsWith(": ")).join("\n\n").slice(0,12000);
    const {error:markError}=await supabase.from("project_assets").update({analysis:{...(currentAsset?.analysis||{}),summary,visualDNA,projectsSplitAt:new Date().toISOString(),detectedProjects:names}}).eq("id",asset.id).eq("owner_id",user.id);
    if(markError)throw markError;
    await loadProjects();
  };

  const uploadReferences=async(files:FileList|null)=>{
    if(!files||!user||!files.length)return;
    const selected=Array.from(files);
    const invalid=selected.find(f=>f.size>MAX_FILE);
    if(invalid){setError(invalid.name+" dépasse la limite de 30 Mo.");return;}
    const totalBytes=selected.reduce((sum,file)=>sum+file.size,0);
    let completedBytes=0;
    let projectId:string|undefined;
    let savedCount=0;
    setUploading(true);setError("");setUploadPercent(0);setUploadPhase("upload");
    setUploadProgress("Préparation de votre dossier de références…");
    try{
      const title=projectTitle.trim()||selected[0].name.split(".").slice(0,-1).join(".")+(selected.length>1?" — collection":"");
      const {data:project,error:projectError}=await supabase.from("creative_projects").insert({owner_id:user.id,title,brief:"",workflow_mode:"both_auto",status:"archived",category:"À classer",summary:"Analyse automatique en attente."}).select("id").single();
      if(projectError||!project)throw projectError||new Error("Projet non créé.");
      projectId=project.id;
      let stagingAssigned=false;
      const projectIdsByTitle=new Map<string,string>();
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token)throw new Error("Votre session a expiré. Reconnectez-vous.");
      const supabaseUrl=process.env.NEXT_PUBLIC_SUPABASE_URL!;
      const apiKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
      const parsedUrl=new URL(supabaseUrl);
      const storageHost=parsedUrl.hostname.replace(".supabase.co",".storage.supabase.co");
      const tusEndpoint=parsedUrl.protocol+"//"+storageHost+"/storage/v1/upload/resumable";
      const classifications:Classification[]=[];
      for(let i=0;i<selected.length;i++){
        const file=selected[i];
        setUploadPhase("upload");
        setUploadProgress("Envoi du fichier "+(i+1)+"/"+selected.length+" : "+file.name);
        const safeName=file.name.replace(/[^a-zA-Z0-9._-]+/g,"-");
        const path=user.id+"/"+project.id+"/"+crypto.randomUUID()+"-"+safeName;
        await new Promise<void>((resolve,reject)=>{
          const upload=new Upload(file,{
            endpoint:tusEndpoint,
            retryDelays:[0,2000,5000,10000,20000],
            headers:{authorization:"Bearer "+session.access_token,apikey:apiKey},
            metadata:{bucketName:"studio-assets",objectName:path,contentType:file.type||"application/octet-stream",cacheControl:"3600"},
            uploadDataDuringCreation:true,
            removeFingerprintOnSuccess:true,
            chunkSize:6*1024*1024,
            onError:(uploadError)=>reject(uploadError),
            onProgress:(bytesUploaded)=>{
              const percent=totalBytes?Math.min(99,Math.round(((completedBytes+bytesUploaded)/totalBytes)*100)):0;
              setUploadPercent(percent);
              setUploadProgress("Envoi "+(i+1)+"/"+selected.length+" · "+file.name+" · "+percent+" %");
            },
            onSuccess:()=>resolve()
          });
          upload.findPreviousUploads().then(previous=>{
            if(previous.length)upload.resumeFromPreviousUpload(previous[0]);
            upload.start();
          }).catch(reject);
        });
        completedBytes+=file.size;
        setUploadPercent(totalBytes?Math.round((completedBytes/totalBytes)*100):100);
        const {data:asset,error:assetError}=await supabase.from("project_assets").insert({project_id:project.id,owner_id:user.id,asset_role:"reference",file_name:file.name,storage_path:path,mime_type:file.type||"application/octet-stream",file_size:file.size,tags:["reference","archive","analyse-en-cours"],analysis:{status:"pending"}}).select("id").single();
        if(assetError||!asset)throw assetError||new Error("Fichier envoyé mais fiche de référence non créée.");
        savedCount++;
        setUploadPhase("classify");
        setUploadProgress("Fichier enregistré. Gemini analyse et classe : "+file.name);
        try{
          const {data:signed,error:signedError}=await supabase.storage.from("studio-assets").createSignedUrl(path,600);
          if(signedError||!signed?.signedUrl)throw signedError||new Error("Lien temporaire de lecture indisponible.");
          const partialResults:string[]=[];
          let totalBatches=1;
          let imageCount=0;
          let model="gemini-3.5-flash-lite";
          for(let batchIndex=0;batchIndex<totalBatches;batchIndex++){
            setUploadPercent(Math.round(((batchIndex+1)/Math.max(totalBatches,1))*100));
            setUploadProgress("Analyse visuelle "+(batchIndex+1)+"/"+totalBatches+" · "+file.name+" · conservation de chaque lot");
            const response=await fetch("/api/classify-reference",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fileUrl:signed.signedUrl,fileName:file.name,fileType:file.type||"application/octet-stream",batchIndex})});
            const result=await response.json();
            if(!response.ok)throw new Error(result.error||"Classement automatique indisponible.");
            totalBatches=Number(result.totalBatches)||1;
            imageCount=Number(result.imageCount)||0;
            model=String(result.model||model);
            partialResults[batchIndex]=String(result.batchResult||"");
            const {error:progressError}=await supabase.from("project_assets").update({analysis:{status:batchIndex+1===totalBatches?"processing":"processing",totalBatches,imageCount,completedBatches:Array.from({length:partialResults.filter(Boolean).length},(_,index)=>index),partialResults:[...partialResults],model,progress:"Lot "+(batchIndex+1)+"/"+totalBatches}}).eq("id",asset.id).eq("owner_id",user.id);
            if(progressError)throw progressError;
          }
          const parsed=partialResults.map(value=>parseBatchClassification(value));
          const primary=parsed.find(item=>item&&typeof item==="object")||{};
          const validCategories=["Affiche événementielle","Affiche publicitaire","Affiche de formation","Affiche institutionnelle & sensibilisation","Identité visuelle (projet complet)","Carrousel réseaux sociaux","Publication réseaux sociaux","Flyer & dépliant","Logo & signature de marque","Packaging & étiquette","Brochure, catalogue & édition","Carte de visite & papeterie","Signalétique & enseigne","Présentation & portfolio","Illustration","Photographie & retouche","Projet multi-supports","Autre création"];
          const categories=[...new Set(parsed.map(item=>String(item.category||"")).filter(value=>validCategories.includes(value)))];
          const tags=[...new Set(parsed.flatMap(item=>Array.isArray(item.tags)?item.tags.filter((tag:unknown)=>typeof tag==="string"):[]))].slice(0,30);
          const classificationSummary=parsed.map((item,index)=>"Analyse visuelle "+(index+1)+" : "+visualText(item.summary||item.visualDNA||"")).filter(value=>!value.endsWith(": ")).join("\n\n").slice(0,12000);
          const classification:Classification={
            category:needsProjectSplit(classificationSummary,partialResults)?"Projet multi-supports":categories.includes("Identité visuelle (projet complet)")?"Identité visuelle (projet complet)":categories.length===1?categories[0]:categories.length>1?"Projet multi-supports":"Autre création",
            projectTitle:String(primary.projectTitle||file.name.replace(/\.[^.]+$/,"")),
            summary:classificationSummary,
            tags,visualDNA:parsed.map((item,index)=>"Lot "+(index+1)+" : "+visualText(item.visualDNA||item.summary||"")).filter(value=>!value.endsWith(": ")).join("\n\n").slice(0,12000),
            model,imageCount,analyzedBatches:totalBatches,partialResults:[...partialResults]
          };
          classifications.push(classification);
          const {error:updateAssetError}=await supabase.from("project_assets").update({tags:["reference","archive",...classification.tags],analysis:{status:"completed",category:classification.category,projectTitle:classification.projectTitle,summary:classification.summary,visualDNA:classification.visualDNA,model:classification.model,imageCount,analyzedBatches:totalBatches,completedBatches:Array.from({length:totalBatches},(_,index)=>index),partialResults:[...partialResults],analyzedAt:new Date().toISOString()}}).eq("id",asset.id).eq("owner_id",user.id);
          if(updateAssetError)throw updateAssetError;
          const detectedTitle=(projectTitle.trim()||classification.projectTitle||title).trim();
          const titleKey=detectedTitle.toLocaleLowerCase("fr").replace(/\s+/g," ");
          let targetProjectId=projectIdsByTitle.get(titleKey)||"";
          if(!targetProjectId){
            const {data:existing,error:existingError}=await supabase.from("creative_projects").select("id,title,category,summary").eq("owner_id",user.id).ilike("title",detectedTitle).limit(10);
            if(existingError)throw existingError;
            const matching=existing?.find(item=>item.id!==project.id);
            if(matching)targetProjectId=matching.id;
            else if(!stagingAssigned){
              targetProjectId=project.id;
              stagingAssigned=true;
              const {error:titleError}=await supabase.from("creative_projects").update({title:detectedTitle}).eq("id",project.id).eq("owner_id",user.id);
              if(titleError)throw titleError;
            }else{
              const {data:createdProject,error:createProjectError}=await supabase.from("creative_projects").insert({owner_id:user.id,title:detectedTitle,brief:"",workflow_mode:"both_auto",status:"archived",category:"À classer",summary:"Analyse automatique en cours."}).select("id").single();
              if(createProjectError||!createdProject)throw createProjectError||new Error("Projet détecté non créé.");
              targetProjectId=createdProject.id;
            }
            projectIdsByTitle.set(titleKey,targetProjectId);
          }
          if(targetProjectId!==project.id){
            const {error:moveError}=await supabase.from("project_assets").update({project_id:targetProjectId}).eq("id",asset.id).eq("owner_id",user.id);
            if(moveError)throw moveError;
          }
          const {data:targetProject,error:targetError}=await supabase.from("creative_projects").select("category,summary").eq("id",targetProjectId).eq("owner_id",user.id).single();
          if(targetError||!targetProject)throw targetError||new Error("Projet de référence introuvable.");
          const mergedCategory=targetProject.category==="À classer"||!targetProject.category?classification.category:targetProject.category==="Identité visuelle (projet complet)"||classification.category==="Identité visuelle (projet complet)"?"Identité visuelle (projet complet)":targetProject.category===classification.category?targetProject.category:"Projet multi-supports";
          const mergedSummary=[targetProject.summary,classification.summary].filter(Boolean).join("\n\n").slice(0,12000);
          const {error:saveProjectError}=await supabase.from("creative_projects").update({title:detectedTitle,category:mergedCategory,summary:mergedSummary}).eq("id",targetProjectId).eq("owner_id",user.id);
          if(saveProjectError)throw saveProjectError;
          if(classification.partialResults?.length){try{await splitDetectedProjects(targetProjectId,{id:asset.id,file_name:file.name},classification.summary,classification.partialResults);}catch(splitError){setError("Le classement principal est enregistré, mais la séparation des projets détectés sera à relancer : "+(splitError instanceof Error?splitError.message:"erreur inconnue"));}}
          setUploadProgress("Classé dans « "+detectedTitle+" » · "+imageCount+" visuel(s) · "+totalBatches+" lot(s) · "+file.name);
        }catch(classificationError){
          const message=classificationError instanceof Error?classificationError.message:"Analyse non disponible.";
          await supabase.from("project_assets").update({tags:["reference","archive","a-classer"],analysis:{status:"failed",error:message}}).eq("id",asset.id);
          const previousCategories=[...new Set(classifications.map(item=>item.category))];
          const previousSummary=classifications.map(item=>item.summary).filter(Boolean).join("\n\n");
          await supabase.from("creative_projects").update({category:previousCategories.length===1?previousCategories[0]:previousCategories.length>1?"Projet multi-supports":"À classer",summary:(previousSummary?previousSummary+"\n\n":"")+"Classement à relancer pour "+file.name+" : "+message}).eq("id",project.id);
          setError("Le fichier est bien enregistré, mais Gemini n’a pas pu le classer : "+message);
        }
      }
      setUploadPercent(100);setUploadPhase("done");
      setUploadProgress(savedCount+" fichier(s) enregistré(s) dans la bibliothèque. Classement terminé ou à relancer pour les fichiers en erreur.");
      if(!stagingAssigned){const {count:remainingAssets}=await supabase.from("project_assets").select("id",{count:"exact",head:true}).eq("project_id",project.id).eq("owner_id",user.id);if(!remainingAssets)await supabase.from("creative_projects").delete().eq("id",project.id).eq("owner_id",user.id);}
      setProjectTitle("");
      setUploading(false);
      void loadProjects();
    }catch(e){
      const message=e instanceof Error?e.message:"Échec de l'import.";
      setError(message+(savedCount?" Les fichiers déjà enregistrés sont conservés dans la bibliothèque.":""));
      setUploadProgress(savedCount?savedCount+" fichier(s) déjà enregistré(s).":"Import interrompu.");
      if(projectId&&savedCount===0)await supabase.from("creative_projects").delete().eq("id",projectId);
      setUploading(false);
      void loadProjects();
    }finally{
      setUploading(false);
      if(fileInput.current)fileInput.current.value="";
    }
  };

  const retryAnalysis=async(project:Project,asset:Asset,forceReclassification=false)=>{
    if(!user||(!forceReclassification&&retryingAsset))return;
    setRetryingAsset(asset.id);setError("");
    const previous=asset.analysis||{};
    const completedBatches:number[]=forceReclassification?[]:Array.isArray(previous.completedBatches)?previous.completedBatches:[];
    const partialResults:string[]=forceReclassification?[]:Array.isArray(previous.partialResults)?previous.partialResults:[];
    let totalBatches=Number(previous.totalBatches)||0;
    let imageCount=Number(previous.imageCount)||0;
    const results=[...partialResults];
    if(forceReclassification){totalBatches=0;imageCount=0;}
    try{
      const {data:signed,error:signedError}=await supabase.storage.from("studio-assets").createSignedUrl(asset.storage_path,600);
      if(signedError||!signed?.signedUrl)throw signedError||new Error("Lien temporaire de lecture indisponible.");
      for(let batchIndex=0;batchIndex<(totalBatches||1);batchIndex++){
        if(completedBatches.includes(batchIndex))continue;
        setUploadPhase("classify");
        setUploadPercent(Math.round(((completedBatches.length+1)/Math.max(totalBatches||1,1))*100));
        setUploadProgress("Analyse du lot "+(batchIndex+1)+(totalBatches?"/"+totalBatches:"")+" · "+asset.file_name+" · reprise sans refaire les lots terminés");
        const response=await fetch("/api/classify-reference",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fileUrl:signed.signedUrl,fileName:asset.file_name,fileType:asset.mime_type||"application/octet-stream",batchIndex})});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||"Analyse automatique indisponible.");
        totalBatches=Number(result.totalBatches)||1;
        imageCount=Number(result.imageCount)||0;
        results[batchIndex]=String(result.batchResult||"");
        completedBatches.push(batchIndex);
        const {error:progressError}=await supabase.from("project_assets").update({analysis:{status:"processing",totalBatches,imageCount,completedBatches,partialResults:results,model:result.model,progress:"Lot "+completedBatches.length+"/"+totalBatches}}).eq("id",asset.id).eq("owner_id",user.id);
        if(progressError)throw progressError;
        await loadProjects();
      }
      const parsed=results.map(value=>{try{return JSON.parse(value)}catch{return {summary:value}}}).filter(Boolean);
      const primary=parsed.find(item=>item&&typeof item==="object")||{};
      const validCategories=["Affiche événementielle","Affiche publicitaire","Affiche de formation","Affiche institutionnelle & sensibilisation","Identité visuelle (projet complet)","Carrousel réseaux sociaux","Publication réseaux sociaux","Flyer & dépliant","Logo & signature de marque","Packaging & étiquette","Brochure, catalogue & édition","Carte de visite & papeterie","Signalétique & enseigne","Présentation & portfolio","Illustration","Photographie & retouche","Projet multi-supports","Autre création"];
      const categories=parsed.map(item=>item.category).filter((value):value is string=>typeof value==="string"&&validCategories.includes(value));
      const tags=[...new Set(parsed.flatMap(item=>Array.isArray(item.tags)?item.tags.filter((tag:unknown)=>typeof tag==="string"):[]))].slice(0,30);
      const summary=parsed.map((item,index)=>"Analyse visuelle "+(index+1)+" : "+visualText(item.summary||item.visualDNA||"")).filter(value=>!value.endsWith(": ")).join("\n\n").slice(0,12000);
      const category=needsProjectSplit(summary,results)?"Projet multi-supports":categories.includes("Identité visuelle (projet complet)")?"Identité visuelle (projet complet)":categories.length>1?"Projet multi-supports":categories[0]||"Autre création";
      const visualDNA=parsed.map((item,index)=>"Lot "+(index+1)+" : "+visualText(item.visualDNA||item.summary||"")).filter(value=>!value.endsWith(": ")).join("\n\n").slice(0,12000);
      const classification={category,tags,summary,visualDNA,model:previous.model||"gemini-3.5-flash-lite",imageCount,analyzedBatches:totalBatches};
      const {error:updateError}=await supabase.from("project_assets").update({tags:["reference","archive",...tags],analysis:{status:"completed",...classification,completedBatches,partialResults:results,analyzedAt:new Date().toISOString()}}).eq("id",asset.id).eq("owner_id",user.id);
      if(updateError)throw updateError;
      const otherAssets=project.project_assets.filter(item=>item.id!==asset.id&&item.analysis?.status==="completed");
      const projectCategories=[...new Set(otherAssets.map(item=>item.analysis?.category).filter(Boolean).concat(category))];
      const summaries=otherAssets.map(item=>item.analysis?.summary).filter(Boolean);
      summaries.push(summary);
      const {error:projectError}=await supabase.from("creative_projects").update({title:project.title==="modèle alimenté IA"||project.title==="À classer"?String(primary.projectTitle||project.title):project.title,category:projectCategories.includes("Identité visuelle (projet complet)")?"Identité visuelle (projet complet)":projectCategories.length===1?projectCategories[0]:"Projet multi-supports",summary:summaries.join("\n\n").slice(0,12000)}).eq("id",project.id).eq("owner_id",user.id);
      if(projectError)throw projectError;
      if(results.length>1&&needsProjectSplit(summary,results)){try{await splitDetectedProjects(project.id,{id:asset.id,file_name:asset.file_name},summary,results);}catch(splitError){setError("Classement mis à jour, mais certains projets du document restent à organiser : "+(splitError instanceof Error?splitError.message:"erreur inconnue"));}}
      await loadProjects();
      setUploadProgress("Analyse terminée : "+asset.file_name+" · "+imageCount+" visuel(s) extrait(s), "+totalBatches+" lot(s) analysé(s).");
      setUploadPhase("done");
    }catch(e){
      const message=e instanceof Error?e.message:"Échec de l’analyse.";
      await supabase.from("project_assets").update({tags:["reference","archive","a-classer"],analysis:{status:"failed",error:message,totalBatches, imageCount,completedBatches,partialResults:results}}).eq("id",asset.id).eq("owner_id",user.id);
      setError("L’analyse de "+asset.file_name+" n’a pas abouti : "+message+" Les lots déjà analysés sont conservés ; la prochaine reprise continuera au lot restant.");
      await loadProjects();
    }finally{setRetryingAsset(null);}
  };

  const reclassifyLibrary=async()=>{
    if(!user||bulkReclassifying||retryingAsset)return;
    const queue=libraryAssets.map(asset=>({asset,project:projects.find(project=>project.project_assets.some(item=>item.id===asset.id))||projects.find(project=>project.selected_reference_asset_id===asset.id)||projects[0]})).filter(item=>!!item.project);
    if(!queue.length){setError("Aucun fichier archivé à reclasser.");return;}
    setBulkReclassifying(true);setError("");
    let completed=0;
    try{
      for(const item of queue){
        setUploadProgress("Reclassement de la bibliothèque · "+(completed+1)+"/"+queue.length+" · "+item.asset.file_name);
        setUploadPhase("classify");
        await retryAnalysis(item.project,item.asset,true);
        completed++;
      }
      setUploadPhase("done");
      setUploadProgress("Reclassement terminé · "+completed+" fichier(s) traité(s). Les fichiers et leurs liens cloud ont été conservés.");
      await loadProjects();
    }finally{setBulkReclassifying(false);}
  };

  useEffect(()=>{
    if(!user||loading||retryingAsset||autoRetryStarted.current)return;
    const targetProject=projects.find(project=>project.project_assets.some(asset=>asset.file_name.toLowerCase()==="modèle alimenté ia.docx"&&(asset.analysis?.status==="failed"||asset.analysis?.status==="processing")));
    const targetAsset=targetProject?.project_assets.find(asset=>asset.file_name.toLowerCase()==="modèle alimenté ia.docx"&&(asset.analysis?.status==="failed"||asset.analysis?.status==="processing"));
    if(!targetProject||!targetAsset)return;
    autoRetryStarted.current=true;
    setUploadPhase("classify");
    setUploadProgress("Reprise automatique de l’analyse du document Word archivé…");
    void retryAnalysis(targetProject,targetAsset);
  },[user,loading,retryingAsset,projects]);

  useEffect(()=>{
    if(!user||loading||autoSplitStarted.current)return;
    const candidate=projects.flatMap(project=>project.project_assets.map(asset=>({project,asset}))).find(({asset})=>asset.analysis?.status==="completed"&&Array.isArray(asset.analysis?.partialResults)&&needsProjectSplit(asset.analysis?.summary||"",asset.analysis.partialResults)&&!asset.analysis.projectsSplitAt);
    if(!candidate)return;
    autoSplitStarted.current=true;
    setUploadPhase("classify");
    setUploadProgress("Organisation automatique des projets détectés dans le document archivé…");
    void splitDetectedProjects(candidate.project.id,candidate.asset,candidate.asset.analysis?.summary||"",candidate.asset.analysis.partialResults).then(()=>{
      setUploadPhase("done");
      setUploadProgress("Les projets distincts du document ont été identifiés et ajoutés à la bibliothèque.");
    }).catch(splitError=>{
      autoSplitStarted.current=false;
      setError("La séparation des projets archivés n’a pas abouti : "+(splitError instanceof Error?splitError.message:"erreur inconnue"));
    });
  },[user,loading,projects]);

  const reuse=async(asset:Asset,projectTitle?:string,projectCategory?:string,projectSummary?:string)=>{
    setError("");
    const params=new URLSearchParams({referenceName:asset.file_name});
    if(!projectSummary){
      const {data,error:signedError}=await supabase.storage.from("studio-assets").createSignedUrl(asset.storage_path,300);
      if(signedError||!data?.signedUrl){setError(signedError?.message||"Lien temporaire indisponible.");return;}
      params.set("referenceUrl",data.signedUrl);
    }
    if(projectTitle)params.set("referenceTitle",projectTitle);
    if(projectCategory)params.set("referenceCategory",projectCategory);
    if(projectSummary)params.set("referenceSummary",projectSummary.slice(0,12000));
    window.location.href="/?"+params.toString();
  };

  const deleteProject=async(project:Project)=>{
    if(!window.confirm("Supprimer ce projet et tous ses fichiers de référence ?"))return;
    setError("");
    const paths=project.project_assets.map(a=>a.storage_path);
    if(paths.length){const {error:removeError}=await supabase.storage.from("studio-assets").remove(paths);if(removeError){setError(removeError.message);return;}}
    const {error:deleteError}=await supabase.from("creative_projects").delete().eq("id",project.id);
    if(deleteError)setError(deleteError.message);else await loadProjects();
  };

  if(!sessionReady)return <main className="dashboard-shell"><div className="dashboard-loading"><LoaderCircle className="spin"/> Préparation de votre espace…</div></main>;

  if(!user)return <main className="dashboard-shell"><nav className="dashboard-nav"><a href="/" className="dashboard-brand"><span><Aperture size={20}/></span>my studio</a><a href="/" className="dashboard-back"><ArrowLeft size={15}/> Atelier de création</a></nav><section className="auth-card"><div className="dash-kicker">ESPACE PERSONNEL · MY STUDIO</div><h1>{authMode==="login"?"Retrouvez votre bibliothèque.":"Créer votre espace studio."}</h1><p>Vos anciens projets, documents et références seront conservés en ligne dans votre bibliothèque privée.</p><form onSubmit={e=>{e.preventDefault();void authenticate();}}><label>Adresse e-mail</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="votre@email.com" required/><label>Mot de passe</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Au moins 8 caractères" minLength={8} required/><button className="dash-primary" disabled={authBusy}>{authBusy?<LoaderCircle className="spin" size={16}/>:null}{authMode==="login"?"Se connecter":"Créer mon compte"}</button></form>{authMessage&&<div className="dash-message">{authMessage}</div>}<button className="auth-switch" onClick={()=>{setAuthMode(authMode==="login"?"signup":"login");setAuthMessage("");}}>{authMode==="login"?"Première visite ? Créer mon compte":"J’ai déjà un compte — me connecter"}</button></section></main>;

  return <main className="dashboard-shell studio-dashboard">
    <aside className="studio-sidebar">
      <a href="/" className="dashboard-brand"><span><Aperture size={20}/></span>my studio</a>
      <div className="studio-side-label">ESPACE DE TRAVAIL</div>
      <a className="studio-side-link active" href="#overview"><FolderKanban size={17}/> Accueil</a>
      <a className="studio-side-link" href="/"><Plus size={17}/> Nouveau projet</a>
      <a className="studio-side-link" href="#library"><Archive size={17}/> Bibliothèque</a>
      <a className="studio-side-link" href="#import"><CloudUpload size={17}/> Importer des références</a>
      <a className="studio-side-link" href="#library"><FolderOpen size={17}/> Projets</a>
      <a className="studio-side-link" href="#account"><Target size={17}/> Compte & stockage</a>
      <div className="studio-side-note"><Target size={19}/><b>Notre objectif</b><p>Construire une mémoire graphique fiable pour créer avec cohérence, précision et une vraie direction artistique.</p></div>
      <div className="studio-side-bottom"><span className="studio-online-dot"/> CLOUD PRIVÉ ET SÉCURISÉ</div>
    </aside>
    <div className="studio-main">
      <header className="studio-topbar"><div><span>MY STUDIO</span><b> / Espace de travail</b></div><div className="studio-user"><span>{user.email}</span><a className="studio-top-action" href="/"><Plus size={14}/> Nouveau projet</a><button onClick={()=>supabase.auth.signOut()}><LogOut size={15}/> Déconnexion</button></div></header>
      <nav className="studio-mobile-nav" aria-label="Navigation du studio"><a href="#overview"><FolderKanban size={15}/>Accueil</a><a href="/"><Plus size={15}/>Créer</a><a href="#library"><Archive size={15}/>Bibliothèque</a><a href="#import"><CloudUpload size={15}/>Importer</a><a href="#account"><Target size={15}/>Compte</a></nav>
      <section className="studio-welcome" id="overview"><div><div className="dash-kicker">VOTRE ESPACE DE CRÉATION</div><h1>Bonjour, bienvenue dans votre studio.</h1><p>Organisez vos références, retrouvez vos projets et construisez progressivement votre univers graphique.</p></div><a href="/" className="studio-create-link"><Plus size={16}/> Ouvrir l’atelier <ArrowRight size={15}/></a></section>
      <section className="studio-objective"><div className="studio-objective-icon"><Target size={22}/></div><div><span>NOTRE OBJECTIF</span><h2>Faire de vos anciens projets une véritable bibliothèque d’inspiration exploitable.</h2><p>My Studio analyse vos documents pour identifier leur catégorie, leur composition, leur typographie, leurs couleurs et leur signature visuelle. Ces références pourront ensuite guider vos nouvelles créations.</p></div><div className="studio-objective-mark">01</div></section>
      <section className="studio-metrics"><article><span><FolderKanban size={17}/> PROJETS ARCHIVÉS</span><b>{totals.projects}</b><small>Collections enregistrées</small></article><article><span><Database size={17}/> FICHIERS DE RÉFÉRENCE</span><b>{totals.assets}</b><small>Documents dans votre cloud</small></article><article><span><Sparkles size={17}/> RÉFÉRENCES ANALYSÉES</span><b>{totals.analyzed}</b><small>Analyses Gemini terminées</small></article><article><span><Clock3 size={17}/> À CLASSER</span><b>{totals.pending}</b><small>Fichiers à vérifier ou relancer</small></article></section>
      <section className="studio-work-grid">
        <section className="dash-upload studio-upload" id="import"><div className="studio-section-head"><div><div className="dash-kicker">ENRICHIR VOTRE BIBLIOTHÈQUE</div><h2>Ajouter des références</h2><p>Importez vos affiches, identités visuelles, logos, documents Word, PDF ou images. Aucun brief n’est nécessaire.</p></div><span className="dash-upload-icon"><CloudUpload size={22}/></span></div>
          <div className="dash-upload-fields"><label><span>NOM DU PROJET <small>Facultatif</small></span><input value={projectTitle} onChange={e=>setProjectTitle(e.target.value)} placeholder="Ex. : Identité visuelle — Mois vert"/></label><button className="dash-primary" disabled={uploading} onClick={()=>fileInput.current?.click()}>{uploading?<LoaderCircle className="spin" size={16}/>:<Plus size={16}/>} {uploading?"Import en cours…":"Sélectionner les fichiers"}</button><input ref={fileInput} hidden type="file" multiple accept={accepted} onChange={e=>void uploadReferences(e.target.files)}/></div>
          <div className="dash-upload-foot"><span>30 Mo maximum par fichier</span><span>Stockage cloud privé</span></div>
          {uploadProgress&&<div className={"dash-progress "+(uploadPhase==="done"?"is-done":"")}><div className="dash-progress-copy"><span>{uploadPhase==="classify"?"ANALYSE GEMINI":uploadPhase==="done"?"IMPORT TERMINÉ":"TRANSFERT DES FICHIERS"}</span><b>{uploadPercent}%</b></div><div className="dash-progress-track"><i style={{width:uploadPercent+"%"}}/></div><p>{uploadProgress}</p>{uploadPhase==="classify"&&<small>Le fichier est enregistré. L’analyse de son contenu est en cours.</small>}{uploadPhase==="done"&&<small>Vous pouvez maintenant retrouver ce fichier dans votre bibliothèque.</small>}</div>}
        </section>
        <aside className="studio-guide"><div className="studio-guide-icon"><Sparkles size={19}/></div><div className="dash-kicker">COMMENT ÇA FONCTIONNE</div><h3>Votre mémoire graphique, organisée automatiquement.</h3><ol><li><b>Importez</b><span>Ajoutez vos anciens projets et documents.</span></li><li><b>Analysez</b><span>Gemini identifie les caractéristiques graphiques.</span></li><li><b>Réutilisez</b><span>Retrouvez une référence et envoyez-la à l’atelier.</span></li></ol></aside>
      </section>
      {error&&<div className="dash-error">{error}</div>}
      <section className="dash-library studio-library" id="library"><div className="dash-library-head"><div><div className="dash-kicker">VOTRE ARCHIVE CRÉATIVE</div><h2>Bibliothèque de projets</h2><p>Explorez, filtrez et réutilisez les références enregistrées.</p></div><div className="dash-library-tools"><button className="dash-primary" type="button" onClick={()=>void reclassifyLibrary()} disabled={bulkReclassifying||uploading||retryingAsset!==null}>{bulkReclassifying?<LoaderCircle className="spin" size={15}/>:<Sparkles size={15}/>} {bulkReclassifying?"Reclassement…":"Reclasser toute la bibliothèque"}</button><select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}>{CATEGORIES.map(category=><option key={category} value={category}>{category}</option>)}</select><div className="dash-search"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Rechercher…"/></div></div></div>
        {loading?<div className="dashboard-loading"><LoaderCircle className="spin"/> Chargement de la bibliothèque…</div>:visible.length===0?<div className="dash-empty"><FolderOpen size={28}/><b>{search?"Aucun résultat":"Votre bibliothèque est prête."}</b><span>{search?"Essayez un autre terme.":"Vos premiers projets apparaîtront ici après importation."}</span></div>:<div className="dash-project-grid">{visible.map(project=><article className="dash-project" key={project.id}><div className="dash-project-top"><span><Archive size={16}/></span><button title="Supprimer le projet" onClick={()=>void deleteProject(project)}><Trash2 size={15}/></button></div><h3>{project.title}</h3><div className="dash-category"><Tags size={12}/>{project.category||"À classer"}</div>{project.summary&&<p className="dash-project-summary">{project.summary}</p>}<div className="dash-project-meta">{assetsFor(project).length} fichier(s) · {new Date(project.created_at).toLocaleDateString("fr-FR")}</div><div className="dash-assets">{assetsFor(project).map(asset=><div className="dash-asset" key={asset.id}><span className="dash-asset-icon">{asset.mime_type?.startsWith("image/")?<ImageIcon size={15}/>:<FileImage size={15}/>}</span><span><b>{asset.file_name}</b><small>{sizeLabel(asset.file_size)} · {asset.analysis?.status==="completed"?"Analysé par Gemini · "+(asset.analysis?.imageCount??0)+" image(s) · "+(asset.analysis?.analyzedBatches||asset.analysis?.completedBatches?.length||1)+" lot(s)":asset.analysis?.status==="failed"?"Archivé · analyse à relancer":"Analyse en attente"}</small><em className="dash-asset-category">{asset.analysis?.category||"À classer"}</em>{asset.tags?.filter(tag=>!["reference","archive","analyse-en-cours"].includes(tag)).slice(0,5).length>0&&<em>{asset.tags.filter(tag=>!["reference","archive","analyse-en-cours"].includes(tag)).slice(0,5).join(" · ")}</em>}{asset.analysis?.visualDNA&&<small className="dash-visual-dna">{asset.analysis.visualDNA}</small>}{Array.isArray(asset.analysis?.partialResults)&&asset.analysis.partialResults.length>0&&<div className="dash-detected-projects"><b>PROJETS REPÉRÉS DANS LE DOCUMENT</b>{asset.analysis.partialResults.map((raw:any,index:number)=>{const item=parseBatchClassification(raw);const title=readableProjectTitle(item,index,asset.file_name);return <div className="dash-detected-project" key={asset.id+"-"+index}><span><strong>{title}</strong><small>{item.category||"Catégorie à préciser"}{Array.isArray(item.tags)&&item.tags.length?" · "+item.tags.slice(0,3).join(" · "):""}</small></span><button type="button" onClick={()=>void reuse(asset,title,item.category||project.category,item.summary||item.visualDNA||"")} title="Choisir ce projet comme référence">Choisir cette référence <ArrowUpRight size={13}/></button></div>;})}</div>}</span><button onClick={()=>void retryAnalysis(project,asset)} disabled={retryingAsset!==null} title="Relancer l’analyse du fichier">{retryingAsset===asset.id?<LoaderCircle className="spin" size={15}/>:<Sparkles size={15}/>}</button><button onClick={()=>void reuse(asset,project.title,project.category,project.summary||asset.analysis?.summary)} title="Utiliser comme référence dans l’atelier"><ArrowUpRight size={15}/></button></div>)}</div><div className="dash-project-bottom"><span>ARCHIVÉ DANS LE CLOUD</span><span>{project.status}</span></div></article>)}</div>}
      </section>
      <section className="studio-account" id="account"><div><div className="dash-kicker">ESPACE PERSONNEL</div><h2>Compte & conservation des créations</h2><p>Votre bibliothèque est associée à votre compte. Les fichiers importés sont conservés dans votre espace cloud privé ; les projets créés depuis l’atelier peuvent également être enregistrés dans votre navigateur et synchronisés lorsqu’une session est active.</p></div><div className="studio-account-detail"><span>COMPTE CONNECTÉ</span><b>{user.email}</b><small>Session Supabase active</small></div><div className="studio-account-detail"><span>ESPACE DE STOCKAGE</span><b>{totals.assets} fichier(s)</b><small>{totals.projects} projet(s) dans la bibliothèque cloud</small></div></section>
      <footer className="dashboard-footer"><span>MY STUDIO © 2026</span><span>VOTRE MÉMOIRE GRAPHIQUE · VOTRE DIRECTION ARTISTIQUE</span></footer>
    </div>
  </main>;
}
