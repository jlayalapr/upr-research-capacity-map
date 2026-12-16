"use strict";
/* =====================================================================
   CRM DE INVESTIGADORES Y PROPUESTAS (solo administrador)
   - Propuestas: pipeline por etapa (tablero y tabla), con PI, equipo,
     financiador, convocatoria, fechas y montos; historial de etapas.
   - Interacciones: reuniones, llamadas, correos… con próximo paso y fecha
     (agenda de seguimiento). Todo se guarda en Supabase por ORCID.
   ===================================================================== */
const STAGES = ["Idea","Preparando","Sometida","En evaluación","Otorgada","No otorgada","Retirada"];
const STAGE_OPEN = new Set(["Idea","Preparando","Sometida","En evaluación"]);
const KINDS = ["Reunión","Llamada","Correo","Visita","Taller / adiestramiento","Mensaje","Otro"];
const CRM = {
  interactions: [], proposals: [], loaded: false,
  async load(){
    this.loaded = false; if (!AUTH.isAdmin()) return;
    try {
      const d = APP_CONFIG.backend === "local" ? (await IDB.get("crm") || {}) : (await SB.rpc("api_crm_get", { p_session: AUTH.token }) || {});
      this.interactions = d.interactions || []; this.proposals = d.proposals || []; this.loaded = true;
    } catch(e){ console.warn("crm", e); }
  },
  async local(){ await IDB.put("crm", { interactions: this.interactions, proposals: this.proposals }); },
  async saveInteraction(row){
    let v;
    if (APP_CONFIG.backend === "local"){ v = { id: row.id || String(Date.now()), created_at: nowISO(), ...row }; }
    else v = await SB.rpc("api_crm_save_interaction", { p_session: AUTH.token, p_row: row });
    const i = this.interactions.findIndex(x => x.id === v.id); if (i >= 0) this.interactions[i] = v; else this.interactions.unshift(v);
    if (APP_CONFIG.backend === "local") await this.local(); return v;
  },
  async delInteraction(id){ if (APP_CONFIG.backend !== "local") await SB.rpc("api_crm_delete_interaction", { p_session: AUTH.token, p_id: id }); this.interactions = this.interactions.filter(x => x.id !== id); if (APP_CONFIG.backend === "local") await this.local(); },
  async saveProposal(row){
    const amt = v => { const n = Number(String(v ?? "").replace(/[^0-9.]/g, "")); return v === "" || v == null || !isFinite(n) || !String(v).match(/\d/) ? null : n; };
    row = { ...row, amount_requested: amt(row.amount_requested), amount_awarded: amt(row.amount_awarded) };
    let v;
    if (APP_CONFIG.backend === "local"){ const old = this.proposals.find(x => x.id === row.id);
      v = { history: [], created_at: nowISO(), ...old, ...row, id: row.id || String(Date.now()), updated_at: nowISO() };
      if (!old || old.stage !== v.stage) v.history = [...(old?.history || []), { stage: v.stage, at: nowISO() }]; }
    else v = await SB.rpc("api_save_proposal", { p_session: AUTH.token, p_row: row });
    const i = this.proposals.findIndex(x => x.id === v.id); if (i >= 0) this.proposals[i] = v; else this.proposals.unshift(v);
    if (APP_CONFIG.backend === "local") await this.local(); return v;
  },
  async delProposal(id){ if (APP_CONFIG.backend !== "local") await SB.rpc("api_delete_proposal", { p_session: AUTH.token, p_id: id }); this.proposals = this.proposals.filter(x => x.id !== id); if (APP_CONFIG.backend === "local") await this.local(); },
  forPerson(o){ return { inter: this.interactions.filter(x => x.orcid === o), props: this.proposals.filter(p => p.pi_orcid === o || (p.team || []).some(t => t.orcid === o)) }; },
};
const crmChanged = () => { const n = parseHash().name; if (["crm","investigador","oportunidades","seguimiento"].includes(n)) route(); };
const pName = o => { const R = STATE.researchers.get(o); return R ? fullName(R) : o || "—"; };
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const isoDay = d => d ? String(d).slice(0, 10) : "";

