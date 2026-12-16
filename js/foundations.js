"use strict";
/* =====================================================================
   FUNDACIONES (#/fundaciones) y su paso de administración.
   - «Ya financian a la UPR»: donativos pagados a los EIN de la UPR elegidos
     (fundación, fideicomisos, recintos con EIN propio), agrupados por fundación.
   - «Prospectos»: fundaciones que financian a instituciones comparables de
     Puerto Rico pero no a la UPR, con las áreas de capacidad que coinciden con
     el propósito de sus donativos y los investigadores UPR de esas áreas.
   Se publica con la versión (STATE.fundingTotals.foundations).
   ===================================================================== */
const FDF = { tab: "self", q: "" };
const TIER_ES = { A: "A · EIN del recipiente en la planilla", B: "B · vínculo por nombre y lugar", C: "C · vínculo por nombre", D: "D · vínculo débil", U: "U · sin verificar" };
const tierPill = t => `<span class="pill ${t === "A" ? "ok" : t === "U" || t === "D" ? "warn" : ""}" title="${esc(TIER_ES[t] || t)} (metodología de OpenGrants)">${esc(t)}</span>`;

function viewFundaciones(el){
  const F = STATE.fundingTotals?.foundations;
  const seg = `<span class="seg" id="fdTab"><button data-t="self" class="${FDF.tab === "self" ? "on" : ""}">Ya financian a la UPR</button><button data-t="prospects" class="${FDF.tab === "prospects" ? "on" : ""}">Prospectos</button></span>`;
  el.innerHTML = head(`${icon("building")} Fundaciones`, "Fundaciones privadas", `Donativos de fundaciones según las planillas del IRS (Form 990-PF y Form 990 Anejo I), últimos ${FDN_WINDOW} años contributivos`, F ? seg : "");
  if (!F){ el.innerHTML += `<div class="empty"><b>Aún no se han descargado los datos de fundaciones.</b>${AUTH.isAdmin() ? `Ve a <a href="#/admin">Administración</a> → «Fundaciones privadas».` : "Un administrador debe descargarlos."}</div>`; return; }
  $("fdTab").onclick = e => { const b = e.target.closest("button"); if (!b) return; FDF.tab = b.dataset.t; viewFundaciones(el); };
  const total = F.grants.reduce((s, g) => s + (g.amount || 0), 0), funders = uniq(F.grants.map(g => g.funder_ein));
  el.innerHTML += `<div class="kpis">
      <div class="kpi">${icon("money")}<b>${money$(total)}</b><span>Donativos pagados a la UPR desde ${F.window_from}</span></div>
      <div class="kpi"><b>${fmt(F.grants.length)}</b><span>Donativos</span></div>
      <div class="kpi"><b>${fmt(funders.length)}</b><span>Fundaciones que ya financian</span></div>
      <div class="kpi"><b>${fmt(F.prospects.length)}</b><span>Prospectos</span></div>
      <div class="kpi"><b>${fmt(F.peers.length)}</b><span>Instituciones comparables (PR)</span></div></div>
    <div class="filters"><input type="search" id="fdQ" placeholder="Buscar fundación, propósito o área…" value="${esc(FDF.q)}"><button type="button" id="fdCsv">Descargar CSV</button></div>
    <div id="fdBody"></div>
    <p class="note" style="margin-top:14px">Fuente: <a href="https://funders.opengrants.io" target="_blank" rel="noopener">OpenGrants funder-graph</a> (datos del IRS, Apache 2.0${F.versions?.length ? `, versión ${esc(F.versions.join(", "))}` : ""}) y <a href="https://projects.propublica.org/nonprofits/" target="_blank" rel="noopener">ProPublica Nonprofit Explorer</a>, descargado el ${esc(new Date(F.generated).toLocaleDateString("es"))}.
      EIN de la UPR consultados: ${F.self.map(s => `${esc(s.name || "")} (${esc(einFmt(s.ein))})${s.truncated ? " — la página muestra solo los más recientes" : ""}`).join(" · ") || "—"}.
      Solo se cuentan donativos <b>pagados</b> (no los aprobados para pagos futuros). Cada uno conserva su nivel de vínculo (A–D, U) y el id de la planilla. Las planillas se publican con 1–2 años de atraso. Estos montos no se suman a los fondos federales.</p>`;
  const draw = () => {
    const q = norm(FDF.q), box = $("fdBody");
    if (FDF.tab === "prospects"){
      const areas = capacityAreas();
      const list = F.prospects.filter(p => !q || norm(`${p.funder_name} ${p.purposes.join(" ")} ${p.areas.join(" ")} ${p.peers.join(" ")}`).includes(q));
      box.innerHTML = `<p class="note">${fmt(list.length)} fundación(es) que dieron a instituciones comparables de Puerto Rico desde ${F.window_from}, pero no a los EIN de la UPR consultados. Primero las que financian a más comparables.</p>
        <div class="card" style="padding:0">${list.slice(0, 150).map(p => { const people = uniq(p.areas.flatMap(a => (areas.get(a)?.people || []).slice(0, 3).map(x => x.R.orcid))).slice(0, 4).map(o => STATE.researchers.get(o)).filter(Boolean);
          return `<div class="item"><div class="agency FDN">FDN</div><div><h3><a href="https://funders.opengrants.io/funders/${esc(p.funder_ein)}" target="_blank" rel="noopener">${esc(p.funder_name)}</a> <span class="note">(EIN ${esc(einFmt(p.funder_ein))})</span></h3>
            <div class="meta">Financió a ${fmt(p.n_peers)} comparable(s): ${esc(p.peers.join(", "))} · ${fmt(p.count)} donativo(s) · ${money$(p.total)} · último ${esc(p.last_year)}</div>
            ${p.purposes.length ? `<div class="meta">Propósitos: ${esc(p.purposes.join(" · "))}</div>` : ""}
            ${p.areas.length ? `<div style="margin:6px 0">${p.areas.map(a => `<span class="tag gold">${esc(a)}</span>`).join("")}</div><div class="meta">Investigadores UPR en esas áreas: ${people.map(R => `<a href="#/investigador/${esc(R.orcid)}">${esc(fullName(R))}</a>`).join(", ") || "—"}</div>` : ""}</div>
            <a class="btn" href="https://projects.propublica.org/nonprofits/organizations/${esc(p.funder_ein)}" target="_blank" rel="noopener">Planillas</a></div>`; }).join("") || `<div class="empty"><b>Ningún prospecto coincide.</b></div>`}</div>`;
      return;
    }
    const by = new Map();
    for (const g of F.grants){ const x = by.get(g.funder_ein) || by.set(g.funder_ein, { ein: g.funder_ein, name: g.funder_name, total: 0, grants: [] }).get(g.funder_ein); x.total += g.amount || 0; x.grants.push(g); }
    const list = [...by.values()].filter(x => !q || norm(`${x.name} ${x.grants.map(g => g.purpose + " " + g.recipient_name).join(" ")}`).includes(q)).sort((a, b) => b.total - a.total);
    box.innerHTML = !list.length ? `<div class="empty"><b>${F.grants.length ? "Ninguna fundación coincide." : "No se encontraron donativos pagados a los EIN consultados en la ventana."}</b></div>`
      : `<div class="card"><div class="tablewrap"><table><thead><tr><th>Fundación</th><th class="num">Total</th><th>Donativos (año · recipiente · monto · vínculo · propósito)</th></tr></thead><tbody>
        ${list.map(x => `<tr><td><a href="https://funders.opengrants.io/funders/${esc(x.ein)}" target="_blank" rel="noopener">${esc(x.name)}</a><br><small class="note">EIN ${esc(einFmt(x.ein))}</small></td><td class="num">${money$(x.total)}</td>
          <td>${x.grants.sort((a, b) => b.year - a.year).map(g => `<div>${esc(g.year)} · ${esc(g.recipient_name)} · ${money$(g.amount)} ${tierPill(g.tier)} ${g.purpose ? `· <small>${esc(g.purpose)}</small>` : ""}</div>`).join("")}</td></tr>`).join("")}</tbody></table></div></div>`;
  };
  $("fdQ").addEventListener("input", e => { FDF.q = e.target.value; draw(); });
  $("fdCsv").onclick = () => {
    const rows = FDF.tab === "prospects"
      ? F.prospects.map(p => ({ fundacion: p.funder_name, ein: einFmt(p.funder_ein), comparables: p.n_peers, instituciones: p.peers.join("; "), donativos: p.count, total_usd: p.total, ultimo_ano: p.last_year, propositos: p.purposes.join("; "), areas_upr: p.areas.join("; ") }))
      : F.grants.map(g => ({ ano: g.year, fundacion: g.funder_name, ein_fundacion: einFmt(g.funder_ein), recipiente: g.recipient_name, ein_recipiente: einFmt(g.recipient_ein), lugar: g.place, monto_usd: g.amount, vinculo: g.tier, proposito: g.purpose, planilla: g.filing }));
    saveBlob(new Blob([tableCSV(rows)], { type: "text/csv;charset=utf-8" }), `upr_fundaciones_${FDF.tab === "prospects" ? "prospectos" : "donativos"}_${new Date().toISOString().slice(0, 10)}.csv`);
  };
  draw();
}
ROUTES.fundaciones = viewFundaciones;

