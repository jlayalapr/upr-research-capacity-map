"use strict";
/* =====================================================================
   ELEGIBILIDAD Y ROLES SUGERIDOS (reglas explicables, sin modelos)

   1) checkEligibility(detalle Grants.gov, perfil UPR): ¿puede la UPR someter
      como solicitante principal? Lee SOLO lo que publica Grants.gov (tipos de
      solicitante + "Additional Information on Eligibility") y nunca convierte
      información faltante en un resultado positivo.
        eligible   → el tipo de la UPR aparece y no hay restricciones en el texto
        potential  → el tipo aparece, pero el texto tiene condiciones que no se interpretan
        ineligible → la lista de tipos no incluye el de la UPR
        unknown    → sin detalles o "Others (see text)"
   2) recommendRole(candidato): PI sugerido | equipo | ninguno, con una frase
      por cada razón. Umbrales en REC_RULES.
   ===================================================================== */
const UPR_PROFILE = { control: "public", country_code: "US", region: "PR", designations: ["HSI"] };
const ELIG_TYPE_ID = { public: "06", private_nonprofit: "20", for_profit: "22" };
const US_TERRITORIES = new Set(["PR", "VI", "GU", "AS", "MP"]);
const ELIG_FOREIGN = /non-domestic|non-u\.s\.|foreign (organi[sz]ation|institution|entit|component)|organi[sz]ations outside the u\.s/i;
const ELIG_RESTRICT = /\blimited to\b|\brestricted to\b|\bby invitation\b|\bonly\b[^.;]{0,60}\b(may apply|are eligible|is eligible|can apply|will be considered)|\beligibility is limited\b|\bmust be (a |an )?(current|existing|previous)\b|\bcurrent (awardees|recipients|grantees)\b/i;
const ELIG_SUB = /subaward|sub-award|subrecipient|sub-recipient|consorti|subcontract/i;
const eligSentences = t => String(t || "").replace(/\s+/g, " ").split(/(?<=[.;:])\s+/).map(s => s.trim()).filter(Boolean);
const eligClip = s => (s.length > 220 ? s.slice(0, 217) + "…" : s);

function checkEligibility(D, org = UPR_PROFILE){
  const out = { status: "unknown", basis: [], warnings: [], subrecipient: false };
  const types = D?.typeIds;
  if (!types || !types.length){ out.basis.push({ code: "no_details" }); return out; }
  const text = D.eligText || "", sents = eligSentences(text);
  out.subrecipient = ELIG_SUB.test(text);
  if (out.subrecipient) out.warnings.push({ code: "subrecipient_mentioned", quote: eligClip(sents.find(s => ELIG_SUB.test(s)) || "") });

  const isUS = org.country_code === "US" || US_TERRITORIES.has(org.region || "");
  const inTerritory = US_TERRITORIES.has(org.region || "");
  const foreignSent = sents.filter(s => ELIG_FOREIGN.test(s));
  const foreignExcluded = foreignSent.find(s => /not eligible|ineligible|not allowed|may not apply|are not permitted/i.test(s));
  if (!isUS){
    if (foreignExcluded){ out.status = "ineligible"; out.basis.push({ code: "foreign_excluded", quote: eligClip(foreignExcluded) }); return out; }
    out.warnings.push({ code: "foreign_org", quote: foreignSent[0] ? eligClip(foreignSent[0]) : undefined });
  } else if (foreignSent.length && inTerritory){
    // La UPR no es una entidad extranjera, pero un territorio merece una verificación explícita.
    const terr = sents.find(s => /u\.s\. territor|territory or possession/i.test(s));
    if (terr) out.basis.push({ code: "territory_listed", quote: eligClip(terr) });
    else out.warnings.push({ code: "foreign_mentioned", quote: eligClip(foreignExcluded || foreignSent[0]) });
  }
  const ids = new Set(types.map(t => t.id)), mine = ELIG_TYPE_ID[org.control];
  const restrict = sents.filter(s => ELIG_RESTRICT.test(s) && !ELIG_FOREIGN.test(s)).slice(0, 2);
  for (const d of org.designations || []){
    const re = d === "HSI" ? /hispanic[- ]serving/i : d === "HBCU" ? /historically black/i : d === "TCU" ? /tribally controlled/i : null;
    const hit = re && sents.find(s => re.test(s));
    if (hit) out.basis.push({ code: "designation_listed", quote: eligClip(hit) });
  }
  if (ids.has(mine) || ids.has("99")){
    const t = types.find(x => x.id === (ids.has(mine) ? mine : "99"));
    out.basis.unshift({ code: ids.has(mine) ? "type_listed" : "unrestricted", quote: t?.description });
    for (const s of restrict) out.warnings.push({ code: "restrictive_text", quote: eligClip(s) });
    out.status = restrict.length || !isUS ? "potential" : "eligible";
    return out;
  }
  if (ids.has("25")){
    out.status = "unknown";
    out.basis.unshift({ code: "others_only", quote: text ? eligClip(sents[0] || text) : undefined });
    for (const s of restrict) out.warnings.push({ code: "restrictive_text", quote: eligClip(s) });
    return out;
  }
  out.status = "ineligible";
  out.basis.unshift({ code: "type_not_listed", quote: types.map(t => t.description).slice(0, 6).join("; ") });
  return out;
}

