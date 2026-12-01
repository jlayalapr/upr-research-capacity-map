"use strict";
/* =====================================================================
   FUENTE: NIH iCite (Relative Citation Ratio, RCR)
   Rol: IMPACTO RELATIVO de las publicaciones con PMID (kind:"bibliometric").
   El RCR compara las citas de un artículo con las de su campo (red de
   co-citación) y lo normaliza contra los artículos financiados por NIH:
   1.0 = mediana de NIH; 2.0 = el doble de citas que lo esperado en su campo.
   Solo existe para artículos indexados en PubMed, por eso no se calcula para
   todas las publicaciones. Las publicaciones recientes (≈ 2 años) aún no
   tienen RCR ("provisional" en iCite) y se excluyen de los promedios.

   Flujo: 1) PMID desde OpenAlex (ids.pmid; los trabajos descargados antes
   de esta versión se completan con una consulta de lista a OpenAlex, 50 por
   página); 2) iCite /api/pubs en lotes de 200 PMIDs (API abierta, con CORS).
   Escribe w.pmid y w.rcr (número, o null si iCite no lo tiene) en cada trabajo
   y el resumen en R.sources.icite. Docs: https://icite.od.nih.gov/api
   ===================================================================== */
const ICITE_BASE = "https://icite.od.nih.gov/api/pubs";
LIMITERS.icite = new Limiter(3);

const ICITE = {
  /** Completa w.pmid (null = OpenAlex no tiene PMID) en los trabajos que aún no lo tienen. */
  async fillPmids(works, signal, onProgress){
    const todo = works.filter(w => w.pmid === undefined && /^W\d+$/.test(w.id || ""));
    for (let i = 0; i < todo.length && !signal?.aborted; i += 50){
      const part = todo.slice(i, i + 50);
      const d = await getJSON(oaUrl("/works", { filter: `openalex:${part.map(w => w.id).join("|")}`, select: "id,ids", "per-page": "50" }), signal);
      const got = new Map((d?.results || []).map(r => [shortId(r.id), pmidOf(r.ids)]));
      for (const w of part) w.pmid = got.get(w.id) ?? null;
      onProgress && onProgress(Math.min(i + 50, todo.length), todo.length);
    }
    return todo.length;
  },
  /** Trae el RCR de iCite para una lista de PMIDs. Devuelve Map(pmid → {rcr, provisional}). */
  async fetch(pmids, signal, onProgress){
    const out = new Map();
    for (let i = 0; i < pmids.length && !signal?.aborted; i += 200){
      const part = pmids.slice(i, i + 200);
      const d = await getJSON(`${ICITE_BASE}?pmids=${part.join(",")}&fl=pmid,relative_citation_ratio,is_research_article,provisional`, signal, { limiter: "icite" });
      for (const p of (d?.data || [])) out.set(String(p.pmid), { rcr: typeof p.relative_citation_ratio === "number" ? round2(p.relative_citation_ratio) : null,
        provisional: !!p.provisional, research: p.is_research_article !== false && p.is_research_article !== "No" });
      onProgress && onProgress(Math.min(i + 200, pmids.length), pmids.length);
    }
    return out;
  },
  /** Corre los dos pasos para la lista de investigadores y resume por persona. */
  async run(list, signal, log = () => {}){
    const works = new Map();
    for (const R of list) for (const w of (R.sources.openalex?.works || [])) (works.get(w.id) || works.set(w.id, []).get(w.id)).push(w);
    const uniqueWorks = [...works.values()].map(v => v[0]);
    const filled = await ICITE.fillPmids(uniqueWorks, signal, (n, t) => log(`PMID desde OpenAlex: ${n} de ${t}`, true));
    // el mismo trabajo puede estar repetido en varios perfiles (coautores UPR): se copia el PMID a todas las copias
    for (const copies of works.values()) for (const w of copies.slice(1)) w.pmid = copies[0].pmid;
    const pmids = uniq(uniqueWorks.map(w => w.pmid));
    log(`${fmt(pmids.length)} publicaciones con PMID${filled ? ` (${fmt(filled)} consultadas en OpenAlex)` : ""}. Consultando iCite…`);
    const rcr = await ICITE.fetch(pmids, signal, (n, t) => log(`iCite: ${n} de ${t}`, true));
    for (const copies of works.values()) for (const w of copies){
      const x = w.pmid ? rcr.get(w.pmid) : null;
      if (w.pmid && x){ w.rcr = x.provisional ? null : x.rcr; w.rcr_provisional = x.provisional || undefined; }
      else if (w.pmid && rcr.size) w.rcr = null;
    }
    for (const R of list) R.sources.icite = ICITE.summarize(R);
    return { pmids: pmids.length, withRcr: [...rcr.values()].filter(x => x.rcr != null && !x.provisional).length };
  },
  /** Resumen por investigador: promedio y mediana del RCR, y % de artículos por encima de la mediana NIH (1.0). */
  summarize(R){
    const ws = R.sources.openalex?.works || [];
    const v = ws.map(w => w.rcr).filter(x => typeof x === "number").sort((a, b) => a - b);
    const withPmid = ws.filter(w => w.pmid).length;
    const med = v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null;
    return { ...prov("NIH iCite", "bibliometric"), with_pmid: withPmid, with_rcr: v.length,
      mean_rcr: v.length ? round2(v.reduce((s, x) => s + x, 0) / v.length) : null, median_rcr: med == null ? null : round2(med),
      above_1: v.length ? Math.round(100 * v.filter(x => x >= 1).length / v.length) : null,
      top_rcr: v.length ? v[v.length - 1] : null };
  },
};
/** Etiqueta corta para mostrar el RCR de un trabajo. */
const rcrLabel = w => typeof w.rcr === "number" ? `RCR ${w.rcr.toFixed(2)}` : w.rcr_provisional ? "RCR provisional" : "";
