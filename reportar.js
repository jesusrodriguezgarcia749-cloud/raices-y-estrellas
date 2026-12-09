/* Raíces y Estrellas · Link personal de cada maestro para reportar incidencias: reportar.html?t=CLAVE.
   No pide contraseña: el link ya sabe quién es el maestro. Los reportes se guardan en buzon/CLAVE/inc
   y llegan a la pestaña Incidencias de la cuenta directiva. La Dirección puede desactivar el link. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, doc, getDoc, getDocs, addDoc, updateDoc, collection } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const app = initializeApp({
  apiKey: "AIzaSyB0IzYArTNquMl5-zphxdW9G4wcYmPgekA",
  authDomain: "raices-y-estrellas-est17.firebaseapp.com",
  projectId: "raices-y-estrellas-est17",
  storageBucket: "raices-y-estrellas-est17.firebasestorage.app",
  messagingSenderId: "666765040335",
  appId: "1:666765040335:web:a5bae72abc2dbd1b7035ba"
}, 'reportar');
const db = getFirestore(app);

const $ = s => document.querySelector(s);
const vista = $('#vista');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normal = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fLoc = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso).slice(0, 10) : d.toLocaleDateString('en-CA'); };
const fLarga = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return `${d} de ${MESES[m - 1]}`; };
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const horaAhora = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const hora12 = h => { if (!h) return ''; const [H, M] = h.split(':').map(Number); return `${((H + 11) % 12) + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'a. m.' : 'p. m.'}`; };
function aviso(t, mal = false) { const el = $('#aviso'); el.textContent = t; el.classList.toggle('mal', mal); el.hidden = false; clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.hidden = true; }, 3800); }

const TIPOS = ['Uniforme o presentación personal', 'Objetos no permitidos', 'Uso de celular', 'Conducta disruptiva en clase', 'Falta de respeto al docente o personal', 'Agresión física o verbal a compañeros', 'Acoso o uso indebido de redes sociales', 'Incumplimiento de tareas o material', 'Inasistencia, retardo o salida sin permiso', 'Daño a instalaciones o material', 'Conducta inadecuada durante el homenaje o acto cívico', 'Otro'];
// Frases listas para describir lo que pasó: se muestran según los tipos de falta marcados; el maestro toca y completa.
const FRASES = {
  'Uniforme o presentación personal': ['Se presentó sin el uniforme completo.', 'Se presentó sin el uniforme de Educación Física.'],
  'Objetos no permitidos': ['Traía un objeto no permitido en la escuela: ', 'Se le retiró el objeto y se entregó a la Subdirección.'],
  'Uso de celular': ['Usó el celular durante la clase sin permiso.', 'Se le pidió guardarlo y no atendió la indicación.'],
  'Conducta disruptiva en clase': ['Se levantó de su lugar varias veces sin permiso.', 'Platicó y distrajo a sus compañeros durante la explicación.', 'Interrumpió la clase con ruidos o juegos.'],
  'Falta de respeto al docente o personal': ['Contestó de manera irrespetuosa al recibir una indicación.', 'Usó groserías al dirigirse al docente.'],
  'Agresión física o verbal a compañeros': ['Empujó a un compañero.', 'Golpeó a un compañero.', 'Insultó a un compañero.', 'Se burló de un compañero frente al grupo.'],
  'Acoso o uso indebido de redes sociales': ['Publicó o compartió en redes contenido que afecta a un compañero.', 'Molesta de forma repetida a un compañero.'],
  'Incumplimiento de tareas o material': ['No entregó la tarea.', 'No trajo el material solicitado.', 'No trabajó en la actividad de la clase.'],
  'Inasistencia, retardo o salida sin permiso': ['Llegó tarde a la clase sin justificación.', 'Salió del salón sin permiso.', 'No entró a la clase estando en la escuela.'],
  'Daño a instalaciones o material': ['Rayó el mobiliario del salón.', 'Dañó material de la escuela.'],
  'Conducta inadecuada durante el homenaje o acto cívico': ['Platicó y jugó durante el homenaje.', 'No guardó respeto durante los honores a la bandera.'],
};
const FRASES_GEN = ['Se le llamó la atención y no atendió la indicación.', 'Se le llamó la atención y corrigió su actitud.', 'Se platicó con el alumno al terminar la clase.', 'Es la segunda vez que ocurre esta semana.'];
const GRAV = { leve: 'Leve', moderada: 'Moderada', grave: 'Grave' };
const EST = { pendiente: 'Pendiente', seguimiento: 'En seguimiento', atendido: 'Atendido' };
const RES = { asistio: 'Asistió', noasistio: 'No asistió', reprogramada: 'Se reprogramó' };

const token = (() => {   // la clave viene en el link; se guarda por si la app instalada se abre sin ella
  const t = new URLSearchParams(location.search).get('t') || '';
  try { if (t) localStorage.setItem('rye_clave_reportar', t); else return localStorage.getItem('rye_clave_reportar') || ''; } catch { /* */ }
  return t;
})();
let B = null;          // datos del link: maestro, materias, alumnos
let vistaAct = 'nuevo';
const BORR = `rye_buzon_${token}`;
const leerBorr = () => { try { return JSON.parse(localStorage.getItem(BORR) || 'null'); } catch { return null; } };
const guardarBorr = d => { try { localStorage.setItem(BORR, JSON.stringify(d)); } catch { /* */ } };

function mensaje(t, x) { vista.innerHTML = `<div class="tarjeta rp-msj"><h1>${t}</h1><p>${x}</p></div>`; }

async function iniciar() {
  if (!/^[A-Za-z0-9]{16,40}$/.test(token)) { mensaje('Link incompleto', 'Este link no está completo. Pide a la Subdirección que te lo vuelva a enviar.'); return; }
  try { const s = await getDoc(doc(db, 'buzon', token)); if (!s.exists()) throw new Error('no'); B = s.data(); }
  catch (e) { console.error(e); mensaje('Este link ya no funciona', 'La Subdirección desactivó este link, o no hay conexión a internet. Pide uno nuevo a la Subdirección.'); return; }
  if (B.activo !== true) { mensaje('Este link ya no funciona', 'La Subdirección desactivó este link. Pide uno nuevo.'); return; }
  pintar();
}

function cab() {
  return `<div class="rp-alumno"><p class="rp-kicker">Reportes de incidencias · EST 17 Vespertino · <span title="Versión de la página">v. 8 dic</span></p><h1>${esc(B.maestro)}</h1>${B.cargo && B.cargo !== 'Docente' ? `<p style="margin:0 0 .3rem;color:#fff"><b>${esc(B.cargo)}</b></p>` : ''}
    <p>Este link es solo tuyo: tus reportes llegan a la Subdirección con tu nombre. No lo compartas.</p></div>
    <div class="fila-btn" style="margin:0 0 1rem"><button type="button" class="btn ${vistaAct === 'nuevo' ? 'oro' : 'linea'}" data-v="nuevo">Nuevo reporte</button>${!B.cargo || B.cargo === 'Docente' ? `<button type="button" class="btn ${vistaAct === 'rapido' ? 'oro' : 'linea'}" data-v="rapido">⚡ Tareas y material</button>` : ''}<button type="button" class="btn ${vistaAct === 'aviso' ? 'oro' : 'linea'}" data-v="aviso">📣 Aviso a la familia</button><button type="button" class="btn ${vistaAct === 'mios' ? 'oro' : 'linea'}" data-v="mios">Mis reportes</button>${B.tutorDe ? `<button type="button" class="btn ${vistaAct === 'grupo' ? 'oro' : 'linea'}" data-v="grupo">Mi grupo ${B.tutorDe[0]}.° ${B.tutorDe.slice(1)} (tutor)</button>` : ''}</div>`;
}
function pintar() { if (vistaAct === 'rapido') formRapido(); else if (vistaAct === 'nuevo') formulario(); else if (vistaAct === 'aviso') formAviso(); else if (vistaAct === 'grupo' && B.tutorDe) miGrupo(); else misReportes(); }
function ligarCab() { vista.querySelectorAll('[data-v]').forEach(b => b.addEventListener('click', () => { vistaAct = b.dataset.v; pintar(); scrollTo(0, 0); })); }

let alSel = null;
/* ---------- Reporte rápido de tareas y material: varios alumnos de un jalón. A cada alumno le queda su propio
   registro (nunca se nombra a un alumno en el de otro). Se junta por semana y el viernes el tutor manda a cada familia
   un solo resumen; si es urgente, la Subdirección avisa el mismo día. ---------- */
