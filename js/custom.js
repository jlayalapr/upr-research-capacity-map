"use strict";
/* =====================================================================
   CONVOCATORIAS PROPIAS (fundaciones, industria, SPIN, manuales)
   El administrador las añade a mano o importa un CSV/Excel (p. ej., una
   exportación de SPIN). Las áreas UPR se deducen del texto con las mismas
   reglas de financiamiento que usan los perfiles, y se pueden corregir.
   Aparecen en Oportunidades junto a Grants.gov, con equipo sugerido,
   borrador de correo y registro de envíos.
   ===================================================================== */
const SPONSOR_TYPES = ["Fundación","Industria","Sin fines de lucro","Federal","Estatal / Puerto Rico","Sociedad / asociación","Universidad","Internacional","Otra"];
const SP_SHORT = { "Fundación": "FUND", "Industria": "IND", "Sin fines de lucro": "NPO", "Federal": "FED", "Estatal / Puerto Rico": "PR", "Sociedad / asociación": "SOC", "Universidad": "UNIV", "Internacional": "INTL", "Otra": "OTRA" };
function normSponsorType(s, sponsor = ""){
  const t = norm(`${s || ""}`), n = norm(sponsor);
  if (SPONSOR_TYPES.includes(s)) return s;
  if (/found|fundac|philanthrop|charit|private non/.test(t)) return "Fundación";
  if (/non.?profit|not.?for.?profit|sin fines/.test(t)) return /societ|assoc|asociac/.test(n) ? "Sociedad / asociación" : "Sin fines de lucro";
  if (/corp|industr|compan|for.?profit|business|commercial|empresa/.test(t)) return "Industria";
  if (/federal|u\.?s\.? gov|national gov/.test(t)) return "Federal";
  if (/state|local|municipal|territor|puerto rico|estatal/.test(t)) return "Estatal / Puerto Rico";
  if (/assoc|societ|professional|academ(y|ies)|council|asociac/.test(t)) return "Sociedad / asociación";
  if (/univers|college|academic/.test(t)) return "Universidad";
  if (/foreign|international|internacional|non.?us/.test(t)) return "Internacional";
  if (/foundation|fundaci|trust|fund\b/.test(n)) return "Fundación";
  if (/societ|association|asociaci|academy|council/.test(n)) return "Sociedad / asociación";
  if (/\binc\b|corp|llc|company|pharma|technolog/.test(n)) return "Industria";
  if (/national (science|institutes?)|department of|agency|administration|nasa|noaa/.test(n)) return "Federal";
  if (/puerto ric|puertorriq/.test(n)) return "Estatal / Puerto Rico";
  return s ? "Otra" : "";
}
/** Áreas UPR que coinciden con el texto (mismas reglas que las áreas de financiamiento de los perfiles). */
function oppAreas(text){ const t = norm(text || ""); return COMPILED_FUNDING.filter(r => r.re.every(re => re.test(t))).map(r => r.label); }
/** Fecha en cualquier formato común → MM/DD/YYYY. Con varias fechas, la próxima que no haya pasado. */
function toMDY(v){
  if (v == null || v === "") return "";
  const fmtD = d => `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
  if (v instanceof Date && !isNaN(v)) return fmtD(v);
  if (typeof v === "number" && v > 20000 && v < 80000) return fmtD(new Date(Math.round((v - 25569) * 864e5) + new Date().getTimezoneOffset() * 6e4));
  const parts = String(v).split(/[;|\n]|,(?=\s*\d)/).map(s => s.trim()).filter(Boolean), today = new Date(); today.setHours(0, 0, 0, 0);
  const ds = parts.map(s => {
    let m;
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s))) return new Date(+(m[3].length === 2 ? "20" + m[3] : m[3]), +m[1] - 1, +m[2]);
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return new Date(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(s.replace(/-/g, " ")); return isNaN(d) ? null : d;
  }).filter(Boolean);
  if (!ds.length) return "";
  return fmtD(ds.filter(d => d >= today).sort((a, b) => a - b)[0] || ds.sort((a, b) => b - a)[0]);
}

const CUSTOM = {
  list: [],
  async load(){
    try { this.list = APP_CONFIG.backend === "local" ? (await IDB.get("custom_opps") || []) : (await SB.rpc("api_get_custom_opps", { p_session: AUTH.token }) || []); }
    catch(e){ console.warn("custom opps", e); this.list = []; }
  },
  async upsert(rows){
    if (APP_CONFIG.backend === "local"){
      for (const r of rows){ const i = r.id ? this.list.findIndex(x => x.id === r.id) : -1;
        if (i >= 0) this.list[i] = { ...this.list[i], ...r }; else this.list.push({ ...r, id: r.id || String(Date.now() + Math.random()), created_at: nowISO() }); }
      await IDB.put("custom_opps", this.list); return { inserted: rows.length, updated: 0 };
    }
    const out = { inserted: 0, updated: 0 };
    for (let i = 0; i < rows.length; i += 500){ const r = await SB.rpc("api_upsert_custom_opps", { p_session: AUTH.token, p_rows: rows.slice(i, i + 500) }); out.inserted += r.inserted; out.updated += r.updated; }
    await this.load(); return out;
  },
  async del(ids){
    if (APP_CONFIG.backend === "local"){ this.list = this.list.filter(x => !ids.includes(x.id)); await IDB.put("custom_opps", this.list); return ids.length; }
    const n = await SB.rpc("api_delete_custom_opps", { p_session: AUTH.token, p_ids: ids }); await this.load(); return n;
  },
  toCall(o){ return { id: `c:${o.id}`, custom: true, cid: o.id, title: o.title, agency: o.sponsor || "", agencyCode: "", number: o.number || "", openDate: o.open_date || "",
    closeDate: o.deadline || "", status: "posted", url: o.url || "", desc: o.description || "", amount: o.amount || "", sponsorType: o.sponsor_type || "", source: o.source || "Manual",
    areas: o.areas?.length ? o.areas : oppAreas(`${o.title} ${o.description} ${o.keywords}`) }; },
  calls(){ return this.list.filter(o => !o.archived).map(o => this.toCall(o)); },
  call(id){ const o = this.list.find(x => `c:${x.id}` === id); return o ? this.toCall(o) : null; },
};
// Grants.gov ↔ propias: enlace, insignia y detalle
{ const _url = GRANTS.url, _badge = GRANTS.badge.bind(GRANTS), _detail = GRANTS.detail;
  GRANTS.url = o => o?.custom ? (o.url || "") : _url(o);
  GRANTS.badge = o => o?.custom ? (SP_SHORT[o.sponsorType] || "OTRA") : _badge(o);
  GRANTS.detail = async function(id, signal){
    if (String(id).startsWith("c:")){ const c = CUSTOM.call(id) || {};
      const n = Number(String(c.amount || "").replace(/[^0-9.]/g, "")) || null;
      return { desc: (c.desc || "").slice(0, 900), ceiling: n, amountText: n ? "" : c.amount, elig: "", contact: "", contactEmail: "", response: c.closeDate }; }
    return _detail.call(this, id, signal);
  };
}
const findCall = id => (typeof CALLS !== "undefined" && CALLS?.get(id)) || CUSTOM.call(id);

/* ---------------- Administración: importar y gestionar ---------------- */
const IMPORT_FIELDS = [
  ["title", "Título *", ["program title","title","opportunity title","opportunity","program name","funding opportunity title","nombre","titulo"]],
  ["sponsor", "Financiador", ["sponsor","sponsor name","funder","agency","funding organization","organization","sponsor/agency","sponsoring organization","financiador"]],
  ["sponsor_type", "Tipo de financiador", ["sponsor type","type of sponsor","organization type","sponsor category","funder type","tipo"]],
  ["number", "Número / ID", ["program number","spin id","prog id","program id","opportunity number","funding opportunity number","id","number","programid"]],
  ["deadline", "Fecha límite", ["deadline","deadline date","due date","next deadline","application deadline","sponsor deadline","submission deadline","deadlines","fecha limite"]],
  ["open_date", "Fecha de apertura", ["open date","posted date","release date","posting date"]],
  ["amount", "Monto", ["amount","max amount","maximum amount","award amount","funding amount","amount (max)","award ceiling","amount maximum","dollar amount","monto"]],
  ["url", "Enlace", ["program url","url","link","web site","website","program website","sponsor url","web address","program link"]],
  ["description", "Descripción", ["synopsis","description","abstract","program description","summary","objective","objectives","descripcion"]],
  ["keywords", "Palabras clave", ["keywords","keyword","subject","subjects","topics","categories","key words"]],
];
const normH = s => norm(String(s || "")).replace(/[^a-z0-9/() ]/g, " ").replace(/\s+/g, " ").trim();
function guessMapping(headers){
  const H = headers.map(normH), map = {};
  for (const [k, , al] of IMPORT_FIELDS){
    let i = H.findIndex(h => al.includes(h));
    if (i < 0) i = H.findIndex(h => al.some(a => a.length > 3 && h.includes(a)));
    if (i >= 0 && !Object.values(map).includes(i)) map[k] = i;
  }
  return map;
}
function parseCSV(text){
  const rows = [], sep = (text.split("\n")[0].match(/;/g) || []).length > (text.split("\n")[0].match(/,/g) || []).length ? ";" : (text.split("\n")[0].includes("\t") ? "\t" : ",");
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++){
    const ch = text[i];
    if (q){ if (ch === '"'){ if (text[i + 1] === '"'){ cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === sep){ row.push(cell); cell = ""; } else if (ch === "\n"){ row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; } else cell += ch;
  }
  if (cell || row.length){ row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim()));
}
async function readSheet(file){
  if (/\.(xlsx|xls)$/i.test(file.name)){
    if (!window.XLSX) await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; s.onload = res; s.onerror = () => rej(new Error("No se pudo cargar el lector de Excel.")); document.head.appendChild(s); });
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }).filter(r => r.some(c => String(c).trim()));
  }
  return parseCSV((await file.text()).replace(/^﻿/, ""));
}
function rowsToOpps(rows, map, source){
  const hdrIdx = 0, out = [];
  for (const r of rows.slice(hdrIdx + 1)){
    const g = k => map[k] != null ? r[map[k]] : "";
    const title = String(g("title") || "").trim(); if (!title) continue;
    const o = { source, title, sponsor: String(g("sponsor") || "").trim(), number: String(g("number") || "").trim(), deadline: toMDY(g("deadline")), open_date: toMDY(g("open_date")),
      amount: String(g("amount") || "").trim(), url: String(g("url") || "").trim(), description: String(g("description") || "").trim(), keywords: String(g("keywords") || "").trim() };
    o.sponsor_type = normSponsorType(String(g("sponsor_type") || ""), o.sponsor);
    if (o.url && !/^https?:\/\//i.test(o.url)) o.url = "https://" + o.url;
    o.areas = oppAreas(`${o.title} ${o.description} ${o.keywords}`);
    out.push(o);
  }
  return out;
}

function adminCustom(){
  const box = $("customBox"); if (!box) return;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const L = [...CUSTOM.list].sort((a, b) => (GRANTS.date(a.deadline)?.getTime() ?? 9e15) - (GRANTS.date(b.deadline)?.getTime() ?? 9e15));
  const past = L.filter(o => { const d = GRANTS.date(o.deadline); return d && d < today; });
  const bySrc = new Map(); for (const o of L) bySrc.set(o.source, (bySrc.get(o.source) || 0) + 1);
  box.innerHTML = `<p class="note" style="margin-top:0"><b>${fmt(L.length)}</b> convocatoria(s) propias${bySrc.size ? ` (${[...bySrc].map(([s, n]) => `${esc(s)}: ${fmt(n)}`).join(" · ")})` : ""}${past.length ? ` · ${fmt(past.length)} vencida(s) <button type="button" id="cuPurge" class="btn ghost">Borrar vencidas</button>` : ""}</p>
    <div class="row"><select id="cuSource"><option>SPIN</option><option>Otra base</option><option>Manual</option></select>
      <input type="file" id="cuFile" accept=".csv,.tsv,.txt,.xlsx,.xls"><span class="note">CSV o Excel. En SPIN: busca, selecciona las oportunidades y usa <i>Export</i> a Excel/CSV.</span></div>
    <div id="cuPreview"></div>
    <details class="diag" style="margin-top:10px" id="cuFormBox"><summary><b>Añadir o editar una convocatoria a mano</b></summary>${customForm()}</details>
    ${L.length ? `<div class="tablewrap" style="margin-top:10px;max-height:340px"><table class="mini"><thead><tr><th>Convocatoria</th><th>Tipo</th><th>Fecha límite</th><th>Áreas UPR</th><th></th></tr></thead><tbody>
      ${L.map(o => `<tr><td>${o.url ? `<a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.title)}</a>` : esc(o.title)}<br><small>${esc(o.sponsor || "")}${o.number ? " · " + esc(o.number) : ""} · ${esc(o.source)}</small></td>
        <td>${esc(o.sponsor_type || "—")}</td><td>${esc(o.deadline || "—")}</td><td><small>${esc((o.areas || []).join(", ") || "—")}</small></td>
        <td><button type="button" class="btn ghost" data-cued="${esc(o.id)}">Editar</button><button type="button" class="btn ghost" data-cudel="${esc(o.id)}">Borrar</button></td></tr>`).join("")}</tbody></table></div>` : ""}
    <p class="note" id="cuSt"></p>`;
  $("cuFile").onchange = async e => { const f = e.target.files[0]; if (!f) return; try { previewImport(await readSheet(f), f.name); } catch(err){ $("cuSt").textContent = `✗ ${err.message}`; } e.target.value = ""; };
  if ($("cuPurge")) $("cuPurge").onclick = async () => { if (!confirm(`¿Borrar ${past.length} convocatoria(s) vencida(s)?`)) return; await CUSTOM.del(past.map(o => o.id)); CALLS_REFRESH(); adminCustom(); };
  box.querySelectorAll("[data-cudel]").forEach(b => b.onclick = async () => { if (!confirm("¿Borrar esta convocatoria?")) return; await CUSTOM.del([b.dataset.cudel]); CALLS_REFRESH(); adminCustom(); });
  box.querySelectorAll("[data-cued]").forEach(b => b.onclick = () => { const o = CUSTOM.list.find(x => x.id === b.dataset.cued); $("cuFormBox").innerHTML = `<summary><b>Editar convocatoria</b></summary>${customForm(o)}`; $("cuFormBox").open = true; bindForm(o); $("cuFormBox").scrollIntoView({ behavior: "smooth", block: "center" }); });
  bindForm();
}
function customForm(o = {}){
  const labels = FUNDING_RULES.map(r => r.label), sel = new Set(o.areas || []);
  return `<div class="fields om-sig-fields" style="margin-top:8px">
    <label class="note" style="grid-column:1/-1">Título *<input type="text" id="cfTitle" value="${esc(o.title || "")}"></label>
    <label class="note">Financiador<input type="text" id="cfSponsor" value="${esc(o.sponsor || "")}"></label>
    <label class="note">Tipo<select id="cfType"><option value="">—</option>${SPONSOR_TYPES.map(t => `<option ${t === o.sponsor_type ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <label class="note">Número / ID<input type="text" id="cfNumber" value="${esc(o.number || "")}"></label>
    <label class="note">Fecha límite<input type="date" id="cfDeadline" value="${(() => { const d = GRANTS.date(o.deadline); return d ? d.toISOString().slice(0, 10) : ""; })()}"></label>
    <label class="note">Monto<input type="text" id="cfAmount" placeholder="p. ej., 50000 o Hasta $250K" value="${esc(o.amount || "")}"></label>
    <label class="note">Enlace<input type="text" id="cfUrl" placeholder="https://…" value="${esc(o.url || "")}"></label>
    <label class="note" style="grid-column:1/-1">Descripción<textarea id="cfDesc" rows="3" style="width:100%">${esc(o.description || "")}</textarea></label>
    <label class="note" style="grid-column:1/-1">Palabras clave<input type="text" id="cfKw" value="${esc(o.keywords || "")}"></label></div>
    <div class="note">Áreas UPR <button type="button" class="btn ghost" id="cfAuto">Sugerir desde el texto</button></div>
    <div class="om-people" id="cfAreas" style="max-height:170px">${labels.map(l => `<label class="om-p"><input type="checkbox" value="${esc(l)}" ${sel.has(l) ? "checked" : ""}><span>${esc(l)}</span></label>`).join("")}</div>
    <div class="row" style="margin-top:8px"><button type="button" class="primary" id="cfSave">${o.id ? "Guardar cambios" : "Añadir convocatoria"}</button>${o.id ? `<button type="button" id="cfCancel">Cancelar</button>` : ""}<span class="note" id="cfSt"></span></div>`;
}
function bindForm(o = null){
  const v = id => $(id).value.trim();
  $("cfAuto").onclick = () => { const a = new Set(oppAreas(`${v("cfTitle")} ${v("cfDesc")} ${v("cfKw")}`)); $("cfAreas").querySelectorAll("input").forEach(i => i.checked = a.has(i.value)); $("cfSt").textContent = a.size ? `${a.size} área(s) sugerida(s).` : "No se detectaron áreas; márcalas a mano."; };
  if ($("cfCancel")) $("cfCancel").onclick = () => adminCustom();
  $("cfSave").onclick = async () => {
    if (!v("cfTitle")){ $("cfSt").textContent = "El título es obligatorio."; return; }
    let url = v("cfUrl"); if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
    const areas = [...$("cfAreas").querySelectorAll("input:checked")].map(i => i.value);
    const row = { ...(o?.id ? { id: o.id } : {}), source: o?.source || "Manual", title: v("cfTitle"), sponsor: v("cfSponsor"), sponsor_type: $("cfType").value || normSponsorType("", v("cfSponsor")),
      number: v("cfNumber"), deadline: toMDY($("cfDeadline").value), open_date: o?.open_date || "", amount: v("cfAmount"), url, description: v("cfDesc"), keywords: v("cfKw"),
      areas: areas.length ? areas : oppAreas(`${v("cfTitle")} ${v("cfDesc")} ${v("cfKw")}`) };
    $("cfSt").textContent = "Guardando…";
    try { await CUSTOM.upsert([row]); CALLS_REFRESH(); adminCustom(); $("cuSt").textContent = `✓ ${o?.id ? "Actualizada" : "Añadida"}: ${row.title}`; }
    catch(e){ $("cfSt").textContent = `✗ ${e.message}`; }
  };
}
function previewImport(rows, name){
  const box = $("cuPreview");
  if (rows.length < 2){ box.innerHTML = `<p class="note">El archivo no tiene filas de datos.</p>`; return; }
  const headers = rows[0].map(String), map = guessMapping(headers);
  const draw = () => {
    const opps = rowsToOpps(rows, map, $("cuSource").value);
    const withA = opps.filter(o => o.areas.length).length, withD = opps.filter(o => o.deadline).length;
    box.innerHTML = `<div class="card" style="box-shadow:none;margin-top:10px"><h3 style="margin-top:0">${esc(name)}: ${fmt(rows.length - 1)} fila(s)</h3>
      <p class="note">Revisa qué columna corresponde a cada dato (se detectaron automáticamente):</p>
      <div class="fields om-sig-fields">${IMPORT_FIELDS.map(([k, l]) => `<label class="note">${l}<select data-map="${k}"><option value="">— no usar —</option>${headers.map((h, i) => `<option value="${i}" ${map[k] === i ? "selected" : ""}>${esc(h)}</option>`).join("")}</select></label>`).join("")}</div>
      <p class="note"><b>${fmt(opps.length)}</b> convocatoria(s) válidas · ${fmt(withD)} con fecha límite · ${fmt(withA)} con áreas UPR detectadas. Si una ya existe (mismo número o mismo título y financiador), se actualiza.</p>
      <div class="tablewrap" style="max-height:220px"><table class="mini"><thead><tr><th>Título</th><th>Financiador</th><th>Tipo</th><th>Fecha límite</th><th>Áreas UPR</th></tr></thead><tbody>
        ${opps.slice(0, 8).map(o => `<tr><td>${esc(o.title)}</td><td>${esc(o.sponsor)}</td><td>${esc(o.sponsor_type)}</td><td>${esc(o.deadline || "—")}</td><td><small>${esc(o.areas.join(", ") || "—")}</small></td></tr>`).join("")}</tbody></table></div>
      <div class="row" style="margin-top:8px"><button type="button" class="primary" id="cuDo" ${opps.length ? "" : "disabled"}>Importar ${fmt(opps.length)}</button><button type="button" id="cuCancel">Cancelar</button><span class="note" id="cuDoSt"></span></div></div>`;
    box.querySelectorAll("[data-map]").forEach(s => s.onchange = () => { if (s.value === "") delete map[s.dataset.map]; else map[s.dataset.map] = Number(s.value); draw(); });
    $("cuCancel").onclick = () => { box.innerHTML = ""; };
    $("cuDo").onclick = async () => { $("cuDo").disabled = true; $("cuDoSt").textContent = "Importando…";
      try { const r = await CUSTOM.upsert(opps); box.innerHTML = ""; CALLS_REFRESH(); adminCustom(); $("cuSt").textContent = `✓ Importadas: ${fmt(r.inserted)} nuevas, ${fmt(r.updated)} actualizadas. Ya aparecen en Oportunidades.`; }
      catch(e){ $("cuDoSt").textContent = `✗ ${e.message}`; $("cuDo").disabled = false; } };
  };
  draw();
}
function CALLS_REFRESH(){ /* las propias se mezclan al dibujar; nada que invalidar en Grants.gov */ }
