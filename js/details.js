"use strict";
/* =====================================================================
   PANTALLAS DE DETALLE (inspiradas en Múcaro)
   - #/convocatoria/<id>: elegibilidad, PI y equipo sugeridos con evidencia
   - #/publicacion/<W…>:  resumen, ODS, palabras clave, financiadores, autores
   - Red de coautoría en Colaboraciones (los N investigadores más productivos)
   ===================================================================== */
const mdy = d => d ? `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}` : "";
const longDate = s => { const d = GRANTS.date(s); return d ? d.toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" }) : (s || "—"); };
const SESSION_CALLS = new Map();

/** Convocatoria de Grants.gov por id (si no está ya en la lista cargada). */
async function fetchCall(id){
  if (SESSION_CALLS.has(id)) return SESSION_CALLS.get(id);
  const r = await fundFetch("grants", "/v1/api/fetchOpportunity", null, { method: "POST", body: { opportunityId: Number(id) } });
  const D = r?.data || {}, s = D.synopsis || D.forecast || {};
  const dt = v => { const m = String(v || "").match(/^([A-Za-z]{3}) (\d{1,2}), (\d{4})/); return m ? mdy(new Date(`${m[1]} ${m[2]} ${m[3]}`)) : ""; };
  const c = { id: String(id), number: D.opportunityNumber || "", title: D.opportunityTitle || `Convocatoria ${id}`, agencyCode: D.agencyDetails?.agencyCode || D.owningAgencyCode || "",
    agency: [D.topAgencyDetails?.agencyName, D.agencyDetails?.agencyName].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ") || D.owningAgencyCode || "", openDate: dt(s.postingDate), closeDate: dt(s.responseDate),
    status: D.synopsis ? "posted" : "forecasted", areas: [] };
  SESSION_CALLS.set(id, c); return c;
}

/* ------------------------- detalle de convocatoria ------------------------- */
async function viewConvocatoria(el, r){
  const id = decodeURIComponent(r.args.join("/"));
  el.innerHTML = `<div class="empty"><b>Cargando la convocatoria…</b></div>`;
  let call = findCall(id), detail = null;
  try { if (!call) call = id.startsWith("c:") ? null : await fetchCall(id); } catch(e){ console.warn(e); }
  if (!call){ el.innerHTML = head("Oportunidades", "Convocatoria no encontrada", "") + `<div class="empty"><b>No se encontró esta convocatoria.</b><a href="#/oportunidades">Volver a Oportunidades</a></div>`; return; }
  try { detail = await GRANTS.detail(call.id); } catch {}
  if (parseHash().name !== "convocatoria") return;
  const areas = call.areas?.length ? call.areas : oppAreas(`${call.title} ${detail?.desc || ""}`);
  const A = capacityAreas(), cands = outreachCandidates({ ...call, areas }, A);
  const pis = cands.filter(x => x.rec?.role === "pi").slice(0, 8), team = cands.filter(x => x.rec?.role === "team").slice(0, 10);
  // evidencia: publicaciones que respaldan el área en cada candidato
  const evIds = new Map();
  for (const x of [...pis, ...team]){
    const ids = uniq((x.R.capacity?.funding_signals || []).filter(f => areas.includes(f.capacity)).flatMap(f => f.supporting_work_ids || [])).slice(0, 3);
    evIds.set(x.R.orcid, ids);
  }
  const d = GRANTS.date(call.closeDate), days = d ? Math.ceil((d - new Date()) / 864e5) : null;
  const url = GRANTS.url(call), badge = GRANTS.badge(call);
  el.innerHTML = `<div class="crumbs" style="margin-bottom:8px"><a href="#/oportunidades">Oportunidades</a> › Convocatoria</div>
    <div class="cv-head"><div class="row" style="gap:8px;align-items:center"><span class="agency ${esc(badge)} sm">${esc(badge)}</span><span class="pill ok">${call.custom ? esc(call.sponsorType || "Propia") : call.status === "forecasted" ? "Anunciada" : "Abierta"}</span>${call.number ? `<span class="note mono">${esc(call.number)}</span>` : ""}</div>
      <h1 style="margin:8px 0 4px">${esc(call.title)}</h1><p class="note" style="margin:0 0 12px">${esc(call.agency)}</p>
      <div class="row" style="align-items:center">${url ? `<a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener">${call.custom ? "Ver anuncio" : "Ver en Grants.gov"} ↗</a>` : ""}
        <span class="note">Fecha límite: <b>${esc(longDate(call.closeDate))}</b>${days !== null && days >= 0 ? ` · ${days} días restantes` : days !== null ? " · vencida" : ""}</span>
        ${AUTH.isAdmin() ? `<span style="flex:1"></span><button class="btn" id="cvMail">✉ Preparar correo</button><button class="btn" id="cvProp">＋ Propuesta</button>` : ""}</div></div>
    <div class="cv-grid"><div class="card">
      <h2>Universidad de Puerto Rico</h2>
      ${call.custom ? `<div class="elig-box note">Convocatoria propia (${esc(call.source || "manual")}): verifica la elegibilidad en el anuncio del financiador.</div>` : detail ? eligBox(detail) : `<div class="elig-box note">No se pudieron traer los detalles de elegibilidad de Grants.gov.</div>`}
      <div class="grid2 even" style="margin-top:14px"><div><h3 class="cv-sub">Posibles investigadores principales (${fmt(pis.length)})</h3><div id="cvPI">${pis.length ? "" : `<p class="note">—</p>`}</div></div>
        <div><h3 class="cv-sub">Posibles miembros del equipo (${fmt(team.length)})</h3><div id="cvTeam">${team.length ? "" : `<p class="note">—</p>`}</div></div></div>
      ${!areas.length ? `<p class="note">No se detectaron áreas UPR para esta convocatoria, por eso no hay sugerencias.</p>` : ""}
      <p class="note">Sugerencias a partir de publicaciones y proyectos (reglas: PI con al menos ${REC_RULES.pi_min_pubs} publicaciones del área y una en los últimos ${REC_RULES.pi_recent_years} años, o fondos previos; equipo con al menos ${REC_RULES.team_min_pubs}). Verifica siempre la elegibilidad y el interés de cada persona.</p></div>
      <div><div class="card"><h2>Detalles</h2><dl class="cv-dl">
        <dt>${call.custom ? "Financiador" : "Agencia"}</dt><dd>${esc(call.agency || "—")}</dd>${call.number ? `<dt>Número</dt><dd>${esc(call.number)}</dd>` : ""}
        <dt>Estado</dt><dd>${call.custom ? "Convocatoria propia" : call.status === "forecasted" ? "Anunciada" : "Abierta"}</dd>
        ${call.openDate ? `<dt>Abre</dt><dd>${esc(longDate(call.openDate))}</dd>` : ""}<dt>Fecha límite</dt><dd>${esc(longDate(call.closeDate))}</dd>
        ${detail?.ceiling ? `<dt>Monto máximo</dt><dd>$${Number(detail.ceiling).toLocaleString("en-US")}</dd>` : call.amount ? `<dt>Monto</dt><dd>${esc(call.amount)}</dd>` : ""}
        ${detail?.costSharing === true ? `<dt>Pareo</dt><dd>Requiere cost sharing</dd>` : ""}${detail?.contactEmail ? `<dt>Contacto</dt><dd>${esc(detail.contact || "")}<br><a href="mailto:${esc(detail.contactEmail)}">${esc(detail.contactEmail)}</a></dd>` : ""}</dl></div>
        <div class="card" style="margin-top:14px"><h2>Áreas de capacidad</h2>${areas.length ? areas.map(l => { const rule = FUNDING_RULES.find(x => x.label === l), nA = A.get(l)?.people.length || 0;
          return `<div style="margin-bottom:10px"><b>${esc(l)}</b><div class="note">${esc(rule?.agencies || "")}${nA ? ` · ${fmt(nA)} investigador(es) UPR` : ""}</div></div>`; }).join("") : `<p class="note">—</p>`}</div>
        ${detail?.desc || call.desc ? `<div class="card" style="margin-top:14px"><h2>Resumen</h2><p class="note">${esc(detail?.desc || call.desc)}</p></div>` : ""}</div></div>`;
  let meta = new Map(); try { meta = await PUBS.meta(uniq([...evIds.values()].flat()).slice(0, 100)); } catch {}
  if (parseHash().name !== "convocatoria") return;
  const person = x => { const ids = evIds.get(x.R.orcid) || [], ev = ids.map(i => meta.get(i)).filter(Boolean);
    return `<div class="cv-person"><a href="#/investigador/${esc(x.R.orcid)}"><b>${esc(fullName(x.R))}</b></a> <small class="note">${esc(x.R.affiliation.campus)}</small>
      <div class="note">${esc((x.rec?.reasons || []).join(" ")) || `${fmt(x.works || 0)} publicación(es) relacionadas con el área.`}</div>
      ${ev.length ? `<ul class="cv-ev">${ev.map(w => `<li><a href="#/publicacion/${esc(w.id)}">${esc(w.title || w.id)}</a> <span class="note">(${esc(w.year || "")})</span></li>`).join("")}</ul>` : ""}
      ${personType(x.R) === "otro" ? `<span class="pill warn">Afiliación por validar</span>` : ""}</div>`; };
  if (pis.length) $("cvPI").innerHTML = pis.map(person).join("");
  if (team.length) $("cvTeam").innerHTML = team.map(person).join("");
  if ($("cvMail")) $("cvMail").onclick = () => openOutreach({ ...call, areas }, A);
  if ($("cvProp")) $("cvProp").onclick = () => proposalFromCall(call, pis[0]?.R.orcid || "");
}

/* ------------------------- detalle de publicación ------------------------- */
const SDG_ES = { 1: "Fin de la pobreza", 2: "Hambre cero", 3: "Salud y bienestar", 4: "Educación de calidad", 5: "Igualdad de género", 6: "Agua limpia y saneamiento", 7: "Energía asequible y no contaminante",
  8: "Trabajo decente y crecimiento económico", 9: "Industria, innovación e infraestructura", 10: "Reducción de las desigualdades", 11: "Ciudades y comunidades sostenibles",
  12: "Producción y consumo responsables", 13: "Acción por el clima", 14: "Vida submarina", 15: "Vida de ecosistemas terrestres", 16: "Paz, justicia e instituciones sólidas", 17: "Alianzas para lograr los objetivos" };
async function viewPublicacion(el, r){
  const id = String(r.args[0] || "").replace(/[^A-Za-z0-9]/g, "");
  el.innerHTML = `<div class="empty"><b>Cargando la publicación…</b></div>`;
  let w;
  try {
    const sel = "id,doi,title,publication_year,publication_date,type,language,primary_location,cited_by_count,open_access,abstract_inverted_index,keywords,primary_topic,sustainable_development_goals,authorships,awards,funders";
    w = await getJSON(`https://api.openalex.org/works/${id}?select=${sel}${OA_CFG.apiKey ? `&api_key=${encodeURIComponent(OA_CFG.apiKey)}` : ""}`);
  } catch(e){ el.innerHTML = head("Publicaciones", "No se pudo cargar la publicación", "") + `<div class="empty"><b>${esc(e.message)}</b><a href="https://openalex.org/${esc(id)}" target="_blank" rel="noopener">Ver en OpenAlex ↗</a></div>`; return; }
  if (parseHash().name !== "publicacion") return;
  const abs = (() => { const inv = w.abstract_inverted_index; if (!inv) return ""; const pos = []; for (const [t, idx] of Object.entries(inv)) for (const i of idx) pos[i] = t; return pos.filter(Boolean).join(" "); })();
  const doi = String(w.doi || "").replace(/^https?:\/\/doi.org\//, ""), src = w.primary_location?.source;
  const byOrcid = new Map(researchers().map(R => [R.orcid, R]));
  const authors = (w.authorships || []).map(a => { const o = String(a.author?.orcid || "").replace(/^https?:\/\/orcid.org\//, ""), R = byOrcid.get(o);
    return `<li>${R ? `<a href="#/investigador/${esc(o)}"><b>${esc(a.author?.display_name || fullName(R))}</b></a> <span class="pill">UPR</span>` : `<b>${esc(a.author?.display_name || a.raw_author_name || "—")}</b>`}${a.is_corresponding ? ` <span class="note">(correspondencia)</span>` : ""}
      <div class="note">${esc((a.institutions || []).map(i => i.display_name).join(" · "))}</div></li>`; });
  const awards = (w.awards || []).filter(a => a.funder_display_name);
  const funders = awards.length ? awards.map(a => `<li>${esc(a.funder_display_name)} ${a.funder_award_id ? `<span class="note mono">${esc(a.funder_award_id)}</span>` : ""}</li>`)
    : (w.funders || []).map(f => `<li>${esc(f.display_name)}</li>`);
  el.innerHTML = `<div class="crumbs" style="margin-bottom:8px"><a href="#/publicaciones">Publicaciones</a> › Detalle</div>
    <div class="cv-grid"><div><div class="card"><div class="row" style="gap:8px">${w.open_access?.is_oa ? `<span class="pill ok">Acceso abierto</span>` : ""}<span class="note">${esc([w.publication_year, src?.display_name, w.type].filter(Boolean).join(" · "))}</span></div>
      <h1 style="margin:8px 0">${esc(w.title || "(sin título)")}</h1>
      <div class="row">${doi ? `<a class="btn primary" href="https://doi.org/${esc(doi)}" target="_blank" rel="noopener">Abrir (DOI) ↗</a>` : ""}<a class="btn" href="https://openalex.org/${esc(id)}" target="_blank" rel="noopener">OpenAlex ↗</a><span class="note"><b>${fmt(w.cited_by_count || 0)}</b> citas</span></div>
      <h3>Resumen</h3><p style="line-height:1.6">${abs ? esc(abs) : `<span class="note">OpenAlex no tiene el resumen de esta publicación.</span>`}</p></div>
      <div class="card" style="margin-top:14px"><h2>Autores (${fmt((w.authorships || []).length)})</h2><ul class="pubs">${authors.join("")}</ul></div></div>
      <div><div class="card"><h2>Detalles</h2><dl class="cv-dl"><dt>Año</dt><dd>${esc(w.publication_year || "—")}</dd><dt>Fuente</dt><dd>${esc(src?.display_name || "—")}</dd><dt>Tipo</dt><dd>${esc(w.type || "—")}</dd>
        ${doi ? `<dt>DOI</dt><dd><a href="https://doi.org/${esc(doi)}" target="_blank" rel="noopener">${esc(doi)}</a></dd>` : ""}<dt>Citas</dt><dd>${fmt(w.cited_by_count || 0)}</dd>
        ${w.primary_topic ? `<dt>Tópico</dt><dd>${esc(w.primary_topic.display_name)}<br><small class="note">${esc([w.primary_topic.subfield?.display_name, w.primary_topic.field?.display_name].filter(Boolean).join(" · "))}</small></dd>` : ""}
        ${(w.sustainable_development_goals || []).length ? `<dt>ODS</dt><dd>${(w.sustainable_development_goals || []).map(g => { const n = Number(String(g.id).split("/").pop()); return esc(SDG_ES[n] || g.display_name); }).join(", ")}</dd>` : ""}
        ${(w.keywords || []).length ? `<dt>Palabras clave</dt><dd>${(w.keywords || []).map(k => esc(k.display_name)).join(", ")}</dd>` : ""}
        ${w.language ? `<dt>Idioma</dt><dd>${esc(String(w.language).toUpperCase())}</dd>` : ""}</dl></div>
      ${funders.length ? `<div class="card" style="margin-top:14px"><h2>Financiadores</h2><ul class="pubs">${funders.join("")}</ul></div>` : ""}</div></div>`;
}

/* ------------------------- red de coautoría ------------------------- */
const NETV = { top: 40, campus: "" };
async function drawCoauthorNet(box){
  box.innerHTML = `<div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Red de coautoría</h2>
    <div class="row"><select id="netCampus"><option value="">Todos los recintos</option>${uniq(researchers().flatMap(campusOf)).sort().map(c => `<option ${c === NETV.campus ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
    <select id="netTop">${[20, 40, 80].map(n => `<option value="${n}" ${n === NETV.top ? "selected" : ""}>${n} más productivos</option>`).join("")}</select></div></div>
    <p class="note">Los investigadores con más publicaciones; el grosor de la línea indica las publicaciones compartidas. Pasa el cursor sobre un nombre para ver sus conexiones; haz clic para abrir su perfil.</p>
    <div id="netSvg" class="net-wrap"><p class="note">Cargando…</p></div><p class="note" id="netInfo">&nbsp;</p></div>`;
  $("netCampus").onchange = e => { NETV.campus = e.target.value; drawCoauthorNet(box); };
  $("netTop").onchange = e => { NETV.top = Number(e.target.value); drawCoauthorNet(box); };
  let rows; try { rows = await PUBS.load(); } catch(e){ $("netSvg").innerHTML = `<p class="note">No se pudieron cargar las publicaciones: ${esc(e.message)}</p>`; return; }
  const inScope = o => { const R = STATE.researchers.get(o); return R && (!NETV.campus || campusOf(R).includes(NETV.campus)); };
  const cnt = new Map(); for (const w of rows) for (const o of w.orcids) if (inScope(o)) cnt.set(o, (cnt.get(o) || 0) + 1);
  const top = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, NETV.top).map(x => x[0]), set = new Set(top);
  if (top.length < 2){ $("netSvg").innerHTML = `<p class="note">No hay suficientes datos para la red.</p>`; return; }
  const ew = new Map();
  for (const w of rows){ const os = w.orcids.filter(o => set.has(o)); if (os.length < 2 || os.length > 25) continue;
    for (let i = 0; i < os.length; i++) for (let j = i + 1; j < os.length; j++){ const k = [os[i], os[j]].sort().join("|"); ew.set(k, (ew.get(k) || 0) + 1); } }
  const W = Math.max(600, $("netSvg").clientWidth || 900), H = 620;
  const nodes = top.map((o, i) => ({ o, n: cnt.get(o), x: W / 2 + Math.cos(i / top.length * 6.283) * W * .35, y: H / 2 + Math.sin(i / top.length * 6.283) * H * .35, vx: 0, vy: 0 }));
  const idx = new Map(nodes.map((n, i) => [n.o, i])), edges = [...ew].map(([k, w]) => { const [a, b] = k.split("|"); return { a: idx.get(a), b: idx.get(b), w }; });
  const k = Math.sqrt(W * H / nodes.length) * .55;
  for (let it = 0; it < 320; it++){
    const t = 1 - it / 320;
    for (const a of nodes){ a.fx = (W / 2 - a.x) * .01; a.fy = (H / 2 - a.y) * .01; }
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++){ const a = nodes[i], b = nodes[j]; let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy || .01, d = Math.sqrt(d2);
      const f = k * k / d2 * 1.2; a.fx += dx / d * f; a.fy += dy / d * f; b.fx -= dx / d * f; b.fy -= dy / d * f; }
    for (const e of edges){ const a = nodes[e.a], b = nodes[e.b], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || .01, f = d * d / k * .02 * Math.min(4, 1 + Math.log(e.w));
      a.fx += dx / d * f; a.fy += dy / d * f; b.fx -= dx / d * f; b.fy -= dy / d * f; }
    for (const a of nodes){ const m = Math.min(20 * t + 1, Math.hypot(a.fx, a.fy)) / (Math.hypot(a.fx, a.fy) || 1); a.x = Math.max(40, Math.min(W - 40, a.x + a.fx * m)); a.y = Math.max(30, Math.min(H - 30, a.y + a.fy * m)); }
  }
  { // centrar y ajustar al área visible
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sc = Math.min((W - 160) / Math.max(1, x1 - x0), (H - 90) / Math.max(1, y1 - y0), 2.5);
    for (const n of nodes){ n.x = W / 2 + (n.x - (x0 + x1) / 2) * sc; n.y = H / 2 - 10 + (n.y - (y0 + y1) / 2) * sc; }
  }
  const maxN = Math.max(...nodes.map(n => n.n)), maxW = Math.max(1, ...edges.map(e => e.w)), c1 = cssVar("--s1") || "#2a78d6";
  const nb = nodes.map(() => new Set()); for (const e of edges){ nb[e.a].add(e.b); nb[e.b].add(e.a); }
  $("netSvg").innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Red de coautoría">
    <g class="net-e">${edges.map((e, i) => `<line data-e="${i}" x1="${nodes[e.a].x.toFixed(1)}" y1="${nodes[e.a].y.toFixed(1)}" x2="${nodes[e.b].x.toFixed(1)}" y2="${nodes[e.b].y.toFixed(1)}" stroke-width="${(1 + 5 * e.w / maxW).toFixed(1)}"/>`).join("")}</g>
    <g class="net-n">${nodes.map((n, i) => { const R = STATE.researchers.get(n.o), rad = 5 + 11 * Math.sqrt(n.n / maxN);
      return `<g data-n="${i}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})" style="cursor:pointer"><circle r="${rad.toFixed(1)}" fill="${c1}"/><text y="${(rad + 13).toFixed(0)}" text-anchor="middle">${esc(fullName(R))}</text></g>`; }).join("")}</g></svg>`;
  const svg = $("netSvg").querySelector("svg");
  const lit = i => { svg.classList.toggle("dim", i !== null);
    svg.querySelectorAll("[data-n]").forEach(g => g.classList.toggle("hi", i !== null && (Number(g.dataset.n) === i || nb[i].has(Number(g.dataset.n)))));
    svg.querySelectorAll("[data-e]").forEach(l => { const e = edges[Number(l.dataset.e)]; l.classList.toggle("hi", i !== null && (e.a === i || e.b === i)); });
    if (i === null){ $("netInfo").innerHTML = "&nbsp;"; return; }
    const n = nodes[i], R = STATE.researchers.get(n.o), shared = edges.filter(e => e.a === i || e.b === i).reduce((s, e) => s + e.w, 0);
    $("netInfo").textContent = `${fullName(R)} · ${fmt(n.n)} publicaciones · ${R.capacity?.primary_field?.capacity || R.affiliation.campus} · ${fmt(shared)} publicaciones compartidas con ${fmt(nb[i].size)} colega(s)`; };
  svg.querySelectorAll("[data-n]").forEach(g => { g.addEventListener("mouseenter", () => lit(Number(g.dataset.n))); g.addEventListener("click", () => location.hash = `#/investigador/${nodes[Number(g.dataset.n)].o}`); });
  svg.addEventListener("mouseleave", () => lit(null));
}

ROUTES.convocatoria = viewConvocatoria;
ROUTES.publicacion = viewPublicacion;