const FALTAS = { tarea: 'No entregó la tarea', material: 'No trajo material', libro: 'No trajo libro o cuaderno', trabajo: 'No trabajó en clase', uniforme: 'Sin uniforme' };
function formRapido() {
  const grupos = [...new Set((B.alumnos || []).map(a => a.g))].sort();
  const mats = [...new Set((B.materias || []).map(m => typeof m === 'string' ? m : m.m).filter(Boolean))];
  let g = sessionStorage.getItem('rye_rap_g') || grupos[0] || '';
  vista.innerHTML = `${cab()}
  <form class="tarjeta rp-form" id="fr" novalidate>
    <h2>⚡ Tareas y material</h2>
    <p class="ayuda" style="background:#FBF3E4;padding:.6rem .8rem;border-radius:10px">Marque a los alumnos que no cumplieron. <b>Cada viernes, el tutor del grupo envía a cada familia un solo resumen</b> de la semana con lo que reportaron todos los maestros. Si es algo que la familia debe saber hoy, marque <b>«Avisar hoy»</b> y la Subdirección le avisará el mismo día.</p>
    <div class="rp-nums"><div class="campo"><label for="fr-g">Grupo</label><select id="fr-g">${grupos.map(x => `<option value="${x}" ${x === g ? 'selected' : ''}>${x[0]}.° ${x.slice(1)}</option>`).join('')}</select></div>
      <div class="campo"><label for="fr-mat">Asignatura</label><input id="fr-mat" list="fr-mats" value="${esc(sessionStorage.getItem('rye_rap_m') || mats[0] || '')}"><datalist id="fr-mats">${mats.map(m => `<option value="${esc(m)}">`).join('')}</datalist></div>
      <div class="campo"><label for="fr-f">Fecha</label><input id="fr-f" type="date" value="${hoyISO()}"></div></div>
    <fieldset class="rp-preg"><legend>¿Qué faltó?</legend><div class="rp-conductas">${Object.entries(FALTAS).map(([k, v], n) => `<label class="check"><input type="checkbox" data-fa="${k}" ${n === 0 ? 'checked' : ''}> ${v}</label>`).join('')}</div></fieldset>
    <div class="campo"><label for="fr-nota">Detalle (opcional)</label><input id="fr-nota" maxlength="140" placeholder="Por ejemplo: tarea de la página 40; colores y regla"></div>
    <h3>Alumnos que no cumplieron <small id="fr-n" style="font-weight:400"></small></h3>
    <div class="fila-btn"><button type="button" class="btn linea chico" id="fr-todos">Marcar a todos</button><button type="button" class="btn linea chico" id="fr-nadie">Desmarcar a todos</button></div>
    <p class="ayuda">Si fueron casi todos, toque «Marcar a todos» y quite a los que sí cumplieron.</p>
    <div id="fr-lista" class="rp-conductas" style="grid-template-columns:1fr"></div>
    <label class="check" style="margin-top:.8rem;background:#FBEDEC;padding:.5rem .7rem;border-radius:10px"><input type="checkbox" id="fr-urg"> <span><b>Avisar hoy a la familia</b> (urgente). Si no lo marca, va en el resumen del viernes.</span></label>
    <p class="error" id="fr-err" role="alert"></p>
    <div class="fila-btn"><button type="submit" class="btn oro" id="fr-ok">Enviar</button></div>
  </form>`;
  ligarCab();
  const f = $('#fr'), lista = $('#fr-lista');
  const cuenta = () => { const n = f.querySelectorAll('[data-al]:checked').length; $('#fr-n').textContent = n ? `(${n} marcado${n === 1 ? '' : 's'})` : ''; };
  const pintaLista = () => { g = $('#fr-g').value; try { sessionStorage.setItem('rye_rap_g', g); } catch { /* */ }
    const A = (B.alumnos || []).filter(a => a.g === g).sort((a, b) => a.n.localeCompare(b.n, 'es'));
    lista.innerHTML = A.length ? A.map(a => `<label class="check"><input type="checkbox" data-al="${esc(a.c)}"> ${esc(a.n)}</label>`).join('') : '<p class="ayuda">No hay alumnos en este grupo.</p>'; cuenta(); };
  pintaLista();
  $('#fr-g').addEventListener('change', pintaLista);
  lista.addEventListener('change', cuenta);
  $('#fr-todos').addEventListener('click', () => { lista.querySelectorAll('[data-al]').forEach(x => { x.checked = true; }); cuenta(); });
  $('#fr-nadie').addEventListener('click', () => { lista.querySelectorAll('[data-al]').forEach(x => { x.checked = false; }); cuenta(); });
  f.addEventListener('submit', async e => {
    e.preventDefault(); const err = $('#fr-err'); err.textContent = '';
    const fa = [...f.querySelectorAll('[data-fa]:checked')].map(x => x.dataset.fa), ids = [...f.querySelectorAll('[data-al]:checked')].map(x => x.dataset.al);
    const mat = $('#fr-mat').value.trim(), fecha = $('#fr-f').value, nota = $('#fr-nota').value.trim(), urg = $('#fr-urg').checked;
    if (!fa.length) { err.textContent = 'Marque qué faltó.'; return; }
    if (!ids.length) { err.textContent = 'Marque al menos a un alumno.'; return; }
    if (!mat) { err.textContent = 'Escriba la asignatura.'; return; }
    if (!fecha) { err.textContent = 'Falta la fecha.'; return; }
    if (!confirm(`¿Enviar el reporte de ${ids.length} alumno${ids.length === 1 ? '' : 's'} de ${g[0]}.° ${g.slice(1)}?`)) return;
    try { sessionStorage.setItem('rye_rap_m', mat); } catch { /* */ }
    const b = $('#fr-ok'); b.disabled = true; b.textContent = 'Enviando…';
    const lote = Date.now().toString(36), ahora = new Date().toISOString();
    const A = (B.alumnos || []).filter(a => ids.includes(a.c));
    try {
      await Promise.all(A.map(a => addDoc(collection(db, 'buzon', token, 'inc'), { token, origen: 'maestro', clase: 'cumplimiento', maestro: B.maestro, reporta: B.maestro, cargoReporta: B.cargo || 'Docente',
        curp: a.c, alumno: a.n, grado: +a.g[0], grupo: a.g.slice(1), fecha, asignatura: mat, faltas: fa, nota, urgente: urg, lote, nLote: A.length, totalGrupo: (B.alumnos || []).filter(x => x.g === g).length, creadoISO: ahora })));
      vista.innerHTML = `${cab()}<div class="tarjeta rp-msj"><h2>✓ Enviado</h2><p>Quedó registrado para <b>${A.length}</b> alumno${A.length === 1 ? '' : 's'} de ${g[0]}.° ${g.slice(1)} en ${esc(mat)}. ${urg ? 'La Subdirección avisará hoy a sus familias.' : 'Va en el resumen que el tutor envía el viernes a cada familia.'}</p>
        <div class="fila-btn"><button type="button" class="btn oro" data-v="rapido">Reportar otro grupo</button><button type="button" class="btn linea" data-v="mios">Ver mis reportes</button></div></div>`; ligarCab(); scrollTo(0, 0);
    } catch (x) { console.error(x); b.disabled = false; b.textContent = 'Enviar'; err.textContent = 'No se pudo enviar. Revise su conexión e inténtelo de nuevo.'; }
  });
}

