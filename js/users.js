"use strict";
/* =====================================================================
   USUARIOS ADMINISTRADORES Y CONTRASEÑAS (Administración)
   Las contraseñas viajan por HTTPS a la base de datos, que las guarda
   cifradas (bcrypt). Nunca se guardan en el navegador.
   ===================================================================== */
function genPassword(n = 14){
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789", r = new Uint32Array(n); crypto.getRandomValues(r);
  return [...r].map(x => a[x % a.length]).join("");
}
async function adminUsers(){
  const box = $("usersBox"); if (!box) return;
  if (APP_CONFIG.backend === "local"){ box.innerHTML = `<p class="note">Disponible solo con la base de datos (Supabase).</p>`; return; }
  box.innerHTML = `<p class="note">Cargando…</p>`;
  let L;
  try { L = await SB.rpc("api_admin_users", { p_session: AUTH.token }) || []; }
  catch(e){ box.innerHTML = `<div class="notice">No se pudo cargar la lista de administradores${/does not exist|404|Could not find/i.test(e.message) ? ": falta ejecutar en Supabase el archivo supabase/admin_users.sql" : `: ${esc(e.message)}`}.</div>`; return; }
  const dt = s => s ? new Date(s).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" }) : "—";
  box.innerHTML = `<table class="mini"><thead><tr><th>Usuario</th><th>Nombre</th><th>Correo</th><th>Último acceso</th><th></th></tr></thead><tbody>
    ${L.map(u => `<tr><td><b>${esc(u.username)}</b>${u.is_me ? ` <span class="pill ok">tú</span>` : ""}</td><td>${esc(u.full_name || "—")}</td><td>${esc(u.email || "—")}</td><td>${esc(dt(u.last_login))}</td>
      <td><button type="button" class="btn ghost" data-upw="${esc(u.username)}">Cambiar contraseña</button>${u.is_me || L.length <= 1 ? "" : `<button type="button" class="btn ghost" data-urm="${esc(u.username)}">Quitar</button>`}</td></tr>`).join("")}</tbody></table>
    <details class="diag" style="margin-top:12px"><summary><b>＋ Añadir administrador</b></summary>
      <div class="fields om-sig-fields" style="margin-top:8px">
        <label class="note">Usuario *<input type="text" id="uaUser" placeholder="p. ej., mrivera" autocomplete="off"></label>
        <label class="note">Nombre<input type="text" id="uaName"></label>
        <label class="note">Correo<input type="text" id="uaEmail"></label>
        <label class="note">Contraseña temporal * <span class="note">(mín. 10)</span><input type="text" id="uaPass" autocomplete="new-password" value="${genPassword()}"></label></div>
      <div class="row"><button type="button" class="primary" id="uaAdd">Añadir</button><button type="button" id="uaGen">Generar otra contraseña</button></div>
      <p class="note">Comparte el usuario y la contraseña por un medio privado y pídele que la cambie al entrar («Cambiar contraseña» en su fila).</p></details>
    <details class="diag" style="margin-top:6px"><summary><b>Contraseña de visitantes</b></summary>
      <div class="row" style="margin-top:8px"><input type="text" id="uvPass" placeholder="Nueva contraseña de visitantes (mín. 6)" autocomplete="off" style="flex:1;min-width:220px"><button type="button" id="uvSet">Cambiar</button></div>
      <p class="note">Al cambiarla se cierran las sesiones de visitantes abiertas; tendrán que entrar con la nueva.</p></details>
    <p class="note" id="usSt"></p>`;
  const st = m => { $("usSt").textContent = m; };
  $("uaGen").onclick = () => { $("uaPass").value = genPassword(); };
  $("uaAdd").onclick = async () => {
    try { await SB.rpc("api_admin_add", { p_session: AUTH.token, p_user: $("uaUser").value.trim(), p_password: $("uaPass").value, p_name: $("uaName").value, p_email: $("uaEmail").value });
      const u = $("uaUser").value.trim(), pw = $("uaPass").value; await adminUsers(); st(`✓ Administrador «${u}» añadido. Contraseña temporal: ${pw} — cópiala ahora; no se vuelve a mostrar.`); }
    catch(e){ st(`✗ ${e.message.replace(/^Error de la base de datos: /, "")}`); }
  };
  $("uvSet").onclick = async () => { const pw = $("uvPass").value;
    if (!confirm("¿Cambiar la contraseña de visitantes? Quienes estén dentro tendrán que entrar de nuevo.")) return;
    try { await SB.rpc("api_set_viewer_password", { p_session: AUTH.token, p_password: pw }); $("uvPass").value = ""; st("✓ Contraseña de visitantes cambiada."); }
    catch(e){ st(`✗ ${e.message.replace(/^Error de la base de datos: /, "")}`); } };
  box.querySelectorAll("[data-upw]").forEach(b => b.onclick = async () => {
    const u = b.dataset.upw, pw = prompt(`Nueva contraseña para «${u}» (mínimo 10 caracteres):`, genPassword()); if (!pw) return;
    try { await SB.rpc("api_admin_set_password", { p_session: AUTH.token, p_user: u, p_password: pw }); st(`✓ Contraseña de «${u}» cambiada${L.find(x => x.username === u)?.is_me ? "" : `: ${pw} — compártela por un medio privado`}. Sus otras sesiones se cerraron.`); }
    catch(e){ st(`✗ ${e.message.replace(/^Error de la base de datos: /, "")}`); } });
  box.querySelectorAll("[data-urm]").forEach(b => b.onclick = async () => {
    if (!confirm(`¿Quitar al administrador «${b.dataset.urm}»? Perderá el acceso de inmediato.`)) return;
    try { await SB.rpc("api_admin_remove", { p_session: AUTH.token, p_user: b.dataset.urm }); await adminUsers(); st(`✓ «${b.dataset.urm}» ya no es administrador.`); }
    catch(e){ st(`✗ ${e.message.replace(/^Error de la base de datos: /, "")}`); } });
}
