"use strict";
/* =====================================================================
   ENSAYOS CLÍNICOS (ClinicalTrials.gov)
   Vista institucional #/ensayos: todos los estudios con participación de la
   UPR (como patrocinador, colaborador o lugar), con los investigadores
   vinculados por nombre. Perfil → Proyectos: bloque de ensayos del investigador.
   ===================================================================== */
SRC.ct = '<span class="src fund">ClinicalTrials.gov</span>';
const TRF = { q: "", status: "", role: "", phase: "", campus: "", linked: false };

/** Personas UPR vinculadas a cada ensayo (desde los perfiles). */
function trialPeople(){
  const by = new Map();
  for (const R of researchers()) for (const t of acceptedTrials(R)) (by.get(t.id) || by.set(t.id, []).get(t.id)).push({ R, role: t.match.role || "" });
  return by;
}
function trialItem(t, people = []){
  return `<div class="item"><div class="agency CT">${esc((t.phases || [])[0]?.replace("PHASE", "F") || (t.study_type === "OBSERVATIONAL" ? "OBS" : "CT"))}</div>
    <div><h3><a href="https://clinicaltrials.gov/study/${esc(t.id)}" target="_blank" rel="noopener">${esc(t.title || t.id)}</a> <span class="note">(${esc(t.id)})</span></h3>
      <div class="meta">${esc(ctPhase(t))} · ${esc(CT_ROLE_ES[t.upr_role] || "")}${t.upr_role !== "sponsor" && t.sponsor ? ` · patrocina ${esc(t.sponsor)}` : ""} · ${esc(t.campus === GENERAL.name ? "UPR" : "UPR " + t.campus)}${t.enrollment ? ` · ${fmt(t.enrollment)} participantes` : ""}</div>
      ${(t.conditions || []).length ? `<div style="margin:6px 0">${t.conditions.slice(0, 4).map(c => `<span class="tag">${esc(c)}</span>`).join("")}</div>` : ""}
      <div class="meta">${people.length ? people.map(p => `<a href="#/investigador/${esc(p.R.orcid)}">${esc(fullName(p.R))}</a>${p.role ? ` (${esc(p.role)})` : ""}`).join(", ") : "Sin investigador UPR vinculado"} · ${esc(yearsRange([t.first_year, yearOf(t.end)]))}</div></div>
    <span class="status ${t.is_active ? "on" : "off"}">${esc(CT_STATUS_ES[t.status] || t.status)}</span></div>`;
}