function formulario() {
  const p = leerBorr() || {};
  const doc_ = !B.cargo || B.cargo === 'Docente', atDef = doc_ ? 'maestro' : 'tutor';
  const grupos = [...new Set((B.alumnos || []).map(a => a.g))].sort();
  alSel = p.al ? (B.alumnos || []).find(a => a.c === p.al) || null : null;
  vista.innerHTML = `${cab()}
  <form class="tarjeta rp-form" id="f" novalidate>
    <h2>Nuevo reporte de incidencia</h2>
    <h3 style="border:0;padding-top:0;margin-top:.6rem">1. ¿Qué alumno?</h3>
    <div class="rp-nums"><div class="campo"><label for="f-g">Grupo</label><select id="f-g"><option value="">Todos</option>${grupos.map(g => `<option value="${g}" ${p.g === g ? 'selected' : ''}>${g[0]}.° ${g.slice(1)}</option>`).join('')}</select></div>
      <div class="campo"><label for="f-q">Busca por nombre o apellido</label><input id="f-q" type="search" autocomplete="off" placeholder="Escribe al menos dos letras"></div></div>
    <div id="f-res" class="rp-materias"></div>
    <div id="f-sel"></div>

    <h3>2. ¿Cuándo y en qué clase?</h3>
    <div class="rp-nums"><div class="campo"><label for="f-fecha">Fecha</label><input id="f-fecha" type="date" value="${p.fecha || hoyISO()}"></div>
      <div class="campo"><label for="f-hora">Hora</label><input id="f-hora" type="time" value="${p.hora || horaAhora()}"></div>
      <div class="campo"><label for="f-mat">${doc_ ? 'Asignatura o momento' : 'Momento o lugar'}</label><input id="f-mat" list="f-mats" value="${esc(p.mat || (doc_ ? (B.materias || [])[0] || '' : ''))}" placeholder="${doc_ ? '' : 'Receso, entrada, salida, pasillo…'}"><datalist id="f-mats">${[...(B.materias || []), 'Receso', 'Entrada', 'Salida', 'Honores', 'Pasillo', 'Baños', 'Cancha', 'Cooperativa'].map(m => `<option>${esc(m)}</option>`).join('')}</datalist></div></div>

    <h3>3. ¿Qué pasó?</h3>
    <fieldset class="rp-preg"><legend>Tipo de falta (marca las que apliquen)</legend><div class="rp-conductas">${TIPOS.map(t => `<label class="check"><input type="checkbox" data-t="${esc(t)}" ${(p.tipos || []).includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div></fieldset>
    <fieldset class="rp-preg" id="f-grav"><legend>Gravedad</legend><div class="rp-ops">${Object.entries(GRAV).map(([k, v], i) => `<button type="button" class="rp-op n${i}" data-gr="${k}" aria-pressed="${(p.grav || 'leve') === k}">${v}</button>`).join('')}</div>
      <p class="ayuda">«Grave»: agresión física, acoso, autolesión, objetos peligrosos o algo que requiera atención inmediata. Le llega como urgente a la Subdirección.</p></fieldset>
    <div class="campo"><label for="f-hechos">Describe lo que pasó</label><textarea id="f-hechos" rows="5" maxlength="2000">${esc(p.hechos || '')}</textarea>
      <div id="f-frases" class="rp-frases" style="display:flex;flex-wrap:wrap;gap:.35rem;margin:.4rem 0"></div>
      <p class="rp-ej">💡 Ejemplo: Durante la clase de Geografía, a las 3:10 p. m., el alumno se levantó varias veces de su lugar y le quitó el cuaderno a un compañero. Se le pidió que lo devolviera y contestó con groserías.</p></div>

    <h3>4. ¿Quién lo atiende?</h3>
    <fieldset class="rp-preg" id="f-at"><div class="rp-ops" style="grid-template-columns:1fr 1fr">
      ${doc_ ? `<button type="button" class="rp-op" data-at="maestro" style="text-align:left"><b>Lo atiendo yo</b><br><small>Faltas de material, tareas o conducta en clase. Usted da seguimiento y, solo si hace falta, cita al padre de familia.</small></button>`
        : `<button type="button" class="rp-op" data-at="tutor" style="text-align:left"><b>Lo turno al tutor del grupo</b><br><small>Faltas leves o moderadas. La Subdirección le avisa al tutor para que le dé seguimiento con la familia.</small></button>`}
      <button type="button" class="rp-op" data-at="subdireccion" aria-pressed="${p.at === 'subdireccion'}" style="text-align:left"><b>Lo atendemos juntos con la Subdirección</b><br><small>${doc_ ? 'Para casos graves, como agresiones, acoso, autolesiones o reincidencia. Usted sigue como responsable; la Subdirección le acompaña en la cita y da el seguimiento legal cuando haga falta.' : 'Para casos graves, como agresiones, acoso, autolesiones o reincidencia. La Subdirección lo atiende con el tutor y la familia, y da el seguimiento legal cuando haga falta.'}</small></button></div></fieldset>
    <div id="f-cita">
      <fieldset class="rp-preg"><legend>¿Hace falta citar al padre de familia? <small style="font-weight:400">Si solo quiere informar o dejar constancia, elija «No».</small></legend><div class="rp-ops" style="grid-template-columns:1fr 1fr">
        <button type="button" class="rp-op" data-ci="no" aria-pressed="${(p.ci || 'no') === 'no'}" style="text-align:left"><b>No, solo informar</b><br><small>Queda como constancia y la escuela le informa a la familia, sin citatorio.</small></button>
        <button type="button" class="rp-op" data-ci="si" aria-pressed="${p.ci === 'si'}" style="text-align:left"><b>Sí, citar a la familia</b><br><small>La escuela envía el citatorio por WhatsApp con el día y la hora.</small></button></div></fieldset>
      <div id="f-cita-datos">
      <div class="rp-nums"><div class="campo"><label for="f-cf">Día de la cita</label><input id="f-cf" type="date" value="${p.cf || ''}"></div>
        <div class="campo"><label for="f-ch">Hora</label><input id="f-ch" type="time" value="${p.ch || ''}"></div></div>
      <div class="campo"><label for="f-cm">Motivo de la cita</label><input id="f-cm" value="${esc(p.cm || '')}" maxlength="300"><p class="rp-ej">💡 Ejemplo: Platicar sobre su conducta en clase y acordar cómo apoyarlo desde casa.</p></div>
      <p class="ayuda" id="f-cita-ayuda">El citatorio lo envía la escuela por WhatsApp a la familia, para que quede como evidencia. Después de la cita, entra a «Mis reportes» y anota si asistió.</p>
      </div>
    </div>

    <p id="f-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="submit" class="btn oro" id="f-ok">Enviar reporte</button></div>
  </form>`;
  ligarCab();
  const f = $('#f');
  const pintarSel = () => { $('#f-sel').innerHTML = alSel ? `<div class="aviso-dir" style="margin:.4rem 0"><b>${esc(alSel.n)}</b> · ${alSel.g[0]}.° ${alSel.g.slice(1)} <button type="button" class="btn-texto" id="f-otro" style="color:var(--corteza)">cambiar</button></div>` : '';
    $('#f-otro')?.addEventListener('click', () => { alSel = null; pintarSel(); borr(); $('#f-q').focus(); }); };
  const buscar = () => {
    const q = normal($('#f-q').value), g = $('#f-g').value;
    const r = q.length < 2 && !g ? [] : (B.alumnos || []).filter(a => (!g || a.g === g) && (q.length < 2 || normal(a.n).includes(q))).slice(0, q.length < 2 ? 60 : 10);
    $('#f-res').innerHTML = r.map(a => `<button type="button" class="rp-mat" data-c="${esc(a.c)}"><b>${esc(a.n)}</b><span>${a.g[0]}.° ${a.g.slice(1)}</span></button>`).join('') || (q.length >= 2 ? '<p class="ayuda">Ningún alumno coincide. Revisa el grupo.</p>' : '');
    $('#f-res').querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => { alSel = B.alumnos.find(a => a.c === b.dataset.c); $('#f-res').innerHTML = ''; $('#f-q').value = ''; pintarSel(); borr(); }));
  };
  $('#f-q').addEventListener('input', buscar); $('#f-g').addEventListener('change', buscar);
  pintarSel();
  const ponAt = at => { f.querySelectorAll('[data-at]').forEach(x => x.setAttribute('aria-pressed', x.dataset.at === at)); $('#f-cita').hidden = at === 'tutor';
    $('#f-cita-ayuda').textContent = at === 'maestro' ? 'El citatorio lo envía la escuela por WhatsApp a la familia, para que quede como evidencia. Después de la cita, entra a «Mis reportes» y anota si asistió.' : 'Propón el día y la hora; la Subdirección la confirma y la escuela envía el citatorio por WhatsApp. Si no sabes cuándo, déjalo en blanco y la Subdirección te propone una fecha.'; };
  ponAt(p.at && f.querySelector(`[data-at="${p.at}"]`) ? p.at : atDef);
  f.querySelectorAll('[data-gr]').forEach(b => b.addEventListener('click', () => { f.querySelectorAll('[data-gr]').forEach(x => x.setAttribute('aria-pressed', x === b)); ponAt(b.dataset.gr === 'grave' ? 'subdireccion' : atDef); borr(); }));
  f.querySelectorAll('[data-at]').forEach(b => b.addEventListener('click', () => { ponAt(b.dataset.at); borr(); }));
  const ponCi = ci => { f.querySelectorAll('[data-ci]').forEach(x => x.setAttribute('aria-pressed', x.dataset.ci === ci)); $('#f-cita-datos').hidden = ci !== 'si'; };
  ponCi(p.ci === 'si' ? 'si' : 'no');
  f.querySelectorAll('[data-ci]').forEach(b => b.addEventListener('click', () => { ponCi(b.dataset.ci); borr(); }));
  const leer = () => ({ al: alSel?.c || '', g: $('#f-g').value, fecha: $('#f-fecha').value, hora: $('#f-hora').value, mat: $('#f-mat').value.trim(),
    tipos: [...f.querySelectorAll('[data-t]:checked')].map(x => x.dataset.t), grav: f.querySelector('[data-gr][aria-pressed="true"]')?.dataset.gr || 'leve',
    hechos: $('#f-hechos').value.trim(), at: f.querySelector('[data-at][aria-pressed="true"]')?.dataset.at || atDef, ci: f.querySelector('[data-ci][aria-pressed="true"]')?.dataset.ci || 'no', cf: $('#f-cf').value, ch: $('#f-ch').value, cm: $('#f-cm').value.trim() });
  const borr = () => guardarBorr(leer());
  f.addEventListener('input', () => { borr(); $('#f-err').textContent = ''; });
  // Frases listas: cambian según los tipos marcados; al tocar una se agrega al texto.
  const pintaFrases = () => { const T = [...f.querySelectorAll('[data-t]:checked')].map(x => x.dataset.t), L = [...new Set([...T.flatMap(t => FRASES[t] || []), ...FRASES_GEN])];
    $('#f-frases').innerHTML = `<small style="width:100%;color:#6A5C4C">Toque una frase para agregarla y complétela:</small>` + L.map(t => `<button type="button" class="btn linea chico" data-fr="${esc(t)}" style="font-size:.82rem;padding:.25rem .6rem">+ ${esc(t)}</button>`).join(''); };
  pintaFrases();
  f.querySelectorAll('[data-t]').forEach(x => x.addEventListener('change', pintaFrases));
  $('#f-frases').addEventListener('click', e => { const b = e.target.closest('[data-fr]'); if (!b) return; const ta = $('#f-hechos'), t = b.dataset.fr;
    ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + t; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); borr(); });
  f.addEventListener('submit', async e => {
    e.preventDefault(); const d = leer(), err = $('#f-err');
    if (!alSel) { err.textContent = 'Elige al alumno.'; return; }
    if (!d.fecha) { err.textContent = 'Falta la fecha.'; return; }
    if (d.hechos.length < 10) { err.textContent = 'Describe lo que pasó.'; return; }
    if (d.at === 'tutor' || d.ci !== 'si') { d.cf = ''; d.ch = ''; }
    if (d.at === 'maestro' && d.ci === 'si' && (!d.cf || !d.ch)) { err.textContent = 'Elegiste «Sí, citar a la familia»: pon el día y la hora. Si solo quieres informar, sube y elige «No, solo informar».'; $('#f-cita').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (d.at !== 'maestro' && !!d.cf !== !!d.ch) { err.textContent = 'Para proponer la cita pon el día y la hora, o deja los dos en blanco.'; return; }
    const conCita = !!(d.cf && d.ch);
    const b = $('#f-ok'); b.disabled = true; b.textContent = 'Enviando…';
    const inc = { token, origen: 'maestro', maestro: B.maestro, reporta: B.maestro, cargoReporta: B.cargo || 'Docente', curp: alSel.c, alumno: alSel.n, grado: +alSel.g[0], grupo: alSel.g.slice(1),
      fecha: d.fecha, hora: d.hora, asignatura: d.mat, tipos: d.tipos, gravedad: d.grav, hechos: d.hechos.slice(0, 2000), atiende: d.at, estado: d.at === 'maestro' ? 'seguimiento' : 'pendiente', seg: [],
      cita: conCita ? { fecha: d.cf, hora: d.ch, motivo: d.cm, con: d.at === 'maestro' ? B.maestro : `${B.maestro} y Subdirección`, enviado: '', resultado: '', acuerdos: '', hist: [], ...(d.at === 'maestro' ? {} : { porConfirmar: true }) } : null,
      creadoISO: new Date().toISOString(), revisar: false };
    try { await addDoc(collection(db, 'buzon', token, 'inc'), inc); try { localStorage.removeItem(BORR); } catch { /* */ }
      alSel = null; vista.innerHTML = `${cab()}<div class="tarjeta rp-msj"><h2>✓ Reporte enviado</h2><p>Ya le llegó a la Subdirección${d.grav === 'grave' ? ' como <b>urgente</b>' : ''}. ${d.at === 'maestro' ? (conCita ? 'La escuela enviará el citatorio a la familia. Después de la cita, anota en «Mis reportes» si asistió.' : 'La escuela le informará a la familia lo que pasó, sin citatorio. Anota en «Mis reportes» lo que hagas con el alumno.') : d.at === 'tutor' ? 'La Subdirección le avisará al tutor del grupo. Puede ver el avance en «Mis reportes».' : 'La Subdirección se pondrá de acuerdo con usted para atenderlo juntos. Puede ver el avance en «Mis reportes».'}</p>
        <div class="fila-btn"><button type="button" class="btn oro" data-v="nuevo">Hacer otro reporte</button><button type="button" class="btn linea" data-v="mios">Ver mis reportes</button></div></div>`; ligarCab(); scrollTo(0, 0);
    } catch (x) { console.error(x); b.disabled = false; b.textContent = 'Enviar reporte'; err.textContent = 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo; lo que escribiste no se borra.'; }
  });
}

/* ---------- Aviso a la familia (no es reporte): un accidente en clase, un alumno afectado por un compañero… ---------- */
const TIPOS_AV = { accidente: 'Accidente o salud', afectado: 'Fue afectado(a) por un compañero', informativo: 'Aviso informativo' };
function formAviso() {
  const doc_ = !B.cargo || B.cargo === 'Docente', grupos = [...new Set((B.alumnos || []).map(a => a.g))].sort();
  let sel = null;
  vista.innerHTML = `${cab()}
  <form class="tarjeta rp-form" id="a" novalidate>
    <h2>Aviso a la familia</h2>
    <p class="ayuda">Úsalo cuando el alumno <b>no cometió una falta</b>: se lastimó, se sintió mal o lo afectó un compañero. No es un reporte: la Subdirección avisa a su familia y queda registrado. Si otro alumno causó el problema, haz además un reporte de ese alumno.</p>
    <h3 style="border:0;padding-top:0;margin-top:.6rem">1. ¿Qué alumno?</h3>
    <div class="rp-nums"><div class="campo"><label for="a-g">Grupo</label><select id="a-g"><option value="">Todos</option>${grupos.map(g => `<option value="${g}">${g[0]}.° ${g.slice(1)}</option>`).join('')}</select></div>
      <div class="campo"><label for="a-q">Busca por nombre o apellido</label><input id="a-q" type="search" autocomplete="off" placeholder="Escribe al menos dos letras"></div></div>
    <div id="a-res" class="rp-materias"></div><div id="a-sel"></div>
    <h3>2. ¿Qué tipo de aviso?</h3>
    <fieldset class="rp-preg"><div class="rp-ops">${Object.entries(TIPOS_AV).map(([k, v], i) => `<button type="button" class="rp-op" data-ta="${k}" aria-pressed="${i === 0}">${v}</button>`).join('')}</div></fieldset>
    <h3>3. ¿Cuándo y dónde?</h3>
    <div class="rp-nums"><div class="campo"><label for="a-f">Fecha</label><input id="a-f" type="date" value="${hoyISO()}"></div><div class="campo"><label for="a-h">Hora</label><input id="a-h" type="time" value="${horaAhora()}"></div>
      <div class="campo"><label for="a-m">${doc_ ? 'Clase o lugar' : 'Lugar'}</label><input id="a-m" list="a-ms" value="${esc(doc_ ? (B.materias || [])[0] || '' : '')}"><datalist id="a-ms">${[...(B.materias || []), 'Receso', 'Entrada', 'Salida', 'Pasillo', 'Baños', 'Cancha'].map(m => `<option>${esc(m)}</option>`).join('')}</datalist></div></div>
    <h3>4. ¿Qué pasó y qué se hizo?</h3>
    <div class="campo"><label for="a-que">Lo que pasó</label><textarea id="a-que" rows="4" maxlength="1500"></textarea>
      <p class="rp-ej">💡 Ejemplo: Durante la clase, al recoger el material, se cortó la palma de la mano izquierda con la orilla de una banca. <b>No escribas el nombre de otros alumnos</b>: a la familia se le dice «un compañero».</p></div>
    <div class="campo"><label for="a-hizo">Lo que se hizo</label><textarea id="a-hizo" rows="3" maxlength="1000"></textarea>
      <p class="rp-ej">💡 Ejemplo: Se le lavó la herida con agua y se le puso una gasa. Está tranquilo y se quedó en clase.</p></div>
    <p id="a-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="submit" class="btn oro" id="a-ok">Enviar aviso a la Subdirección</button></div>
  </form>`;
  ligarCab();
  const f = $('#a');
  const pintarSel = () => { $('#a-sel').innerHTML = sel ? `<div class="aviso-dir" style="margin:.4rem 0"><b>${esc(sel.n)}</b> · ${sel.g[0]}.° ${sel.g.slice(1)} <button type="button" class="btn-texto" id="a-otro" style="color:var(--corteza)">cambiar</button></div>` : '';
    $('#a-otro')?.addEventListener('click', () => { sel = null; pintarSel(); $('#a-q').focus(); }); };
  const buscar = () => { const q = normal($('#a-q').value), g = $('#a-g').value;
    const r = q.length < 2 && !g ? [] : (B.alumnos || []).filter(a => (!g || a.g === g) && (q.length < 2 || normal(a.n).includes(q))).slice(0, q.length < 2 ? 60 : 10);
    $('#a-res').innerHTML = r.map(a => `<button type="button" class="rp-mat" data-c="${esc(a.c)}"><b>${esc(a.n)}</b><span>${a.g[0]}.° ${a.g.slice(1)}</span></button>`).join('') || (q.length >= 2 ? '<p class="ayuda">Ningún alumno coincide. Revisa el grupo.</p>' : '');
    $('#a-res').querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', () => { sel = B.alumnos.find(a => a.c === b.dataset.c); $('#a-res').innerHTML = ''; $('#a-q').value = ''; pintarSel(); })); };
  $('#a-q').addEventListener('input', buscar); $('#a-g').addEventListener('change', buscar);
  f.querySelectorAll('[data-ta]').forEach(b => b.addEventListener('click', () => f.querySelectorAll('[data-ta]').forEach(x => x.setAttribute('aria-pressed', x === b))));
  f.addEventListener('input', () => { $('#a-err').textContent = ''; });
  f.addEventListener('submit', async e => {
    e.preventDefault(); const err = $('#a-err'), que = $('#a-que').value.trim();
    if (!sel) { err.textContent = 'Elige al alumno.'; return; }
    if (!$('#a-f').value) { err.textContent = 'Falta la fecha.'; return; }
    if (que.length < 10) { err.textContent = 'Describe lo que pasó.'; return; }
    const b = $('#a-ok'); b.disabled = true; b.textContent = 'Enviando…';
    const tipo = f.querySelector('[data-ta][aria-pressed="true"]')?.dataset.ta || 'accidente';
    const av = { token, origen: 'maestro', clase: 'aviso', tipoAviso: tipo, maestro: B.maestro, reporta: B.maestro, cargoReporta: B.cargo || 'Docente', curp: sel.c, alumno: sel.n, grado: +sel.g[0], grupo: sel.g.slice(1),
      fecha: $('#a-f').value, hora: $('#a-h').value, asignatura: $('#a-m').value.trim(), que: que.slice(0, 1500), hizo: $('#a-hizo').value.trim().slice(0, 1000), estado: 'pendiente', seg: [], creadoISO: new Date().toISOString() };
    try { await addDoc(collection(db, 'buzon', token, 'inc'), av);
      vista.innerHTML = `${cab()}<div class="tarjeta rp-msj"><h2>✓ Aviso enviado</h2><p>Ya le llegó a la Subdirección, que avisará a la familia. Lo puedes ver en «Mis reportes».</p>
        <div class="fila-btn"><button type="button" class="btn oro" data-v="aviso">Hacer otro aviso</button><button type="button" class="btn linea" data-v="nuevo">Hacer un reporte</button></div></div>`; ligarCab(); scrollTo(0, 0);
    } catch (x) { console.error(x); b.disabled = false; b.textContent = 'Enviar aviso a la Subdirección'; err.textContent = 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.'; }
  });
}

/* ---------- Descargar / imprimir reportes (para la bitácora del maestro) ----------
   Misma portada que el Reporte general: escudo, nombre de la escuela, C.C.T. y ciclo; al final, el nombre de quien descarga.
   En el celular se abre «Imprimir»: ahí se elige «Guardar como PDF» para descargarlo. */
const CICLO_TXT = '2026-2027';
function imprimir(html) {
  const zona = $('#impresion'); zona.innerHTML = html; document.body.classList.add('imprimiendo');
  const fin = () => { document.body.classList.remove('imprimiendo'); zona.innerHTML = ''; removeEventListener('afterprint', fin); };
  addEventListener('afterprint', fin); setTimeout(() => print(), 400);
}
const fAn = iso => iso ? `${fLarga(iso)} de ${String(iso).slice(0, 4)}` : '';
function accionesEscuela(i, conSeg = true) {
  const A = [];
  if (i.avisoTutor) A.push(`${fAn(fLoc(i.avisoTutor))}: se turnó y se avisó al tutor del grupo.`);
  if (i.avisoFam) A.push(`${fAn(fLoc(i.avisoFam))}: la escuela informó a la familia.`);
  if (i.cita) { A.push(`Cita con la familia: ${fAn(i.cita.fecha)}, ${hora12(i.cita.hora)}${i.cita.motivo ? ` (${i.cita.motivo})` : ''}${i.cita.enviado ? '; citatorio enviado.' : '.'}`);
    (i.cita.hist || []).forEach(h => A.push(`${fAn(h.fecha)}: ${RES[h.resultado] || ''}${h.acuerdos ? `. Acuerdos: ${h.acuerdos}` : ''}.`)); }
  if (conSeg) (i.anots || (i.confidencial ? [] : (i.seg || []).filter(a => a.docentes !== false && a.que))).forEach(a => A.push(`${a.fecha ? fAn(a.fecha) + ': ' : ''}${a.que}${a.quien ? ` (${a.quien})` : ''}.`));
  return A;
}
const ATIENDE = { maestro: 'Lo atiende el maestro', tutor: 'Turnado al tutor del grupo', subdireccion: 'Con la Subdirección' };
function hojaReportes(L, titulo, alumno = '') {
  const per = L.length ? [...L.map(i => i.fecha)].sort() : [];
  const filas = L.map((i, n) => `<div class="bit-rep">
    <table><tbody>
      <tr><th style="width:4%">${n + 1}</th><th class="izq" colspan="3">${esc(i.alumno)} · ${i.grado}.° «${esc(i.grupo)}»</th></tr>
      <tr><td class="izq" colspan="2"><small>Fecha y hora</small>${fAn(i.fecha)}${i.hora ? `, ${hora12(i.hora)}` : ''}</td><td class="izq"><small>Asignatura o lugar</small>${esc(i.asignatura || '—')}</td><td class="izq"><small>Gravedad · estado</small>${GRAV[i.gravedad] || '—'} · ${EST[i.estado] || 'Pendiente'}</td></tr>
      <tr><td class="izq" colspan="4"><small>Tipo de falta</small>${esc((i.tipos || []).join(', ') || '—')}</td></tr>
      <tr><td class="izq" colspan="4"><small>Lo que pasó</small>${esc(i.hechos || '')}</td></tr>
      <tr><td class="izq" colspan="4"><small>Quién lo atiende y lo que hizo la escuela</small>${esc(ATIENDE[i.atiende] || '—')}${accionesEscuela(i).map(a => `<br>• ${esc(a)}`).join('')}</td></tr>
    </tbody></table></div>`).join('');
  return `<section class="hoja-imp rg">
    <div class="rg-cab"><img src="logo-escuela.jpg" alt=""><div><b>Escuela Secundaria Técnica N.° 17 · Turno Vespertino</b><span>C.C.T. 04DST0017E · San Francisco de Campeche, Campeche · Ciclo escolar ${CICLO_TXT}</span></div></div>
    <h1>${esc(titulo)}</h1>
    <div class="rg-datos">
      <div><small>${B.cargo && B.cargo !== 'Docente' ? esc(B.cargo) : 'Docente'}</small>${esc(B.maestro)}</div><div><small>${alumno ? 'Alumno(a)' : 'Alumnos'}</small>${alumno ? esc(alumno) : `${new Set(L.map(i => i.curp || i.alumno)).size} alumno${new Set(L.map(i => i.curp || i.alumno)).size === 1 ? '' : 's'}`}</div><div><small>Fecha de descarga</small>${fAn(hoyISO())}</div>
      <div><small>Asignaturas</small>${esc((B.materias || []).join(', ') || '—')}</div><div><small>Periodo</small>${per.length ? `${fAn(per[0])} al ${fAn(per[per.length - 1])}` : '—'}</div><div><small>Número de reportes</small>${L.length}</div>
    </div>
    ${filas || '<p>Sin reportes.</p>'}
    <div class="bit-firma"><div></div><b>${esc(B.maestro)}</b><span>${B.cargo && B.cargo !== 'Docente' ? esc(B.cargo) : 'Docente'}${(B.materias || []).length ? ' · ' + esc(B.materias.join(', ')) : ''}</span></div>
  </section>`;
}
const AYUDA_DESC = '<p class="ayuda" style="margin:.3rem 0 0">Al tocar «Descargar» se abre la ventana de imprimir: elige <b>Guardar como PDF</b> para descargarlo, o imprímelo directo para tu bitácora.</p>';

async function misReportes() {
  vista.innerHTML = `${cab()}<div class="tarjeta"><p class="cargando">Cargando tus reportes…</p></div>`; ligarCab();
  let L = [];
  let MS = [];
  try { const [s, s2] = await Promise.all([getDocs(collection(db, 'buzon', token, 'inc')), getDocs(collection(db, 'buzon', token, 'seg')).catch(() => ({ docs: [] }))]);
    L = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.creadoISO || '').localeCompare(a.creadoISO || '')); MS = s2.docs.map(d => d.data()); }
  catch (e) { console.error(e); vista.innerHTML = `${cab()}<div class="tarjeta"><p>No se pudieron cargar tus reportes. Revisa tu conexión.</p></div>`; ligarCab(); return; }
  const anot = a => `${a.fecha ? fLarga(a.fecha) + ': ' : ''}${a.que || 'Atención'}${a.autor ? `. Escribió: ${a.autor}${a.rol ? `, ${a.rol}` : ''}` : a.quien ? ` (${a.quien})` : ''}`;
  const AV = L.filter(i => i.clase === 'aviso'), RAP = L.filter(i => i.clase === 'cumplimiento'); L = L.filter(i => i.clase !== 'aviso' && i.clase !== 'cumplimiento');
  // Lo que escribió el propio maestro sí lo ve aunque el reporte sea confidencial.
  const visibles = i => (i.seg || []).filter(a => a.que && (a.token === token || (!i.confidencial && a.docentes !== false)));
  const misSeg = id => MS.filter(x => x.inc === id);
  const citaTxt = c => !c ? '' : `<p style="margin:.4rem 0 0"><b>Cita con la familia:</b> ${fLarga(c.fecha)}, ${hora12(c.hora)}${c.motivo ? ` · ${esc(c.motivo)}` : ''}<br>
    ${c.enviado ? `<small>📨 La escuela envió el citatorio a la familia por WhatsApp el ${fLarga(fLoc(c.enviado))}.</small>` : '<small>⏳ La escuela todavía no envía el citatorio.</small>'}
    ${(c.hist || []).map(h => `<br><small>• ${fLarga(h.fecha)}: ${RES[h.resultado] || ''}${h.acuerdos ? ` · ${esc(h.acuerdos)}` : ''}</small>`).join('')}</p>`;
  vista.innerHTML = `${cab()}<div class="tarjeta"><h2>Mis reportes (${L.length})</h2>
    ${L.length ? `<div class="fila-btn" style="margin:.2rem 0 .3rem"><input id="mr-q" type="search" placeholder="Buscar alumno" style="flex:1;min-width:180px;min-height:44px;padding:.4rem .7rem;border:1.5px solid #CDBB98;border-radius:10px"><button type="button" class="btn oro" id="mr-desc">⬇️ Descargar (<span id="mr-n">${L.length}</span>)</button></div>${AYUDA_DESC}` : ''}
    ${L.length ? L.map(i => `<div class="rep-fila" style="display:block" data-mr="${i.id}" data-nom="${esc((i.alumno || '').toLowerCase())}">
      <div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap"><span><b>${esc(i.alumno)}</b> <small>· ${i.grado}.° ${esc(i.grupo)} · ${fLarga(i.fecha)}</small></span><span class="envio ${i.estado === 'atendido' ? 'ok' : 'pend'}">${EST[i.estado] || 'Pendiente'}</span></div>
      <p style="margin:.3rem 0" id="mt-${i.id}">${esc(i.hechos)}</p>${notaEd(i)}
      <div class="tg-form" id="me-${i.id}" hidden></div>
      ${i.capturo ? '<small style="display:block;color:#6A5C4C">Lo registró la Subdirección con lo que usted le informó.</small>' : ''}
      ${i.avisoTutor ? `<small style="display:block">👩‍🏫 Se turnó y se avisó al tutor del grupo el ${fLarga(fLoc(i.avisoTutor))}.</small>` : ''}
      ${i.avisoFam ? `<small style="display:block">📲 La escuela informó a la familia por WhatsApp el ${fLarga(fLoc(i.avisoFam))}.</small>` : !i.cita && !i.confidencial ? '<small style="display:block;color:#6A5C4C">⏳ La escuela todavía no informa a la familia.</small>' : ''}
      ${visibles(i).length ? `<small>${visibles(i).map(a => '• ' + esc(anot(a))).join('<br>')}</small>` : ''}
      ${misSeg(i.id).map(x => `<div class="tg-seg tg-mio">• ${fLarga(x.fecha)}: ${esc([...(x.acciones || []), x.nota].filter(Boolean).join('. '))}${x.resuelto ? ' · lo das por resuelto' : ''} <small>(tú · enviado a la Subdirección)</small></div>`).join('')}
      ${citaTxt(i.cita)}
      ${i.estado !== 'atendido' ? `<div class="fila-btn" style="margin-top:.4rem"><button type="button" class="btn oro chico" data-hice="${i.id}">📝 Registrar lo que hice</button></div><div class="tg-form" id="mh-${i.id}" hidden></div>` : ''}
      ${i.cita && !i.cita.resultado ? `<div class="fila-btn" style="margin-top:.4rem"><button type="button" class="btn oro chico" data-res="${i.id}">Anotar cómo fue la cita</button></div>` : ''}
      ${i.cita && i.cita.resultado === 'noasistio' ? `<div class="fila-btn" style="margin-top:.4rem"><button type="button" class="btn linea chico" data-res="${i.id}">Nueva cita</button></div>` : ''}
      <div class="fila-btn" style="margin-top:.4rem">${i.capturo ? '' : `<button type="button" class="btn linea chico" data-ed="${i.id}">✏️ Corregir el texto</button>`}<button type="button" class="btn linea chico" data-desc1="${i.id}">⬇️ Descargar este reporte</button></div>
    </div>`).join('') : '<p class="ayuda">Todavía no has enviado reportes con este link.</p>'}</div>
    ${RAP.length ? (() => { const Lt = {}; RAP.forEach(i => (Lt[i.lote || i.id] ||= []).push(i));
      return `<details class="tarjeta"><summary><h2 style="display:inline">⚡ Tareas y material (${Object.keys(Lt).length} registro${Object.keys(Lt).length === 1 ? '' : 's'})</h2></summary>${Object.values(Lt).sort((a, b) => (b[0].creadoISO || '').localeCompare(a[0].creadoISO || '')).slice(0, 40).map(I => `<div class="rep-fila"><b>${fLarga(I[0].fecha)}</b> · ${I[0].grado}.° ${esc(I[0].grupo)} · ${esc(I[0].asignatura || '')} · ${(I[0].faltas || []).map(k => FALTAS[k] || k).join(', ')}${I[0].nota ? ` (${esc(I[0].nota)})` : ''} · <b>${I.length}</b> alumno${I.length === 1 ? '' : 's'}${I[0].urgente ? ' · avisar hoy' : ''}</div>`).join('')}</details>`; })() : ''}
    ${AV.length ? `<div class="tarjeta"><h2>Mis avisos a familias (${AV.length})</h2><p class="ayuda">No son reportes: el alumno no cometió falta.</p>${AV.map(i => `<div class="rep-fila" style="display:block"><b>${esc(i.alumno)}</b> <small>· ${i.grado}.° ${esc(i.grupo)} · ${fLarga(i.fecha)} · ${esc(TIPOS_AV[i.tipoAviso] || 'Aviso')}</small>
      <p style="margin:.3rem 0">${esc(i.que || '')}</p>${i.hizo ? `<small style="display:block">Lo que se hizo: ${esc(i.hizo)}</small>` : ''}${notaEd(i)}
      <div class="tg-form" id="me-${i.id}" hidden></div>
      <small style="display:block">${i.avisoFam ? `📲 La escuela avisó a la familia el ${fLarga(fLoc(i.avisoFam))}.` : '⏳ La Subdirección todavía no avisa a la familia.'}${i.respuesta ? `<br>📩 La familia respondió: ${esc(i.respuesta)}` : ''}</small>
      <div class="fila-btn" style="margin-top:.4rem"><button type="button" class="btn linea chico" data-ed="${i.id}">✏️ Corregir el texto</button></div></div>`).join('')}</div>` : ''}`;
  ligarCab();
  vista.querySelectorAll('[data-res]').forEach(b => b.addEventListener('click', () => resultado(L.find(i => i.id === b.dataset.res))));
  vista.querySelectorAll('[data-hice]').forEach(b => b.addEventListener('click', () => formHice(L.find(i => i.id === b.dataset.hice), b, () => misReportes())));
  vista.querySelectorAll('[data-ed]').forEach(b => b.addEventListener('click', () => formCorregir([...L, ...AV].find(i => i.id === b.dataset.ed), b)));
  const sinAc = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const visiblesL = () => { const q = sinAc($('#mr-q')?.value.trim() || ''); return L.filter(i => !q || sinAc(i.alumno || '').includes(q)); };
  $('#mr-q')?.addEventListener('input', () => { const V = new Set(visiblesL().map(i => i.id)); vista.querySelectorAll('[data-mr]').forEach(d => { d.hidden = !V.has(d.dataset.mr); }); $('#mr-n').textContent = V.size; });
  $('#mr-desc')?.addEventListener('click', () => { const V = visiblesL().sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')); if (!V.length) { aviso('No hay reportes con esa búsqueda.', true); return; }
    const al = new Set(V.map(i => i.alumno)); imprimir(hojaReportes(V, 'Bitácora de reportes de incidencias', al.size === 1 ? `${V[0].alumno} · ${V[0].grado}.° «${V[0].grupo}»` : '')); });
  vista.querySelectorAll('[data-desc1]').forEach(b => b.addEventListener('click', () => { const i = L.find(z => z.id === b.dataset.desc1); imprimir(hojaReportes([i], 'Reporte de incidencia', `${i.alumno} · ${i.grado}.° «${i.grupo}»`)); }));
}

function resultado(i) {
  const c = i.cita;
  vista.innerHTML = `${cab()}<form class="tarjeta rp-form" id="r"><p class="rp-kicker">Cita con la familia</p><h2>${esc(i.alumno)}</h2>
    <p>${c.resultado === 'noasistio' ? 'La familia no asistió a la cita anterior. Pon la nueva fecha:' : `Cita del ${fLarga(c.fecha)}, ${hora12(c.hora)}.`}</p>
    <fieldset class="rp-preg"><legend>¿Cómo fue?</legend><div class="rp-ops">${Object.entries(RES).map(([k, v], n) => `<button type="button" class="rp-op n${n === 0 ? 0 : n === 1 ? 2 : 1}" data-r="${k}" aria-pressed="${c.resultado === 'noasistio' && k === 'reprogramada'}">${v}</button>`).join('')}</div></fieldset>
    <div class="campo" id="r-ac" hidden><label for="r-acu">Acuerdos con la familia</label><textarea id="r-acu" rows="3" maxlength="1000"></textarea><p class="rp-ej">💡 Ejemplo: La mamá revisará la libreta todos los días; el alumno se sentará al frente; nos volvemos a ver en dos semanas.</p></div>
    <div id="r-nueva" ${c.resultado === 'noasistio' ? '' : 'hidden'}><div class="rp-nums"><div class="campo"><label for="r-f">Nuevo día</label><input id="r-f" type="date"></div><div class="campo"><label for="r-h">Hora</label><input id="r-h" type="time" value="${c.hora || ''}"></div></div></div>
    <p id="r-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="submit" class="btn oro">Guardar</button><button type="button" class="btn linea" data-v="mios">Cancelar</button></div></form>`;
  ligarCab();
  let sel = c.resultado === 'noasistio' ? 'reprogramada' : '';
  vista.querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => { sel = b.dataset.r; vista.querySelectorAll('[data-r]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#r-ac').hidden = sel !== 'asistio'; $('#r-nueva').hidden = sel === 'asistio'; }));
  $('#r').addEventListener('submit', async e => {
    e.preventDefault(); const err = $('#r-err');
    if (!sel) { err.textContent = 'Elige cómo fue la cita.'; return; }
    const hist = [...(c.hist || [])]; let cita;
    if (sel === 'asistio') { const ac = $('#r-acu').value.trim(); if (!ac) { err.textContent = 'Escribe los acuerdos.'; return; }
      cita = { ...c, resultado: 'asistio', acuerdos: ac, hist: [...hist, { fecha: hoyISO(), resultado: 'asistio', acuerdos: ac, cita: c.fecha }] }; }
    else { const nf = $('#r-f').value, nh = $('#r-h').value;
      if (sel === 'reprogramada' && !nf) { err.textContent = 'Pon el nuevo día de la cita.'; return; }
      if (c.resultado !== 'noasistio') hist.push({ fecha: hoyISO(), resultado: sel, cita: c.fecha });
      cita = nf ? { ...c, fecha: nf, hora: nh || c.hora, resultado: '', enviado: '', acuerdos: '', hist } : { ...c, resultado: sel, hist }; }
    try { await updateDoc(doc(db, 'buzon', token, 'inc', i.id), { cita, actualizado: new Date().toISOString() }); aviso('Guardado.'); vistaAct = 'mios'; misReportes(); }
    catch (x) { console.error(x); err.textContent = 'No se pudo guardar. Revisa tu conexión.'; }
  });
}

