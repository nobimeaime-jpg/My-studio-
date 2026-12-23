"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, Aperture, ImagePlus, Layers3, Sparkles, WandSparkles, ScanEye, FileImage, X, CheckCircle2, LoaderCircle, Copy, RotateCcw, Download, Image as ImageIcon, Save, History, Trash2 } from "lucide-react";


type SavedProject = { id:string; name:string; category:string; brief:string; analysis:string; adjustments:string; referenceData:string; createdImage:string; updatedAt:number };
const DB_NAME="my-studio-local"; const STORE_NAME="projects";
function projectDb():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE_NAME))req.result.createObjectStore(STORE_NAME,{keyPath:"id"});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function listProjects():Promise<SavedProject[]>{const db=await projectDb();return new Promise((resolve,reject)=>{const req=db.transaction(STORE_NAME,"readonly").objectStore(STORE_NAME).getAll();req.onsuccess=()=>resolve((req.result as SavedProject[]).sort((a,b)=>b.updatedAt-a.updatedAt));req.onerror=()=>reject(req.error);});}
async function putProject(project:SavedProject){const db=await projectDb();return new Promise<void>((resolve,reject)=>{const req=db.transaction(STORE_NAME,"readwrite").objectStore(STORE_NAME).put(project);req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);});}
async function dropProject(id:string){const db=await projectDb();return new Promise<void>((resolve,reject)=>{const req=db.transaction(STORE_NAME,"readwrite").objectStore(STORE_NAME).delete(id);req.onsuccess=()=>resolve();req.onerror=()=>reject(req.error);});}
function fileToData(file:File):Promise<string>{return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);});}
async function dataToFile(data:string,name:string){const response=await fetch(data);const blob=await response.blob();return new File([blob],name,{type:blob.type||"image/png"});}
\nexport default function Home() {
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
  const [creating,setCreating]=useState(false);\n  const [savedProjects,setSavedProjects]=useState<SavedProject[]>([]);\n  const [saving,setSaving]=useState(false);\n  const [activeProjectId,setActiveProjectId]=useState("");\n  const [historyError,setHistoryError]=useState("");\n\n  useEffect(()=>{listProjects().then(setSavedProjects).catch(()=>setHistoryError("L’historique local n’est pas accessible sur ce navigateur."));},[]);

  const saveProject=async()=>{\n    if(!reference){setHistoryError("Ajoutez une référence avant d’enregistrer le projet.");return;}\n    setSaving(true);setHistoryError("");\n    try{\n      const id=activeProjectId||crypto.randomUUID();\n      const project:SavedProject={id,name:brief.trim().split("\\n")[0].slice(0,64)||"Projet sans titre",category,brief,analysis,adjustments,referenceData:await fileToData(reference),createdImage,updatedAt:Date.now()};\n      await putProject(project);setActiveProjectId(id);setSavedProjects(await listProjects());\n    }catch{setHistoryError("Impossible d’enregistrer ce projet. Vérifiez l’espace de stockage du navigateur.");}\n    finally{setSaving(false);}\n  };\n\n  const openProject=async(project:SavedProject)=>{\n    try{setReference(await dataToFile(project.referenceData,"reference-my-studio.png"));setBrief(project.brief);setCategory(project.category);setAnalysis(project.analysis);setAdjustments(project.adjustments);setCreatedImage(project.createdImage);setActiveProjectId(project.id);setError("");setCreateError("");setHistoryError("");}\n    catch{setHistoryError("Ce projet n’a pas pu être restauré.");}\n  };\n\n  const deleteProject=async(id:string)=>{\n    try{await dropProject(id);setSavedProjects(await listProjects());if(activeProjectId===id)setActiveProjectId("");}\n    catch{setHistoryError("Impossible de supprimer ce projet.");}\n  };\n\n  const submit=async()=>{
    if(!reference||!brief.trim()) return;
    setLoading(true);setError("");setAnalysis("");
    try{
      const body=new FormData();body.append("reference",reference);body.append("brief",brief);body.append("category",category);
      const response=await fetch("/api/analyze",{method:"POST",body});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||"Une erreur est survenue.");
      setAnalysis(data.analysis||"Aucune analyse reçue.");
    }catch(e){setError(e instanceof Error?e.message:"Impossible de lancer l'analyse.");}
    finally{setLoading(false);}
  };

  const create=async(source:File|null=reference)=>{
    if(!source||!brief.trim()) return;
    setCreating(true);setCreateError("");setCreatedImage("");
    try{
      const body=new FormData();body.append("reference",source);body.append("brief",brief);body.append("category",category);body.append("analysis",analysis);body.append("adjustments",adjustments);
      const response=await fetch("/api/create",{method:"POST",body});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||"La création a échoué.");
      if(!data.image) throw new Error("Aucun visuel n'a été retourné.");
      setCreatedImage(data.image);
    }catch(e){setCreateError(e instanceof Error?e.message:"Impossible de créer le visuel.");}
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
    <nav className="nav"><a className="brand" href="#"><span className="brandmark"><Aperture size={21}/></span><span>my<span className="brand-light">studio</span><small>CREATIVE WORKSPACE</small></span></a><div className="nav-right"><span className="status"><i/> Espace de création</span><div className="avatar">A</div></div></nav>
    <section className="hero"><div className="eyebrow"><span/> VOTRE ASSISTANT DE DIRECTION ARTISTIQUE</div><h1>Une idée. Une référence.<br/><em>Une création maîtrisée.</em></h1><p className="intro">Déposez un visuel qui vous inspire, décrivez votre projet. My Studio analyse sa direction artistique puis crée une proposition graphique qui respecte l'identité visuelle de votre référence.</p>
      <div className="workspace"><div className="workspace-head"><div><div className="section-kicker">NOUVEAU PROJET</div><h2>Donnez vie à votre direction créative.</h2></div><span className="step">01 <b>/</b> 03</span></div>
        <div className="form-grid"><div className="field-block"><label>01 — VISUEL DE RÉFÉRENCE <span>Obligatoire</span></label><label className="upload" htmlFor="ref-upload">{reference?<><div className="file-icon"><FileImage/></div><div className="upload-copy"><strong>{reference.name}</strong><small>{(reference.size/1024/1024).toFixed(2)} Mo · Référence ajoutée</small></div><button type="button" className="remove" onClick={e=>{e.preventDefault();setReference(null);setCreatedImage("");}}><X size={17}/></button></>:<><div className="upload-icon"><ImagePlus size={24}/></div><strong>Importer une référence</strong><small>PNG, JPG, WEBP · 8 Mo maximum</small></>}<input id="ref-upload" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{setReference(e.target.files?.[0]||null);setCreatedImage("");}} hidden/></label><div className="hint"><ScanEye size={14}/> Analyse de la composition, des couleurs, de la typographie et des détails.</div></div>
        <div className="field-block"><label>02 — VOTRE BRIEF <span>Les détails font la différence</span></label><textarea value={brief} onChange={e=>setBrief(e.target.value)} placeholder="Décrivez ce que vous souhaitez concevoir : thème, textes exacts, format, public cible, éléments à conserver ou à modifier…"/><div className="field-bottom"><span>{brief.length} caractères</span><span>Votre intention créative</span></div></div></div>
        <div className="options"><div className="option"><label>CATÉGORIE DU PROJET</label><select value={category} onChange={e=>setCategory(e.target.value)}><option>Affiche & publicité</option><option>Identité visuelle & logo</option><option>Flyer & dépliant</option><option>Packaging & étiquette</option><option>Réseaux sociaux</option><option>Communication événementielle</option><option>Autre création graphique</option></select></div><div className="option"><label>MÉTHODE DE TRAVAIL</label><div className="mode"><span className="mode-icon"><WandSparkles size={16}/></span><div><b>Both Auto</b><small>Analyser la référence + adapter au brief</small></div><CheckCircle2 size={17} className="check"/></div></div></div>
        <button className="start" disabled={!reference||brief.trim().length<12||loading} onClick={submit}>{loading?<><LoaderCircle className="spin" size={17}/> Analyse visuelle en cours…</>:<><Sparkles size={17}/> Analyser ma référence <ArrowUpRight size={18}/></>}</button><p className="privacy">L'analyse identifie les caractéristiques visuelles à préserver et les adaptations nécessaires.</p>
        {error&&<div className="error-box"><b>Analyse non disponible</b><span>{error}</span></div>}
        {analysis&&<section className="analysis-result"><div className="result-head"><div><div className="section-kicker">ANALYSE TERMINÉE</div><h2>Votre direction artistique</h2></div><button className="copy-button" onClick={async()=>{await navigator.clipboard.writeText(analysis);setCopied(true);setTimeout(()=>setCopied(false),1800)}}><Copy size={15}/>{copied?"Copié":"Copier l'analyse"}</button></div><div className="analysis-text">{analysis}</div></section>}
        <section className="creation-panel"><div className="creation-heading"><div><div className="section-kicker">ÉTAPE SUIVANTE · CRÉATION GRAPHIQUE</div><h2>Passer de l'analyse au visuel.</h2><p>My Studio utilise votre référence et votre brief pour composer une première proposition graphique.</p></div><span className="creation-symbol"><ImageIcon size={22}/></span></div>
          <div className="field-block adjustment-field"><label>CONSIGNES DE RETOUCHE (FACULTATIF)</label><textarea className="adjustment-input" value={adjustments} onChange={e=>setAdjustments(e.target.value)} placeholder="Ex. : remplacer uniquement les photos par les miennes, conserver exactement la disposition, réduire le contraste, changer la couleur du fond…"/></div>
          <button className="create-button" disabled={!reference||brief.trim().length<12||creating} onClick={()=>create()}>{creating?<><LoaderCircle className="spin" size={17}/> Création du visuel en cours…</>:<><WandSparkles size={17}/> Créer ma proposition graphique <ArrowUpRight size={18}/></>}</button>
          <p className="creation-note">La création utilise des crédits AI Gateway selon le modèle et la génération. Aucun visuel n'est généré automatiquement sans votre clic.</p>
          {createError&&<div className="error-box"><b>Création non disponible</b><span>{createError}</span></div>}
          {createdImage&&<div className="generated-result"><div className="result-head"><div><div className="section-kicker">PROPOSITION GÉNÉRÉE</div><h2>Votre création My Studio</h2></div><a className="download-button" href={createdImage} download="my-studio-creation.png"><Download size={15}/> Télécharger</a></div><div className="generated-frame"><img src={createdImage} alt="Proposition graphique créée par My Studio"/></div><div className="generated-actions"><button className="reset-button" onClick={refine}><WandSparkles size={14}/> Retoucher cette proposition</button><button className="reset-button" onClick={()=>create(reference)}><RotateCcw size={14}/> Générer une autre proposition</button></div></div>}
        </section>
        <div className="project-actions"><button className="save-project" disabled={!reference||!brief.trim()||saving} onClick={saveProject}>{saving?<LoaderCircle className="spin" size={15}/>:<Save size={15}/>} {saving?"Enregistrement…":activeProjectId?"Mettre à jour le projet":"Enregistrer le projet"}</button><span>Enregistrement privé sur cet appareil</span></div>\n        <button className="reset-button project-reset" onClick={()=>{setActiveProjectId("");setAnalysis("");setCreatedImage("");setError("");setCreateError("");setAdjustments("");setBrief("");setReference(null);}}> <RotateCcw size={14}/> Réinitialiser le projet</button>
      </div>
      <section className="history-panel"><div className="history-head"><div><div className="section-kicker">VOTRE ESPACE DE TRAVAIL</div><h2><History size={18}/> Projets enregistrés</h2></div><span>{savedProjects.length} projet{savedProjects.length>1?"s":""}</span></div>{historyError&&<p className="history-error">{historyError}</p>}{savedProjects.length? <div className="history-list">{savedProjects.map(project=><div className={"history-item "+(activeProjectId===project.id?"active":"")} key={project.id}><button className="history-open" onClick={()=>openProject(project)}><span className="history-thumb">{project.createdImage?<img src={project.createdImage} alt=""/>:<FileImage size={18}/>}</span><span className="history-copy"><b>{project.name}</b><small>{project.category} · {new Date(project.updatedAt).toLocaleDateString("fr-FR")}</small></span></button><button className="history-delete" aria-label="Supprimer le projet" onClick={()=>deleteProject(project.id)}><Trash2 size={15}/></button></div>)}</div>:<p className="history-empty">Vos projets enregistrés apparaîtront ici. Vous pourrez les rouvrir pour continuer à travailler.</p>}</section>\n      <div className="principles"><div><span className="principle-icon"><ScanEye/></span><b>Analyser avec précision</b><p>Décrypter la structure, la hiérarchie, les couleurs, les typographies et les détails.</p></div><div><span className="principle-icon"><Layers3/></span><b>Reproduire fidèlement</b><p>Respecter l'esprit graphique et les choix de composition de la référence.</p></div><div><span className="principle-icon"><WandSparkles/></span><b>Adapter intelligemment</b><p>Intégrer votre contenu sans perdre la cohérence visuelle du modèle.</p></div></div>
    </section><footer><span>MY STUDIO © 2026</span><span>IMAGINER · ANALYSER · CRÉER</span></footer></main>;
}