const ELIG_STATUS = { eligible: ["ok", "UPR elegible"], potential: ["warn", "Elegible con condiciones"], ineligible: ["bad", "UPR no elegible como solicitante principal"], unknown: ["", "Elegibilidad por confirmar"] };
const ELIG_TEXT = {
  no_details: "Grants.gov no publica los tipos de solicitante de esta convocatoria.",
  type_listed: "Grants.gov incluye el tipo de la UPR (institución pública de educación superior):",
  unrestricted: "Grants.gov la marca como abierta a cualquier solicitante:",
  others_only: "Solo indica «Others (see text)»; la respuesta está en el texto, que no se interpreta como un sí:",
  type_not_listed: "Los tipos de solicitante elegibles no incluyen instituciones públicas de educación superior:",
  restrictive_text: "El texto contiene una condición que hay que leer:",
  foreign_excluded: "Excluye organizaciones extranjeras:",
  foreign_mentioned: "Menciona organizaciones no estadounidenses; confirma el trato a Puerto Rico:",
  foreign_org: "Organización fuera de EE. UU.:",
  territory_listed: "Menciona expresamente los territorios de EE. UU.:",
  designation_listed: "Menciona una designación que la UPR tiene (HSI):",
  subrecipient_mentioned: "Menciona subcontratos o consorcios: la UPR podría participar como subrecipiente aunque no sea la solicitante:",
};
const eligNote = n => `<li>${esc(ELIG_TEXT[n.code] || n.code)}${n.quote ? ` <i>«${esc(n.quote)}»</i>` : ""}</li>`;
function eligPill(r){ const [cls, txt] = ELIG_STATUS[r.status]; return `<span class="pill ${cls}" title="Regla determinista sobre los datos de Grants.gov">${esc(txt)}</span>`; }
/** Recuadro completo (modal de correo). */
function eligBox(D){
  const r = checkEligibility(D);
  return `<div class="elig-box"><b>Elegibilidad de la UPR:</b> ${eligPill(r)}${r.subrecipient ? ' <span class="pill">posible subrecipiente</span>' : ""}
    <ul>${r.basis.map(eligNote).join("")}${r.warnings.map(eligNote).join("")}</ul>
    <small class="note">Verificación automática sobre lo que publica Grants.gov; la decisión final corresponde a la oficina de propuestas según el anuncio completo.</small></div>`;
}
/** Hueco en la lista de convocatorias: insignia si el detalle ya está en caché, o botón para verificarlo. */
function eligSlot(c){
  const hit = CACHE.get(`grants:detail2:${c.id}`);
  if (hit.hit && Date.now() - (hit.value.t || 0) < 24 * 3600e3) return `<div class="elig-slot">${eligSummary(hit.value.d)}</div>`;
  return `<div class="elig-slot"><button class="link" data-elig="${esc(c.id)}">Verificar elegibilidad de la UPR</button></div>`;
}
function eligSummary(D){
  const r = checkEligibility(D), first = r.warnings[0] || r.basis[0];
  return `${eligPill(r)}${r.subrecipient ? ' <span class="pill">posible subrecipiente</span>' : ""} <small class="note" title="${esc([...r.basis, ...r.warnings].map(n => (ELIG_TEXT[n.code] || "") + (n.quote ? " «" + n.quote + "»" : "")).join("\n"))}">${esc(first ? (ELIG_TEXT[first.code] || "").replace(/:$/, "") : "")}</small>`;
}
function bindEligSlots(root){
  root.querySelectorAll("[data-elig]").forEach(b => b.onclick = async () => {
    const slot = b.closest(".elig-slot"); b.disabled = true; b.textContent = "Verificando…";
    try { slot.innerHTML = eligSummary(await GRANTS.detail(b.dataset.elig)); }
    catch(e){ slot.innerHTML = `<small class="note">No se pudo verificar (${esc(e.message)}).</small>`; }
  });
}

/* ------------------------- roles sugeridos (PI / equipo) ------------------------- */
const REC_RULES = { pi_min_pubs: 4, pi_recent_years: 3, team_min_pubs: 2 };
/** x: { works (publicaciones relacionadas con el área), last (último año), validated (fondo previo en el área con vínculo de confianza alta) } */
function recommendRole(x, rules = REC_RULES, now = CURRENT_YEAR){
  const reasons = [], works = x.works || 0, last = x.last || null;
  const recent = last != null && last >= now - rules.pi_recent_years, thematic = works >= rules.pi_min_pubs && recent;
  reasons.push(`${works} ${works === 1 ? "publicación relacionada" : "publicaciones relacionadas"} con el área${last ? `, la última en ${last}` : ""}.`);
  if (x.validated) reasons.push("Ya tuvo fondos NIH/NSF en el área (vínculo de confianza alta).");
  let role = x.validated || thematic ? "pi" : works >= rules.team_min_pubs ? "team" : null;
  if (role === "pi") reasons.push(x.validated && !thematic ? "Se sugiere como PI por sus fondos previos en el área."
    : `Cumple la regla de PI: al menos ${rules.pi_min_pubs} publicaciones y una en los últimos ${rules.pi_recent_years} años.`);
  else if (role === "team") reasons.push(works >= rules.pi_min_pubs && !recent ? `Tiene publicaciones suficientes, pero ninguna en los últimos ${rules.pi_recent_years} años: se sugiere para el equipo.`
    : `Cumple la regla de equipo: al menos ${rules.team_min_pubs} publicaciones.`);
  else reasons.push(`No llega al mínimo de ${rules.team_min_pubs} publicaciones relacionadas.`);
  return { role, reasons };
}
const recPill = r => !r ? "" : `<span class="pill ${r.role === "pi" ? "ok" : ""}" title="${esc(r.reasons.join(" "))}">${r.role === "pi" ? "PI sugerido" : r.role === "team" ? "Equipo" : "Evidencia limitada"}</span>`;