function viewEnsayos(el){
  const T = STATE.fundingTotals?.ctgov;
  el.innerHTML = head(`${icon("pulse")} Ensayos clínicos`, "Ensayos clínicos", `Estudios registrados en <a href="https://clinicaltrials.gov" target="_blank" rel="noopener">ClinicalTrials.gov</a> en los que participa la UPR ${SRC.ct}`);
  if (!T?.trials?.length){ el.innerHTML += `<div class="empty"><b>Aún no se han descargado los ensayos clínicos.</b>${AUTH.isAdmin() ? `Ve a <a href="#/admin">Administración</a>, paso 3, y pulsa «Buscar ensayos clínicos».` : "Un administrador debe descargarlos."}</div>`; return; }
  const all = T.trials, PP = trialPeople();
  const opt = (v, cur, l = v) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
  const phases = uniq(all.flatMap(t => t.phases || [])).sort();
  el.innerHTML += `<div class="kpis">
      <div class="kpi">${icon("pulse")}<b>${fmt(all.length)}</b><span>Estudios con participación UPR</span></div>
      <div class="kpi"><b>${fmt(all.filter(t => t.is_active).length)}</b><span>Activos (reclutando o en curso)</span></div>
      <div class="kpi"><b>${fmt(all.filter(t => t.upr_role === "sponsor").length)}</b><span>Patrocinados por la UPR</span></div>
      <div class="kpi"><b>${fmt(all.filter(t => PP.has(t.id)).length)}</b><span>Con investigador UPR vinculado</span></div>
      <div class="kpi"><b>${fmt(uniq([...PP.values()].flat().map(p => p.R.orcid)).length)}</b><span>Investigadores con ensayos</span></div></div>
    <div class="filters"><input type="search" id="trQ" placeholder="Buscar por título, condición, patrocinador o investigador…" value="${esc(TRF.q)}">
      <select id="trStatus"><option value="">Estado</option>${opt("on", TRF.status, "Activos")}${opt("off", TRF.status, "Finalizados / otros")}</select>
      <select id="trRole"><option value="">Papel de la UPR</option>${Object.entries(CT_ROLE_ES).map(([k, l]) => opt(k, TRF.role, l)).join("")}</select>
      <select id="trPhase"><option value="">Fase</option>${phases.map(p => opt(p, TRF.phase, CT_PHASE_ES[p] || p)).join("")}</select>
      <select id="trCampus"><option value="">Recinto</option>${uniq(all.map(t => t.campus)).sort().map(c => opt(c, TRF.campus)).join("")}</select>
      <label class="note"><input type="checkbox" id="trLinked" ${TRF.linked ? "checked" : ""}> Solo con investigador vinculado</label>
      <button type="button" id="trCsv">Descargar CSV</button></div>
    <div class="grid2 even" style="margin-bottom:16px"><div class="card"><h2>Condiciones más estudiadas</h2><div id="trCond"></div></div>
      <div class="card"><h2>Estudios por año de inicio</h2><div id="trYears"></div></div></div>
    <p class="note" id="trCount"></p><div class="card" style="padding:0" id="trList"></div>
    <p class="note" style="margin-top:14px">Fuente: ClinicalTrials.gov, descargado el ${esc(new Date(T.generated).toLocaleDateString("es"))}. Se incluyen los estudios donde la UPR es patrocinador principal, colaborador o lugar de reclutamiento. ClinicalTrials.gov no usa ORCID: los investigadores se vinculan por nombre + afiliación UPR (los responsables del estudio y los investigadores de los lugares UPR), con las mismas reglas que NIH y NSF.</p>`;
  const filtered = () => { const q = norm(TRF.q);
    return all.filter(t => (!TRF.status || (TRF.status === "on") === !!t.is_active) && (!TRF.role || t.upr_role === TRF.role) && (!TRF.phase || (t.phases || []).includes(TRF.phase))
      && (!TRF.campus || t.campus === TRF.campus) && (!TRF.linked || PP.has(t.id))
      && (!q || norm(`${t.title} ${t.id} ${t.sponsor} ${(t.conditions || []).join(" ")} ${(PP.get(t.id) || []).map(p => fullName(p.R)).join(" ")}`).includes(q)))
      .sort((a, b) => (b.is_active ? 1 : 0) - (a.is_active ? 1 : 0) || (b.first_year || 0) - (a.first_year || 0)); };
  const draw = () => {
    const list = filtered();
    $("trCount").textContent = `${fmt(list.length)} estudio(s)`;
    $("trList").innerHTML = list.slice(0, 200).map(t => trialItem(t, PP.get(t.id))).join("") || `<div class="empty"><b>Ningún estudio coincide.</b></div>`;
    const cond = new Map(); for (const t of list) for (const c of (t.conditions || [])) cond.set(c, (cond.get(c) || 0) + 1);
    hbars($("trCond"), { items: [...cond].map(([label, value]) => ({ label, value })), fmt: v => `${v} est.` });
    const ys = new Map(); for (const t of list) if (t.first_year) ys.set(t.first_year, (ys.get(t.first_year) || 0) + 1);
    const yr = [...ys.keys()].sort(); const pts = []; for (let y = yr[0]; y <= (yr[yr.length - 1] || 0); y++) pts.push({ x: y, y: ys.get(y) || 0 });
    if (pts.length) areaChart($("trYears"), { points: pts, label: "Estudios" }); else $("trYears").innerHTML = `<p class="note">—</p>`;
  };
  for (const [id, k] of [["trQ", "q"], ["trStatus", "status"], ["trRole", "role"], ["trPhase", "phase"], ["trCampus", "campus"]]) $(id).addEventListener("input", e => { TRF[k] = e.target.value; draw(); });
  $("trLinked").addEventListener("change", e => { TRF.linked = e.target.checked; draw(); });
  $("trCsv").onclick = () => {
    const rows = filtered().map(t => ({ nct: t.id, titulo: t.title, estado: CT_STATUS_ES[t.status] || t.status, fase: ctPhase(t), papel_upr: CT_ROLE_ES[t.upr_role], recinto: t.campus,
      patrocinador: t.sponsor, condiciones: (t.conditions || []).join("; "), inicio: t.start, fin: t.end, participantes: t.enrollment ?? "",
      investigadores_upr: (PP.get(t.id) || []).map(p => `${fullName(p.R)} (${p.R.orcid})`).join("; "), enlace: `https://clinicaltrials.gov/study/${t.id}` }));
    saveBlob(new Blob([tableCSV(rows, Object.keys(rows[0] || { nct: "" }))], { type: "text/csv;charset=utf-8" }), `upr_ensayos_clinicos_${new Date().toISOString().slice(0, 10)}.csv`);
  };
  draw();
}
ROUTES.ensayos = viewEnsayos;

