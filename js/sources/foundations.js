"use strict";
/* =====================================================================
   FUENTE: fundaciones privadas (IRS Form 990-PF Parte XV y Form 990 Anejo I)
   - OpenGrants funder-graph (https://funders.opengrants.io, Apache 2.0):
     página pública de cada recipiente por EIN = quién le ha dado donativos.
   - ProPublica Nonprofit Explorer (API v2): búsqueda de EIN y lista de
     instituciones de educación superior sin fines de lucro en Puerto Rico
     (NTEE B40–B43 y B50, 501(c)(3)) para comparar.
   Ninguna de las dos permite llamadas desde el navegador (CORS): se usan solo
   a través del intermediario (api/proxy.js en Vercel, servidor.py en local),
   con sesión de administrador.

   Reglas (las mismas de Múcaro):
   - Solo se cuentan donativos PAGADOS (nunca "approved for future payment").
   - Ventana: los últimos 5 años contributivos.
   - Cada donativo conserva su nivel de vínculo (A–D, U) y el id de la planilla.
   - Estos montos NUNCA se suman a los fondos federales.
   - Prospectos: fundaciones que dieron a instituciones comparables de Puerto
     Rico en la ventana, pero no a la UPR.
   ===================================================================== */
const FDN_WINDOW = 5;
const fdnY0 = () => CURRENT_YEAR - (FDN_WINDOW - 1);
LIMITERS.fg = new Limiter(2); LIMITERS.pp = new Limiter(2);

/** GET a través del intermediario (no hay CORS). asText → HTML. */
async function fdnFetch(svc, path, signal, asText = false){
  if (!location.protocol.startsWith("http")) throw new Error("Las fundaciones solo se pueden consultar desde la versión publicada en Vercel o con «python3 servidor.py».");
  const url = `${location.origin}/proxy/${svc}${path}`, headers = AUTH.token ? { "x-session": AUTH.token } : {};
  for (let i = 0; ; i++){
    await LIMITERS[svc].wait();
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const r = await fetch(url, { headers, signal });
    if (r.status === 404) return null;
    if (r.status === 401) throw new AuthError("La sesión de administrador expiró. Vuelve a entrar.");
    if ((r.status === 429 || r.status >= 500) && i < 3){ await sleep(1500 * (i + 1)); continue; }
    if (!r.ok) throw new HttpError(r.status, url);
    return asText ? r.text() : r.json();
  }
}
const fdnText = el => (el?.textContent || "").replace(/\s+/g, " ").trim();
const fdnMoney = s => { const v = Number(String(s || "").replace(/[^0-9.-]/g, "")); return isFinite(v) ? v : null; };
const einFmt = e => `${String(e).slice(0, 2)}-${String(e).slice(2)}`;
const einNorm = e => String(e || "").replace(/\D/g, "").padStart(9, "0").slice(-9);

