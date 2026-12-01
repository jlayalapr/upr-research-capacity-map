"use strict";
/* =====================================================================
   FUENTE: ClinicalTrials.gov (API v2, pública, con CORS, sin clave)
   Rol: ENSAYOS CLÍNICOS en los que participa la UPR (kind:"clinical").
   Se descargan UNA vez todos los estudios donde la UPR aparece como
   patrocinador principal, colaborador o lugar de reclutamiento, y su papel
   queda registrado (sponsor | collaborator | site).

   Vinculación con profesores (no hay ORCID en ClinicalTrials.gov): por NOMBRE
   de los investigadores responsables (overallOfficials con afiliación UPR) y
   de los investigadores de los lugares UPR (contactos con rol PRINCIPAL_ /
   SUB_INVESTIGATOR), con las mismas reglas que NIH/NSF (matchPerson):
     high      → apellido + primer nombre exactos + UPR + recinto compatible
     medium    → solo se muestra como "verificar"
     ambiguous → el nombre encaja con 2+ profesores; no se asigna
   Los ensayos sin investigador vinculado se conservan en la lista institucional.
   Docs: https://clinicaltrials.gov/data-api/api
   ===================================================================== */
const CTGOV_BASE = "https://clinicaltrials.gov/api/v2/studies";
const CTGOV_NAMES = ["University of Puerto Rico", "Universidad de Puerto Rico"];
const CTGOV_FIELDS = ["identificationModule","statusModule","sponsorCollaboratorsModule","conditionsModule","designModule","armsInterventionsModule","contactsLocationsModule"]
  .map(m => `protocolSection.${m}`).join(",");
LIMITERS.ctgov = new Limiter(3);

const CT_STATUS_ES = { RECRUITING: "Reclutando", NOT_YET_RECRUITING: "Aún no recluta", ENROLLING_BY_INVITATION: "Por invitación", ACTIVE_NOT_RECRUITING: "Activo, sin reclutar",
  COMPLETED: "Completado", SUSPENDED: "Suspendido", TERMINATED: "Terminado", WITHDRAWN: "Retirado", UNKNOWN: "Desconocido", AVAILABLE: "Disponible (acceso ampliado)",
  NO_LONGER_AVAILABLE: "Ya no disponible", TEMPORARILY_NOT_AVAILABLE: "No disponible temporalmente", APPROVED_FOR_MARKETING: "Aprobado para mercadeo", WITHHELD: "Retenido" };
const CT_ACTIVE = new Set(["RECRUITING", "NOT_YET_RECRUITING", "ENROLLING_BY_INVITATION", "ACTIVE_NOT_RECRUITING"]);
const CT_PHASE_ES = { EARLY_PHASE1: "Fase 1 temprana", PHASE1: "Fase 1", PHASE2: "Fase 2", PHASE3: "Fase 3", PHASE4: "Fase 4", NA: "No aplica" };
const CT_ROLE_ES = { sponsor: "Patrocinador principal", collaborator: "Colaborador", site: "Lugar de estudio" };
const ctPhase = t => (t.phases || []).map(p => CT_PHASE_ES[p] || p).join(" / ") || (t.study_type === "OBSERVATIONAL" ? "Observacional" : "—");

