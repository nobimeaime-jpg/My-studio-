"use client";
import { useState } from "react";
import { ArrowUpRight, Aperture, ImagePlus, Layers3, Sparkles, WandSparkles, ScanEye, FileImage, X, CheckCircle2, LoaderCircle, Copy, RotateCcw } from "lucide-react";

export default function Home() {
  const [reference,setReference]=useState<File|null>(null);
  const [brief,setBrief]=useState("");
  const [category,setCategory]=useState("Affiche & publicité");
  const [analysis,setAnalysis]=useState("");
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);
  const [copied,setCopied]=useState(false);
  const submit=async()=>{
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
  return <main className="shell">
    <nav className="nav"><a className="brand" href="#"><span className="brandmark"><Aperture size={21}/></span><span>my<span className="brand-light">studio</span><small>CREATIVE WORKSPACE</small></span></a><div className="nav-right"><span className="status"><i/> Espace de création</span><div className="avatar">A</div></div></nav>
    <section className="hero"><div className="eyebrow"><span/> VOTRE ASSISTANT DE DIRECTION ARTISTIQUE</div><h1>Une idée. Une référence.<br/><em>Une création maîtrisée.</em></h1><p className="intro">Déposez un visuel qui vous inspire, décrivez votre projet. My Studio analyse sa direction artistique et prépare un plan de reproduction fidèle, adapté à votre nouveau brief.</p>
      <div className="workspace"><div className="workspace-head"><div><div className="section-kicker">NOUVEAU PROJET</div><h2>Donnez vie à votre direction créative.</h2></div><span className="step">01 <b>/</b> 02</span></div>
        <div className="form-grid"><div className="field-block"><label>01 — VISUEL DE RÉFÉRENCE <span>Recommandé</span></label><label className="upload" htmlFor="ref-upload">{reference?<><div className="file-icon"><FileImage/></div><div className="upload-copy"><strong>{reference.name}</strong><small>{(reference.size/1024/1024).toFixed(2)} Mo · Référence ajoutée</small></div><button type="button" className="remove" onClick={e=>{e.preventDefault();setReference(null)}}><X size={17}/></button></>:<><div className="upload-icon"><ImagePlus size={24}/></div><strong>Importer une référence</strong><small>PNG, JPG, WEBP · 8 Mo maximum</small></>}<input id="ref-upload" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setReference(e.target.files?.[0]||null)} hidden/></label><div className="hint"><ScanEye size={14}/> Analyse de la composition, des couleurs, de la typographie et des détails.</div></div>
        <div className="field-block"><label>02 — VOTRE BRIEF <span>Les détails font la différence</span></label><textarea value={brief} onChange={e=>setBrief(e.target.value)} placeholder="Décrivez ce que vous souhaitez concevoir : thème, textes, format, public cible, éléments à conserver ou à modifier…"/><div className="field-bottom"><span>{brief.length} caractères</span><span>Votre intention créative</span></div></div></div>
        <div className="options"><div className="option"><label>CATÉGORIE DU PROJET</label><select value={category} onChange={e=>setCategory(e.target.value)}><option>Affiche & publicité</option><option>Identité visuelle & logo</option><option>Flyer & dépliant</option><option>Packaging & étiquette</option><option>Réseaux sociaux</option><option>Communication événementielle</option><option>Autre création graphique</option></select></div><div className="option"><label>MÉTHODE DE TRAVAIL</label><div className="mode"><span className="mode-icon"><WandSparkles size={16}/></span><div><b>Both Auto</b><small>Analyser la référence + adapter au brief</small></div><CheckCircle2 size={17} className="check"/></div></div></div>
        <button className="start" disabled={!reference||brief.trim().length<12||loading} onClick={submit}>{loading?<><LoaderCircle className="spin" size={17}/> Analyse visuelle en cours…</>:<><Sparkles size={17}/> Analyser ma référence <ArrowUpRight size={18}/></>}</button><p className="privacy">L'analyse identifie les caractéristiques visuelles à préserver et les adaptations nécessaires.</p>
        {error&&<div className="error-box"><b>Analyse non disponible</b><span>{error}</span></div>}
        {analysis&&<section className="analysis-result"><div className="result-head"><div><div className="section-kicker">ANALYSE TERMINÉE</div><h2>Votre direction artistique</h2></div><button className="copy-button" onClick={async()=>{await navigator.clipboard.writeText(analysis);setCopied(true);setTimeout(()=>setCopied(false),1800)}}><Copy size={15}/>{copied?"Copié":"Copier l'analyse"}</button></div><div className="analysis-text">{analysis}</div><button className="reset-button" onClick={()=>{setAnalysis("");setError("");}}><RotateCcw size={14}/> Analyser une autre référence</button></section>}
      </div>
      <div className="principles"><div><span className="principle-icon"><ScanEye/></span><b>Analyser avec précision</b><p>Décrypter la structure, la hiérarchie, les couleurs, les typographies et les détails.</p></div><div><span className="principle-icon"><Layers3/></span><b>Reproduire fidèlement</b><p>Respecter l'esprit graphique et les choix de composition de la référence.</p></div><div><span className="principle-icon"><WandSparkles/></span><b>Adapter intelligemment</b><p>Intégrer votre contenu sans perdre la cohérence visuelle du modèle.</p></div></div>
    </section><footer><span>MY STUDIO © 2026</span><span>IMAGINER · ANALYSER · CRÉER</span></footer></main>;
}