/* ---------- Administración: EIN de la UPR y descarga ---------- */
const FDN_SEL = {
  get(){ try { const v = JSON.parse(localStorage.getItem("uprcap:fdn:eins") || "null"); if (Array.isArray(v)) return v; } catch {} return STATE.fundingTotals?.foundations?.self?.map(({ ein, name, city }) => ({ ein, name, city })) || []; },
  set(v){ try { localStorage.setItem("uprcap:fdn:eins", JSON.stringify(v)); } catch {} },
};
function drawFdnSel(){
  const sel = FDN_SEL.get();
  $("fdnSel").innerHTML = sel.length ? sel.map(s => `<span class="tag">${esc(s.name || "")} · ${esc(einFmt(s.ein))} <button class="link" data-fdel="${esc(s.ein)}" aria-label="Quitar">✕</button></span>`).join("") : `<span class="note">Aún no hay EIN elegidos. Busca «University of Puerto Rico» y añade la fundación, los fideicomisos y los recintos con EIN propio.</span>`;
  $("fdnSel").querySelectorAll("[data-fdel]").forEach(b => b.onclick = () => { FDN_SEL.set(FDN_SEL.get().filter(s => s.ein !== b.dataset.fdel)); drawFdnSel(); });
}
$("fdnFind").onclick = async () => {
  const q = $("fdnQ").value.trim() || "University of Puerto Rico", out = $("fdnRes");
  out.innerHTML = `<p class="note">Buscando en ProPublica…</p>`;
  try {
    const list = await FDN.search(q);
    out.innerHTML = list.length ? `<ul class="pubs">${list.map(o => `<li><b>${esc(o.name)}</b> <span class="m">· EIN ${esc(einFmt(o.ein))} · ${esc(o.city)}, ${esc(o.state)}${o.ntee ? " · NTEE " + esc(o.ntee) : ""}</span> <button class="link" data-fadd="${esc(o.ein)}" data-fname="${esc(o.name)}" data-fcity="${esc(o.city)}">Añadir</button></li>`).join("")}</ul>` : `<p class="note">Sin resultados. También puedes escribir el EIN directamente (9 dígitos) y pulsar «Añadir EIN».</p>`;
    out.querySelectorAll("[data-fadd]").forEach(b => b.onclick = () => { const s = FDN_SEL.get(); if (!s.some(x => x.ein === b.dataset.fadd)) s.push({ ein: b.dataset.fadd, name: b.dataset.fname, city: b.dataset.fcity }); FDN_SEL.set(s); drawFdnSel(); b.textContent = "✓ Añadido"; b.disabled = true; });
  } catch(e){ out.innerHTML = `<p class="note">✗ ${esc(e.message)}</p>`; }
};
$("fdnAdd").onclick = () => { const e = $("fdnQ").value.replace(/\D/g, ""); if (e.length !== 9){ alert("Escribe un EIN de 9 dígitos."); return; } const s = FDN_SEL.get(); if (!s.some(x => x.ein === e)) s.push({ ein: e, name: "", city: "" }); FDN_SEL.set(s); drawFdnSel(); };
let fdnAbort = null;
$("fdnBtn").onclick = async () => {
  const self = FDN_SEL.get(), st = $("fdnStatus");
  if (!self.length){ alert("Elige al menos un EIN de la UPR."); return; }
  if (STORE.isLight() || !working().length){ alert("Primero ejecuta el paso 1 (ORCID) para tener una copia de trabajo; los datos de fundaciones se publican con ella."); return; }
  fdnAbort = new AbortController(); $("fdnBtn").disabled = true; $("fdnStop").disabled = false;
  try {
    const F = await FDN.harvest(self, fdnAbort.signal, m => st.textContent = m);
    STATE.fundingTotals = { ...(STATE.fundingTotals || {}), foundations: F };
    st.textContent = `✓ ${fmt(F.grants.length)} donativos pagados a la UPR desde ${F.window_from} (${money$(F.grants.reduce((s, g) => s + (g.amount || 0), 0))}) · ${fmt(F.peers.length)} comparables · ${fmt(F.prospects.length)} prospectos. Publicando…`;
    await persistAndRefresh();
    st.textContent = st.textContent.replace(" Publicando…", " Ya están en «Fundaciones».");
  } catch(e){ st.textContent = fdnAbort.signal.aborted ? "Detenido." : `✗ ${e.message}`; if (e instanceof AuthError) alert(e.message); }
  finally { $("fdnBtn").disabled = false; $("fdnStop").disabled = true; }
};
$("fdnStop").onclick = () => fdnAbort?.abort();
