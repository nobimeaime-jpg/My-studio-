"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ArrowLeft, ArrowUpRight, Aperture, Archive, CloudUpload, FileImage, FolderOpen, Image as ImageIcon, LoaderCircle, LogOut, Plus, Search, Trash2, Tags, CheckCircle2, AlertCircle } from "lucide-react";
import { Upload } from "tus-js-client";

type Asset = { id:string; file_name:string; file_size:number|null; mime_type:string|null; storage_path:string; created_at:string; tags:string[]; analysis:any };
type Project = { id:string; title:string; category:string; summary:string|null; status:string; created_at:string; project_assets:Asset[] };
type Classification = { category:string; projectTitle:string; summary:string; tags:string[]; visualDNA:string; model:string };
const CATEGORIES=["Toutes les catégories","Identité visuelle","Affiche & flyer","Communication digitale","Packaging & étiquettes","Édition & document","Signalétique & enseigne","Photographie & retouche","Illustration","Publicité & campagne","Présentation & portfolio","Typographie & logo","Autre référence","Collection multi-supports","À classer"];
const MAX_FILE = 30 * 1024 * 1024;
const accepted = ".png,.jpg,.jpeg,.webp,.pdf,.docx,.txt,.md";

function sizeLabel(size:number|null){ if(!size)return "Taille inconnue"; return size>=1024*1024?(size/1024/1024).toFixed(1)+" Mo":Math.max(1,Math.round(size/1024))+" Ko"; }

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
  const [projectTitle,setProjectTitle]=useState("");
  const [categoryFilter,setCategoryFilter]=useState("Toutes les catégories");
  const [search,setSearch]=useState("");
  const [error,setError]=useState("");
  const fileInput=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    supabase.auth.getSession().then(({data})=>{setUser(data.session?.user??null);setSessionReady(true);});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>setUser(session?.user??null));
    return ()=>subscription.unsubscribe();
  },[]);

  const loadProjects=useCallback(async()=>{
    if(!user)return;
    setLoading(true);
    const {data,error:queryError}=await supabase.from("creative_projects").select("id,title,category,summary,status,created_at,project_assets(id,file_name,file_size,mime_type,storage_path,created_at,tags,analysis)").eq("owner_id",user.id).order("created_at",{ascending:false});
    if(queryError)setError("Impossible de charger la bibliothèque : "+queryError.message);
    else setProjects((data||[]) as Project[]);
    setLoading(false);
  },[user]);

  useEffect(()=>{if(user)void loadProjects();else setProjects([]);},[user,loadProjects]);

  const totals=useMemo(()=>({projects:projects.length,assets:projects.reduce((n,p)=>n+(p.project_assets?.length||0),0)}),[projects]);
  const visible=useMemo(()=>projects.filter(p=>(categoryFilter==="Toutes les catégories"||p.category===categoryFilter)&&(p.title+" "+p.category+" "+(p.summary||"")+" "+p.project_assets.map(a=>a.file_name+" "+(a.tags||[]).join(" ")).join(" ")).toLowerCase().includes(search.toLowerCase())),[projects,search,categoryFilter]);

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
          const body=new FormData();body.append("file",file);
          const response=await fetch("/api/classify-reference",{method:"POST",body});
          const result=await response.json();
          if(!response.ok)throw new Error(result.error||"Classement automatique indisponible.");
          const classification=result as Classification;
          classifications.push(classification);
          const {error:updateAssetError}=await supabase.from("project_assets").update({tags:["reference","archive",...classification.tags],analysis:{status:"completed",category:classification.category,summary:classification.summary,visualDNA:classification.visualDNA,model:classification.model}}).eq("id",asset.id);
          if(updateAssetError)throw updateAssetError;
          const categories=[...new Set(classifications.map(item=>item.category))];
          const projectCategory=categories.length===1?categories[0]:"Collection multi-supports";
          const summary=classifications.map(item=>item.summary).filter(Boolean).join("\n\n").slice(0,2500);
          const newTitle=projectTitle.trim()||classification.projectTitle;
          await supabase.from("creative_projects").update({title:selected.length===1?newTitle:title,category:projectCategory,summary}).eq("id",project.id);
          setUploadProgress("Classé : "+classification.category+" · "+file.name);
        }catch(classificationError){
          const message=classificationError instanceof Error?classificationError.message:"Analyse non disponible.";
          await supabase.from("project_assets").update({tags:["reference","archive","a-classer"],analysis:{status:"failed",error:message}}).eq("id",asset.id);
          const previousCategories=[...new Set(classifications.map(item=>item.category))];
          const previousSummary=classifications.map(item=>item.summary).filter(Boolean).join("\n\n");
          await supabase.from("creative_projects").update({category:previousCategories.length===1?previousCategories[0]:previousCategories.length>1?"Collection multi-supports":"À classer",summary:(previousSummary?previousSummary+"\n\n":"")+"Classement à relancer pour "+file.name+" : "+message}).eq("id",project.id);
          setError("Le fichier est bien enregistré, mais Gemini n’a pas pu le classer : "+message);
        }
      }
      setUploadPercent(100);setUploadPhase("done");
      setUploadProgress(savedCount+" fichier(s) enregistré(s) dans la bibliothèque. Classement terminé ou à relancer pour les fichiers en erreur.");
      setProjectTitle("");
      await loadProjects();
    }catch(e){
      const message=e instanceof Error?e.message:"Échec de l'import.";
      setError(message+(savedCount?" Les fichiers déjà enregistrés sont conservés dans la bibliothèque.":""));
      setUploadProgress(savedCount?savedCount+" fichier(s) déjà enregistré(s).":"Import interrompu.");
      if(projectId&&savedCount===0)await supabase.from("creative_projects").delete().eq("id",projectId);
      await loadProjects();
    }finally{
      setUploading(false);
      if(fileInput.current)fileInput.current.value="";
    }
  };

  const reuse=async(asset:Asset)=>{
    setError("");
    const {data,error:signedError}=await supabase.storage.from("studio-assets").createSignedUrl(asset.storage_path,300);
    if(signedError||!data?.signedUrl){setError(signedError?.message||"Lien temporaire indisponible.");return;}
    window.location.href="/?referenceUrl="+encodeURIComponent(data.signedUrl)+"&referenceName="+encodeURIComponent(asset.file_name);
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

  return <main className="dashboard-shell"><nav className="dashboard-nav"><a href="/" className="dashboard-brand"><span><Aperture size={20}/></span>my studio</a><div className="dashboard-nav-actions"><span>{user.email}</span><button onClick={()=>supabase.auth.signOut()}><LogOut size={15}/> Déconnexion</button></div></nav>
    <header className="dashboard-hero"><div><div className="dash-kicker">VOTRE ESPACE DE TRAVAIL</div><h1>Bibliothèque de références.</h1><p>Centralisez vos anciens projets pour constituer une base graphique réutilisable par My Studio. Ajoutez vos fichiers sans rédiger de brief.</p></div><a href="/" className="dash-outline"><ArrowLeft size={15}/> Retour à l’atelier</a></header>
    <section className="dash-stats"><div><span>PROJETS ARCHIVÉS</span><b>{totals.projects}</b></div><div><span>FICHIERS DE RÉFÉRENCE</span><b>{totals.assets}</b></div><div><span>ESPACE</span><b>Cloud privé</b></div></section>
    <section className="dash-upload"><div className="dash-upload-head"><div><div className="dash-kicker">AJOUTER À LA BASE DE RÉFÉRENCE</div><h2>Importer vos anciens projets.</h2><p>Affiches, identités, logos, documents Word DOCX, PDF, PNG, JPG et WEBP. Vous pouvez ajouter plusieurs fichiers dans un même projet.</p></div><span className="dash-upload-icon"><CloudUpload size={22}/></span></div>
      <div className="dash-upload-fields"><label><span>NOM DU PROJET <small>Facultatif</small></span><input value={projectTitle} onChange={e=>setProjectTitle(e.target.value)} placeholder="Ex. : Identité visuelle — Mois vert"/></label><button className="dash-primary" disabled={uploading} onClick={()=>fileInput.current?.click()}>{uploading?<LoaderCircle className="spin" size={16}/>:<Plus size={16}/>} {uploading?"Import en cours…":"Choisir les fichiers"}</button><input ref={fileInput} hidden type="file" multiple accept={accepted} onChange={e=>void uploadReferences(e.target.files)}/></div>
      <div className="dash-upload-foot"><span>Jusqu’à 30 Mo par fichier · Stockage privé</span><span>Pas de brief obligatoire</span></div>{uploadProgress&&<div className={"dash-progress "+(uploadPhase==="done"?"is-done":"")}><div className="dash-progress-copy"><span>{uploadPhase==="classify"?"ANALYSE GEMINI":uploadPhase==="done"?"IMPORT TERMINÉ":"TRANSFERT DES FICHIERS"}</span><b>{uploadPercent}%</b></div><div className="dash-progress-track"><i style={{width:uploadPercent+"%"}}/></div><p>{uploadProgress}</p>{uploadPhase==="classify"&&<small>Le fichier est déjà enregistré. Gemini examine son contenu et prépare son classement.</small>}</div>}
    </section>
    {error&&<div className="dash-error">{error}</div>}
    <section className="dash-library"><div className="dash-library-head"><div><div className="dash-kicker">BASE DE DONNÉES GRAPHIQUE</div><h2>Mes anciens projets</h2></div><div className="dash-library-tools"><select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}>{CATEGORIES.map(category=><option key={category} value={category}>{category}</option>)}</select><div className="dash-search"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Rechercher un projet…"/></div></div></div>
      {loading?<div className="dashboard-loading"><LoaderCircle className="spin"/> Chargement…</div>:visible.length===0?<div className="dash-empty"><FolderOpen size={28}/><b>{search?"Aucun résultat":"Votre bibliothèque est prête."}</b><span>{search?"Essayez un autre terme.":"Importez vos premiers projets pour construire votre base de références."}</span></div>:<div className="dash-project-grid">{visible.map(project=><article className="dash-project" key={project.id}><div className="dash-project-top"><span><Archive size={16}/></span><button title="Supprimer le projet" onClick={()=>void deleteProject(project)}><Trash2 size={15}/></button></div><h3>{project.title}</h3><div className="dash-category"><Tags size={12}/>{project.category||"À classer"}</div>{project.summary&&<p className="dash-project-summary">{project.summary}</p>}<div className="dash-project-meta">{project.project_assets.length} fichier(s) · {new Date(project.created_at).toLocaleDateString("fr-FR")}</div><div className="dash-assets">{project.project_assets.map(asset=><div className="dash-asset" key={asset.id}><span className="dash-asset-icon">{asset.mime_type?.startsWith("image/")?<ImageIcon size={15}/>:<FileImage size={15}/>}</span><span><b>{asset.file_name}</b><small>{sizeLabel(asset.file_size)} · {asset.analysis?.status==="completed"?"Analysé par Gemini":asset.analysis?.status==="failed"?"Archivé · analyse à relancer":"Analyse en attente"}</small>{asset.tags?.filter(tag=>!["reference","archive","analyse-en-cours"].includes(tag)).slice(0,5).length>0&&<em>{asset.tags.filter(tag=>!["reference","archive","analyse-en-cours"].includes(tag)).slice(0,5).join(" · ")}</em>}{asset.analysis?.visualDNA&&<small className="dash-visual-dna">{asset.analysis.visualDNA}</small>}</span><button onClick={()=>void reuse(asset)} title="Utiliser comme référence dans l’atelier"><ArrowUpRight size={15}/></button></div>)}</div><div className="dash-project-bottom"><span>ARCHIVÉ DANS LE CLOUD</span><span>{project.status}</span></div></article>)}</div>}
    </section>
    <footer className="dashboard-footer"><span>MY STUDIO © 2026</span><span>VOS RÉFÉRENCES · VOTRE DIRECTION ARTISTIQUE</span></footer>
  </main>;
}