const CTGOV = {
  /** Descarga y normaliza los estudios con participación UPR. Caché de sesión. */
  async harvest(signal, onProgress){
    const key = "ctgov:upr:v1", c = CACHE.get(key); if (c.hit){ NET.cacheHits++; return c.value; }
    const term = CTGOV_NAMES.flatMap(n => [`AREA[LocationFacility]"${n}"`, `AREA[LeadSponsorName]"${n}"`, `AREA[CollaboratorName]"${n}"`]).join(" OR ");
    const out = []; let token = "", total = 0;
    for (let page = 0; page < 40; page++){
      const qs = new URLSearchParams({ "query.term": term, fields: CTGOV_FIELDS, pageSize: "100", countTotal: "true" });
      if (token) qs.set("pageToken", token);
      const d = await getJSON(`${CTGOV_BASE}?${qs}`, signal, { limiter: "ctgov" });
      total = d?.totalCount ?? total;
      for (const s of (d?.studies || [])){ const t = this.normalize(s); if (t) out.push(t); }
      onProgress && onProgress(out.length, total);
      token = d?.nextPageToken; if (!token) break;
    }
    CACHE.set(key, out, false);
    return out;
  },
  normalize(s){
    const p = s.protocolSection || {}, id = p.identificationModule || {}, st = p.statusModule || {}, sp = p.sponsorCollaboratorsModule || {};
    const nct = id.nctId; if (!nct) return null;
    const cl = p.contactsLocationsModule || {}, collabs = (sp.collaborators || []).map(c => c.name).filter(Boolean);
    const uprLocs = (cl.locations || []).filter(l => isUPR(l.facility));
    const role = isUPR(sp.leadSponsor?.name) ? "sponsor" : collabs.some(isUPR) ? "collaborator" : "site";
    // personas candidatas: responsables con afiliación UPR + investigadores de los lugares UPR
    const people = [];
    for (const o of (cl.overallOfficials || [])) if (isUPR(o.affiliation)) people.push({ name: o.name, role: o.role, org: o.affiliation, city: "" });
    for (const l of uprLocs) for (const k of (l.contacts || [])) if (/INVESTIGATOR/.test(k.role || "")) people.push({ name: k.name, role: k.role, org: l.facility, city: l.city || "" });
    const ys = d => yearOf(d?.date);
    const uprOrg = role === "site" ? (uprLocs[0]?.facility || "") : role === "sponsor" ? sp.leadSponsor.name : collabs.find(isUPR);
    return {
      id: nct, source: "ClinicalTrials.gov", title: id.briefTitle || id.officialTitle || "", acronym: id.acronym || "",
      status: st.overallStatus || "UNKNOWN", is_active: CT_ACTIVE.has(st.overallStatus),
      phases: p.designModule?.phases || [], study_type: p.designModule?.studyType || "",
      conditions: (p.conditionsModule?.conditions || []).slice(0, 8), keywords: (p.conditionsModule?.keywords || []).slice(0, 8),
      interventions: (p.armsInterventionsModule?.interventions || []).map(i => i.name).filter(Boolean).slice(0, 6),
      sponsor: sp.leadSponsor?.name || "", sponsor_class: sp.leadSponsor?.class || "", collaborators: collabs.slice(0, 6),
      upr_role: role, upr_org: uprOrg || "", upr_sites: uniq(uprLocs.map(l => l.facility)).slice(0, 5),
      campus: detectCampus(uprOrg || "", uprLocs[0]?.city || "").name,
      start: st.startDateStruct?.date || "", end: st.completionDateStruct?.date || st.primaryCompletionDateStruct?.date || "",
      first_year: ys(st.startDateStruct), last_year: ys(st.completionDateStruct) || ys(st.primaryCompletionDateStruct),
      enrollment: p.designModule?.enrollmentInfo?.count ?? null,
      people: [...new Map(people.map(x => ({ ...x, ...ctParseName(x.name), role: ctRole(x.role) })).filter(x => x.last).map(x => [norm(`${x.first} ${x.last}`), x])).values()],
      url: `https://clinicaltrials.gov/study/${nct}`,
    };
  },
};
/** "Juan C. Pérez-Rivera, MD, PhD" → { first:"Juan", middle:"C.", last:"Pérez-Rivera" }. */
function ctParseName(raw){
  const s = String(raw || "").split(",")[0].replace(/\b(dr|dra|prof)\.?\s+/i, "").replace(/\s+(md|phd|mph|ms|msc|rn|dmd|pharmd|mba|faan)\.?$/i, "").trim();
  const t = s.split(/\s+/).filter(Boolean);
  if (t.length < 2) return { first: "", middle: "", last: "" };
  const midIsInitial = t.length > 2 && /^[A-Z]\.?$/i.test(t[1]);
  return { first: t[0], middle: midIsInitial ? t[1] : "", last: t.slice(midIsInitial ? 2 : 1).join(" ") };
}
const ctRole = r => ({ PRINCIPAL_INVESTIGATOR: "PI", STUDY_DIRECTOR: "Director", STUDY_CHAIR: "Chair", SUB_INVESTIGATOR: "Sub-investigador" }[r] || "Investigador");

/** Empareja ensayos con investigadores (mismas reglas que NIH/NSF). Escribe R.sources.ctgov en TODOS. */
function matchTrials(trials, list){
  const index = new Map();
  for (const R of list) for (const t of toks(R.identity.family)) if (t.length >= 3) (index.get(t) || index.set(t, []).get(t)).push(R);
  for (const R of list) R.sources.ctgov = { ...prov("ClinicalTrials.gov", "clinical"), trials: [] };
  let matched = 0, ambiguous = 0;
  for (const tr of trials){
    const pseudo = { title: tr.title, terms: [...tr.conditions, ...tr.keywords] };
    let linked = 0;
    for (const p of tr.people){
      const cands = uniq(toks(p.last).flatMap(t => index.get(t) || []));
      let hits = cands.map(R => ({ R, m: matchPerson(R, p, { ...pseudo, org: p.org, city: p.city }) })).filter(x => x.m);
      if (!hits.length) continue;
      const highs = hits.filter(x => x.m.level === "high"); if (highs.length === 1) hits = highs;
      const amb = hits.length > 1; if (amb) ambiguous++; else { matched++; linked++; }
      for (const { R, m } of hits){
        const match = amb ? { ...m, level: "ambiguous", confidence: 0.3, reasons: [...m.reasons, `también encaja con ${hits.length - 1} profesor(es) más`] } : { ...m, role: p.role };
        const L = R.sources.ctgov.trials, prev = L.find(x => x.id === tr.id);
        const { people, ...rest } = tr;
        if (!prev) L.push({ ...rest, match }); else if (match.confidence > prev.match.confidence) prev.match = match;
      }
    }
    tr.linked = linked > 0;
  }
  return { matched, ambiguous };
}
/** Ensayos aceptados para un investigador (high; medium si se permite, como en NIH/NSF). */
const acceptedTrials = (R, includeMedium = FUND_CFG.includeMedium) =>
  (R.sources.ctgov?.trials || []).filter(t => t.match.level === "high" || (includeMedium && t.match.level === "medium"));

/** Resumen institucional (se publica con la versión: STATE.fundingTotals.ctgov). */
function trialsSummary(trials){
  const compact = trials.map(t => ({ id: t.id, title: t.title, status: t.status, is_active: t.is_active, phases: t.phases, study_type: t.study_type,
    conditions: t.conditions.slice(0, 4), sponsor: t.sponsor, upr_role: t.upr_role, campus: t.campus, start: t.start, end: t.end,
    first_year: t.first_year, enrollment: t.enrollment, linked: !!t.linked }));
  return { count: trials.length, active: trials.filter(t => t.is_active).length, generated: nowISO(), trials: compact };
}