/** Perfil → Proyectos: ensayos clínicos del investigador. */
function trialsBlock(R){
  const src = R.sources.ctgov;
  if (!src) return "";
  const L = src.trials || [];
  if (!L.length) return `<h3>Ensayos clínicos ${SRC.ct}</h3><p class="note">Sin ensayos clínicos de la UPR vinculados a este nombre.</p>`;
  const order = { high: 0, medium: 1, ambiguous: 2 };
  return `<h3>Ensayos clínicos ${SRC.ct}</h3><p class="note" style="margin:0 0 4px">Vinculados por nombre + afiliación UPR (ClinicalTrials.gov no usa ORCID).</p>
    <ul class="pubs">${[...L].sort((a, b) => order[a.match.level] - order[b.match.level] || (b.first_year || 0) - (a.first_year || 0)).map(t => { const [cls, txt] = LEVEL_LABEL[t.match.level] || ["", ""];
      return `<li><a href="https://clinicaltrials.gov/study/${esc(t.id)}" target="_blank" rel="noopener">${esc(t.title || t.id)}</a> <span class="pill ${cls}">${esc(txt)}</span>
        <div class="m">${esc(t.id)} · ${esc(ctPhase(t))} · ${esc(CT_STATUS_ES[t.status] || t.status)} · ${esc(t.match.role || "")} · ${esc(CT_ROLE_ES[t.upr_role] || "")}${(t.conditions || []).length ? " · " + esc(t.conditions.slice(0, 3).join(", ")) : ""} · <i>${esc((t.match.reasons || []).join(", "))}</i></div></li>`; }).join("")}</ul>`;
}

/* ---------- Administración: descarga desde ClinicalTrials.gov ---------- */
let ctAbort = null;
$("ctBtn").onclick = async () => {
  if (STORE.isLight() || !working().length){ alert("Primero ejecuta el paso 1 (ORCID) para tener una copia de trabajo."); return; }
  const b = $("ctBtn"), st = $("ctStatus"), list = working(); b.disabled = true; $("ctStop").disabled = false;
  ctAbort = new AbortController();
  try {
    st.textContent = "Descargando de ClinicalTrials.gov…";
    const trials = await CTGOV.harvest(ctAbort.signal, (n, t) => st.textContent = `Descargando de ClinicalTrials.gov: ${fmt(n)} de ${fmt(t)} estudios…`);
    const r = matchTrials(trials, list);
    STATE.fundingTotals = { ...(STATE.fundingTotals || {}), ctgov: trialsSummary(trials) };
    const people = list.filter(R => acceptedTrials(R).length).length;
    st.textContent = `✓ ${fmt(trials.length)} estudios con participación UPR · ${fmt(r.matched)} vínculos con profesores · ${fmt(r.ambiguous)} ambiguos · ${fmt(people)} investigador(es) con ensayos. Publicando…`;
    await persistAndRefresh();
    st.textContent = st.textContent.replace(" Publicando…", " Ya están en «Ensayos clínicos».");
  } catch(e){ st.textContent = ctAbort.signal.aborted ? "Detenido." : `✗ No se pudo descargar: ${e.message}`; if (e instanceof AuthError) alert(e.message); }
  finally { b.disabled = false; $("ctStop").disabled = true; }
};
$("ctStop").onclick = () => ctAbort?.abort();