/* ---------- selector de investigador (datalist) ---------- */
function personDatalist(){
  if (document.getElementById("crmPeople")) return;
  const dl = document.createElement("datalist"); dl.id = "crmPeople";
  dl.innerHTML = researchers().map(R => `<option value="${esc(fullName(R))} — ${esc(R.affiliation.campus)} — ${esc(R.orcid)}">`).join("");
  document.body.appendChild(dl);
}
const orcidFrom = v => (String(v || "").match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/) || [])[0] || "";
const personLabel = o => { const R = STATE.researchers.get(o); return R ? `${fullName(R)} — ${R.affiliation.campus} — ${o}` : o || ""; };

/* ---------- editor de propuesta ---------- */
function openProposal(p = {}){
  document.getElementById("crmDatalist")?.remove(); document.getElementById("crmPeople")?.remove(); personDatalist();
  document.querySelector(".modal-back")?.remove();
  const team = [...(p.team || [])];
  const back = document.createElement("div"); back.className = "modal-back";
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="modal-head"><div><div class="crumbs">CRM · Propuesta</div><h2>${p.id ? "Editar propuesta" : "Nueva propuesta"}</h2></div><button class="btn ghost" id="ppClose">✕</button></div>
    <div class="modal-body"><div class="fields om-sig-fields">
      <label class="note" style="grid-column:1/-1">Título *<input type="text" id="ppTitle" value="${esc(p.title || "")}"></label>
      <label class="note">Etapa<select id="ppStage">${STAGES.map(s => `<option ${s === (p.stage || "Idea") ? "selected" : ""}>${s}</option>`).join("")}</select></label>
      <label class="note">Financiador<input type="text" id="ppSponsor" value="${esc(p.sponsor || "")}"></label>
      <label class="note">Tipo<input type="text" id="ppSType" list="ppTypes" value="${esc(p.sponsor_type || "")}"><datalist id="ppTypes">${["Federal","Fundación","Industria","Sin fines de lucro","Estatal / Puerto Rico","Sociedad / asociación","Internacional"].map(t => `<option>${t}</option>`).join("")}</datalist></label>
      <label class="note">Nº convocatoria<input type="text" id="ppNum" value="${esc(p.opp_number || "")}"></label>
      <label class="note" style="grid-column:1/-1">Enlace de la convocatoria<input type="text" id="ppUrl" value="${esc(p.opp_url || "")}"></label>
      <label class="note" style="grid-column:1/-1">Investigador(a) principal (PI)<input type="text" id="ppPI" list="crmPeople" placeholder="Escribe el nombre…" value="${esc(personLabel(p.pi_orcid))}"></label>
      <label class="note" style="grid-column:1/-1">Equipo <span class="note">(escribe un nombre y pulsa Enter)</span><input type="text" id="ppTeamIn" list="crmPeople" placeholder="Añadir miembro…"></label>
      <div id="ppTeam" style="grid-column:1/-1"></div>
      <label class="note">Recinto<input type="text" id="ppCampus" value="${esc(p.campus || "")}"></label>
      <label class="note">Fecha límite<input type="date" id="ppDeadline" value="${(() => { const d = GRANTS.date(p.deadline) || (p.deadline && new Date(p.deadline)); return d && !isNaN(d) ? d.toISOString().slice(0, 10) : ""; })()}"></label>
      <label class="note">Monto solicitado (USD)<input type="text" id="ppReq" value="${esc(p.amount_requested ?? "")}"></label>
      <label class="note">Monto otorgado (USD)<input type="text" id="ppAw" value="${esc(p.amount_awarded ?? "")}"></label>
      <label class="note">Sometida el<input type="date" id="ppSub" value="${isoDay(p.submitted_on)}"></label>
      <label class="note">Decisión el<input type="date" id="ppDec" value="${isoDay(p.decision_on)}"></label>
      <label class="note" style="grid-column:1/-1">Notas<textarea id="ppNotes" rows="4" style="width:100%">${esc(p.notes || "")}</textarea></label></div>
      ${(p.history || []).length ? `<p class="note">Historial: ${(p.history || []).map(h => `${esc(h.stage)} (${esc(new Date(h.at).toLocaleDateString("es"))})`).join(" → ")}</p>` : ""}
      <div class="row" style="margin-top:8px"><button class="primary" id="ppSave">Guardar</button>${p.id ? `<button class="btn ghost" id="ppDel">Borrar</button>` : ""}<span class="note" id="ppSt"></span></div></div></div>`;
  document.body.appendChild(back);
  const $m = id => back.querySelector("#" + id), close = () => back.remove();
  $m("ppClose").onclick = close; back.addEventListener("click", e => { if (e.target === back) close(); });
  const drawTeam = () => { $m("ppTeam").innerHTML = team.map((t, i) => `<span class="tag">${esc(pName(t.orcid))}${t.role ? ` · ${esc(t.role)}` : ""} <a href="#" data-rm="${i}" aria-label="Quitar">✕</a></span>`).join("") || `<span class="note">Sin miembros.</span>`;
    $m("ppTeam").querySelectorAll("[data-rm]").forEach(a => a.onclick = e => { e.preventDefault(); team.splice(Number(a.dataset.rm), 1); drawTeam(); }); };
  $m("ppTeamIn").addEventListener("keydown", e => { if (e.key !== "Enter") return; e.preventDefault(); const o = orcidFrom(e.target.value); if (!o){ $m("ppSt").textContent = "Elige a la persona de la lista."; return; }
    if (!team.some(t => t.orcid === o)) team.push({ orcid: o, name: pName(o), role: "Co-I" }); e.target.value = ""; drawTeam(); });
  $m("ppPI").addEventListener("change", e => { const R = STATE.researchers.get(orcidFrom(e.target.value)); if (R && !$m("ppCampus").value) $m("ppCampus").value = R.affiliation.campus; });
  drawTeam();
  $m("ppSave").onclick = async () => {
    const title = $m("ppTitle").value.trim(); if (!title){ $m("ppSt").textContent = "El título es obligatorio."; return; }
    const pi = orcidFrom($m("ppPI").value);
    if ($m("ppPI").value.trim() && !pi){ $m("ppSt").textContent = "Elige el PI de la lista."; return; }
    let url = $m("ppUrl").value.trim(); if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    const row = { ...(p.id ? { id: p.id } : {}), title, stage: $m("ppStage").value, sponsor: $m("ppSponsor").value.trim(), sponsor_type: $m("ppSType").value.trim(),
      opp_id: p.opp_id || "", opp_number: $m("ppNum").value.trim(), opp_url: url, pi_orcid: pi, team, campus: $m("ppCampus").value.trim(),
      deadline: toMDY($m("ppDeadline").value), amount_requested: $m("ppReq").value.trim(), amount_awarded: $m("ppAw").value.trim(),
      submitted_on: $m("ppSub").value, decision_on: $m("ppDec").value, notes: $m("ppNotes").value };
    if (row.stage === "Sometida" && !row.submitted_on) row.submitted_on = new Date().toISOString().slice(0, 10);
    if (["Otorgada","No otorgada"].includes(row.stage) && !row.decision_on) row.decision_on = new Date().toISOString().slice(0, 10);
    $m("ppSt").textContent = "Guardando…";
    try { await CRM.saveProposal(row); close(); crmChanged(); } catch(e){ $m("ppSt").textContent = `✗ ${e.message}`; }
  };
  if ($m("ppDel")) $m("ppDel").onclick = async () => { if (!confirm("¿Borrar esta propuesta?")) return; try { await CRM.delProposal(p.id); close(); crmChanged(); } catch(e){ $m("ppSt").textContent = `✗ ${e.message}`; } };
}
/** Propuesta nueva a partir de una convocatoria (Grants.gov o propia). */
function proposalFromCall(c, pi = ""){
  openProposal({ title: c.title, sponsor: c.agency, sponsor_type: c.custom ? c.sponsorType : "Federal", opp_id: String(c.id), opp_number: c.number, opp_url: GRANTS.url(c),
    deadline: c.closeDate, pi_orcid: pi, campus: pi ? STATE.researchers.get(pi)?.affiliation.campus : "", stage: "Idea" });
}

/* ---------- editor de interacción ---------- */
function openInteraction(x = {}){
  document.getElementById("crmPeople")?.remove(); personDatalist(); document.querySelector(".modal-back")?.remove();
  const back = document.createElement("div"); back.className = "modal-back";
  const props = CRM.proposals;
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="modal-head"><div><div class="crumbs">CRM · Interacción</div><h2>${x.id ? "Editar interacción" : "Registrar interacción"}</h2></div><button class="btn ghost" id="ixClose">✕</button></div>
    <div class="modal-body"><div class="fields om-sig-fields">
      <label class="note" style="grid-column:1/-1">Investigador(a) *<input type="text" id="ixWho" list="crmPeople" value="${esc(personLabel(x.orcid))}"></label>
      <label class="note">Fecha<input type="date" id="ixDate" value="${isoDay(x.on_date) || new Date().toISOString().slice(0, 10)}"></label>
      <label class="note">Tipo<select id="ixKind">${KINDS.map(k => `<option ${k === (x.kind || "Reunión") ? "selected" : ""}>${k}</option>`).join("")}</select></label>
      <label class="note" style="grid-column:1/-1">Resumen<textarea id="ixSum" rows="3" style="width:100%">${esc(x.summary || "")}</textarea></label>
      <label class="note" style="grid-column:1/-1">Próximo paso<input type="text" id="ixNext" value="${esc(x.next_step || "")}"></label>
      <label class="note">Fecha del próximo paso<input type="date" id="ixNextD" value="${isoDay(x.next_date)}"></label>
      <label class="note"><input type="checkbox" id="ixDone" ${x.done ? "checked" : ""}> Seguimiento completado</label>
      <label class="note" style="grid-column:1/-1">Propuesta relacionada<select id="ixProp"><option value="">—</option>${props.map(p => `<option value="${esc(p.id)}" ${p.id === x.proposal_id ? "selected" : ""}>${esc(p.title)}</option>`).join("")}</select></label></div>
      <div class="row" style="margin-top:8px"><button class="primary" id="ixSave">Guardar</button>${x.id ? `<button class="btn ghost" id="ixDel">Borrar</button>` : ""}<span class="note" id="ixSt"></span></div></div></div>`;
  document.body.appendChild(back);
  const $m = id => back.querySelector("#" + id), close = () => back.remove();
  $m("ixClose").onclick = close; back.addEventListener("click", e => { if (e.target === back) close(); });
  $m("ixSave").onclick = async () => {
    const o = orcidFrom($m("ixWho").value); if (!o){ $m("ixSt").textContent = "Elige a la persona de la lista."; return; }
    const row = { ...(x.id ? { id: x.id } : {}), orcid: o, on_date: $m("ixDate").value, kind: $m("ixKind").value, summary: $m("ixSum").value, next_step: $m("ixNext").value,
      next_date: $m("ixNextD").value, done: $m("ixDone").checked, proposal_id: $m("ixProp").value };
    $m("ixSt").textContent = "Guardando…";
    try { await CRM.saveInteraction(row); close(); crmChanged(); } catch(e){ $m("ixSt").textContent = `✗ ${e.message}`; }
  };
  if ($m("ixDel")) $m("ixDel").onclick = async () => { if (!confirm("¿Borrar esta interacción?")) return; await CRM.delInteraction(x.id); close(); crmChanged(); };
}

