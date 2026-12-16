# UPR Research Capacity Map

Quién sabe qué, quién trabaja en qué, qué capacidades tenemos, dónde están y quién podría colaborar.

- **Fuentes:** ORCID (identidad), OpenAlex (producción), NIH iCite (impacto relativo, RCR), NIH RePORTER, NSF Awards y USAspending (financiamiento), ClinicalTrials.gov (ensayos clínicos), OpenGrants + ProPublica (fundaciones privadas, IRS 990-PF), Grants.gov (convocatorias, con verificación de elegibilidad).
- **Base de datos:** Supabase (sesiones y datos publicados; tablas cerradas, acceso solo con sesión válida).
- **Alojamiento:** Vercel (sitio estático + `api/proxy.js` hacia NIH, NSF, Grants.gov, USAspending, OpenGrants y ProPublica).
- **Uso local sin servidor:** abrir `index.html?local=1`; para NIH/NSF/Grants.gov ejecutar `python3 servidor.py`.

Arquitectura y reglas de inferencia: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).