// ---------------------------------------------------------------- «Registrar lo que hice» del maestro
// Lo que hizo con el alumno o con la familia; le llega a la Subdirección y queda en el expediente con su nombre.
const ACC_DOC = ['Hablé con el alumno', 'Hablé con la familia', 'Cité a la familia', 'Acordamos un compromiso', 'Lo canalicé a orientación o a trabajo social', 'Ya mejoró', 'Sigue igual'];
// Corregir el texto de un reporte o aviso ya enviado. No se borra lo anterior: queda en «editado»
// como evidencia, y la Subdirección ve que se corrigió y puede consultar el texto original.
function notaEd(i) {
  const E = i.editado || []; if (!E.length) return '';
  const u = E[E.length - 1];
  return `<small style="display:block;color:#6A5C4C">✏️ Corregiste el texto el ${fLarga(fLoc(u.t))}${E.length > 1 ? ` (${E.length} correcciones)` : ''}. La Subdirección conserva el texto original.</small>`;
}
function formCorregir(i, b) {
  const box = document.getElementById('me-' + i.id); if (!box) return;
  const av = i.clase === 'aviso';
  box.hidden = false; b.hidden = true;
  const ya = i.avisoFam || (i.cita && i.cita.enviado);
  box.innerHTML = `${ya ? `<p class="ayuda" style="background:#FBF3E4;padding:.5rem .7rem;border-radius:10px">⚠️ La escuela ya le envió a la familia el mensaje con el texto anterior. Tu corrección le llega a la Subdirección, que decide si le manda la aclaración a la familia.</p>` : ''}
    <div class="campo"><label>${av ? 'Lo que pasó' : 'Lo que pasó (corrígelo o complétalo)'}</label><textarea data-t rows="5" maxlength="2000">${esc(av ? i.que || '' : i.hechos || '')}</textarea></div>
    ${av ? `<div class="campo"><label>Lo que se hizo</label><textarea data-h rows="3" maxlength="1000">${esc(i.hizo || '')}</textarea></div>` : ''}
    <p class="error" data-e role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro chico" data-ok>Guardar corrección</button><button type="button" class="btn linea chico" data-x>Cancelar</button></div>`;
  const ta = box.querySelector('[data-t]'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  box.querySelector('[data-x]').addEventListener('click', () => { box.hidden = true; box.innerHTML = ''; b.hidden = false; });
  box.querySelector('[data-ok]').addEventListener('click', async ev => {
    const err = box.querySelector('[data-e]'); err.textContent = '';
    const t = ta.value.trim(), h = av ? box.querySelector('[data-h]').value.trim() : '';
    const antesT = av ? (i.que || '') : (i.hechos || ''), antesH = av ? (i.hizo || '') : '';
    if (t.length < 10) { err.textContent = 'Escribe lo que pasó (al menos una frase).'; return; }
    if (t === antesT.trim() && h === antesH.trim()) { err.textContent = 'No cambiaste nada.'; return; }
    if (!confirm('¿Seguro que quieres corregir el texto?\n\nEl texto nuevo reemplaza al anterior. La Subdirección verá que lo corregiste y conservará el texto original.')) return;
    ev.target.disabled = true; ev.target.textContent = 'Guardando…';
    const ahora = new Date().toISOString();
    const reg = { t: ahora, antes: antesT, ...(av ? { antesHizo: antesH } : {}) };
    const upd = { ...(av ? { que: t, hizo: h } : { hechos: t }), editado: [...(i.editado || []), reg], actualizado: ahora };
    try { await updateDoc(doc(db, 'buzon', token, 'inc', i.id), upd); aviso('Listo: el texto quedó corregido.'); misReportes(); }
    catch (e) { console.error(e); ev.target.disabled = false; ev.target.textContent = 'Guardar corrección';
      err.textContent = /permission/i.test(e.code || e.message || '') ? 'Todavía no está activado corregir reportes. Avísale a la Subdirección.' : 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.'; }
  });
}

function formHice(i, b, alGuardar) {
  const box = document.getElementById('mh-' + i.id); box.hidden = false; b.hidden = true;
  box.innerHTML = `<fieldset class="rp-preg"><legend>¿Qué hizo?</legend><div class="rp-conductas">${ACC_DOC.map(a => `<label class="check"><input type="checkbox" data-a="${esc(a)}"> ${esc(a)}</label>`).join('')}</div></fieldset>
    <div class="rp-nums"><div class="campo"><label>Fecha</label><input type="date" data-f value="${hoyISO()}"></div></div>
    <div class="campo"><label>Acuerdos o nota breve</label><textarea data-n rows="3" maxlength="800"></textarea><p class="rp-ej">💡 Ejemplo: La mamá vino el martes; acordamos que revise la libreta cada viernes y que el alumno se siente adelante. Lo reviso en dos semanas.</p></div>
    <label class="check"><input type="checkbox" data-r> El caso ya quedó resuelto</label>
    <p class="error" data-e role="alert"></p><div class="fila-btn"><button type="button" class="btn oro chico" data-ok>Guardar y enviar a la Subdirección</button><button type="button" class="btn linea chico" data-x>Cancelar</button></div>`;
  box.querySelector('[data-x]').addEventListener('click', () => { box.hidden = true; b.hidden = false; });
  box.querySelector('[data-ok]').addEventListener('click', async ev => {
    const acc = [...box.querySelectorAll('[data-a]:checked')].map(x => x.dataset.a), nota = box.querySelector('[data-n]').value.trim(), fecha = box.querySelector('[data-f]').value || hoyISO();
    if (!acc.length && nota.length < 5) { box.querySelector('[data-e]').textContent = 'Marque qué hizo o escriba una nota.'; return; }
    ev.target.disabled = true; ev.target.textContent = 'Guardando…';
    const x = { token, inc: i.id, alumno: i.alumno, acciones: acc, nota, fecha, creado: new Date().toISOString(), rol: 'docente', asig: i.asignatura || '', resuelto: box.querySelector('[data-r]').checked };
    try { await addDoc(collection(db, 'buzon', token, 'seg'), x); aviso('Guardado: le llegó a la Subdirección.'); alGuardar(); }
    catch (e) { console.error(e); ev.target.disabled = false; ev.target.textContent = 'Guardar y enviar a la Subdirección'; box.querySelector('[data-e]').textContent = 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.'; }
  });
}

// ---------------------------------------------------------------- Tutor de grupo
// Los reportes de todo su grupo (de cualquier maestro, con todo el detalle), lo que hizo la escuela,
// «Registrar lo que hice» y los concentrados que le manda la Subdirección, con «Enterado».
const ACC_TUT = ['Platiqué con el alumno', 'Hablé con la familia', 'Lo canalicé a orientación o a trabajo social', 'Acordamos un compromiso'];
let GR = null, filtroConc = null;
// Resumen semanal de tareas y material: la Subdirección lo prepara con lo que reportaron todos los maestros; el tutor
// lo manda a cada familia por WhatsApp (el teléfono viene del directorio de la escuela y no se muestra).
function cajaSemanal() {
  const L = GR.SEM || []; if (!L.length) return '';
  const pend = L.filter(x => !x.enviado).length, vie = new Date().getDay() === 5;
  return `<div class="tarjeta" style="border-left:5px solid #D9A441"><h3 style="margin-top:0">📋 Resumen semanal de tareas y material</h3>
    <p class="ayuda">Semana del ${fLarga(L[0].desde)} al ${fLarga(L[0].hasta)}. Junta lo que reportaron todos los maestros. ${vie ? '<b>Hoy es viernes: envíale a cada familia su resumen.</b>' : 'Se envía el <b>viernes</b>; hasta entonces se va actualizando.'} Toca «Enviar», manda el mensaje en WhatsApp y regresa: queda marcado.</p>
    <p><b>${L.length}</b> alumno${L.length === 1 ? '' : 's'} · <b>${pend}</b> por enviar</p>
    ${L.map(x => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center" id="sem-${esc(x.id)}">
      <span><b>${esc(x.alumno)}</b> <small>· ${x.n} falta${x.n === 1 ? '' : 's'}${x.alerta ? ' · <b style="color:#B3261E">⚠ 3 o más: dale seguimiento</b>' : ''}${x.tel ? '' : ' · sin teléfono en el directorio'}</small>
        <br><small>${esc(x.detalle || '')}</small>${x.enviado ? `<br><small style="color:#2E7D4F">✓ Enviado el ${fLarga(fLoc(x.enviado))}</small>` : ''}</span>
      <span class="fila-btn" style="margin:0"><button type="button" class="btn ${x.enviado ? 'linea' : 'oro'} chico" data-sem="${esc(x.id)}">${x.enviado ? 'Reenviar' : '📲 Enviar'}</button></span></div>`).join('')}</div>`;
}
function ligarSemanal() {
  vista.querySelectorAll('[data-sem]').forEach(b => b.addEventListener('click', async () => {
    const x = GR.SEM.find(z => z.id === b.dataset.sem); if (!x) return;
    const tel = String(x.tel || '').replace(/\D/g, '').slice(-10);
    open(tel.length === 10 ? `https://wa.me/52${tel}?text=${encodeURIComponent(x.texto)}` : `https://wa.me/?text=${encodeURIComponent(x.texto)}`, '_blank', 'noopener');
    if (x.enviado) return;
    try { const t = new Date().toISOString(); await updateDoc(x.ref, { enviado: t }); x.enviado = t; miGrupo(false);
      setTimeout(() => { const sig = GR.SEM.find(z => !z.enviado); if (sig) document.getElementById('sem-' + sig.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 200); }
    catch (e) { console.error(e); aviso('Se abrió WhatsApp, pero no se pudo marcar como enviado. Revisa tu conexión.', true); }
  }));
}
async function miGrupo(recargar = true) {
  if (recargar || !GR) {
    vista.innerHTML = `${cab()}<div class="tarjeta"><p class="cargando">Cargando los reportes de tu grupo…</p></div>`; ligarCab();
    try {
      const [a, b, c] = await Promise.all([getDocs(collection(db, 'buzon', token, 'grupo')), getDocs(collection(db, 'buzon', token, 'conc')), getDocs(collection(db, 'buzon', token, 'seg'))]);
      GR = { L: a.docs.map(d => ({ ...d.data(), id: d.id })), C: b.docs.map(d => ({ ref: d.ref, ...d.data() })).sort((x, y) => (y.creado || '').localeCompare(x.creado || '')), S: c.docs.map(d => d.data()), SEM: [] };
      try { GR.SEM = (await getDocs(collection(db, 'buzon', token, 'sem'))).docs.map(d => ({ ref: d.ref, id: d.id, ...d.data() })).sort((x, y) => (y.n || 0) - (x.n || 0) || (x.alumno || '').localeCompare(y.alumno || '', 'es')); } catch (e) { console.warn('resumen semanal', e); }
    } catch (e) { console.error(e); vista.innerHTML = `${cab()}<div class="tarjeta"><h2>Mi grupo</h2><p>${e.code === 'permission-denied' ? 'La Subdirección está terminando de activar esta sección. Intenta más tarde.' : 'No se pudieron cargar los reportes. Revisa tu conexión.'}</p></div>`; ligarCab(); return; }
  }
  const g = B.tutorDe, S = new Set(filtroConc ? filtroConc.ids || [] : []);
  const L = GR.L.filter(i => !filtroConc || S.has(i.id)), porAl = {};
  L.forEach(i => (porAl[i.curp || i.alumno] ||= []).push(i));
  const al = Object.values(porAl).map(I => I.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))).sort((a, b) => b.length - a.length || a[0].alumno.localeCompare(b[0].alumno, 'es'));
  const pend = GR.L.filter(i => i.estado === 'pendiente').length, fh = iso => `${fLarga(fLoc(iso))}`;
  const anot = a => `${a.fecha ? fLarga(a.fecha) + ': ' : ''}${a.que || 'Atención'}${a.autor ? `. Escribió: ${a.autor}${a.rol ? `, ${a.rol}` : ''}` : a.quien ? ` (${a.quien})` : ''}`;
  const misPend = id => GR.S.filter(x => x.inc === id && !x.enterado);
  // «Enterado»: el tutor confirma que leyó el reporte; a la Subdirección le aparece como leído.
  const ent = i => i.tutorEnterado || GR.S.some(x => x.inc === i.id && x.enterado);
  const sinEnt = GR.L.filter(i => !ent(i) && i.estado !== 'atendido');
  vista.innerHTML = `${cab()}
  <div class="tarjeta"><h2>Mi grupo: ${g[0]}.° ${esc(g.slice(1))}</h2>
    <p class="ayuda">Como tutor ves todos los reportes de tu grupo, de cualquier maestro, con el detalle completo, y lo que ya hizo la escuela. Registra aquí lo que haces con cada alumno: le llega a la Subdirección.</p>
    <p><b>${GR.L.length}</b> reportes · <b>${pend}</b> pendientes · <b>${Object.keys(porAl).length}</b> alumno${Object.keys(porAl).length === 1 ? '' : 's'}${filtroConc ? ' (filtrado)' : ''}</p>
    ${sinEnt.length ? `<p style="background:#FBF3E4;padding:.5rem .7rem;border-radius:10px">👀 Tienes <b>${sinEnt.length}</b> reporte${sinEnt.length === 1 ? '' : 's'} sin marcar «Enterado». Léelos y toca «Enterado» en cada uno, o <button type="button" class="btn linea chico" id="gr-ent-todos">marca todos como enterado</button></p>` : ''}
    ${L.length ? `<div class="fila-btn"><button type="button" class="btn oro" id="gr-desc">⬇️ Descargar los reportes del grupo (${L.length})</button></div>${AYUDA_DESC}` : ''}</div>
  ${cajaSemanal()}
  ${GR.C.length ? `<div class="tarjeta"><h3 style="margin-top:0">Concentrados que te envió la Subdirección</h3>${GR.C.map((c, k) => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center">
      <span><b>Del ${fLarga(c.d)} al ${fLarga(c.h)}</b> <small>· ${c.n} reporte${c.n === 1 ? '' : 's'} · ${fh(c.creado)}</small><br><small>${c.enterado ? `✓ Marcaste «Enterado» el ${fh(c.enterado)}` : '⏳ Falta que marques «Enterado»'}</small></span>
      <span class="fila-btn" style="margin:0"><button type="button" class="btn linea chico" data-cver="${k}">${filtroConc === c ? 'Ver todos' : 'Ver sus reportes'}</button>${c.enterado ? '' : `<button type="button" class="btn oro chico" data-cent="${k}">Enterado</button>`}</span></div>`).join('')}</div>` : ''}
  <div class="tarjeta"><h3 style="margin-top:0">Reportes por alumno</h3>
    ${al.length ? al.map(I => `<details class="tg-al" ${I.some(i => i.estado === 'pendiente') ? 'open' : ''}><summary><b>${esc(I[0].alumno)}</b> · ${I.length} reporte${I.length === 1 ? '' : 's'}${I.some(i => i.gravedad === 'grave') ? ' · <b style="color:#B3261E">grave</b>' : ''}${I.some(i => i.estado === 'pendiente') ? ' · pendiente' : ''}</summary>
      ${I.map(i => `<div class="rep-fila" style="display:block">
        <div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap"><span><b>${fLarga(i.fecha)}</b>${i.hora ? ` · ${hora12(i.hora)}` : ''} <small>· ${esc((i.tipos || []).join(', ') || 'Reporte')}${i.gravedad ? ` · ${GRAV[i.gravedad] || i.gravedad}` : ''}</small></span><span class="envio ${i.estado === 'atendido' ? 'ok' : 'pend'}">${EST[i.estado] || 'Pendiente'}</span></div>
        ${i.confidencial ? '<p style="margin:.3rem 0;color:#7A2E2E"><b>🔒 Confidencial:</b> trátalo personalmente con la Subdirección; no lo compartas con otros maestros ni con otros alumnos.</p>' : ''}
        <p style="margin:.3rem 0">${esc(i.hechos)}</p>
        <small>Reportó: ${esc(i.reporta || '—')}${i.cargoReporta && i.cargoReporta !== 'Docente' ? ` (${esc(i.cargoReporta)})` : ''}${i.asignatura ? ` · ${esc(i.asignatura)}` : ''}</small>
        ${i.avisoFam ? `<br><small>📲 La escuela informó a la familia el ${fh(i.avisoFam)}.</small>` : ''}
        ${i.cita ? `<br><small>📅 Cita con la familia: ${fLarga(i.cita.fecha)}, ${hora12(i.cita.hora)}${i.cita.enviado ? ' · citatorio enviado' : ' · falta citatorio'}${i.cita.resultado ? ` · ${RES[i.cita.resultado] || ''}${i.cita.acuerdos ? `: ${esc(i.cita.acuerdos)}` : ''}` : ''}</small>` : ''}
        ${(i.anots || []).length ? `<div class="tg-seg"><b>Seguimiento:</b><br>${i.anots.map(a => '• ' + esc(anot(a))).join('<br>')}</div>` : ''}
        ${misPend(i.id).map(x => `<div class="tg-seg tg-mio">• ${fLarga(x.fecha)}: ${esc([...(x.acciones || []), x.nota].filter(Boolean).join('. '))} <small>(tú · enviado a la Subdirección)</small></div>`).join('')}
        <div class="fila-btn" style="margin-top:.4rem">${ent(i) ? '<span style="color:#2E7D4F;font-weight:700;align-self:center">✓ Enterado</span>' : `<button type="button" class="btn oro chico" data-ent="${esc(i.id)}">✓ Enterado</button>`}<button type="button" class="btn ${ent(i) ? 'oro' : 'linea'} chico" data-hice="${esc(i.id)}">Registrar lo que hice</button><button type="button" class="btn linea chico" data-gdesc="${esc(i.curp || i.alumno)}">⬇️ Descargar sus reportes</button></div>
        <div class="tg-form" id="tg-${esc(i.id)}" hidden></div></div>`).join('')}</details>`).join('') : '<p class="ayuda">Tu grupo no tiene reportes por ahora.</p>'}</div>`;
  ligarCab(); ligarSemanal();
  const marcarEnt = async ids => { const t = new Date().toISOString();
    try { await Promise.all(ids.map(id => addDoc(collection(db, 'buzon', token, 'seg'), { token, inc: id, enterado: true, t, fecha: hoyISO(), rol: 'tutor', grupo: g })));
      ids.forEach(id => GR.S.push({ inc: id, enterado: true, t })); aviso(ids.length > 1 ? `Listo: ${ids.length} reportes marcados como enterado.` : 'Listo: marcado como enterado.'); miGrupo(false); }
    catch (e) { console.error(e); aviso('No se pudo guardar. Revisa tu conexión.', true); } };
  vista.querySelectorAll('[data-ent]').forEach(b => b.addEventListener('click', () => { b.disabled = true; marcarEnt([b.dataset.ent]); }));
  $('#gr-ent-todos')?.addEventListener('click', () => { if (confirm(`¿Marcar los ${sinEnt.length} reportes como enterado? Hazlo solo si ya los leíste.`)) marcarEnt(sinEnt.map(i => i.id)); });
  const ord = A => [...A].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  $('#gr-desc')?.addEventListener('click', () => imprimir(hojaReportes(ord(L), `Reportes de incidencias del grupo ${g[0]}.° «${g.slice(1)}»`)));
  vista.querySelectorAll('[data-gdesc]').forEach(b => b.addEventListener('click', () => { const I = ord(porAl[b.dataset.gdesc] || []); if (I.length) imprimir(hojaReportes(I, 'Reportes de incidencias del alumno', `${I[0].alumno} · ${I[0].grado}.° «${I[0].grupo}»`)); }));
  vista.querySelectorAll('[data-cver]').forEach(b => b.addEventListener('click', () => { const c = GR.C[+b.dataset.cver]; filtroConc = filtroConc === c ? null : c; miGrupo(false); }));
  vista.querySelectorAll('[data-cent]').forEach(b => b.addEventListener('click', async () => { const c = GR.C[+b.dataset.cent]; b.disabled = true;
    try { const t = new Date().toISOString(); await updateDoc(c.ref, { enterado: t }); c.enterado = t; aviso('Listo: quedó como enterado.'); miGrupo(false); }
    catch (e) { console.error(e); b.disabled = false; aviso('No se pudo guardar. Revisa tu conexión.', true); } }));
  vista.querySelectorAll('[data-hice]').forEach(b => b.addEventListener('click', () => {
    const i = GR.L.find(z => z.id === b.dataset.hice), box = document.getElementById('tg-' + i.id);
    box.hidden = false; b.hidden = true;
    box.innerHTML = `<fieldset class="rp-preg"><legend>¿Qué hiciste?</legend><div class="rp-conductas">${ACC_TUT.map(a => `<label class="check"><input type="checkbox" data-a="${esc(a)}"> ${esc(a)}</label>`).join('')}</div></fieldset>
      <div class="rp-nums"><div class="campo"><label>Fecha</label><input type="date" data-f value="${hoyISO()}"></div></div>
      <div class="campo"><label>Nota breve</label><textarea data-n rows="3" maxlength="800"></textarea><p class="rp-ej">💡 Ejemplo: Platiqué con él al final de la clase; se comprometió a guardar el celular en la mochila. Lo reviso el viernes.</p></div>
      <p class="error" data-e role="alert"></p><div class="fila-btn"><button type="button" class="btn oro chico" data-ok>Guardar</button><button type="button" class="btn linea chico" data-x>Cancelar</button></div>`;
    box.querySelector('[data-x]').addEventListener('click', () => { box.hidden = true; b.hidden = false; });
    box.querySelector('[data-ok]').addEventListener('click', async ev => {
      const acc = [...box.querySelectorAll('[data-a]:checked')].map(x => x.dataset.a), nota = box.querySelector('[data-n]').value.trim(), fecha = box.querySelector('[data-f]').value || hoyISO();
      if (!acc.length && nota.length < 5) { box.querySelector('[data-e]').textContent = 'Marca qué hiciste o escribe una nota.'; return; }
      ev.target.disabled = true; ev.target.textContent = 'Guardando…';
      const x = { token, inc: i.id, alumno: i.alumno, acciones: acc, nota, fecha, creado: new Date().toISOString(), rol: 'tutor', grupo: B.tutorDe || '' };
      try { await addDoc(collection(db, 'buzon', token, 'seg'), x); GR.S.push(x); aviso('Guardado: le llegó a la Subdirección.'); miGrupo(false); }
      catch (e) { console.error(e); ev.target.disabled = false; ev.target.textContent = 'Guardar'; box.querySelector('[data-e]').textContent = 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.'; }
    });
  }));
}

iniciar();