const FDN = {
  /** Búsqueda de organizaciones en ProPublica (nombre o EIN). */
  async search(q, signal){
    const qs = new URLSearchParams({ q }); if (!/^\d[\d-]{7,}$/.test(q.trim())) qs.set("state[id]", "PR");
    const d = await fdnFetch("pp", `/nonprofits/api/v2/search.json?${qs}`, signal);
    return (d?.organizations || []).slice(0, 25).map(o => ({ ein: einNorm(o.ein), name: o.name || "", city: o.city || "", state: o.state || "", ntee: o.ntee_code || "" }));
  },
  /** Instituciones de educación superior sin fines de lucro de Puerto Rico (para comparar). */
  async peers(exclude, signal, max = 30){
    const out = [];
    for (let page = 0; page < 20 && out.length < max; page++){
      const d = await fdnFetch("pp", `/nonprofits/api/v2/search.json?state%5Bid%5D=PR&ntee%5Bid%5D=2&c_code%5Bid%5D=3&page=${page}`, signal);
      for (const o of (d?.organizations || [])){
        const ein = einNorm(o.ein);
        if (/^B(4[0-3]|50)/.test(o.ntee_code || "") && !exclude.has(ein) && !isUPR(o.name)) out.push({ ein, name: o.name || "", city: o.city || "", ntee: o.ntee_code || "" });
      }
      if (page + 1 >= (d?.num_pages ?? 0)) break;
    }
    return out.slice(0, max);
  },
  /** Donativos recibidos por un EIN (tabla de la página de recipiente de funder-graph). */
  async recipient(ein, signal){
    const html = await fdnFetch("fg", `/recipients/${ein}`, signal, true);
    if (!html) return { rows: [], version: null, truncated: false, name: "" };
    const doc = new DOMParser().parseFromString(html, "text/html");
    const version = (/Dataset version ([0-9.]+)/.exec(html) || [])[1] || null;
    const total = Number(((/in ([\d,]+) grants paid/.exec(html) || [])[1] || "0").replace(/,/g, ""));
    const name = fdnText(doc.querySelector("h1")).replace(/^Who funds\s+/i, "");
    const table = [...doc.querySelectorAll("table")].find(t => [...t.querySelectorAll("th")].some(th => fdnText(th) === "Tax year"));
    const rows = [];
    for (const tr of table ? table.querySelectorAll("tr") : []){
      const td = tr.querySelectorAll("td"); if (td.length < 8) continue;
      const year = Number(fdnText(td[0])), funder = /\/funders\/(\d{9})/.exec(td[1].querySelector("a")?.getAttribute("href") || "")?.[1];
      if (!year || !funder) continue;
      const place = fdnText(td[2].querySelector(".tag")); td[2].querySelector(".tag")?.remove();
      rows.push({ year, funder_ein: funder, funder_name: fdnText(td[1]), recipient_ein: ein, recipient_name: fdnText(td[2]), place,
        tier: fdnText(td[3]) || "U", amount: fdnMoney(fdnText(td[4])), type: /^approved/i.test(fdnText(td[5])) ? "approved_future" : "paid",
        purpose: fdnText(td[6]).slice(0, 200), filing: fdnText(td[7]) });
    }
    const paidShown = rows.filter(x => x.type === "paid").length;
    return { rows, version, name, truncated: total > paidShown && rows.length > 0 && Math.min(...rows.map(x => x.year)) >= fdnY0() };
  },
  /** Corre todo: donativos a la UPR (EIN elegidos) + comparables + prospectos. */
  async harvest(self, signal, log = () => {}){
    const y0 = fdnY0(), keep = rs => rs.filter(x => x.type === "paid" && x.year >= y0);
    const grants = [], versions = new Set(), selfInfo = [];
    for (const s of self){
      log(`Donativos a ${s.name || einFmt(s.ein)}…`);
      const r = await this.recipient(s.ein, signal);
      grants.push(...keep(r.rows)); if (r.version) versions.add(r.version);
      selfInfo.push({ ...s, name: s.name || r.name, grants_found: keep(r.rows).length, truncated: r.truncated });
    }
    log("Buscando instituciones comparables en Puerto Rico (ProPublica)…");
    const peers = await this.peers(new Set(self.map(s => s.ein)), signal);
    const peerGrants = [], peerInfo = [];
    for (const [i, p] of peers.entries()){
      log(`Comparables: ${i + 1} de ${peers.length} (${p.name})…`);
      const r = await this.recipient(p.ein, signal);
      const k = keep(r.rows); peerGrants.push(...k); if (r.version) versions.add(r.version);
      peerInfo.push({ ...p, grants_found: k.length });
    }
    const mine = new Set(grants.map(g => g.funder_ein)), by = new Map();
    for (const g of peerGrants){
      if (mine.has(g.funder_ein)) continue;
      const x = by.get(g.funder_ein) || by.set(g.funder_ein, { funder_ein: g.funder_ein, funder_name: g.funder_name, total: 0, count: 0, last_year: 0, peers: new Map(), purposes: new Map() }).get(g.funder_ein);
      x.total += g.amount || 0; x.count++; x.last_year = Math.max(x.last_year, g.year); if (!x.peers.has(g.recipient_ein)) x.peers.set(g.recipient_ein, (peers.find(p => p.ein === g.recipient_ein)?.name) || g.recipient_name || g.recipient_ein);
      if (g.purpose) x.purposes.set(g.purpose, (x.purposes.get(g.purpose) || 0) + 1);
    }
    const prospects = [...by.values()].map(x => { const purposes = [...x.purposes].sort((a, b) => b[1] - a[1]).map(p => p[0]).slice(0, 4);
      return { funder_ein: x.funder_ein, funder_name: x.funder_name, total: x.total, count: x.count, last_year: x.last_year, n_peers: x.peers.size,
        peers: [...x.peers.values()].slice(0, 4), purposes, areas: fdnAreas(purposes) }; })
      .sort((a, b) => b.n_peers - a.n_peers || b.total - a.total).slice(0, 150);
    return { generated: nowISO(), window_from: y0, versions: [...versions], self: selfInfo, peers: peerInfo, grants, prospects };
  },
};
/** Áreas de capacidad UPR que coinciden con el propósito declarado del donativo (reglas de financiamiento). */
function fdnAreas(purposes){
  const t = norm(purposes.join(" | "));
  return typeof COMPILED_FUNDING === "undefined" ? [] : COMPILED_FUNDING.filter(r => r.re[0].test(t)).map(r => r.label).slice(0, 3);
}