/* ---------- vista CRM ---------- */
const CRMV = { tab: "pipeline", mode: "board", q: "", campus: "", sponsor: "" };
function viewCRM(el){
  const P = CRM.proposals, I = CRM.interactions, t0 = today0();
  const due = I.filter(x => x.next_date && !x.done);
  const overdue = due.filter(x => new Date(x.next_date + "T00:00") < t0);
  el.innerHTML = head(`${icon("users")} CRM`, "CRM de investigadores y propuestas", "Propuestas en curso, interacciones con investigadores y agenda de seguimiento. Solo lo ve el administrador.",
    `<span class="seg" id="crmTab"><button data-t="pipeline" class="${CRMV.tab === "pipeline" ? "on" : ""}">Propuestas (${fmt(P.length)})</button><button data-t="agenda" class="${CRMV.tab === "agenda" ? "on" : ""}">Agenda${overdue.length ? ` <b style="color:#c0352f">(${overdue.length} vencidos)</b>` : ` (${due.length})`}</button><button data-t="people" class="${CRMV.tab === "people" ? "on" : ""}">Investigadores</button></span>`)
    + (CRM.loaded ? "" : `<div class="notice">No se pudo cargar el CRM. Si es la primera vez, falta crear sus tablas en Supabase (archivo supabase/crm.sql).</div>`)
    + `<div class="row" style="margin-bottom:12px"><button class="primary" id="crmNewP">＋ Nueva propuesta</button><button id="crmNewI">＋ Registrar interacción</button></div><div id="crmBody"></div>`;
  $("crmTab").onclick = e => { const b = e.target.closest("button"); if (!b) return; CRMV.tab = b.dataset.t; viewCRM(el); };
  $("crmNewP").onclick = () => openProposal(); $("crmNewI").onclick = () => openInteraction();
  if (CRMV.tab === "agenda") return drawAgenda($("crmBody"));
  if (CRMV.tab === "people") return drawCrmPeople($("crmBody"));
  drawPipeline($("crmBody"));
}
function drawPipeline(box){
  const P = CRM.proposals, sum = (l, k) => l.reduce((s, p) => s + (Number(p[k]) || 0), 0);
  const open = P.filter(p => STAGE_OPEN.has(p.stage)), won = P.filter(p => p.stage === "Otorgada"), lost = P.filter(p => p.stage === "No otorgada");
  const decided = won.length + lost.length;
  box.innerHTML = `<div class="kpis">
      <div class="kpi kpi-total"><b>${fmt(open.length)}</b><span>Propuestas activas · ${money$(sum(open, "amount_requested"))} solicitados</span></div>
      <div class="kpi"><b>${fmt(P.filter(p => ["Sometida","En evaluación"].includes(p.stage)).length)}</b><span>Sometidas / en evaluación</span></div>
      <div class="kpi"><b>${fmt(won.length)}</b><span>Otorgadas · ${money$(sum(won, "amount_awarded"))}</span></div>
      <div class="kpi"><b>${decided ? Math.round(100 * won.length / decided) + "%" : "—"}</b><span>Tasa de éxito (${fmt(decided)} con decisión)</span></div></div>
    <div class="filters"><input type="search" id="pfQ" placeholder="Buscar por título, financiador o investigador…" value="${esc(CRMV.q)}">
      <select id="pfCampus"><option value="">Todos los recintos</option>${uniq(P.map(p => p.campus)).sort().map(c => `<option ${c === CRMV.campus ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <span class="seg" id="pfMode"><button data-m="board" class="${CRMV.mode === "board" ? "on" : ""}">Tablero</button><button data-m="table" class="${CRMV.mode === "table" ? "on" : ""}">Tabla</button></span>
      <button type="button" id="pfCsv">Descargar CSV</button></div><div id="pfList"></div>`;
  const filt = () => { const q = norm(CRMV.q); return P.filter(p => (!CRMV.campus || p.campus === CRMV.campus) && (!q || norm(`${p.title} ${p.sponsor} ${pName(p.pi_orcid)} ${(p.team || []).map(t => pName(t.orcid)).join(" ")} ${p.opp_number}`).includes(q))); };
  const card = p => { const d = GRANTS.date(p.deadline), days = d ? Math.ceil((d - today0()) / 864e5) : null;
    return `<div class="crm-card" draggable="true" data-pid="${esc(p.id)}"><b>${esc(p.title)}</b><small>${esc(p.sponsor || "—")}${p.opp_number ? " · " + esc(p.opp_number) : ""}</small>
      <small>PI: ${p.pi_orcid ? `<a href="#/investigador/${esc(p.pi_orcid)}/crm">${esc(pName(p.pi_orcid))}</a>` : "—"}${(p.team || []).length ? ` · +${p.team.length}` : ""}</small>
      <small>${p.amount_awarded ? `<b>${money$(p.amount_awarded)} otorgados</b>` : p.amount_requested ? `${money$(p.amount_requested)} solicitados` : ""}${d ? ` · <span class="${days !== null && days >= 0 && days <= 14 && STAGE_OPEN.has(p.stage) ? "warn-t" : ""}">límite ${esc(p.deadline)}${days !== null && days >= 0 ? ` (${days} d)` : ""}</span>` : ""}</small></div>`; };
  const draw = () => {
    const L = filt();
    if (CRMV.mode === "table"){
      $("pfList").innerHTML = !L.length ? `<div class="empty"><b>Aún no hay propuestas.</b>Créalas aquí o desde una convocatoria («＋ Propuesta»).</div>` : `<div class="tablewrap" style="max-height:none"><table class="mini"><thead><tr><th>Propuesta</th><th>Etapa</th><th>PI</th><th>Financiador</th><th>Fecha límite</th><th class="num">Solicitado</th><th class="num">Otorgado</th></tr></thead><tbody>
        ${L.map(p => `<tr data-pid="${esc(p.id)}" style="cursor:pointer"><td><b>${esc(p.title)}</b></td><td><span class="stage s${STAGES.indexOf(p.stage)}">${esc(p.stage)}</span></td><td>${esc(pName(p.pi_orcid))}</td><td>${esc(p.sponsor || "")}</td><td>${esc(p.deadline || "")}</td><td class="num">${p.amount_requested ? money$(p.amount_requested) : ""}</td><td class="num">${p.amount_awarded ? money$(p.amount_awarded) : ""}</td></tr>`).join("")}</tbody></table></div>`;
    } else {
      $("pfList").innerHTML = `<div class="kanban">${STAGES.map((s, i) => { const l = L.filter(p => p.stage === s);
        return `<div class="kcol" data-stage="${esc(s)}"><div class="khead s${i}">${esc(s)} <span>${l.length}</span></div>${l.map(card).join("") || `<p class="note" style="padding:6px">—</p>`}</div>`; }).join("")}</div>
        <p class="note">Arrastra una tarjeta a otra columna para cambiar su etapa; haz clic para editarla.</p>`;
      $("pfList").querySelectorAll(".crm-card").forEach(c => { c.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", c.dataset.pid); }); });
      $("pfList").querySelectorAll(".kcol").forEach(col => {
        col.addEventListener("dragover", e => { e.preventDefault(); col.classList.add("over"); });
        col.addEventListener("dragleave", () => col.classList.remove("over"));
        col.addEventListener("drop", async e => { e.preventDefault(); col.classList.remove("over"); const p = CRM.proposals.find(x => x.id === e.dataTransfer.getData("text/plain")); if (!p || p.stage === col.dataset.stage) return;
          const row = { ...p, stage: col.dataset.stage }; if (row.stage === "Sometida" && !row.submitted_on) row.submitted_on = new Date().toISOString().slice(0, 10);
          if (["Otorgada","No otorgada"].includes(row.stage) && !row.decision_on) row.decision_on = new Date().toISOString().slice(0, 10);
          try { await CRM.saveProposal(row); draw(); } catch(err){ alert(err.message); } });
      });
    }
    $("pfList").querySelectorAll("[data-pid]").forEach(n => n.addEventListener("click", e => { if (e.target.closest("a")) return; openProposal(CRM.proposals.find(x => x.id === n.dataset.pid)); }));
  };
  $("pfQ").addEventListener("input", e => { CRMV.q = e.target.value; draw(); });
  $("pfCampus").addEventListener("input", e => { CRMV.campus = e.target.value; draw(); });
  $("pfMode").onclick = e => { const b = e.target.closest("button"); if (!b) return; CRMV.mode = b.dataset.m; $("pfMode").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); draw(); };
  $("pfCsv").onclick = () => { const qv = v => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const h = ["titulo","etapa","pi","orcid_pi","equipo","recinto","financiador","tipo","convocatoria","fecha_limite","solicitado","otorgado","sometida","decision","enlace","notas"];
    const lines = [h.join(",")].concat(filt().map(p => [p.title, p.stage, pName(p.pi_orcid), p.pi_orcid, (p.team || []).map(t => pName(t.orcid)).join(" | "), p.campus, p.sponsor, p.sponsor_type, p.opp_number, p.deadline, p.amount_requested, p.amount_awarded, isoDay(p.submitted_on), isoDay(p.decision_on), p.opp_url, p.notes].map(qv).join(",")));
    saveBlob(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" }), `upr_propuestas_${new Date().toISOString().slice(0,10)}.csv`); };
  draw();
}
function drawAgenda(box){
  const t0 = today0(), I = CRM.interactions;
  const due = I.filter(x => x.next_date && !x.done).sort((a, b) => a.next_date.localeCompare(b.next_date));
  const recent = I.slice(0, 40);
  const row = (x, recentRow = false) => { const d = x.next_date ? new Date(x.next_date + "T00:00") : null, late = d && d < t0 && !x.done;
    return `<tr data-iid="${esc(x.id)}"><td>${x.next_date ? `<b class="${late ? "warn-t" : ""}">${esc(new Date(x.next_date + "T00:00").toLocaleDateString("es"))}${late ? " · vencido" : ""}</b>` : esc(new Date(x.on_date + "T00:00").toLocaleDateString("es"))}</td>
      <td><a href="#/investigador/${esc(x.orcid)}/crm">${esc(pName(x.orcid))}</a></td><td>${esc(x.kind)}</td><td>${esc(recentRow ? (x.summary || x.next_step || "") : (x.next_step || x.summary || ""))}</td>
      <td>${x.next_date && !x.done ? `<button class="btn ghost" data-done="${esc(x.id)}">✓ Hecho</button>` : ""}<button class="btn ghost" data-ied="${esc(x.id)}">Editar</button></td></tr>`; };
  box.innerHTML = `<div class="card"><h2>Próximos seguimientos (${fmt(due.length)})</h2>${due.length ? `<table class="mini"><thead><tr><th>Fecha</th><th>Investigador</th><th>Tipo</th><th>Próximo paso</th><th></th></tr></thead><tbody>${due.map(row).join("")}</tbody></table>` : `<p class="note">No hay seguimientos pendientes.</p>`}</div>
    <div class="card" style="margin-top:16px"><h2>Interacciones recientes</h2>${recent.length ? `<table class="mini"><thead><tr><th>Fecha</th><th>Investigador</th><th>Tipo</th><th>Resumen</th><th></th></tr></thead><tbody>${recent.map(x => row({ ...x, next_date: null }, true)).join("")}</tbody></table>` : `<p class="note">Aún no hay interacciones registradas.</p>`}</div>`;
  box.querySelectorAll("[data-done]").forEach(b => b.onclick = async () => { const x = CRM.interactions.find(y => y.id === b.dataset.done); await CRM.saveInteraction({ ...x, done: true }); drawAgenda(box); });
  box.querySelectorAll("[data-ied]").forEach(b => b.onclick = () => openInteraction(CRM.interactions.find(y => y.id === b.dataset.ied)));
}
function drawCrmPeople(box){
  const t0 = today0(), q = norm(CRMV.q);
  const by = new Map();
  const get = o => by.get(o) || by.set(o, { o, inter: [], props: [], sent: 0, last: null, next: null }).get(o);
  for (const x of CRM.interactions){ const r = get(x.orcid); r.inter.push(x); if (!r.last || x.on_date > r.last) r.last = x.on_date; if (x.next_date && !x.done && (!r.next || x.next_date < r.next)) r.next = x.next_date; }
  for (const p of CRM.proposals){ if (p.pi_orcid) get(p.pi_orcid).props.push(p); for (const t of p.team || []) get(t.orcid).props.push(p); }
  for (const e of OUTREACH.list) for (const r of e.recipients || []) get(r.orcid).sent++;
  const L = [...by.values()].filter(r => !q || norm(pName(r.o)).includes(q)).sort((a, b) => (a.next || "9999").localeCompare(b.next || "9999") || (b.last || "").localeCompare(a.last || ""));
  box.innerHTML = `<div class="filters"><input type="search" id="cpQ" placeholder="Buscar investigador…" value="${esc(CRMV.q)}"></div>
    ${!L.length ? `<div class="empty"><b>Aún no hay investigadores en el CRM.</b>Aparecen al registrar interacciones, propuestas o envíos.</div>` : `<div class="tablewrap" style="max-height:none"><table class="mini"><thead><tr><th>Investigador</th><th>Recinto</th><th>Tipo</th><th>Último contacto</th><th>Próximo seguimiento</th><th class="num">Interacciones</th><th class="num">Propuestas</th><th class="num">Oportunidades enviadas</th></tr></thead><tbody>
    ${L.map(r => { const R = STATE.researchers.get(r.o), late = r.next && new Date(r.next + "T00:00") < t0;
      return `<tr><td><a href="#/investigador/${esc(r.o)}/crm"><b>${esc(pName(r.o))}</b></a></td><td>${esc(R?.affiliation.campus || "")}</td><td>${R ? esc(TYPE_LABEL[personType(R)]) : ""}</td>
        <td>${r.last ? esc(new Date(r.last + "T00:00").toLocaleDateString("es")) : "—"}</td><td class="${late ? "warn-t" : ""}">${r.next ? esc(new Date(r.next + "T00:00").toLocaleDateString("es")) + (late ? " · vencido" : "") : "—"}</td>
        <td class="num">${fmt(r.inter.length)}</td><td class="num">${fmt(uniq(r.props.map(p => p.id)).length)}</td><td class="num">${fmt(r.sent)}</td></tr>`; }).join("")}</tbody></table></div>`}`;
  $("cpQ").addEventListener("input", e => { CRMV.q = e.target.value; const pos = e.target.selectionStart; drawCrmPeople(box); const n = $("cpQ"); n.focus(); n.setSelectionRange(pos, pos); });
}
/** Pestaña CRM del perfil. */
function profileCRM(R, box){
  const { inter, props } = CRM.forPerson(R.orcid), sent = OUTREACH.list.filter(e => (e.recipients || []).some(r => r.orcid === R.orcid));
  box.innerHTML = `<div class="row" style="margin-bottom:10px"><button class="primary" id="pcI">＋ Registrar interacción</button><button id="pcP">＋ Nueva propuesta con esta persona como PI</button></div>
    <div class="grid2 even"><div><h3 style="margin-top:0">Interacciones (${fmt(inter.length)})</h3>${inter.length ? `<ul class="pubs">${inter.map(x => `<li><b>${esc(x.kind)}</b> · ${esc(new Date(x.on_date + "T00:00").toLocaleDateString("es"))} <a href="#" data-ied="${esc(x.id)}">editar</a><div class="m">${esc(x.summary || "")}</div>${x.next_step || x.next_date ? `<div class="m">Próximo: ${esc(x.next_step || "")}${x.next_date ? ` · ${esc(new Date(x.next_date + "T00:00").toLocaleDateString("es"))}` : ""}${x.done ? " ✓" : ""}</div>` : ""}</li>`).join("")}</ul>` : `<p class="note">Sin interacciones registradas.</p>`}</div>
      <div><h3 style="margin-top:0">Propuestas (${fmt(props.length)})</h3>${props.length ? `<ul class="pubs">${props.map(p => `<li><a href="#" data-pid="${esc(p.id)}"><b>${esc(p.title)}</b></a> <span class="stage s${STAGES.indexOf(p.stage)}">${esc(p.stage)}</span><div class="m">${p.pi_orcid === R.orcid ? "PI" : "Equipo"} · ${esc(p.sponsor || "")}${p.deadline ? ` · límite ${esc(p.deadline)}` : ""}${p.amount_awarded ? ` · ${money$(p.amount_awarded)} otorgados` : p.amount_requested ? ` · ${money$(p.amount_requested)} solicitados` : ""}</div></li>`).join("")}</ul>` : `<p class="note">Sin propuestas.</p>`}
      <h3>Oportunidades enviadas (${fmt(sent.length)})</h3>${sent.length ? `<ul class="pubs">${sent.map(e => `<li>${esc(e.opp_title)} · ${esc(new Date(e.created_at).toLocaleDateString("es"))} · <b>${esc(e.recipients.find(r => r.orcid === R.orcid)?.status || "Sin respuesta")}</b></li>`).join("")}</ul>` : `<p class="note">Ninguna.</p>`}</div></div>`;
  $("pcI").onclick = () => openInteraction({ orcid: R.orcid });
  $("pcP").onclick = () => openProposal({ pi_orcid: R.orcid, campus: R.affiliation.campus });
  box.querySelectorAll("[data-ied]").forEach(a => a.onclick = e => { e.preventDefault(); openInteraction(CRM.interactions.find(x => x.id === a.dataset.ied)); });
  box.querySelectorAll("[data-pid]").forEach(a => a.onclick = e => { e.preventDefault(); openProposal(CRM.proposals.find(x => x.id === a.dataset.pid)); });
}
ROUTES.crm = viewCRM;
