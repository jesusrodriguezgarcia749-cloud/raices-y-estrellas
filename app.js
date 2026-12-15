/* Raíces y Estrellas · Plataforma docente · Entrega 3 (+ reporte de cumplimiento): acceso, panel directivo, calificación, tablero y reportes PDF */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, onSnapshot, serverTimestamp, addDoc, query, where, collectionGroup, Timestamp, increment, orderBy, limit } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const firebaseConfig = {
  apiKey: "AIzaSyB0IzYArTNquMl5-zphxdW9G4wcYmPgekA",
  authDomain: "raices-y-estrellas-est17.firebaseapp.com",
  projectId: "raices-y-estrellas-est17",
  storageBucket: "raices-y-estrellas-est17.firebasestorage.app",
  messagingSenderId: "666765040335",
  appId: "1:666765040335:web:a5bae72abc2dbd1b7035ba"
};
const CUENTAS = { directivo: 'directivos@est17.mx', maestro: 'maestros@est17.mx' };
const INICIO_CICLO = SEMANAS[0].inicio;

window.__rye_modulo = true;
// Lo que se compartió desde WhatsApp («Compartir» y luego «Raíces y Estrellas») llega en la dirección; se guarda para después de entrar.
(() => { const q = new URLSearchParams(location.search), t = [q.get('titulo'), q.get('texto'), q.get('enlace')].filter(Boolean).join('\n').trim();
  if (t) { try { sessionStorage.setItem('rye_compartido', t); } catch { /* */ } history.replaceState(null, '', location.pathname); } })();
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

/* ---------- Utilidades ---------- */
const $ = s => document.querySelector(s);
const vista = $('#vista');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const LISTA_GRUPOS = Object.entries(GRUPOS).flatMap(([g, ls]) => ls.map(l => ({ grado: +g, grupo: l, id: g + l })));
const ASIGNATURAS = [...new Set(LECTURAS.map(l => l.asignatura))].sort((a, b) => a.localeCompare(b, 'es'));
const NOM_GRADO = { 1: '1.er grado', 2: '2.º grado', 3: '3.er grado' };
const CURP_RE = /^[A-Z]{4}\d{6}[HMX][A-Z]{5}[A-Z0-9]\d$/;
const normal = t => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const limpiarNombre = t => String(t ?? '').replace(/\s+/g, ' ').trim();
const nombreCompleto = a => [a.paterno, a.materno, a.nombres].filter(Boolean).join(' ');
const ordenAlumno = (a, b) => (a.lista || 999) - (b.lista || 999) || nombreCompleto(a).localeCompare(nombreCompleto(b), 'es');

function aviso(texto, mal = false) {
  const el = $('#aviso'); el.textContent = texto; el.classList.toggle('mal', mal); el.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.hidden = true; }, 3800);
}
// Si en la ventana se escribió algo y se cierra con la X, tocando afuera o con Escape, pregunta antes de perderlo.
let modalSucio = false;
function abrirModal(titulo, html) {
  $('#modal-tit').textContent = titulo; $('#modal-cuerpo').innerHTML = html; $('#modal').hidden = false; modalSucio = false;
  const primero = $('#modal-cuerpo').querySelector('input,select,button'); if (primero) primero.focus();
}
function cerrarModal() { $('#modal').hidden = true; $('#modal-cuerpo').innerHTML = ''; modalSucio = false; }
const cerrarModalUsuario = () => { if (modalSucio && !confirm('Tienes cambios sin guardar en esta ventana. ¿Cerrarla sin guardar?')) return; cerrarModal(); };
$('#modal-cuerpo').addEventListener('input', e => { const t = e.target; if (t.matches('textarea, input:not([type=search]):not([type=checkbox]):not([type=radio]):not([type=date])') && !t.closest('[data-sin-aviso]')) modalSucio = true; });
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.classList.contains('modal-cerrar')) cerrarModalUsuario(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) cerrarModalUsuario(); });
function descargar(nombre, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}
async function bitacora(accion, detalle) {
  try { await addDoc(collection(db, 'bitacora'), { accion, detalle, quien: estado.nombre || estado.rol, fecha: serverTimestamp() }); } catch (e) { /* no detiene el trabajo */ }
}
function actualizarRed() { $('#red').hidden = navigator.onLine; }
addEventListener('online', actualizarRed); addEventListener('offline', actualizarRed); actualizarRed();

/* ---------- Estado ---------- */
const estado = { rol: null, nombre: null, alumnos: [], maestros: [], claves: 0, clavesMap: {}, seg: {}, califs: {}, aplic: {}, pestana: 'tablero', config: {}, grupoSel: '1G', verBajas: false, filtro: '', subs: [] };

/* ---------- Memoria en el teléfono y sincronización por cambios ----------
   Cada colección se guarda en el teléfono (IndexedDB). Al abrir, se muestra lo guardado al instante
   y a Firebase solo se le piden los documentos que cambiaron desde la última vez. */
const idb = (() => {
  let p; const abrir = () => p || (p = new Promise((ok, mal) => { const r = indexedDB.open('raices-y-estrellas', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); }));
  const op = (modo, f) => abrir().then(d => new Promise((ok, mal) => { const t = d.transaction('kv', modo), q = f(t.objectStore('kv')); t.oncomplete = () => ok(q && q.result); t.onerror = () => mal(t.error); }));
  return { get: k => op('readonly', st => st.get(k)).catch(() => null), set: (k, v) => op('readwrite', st => st.put(v, k)).catch(e => console.warn(e)), limpiar: () => op('readwrite', st => st.clear()).catch(() => {}) };
})();
const msDe = t => !t ? 0 : typeof t.toMillis === 'function' ? t.toMillis() : t.seconds ? t.seconds * 1000 : 0;
const MARGEN = 5 * 60 * 1000; // se vuelve a pedir un poco antes de la última marca, por seguridad
const mem = {}, tGuardar = {};
function guardarLocal(col) { clearTimeout(tGuardar[col]); tGuardar[col] = setTimeout(() => idb.set('col:' + col, mem[col]), 1200); }
const SYNC = [
  { col: 'alumnos', campo: 'actualizado', inicial: () => collection(db, 'alumnos'), aplicar: m => { estado.alumnos = Object.values(m); } },
  { col: 'maestros', campo: 'actualizado', inicial: () => collection(db, 'maestros'), aplicar: m => { estado.maestros = Object.entries(m).map(([id, d]) => ({ id, ...d })); } },
  { col: 'calificaciones', campo: 'fecha', inicial: () => query(collection(db, 'calificaciones'), where('ciclo', '==', CICLO)), aplicar: m => { estado.califs = m; } },
  { col: 'aplicaciones', campo: 'fecha', inicial: () => collection(db, 'aplicaciones'), aplicar: m => { estado.aplic = m; } },
  { col: 'claves', campo: null, inicial: () => collection(db, 'claves'), aplicar: m => { estado.clavesMap = m; estado.claves = Object.keys(m).length; } },
  { col: 'seguimiento', campo: 'actualizado', inicial: () => collection(db, 'seguimiento'), aplicar: m => { estado.seg = m; } },
];
let subsDatos = [], versionActual = null;

async function iniciarSync() {
  estado.subs.forEach(f => f()); estado.subs = [];
  await Promise.all(SYNC.map(async s => { mem[s.col] = (await idb.get('col:' + s.col)) || { docs: {}, marca: 0, completo: false }; s.aplicar(mem[s.col].docs); }));
  refrescar();
  versionActual = null;
  estado.subs.push(onSnapshot(doc(db, 'config', 'escuela'), d => {
    estado.config = d.exists() ? d.data() : {};
    const v = estado.config.version || 0, guardada = +(localStorage.getItem('rye_version') || 0);
    if (versionActual === null) { versionActual = v; arrancarDatos(v !== guardada); }
    else if (v !== versionActual) { versionActual = v; arrancarDatos(true); } // la dirección borró algo: rehacer memoria
  }, errorDatos));
  estado.subs.push(() => { subsDatos.forEach(f => f()); subsDatos = []; });
}
async function arrancarDatos(completo) {
  subsDatos.forEach(f => f()); subsDatos = []; estado.sincronizando = true; refrescar();
  try {
    for (const s of SYNC) {
      const m = mem[s.col];
      if (completo || !m.completo || !s.campo) {
        if (!s.campo && m.completo && !completo) { /* claves: ya guardadas */ }
        else {
          const snap = await getDocs(s.inicial()); m.docs = {}; m.marca = 0;
          snap.docs.forEach(d => { const x = d.data(); m.docs[d.id] = x; if (s.campo) m.marca = Math.max(m.marca, msDe(x[s.campo])); });
          m.completo = true; s.aplicar(m.docs); guardarLocal(s.col);
        }
      }
      if (!s.campo) continue;
      subsDatos.push(onSnapshot(query(collection(db, s.col), where(s.campo, '>', Timestamp.fromMillis(Math.max(0, m.marca - MARGEN)))), snap => {
        let cambio = false;
        snap.docChanges().forEach(ch => {
          if (ch.type === 'removed') return;
          const x = ch.doc.data(); if (s.col === 'calificaciones' && x.ciclo !== CICLO) return;
          m.docs[ch.doc.id] = x; cambio = true; m.marca = Math.max(m.marca, msDe(x[s.campo]));
        });
        if (cambio) { s.aplicar(m.docs); guardarLocal(s.col); refrescar(); }
      }, errorDatos));
    }
    localStorage.setItem('rye_version', String(versionActual || 0));
    estado.sincronizado = new Date();
  } catch (e) { console.error(e); aviso('No se pudieron actualizar los datos. Se muestra lo guardado en este teléfono.', true); }
  estado.sincronizando = false; refrescar();
}
async function recargarTodo() { for (const s of SYNC) mem[s.col].completo = false; await arrancarDatos(true); aviso('Datos actualizados por completo.'); }
// Avisar a todos los teléfonos que rehagan su memoria (después de borrar algo).
async function avisarBorrado() { try { await setDoc(doc(db, 'config', 'escuela'), { version: increment(1) }, { merge: true }); } catch (e) { console.warn(e); } }
function errorDatos(e) { console.error(e); aviso('No se pudieron leer los datos. Revisa que las reglas de seguridad estén publicadas.', true); }
let refrescar = () => {};

/* ---------- Acceso ---------- */
onAuthStateChanged(auth, usuario => {
  if (!usuario) { estado.subs.forEach(f => f()); estado.subs = []; soltarReporte(); repA.lista = null; repA.plantilla = null; pantallaAcceso(); return; }
  estado.rol = usuario.email === CUENTAS.directivo ? 'directivo' : usuario.email === CUENTAS.maestro ? 'maestro' : null;
  if (!estado.rol) { signOut(auth); return; }
  $('#cab-usuario').hidden = false;
  iniciarSync();
  if (estado.rol === 'directivo') { estado.nombre = 'Directivo'; $('#cab-nombre').textContent = 'Panel directivo'; refrescar = panelDirectivo; panelDirectivo(); setTimeout(revisarCompartido, 400); }
  else { estado.nombre = localStorage.getItem('rye_docente'); refrescar = pantallaDocente; pantallaDocente(); }
});
$('#btn-salir').addEventListener('click', async () => {
  if (!confirm('¿Cerrar sesión? Se borrarán de este teléfono los datos guardados de los alumnos.')) return;
  localStorage.removeItem('rye_docente'); localStorage.removeItem('rye_version'); await idb.limpiar(); await signOut(auth);
});

function pantallaAcceso() {
  $('#cab-usuario').hidden = true; refrescar = () => {};
  let rol = 'maestro';
  vista.innerHTML = `
  <section class="acceso"><div class="acceso-caja">
    <h1>Plataforma docente</h1>
    <p>Calificación y seguimiento de la estrategia de comprensión lectora.</p>
    <div class="roles" role="group" aria-label="Tipo de acceso">
      <button type="button" class="rol" data-rol="maestro" aria-pressed="true"><strong>Soy docente</strong><span>Para calificar y consultar a los alumnos.</span></button>
      <button type="button" class="rol" data-rol="directivo" aria-pressed="false"><strong>Soy directivo</strong><span>Para administrar alumnos, maestros y reportes.</span></button>
    </div>
    <form id="f-acceso" novalidate>
      <div class="campo"><label for="clave">Contraseña</label><input id="clave" type="password" autocomplete="current-password" required></div>
      <p id="acceso-error" class="error" role="alert"></p>
      <button class="btn oro" style="width:100%" type="submit">Entrar</button>
    </form>
  </div></section>`;
  vista.querySelectorAll('.rol').forEach(b => b.addEventListener('click', () => {
    rol = b.dataset.rol; vista.querySelectorAll('.rol').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#clave').focus();
  }));
  $('#f-acceso').addEventListener('submit', async e => {
    e.preventDefault(); const err = $('#acceso-error'); err.textContent = '';
    const clave = $('#clave').value; if (!clave) { err.textContent = 'Escribe la contraseña.'; return; }
    const btn = e.submitter; btn.disabled = true; btn.textContent = 'Entrando…';
    try { await signInWithEmailAndPassword(auth, CUENTAS[rol], clave); }
    catch (x) {
      err.textContent = x.code === 'auth/network-request-failed' ? 'No hay conexión a internet. Intenta de nuevo con señal.' : 'La contraseña no es correcta para este tipo de acceso.';
      btn.disabled = false; btn.textContent = 'Entrar';
    }
  });
}

/* ---------- Semanas y utilidades de calificación ---------- */
const fISO = iso => { const p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const rangoSem = s => { const a = fISO(s.inicio), b = fISO(s.fin); return a.getMonth() === b.getMonth() ? `${a.getDate()} al ${b.getDate()} de ${MESES[b.getMonth()]}` : `${a.getDate()} de ${MESES[a.getMonth()]} al ${b.getDate()} de ${MESES[b.getMonth()]}`; };
function semanaVigente() {
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  let actual = null, ultima = 0;
  SEMANAS.forEach(s => { const desde = fISO(s.inicio); desde.setDate(desde.getDate() - 2); if (hoy >= desde) ultima = s.sem; if (hoy >= desde && hoy <= fISO(s.fin)) actual = s; });
  return { actual, ultima }; // ultima: la semana más reciente que ya comenzó
}
// Para estadísticas: solo semanas que ya empezaron (lunes), sin la vista previa del sábado.
const pctPart = st => st.participacion == null ? '—' : Math.round(st.participacion * 100) + '%';
const txtAplic = st => st.apl.total ? `${st.apl.aplicadas} de ${st.apl.total}` : '—';
function porRecuperarHTML(pend) {
  if (!pend.length) return '<p class="vacio">Todas las lecturas transcurridas ya se aplicaron. ¡Al corriente!</p>';
  const porLec = {}; pend.forEach(p => { (porLec[p.lec.id] ||= { lec: p.lec, grupos: [] }).grupos.push(`${p.grado}.° ${p.grupo}`); });
  return `<div class="recuperar">${Object.values(porLec).sort((a, b) => a.lec.grado - b.lec.grado || a.lec.semana - b.lec.semana).map(x => `<div class="rec">
    <p class="lec-tit"><span class="etq g${x.lec.grado}">${x.lec.grado}.° grado</span> Semana ${x.lec.semana}: ${esc(x.lec.titulo)}</p>
    <p class="ayuda">Califica ${esc(x.lec.asignatura)}. Falta en: ${x.grupos.join(', ')}</p></div>`).join('')}</div>`;
}
function semanaTranscurrida() { const hoy = new Date(); hoy.setHours(0, 0, 0, 0); let u = 0; SEMANAS.forEach(s => { if (hoy >= fISO(s.inicio)) u = s.sem; }); return u; }
const omitidas = () => new Set(estado.config?.omitidas || []);
// Índice de lecturas aplicadas por grupo: hay al menos una captura (calificación, falta o no entregó) o un registro de aplicación.
function indiceAplicadas() {
  const idx = new Set();
  for (const c of Object.values(estado.califs || {})) if (hecho(c) && c.grado && c.grupo) idx.add(`${c.lectura}_${c.grado}${c.grupo}`);
  for (const k of Object.keys(estado.aplic || {})) idx.add(k);
  return idx;
}
// Avance del calendario por grupos: lecturas ya transcurridas (no omitidas) y cuáles faltan por aplicar.
function avanceAplicacion(grupos, semanas, idx = indiceAplicadas()) {
  const tope = semanaTranscurrida(), om = omitidas(); let total = 0, aplicadas = 0; const pendientes = [];
  grupos.forEach(x => LECTURAS.filter(l => l.grado === x.grado && l.semana <= tope && (!semanas || semanas.has(l.semana)) && !om.has(l.id)).forEach(l => {
    if (!estado.alumnos.some(a => a.estado === 'activo' && a.grado === x.grado && a.grupo === x.grupo)) return;
    total++; if (idx.has(`${l.id}_${x.grado}${x.grupo}`)) aplicadas++; else pendientes.push({ lec: l, grado: x.grado, grupo: x.grupo });
  }));
  return { total, aplicadas, pendientes };
}
// Maestros responsables de una asignatura en un grupo (si el maestro no tiene grupos marcados, cubre todo el grado).
function maestrosDe(asig, g, gr) {
  return estado.maestros.filter(m => m.activo !== false && (m.asignaturas || []).includes(asig) && (m.grados || []).includes(g) && (!(m.grupos || []).length || m.grupos.includes(`${g}${gr}`))).map(m => m.nombre).sort((a, b) => a.localeCompare(b, 'es'));
}
const nombresO = (lista, porDefecto) => lista.length ? lista.join(', ') : porDefecto;
// Estado de una lectura en un grupo: completo, en proceso, sin iniciar, próxima u omitida.
function estadoGrupo(lec, g, gr, idx = indiceAplicadas(), om = omitidas()) {
  const al = alumnosDe(lec, g, gr), hechos = al.filter(a => califDe(a.curp, lec.id));
  const calificaron = [...new Set(hechos.map(a => califDe(a.curp, lec.id).docente).filter(Boolean))];
  const ap = estado.aplic?.[idAplic(lec.id, g, gr)];
  const base = { total: al.length, hechos: hechos.length, calificaron, aplicoIC: !!ap, faltasIC: ap?.faltas?.length || 0, aplico: ap?.docente || '' };
  if (om.has(lec.id)) return { ...base, clave: 'omitida', texto: 'Omitida' };
  if (lec.semana > semanaTranscurrida() && !hechos.length && !idx.has(`${lec.id}_${g}${gr}`)) return { ...base, clave: 'futura', texto: 'Próxima' };
  if (!al.length) return { ...base, clave: 'vacio', texto: 'Sin alumnos' };
  if (hechos.length >= al.length) return { ...base, clave: 'completo', texto: 'Completo' };
  if (hechos.length || idx.has(`${lec.id}_${g}${gr}`)) return { ...base, clave: 'proceso', texto: `En proceso` };
  return { ...base, clave: 'pendiente', texto: 'Sin iniciar' };
}
// Lecturas de un grupo en el periodo: título y estado. Compacto: solo pendientes si son muchas.
function lecturasGrupoHTML(g, gr, semanas, compacto) {
  const idx = indiceAplicadas(), om = omitidas(), tope = Math.max(semanaVigente().ultima, 1);
  const lecs = LECTURAS.filter(l => l.grado === g && semanas.has(l.semana) && l.semana <= tope).sort((a, b) => a.semana - b.semana);
  if (!lecs.length) return '';
  const filas = lecs.map(l => ({ l, e: estadoGrupo(l, g, gr, idx, om) }));
  const linea = ({ l, e }) => `<li class="lg ${e.clave}"><span class="lg-t">📖 ${esc(l.titulo)} <em>sem. ${l.semana}</em></span><span class="chip-est ${e.clave}">${CHIP[e.clave]} ${e.texto}${e.total && !['futura', 'omitida'].includes(e.clave) ? ` <span>${e.hechos}/${e.total}</span>` : ''}</span></li>`;
  if (compacto && filas.length > 2) {
    const pend = filas.filter(f => ['pendiente', 'proceso'].includes(f.e.clave)).reverse(); // las más recientes primero
    return `<ul class="lec-grupo">${pend.slice(0, 3).map(linea).join('')}${pend.length > 3 ? `<li class="ayuda">y ${pend.length - 3} lecturas anteriores pendientes</li>` : ''}${!pend.length ? '<li class="ayuda">✅ Todas las lecturas del periodo con avance completo</li>' : ''}</ul>`;
  }
  return `<ul class="lec-grupo">${filas.map(linea).join('')}</ul>`;
}
const CHIP = { completo: '✅', proceso: '🟡', pendiente: '⚪', futura: '·', omitida: '➖', vacio: '·' };
const CRIT = RUBRICA.criterios;
const NIVEL_CORTO = ['Requiere apoyo', 'En proceso', 'Satisfactorio', 'Sobresaliente'];
/* Guía rápida para calificar cada criterio: pregunta guía, qué significa cada nivel y un tip. */
const CENTRAL_G = { 1: '¿Qué animal es o cuál es la moraleja de la fábula?', 2: '¿Cuál es el mensaje de la leyenda?', 3: '¿Qué explica o enseña el mito?' };
const GUIA_RUB = {
  literal: { p: () => '¿Recupera los datos que <b>sí dice</b> el texto (quién, qué, dónde, cuándo, características)?',
    n: ['No identifica los datos del texto.', 'Solo algunos datos, o confunde otros.', 'La mayoría de los datos, con detalles menores omitidos.', 'Todos los datos, con precisión.'],
    tip: 'Normalmente se ve en la primera pregunta.' },
  inferencial: { p: () => '¿Deduce lo que el texto <b>no dice directamente</b> (causas, consecuencias, por qué, para qué)?',
    n: ['Se queda en lo que dice el texto o copia sin deducir.', 'Solo deduce relaciones simples.', 'Deduce la mayoría, con apoyo ocasional.', 'Deduce con claridad causas y consecuencias.'],
    tip: 'Se ve en las preguntas de «¿por qué…?» o «¿para qué…?».' },
  critico: { p: () => '¿Da una <b>opinión propia</b> y la justifica?',
    n: ['No opina, o lo que dice no tiene relación con el texto.', 'Opinión simple («está bien», «me gustó») sin explicar.', 'Opinión razonada, pero con argumentos breves.', 'Argumenta con razones claras y lo relaciona con su vida o contexto.'],
    tip: 'Se ve en las preguntas de «¿qué opinas…?» o «¿qué harías…?».' },
  central: { p: g => `${CENTRAL_G[g]} ¿Lo justifica con pistas del texto?`,
    n: ['No lo identifica.', 'Lo identifica solo con ayuda del docente.', 'Lo identifica con una justificación general.', 'Lo identifica y lo justifica con pistas precisas del texto.'],
    tip: 'No basta con acertar: fíjate en cómo lo justifica.' },
  escrita: { p: () => '¿Se entiende lo que quiso decir? ¿Respondió completo?',
    n: ['No responde o no se entiende.', 'Respuestas breves o poco claras.', 'Claras, pero incompletas en algún punto.', 'Claras, completas y ordenadas.'],
    tip: 'No es para revisar ortografía a detalle, sino si se entiende.' }
};
const guiaAbierta = id => { try { const v = localStorage.getItem('rye_guia_' + id); return v == null ? true : v === '1'; } catch (e) { return true; } };
const guiaGuardar = (id, v) => { try { localStorage.setItem('rye_guia_' + id, v ? '1' : '0'); } catch (e) { } };
function guiaCritHTML(c, g) {
  const x = GUIA_RUB[c.id]; if (!x) return '';
  return `<p class="crit-p">${x.p(g)}</p>
    <details class="guia-rub" data-guia="${c.id}" ${guiaAbierta(c.id) ? 'open' : ''}><summary>ⓘ ¿Cómo califico?</summary>
      <ul>${[4, 3, 2, 1].map(n => `<li><b class="gn n${n}">${n}</b> ${esc(x.n[n - 1])}</li>`).join('')}</ul>
      <p class="guia-tip">💡 ${esc(x.tip)}</p></details>`;
}
function colorDe(c) { return c == null ? 'gris' : c >= 8.5 ? 'verde' : c >= 7 ? 'amarillo' : c >= 6 ? 'azul' : 'rojo'; }
const NOMBRE_COLOR = { verde: 'Verde', amarillo: 'Amarillo', azul: 'Azul', rojo: 'Rojo', gris: 'Sin calificar' };
const lecturaPorId = id => LECTURAS.find(l => l.id === id);
const idCalif = (curp, lec) => `${curp}_${lec}`;
const idAplic = (lec, g, gr) => `${lec}_${g}${gr}`;
const TIPO1 = { 1: 'Fábula', 2: 'Leyenda', 3: 'Mito' };
const hecho = c => !!(c && c.estado && c.estado !== 'anulada');
const califDe = (curp, lec) => { const c = estado.califs[idCalif(curp, lec)]; return hecho(c) ? c : null; };

// Alumnos a quienes corresponde una lectura en un grupo: activos en ese grupo e inscritos antes de que terminara la semana.
function alumnosDe(lec, grado, grupo) {
  const s = SEMANAS[lec.semana - 1];
  return estado.alumnos.filter(a => a.estado === 'activo' && a.grado === grado && a.grupo === grupo && (!a.fechaAlta || a.fechaAlta <= s.fin)).sort(ordenAlumno);
}
function avance(lec, grado, grupo) {
  const al = alumnosDe(lec, grado, grupo);
  const hechos = al.filter(a => califDe(a.curp, lec.id)).length;
  return { total: al.length, hechos };
}

/* ---------- Docente ---------- */
const ui = { selApl: null, selCal: null, pantalla: 'inicio', lec: null, grado: null, grupo: null, idx: 0, abiertos: {} };

function miMaestro() { return estado.maestros.find(m => m.nombre === estado.nombre); }

function pantallaDocente() {
  const activos = estado.maestros.filter(m => m.activo !== false).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  if (!estado.nombre || (estado.maestros.length && !miMaestro())) {
    if (estado.nombre && estado.maestros.length && !miMaestro()) { localStorage.removeItem('rye_docente'); estado.nombre = null; }
    $('#cab-nombre').textContent = 'Docente';
    vista.innerHTML = `<div class="tarjeta"><h2>¿Quién eres?</h2><p class="ayuda">Toca tu nombre. Así queda registrado quién califica cada lectura. Solo se pide la primera vez en este teléfono.</p>
      <div class="lista-nombres">${activos.map(m => `<button type="button" data-n="${esc(m.nombre)}">${esc(m.nombre)}<span>${esc((m.asignaturas || []).join(', '))}</span></button>`).join('') || '<p class="vacio">Todavía no hay maestros registrados. Pide a la dirección que te dé de alta.</p>'}</div></div>`;
    vista.querySelectorAll('.lista-nombres button').forEach(b => b.addEventListener('click', () => { estado.nombre = b.dataset.n; localStorage.setItem('rye_docente', estado.nombre); ui.pantalla = 'inicio'; pantallaDocente(); }));
    return;
  }
  $('#cab-nombre').textContent = estado.nombre;
  const m = miMaestro(); if (!m) { vista.innerHTML = '<div class="cargando">Cargando…</div>'; return; }
  const { ultima } = semanaVigente();
  // Lecturas relevantes: las que califica y las que aplica, hasta la semana vigente.
  const idx0 = indiceAplicadas();
  const califica = LECTURAS.filter(l => (m.asignaturas || []).includes(l.asignatura) && (m.grados || []).includes(l.grado) && (l.semana <= Math.max(ultima, 1) || aplicadaEnMisGrupos(m, l, idx0)));
  const aplicaIC = (m.asignaturas || []).includes('Integración Curricular');
  const ids = new Set(califica.map(l => l.id));
  if (ui.lec) ids.add(ui.lec.id);
  if (aplicaIC) LECTURAS.filter(l => l.semana === Math.max(ultima, 1)).forEach(l => ids.add(l.id));
  if (ui.pantalla === 'calificar' && ui.lec) return pantallaCalificar();
  if (ui.pantalla === 'tablero') return tablero(vista, volverInicio);
  if (ui.pantalla === 'responsables') return vistaResponsables(vista, volverInicio);
  inicioDocente(m, califica, aplicaIC, ultima);
}

function tarjetaGrupo(lec, g, gr, accion) {
  const { total, hechos } = avance(lec, g, gr), pct = total ? Math.round(hechos / total * 100) : 0;
  return `<button type="button" class="t-grupo" data-accion="${accion}" data-lec="${lec.id}" data-g="${g}" data-gr="${gr}">
    <b>${g}.° ${gr}</b><span>${total ? `${hechos} de ${total} calificados` : 'Sin alumnos registrados'}</span><span class="progreso"><i style="width:${pct}%"></i></span></button>`;
}

const misGrupos = (m, g) => (m?.grupos || []).length ? GRUPOS[g].filter(gr => m.grupos.includes(`${g}${gr}`)) : GRUPOS[g];
// Avance por grado: la semana más alta que ya tiene captura o aplicación en algún grupo del grado.
// Avance de un grupo: la semana más alta ya aplicada o capturada en ese grupo.
function frenteGrupo(g, gr, idx = indiceAplicadas()) { let f = 0; LECTURAS.forEach(l => { if (l.grado === g && idx.has(`${l.id}_${g}${gr}`)) f = Math.max(f, l.semana); }); return f; }
// Lo que le toca a un grupo: la primera lectura no omitida y no aplicada después de su avance (o la de la semana del calendario si aún no empieza).
function siguienteGrupo(g, gr, semCal, idx = indiceAplicadas(), om = omitidas()) {
  const f = frenteGrupo(g, gr, idx), desde = f ? f + 1 : semCal;
  return LECTURAS.filter(l => l.grado === g && l.semana >= desde && !om.has(l.id) && !idx.has(`${l.id}_${g}${gr}`)).sort((a, b) => a.semana - b.semana)[0] || null;
}
// Lectura ya aplicada (o con capturas) en alguno de los grupos del maestro.
const aplicadaEnMisGrupos = (m, l, idx) => misGrupos(m, l.grado).some(gr => idx.has(`${l.id}_${l.grado}${gr}`));
function frente(g, idx = indiceAplicadas()) { let f = 0; LECTURAS.forEach(l => { if (l.grado === g && GRUPOS[g].some(gr => idx.has(`${l.id}_${g}${gr}`))) f = Math.max(f, l.semana); }); return f; }
// Resumen de una lectura en los grupos de un maestro.
function resumenLec(m, l, idx, om) {
  const es = misGrupos(m, l.grado).map(gr => estadoGrupo(l, l.grado, gr, idx, om)).filter(e => !['vacio'].includes(e.clave));
  const tot = es.reduce((n, e) => n + e.total, 0), hechos = es.reduce((n, e) => n + e.hechos, 0);
  const clave = om.has(l.id) ? 'omitida' : !es.length ? 'vacio' : es.every(e => e.clave === 'completo') ? 'completo' : hechos || es.some(e => e.clave === 'proceso') ? 'proceso' : 'pendiente';
  return { clave, tot, hechos, aplicada: es.length && es.every(e => e.aplicoIC || e.hechos), algunaAplicada: es.some(e => e.aplicoIC || e.hechos) };
}
const TXT_RES = { completo: 'completa ✅', proceso: 'en proceso', pendiente: 'sin iniciar', omitida: 'omitida', vacio: 'sin alumnos' };
// Estado de aplicación de una lectura en todos los grupos de su grado.
function aplicadaEscuela(l, idx = indiceAplicadas()) { const gs = GRUPOS[l.grado] || [], n = gs.filter(gr => idx.has(`${l.id}_${l.grado}${gr}`)).length; return !n ? 'sin aplicar' : n === gs.length ? 'ya aplicada' : 'aplicada en parte'; }
const optLec = (l, r, extra = '') => `${l.grado}.° grado · ${l.titulo}  (sem. ${l.semana}${extra ? ', ' + extra : ''})`;

function inicioDocente(m, califica, aplicaIC, ultima) {
  const sem = SEMANAS[Math.max(ultima, 1) - 1], om = omitidas(), idx = indiceAplicadas();
  let html = `<div class="saludo"><h1>Hola, ${esc(estado.nombre)}</h1>
    <p class="ayuda">Semana ${sem.sem} de 30, del ${rangoSem(sem)}.</p></div>${avisosHTML()}`;

  /* ----- Integración Curricular: ¿qué lectura vas a aplicar? ----- */
  if (aplicaIC) {
    const grados = (m.grados || []).slice().sort();
    // Lo que le toca a cada grupo del maestro; la sugerida de cada grado es la del grupo más atrasado, para que todos avancen en orden.
    const conAl = (g, gr) => estado.alumnos.some(a => a.estado === 'activo' && a.grado === g && a.grupo === gr);
    const toca = {}; grados.forEach(g => misGrupos(m, g).filter(gr => conAl(g, gr)).forEach(gr => { toca[`${g}${gr}`] = siguienteGrupo(g, gr, sem.sem, idx, om); }));
    const tope = g => Math.max(sem.sem, ...misGrupos(m, g).map(gr => (toca[`${g}${gr}`]?.semana || 0)));
    const lecsA = LECTURAS.filter(l => grados.includes(l.grado) && !om.has(l.id) && l.semana <= tope(l.grado)).sort((a, b) => a.grado - b.grado || a.semana - b.semana);
    const sugeridas = grados.map(g => misGrupos(m, g).map(gr => toca[`${g}${gr}`]).filter(Boolean).sort((a, b) => a.semana - b.semana)[0]).filter(Boolean);
    if (!ui.selApl || !lecsA.some(l => l.id === ui.selApl)) ui.selApl = (sugeridas[0] || lecsA[0])?.id;
    const la = lecturaPorId(ui.selApl);
    html += `<section class="tarjeta destacada"><h2>¿Qué lectura vas a aplicar?</h2>
      <p class="ayuda">Elige la lectura por su título. Están en orden; la marcada como <b>siguiente</b> es la que sigue según lo que ya se trabajó.</p>
      <select id="sel-apl" class="sel-grande" aria-label="Lectura a aplicar">${grados.map(g => `<optgroup label="${NOM_GRADO[g]}">${lecsA.filter(l => l.grado === g).map(l => { const r = resumenLec(m, l, idx, om);
        return `<option value="${l.id}" ${l.id === ui.selApl ? 'selected' : ''}>${esc(optLec(l, r, sugeridas.some(s => s.id === l.id) ? 'siguiente' : r.aplicada ? 'ya aplicada' : r.algunaAplicada ? 'aplicada en parte' : l.semana < sem.sem ? 'por recuperar' : ''))}</option>`; }).join('')}</optgroup>`).join('')}</select>
      ${la ? `<div class="hoja-dice"><span>Las hojas dirán:</span><b>${esc(la.titulo)}</b><span>${NOM_GRADO[la.grado]}, semana ${la.semana} del cuadernillo. La califica <b>${esc(la.asignatura)}</b>.</span><button type="button" class="btn linea chico" id="guia-ses" style="margin-top:.5rem;justify-self:start">📋 Guía de la sesión y clave</button></div>
      <div class="grupos-apl">${misGrupos(m, la.grado).map(gr => { const e = estadoGrupo(la, la.grado, gr, idx, om);
        const tg = toca[`${la.grado}${gr}`], otra = !e.aplicoIC && !e.hechos && tg && tg.id !== la.id;
        return `<div class="apl"><div><b>${la.grado}.° ${gr}</b>${e.aplicoIC ? `<span class="ok">Aplicada, ${e.faltasIC} faltas</span>` : e.hechos ? `<span class="ok">Ya en calificación (${e.hechos}/${e.total})</span>` : '<span>Sin aplicar</span>'}${otra ? `<span class="aviso-orden">⚠️ A este grupo le toca antes: <b>${esc(tg.titulo)}</b> (sem. ${tg.semana})</span>` : ''}</div>
        <div class="fila-btn"><button type="button" class="btn linea chico" data-hojas="${la.id}" data-g="${la.grado}" data-gr="${gr}" aria-label="Imprimir hojas de ${la.grado}.° ${gr}">Hojas</button><button type="button" class="btn chico" data-faltas="${la.id}" data-g="${la.grado}" data-gr="${gr}" aria-label="Registrar faltas de ${la.grado}.° ${gr}">Faltas</button></div></div>`; }).join('')}</div>` : '<p class="vacio">No tienes grados asignados.</p>'}
    </section>`;
  }

  /* ----- Maestro que califica: ¿qué lectura vas a calificar? ----- */
  const mias = califica.filter(l => !om.has(l.id)).sort((a, b) => a.grado - b.grado || a.semana - b.semana);
  if (mias.length) {
    const res = Object.fromEntries(mias.map(l => [l.id, resumenLec(m, l, idx, om)]));
    const sugerida = mias.filter(l => res[l.id].clave === 'proceso').sort((a, b) => a.semana - b.semana)[0]
      || mias.filter(l => res[l.id].clave !== 'completo' && aplicadaEnMisGrupos(m, l, idx)).sort((a, b) => a.semana - b.semana || a.grado - b.grado)[0]
      || mias.filter(l => res[l.id].clave !== 'completo' && l.semana <= Math.max(ultima, 1)).sort((a, b) => b.semana - a.semana)[0]
      || mias.filter(l => res[l.id].clave !== 'completo').sort((a, b) => b.semana - a.semana)[0] || mias[mias.length - 1];
    if (!ui.selCal || !(ui.selCal === '__otra' || mias.some(l => l.id === ui.selCal))) ui.selCal = sugerida.id;
    const faltan = mias.reduce((n, l) => n + misGrupos(m, l.grado).filter(gr => ['proceso', 'pendiente'].includes(estadoGrupo(l, l.grado, gr, idx, om).clave)).length, 0);
    const lc = ui.selCal === '__otra' ? null : lecturaPorId(ui.selCal);
    html += `<section class="tarjeta destacada"><h2>¿Qué lectura vas a calificar?</h2>
      <p class="ayuda">Elige la lectura con <b>el mismo título que traen las hojas</b>. Solo aparecen las de tu asignatura.</p>
      <select id="sel-cal" class="sel-grande" aria-label="Lectura a calificar">
        ${[1, 2, 3].filter(g => mias.some(l => l.grado === g)).map(g => `<optgroup label="${NOM_GRADO[g]}">${mias.filter(l => l.grado === g).map(l => { const r = res[l.id];
          return `<option value="${l.id}" ${l.id === ui.selCal ? 'selected' : ''}>${esc(optLec(l, r, `${TXT_RES[r.clave]}${r.clave === 'proceso' ? ` ${r.hechos}/${r.tot}` : ''}`))}</option>`; }).join('')}</optgroup>`).join('')}
        <option value="__otra" ${ui.selCal === '__otra' ? 'selected' : ''}>Otra lectura (atrasada o de un compañero)…</option>
      </select>
      ${lc ? `<div class="hoja-dice"><span>Verifica que las hojas digan:</span><b>${esc(lc.titulo)}</b><span>${NOM_GRADO[lc.grado]}, semana ${lc.semana} del cuadernillo.</span></div>
        ${(() => { if (misGrupos(m, lc.grado).some(gr => idx.has(`${lc.id}_${lc.grado}${gr}`) || avance(lc, lc.grado, gr).hechos)) return '';
          const sig = LECTURAS.filter(l => (m.asignaturas || []).includes(l.asignatura) && (m.grados || []).includes(l.grado) && l.semana > Math.max(ultima, 1)).sort((a, b) => a.semana - b.semana)[0];
          return `<p class="aviso-noap">⏳ Esta lectura todavía no se aplica en Integración Curricular, así que aún no hay hojas que calificar.${sig ? ` Tu siguiente lectura es <b>${esc(sig.titulo)}</b> (${sig.grado}.° grado, semana ${sig.semana}).` : ''} Si tienes hojas de otra lectura, elige <b>«Otra lectura (atrasada o de un compañero)»</b>.</p>`; })()}
        <div class="t-grupos">${misGrupos(m, lc.grado).map(gr => tarjetaGrupo(lc, lc.grado, gr, 'calificar')).join('')}</div>`
      : `<div class="campo" style="margin-top:.8rem"><label for="o-lec">Lectura que vas a calificar</label><select id="o-lec" class="sel-grande">${[1, 2, 3].map(g => `<optgroup label="${NOM_GRADO[g]}">${LECTURAS.filter(l => l.grado === g && (l.semana <= Math.max(ultima, 1) + 1 || GRUPOS[g].some(gr => idx.has(`${l.id}_${g}${gr}`)))).map(l => `<option value="${l.id}">${esc(optLec(l, null, aplicadaEscuela(l, idx)))}</option>`).join('')}</optgroup>`).join('')}</select></div>
        <button type="button" class="btn linea" id="o-ir">Elegir grupo</button>`}
      <p class="resumen-mio" style="margin-top:1rem">${faltan ? `En total te faltan <b>${faltan}</b> grupos por calificar.` : '¡Vas al corriente! No tienes grupos pendientes.'}</p>
    </section>`;
    // Resumen plegado de todo el ciclo.
    const filasM = mias.slice().sort((a, b) => b.semana - a.semana || a.grado - b.grado).map(l => ({ l, est: misGrupos(m, l.grado).map(gr => ({ gr, e: estadoGrupo(l, l.grado, gr, idx, om) })) }));
    html += `<details class="tarjeta desp-rec"><summary><h2>Mis lecturas del ciclo ${faltan ? `<span class="etiqueta baja">${faltan}</span>` : ''}</h2></summary>
      <p class="ayuda">✅ completo · 🟡 en proceso · ⚪ sin iniciar. Toca un grupo para calificarlo.</p>
      <div class="mis-lec">${filasM.map(({ l, est }) => `<div class="ml ${est.every(x => ['completo', 'omitida', 'vacio'].includes(x.e.clave)) ? 'hecha' : ''}">
        <p class="lec-tit"><span class="etq g${l.grado}">${l.grado}.° grado</span> ${esc(l.titulo)} <span class="ayuda">(sem. ${l.semana})</span></p>
        <div class="ml-grupos">${est.map(({ gr, e }) => `<button type="button" class="chip-est ${e.clave}" data-accion="calificar" data-lec="${l.id}" data-g="${l.grado}" data-gr="${gr}">${CHIP[e.clave]} ${l.grado}.° ${gr} <span>${e.total ? `${e.hechos}/${e.total}` : ''}</span></button>`).join('')}</div></div>`).join('')}</div></details>`;
  } else if (!aplicaIC) {
    html += `<section class="tarjeta"><h2>¿Qué lectura vas a calificar?</h2><p class="vacio">Tus asignaturas aún no tienen lecturas asignadas en el calendario. Si cubres a un compañero, usa la opción de abajo.</p>
      <div class="campo"><label for="o-lec">Lectura que vas a calificar</label><select id="o-lec" class="sel-grande">${[1, 2, 3].map(g => `<optgroup label="${NOM_GRADO[g]}">${LECTURAS.filter(l => l.grado === g && (l.semana <= Math.max(ultima, 1) + 1 || GRUPOS[g].some(gr => idx.has(`${l.id}_${g}${gr}`)))).map(l => `<option value="${l.id}">${esc(optLec(l, null, aplicadaEscuela(l, idx)))}</option>`).join('')}</optgroup>`).join('')}</select></div>
      <button type="button" class="btn linea" id="o-ir">Elegir grupo</button></section>`;
  }

  // Tutoría: alertas y seguimiento de su grupo.
  if (m.tutorDe) {
    const tg = +m.tutorDe[0], tgr = m.tutorDe.slice(1), alumnosT = estado.alumnos.filter(a => a.estado === 'activo' && a.grado === tg && a.grupo === tgr);
    const alT = alertas(alumnosT), canT = alumnosT.filter(a => segDe(a.curp)?.estado === 'canalizado');
    html += `<section class="tarjeta"><h2>Mi grupo de tutoría: ${tg}.° ${tgr}</h2>
      <p class="ayuda">Alumnos de tu grupo que requieren atención en comprensión lectora. Puedes canalizarlos y anotar su seguimiento.</p>
      ${alT.length ? `<div class="alertas-lista">${alT.map(alertaHTML).join('')}</div>` : '<p class="vacio">Sin alertas en tu grupo. ✅</p>'}
      ${canT.filter(a => !alT.some(x => x.a.curp === a.curp)).length ? `<h3 style="margin-top:1rem">En seguimiento</h3><div class="alertas-lista">${canT.filter(a => !alT.some(x => x.a.curp === a.curp)).map(a => `<div class="alerta-fila"><div><b>${esc(nombreCompleto(a))}</b> <span class="etiqueta nuevo">Canalizado a ${esc(segDe(a.curp).destino)}</span></div><button type="button" class="btn linea chico" data-seg="${a.curp}">Seguimiento</button></div>`).join('')}</div>` : ''}
      <button type="button" class="btn linea chico" id="ver-tutoria" style="margin-top:.8rem">Ver el avance de mi grupo</button></section>`;
  }
  html += `<button type="button" class="btn linea ancho-total" id="ir-resp" style="margin-bottom:.7rem">👥 Responsables: quién aplica y quién califica</button>
    <button type="button" class="btn oro ancho-total" id="ir-tablero">Consultar alumnos, semáforo y reportes</button>
    <p style="text-align:center"><button type="button" class="btn-texto oscuro" id="ayuda-doc">❓ ¿Cómo se usa?</button> · <button type="button" class="btn-texto oscuro" id="cambiar-nombre">No soy ${esc(estado.nombre)}</button></p>`;
  vista.innerHTML = html;

  $('#sel-apl')?.addEventListener('change', e => { ui.selApl = e.target.value; pantallaDocente(); });
  $('#sel-cal')?.addEventListener('change', e => { ui.selCal = e.target.value; pantallaDocente(); });
  vista.querySelectorAll('[data-accion="calificar"]').forEach(b => b.addEventListener('click', () => abrirCalificar(b.dataset.lec, +b.dataset.g, b.dataset.gr)));
  vista.querySelectorAll('[data-hojas]').forEach(b => b.addEventListener('click', () => imprimirHojas(lecturaPorId(b.dataset.hojas), +b.dataset.g, b.dataset.gr)));
  vista.querySelectorAll('[data-faltas]').forEach(b => b.addEventListener('click', () => registrarFaltas(lecturaPorId(b.dataset.faltas), +b.dataset.g, b.dataset.gr)));
  $('#o-ir')?.addEventListener('click', () => { const l = lecturaPorId($('#o-lec').value);
    abrirModal('Elige el grupo', `<div class="hoja-dice"><span>Verifica que las hojas digan:</span><b>${esc(l.titulo)}</b></div><div class="t-grupos">${GRUPOS[l.grado].map(gr => `<button type="button" class="t-grupo" data-gr="${gr}"><b>${l.grado}.° ${gr}</b></button>`).join('')}</div>`);
    $('#modal-cuerpo').querySelectorAll('[data-gr]').forEach(b => b.addEventListener('click', () => { cerrarModal(); abrirCalificar(l.id, l.grado, b.dataset.gr); })); });
  $('#cambiar-nombre').addEventListener('click', () => { localStorage.removeItem('rye_docente'); estado.nombre = null; pantallaDocente(); });
  $('#ir-tablero').addEventListener('click', () => { ui.pantalla = 'tablero'; rep.vista = 'resumen'; pantallaDocente(); scrollTo(0, 0); });
  $('#ayuda-doc').addEventListener('click', ayudaDocente);
  $('#ir-resp').addEventListener('click', () => { ui.pantalla = 'responsables'; pantallaDocente(); scrollTo(0, 0); });
  $('#guia-ses')?.addEventListener('click', () => guiaSesion(lecturaPorId(ui.selApl)));
  vista.querySelectorAll('[data-seg]').forEach(b => b.addEventListener('click', () => abrirSeguimiento(b.dataset.seg)));
  $('#ver-tutoria')?.addEventListener('click', () => { ui.pantalla = 'tablero'; rep.vista = 'grupo'; rep.grupo = m.tutorDe; pantallaDocente(); scrollTo(0, 0); });
}

/* Registrar faltas (Integración Curricular) */
function registrarFaltas(lec, g, gr) {
  const al = alumnosDe(lec, g, gr), ap = estado.aplic?.[idAplic(lec.id, g, gr)], faltas = new Set(ap?.faltas || []);
  abrirModal(`Faltas de ${g}.° ${gr}`, `<p class="ayuda">${esc(lec.titulo)}. Marca solo a quienes no estuvieron en la sesión.</p>
    <div class="lista-check">${al.map(a => `<label class="check"><input type="checkbox" value="${a.curp}" ${faltas.has(a.curp) ? 'checked' : ''}> ${a.lista}. ${esc(nombreCompleto(a))}</label>`).join('') || '<p class="vacio">Este grupo no tiene alumnos registrados.</p>'}</div>
    <button type="button" class="btn oro" id="g-faltas" style="margin-top:1rem">Guardar: lectura aplicada</button>`);
  $('#g-faltas').addEventListener('click', async () => {
    const lista = [...document.querySelectorAll('.lista-check input:checked')].map(x => x.value);
    await setDoc(doc(db, 'aplicaciones', idAplic(lec.id, g, gr)), { lectura: lec.id, grado: g, grupo: gr, faltas: lista, docente: estado.nombre, fecha: serverTimestamp() });
    // Las faltas se registran también como "No asistió" si aún no tienen calificación.
    const lote = writeBatch(db);
    lista.forEach(curp => { const id = idCalif(curp, lec.id); if (!califDe(curp, lec.id)) lote.set(doc(db, 'calificaciones', id), { curp, lectura: lec.id, grado: g, grupo: gr, estado: 'falta', niveles: null, puntos: null, calificacion: null, docente: estado.nombre, ciclo: CICLO, fecha: serverTimestamp() }); });
    // En pantalla y en el teléfono de inmediato, aunque no haya señal.
    mem.aplicaciones.docs[idAplic(lec.id, g, gr)] = { lectura: lec.id, grado: g, grupo: gr, faltas: lista, docente: estado.nombre, fecha: null };
    lista.forEach(curp => { const id = idCalif(curp, lec.id); if (!califDe(curp, lec.id)) mem.calificaciones.docs[id] = { curp, lectura: lec.id, grado: g, grupo: gr, estado: 'falta', niveles: null, puntos: null, calificacion: null, docente: estado.nombre, ciclo: CICLO, fecha: null }; });
    guardarLocal('aplicaciones'); guardarLocal('calificaciones');
    enviar(lote.commit(), lista.length || 1).catch(e => console.error(e));
    cerrarModal(); refrescar(); aviso(`Lectura registrada en ${g}.° ${gr}: ${lista.length} faltas.`);
  });
}

/* ---------- Pantalla de calificación ---------- */
function abrirCalificar(lecId, g, gr) {
  ui.pantalla = 'calificar'; ui.lec = lecturaPorId(lecId); ui.grado = g; ui.grupo = gr; ui.abiertos = {};
  const al = alumnosDe(ui.lec, g, gr);
  const primero = al.findIndex(a => !califDe(a.curp, lecId));
  ui.idx = primero < 0 ? 0 : primero;
  ui.borrador = null;
  pantallaDocente(); scrollTo(0, 0);
}

function pantallaCalificar() {
  const lec = ui.lec, al = alumnosDe(lec, ui.grado, ui.grupo);
  const y = scrollY;
  if (!al.length) {
    vista.innerHTML = `<button type="button" class="btn-texto oscuro" id="volver">‹ Volver</button><div class="tarjeta"><h2>${ui.grado}.° ${ui.grupo} sin alumnos</h2><p>Pide a la dirección que suba la lista de este grupo.</p></div>`;
    $('#volver').addEventListener('click', volverInicio); return;
  }
  ui.idx = Math.min(ui.idx, al.length - 1);
  const a = al[ui.idx], guardada = califDe(a.curp, lec.id);
  if (!ui.borrador || ui.borrador.curp !== a.curp) ui.borrador = { curp: a.curp, niveles: { ...(guardada?.niveles || {}) }, etiquetas: [...(guardada?.etiquetas || [])] };
  const niv = ui.borrador.niveles, completos = CRIT.every(c => niv[c.id]);
  const puntos = completos ? CRIT.reduce((s, c) => s + niv[c.id], 0) : null;
  const cal = guardada?.estado === 'calificado' ? guardada.calificacion : completos ? puntos / 2 : null;
  const est = guardada?.estado;
  const { total, hechos } = avance(lec, ui.grado, ui.grupo);
  const clave = estado.clavesMap[lec.id] || (estado.claves ? {} : null);
  const abierto = k => ui.abiertos[k] ? 'open' : '';
  const faltaIC = estado.aplic?.[idAplic(lec.id, ui.grado, ui.grupo)]?.faltas?.includes(a.curp);

  vista.innerHTML = `
  <div class="cal-cab">
    <button type="button" class="btn-texto oscuro" id="volver">‹ Mis lecturas</button>
    <div class="hoja-dice"><span>Verifica que las hojas digan:</span><b>${esc(lec.titulo)}</b><span>Si no coincide, vuelve y elige la lectura correcta en el desplegable.</span></div>
    <p class="ayuda">${ui.grado}.° ${ui.grupo}, ${TIPO1[lec.grado].toLowerCase()} de la semana ${lec.semana}. ${hechos} de ${total} calificados.</p>
    <div class="progreso"><i style="width:${total ? hechos / total * 100 : 0}%"></i></div>
  </div>
  <details class="desp" data-k="texto" ${abierto('texto')}><summary>Texto de la lectura</summary><p class="texto-lec">${esc(lec.texto)}</p></details>
  <details class="desp" data-k="preg" ${abierto('preg')}><summary>Preguntas</summary><ol>${lec.preguntas.map(p => `<li>${esc(p)}</li>`).join('')}</ol></details>
  <details class="desp clave" data-k="clave" ${abierto('clave')}><summary>Clave del docente</summary>${!clave ? '<p class="ayuda">Cargando…</p>' : clave.respuesta ? `<p><b>Respuesta:</b> ${esc(clave.respuesta)}</p><p><b>Moraleja:</b> ${esc(clave.moraleja)}</p>` : clave.ensenanza ? `<p><b>Enseñanza:</b> ${esc(clave.ensenanza)}</p>` : '<p class="ayuda">La dirección aún no carga las claves.</p>'}</details>

  <div class="tira" role="list" aria-label="Alumnos del grupo">${al.map((x, i) => { const c = califDe(x.curp, lec.id);
    const col = !c ? 'vacio' : c.estado === 'calificado' ? colorDe(c.calificacion) : 'gris';
    return `<button type="button" role="listitem" class="punto ${col} ${i === ui.idx ? 'actual' : ''}" data-i="${i}" aria-label="${x.lista}. ${esc(nombreCompleto(x))}">${x.lista}</button>`; }).join('')}</div>

  <article class="alumno-cal">
    <div class="al-cab">
      <div><span class="al-num">${a.lista}</span><h2>${esc(nombreCompleto(a))}</h2></div>
      <div class="al-cal ${est === 'calificado' || completos ? colorDe(cal) : 'gris'}">${est === 'falta' ? 'No asistió' : est === 'no_entrego' ? 'No entregó' : cal != null ? `<b>${cal.toFixed(1)}</b><span>${puntos ?? guardada?.puntos} de 20 puntos</span>` : '<span>Sin calificar</span>'}</div>
    </div>
    ${faltaIC && !est ? '<p class="nota-falta">Integración Curricular lo registró como ausente.</p>' : ''}
    <div class="rub">${CRIT.map(c => `<div class="crit">
      <p class="crit-n">${esc(c.nombre)}</p>
      ${guiaCritHTML(c, ui.grado)}
      <div class="niveles" role="radiogroup" aria-label="${esc(c.nombre)}">${[4, 3, 2, 1].map(n => `<button type="button" role="radio" aria-checked="${niv[c.id] === n}" class="nv n${n}" data-c="${c.id}" data-n="${n}"><b>${n}</b><span>${NIVEL_CORTO[n - 1]}</span></button>`).join('')}</div>
      ${niv[c.id] ? `<p class="desc">${esc(c.niveles[niv[c.id] - 1])}</p>` : ''}</div>`).join('')}</div>
    <div class="etiq" aria-label="Comentario rápido (opcional)"><span class="ayuda">Comentario rápido (opcional):</span>${ETIQUETAS.map(x => `<button type="button" class="etq-r ${x.b ? 'pos' : 'neg'}" data-etq="${esc(x.t)}" aria-pressed="${ui.borrador.etiquetas.includes(x.t)}">${esc(x.t)}</button>`).join('')}</div>
    <div class="fila-btn estados">
      <button type="button" class="btn linea chico ${est === 'falta' ? 'marcado' : ''}" data-estado="falta">No asistió</button>
      <button type="button" class="btn linea chico ${est === 'no_entrego' ? 'marcado' : ''}" data-estado="no_entrego">No entregó</button>
      ${est ? '<button type="button" class="btn-texto oscuro" data-estado="limpiar">Quitar</button>' : ''}
    </div>
    <div class="nav-al">
      <button type="button" class="btn linea" id="ant" ${ui.idx === 0 ? 'disabled' : ''}>‹ Anterior</button>
      <button type="button" class="btn" id="sig" ${ui.idx === al.length - 1 ? 'disabled' : ''}>Siguiente ›</button>
    </div>
  </article>
  <div class="herr">
    <button type="button" class="btn oro chico" id="h-resumen">Resumen del grupo</button>
    <button type="button" class="btn linea chico" id="h-captura">Hoja de captura para imprimir</button>
    <button type="button" class="btn linea chico" id="h-excel">Descargar Excel del grupo</button>
    <button type="button" class="btn linea chico" id="h-subir">Subir Excel calificado</button>
    <input type="file" id="h-archivo" accept=".xlsx" hidden>
  </div>`;
  scrollTo(0, y);

  $('#volver').addEventListener('click', volverInicio);
  vista.querySelectorAll('details.desp').forEach(d => d.addEventListener('toggle', () => { ui.abiertos[d.dataset.k] = d.open; }));
  vista.querySelectorAll('details.guia-rub').forEach(d => d.addEventListener('toggle', () => guiaGuardar(d.dataset.guia, d.open)));
  vista.querySelectorAll('.punto').forEach(b => b.addEventListener('click', () => irA(+b.dataset.i)));
  $('#ant').addEventListener('click', () => irA(ui.idx - 1));
  $('#sig').addEventListener('click', () => irA(ui.idx + 1));
  vista.querySelectorAll('.nv').forEach(b => b.addEventListener('click', () => elegirNivel(a, b.dataset.c, +b.dataset.n)));
  vista.querySelectorAll('[data-estado]').forEach(b => b.addEventListener('click', () => marcarEstado(a, b.dataset.estado)));
  $('#h-captura').addEventListener('click', () => imprimirCaptura(lec, ui.grado, ui.grupo));
  $('#h-resumen').addEventListener('click', () => resumenGrupo(lec, ui.grado, ui.grupo));
  vista.querySelectorAll('[data-etq]').forEach(b => b.addEventListener('click', () => {
    const t = b.dataset.etq, lista = ui.borrador.etiquetas, i = lista.indexOf(t); if (i > -1) lista.splice(i, 1); else lista.push(t);
    const g = califDe(a.curp, lec.id); if (g?.estado === 'calificado') guardarCalif(a, { estado: g.estado, niveles: g.niveles, puntos: g.puntos, calificacion: g.calificacion, etiquetas: [...lista] });
    pantallaCalificar(); }));
  $('#h-excel').addEventListener('click', () => excelGrupo(lec, ui.grado, ui.grupo));
  $('#h-subir').addEventListener('click', () => $('#h-archivo').click());
  $('#h-archivo').addEventListener('change', e => { if (e.target.files[0]) leerExcelGrupo(e.target.files[0], lec, ui.grado, ui.grupo); e.target.value = ''; });
}
function volverInicio() { ui.pantalla = 'inicio'; ui.lec = null; ui.borrador = null; rep.vista = 'resumen'; rep.grupo = null; pantallaDocente(); scrollTo(0, 0); }
function irA(i) { ui.idx = i; ui.borrador = null; pantallaCalificar(); document.querySelector('.tira')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); document.querySelector('.punto.actual')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }

async function guardarCalif(a, datos) {
  const lec = ui.lec, id = idCalif(a.curp, lec.id), previa = califDe(a.curp, lec.id);
  const reg = { curp: a.curp, lectura: lec.id, grado: ui.grado, grupo: ui.grupo, docente: estado.nombre, ciclo: CICLO, fecha: serverTimestamp(), ...datos };
  estado.califs[id] = { ...reg, fecha: null }; guardarLocal('calificaciones'); // respuesta inmediata y queda en el teléfono aunque no haya señal
  try { await enviar(setDoc(doc(db, 'calificaciones', id), reg)); } catch (e) { console.error(e); aviso('No se pudo guardar. Se reintentará al volver la conexión.', true); }
  if (previa && reg.estado !== 'anulada' && (previa.puntos !== reg.puntos || previa.estado !== reg.estado))
    bitacora('corrección de calificación', `${nombreCompleto(a)}, ${lec.id}: ${previa.estado === 'calificado' ? previa.calificacion : previa.estado} a ${reg.estado === 'calificado' ? reg.calificacion : reg.estado} (antes: ${previa.docente || '—'})`);
}

function elegirNivel(a, crit, n) {
  const niv = ui.borrador.niveles; niv[crit] = n;
  const eraCompleto = califDe(a.curp, ui.lec.id)?.estado === 'calificado';
  if (CRIT.every(c => niv[c.id])) {
    const puntos = CRIT.reduce((s, c) => s + niv[c.id], 0);
    guardarCalif(a, { estado: 'calificado', niveles: { ...niv }, puntos, calificacion: puntos / 2, etiquetas: [...(ui.borrador.etiquetas || [])] });
    aviso(`${nombreCompleto(a)}: ${(puntos / 2).toFixed(1)}, ${NOMBRE_COLOR[colorDe(puntos / 2)].toLowerCase()}. Guardado.`);
    pantallaCalificar();
    if (!eraCompleto) { // avanza solo al siguiente alumno sin calificar
      const al = alumnosDe(ui.lec, ui.grado, ui.grupo);
      const sig = al.findIndex((x, i) => i > ui.idx && !califDe(x.curp, ui.lec.id));
      setTimeout(() => { if (ui.pantalla !== 'calificar') return;
        if (sig > -1) irA(sig); else if (al.every(x => califDe(x.curp, ui.lec.id))) { aviso(`¡Grupo completo! ${al.length} de ${al.length} alumnos.`); resumenGrupo(ui.lec, ui.grado, ui.grupo); } }, 650);
    }
  } else pantallaCalificar();
}
function marcarEstado(a, est) {
  const id = idCalif(a.curp, ui.lec.id);
  if (est === 'limpiar') {
    const previa = califDe(a.curp, ui.lec.id); ui.borrador = null;
    guardarCalif(a, { estado: 'anulada', niveles: null, puntos: null, calificacion: null });
    if (previa) bitacora('calificación quitada', `${nombreCompleto(a)}, ${ui.lec.id} (antes: ${previa.estado === 'calificado' ? previa.calificacion : previa.estado})`);
    pantallaCalificar(); return;
  }
  ui.borrador = { curp: a.curp, niveles: {} };
  guardarCalif(a, { estado: est, niveles: null, puntos: null, calificacion: null });
  const al = alumnosDe(ui.lec, ui.grado, ui.grupo);
  const sig = al.findIndex((x, i) => i > ui.idx && !califDe(x.curp, ui.lec.id));
  pantallaCalificar(); if (sig > -1) setTimeout(() => irA(sig), 500); else if (al.every(x => califDe(x.curp, ui.lec.id))) setTimeout(() => resumenGrupo(ui.lec, ui.grado, ui.grupo), 500);
}

/* ---------- Impresión ---------- */
function imprimir(html) {
  const zona = $('#impresion'); zona.innerHTML = html; document.body.classList.add('imprimiendo');
  const fin = () => { document.body.classList.remove('imprimiendo'); zona.innerHTML = ''; removeEventListener('afterprint', fin); };
  addEventListener('afterprint', fin); setTimeout(() => print(), 300);
}
function imprimirHojas(lec, g, gr) {
  const al = alumnosDe(lec, g, gr);
  if (!al.length) { aviso('Este grupo no tiene alumnos registrados.', true); return; }
  imprimir(al.map(a => `<section class="hoja-imp">
    <div class="imp-membrete">Escuela Secundaria Técnica N.° 17, Turno Vespertino. Raíces y Estrellas, ciclo ${CICLO}</div>
    <div class="imp-alumno"><span><b>N.° ${a.lista}</b></span><span>${esc(nombreCompleto(a))}</span><span>${g}.° ${gr}</span><span>Fecha: ________</span></div>
    <p class="imp-tipo">${TIPO1[lec.grado]} ${lec.num} de 30, semana ${lec.semana}</p>
    <h1>${esc(lec.titulo)}</h1><p class="imp-texto">${esc(lec.texto)}</p>
    <h2>Preguntas de comprensión lectora</h2>
    <ol>${lec.preguntas.map(p => `<li>${esc(p)}<span class="renglones"></span></li>`).join('')}</ol></section>`).join(''));
}
function imprimirCaptura(lec, g, gr) {
  const al = alumnosDe(lec, g, gr);
  imprimir(`<section class="hoja-imp captura"><div class="imp-membrete">Raíces y Estrellas. Hoja de captura, ${g}.° ${gr}</div>
    <h1>${esc(lec.titulo)}</h1><p class="imp-tipo">Semana ${lec.semana}. Encierra el nivel de cada criterio (4 sobresaliente, 3 satisfactorio, 2 en proceso, 1 requiere apoyo). Total máximo: 20 puntos.</p>
    <table><thead><tr><th>N.°</th><th>Alumno</th>${CRIT.map(c => `<th>${esc(c.nombre.split(' (')[0])}</th>`).join('')}<th>Total</th><th>Faltó</th></tr></thead>
    <tbody>${al.map(a => `<tr><td>${a.lista}</td><td class="nom">${esc(nombreCompleto(a))}</td>${CRIT.map(() => '<td class="opc">4 3 2 1</td>').join('')}<td></td><td></td></tr>`).join('')}</tbody></table></section>`);
}

/* ---------- Excel de ida y vuelta ---------- */
const ASIST = ['Asistió', 'No asistió', 'No entregó'];
async function excelGrupo(lec, g, gr) {
  const al = alumnosDe(lec, g, gr), wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Captura', { views: [{ state: 'frozen', ySplit: 4, xSplit: 3 }] });
  ws.getCell('A1').value = `Raíces y Estrellas: ${lec.titulo}`; ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getCell('A2').value = `${g}.° ${gr}, semana ${lec.semana}. Escribe 4, 3, 2 o 1 en cada criterio. Si el alumno faltó o no entregó, cámbialo en la columna Asistencia.`;
  const cab = ['N.°', 'CURP', 'Alumno', ...CRIT.map(c => c.nombre.split(' (')[0]), 'Asistencia', 'Puntos', 'Calificación'];
  ws.getRow(4).values = cab; ws.getRow(4).font = { bold: true, color: { argb: 'FFFFFFFF' } }; ws.getRow(4).height = 32;
  ws.getRow(4).eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16213F' } }; c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; });
  [6, 22, 34, 12, 12, 12, 12, 12, 13, 9, 12].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  al.forEach((a, i) => {
    const r = 5 + i, c = califDe(a.curp, lec.id);
    const fila = ws.getRow(r);
    fila.values = [a.lista, a.curp, nombreCompleto(a), ...CRIT.map(k => c?.niveles?.[k.id] ?? null), c?.estado === 'falta' ? 'No asistió' : c?.estado === 'no_entrego' ? 'No entregó' : 'Asistió'];
    ws.getCell(`J${r}`).value = { formula: `IF(AND(I${r}="Asistió",COUNT(D${r}:H${r})=5),SUM(D${r}:H${r}),"")` };
    ws.getCell(`K${r}`).value = { formula: `IF(J${r}="","",J${r}/2)` };
    for (const col of 'DEFGH') ws.getCell(`${col}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"4,3,2,1"'], showErrorMessage: true, errorTitle: 'Nivel', error: 'Escribe 4, 3, 2 o 1.' };
    ws.getCell(`I${r}`).dataValidation = { type: 'list', allowBlank: false, formulae: [`"${ASIST.join(',')}"`] };
    ['A', 'B', 'C', 'J', 'K'].forEach(col => { ws.getCell(`${col}${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6EEDC' } }; });
    for (const col of 'DEFGHIJK') ws.getCell(`${col}${r}`).alignment = { horizontal: 'center' };
  });
  const dat = wb.addWorksheet('Datos', { state: 'veryHidden' });
  dat.getCell('A1').value = lec.id; dat.getCell('A2').value = g; dat.getCell('A3').value = gr;
  const buf = await wb.xlsx.writeBuffer();
  descargar(`calificaciones-${g}${gr}-semana${lec.semana}-${lec.slug}.xlsx`, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
async function leerExcelGrupo(archivo, lec, g, gr) {
  const filas = [];
  try {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await archivo.arrayBuffer());
    const dat = wb.getWorksheet('Datos'), ws = wb.getWorksheet('Captura');
    if (!ws || !dat) { aviso('Este Excel no es una hoja de captura de la plataforma. Descarga el Excel del grupo y úsalo.', true); return; }
    if (dat.getCell('A1').text !== lec.id || dat.getCell('A3').text !== gr || +dat.getCell('A2').text !== g) {
      const otra = lecturaPorId(dat.getCell('A1').text);
      aviso(`Este Excel corresponde a ${otra ? otra.titulo : 'otra lectura'}, ${dat.getCell('A2').text}.° ${dat.getCell('A3').text}. Ábrelo desde esa lectura y ese grupo.`, true); return;
    }
    ws.eachRow((row, i) => {
      if (i < 5) return;
      const curp = row.getCell(2).text.trim(); if (!curp) return;
      const niv = CRIT.map((c, k) => { const t = row.getCell(4 + k).text.trim(); return t === '' ? null : +t; });
      filas.push({ fila: i, curp, nombre: row.getCell(3).text, niv, asist: row.getCell(9).text.trim() || 'Asistió' });
    });
  } catch (e) { console.error(e); aviso('No se pudo leer el archivo. Verifica que sea el Excel descargado de la plataforma.', true); return; }
  const al = alumnosDe(lec, g, gr), porCurp = Object.fromEntries(al.map(a => [a.curp, a]));
  filas.forEach(f => {
    f.alumno = porCurp[f.curp]; f.previa = califDe(f.curp, lec.id);
    if (!f.alumno) { f.tipo = 'error'; f.msg = 'El alumno ya no está en este grupo'; return; }
    if (f.asist === 'No asistió' || f.asist === 'No entregó') { f.datos = { estado: f.asist === 'No asistió' ? 'falta' : 'no_entrego', niveles: null, puntos: null, calificacion: null }; }
    else {
      const llenos = f.niv.filter(x => x != null);
      if (!llenos.length) { f.tipo = 'vacia'; return; }
      if (llenos.length < 5 || f.niv.some(x => x != null && ![1, 2, 3, 4].includes(x))) { f.tipo = 'error'; f.msg = 'Faltan criterios o hay valores distintos de 1 a 4'; return; }
      const niveles = Object.fromEntries(CRIT.map((c, k) => [c.id, f.niv[k]])), puntos = f.niv.reduce((s, x) => s + x, 0);
      f.datos = { estado: 'calificado', niveles, puntos, calificacion: puntos / 2 };
    }
    const p = f.previa;
    f.tipo = !p?.estado ? 'nueva' : (p.estado === f.datos.estado && p.puntos === f.datos.puntos && JSON.stringify(p.niveles) === JSON.stringify(f.datos.niveles)) ? 'igual' : 'cambio';
  });
  const n = t => filas.filter(f => f.tipo === t).length, aGuardar = filas.filter(f => f.tipo === 'nueva' || f.tipo === 'cambio');
  const txt = f => f.datos ? (f.datos.estado === 'calificado' ? `${f.datos.calificacion.toFixed(1)} (${f.datos.puntos} pts)` : f.datos.estado === 'falta' ? 'No asistió' : 'No entregó') : '';
  abrirModal('Revisar calificaciones del Excel', `
    <div class="resumen"><div><b>${n('nueva')}</b>nuevas</div><div><b>${n('cambio')}</b>cambian</div><div><b>${n('igual')}</b>sin cambios</div><div><b>${n('vacia')}</b>vacías</div><div><b>${n('error')}</b>con error</div></div>
    ${n('cambio') ? '<p class="ayuda">Las calificaciones que cambian quedarán registradas en el historial de correcciones.</p>' : ''}
    <div class="tabla-envol" style="max-height:45vh;overflow:auto"><table><thead><tr><th>Alumno</th><th>Resultado</th></tr></thead><tbody>
    ${filas.filter(f => f.tipo !== 'igual' && f.tipo !== 'vacia').map(f => `<tr><td>${esc(f.nombre)}</td><td>${f.tipo === 'error' ? `<span class="etiqueta error">Error</span> <span class="ayuda">${f.msg}</span>` : `<span class="etiqueta ${f.tipo === 'nueva' ? 'nuevo' : 'cambio'}">${f.tipo === 'nueva' ? 'Nueva' : 'Cambia'}</span> ${txt(f)}`}</td></tr>`).join('') || '<tr><td colspan="2" class="vacio">No hay calificaciones nuevas ni cambios.</td></tr>'}
    </tbody></table></div>
    <div class="fila-btn" style="margin-top:1rem"><button type="button" class="btn oro" id="x-ok" ${aGuardar.length ? '' : 'disabled'}>Guardar ${aGuardar.length} calificaciones</button><button type="button" class="btn linea" id="x-no">Cancelar</button></div>`);
  $('#x-no').addEventListener('click', cerrarModal);
  $('#x-ok').addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Guardando…';
    const lote = writeBatch(db);
    aGuardar.forEach(f => lote.set(doc(db, 'calificaciones', idCalif(f.curp, lec.id)), { curp: f.curp, lectura: lec.id, grado: g, grupo: gr, docente: estado.nombre, ciclo: CICLO, fecha: serverTimestamp(), origen: 'excel', ...f.datos }));
    aGuardar.forEach(f => { mem.calificaciones.docs[idCalif(f.curp, lec.id)] = { curp: f.curp, lectura: lec.id, grado: g, grupo: gr, docente: estado.nombre, ciclo: CICLO, fecha: null, origen: 'excel', ...f.datos }; });
    guardarLocal('calificaciones'); refrescar();
    enviar(lote.commit(), aGuardar.length).catch(x => console.error(x));
    aGuardar.filter(f => f.tipo === 'cambio').forEach(f => bitacora('corrección de calificación (Excel)', `${f.nombre}, ${lec.id}: ${f.previa.estado === 'calificado' ? f.previa.calificacion : f.previa.estado} a ${txt(f)}`));
    cerrarModal(); aviso(`${aGuardar.length} calificaciones guardadas.`);
  });
}

/* ---------- Estadísticas ---------- */
const RANGO_COLOR = { rojo: 0, azul: 1, amarillo: 2, verde: 3 };
const HEX = { verde: '#2E8B57', amarillo: '#E0B321', azul: '#2F6FD1', rojo: '#C8403A', gris: '#BDB3A3' };
const COLORES = ['verde', 'amarillo', 'azul', 'rojo'];
const CORTO = { literal: 'Literal', inferencial: 'Inferencial', critico: 'Crítico y valorativo', central: 'Elemento central', escrita: 'Expresión escrita' };
function lecturaTendencia(ini, fin) { const d = fin - ini; return d >= 0.5 ? 'Muestra avance en su comprensión lectora.' : d <= -0.5 ? (fin >= 8.5 ? 'Bajó ligeramente, aunque se mantiene en verde.' : 'Su desempeño bajó con respecto al inicio; conviene darle seguimiento.') : 'Su desempeño se mantiene estable.'; }
const prom = arr => arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null;
const r1 = x => x == null ? '—' : (Math.round(x * 10) / 10).toFixed(1);
const MESES_CICLO = [...new Set(SEMANAS.map(s => s.inicio.slice(0, 7)))];
const nomMes = ym => { const [y, m] = ym.split('-'); return MESES[+m - 1][0].toUpperCase() + MESES[+m - 1].slice(1) + ' ' + y; };
const fechaLarga = d => `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;

// Periodo: qué semanas abarca (solo las que ya comenzaron).
function semanasDe(p) {
  const tope = Math.max(semanaTranscurrida(), 1);
  let lista = SEMANAS;
  if (p.tipo === 'trimestre') lista = SEMANAS.filter(s => s.trimestre === +p.valor);
  if (p.tipo === 'mes') lista = SEMANAS.filter(s => s.inicio.startsWith(p.valor));
  if (p.tipo === 'quincena') lista = SEMANAS.filter(s => Math.ceil(s.sem / 2) === +p.valor);
  if (p.tipo === 'semana') return new Set([+p.valor]);
  if (p.tipo === 'rango') lista = SEMANAS.filter(s => (!p.desde || s.fin >= p.desde) && (!p.hasta || s.inicio <= p.hasta));
  return new Set(lista.filter(s => s.sem <= tope).map(s => s.sem));
}
function nombrePeriodo(p) {
  if (p.tipo === 'semana') { const s0 = SEMANAS[p.valor - 1]; return `Semana ${s0.sem} (${rangoSem(s0)})`; }
  if (p.tipo === 'trimestre') return `Trimestre ${['I', 'II', 'III'][p.valor - 1]}`;
  if (p.tipo === 'mes') return nomMes(p.valor);
  if (p.tipo === 'quincena') { const a = SEMANAS[p.valor * 2 - 2], b = SEMANAS[p.valor * 2 - 1] || a; return `Quincena de las semanas ${a.sem} y ${b.sem} (${rangoSem({ inicio: a.inicio, fin: b.fin })})`; }
  if (p.tipo === 'rango') return `Del ${p.desde ? fechaLarga(fISO(p.desde)) : 'inicio del ciclo'} al ${p.hasta ? fechaLarga(fISO(p.hasta)) : 'día de hoy'}`;
  return `Ciclo escolar ${CICLO} (a la fecha)`;
}

// Resultado de un alumno en un conjunto de semanas.
function statsAlumno(a, semanas, califs = estado.califs, idx = indiceAplicadas(), om = omitidas()) {
  const lecs = LECTURAS.filter(l => l.grado === a.grado && semanas.has(l.semana) && !om.has(l.id) && (!a.fechaAlta || a.fechaAlta <= SEMANAS[l.semana - 1].fin)
    && (idx.has(`${l.id}_${a.grado}${a.grupo}`) || hecho(califs[idCalif(a.curp, l.id)]))).sort((x, y) => x.semana - y.semana);
  const filas = lecs.map(l => ({ lec: l, c: (() => { const c = califs[idCalif(a.curp, l.id)]; return hecho(c) ? c : null; })() }));
  const cal = filas.filter(f => f.c?.estado === 'calificado');
  const p = prom(cal.map(f => f.c.calificacion));
  const criterios = Object.fromEntries(CRIT.map(k => [k.id, prom(cal.map(f => f.c.niveles?.[k.id]).filter(Boolean))]));
  return { a, filas, cal, prom: p, color: colorDe(p), faltas: filas.filter(f => f.c?.estado === 'falta').length, noEntrego: filas.filter(f => f.c?.estado === 'no_entrego').length,
    pendientes: filas.filter(f => !f.c).length, esperadas: filas.length, criterios };
}
function statsConjunto(alumnos, semanas) {
  const idx = indiceAplicadas(), om = omitidas(), est = alumnos.map(a => statsAlumno(a, semanas, estado.califs, idx, om));
  const conteo = Object.fromEntries([...COLORES, 'gris'].map(c => [c, est.filter(e => e.color === c).length]));
  const todas = est.flatMap(e => e.cal);
  const criterios = Object.fromEntries(CRIT.map(k => [k.id, prom(todas.map(f => f.c.niveles?.[k.id]).filter(Boolean))]));
  const esperadas = est.reduce((s, e) => s + e.esperadas, 0), calificadas = todas.length;
  const debil = CRIT.filter(k => criterios[k.id] != null).sort((x, y) => criterios[x.id] - criterios[y.id])[0];
  const grupos = [...new Set(alumnos.map(a => a.grado + a.grupo))].map(id => ({ grado: +id[0], grupo: id.slice(1) }));
  const apl = avanceAplicacion(grupos, semanas, idx);
  return { est, conteo, prom: prom(todas.map(f => f.c.calificacion)), criterios, debil, participacion: esperadas ? calificadas / esperadas : null, calificadas, esperadas, apl };
}
function evolucion(alumnos, semanas) {
  return [...semanas].sort((a, b) => a - b).map(sem => {
    const c = { sem, verde: 0, amarillo: 0, azul: 0, rojo: 0 };
    alumnos.forEach(a => { const l = LECTURAS.find(x => x.grado === a.grado && x.semana === sem); const k = l && estado.califs[idCalif(a.curp, l.id)]; if (k?.estado === 'calificado') c[colorDe(k.calificacion)]++; });
    return c;
  }).filter(c => c.verde + c.amarillo + c.azul + c.rojo > 0);
}
function alertas(alumnos) {
  const todas = new Set(SEMANAS.map(s => s.sem)), out = [];
  alumnos.forEach(a => {
    const cal = statsAlumno(a, todas).cal;
    if (cal.length >= 2) {
      const [x, y] = cal.slice(-2).map(f => f.c.calificacion);
      if (x < 6 && y < 6) { out.push({ a, tipo: 'Dos rojos seguidos', det: `${r1(x)} y ${r1(y)}` }); return; }
    }
    if (cal.length >= 4) {
      const antes = prom(cal.slice(0, -2).map(f => f.c.calificacion)), ahora = prom(cal.slice(-2).map(f => f.c.calificacion));
      if (RANGO_COLOR[colorDe(ahora)] < RANGO_COLOR[colorDe(antes)]) out.push({ a, tipo: 'Va a la baja', det: `de ${r1(antes)} a ${r1(ahora)}` });
    }
  });
  return out;
}

/* ---------- Gráficas en pantalla (SVG) ---------- */
function barraSemaforo(conteo) {
  const tot = COLORES.reduce((s, c) => s + conteo[c], 0);
  if (!tot) return '<div class="barra-sem vacia"><span>Sin calificaciones en el periodo</span></div>';
  return `<div class="barra-sem" role="img" aria-label="${COLORES.map(c => `${NOMBRE_COLOR[c]}: ${conteo[c]}`).join(', ')}">${COLORES.filter(c => conteo[c]).map(c => `<i style="flex:${conteo[c]};background:${HEX[c]}" title="${NOMBRE_COLOR[c]}: ${conteo[c]}"></i>`).join('')}</div>`;
}
function leyendaSem(conteo) {
  return `<div class="leyenda">${COLORES.map(c => `<span><i style="background:${HEX[c]}"></i>${NOMBRE_COLOR[c]} <b>${conteo[c]}</b></span>`).join('')}${conteo.gris ? `<span><i style="background:${HEX.gris}"></i>Sin calificar <b>${conteo.gris}</b></span>` : ''}</div>`;
}
function svgEvolucion(ev) {
  if (!ev.length) return '<p class="vacio">Aún no hay semanas calificadas en este periodo.</p>';
  const W = 320, H = 150, bw = Math.min(28, (W - 20) / ev.length - 4);
  const barras = ev.map((c, i) => { const tot = c.verde + c.amarillo + c.azul + c.rojo; let y = H - 20; const x = 10 + i * ((W - 20) / ev.length) + 2;
    return ['rojo', 'azul', 'amarillo', 'verde'].map(k => { const h = (H - 30) * c[k] / tot; y -= h; return h ? `<rect x="${x}" y="${y}" width="${bw}" height="${h}" fill="${HEX[k]}"/>` : ''; }).join('') + `<text x="${x + bw / 2}" y="${H - 6}" font-size="9" text-anchor="middle" fill="#6A5C4C">${c.sem}</text>`; }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="graf" role="img" aria-label="Distribución del semáforo por semana">${barras}</svg><p class="ayuda" style="text-align:center">Semana del ciclo. Cada barra muestra la proporción de alumnos en cada color.</p>`;
}
function svgTrayectoria(cal) {
  if (!cal.length) return '<p class="vacio">Sin lecturas calificadas todavía.</p>';
  const W = 320, H = 170, L = 26, R = 10, T = 10, B = 24, y = v => T + (H - T - B) * (1 - (v - 2) / 8), n = cal.length;
  const x = i => n === 1 ? (L + W - R) / 2 : L + (W - L - R) * i / (n - 1);
  const bandas = [[8.5, 10, 'verde'], [7, 8.5, 'amarillo'], [6, 7, 'azul'], [2, 6, 'rojo']].map(([a, b, c]) => `<rect x="${L}" y="${y(b)}" width="${W - L - R}" height="${y(a) - y(b)}" fill="${HEX[c]}" opacity=".12"/>`).join('');
  const ejes = [2.5, 6, 7, 8.5, 10].map(v => `<text x="${L - 4}" y="${y(v) + 3}" font-size="8.5" text-anchor="end" fill="#6A5C4C">${v}</text>`).join('');
  const linea = `<polyline fill="none" stroke="#16213F" stroke-width="2" points="${cal.map((f, i) => `${x(i)},${y(f.c.calificacion)}`).join(' ')}"/>`;
  const pts = cal.map((f, i) => `<circle cx="${x(i)}" cy="${y(f.c.calificacion)}" r="4.5" fill="${HEX[colorDe(f.c.calificacion)]}" stroke="#fff" stroke-width="1.5"><title>Semana ${f.lec.semana}: ${r1(f.c.calificacion)}</title></circle><text x="${x(i)}" y="${H - 8}" font-size="8.5" text-anchor="middle" fill="#6A5C4C">${f.lec.semana}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="graf" role="img" aria-label="Trayectoria de calificaciones">${bandas}${ejes}${linea}${pts}</svg>`;
}
function barrasCriterio(criterios) {
  return `<div class="criterios">${CRIT.map(k => { const v = criterios[k.id]; return `<div class="cr"><span>${esc(k.nombre.split(' (')[0])}</span><div class="cr-barra"><i style="width:${v ? v / 4 * 100 : 0}%;background:${v == null ? HEX.gris : v >= 3.4 ? HEX.verde : v >= 2.8 ? HEX.amarillo : v >= 2.4 ? HEX.azul : HEX.rojo}"></i></div><b>${v == null ? '—' : v.toFixed(1)}</b></div>`; }).join('')}<p class="ayuda">Promedio de nivel por criterio, de 1 a 4.</p></div>`;
}

/* ---------- Tablero ---------- */
const rep = { vista: 'resumen', grupo: null, curp: null, periodo: { tipo: 'ciclo' }, filtro: '', historial: null };
function selectorPeriodo() {
  const p = rep.periodo, { ultima } = semanaVigente();
  const quin = Array.from({ length: Math.ceil(Math.max(ultima, 1) / 2) }, (_, i) => i + 1);
  const sec = p.tipo === 'semana' ? `<select id="p-val">${SEMANAS.filter(x => x.sem <= Math.max(ultima, 1)).map(x => `<option value="${x.sem}" ${+p.valor === x.sem ? 'selected' : ''}>Semana ${x.sem}: ${rangoSem(x)}</option>`).join('')}</select>`
    : p.tipo === 'trimestre' ? `<select id="p-val">${[1, 2, 3].map(t => `<option value="${t}" ${+p.valor === t ? 'selected' : ''}>Trimestre ${['I', 'II', 'III'][t - 1]}</option>`).join('')}</select>`
    : p.tipo === 'mes' ? `<select id="p-val">${MESES_CICLO.map(m => `<option value="${m}" ${p.valor === m ? 'selected' : ''}>${nomMes(m)}</option>`).join('')}</select>`
    : p.tipo === 'quincena' ? `<select id="p-val">${quin.map(q => `<option value="${q}" ${+p.valor === q ? 'selected' : ''}>Semanas ${q * 2 - 1} y ${q * 2}</option>`).join('')}</select>`
    : p.tipo === 'rango' ? `<input type="date" id="p-desde" value="${p.desde || ''}" aria-label="Desde"><input type="date" id="p-hasta" value="${p.hasta || ''}" aria-label="Hasta">` : '';
  return `<div class="periodo"><label for="p-tipo">Periodo</label><div class="periodo-campos"><select id="p-tipo">${[['ciclo', 'Ciclo completo'], ['semana', 'Semana'], ['trimestre', 'Trimestre'], ['mes', 'Mes'], ['quincena', 'Quincena'], ['rango', 'Fechas libres']].map(([v, t]) => `<option value="${v}" ${p.tipo === v ? 'selected' : ''}>${t}</option>`).join('')}</select>${sec}</div></div>`;
}
function enlazarPeriodo() {
  $('#p-tipo')?.addEventListener('change', e => { const t = e.target.value, { ultima } = semanaVigente(), s = SEMANAS[Math.max(ultima, 1) - 1];
    rep.periodo = { tipo: t, valor: t === 'semana' ? Math.max(semanaTranscurrida(), 1) : t === 'trimestre' ? s.trimestre : t === 'mes' ? s.inicio.slice(0, 7) : t === 'quincena' ? Math.ceil(s.sem / 2) : undefined }; refrescar(); });
  $('#p-val')?.addEventListener('change', e => { rep.periodo.valor = e.target.value; refrescar(); });
  $('#p-desde')?.addEventListener('change', e => { rep.periodo.desde = e.target.value; refrescar(); });
  $('#p-hasta')?.addEventListener('change', e => { rep.periodo.hasta = e.target.value; refrescar(); });
}

function tablero(cont, volver) {
  const activos = estado.alumnos.filter(a => a.estado === 'activo');
  if (rep.vista === 'grupo') return vistaGrupo(cont);
  if (rep.vista === 'alumno') return vistaAlumno(cont);
  const semanas = semanasDe(rep.periodo), esc0 = statsConjunto(activos, semanas);
  const { ultima } = semanaVigente(), semAct = SEMANAS[Math.max(ultima, 1) - 1];
  const q = normal(rep.filtro), encontrados = q.length >= 2 ? activos.filter(a => normal(nombreCompleto(a) + ' ' + a.curp).includes(q)).sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es')).slice(0, 12) : [];
  const al = alertas(activos);
  cont.innerHTML = `
  ${volver ? '<button type="button" class="btn-texto oscuro" id="t-volver">‹ Volver</button>' : ''}
  <div class="tarjeta">
    <div class="tab-cab"><h2>Tablero de avance</h2><button type="button" class="btn-texto oscuro" id="t-act">Recargar todo</button></div>
    ${selectorPeriodo()}
    <p class="ayuda">${esc(nombrePeriodo(rep.periodo))}. ${estado.sincronizando ? 'Actualizando…' : estado.sincronizado ? 'Al día, se actualiza solo.' : 'Mostrando lo guardado en este teléfono.'}</p>
    <div class="buscar-al"><input id="t-buscar" type="search" class="buscar" placeholder="Buscar alumno por nombre o CURP" value="${esc(rep.filtro)}" aria-label="Buscar alumno">
      ${encontrados.length ? `<div class="resultados">${encontrados.map(a => `<button type="button" data-curp="${a.curp}">${esc(nombreCompleto(a))}<span>${a.grado}.° ${a.grupo}</span></button>`).join('')}</div>` : q.length >= 2 ? '<p class="ayuda">Sin coincidencias.</p>' : ''}</div>
  </div>
  <div class="tarjeta">
    <div class="tab-cab"><h2>Semáforo de la escuela</h2><div class="fila-btn"><button type="button" class="btn oro chico" id="pdf-escuela">PDF de la escuela</button>${estado.rol === 'directivo' ? '<button type="button" class="btn linea chico" id="conc-pdf-esc">Concentrado PDF</button><button type="button" class="btn linea chico" id="conc-xls-esc">Concentrado Excel</button>' : ''}</div></div>
    <div class="cifras"><div><b>${r1(esc0.prom)}</b>promedio</div><div><b>${txtAplic(esc0)}</b>lecturas aplicadas</div><div><b>${pctPart(esc0)}</b>participación</div><div><b>${activos.length}</b>alumnos</div></div>
    <p class="ayuda">Lecturas aplicadas: semanas ya transcurridas que cada grupo ya trabajó (sumando los ${LISTA_GRUPOS.length} grupos). Participación: de los alumnos que debían presentar esas lecturas, cuántos fueron calificados (${esc0.calificadas} de ${esc0.esperadas}); las faltas no bajan el promedio.</p>
    ${barraSemaforo(esc0.conteo)}${leyendaSem(esc0.conteo)}
  </div>
  <div class="tarjeta"><h2>Grupos</h2><div class="g-cards">${LISTA_GRUPOS.map(x => { const st = statsConjunto(activos.filter(a => a.grado === x.grado && a.grupo === x.grupo), semanas);
    return `<button type="button" class="g-card g${x.grado}" data-g="${x.id}"><div class="g-top"><b>${x.grado}.° ${x.grupo}</b><span class="prom ${colorDe(st.prom)}">${r1(st.prom)}</span></div>${barraSemaforo(st.conteo)}
      <span class="ayuda">${st.est.length} alumnos. Aplicadas: ${txtAplic(st)}. Participación: ${pctPart(st)}</span>${lecturasGrupoHTML(x.grado, x.grupo, semanas, true)}${st.debil ? `<span class="ayuda">Criterio más bajo: ${esc(CORTO[st.debil.id].toLowerCase())}</span>` : ''}</button>`; }).join('')}</div></div>
  ${estado.rol === 'directivo' ? `<div class="tarjeta"><h2>Captura de la semana ${semAct.sem}</h2><div class="captura-sem">${[1, 2, 3].map(g => { const l = LECTURAS.find(x => x.grado === g && x.semana === semAct.sem);
    const resp = estado.maestros.filter(m => m.activo !== false && (m.asignaturas || []).includes(l.asignatura) && (m.grados || []).includes(g)).map(m => m.nombre);
    return `<div class="cs"><p class="lec-tit"><span class="etq g${g}">${g}.° grado</span> ${esc(l.titulo)}</p><p class="ayuda">Califica ${esc(l.asignatura)}${resp.length ? `: ${esc(resp.join(', '))}` : ' (sin maestro asignado)'}</p>
      <div class="cs-grupos">${GRUPOS[g].map(gr => { const al2 = alumnosDe(l, g, gr), h = al2.filter(a => { const c = estado.califs[idCalif(a.curp, l.id)]; return hecho(c); }).length;
        return `<span class="cs-g ${al2.length && h === al2.length ? 'lista' : h ? 'parcial' : ''}">${g}.° ${gr}: ${h}/${al2.length}</span>`; }).join('')}</div></div>`; }).join('')}</div></div>` : ''}
  <div class="tarjeta"><h2>Lecturas por recuperar</h2><p class="ayuda">Semanas ya transcurridas que algún grupo no ha trabajado. Desaparecen en cuanto se captura la lectura o se registran sus faltas.</p>${porRecuperarHTML(avanceAplicacion(LISTA_GRUPOS).pendientes)}</div>
  <div class="tarjeta"><h2>Alertas</h2>${al.length ? `<div class="alertas">${al.map(x => `<button type="button" data-curp="${x.a.curp}"><span class="etiqueta ${x.tipo === 'Dos rojos seguidos' ? 'baja' : 'cambio'}">${x.tipo}</span> ${esc(nombreCompleto(x.a))} <span class="ayuda">${x.a.grado}.° ${x.a.grupo}, ${x.det}</span></button>`).join('')}</div>` : '<p class="vacio">Sin alertas por ahora.</p>'}</div>
  <div class="tarjeta"><h2>Evolución del semáforo</h2>${svgEvolucion(evolucion(activos, semanas))}</div>`;
  enlazarPeriodo();
  $('#t-volver')?.addEventListener('click', volver);
  $('#t-act').addEventListener('click', () => { if (confirm('Esto descarga de nuevo todos los datos. Úsalo solo si algo no se ve actualizado. ¿Continuar?')) recargarTodo(); });
  const bus = $('#t-buscar'); bus.addEventListener('input', e => { rep.filtro = e.target.value; refrescar(); const b = $('#t-buscar'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); });
  cont.querySelectorAll('[data-curp]').forEach(b => b.addEventListener('click', () => { rep.vista = 'alumno'; rep.curp = b.dataset.curp; rep.historial = null; refrescar(); scrollTo(0, 0); }));
  cont.querySelectorAll('.g-card').forEach(b => b.addEventListener('click', () => { rep.vista = 'grupo'; rep.grupo = b.dataset.g; refrescar(); scrollTo(0, 0); }));
  $('#pdf-escuela').addEventListener('click', e => generarPDF(e.target, pdfEscuela));
  $('#conc-xls-esc')?.addEventListener('click', () => concentradoExcel(LISTA_GRUPOS, `concentrado-escuela-${slugArch(nombrePeriodo(rep.periodo))}`).catch(x => { console.error(x); aviso('No se pudo generar el Excel.', true); }));
  $('#conc-pdf-esc')?.addEventListener('click', e => generarPDF(e.target, d => pdfConcentrado(d, LISTA_GRUPOS), true));
}

function vistaGrupo(cont) {
  const g = +rep.grupo[0], gr = rep.grupo.slice(1), semanas = semanasDe(rep.periodo);
  const al = estado.alumnos.filter(a => a.estado === 'activo' && a.grado === g && a.grupo === gr).sort(ordenAlumno);
  const st = statsConjunto(al, semanas);
  cont.innerHTML = `<button type="button" class="btn-texto oscuro" id="t-atras">‹ Tablero</button>
  <div class="tarjeta"><div class="tab-cab"><h2>${g}.° ${gr}</h2><div class="fila-btn"><button type="button" class="btn oro chico" id="pdf-grupo">PDF del grupo</button><button type="button" class="btn linea chico" id="conc-pdf">Concentrado PDF</button><button type="button" class="btn linea chico" id="conc-xls">Concentrado Excel</button></div></div>
    ${selectorPeriodo()}<p class="ayuda">${esc(nombrePeriodo(rep.periodo))}.</p>
    <div class="cifras"><div><b>${r1(st.prom)}</b>promedio</div><div><b>${txtAplic(st)}</b>lecturas aplicadas</div><div><b>${pctPart(st)}</b>participación (${st.calificadas} de ${st.esperadas})</div><div><b>${al.length}</b>alumnos</div></div>
    ${barraSemaforo(st.conteo)}${leyendaSem(st.conteo)}</div>
  <div class="tarjeta"><h2>Lecturas del periodo</h2>${lecturasGrupoHTML(g, gr, semanas, false) || '<p class="vacio">No hay lecturas en este periodo.</p>'}</div>
  <div class="tarjeta"><h2>Por criterio</h2>${barrasCriterio(st.criterios)}</div>
  <div class="tabla-envol"><table><thead><tr><th>N.°</th><th>Alumno</th><th>Prom.</th><th class="ocultar-movil">Lecturas</th><th class="ocultar-movil">Faltas</th></tr></thead><tbody>
  ${st.est.map(e => `<tr class="fila-al" data-curp="${e.a.curp}"><td class="num">${e.a.lista}</td><td>${esc(nombreCompleto(e.a))}</td><td><span class="prom ${e.color}">${r1(e.prom)}</span></td><td class="ocultar-movil">${e.cal.length} de ${e.esperadas}</td><td class="ocultar-movil">${e.faltas}</td></tr>`).join('')}
  </tbody></table>${al.length ? '' : '<p class="vacio">Sin alumnos.</p>'}</div>
  <div class="tarjeta" style="margin-top:1rem"><h2>Lecturas por recuperar</h2>${porRecuperarHTML(st.apl.pendientes)}</div>
  <div class="tarjeta"><h2>Evolución del grupo</h2>${svgEvolucion(evolucion(al, semanas))}</div>`;
  enlazarPeriodo();
  $('#t-atras').addEventListener('click', () => { rep.vista = 'resumen'; refrescar(); scrollTo(0, 0); });
  cont.querySelectorAll('.fila-al').forEach(f => f.addEventListener('click', () => { rep.vista = 'alumno'; rep.curp = f.dataset.curp; rep.historial = null; refrescar(); scrollTo(0, 0); }));
  $('#pdf-grupo').addEventListener('click', e => generarPDF(e.target, d => pdfGrupo(d, g, gr)));
  $('#conc-xls').addEventListener('click', () => concentradoExcel([{ grado: g, grupo: gr }], `concentrado-${g}${gr.toLowerCase()}-${slugArch(nombrePeriodo(rep.periodo))}`).catch(x => { console.error(x); aviso('No se pudo generar el Excel.', true); }));
  $('#conc-pdf').addEventListener('click', e => generarPDF(e.target, d => pdfConcentrado(d, [{ grado: g, grupo: gr }]), true));
}

function vistaAlumno(cont) {
  const a = estado.alumnos.find(x => x.curp === rep.curp);
  if (!a) { rep.vista = 'resumen'; return tablero(cont); }
  const semanas = semanasDe(rep.periodo), e = statsAlumno(a, semanas);
  const ini = prom(e.cal.slice(0, 3).map(f => f.c.calificacion)), fin = prom(e.cal.slice(-3).map(f => f.c.calificacion));
  cont.innerHTML = `<button type="button" class="btn-texto oscuro" id="t-atras">‹ Volver</button>
  <div class="tarjeta"><div class="tab-cab"><div><p class="ayuda">${a.grado}.° ${a.grupo}, n.° ${a.lista}</p><h2>${esc(nombreCompleto(a))}</h2></div><span class="prom grande ${e.color}">${r1(e.prom)}</span></div>
    ${selectorPeriodo()}<p class="ayuda">${esc(nombrePeriodo(rep.periodo))}.</p>
    <div class="cifras"><div><b>${e.cal.length}</b>calificadas</div><div><b>${e.faltas}</b>faltas</div><div><b>${e.noEntrego}</b>no entregó</div><div><b>${e.pendientes}</b>sin registro</div></div>
    ${e.cal.length >= 4 ? `<p class="comparacion">Primeras lecturas del periodo: <b>${r1(ini)}</b>. Últimas: <b>${r1(fin)}</b>. ${lecturaTendencia(ini, fin)}</p>` : ''}
    ${observaciones(e.cal).length ? `<p class="ayuda"><b>Comentarios de los docentes:</b> ${observaciones(e.cal).map(([t, n]) => `${esc(t)}${n > 1 ? ` (${n})` : ''}`).join(', ')}</p>` : ''}
    ${segDe(a.curp)?.estado === 'canalizado' ? `<p><span class="etiqueta nuevo">Canalizado a ${esc(segDe(a.curp).destino)} desde ${esc(segDe(a.curp).desde)}</span></p>` : ''}
    <div class="fila-btn"><button type="button" class="btn oro chico" id="pdf-alumno">PDF del alumno</button><button type="button" class="btn linea chico" id="seg-alumno">${segDe(a.curp)?.estado === 'canalizado' ? 'Seguimiento' : 'Canalizar'}</button></div></div>
  <div class="tarjeta"><h2>Trayectoria</h2>${svgTrayectoria(e.cal)}</div>
  <div class="tarjeta"><h2>Por criterio</h2>${barrasCriterio(e.criterios)}</div>
  <div class="tabla-envol"><table><thead><tr><th>Sem.</th><th>Lectura</th><th>Resultado</th></tr></thead><tbody>
  ${e.filas.map(f => `<tr><td class="num">${f.lec.semana}</td><td>${esc(f.lec.titulo)}</td><td>${!f.c ? '<span class="ayuda">Sin registro</span>' : f.c.estado === 'calificado' ? `<span class="prom ${colorDe(f.c.calificacion)}">${r1(f.c.calificacion)}</span>` : `<span class="etiqueta">${f.c.estado === 'falta' ? 'No asistió' : 'No entregó'}</span>`}</td></tr>`).join('')}
  </tbody></table></div>`;
  enlazarPeriodo();
  $('#t-atras').addEventListener('click', () => { rep.vista = rep.grupo ? 'grupo' : 'resumen'; refrescar(); scrollTo(0, 0); });
  $('#pdf-alumno').addEventListener('click', ev => generarPDF(ev.target, d => pdfAlumno(d, a)));
  $('#seg-alumno').addEventListener('click', () => abrirSeguimiento(a.curp));
}

/* ---------- PDF ---------- */
let logoBytes = null;
async function generarPDF(boton, llenar, horizontal = false) {
  if (typeof PDFLib === 'undefined') { aviso('No se pudo cargar la herramienta de PDF. Revisa la conexión.', true); return; }
  const txt = boton.textContent; boton.disabled = true; boton.textContent = 'Generando…';
  try {
    if (!logoBytes) logoBytes = await fetch('logo-escuela.jpg').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
    const d = await DocPDF.crear(horizontal);
    const nombre = await llenar(d);
    const bytes = await d.terminar();
    descargar(nombre, new Blob([bytes], { type: 'application/pdf' }));
    aviso('PDF descargado.');
  } catch (e) { console.error(e); aviso('No se pudo generar el PDF.', true); }
  boton.disabled = false; boton.textContent = txt;
}
const limpiarPDF = t => String(t ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, '');
const rgbHex = h => PDFLib.rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);

class DocPDF {
  static async crear(horizontal = false, lema = null) {
    const d = new DocPDF(); const { PDFDocument, StandardFonts } = PDFLib;
    d.pdf = await PDFDocument.create(); d.pdf.setTitle('Raíces y Estrellas'); d.pdf.setAuthor('EST 17 Turno Vespertino');
    d.f = await d.pdf.embedFont(StandardFonts.Helvetica); d.fb = await d.pdf.embedFont(StandardFonts.HelveticaBold);
    d.logo = logoBytes ? await d.pdf.embedJpg(logoBytes) : null;
    d.lema = lema; d.W = horizontal ? 792 : 612; d.H = horizontal ? 612 : 792; d.M = 46; d.pagina(); return d;
  }
  pagina() {
    this.p = this.pdf.addPage([this.W, this.H]); let y = this.H - this.M;
    if (this.logo) this.p.drawImage(this.logo, { x: this.M, y: y - 50, width: 43, height: 50 });
    const x = this.M + (this.logo ? 54 : 0);
    this.t('Escuela Secundaria Técnica N.° 17, Turno Vespertino', x, y - 12, 11.5, true);
    this.t('C.C.T. 04DST0017E. San Francisco de Campeche, Campeche', x, y - 26, 8.5, false, '#5B4E40');
    this.t(this.lema || `Raíces y Estrellas. Estrategia para la Comprensión Lectora, ciclo escolar ${CICLO}`, x, y - 38, 8.5, false, '#5B4E40');
    this.p.drawLine({ start: { x: this.M, y: y - 58 }, end: { x: this.W - this.M, y: y - 58 }, thickness: 1.2, color: rgbHex('#16213F') });
    this.y = y - 78;
  }
  t(s, x, y, size = 10, bold = false, color = '#1E1A16') { this.p.drawText(limpiarPDF(s), { x, y, size, font: bold ? this.fb : this.f, color: rgbHex(color) }); }
  ancho(s, size, bold) { return (bold ? this.fb : this.f).widthOfTextAtSize(limpiarPDF(s), size); }
  asegurar(h) { if (this.y - h < this.M + 20) this.pagina(); }
  lineas(s, size, max, bold) {
    const out = []; let cur = '';
    limpiarPDF(s).split(/\s+/).forEach(w => { const prueba = cur ? cur + ' ' + w : w; if (this.ancho(prueba, size, bold) > max && cur) { out.push(cur); cur = w; } else cur = prueba; });
    if (cur) out.push(cur); return out;
  }
  titulo(s, size = 17) { this.asegurar(size + 12); this.lineas(s, size, this.W - 2 * this.M, true).forEach(l => { this.t(l, this.M, this.y, size, true, '#16213F'); this.y -= size + 4; }); this.y -= 4; }
  subtitulo(s, espacio = 60) { this.asegurar(espacio); this.y -= 6; this.t(s, this.M, this.y, 12, true, '#16213F'); this.y -= 16; }
  parrafo(s, size = 10, color = '#1E1A16') { this.lineas(s, size, this.W - 2 * this.M).forEach(l => { this.asegurar(size + 4); this.t(l, this.M, this.y, size, false, color); this.y -= size + 4; }); this.y -= 4; }
  cifras(items) {
    this.asegurar(46); const w = (this.W - 2 * this.M) / items.length;
    items.forEach(([v, et], i) => { const x = this.M + i * w; this.p.drawRectangle({ x: x + 2, y: this.y - 34, width: w - 4, height: 40, color: rgbHex('#F6EEDC') });
      this.t(v, x + 10, this.y - 14, 16, true, '#16213F'); this.t(et, x + 10, this.y - 28, 8.5, false, '#5B4E40'); });
    this.y -= 50;
  }
  semaforo(conteo) {
    this.asegurar(44); const w = this.W - 2 * this.M, tot = COLORES.reduce((s, c) => s + conteo[c], 0); let x = this.M;
    if (!tot) { this.p.drawRectangle({ x, y: this.y - 14, width: w, height: 14, color: rgbHex('#EFE6D3') }); }
    else COLORES.forEach(c => { if (!conteo[c]) return; const ww = w * conteo[c] / tot; this.p.drawRectangle({ x, y: this.y - 14, width: ww, height: 14, color: rgbHex(HEX[c]) }); x += ww; });
    this.y -= 28; x = this.M;
    [...COLORES, ...(conteo.gris ? ['gris'] : [])].forEach(c => { this.p.drawRectangle({ x, y: this.y - 1, width: 8, height: 8, color: rgbHex(HEX[c]) }); const s = `${NOMBRE_COLOR[c]}: ${conteo[c]}`; this.t(s, x + 12, this.y, 9); x += this.ancho(s, 9) + 26; });
    this.y -= 18;
  }
  criterios(cr) {
    CRIT.forEach(k => { this.asegurar(18); const v = cr[k.id], bx = this.M + 190, bw = this.W - 2 * this.M - 230;
      this.t(k.nombre.split(' (')[0], this.M, this.y, 9);
      this.p.drawRectangle({ x: bx, y: this.y - 2, width: bw, height: 10, color: rgbHex('#EFE6D3') });
      if (v) this.p.drawRectangle({ x: bx, y: this.y - 2, width: bw * v / 4, height: 10, color: rgbHex(v >= 3.4 ? HEX.verde : v >= 2.8 ? HEX.amarillo : v >= 2.4 ? HEX.azul : HEX.rojo) });
      this.t(v == null ? '—' : v.toFixed(1), bx + bw + 8, this.y, 9, true); this.y -= 17; });
    this.y -= 4;
  }
  tabla(cols, filas) {
    const alto = 17, fila = (vals, cab, par) => {
      if (this.y - alto < this.M + 20) { this.pagina(); fila(cols.map(c => c.t), true); }
      let x = this.M;
      if (cab) this.p.drawRectangle({ x: this.M, y: this.y - 5, width: this.W - 2 * this.M, height: alto, color: rgbHex('#16213F') });
      else if (par) this.p.drawRectangle({ x: this.M, y: this.y - 5, width: this.W - 2 * this.M, height: alto, color: rgbHex('#FBF6EA') });
      vals.forEach((v, i) => { const c = cols[i], w = c.w;
        if (!cab && v && typeof v === 'object') { this.p.drawRectangle({ x: x + 2, y: this.y - 3, width: w - 8, height: 13, color: rgbHex(HEX[v.color] || HEX.gris) }); this.t(v.t, x + 6, this.y, 9, true, v.color === 'amarillo' ? '#1E1A16' : '#FFFFFF'); }
        else { let s = String(v ?? ''); while (s.length > 3 && this.ancho(s, 9, cab) > w - 8) s = s.slice(0, -2) + '…';
          this.t(s, c.der ? x + w - 6 - this.ancho(s, 9, cab) : x + 4, this.y, 9, cab, cab ? '#FFFFFF' : '#1E1A16'); }
        x += w; });
      this.y -= alto;
    };
    this.asegurar(alto * 3); fila(cols.map(c => c.t), true); filas.forEach((f, i) => fila(f, false, i % 2)); this.y -= 8;
  }
  // Tabla con texto que se acomoda en varios renglones (cols: [{t, w}] con w en puntos; la última toma el resto).
  tablaW(cols, filas, size = 8.5) {
    const tot = this.W - 2 * this.M, fijo = cols.slice(0, -1).reduce((a, c) => a + c.w, 0), ws = cols.map((c, i) => i < cols.length - 1 ? c.w : tot - fijo), lh = size + 2.5;
    const fila = (vals, cab, par) => {
      const ls = vals.map((v, i) => this.lineas(String(v ?? ''), size, ws[i] - 7, cab)), h = Math.max(1, ...ls.map(l => l.length)) * lh + 6;
      if (this.y - h < this.M + 20) { this.pagina(); if (!cab) fila(cols.map(c => c.t), true); }
      if (cab) this.p.drawRectangle({ x: this.M, y: this.y - h + 9, width: tot, height: h, color: rgbHex('#16213F') });
      else if (par) this.p.drawRectangle({ x: this.M, y: this.y - h + 9, width: tot, height: h, color: rgbHex('#FBF6EA') });
      let x = this.M; ls.forEach((l, i) => { l.forEach((t, j) => this.t(t, x + 4, this.y - j * lh, size, cab, cab ? '#FFFFFF' : '#1E1A16')); x += ws[i]; });
      this.p.drawLine({ start: { x: this.M, y: this.y - h + 9 }, end: { x: this.M + tot, y: this.y - h + 9 }, thickness: .4, color: rgbHex('#CDBB98') });
      this.y -= h;
    };
    this.asegurar(lh * 4); fila(cols.map(c => c.t), true); filas.forEach((f, i) => fila(f, false, i % 2)); this.y -= 8;
  }
  trayectoria(cal) {
    const h = 150; this.asegurar(h + 20); const L = this.M + 22, R = this.W - this.M, T = this.y, B = this.y - h + 16;
    const yv = v => B + (T - B) * (v - 2) / 8, n = cal.length, xv = i => n === 1 ? (L + R) / 2 : L + (R - L) * i / (n - 1);
    [[8.5, 10, 'verde'], [7, 8.5, 'amarillo'], [6, 7, 'azul'], [2, 6, 'rojo']].forEach(([a, b, c]) => this.p.drawRectangle({ x: L, y: yv(a), width: R - L, height: yv(b) - yv(a), color: rgbHex(HEX[c]), opacity: 0.13 }));
    [2.5, 6, 7, 8.5, 10].forEach(v => this.t(String(v), this.M, yv(v) - 3, 8, false, '#5B4E40'));
    for (let i = 1; i < n; i++) this.p.drawLine({ start: { x: xv(i - 1), y: yv(cal[i - 1].c.calificacion) }, end: { x: xv(i), y: yv(cal[i].c.calificacion) }, thickness: 1.6, color: rgbHex('#16213F') });
    cal.forEach((f, i) => { this.p.drawCircle({ x: xv(i), y: yv(f.c.calificacion), size: 4, color: rgbHex(HEX[colorDe(f.c.calificacion)]), borderColor: rgbHex('#FFFFFF'), borderWidth: 1 });
      const s = String(f.lec.semana); this.t(s, xv(i) - this.ancho(s, 7.5) / 2, B - 12, 7.5, false, '#5B4E40'); });
    this.y = B - 26; this.t('Semana del ciclo', (L + R) / 2 - 30, this.y + 2, 7.5, false, '#5B4E40'); this.y -= 12;
  }
  evolucion(ev) {
    if (!ev.length) { this.parrafo('Sin semanas calificadas en el periodo.'); return; }
    const h = 120; this.asegurar(h + 20); const L = this.M, R = this.W - this.M, B = this.y - h + 14, paso = (R - L) / ev.length, bw = Math.min(24, paso - 4);
    ev.forEach((c, i) => { const tot = c.verde + c.amarillo + c.azul + c.rojo; let y = B; const x = L + i * paso + (paso - bw) / 2;
      ['rojo', 'azul', 'amarillo', 'verde'].forEach(k => { const hh = (h - 24) * c[k] / tot; if (hh) { this.p.drawRectangle({ x, y, width: bw, height: hh, color: rgbHex(HEX[k]) }); y += hh; } });
      const s = String(c.sem); this.t(s, x + bw / 2 - this.ancho(s, 7.5) / 2, B - 11, 7.5, false, '#5B4E40'); });
    this.y = B - 26; this.parrafo('Proporción de alumnos en cada color por semana del ciclo.', 8, '#5B4E40');
  }
  firmas(otras = null) {
    const f = estado.config || {}, ps = otras || [[f.director || 'Aurelio May Euan', f.cargoDirector || 'Director'], [f.subdirector || 'Jesús Rodríguez García', f.cargoSubdirector || 'Subdirector del Turno Vespertino']];
    this.asegurar(90); this.y -= 50; const w = (this.W - 2 * this.M) / 2;
    ps.forEach(([n, c], i) => { const cx = this.M + w * i + w / 2;
      this.p.drawLine({ start: { x: cx - 95, y: this.y + 12 }, end: { x: cx + 95, y: this.y + 12 }, thickness: 0.8, color: rgbHex('#1E1A16') });
      this.t(n, cx - this.ancho(n, 9.5, true) / 2, this.y, 9.5, true); this.t(c, cx - this.ancho(c, 8.5) / 2, this.y - 12, 8.5, false, '#5B4E40'); });
    this.y -= 30;
  }
  async terminar() {
    const ps = this.pdf.getPages(), hoy = `Generado el ${fechaLarga(new Date())}`;
    ps.forEach((p, i) => { const s = `Página ${i + 1} de ${ps.length}`;
      p.drawText(limpiarPDF(hoy), { x: this.M, y: 26, size: 7.5, font: this.f, color: rgbHex('#8A7D6E') });
      p.drawText(s, { x: this.W - this.M - this.f.widthOfTextAtSize(s, 7.5), y: 26, size: 7.5, font: this.f, color: rgbHex('#8A7D6E') }); });
    return this.pdf.save();
  }
}
const slugArch = t => normal(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function pdfAlumno(d, a) {
  const semanas = semanasDe(rep.periodo), e = statsAlumno(a, semanas);
  d.titulo(`Reporte de comprensión lectora: ${nombreCompleto(a)}`, 15);
  d.parrafo(`${NOM_GRADO[a.grado]}, grupo ${a.grupo}, número de lista ${a.lista}. CURP ${a.curp}. ${nombrePeriodo(rep.periodo)}.`, 9.5, '#5B4E40');
  d.cifras([[r1(e.prom), 'Promedio'], [NOMBRE_COLOR[e.color], 'Semáforo'], [`${e.cal.length} de ${e.esperadas}`, 'Lecturas calificadas'], [String(e.faltas + e.noEntrego), 'Faltas o sin entregar']]);
  if (e.cal.length >= 4) { const ini = prom(e.cal.slice(0, 3).map(f => f.c.calificacion)), fin = prom(e.cal.slice(-3).map(f => f.c.calificacion));
    d.parrafo(`Promedio de sus primeras lecturas del periodo: ${r1(ini)}. De las más recientes: ${r1(fin)}. ${lecturaTendencia(ini, fin)}`); }
  d.subtitulo('Trayectoria', 180); if (e.cal.length) d.trayectoria(e.cal); else d.parrafo('Aún no tiene lecturas calificadas en este periodo.');
  d.subtitulo('Desempeño por criterio (1 a 4)'); d.criterios(e.criterios);
  const obs = observaciones(e.cal); if (obs.length) d.parrafo(`Comentarios de los docentes: ${obs.map(([t, n]) => `${t}${n > 1 ? ` (${n})` : ''}`).join(', ')}.`, 9.5);
  const sg = segDe(a.curp); if (sg && sg.estado === 'canalizado') d.parrafo(`En seguimiento: canalizado a ${sg.destino} desde el ${sg.desde}.`, 9.5);
  d.subtitulo('Detalle por lectura');
  d.tabla([{ t: 'Sem.', w: 36 }, { t: 'Lectura', w: 290 }, { t: 'Puntos', w: 54, der: true }, { t: 'Resultado', w: 140 }],
    e.filas.map(f => [f.lec.semana, f.lec.titulo, f.c?.estado === 'calificado' ? `${f.c.puntos}/20` : '', !f.c ? 'Sin registro' : f.c.estado === 'calificado' ? { t: `${r1(f.c.calificacion)}  ${NOMBRE_COLOR[colorDe(f.c.calificacion)]}`, color: colorDe(f.c.calificacion) } : f.c.estado === 'falta' ? 'No asistió' : 'No entregó']));
  return `reporte-${slugArch(nombreCompleto(a))}.pdf`;
}
function pdfGrupo(d, g, gr) {
  const semanas = semanasDe(rep.periodo), al = estado.alumnos.filter(a => a.estado === 'activo' && a.grado === g && a.grupo === gr).sort(ordenAlumno), st = statsConjunto(al, semanas);
  d.titulo(`Reporte del grupo ${g}.° ${gr}`); d.parrafo(`${nombrePeriodo(rep.periodo)}. ${al.length} alumnos activos.`, 9.5, '#5B4E40');
  d.cifras([[r1(st.prom), 'Promedio del grupo'], [txtAplic(st), 'Lecturas aplicadas'], [pctPart(st), 'Participación'], [String(st.conteo.verde), 'En verde'], [String(st.conteo.rojo), 'En rojo']]);
  d.parrafo(`Lecturas aplicadas: semanas transcurridas del periodo que el grupo ya trabajó. Participación: ${st.calificadas} de ${st.esperadas} lecturas esperadas fueron calificadas; las faltas y hojas no entregadas no cuentan en el promedio.`, 8.5, '#5B4E40');
  d.subtitulo('Semáforo del grupo'); d.semaforo(st.conteo);
  d.subtitulo('Desempeño por criterio (1 a 4)'); d.criterios(st.criterios);
  if (st.debil) d.parrafo(`Criterio con menor desempeño: ${st.debil.nombre}. Se sugiere reforzarlo en las próximas sesiones.`);
  if (st.apl.pendientes.length) { d.subtitulo('Lecturas por recuperar');
    d.tabla([{ t: 'Sem.', w: 40 }, { t: 'Lectura', w: 330 }, { t: 'Califica', w: 150 }], st.apl.pendientes.sort((a, b) => a.lec.semana - b.lec.semana).map(p => [p.lec.semana, p.lec.titulo, p.lec.asignatura])); }
  d.subtitulo('Alumnos');
  d.tabla([{ t: 'N.°', w: 30 }, { t: 'Alumno', w: 250 }, { t: 'Promedio', w: 96 }, { t: 'Calificadas', w: 74, der: true }, { t: 'Faltas', w: 70, der: true }],
    st.est.map(e => [e.a.lista, nombreCompleto(e.a), e.prom == null ? 'Sin datos' : { t: `${r1(e.prom)}  ${NOMBRE_COLOR[e.color]}`, color: e.color }, `${e.cal.length} de ${e.esperadas}`, e.faltas + e.noEntrego]));
  const al2 = alertas(al); if (al2.length) { d.subtitulo('Alumnos que requieren atención'); al2.forEach(x => d.parrafo(`${nombreCompleto(x.a)}: ${x.tipo.toLowerCase()} (${x.det}).`, 9.5)); }
  d.subtitulo('Evolución del semáforo', 150); d.evolucion(evolucion(al, semanas));
  d.firmas();
  return `reporte-grupo-${g}${gr.toLowerCase()}-${slugArch(nombrePeriodo(rep.periodo))}.pdf`;
}
function pdfEscuela(d) {
  const semanas = semanasDe(rep.periodo), activos = estado.alumnos.filter(a => a.estado === 'activo'), st = statsConjunto(activos, semanas);
  d.titulo('Reporte general de la escuela'); d.parrafo(`${nombrePeriodo(rep.periodo)}. ${activos.length} alumnos activos en ${LISTA_GRUPOS.length} grupos.`, 9.5, '#5B4E40');
  d.cifras([[r1(st.prom), 'Promedio general'], [txtAplic(st), 'Lecturas aplicadas'], [pctPart(st), 'Participación'], [String(st.conteo.verde), 'En verde'], [String(st.conteo.rojo), 'En rojo']]);
  d.parrafo(`Lecturas aplicadas: suma de las semanas transcurridas que cada grupo ya trabajó. Participación: ${st.calificadas} de ${st.esperadas} lecturas esperadas fueron calificadas; las faltas no cuentan en el promedio.`, 8.5, '#5B4E40');
  d.subtitulo('Semáforo de la escuela'); d.semaforo(st.conteo);
  d.subtitulo('Comparativo de grupos');
  d.tabla([{ t: 'Grupo', w: 42 }, { t: 'Alumnos', w: 52, der: true }, { t: 'Promedio', w: 82 }, { t: 'Verde', w: 36, der: true }, { t: 'Amarillo', w: 48, der: true }, { t: 'Azul', w: 32, der: true }, { t: 'Rojo', w: 32, der: true }, { t: 'Aplicadas', w: 52, der: true }, { t: 'Particip.', w: 50, der: true }, { t: 'Criterio más bajo', w: 94 }],
    LISTA_GRUPOS.map(x => { const s = statsConjunto(activos.filter(a => a.grado === x.grado && a.grupo === x.grupo), semanas);
      return [`${x.grado}.° ${x.grupo}`, s.est.length, s.prom == null ? 'Sin datos' : { t: `${r1(s.prom)}  ${NOMBRE_COLOR[colorDe(s.prom)]}`, color: colorDe(s.prom) }, s.conteo.verde, s.conteo.amarillo, s.conteo.azul, s.conteo.rojo, txtAplic(s), pctPart(s), s.debil ? CORTO[s.debil.id] : '—']; }));
  const pend = avanceAplicacion(LISTA_GRUPOS, semanas).pendientes;
  if (pend.length) { d.subtitulo('Lecturas por recuperar'); const porLec = {}; pend.forEach(p => { (porLec[p.lec.id] ||= { lec: p.lec, g: [] }).g.push(`${p.grado}.° ${p.grupo}`); });
    d.tabla([{ t: 'Sem.', w: 36 }, { t: 'Lectura', w: 250 }, { t: 'Grupos', w: 120 }, { t: 'Califica', w: 114 }], Object.values(porLec).sort((a, b) => a.lec.grado - b.lec.grado || a.lec.semana - b.lec.semana).map(x => [x.lec.semana, x.lec.titulo, x.g.join(', '), x.lec.asignatura])); }
  d.subtitulo('Desempeño por criterio en la escuela (1 a 4)'); d.criterios(st.criterios);
  d.subtitulo('Evolución del semáforo', 150); d.evolucion(evolucion(activos, semanas));
  const al = alertas(activos); if (al.length) { d.subtitulo('Alumnos que requieren atención');
    d.tabla([{ t: 'Alumno', w: 250 }, { t: 'Grupo', w: 60 }, { t: 'Alerta', w: 120 }, { t: 'Detalle', w: 90 }], al.map(x => [nombreCompleto(x.a), `${x.a.grado}.° ${x.a.grupo}`, x.tipo, x.det])); }
  d.firmas();
  return `reporte-escuela-${slugArch(nombrePeriodo(rep.periodo))}.pdf`;
}

/* ==================== Funciones nuevas: revisión, seguimiento, análisis, concentrado y apoyos docentes ==================== */

/* ---------- Envío pendiente (sin señal) ---------- */
estado.porEnviar = 0;
function pintarEnvio(recien) {
  let el = document.getElementById('envio');
  if (!el) { el = document.createElement('span'); el.id = 'envio'; el.className = 'envio'; const cab = document.getElementById('cab-usuario'); if (!cab) return; cab.prepend(el); }
  clearTimeout(pintarEnvio.t);
  if (estado.porEnviar > 0) { el.textContent = `⏳ ${estado.porEnviar} por enviar`; el.className = 'envio pend'; el.hidden = false; }
  else if (recien) { el.textContent = '✅ Todo enviado'; el.className = 'envio ok'; el.hidden = false; pintarEnvio.t = setTimeout(() => { el.hidden = true; }, 3500); }
  else el.hidden = true;
}
function enviar(promesa, n = 1) {
  estado.porEnviar += n; pintarEnvio();
  return Promise.resolve(promesa).finally(() => { estado.porEnviar = Math.max(0, estado.porEnviar - n); pintarEnvio(true); });
}

/* ---------- Etiquetas rápidas y sugerencias de refuerzo ---------- */
const observaciones = cal => { const c = {}; cal.forEach(f => (f.c.etiquetas || []).forEach(t => { c[t] = (c[t] || 0) + 1; })); return Object.entries(c).sort((a, b) => b[1] - a[1]); };
const ETIQUETAS = [
  { t: 'Buena inferencia', b: true }, { t: 'Opinión bien argumentada', b: true }, { t: 'Respuestas completas', b: true },
  { t: 'Respuestas incompletas', b: false }, { t: 'No justifica con el texto', b: false }, { t: 'Cuidar ortografía', b: false }, { t: 'Letra poco legible', b: false }];
const SUGERENCIAS = {
  literal: ['Antes de responder, pide que subrayen en el texto la frase exacta que contesta cada pregunta.', 'Juego de "verdadero o falso" de 5 datos del texto en voz alta, al inicio de la clase.', 'Que expliquen con sus palabras qué pasó al inicio, en medio y al final.'],
  inferencial: ['Lee el texto en partes y pregunta "¿qué crees que pasará?" antes de continuar.', 'Pregunta siempre "¿por qué crees que…?" y pide una pista del texto que lo demuestre.', 'Muestra una imagen o situación y que deduzcan qué ocurrió antes y qué ocurrirá después.'],
  critico: ['Plantea un dilema del texto ("¿hizo bien el personaje?") y que voten y argumenten en parejas.', 'Pide relacionar la lectura con algo que les haya pasado o que vean en su comunidad.', 'Usa la fórmula "Opino que… porque…" como inicio obligatorio de sus respuestas.'],
  central: ['Al terminar la lectura, que la resuman en una sola oración de no más de 15 palabras.', 'Que propongan otro título para el texto y expliquen por qué.', 'En fábulas, ocultar la respuesta y que justifiquen con tres pistas antes de revelarla.'],
  escrita: ['Modela en el pizarrón una respuesta completa: repetir la pregunta, responder y dar una razón.', 'Revisión en parejas: cada quien corrige una respuesta del compañero antes de entregar.', 'Dicta 3 palabras del texto con dificultad ortográfica y revísenlas juntos.'],
};

/* ---------- Resumen del grupo al terminar de calificar ---------- */
function resumenGrupo(lec, g, gr) {
  const al = alumnosDe(lec, g, gr), cs = al.map(a => ({ a, c: califDe(a.curp, lec.id) }));
  const cal = cs.filter(x => x.c?.estado === 'calificado');
  const p = prom(cal.map(x => x.c.calificacion)), conteo = { verde: 0, amarillo: 0, azul: 0, rojo: 0 };
  cal.forEach(x => conteo[colorDe(x.c.calificacion)]++);
  const crit = Object.fromEntries(CRIT.map(k => [k.id, prom(cal.map(x => x.c.niveles?.[k.id]).filter(Boolean))]));
  const debil = CRIT.filter(k => crit[k.id] != null).sort((x, y) => crit[x.id] - crit[y.id])[0];
  const rojos = cal.filter(x => x.c.calificacion < 6).map(x => nombreCompleto(x.a));
  const faltas = cs.filter(x => x.c && x.c.estado !== 'calificado').length;
  abrirModal(`Resumen de ${g}.° ${gr}`, `
    <p class="ayuda">${esc(lec.titulo)}. ${cal.length} calificados${faltas ? `, ${faltas} faltas o sin entregar` : ''}${cal.length + faltas < al.length ? `, ${al.length - cal.length - faltas} pendientes` : ''}.</p>
    <div class="cifras"><div><b class="prom ${colorDe(p)}">${r1(p)}</b>promedio</div></div>
    ${barraSemaforo(conteo)}${leyendaSem(conteo)}
    <h3 style="margin-top:1rem">Por criterio</h3>${barrasCriterio(crit)}
    ${debil ? `<div class="sugerencias"><h3>Para reforzar: ${esc(CORTO[debil.id].toLowerCase())}</h3><ul>${SUGERENCIAS[debil.id].map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    ${rojos.length ? `<h3>Alumnos en rojo (${rojos.length})</h3><p class="ayuda">${rojos.map(esc).join(', ')}</p>` : ''}
    <button type="button" class="btn oro" id="res-ok" style="margin-top:1rem">Entendido</button>`);
  $('#res-ok').addEventListener('click', cerrarModal);
}

/* ---------- Guía de la sesión (Integración Curricular) ---------- */
function guiaSesion(lec) {
  const clave = estado.clavesMap[lec.id];
  abrirModal('Guía de la sesión', `
    <div class="hoja-dice"><span>${NOM_GRADO[lec.grado]}, semana ${lec.semana}</span><b>${esc(lec.titulo)}</b></div>
    <ol class="guia">
      <li><b>Lectura en silencio</b> · 5 min, individual.</li>
      <li><b>Lectura en voz alta</b> · 5 min, guiada por ti o por parejas.</li>
      <li><b>Preguntas</b> · 10 min, individual o en parejas.</li>
      <li><b>Puesta en común</b> · 2 o 3 alumnos comparten; confirma la respuesta${lec.grado === 1 ? ' (en fábulas, revélala al final)' : ''}.</li>
      <li><b>Entrega</b> · recoge las hojas en orden de lista y registra las faltas.</li>
    </ol>
    <details class="desp"><summary>Texto de la lectura</summary><p class="texto-lec">${esc(lec.texto)}</p></details>
    <details class="desp" open><summary>Preguntas</summary><ol>${lec.preguntas.map(q => `<li>${esc(q)}</li>`).join('')}</ol></details>
    <details class="desp clave" open><summary>Clave para la puesta en común</summary>${!clave ? '<p class="ayuda">La dirección aún no carga las claves.</p>' : clave.respuesta ? `<p><b>Respuesta:</b> ${esc(clave.respuesta)}</p><p><b>Moraleja:</b> ${esc(clave.moraleja)}</p>` : `<p><b>Enseñanza:</b> ${esc(clave.ensenanza)}</p>`}</details>`);
}

/* ---------- Ayuda ---------- */
function ayudaDocente() {
  abrirModal('¿Cómo se usa?', `
    <div class="ayuda-pasos">
      <section><h3>1. Si aplicas la lectura (Integración Curricular)</h3><p>En <b>¿Qué lectura vas a aplicar?</b> elige la lectura por su título. Toca <b>Hojas</b> para imprimir (salen con nombre y número de lista), <b>Guía</b> para tener los pasos y la clave en clase, y al terminar <b>Faltas</b> para marcar quién no estuvo. Entrega las hojas en orden de lista al maestro que califica.</p></section>
      <section><h3>2. Si calificas</h3><p>En <b>¿Qué lectura vas a calificar?</b> elige la que tenga <b>el mismo título que las hojas</b>. Toca el grupo y, por cada alumno, un nivel del 4 al 1 en los cinco criterios. Al tocar el quinto se guarda solo y pasa al siguiente. Usa <b>No asistió</b> o <b>No entregó</b> cuando corresponda; no bajan el promedio.</p></section>
      <section><h3>3. Si te equivocas</h3><p>Toca el número del alumno en la tira de arriba y cambia el nivel, o toca <b>Quitar</b>. Todo cambio queda registrado.</p></section>
      <section><h3>4. Sin señal</h3><p>Puedes calificar sin internet. Arriba verás <b>⏳ por enviar</b>; cuando vuelva la señal se envía solo y cambia a <b>✅ Todo enviado</b>. No cierres sesión ni borres los datos del navegador mientras haya pendientes.</p></section>
      <section><h3>5. Consultar</h3><p>Con <b>Consultar alumnos, semáforo y reportes</b> ves el avance de cualquier alumno y descargas su reporte en PDF.</p></section>
    </div>`);
}

/* ---------- Avisos de la dirección ---------- */
const avisosActivos = () => (estado.config?.avisos || []).filter(a => !a.hasta || a.hasta >= hoyISO());
const avisosHTML = () => avisosActivos().map(a => `<div class="aviso-dir"><b>📢 Aviso de la dirección</b><p>${esc(a.texto)}</p></div>`).join('');

/* ---------- Seguimiento de alumnos canalizados ---------- */
const DESTINOS = ['Tutoría', 'Trabajo Social', 'USAER', 'Orientación', 'Padres de familia', 'Otro'];
const segDe = curp => estado.seg?.[curp];
function tendenciaDesde(a, desde) {
  const cal = statsAlumno(a, new Set(SEMANAS.map(s => s.sem))).cal;
  const antes = cal.filter(f => SEMANAS[f.lec.semana - 1].fin < desde), despues = cal.filter(f => SEMANAS[f.lec.semana - 1].fin >= desde);
  return { antes: prom(antes.slice(-3).map(f => f.c.calificacion)), despues: prom(despues.map(f => f.c.calificacion)), n: despues.length };
}
function abrirSeguimiento(curp) {
  const a = estado.alumnos.find(x => x.curp === curp); if (!a) return;
  const s = segDe(curp), t = s ? tendenciaDesde(a, s.desde) : null;
  abrirModal(`Seguimiento: ${nombreCompleto(a)}`, `
    <p><span class="etiqueta">${a.grado}.° ${esc(a.grupo)}</span> ${s ? `<span class="etiqueta ${s.estado === 'cerrado' ? '' : 'cambio'}">${s.estado === 'cerrado' ? 'Seguimiento cerrado' : `Canalizado a ${esc(s.destino)}`}</span>` : '<span class="etiqueta">Sin canalizar</span>'}</p>
    ${s ? `<p class="ayuda">Desde el ${esc(s.desde)}. Promedio antes: <b>${r1(t.antes)}</b>. Después: <b>${r1(t.despues)}</b>${t.n ? ` (${t.n} lecturas)` : ' (aún sin lecturas nuevas)'}. ${t.antes != null && t.despues != null ? (t.despues > t.antes ? '📈 Va mejorando.' : t.despues < t.antes ? '📉 Sigue bajando.' : 'Se mantiene.') : ''}</p>
      <h3>Notas</h3><ul class="notas">${(s.notas || []).slice().reverse().map(n => `<li><span class="ayuda">${esc(n.fecha)} · ${esc(n.quien)}</span>${esc(n.texto)}</li>`).join('') || '<li class="ayuda">Sin notas.</li>'}</ul>` : ''}
    <form id="f-seg" novalidate>
      ${!s || s.estado === 'cerrado' ? `<div class="campo"><label for="sg-dest">Canalizar a</label><select id="sg-dest">${DESTINOS.map(d => `<option>${d}</option>`).join('')}</select></div>` : ''}
      <div class="campo"><label for="sg-nota">${s && s.estado !== 'cerrado' ? 'Agregar nota de seguimiento' : 'Motivo o nota'}</label><textarea id="sg-nota" rows="3" placeholder="Por ejemplo: se habló con la madre; se acordó leer 15 minutos diarios en casa."></textarea></div>
      <div class="fila-btn"><button class="btn oro" type="submit">${!s || s.estado === 'cerrado' ? 'Canalizar' : 'Guardar nota'}</button>
      ${s && s.estado !== 'cerrado' ? '<button type="button" class="btn linea" id="sg-cerrar">Cerrar seguimiento</button>' : ''}</div>
    </form>
    <p style="margin-top:.8rem"><button type="button" class="btn-texto oscuro" id="sg-ficha">Ver ficha y trayectoria del alumno</button></p>`);
  const guardar = async datos => {
    const nuevo = { curp, ...(s || {}), ...datos, actualizado: serverTimestamp() };
    mem.seguimiento.docs[curp] = { ...nuevo, actualizado: null }; SYNC[5].aplicar(mem.seguimiento.docs); guardarLocal('seguimiento');
    try { await enviar(setDoc(doc(db, 'seguimiento', curp), nuevo)); } catch (e) { console.error(e); aviso('No se pudo guardar. Revisa que las reglas de seguridad estén actualizadas.', true); }
    refrescar();
  };
  const nota = () => { const t = $('#sg-nota').value.trim(); return t ? [{ fecha: hoyISO(), quien: estado.nombre || 'Directivo', texto: t }] : []; };
  $('#f-seg').addEventListener('submit', async e => {
    e.preventDefault();
    if (!s || s.estado === 'cerrado') { const dest = $('#sg-dest').value; await guardar({ estado: 'canalizado', destino: dest, desde: hoyISO(), notas: [...(s?.notas || []), { fecha: hoyISO(), quien: estado.nombre || 'Directivo', texto: `Canalizado a ${dest}.` }, ...nota()] }); bitacora('alumno canalizado', `${nombreCompleto(a)} a ${dest}`); aviso('Alumno canalizado.'); }
    else { const n = nota(); if (!n.length) { aviso('Escribe la nota.', true); return; } await guardar({ notas: [...(s.notas || []), ...n] }); aviso('Nota guardada.'); }
    cerrarModal();
  });
  $('#sg-cerrar')?.addEventListener('click', async () => { await guardar({ estado: 'cerrado', notas: [...(s.notas || []), { fecha: hoyISO(), quien: estado.nombre || 'Directivo', texto: 'Seguimiento cerrado.' }, ...nota()] }); bitacora('seguimiento cerrado', nombreCompleto(a)); cerrarModal(); aviso('Seguimiento cerrado.'); });
  $('#sg-ficha').addEventListener('click', () => { cerrarModal(); rep.vista = 'alumno'; rep.curp = curp; rep.historial = null;
    if (estado.rol === 'directivo') { estado.pestana = 'tablero'; panelDirectivo(); } else { ui.pantalla = 'tablero'; pantallaDocente(); } scrollTo(0, 0); });
}
const alertaHTML = x => { const s = segDe(x.a.curp), canal = s && s.estado !== 'cerrado';
  return `<div class="alerta-fila"><div><span class="etiqueta ${x.tipo === 'Dos rojos seguidos' ? 'baja' : 'cambio'}">${x.tipo}</span> <b>${esc(nombreCompleto(x.a))}</b> <span class="ayuda">${x.a.grado}.° ${x.a.grupo}, ${x.det}</span>${canal ? ` <span class="etiqueta nuevo">Canalizado a ${esc(s.destino)}</span>` : ''}</div>
    <button type="button" class="btn ${canal ? 'linea' : 'oro'} chico" data-seg="${x.a.curp}">${canal ? 'Seguimiento' : 'Canalizar'}</button></div>`; };

/* ---------- Mover capturas de una lectura a otra (corrección) ---------- */
async function moverCapturas(g, gr, deId, aId) {
  const de = lecturaPorId(deId), a = lecturaPorId(aId);
  const origen = Object.entries(mem.calificaciones.docs).filter(([, c]) => c.lectura === de.id && c.grupo === gr && +c.grado === g && hecho(c));
  const choques = origen.filter(([, c]) => hecho(estado.califs[idCalif(c.curp, a.id)]));
  if (!confirm(`Se moverán ${origen.length} capturas de ${g}.° ${gr} de «${de.titulo}» a «${a.titulo}».${choques.length ? ` ${choques.length} alumnos ya tienen captura en «${a.titulo}» y se conservará la que ya está.` : ''} ¿Continuar?`)) return false;
  const ops = [];
  origen.forEach(([id, c]) => {
    if (!choques.some(([cid]) => cid === id)) { const nuevo = { ...c, lectura: a.id, fecha: serverTimestamp(), movidoDe: de.id }; ops.push(['set', idCalif(c.curp, a.id), nuevo]); mem.calificaciones.docs[idCalif(c.curp, a.id)] = { ...nuevo, fecha: null }; }
    ops.push(['del', id]); delete mem.calificaciones.docs[id];
  });
  const apId = idAplic(de.id, g, gr), ap = estado.aplic?.[apId];
  for (let i = 0; i < Math.max(ops.length, 1); i += 400) {
    const lote = writeBatch(db);
    ops.slice(i, i + 400).forEach(([t, id, d]) => t === 'set' ? lote.set(doc(db, 'calificaciones', id), d) : lote.delete(doc(db, 'calificaciones', id)));
    if (i === 0 && ap) { lote.set(doc(db, 'aplicaciones', idAplic(a.id, g, gr)), { ...ap, lectura: a.id, fecha: serverTimestamp() }); lote.delete(doc(db, 'aplicaciones', apId)); }
    await lote.commit();
  }
  if (ap) { mem.aplicaciones.docs[idAplic(a.id, g, gr)] = { ...ap, lectura: a.id, fecha: null }; delete mem.aplicaciones.docs[apId]; }
  SYNC[2].aplicar(mem.calificaciones.docs); SYNC[3].aplicar(mem.aplicaciones.docs); guardarLocal('calificaciones'); guardarLocal('aplicaciones');
  avisarBorrado(); bitacora('lectura corregida', `${g}.° ${gr}: ${origen.length} capturas de ${de.id} a ${a.id}`);
  aviso(`Listo: ${origen.length} capturas movidas a «${a.titulo}».`); refrescar();
  return true;
}

/* ---------- Revisión: lo que requiere atención ---------- */
const DIA = 86400000;
function datosRevision() {
  const om = omitidas(), revisadas = new Set(estado.config?.revisadas || []), ahora = Date.now();
  const porLG = {}; // lectura_grupo -> { lec, g, gr, docentes:Set, primera ms }
  Object.values(estado.califs).forEach(c => {
    if (!hecho(c) || !c.grado || !c.grupo) return;
    const k = `${c.lectura}_${c.grado}${c.grupo}`, o = porLG[k] ||= { lec: lecturaPorId(c.lectura), g: +c.grado, gr: c.grupo, docentes: new Set(), primera: Infinity };
    if (c.docente) o.docentes.add(c.docente); const ms = msDe(c.fecha); if (ms) o.primera = Math.min(o.primera, ms);
  });
  Object.entries(estado.aplic || {}).forEach(([k, ap]) => { const o = porLG[k] ||= { lec: lecturaPorId(ap.lectura), g: +ap.grado, gr: ap.grupo, docentes: new Set(), primera: Infinity }; const ms = msDe(ap.fecha); if (ms) o.primera = Math.min(o.primera, ms); });
  const equivocadas = [], atrasadas = [], faltantes = [];
  Object.entries(porLG).forEach(([k, o]) => {
    if (!o.lec || om.has(o.lec.id)) return;
    // Lectura posiblemente equivocada: nadie que capturó es de la asignatura que califica esa lectura.
    const capt = [...o.docentes].map(n => estado.maestros.find(m => m.nombre === n)).filter(Boolean);
    if (capt.length && !revisadas.has(k) && !capt.some(m => (m.asignaturas || []).includes(o.lec.asignatura))) {
      const asigs = new Set(capt.flatMap(m => m.asignaturas || []));
      const sugerida = LECTURAS.filter(l => l.grado === o.g && l.id !== o.lec.id && asigs.has(l.asignatura)).sort((x, y) => Math.abs(x.semana - o.lec.semana) - Math.abs(y.semana - o.lec.semana))[0];
      equivocadas.push({ k, ...o, capt, sugerida });
    }
    const e = estadoGrupo(o.lec, o.g, o.gr);
    const dias = o.primera < Infinity ? Math.floor((ahora - o.primera) / DIA) : null;
    if (e.clave === 'proceso' && dias != null && dias > 7 && e.hechos / Math.max(e.total, 1) < 0.8)
      atrasadas.push({ k, ...o, e, dias, resp: maestrosDe(o.lec.asignatura, o.g, o.gr) });
    if (e.clave === 'proceso' && e.hechos / Math.max(e.total, 1) >= 0.8 && (dias == null || dias >= 3)) {
      const falt = alumnosDe(o.lec, o.g, o.gr).filter(a => !califDe(a.curp, o.lec.id));
      faltantes.push({ k, ...o, e, falt });
    }
  });
  const activos = estado.alumnos.filter(a => a.estado === 'activo');
  return { equivocadas, atrasadas: atrasadas.sort((a, b) => b.dias - a.dias), faltantes, alertas: alertas(activos) };
}
function totalRevision() { const d = datosRevision(); return d.equivocadas.length + d.atrasadas.length + d.faltantes.length + d.alertas.filter(x => !(segDe(x.a.curp)?.estado === 'canalizado')).length; }

function tabRevision() {
  const d = datosRevision(), avisos = estado.config?.avisos || [];
  const canal = Object.values(estado.seg || {}).filter(s => s.estado === 'canalizado').map(s => ({ s, a: estado.alumnos.find(x => x.curp === s.curp) })).filter(x => x.a);
  const seccion = (titulo, n, cuerpo, ayuda) => `<div class="tarjeta"><h2>${titulo} ${n ? `<span class="etiqueta baja">${n}</span>` : '<span class="etiqueta nuevo">0</span>'}</h2>${ayuda ? `<p class="ayuda">${ayuda}</p>` : ''}${n ? cuerpo : '<p class="vacio">Nada pendiente. ✅</p>'}</div>`;
  $('#panel').innerHTML = `
  <div class="tarjeta"><h2>Avisos para los maestros</h2>
    <p class="ayuda">Aparecen en el inicio de todos los docentes hasta la fecha que elijas.</p>
    <form id="f-aviso" novalidate><div class="campo"><label for="av-txt">Mensaje</label><textarea id="av-txt" rows="2" maxlength="280" placeholder="Por ejemplo: Esta semana se recupera la lectura de la semana 4."></textarea></div>
    <div class="campo"><label for="av-hasta">Mostrar hasta</label><input id="av-hasta" type="date" value="${(() => { const x = new Date(); x.setDate(x.getDate() + 7); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); })()}"></div>
    <button class="btn oro chico" type="submit">Publicar aviso</button></form>
    ${avisos.length ? `<ul class="lista-om">${avisos.map(a => `<li><span>${esc(a.texto)} <span class="ayuda">(hasta ${esc(a.hasta || '—')}${a.hasta && a.hasta < hoyISO() ? ', vencido' : ''})</span></span><button type="button" class="btn-texto oscuro" data-av-quitar="${a.id}">Quitar</button></li>`).join('')}</ul>` : ''}
  </div>
  ${seccion('⚠️ Posible lectura equivocada', d.equivocadas.length, `<div class="rev-lista">${d.equivocadas.map(x => `<div class="rev"><p><b>${x.g}.° ${x.gr}</b> · «${esc(x.lec.titulo)}» (sem. ${x.lec.semana})</p>
    <p class="ayuda">La capturó ${esc(x.capt.map(m => `${m.nombre} (${(m.asignaturas || []).join(', ')})`).join('; '))}, pero esta lectura la califica <b>${esc(x.lec.asignatura)}</b>.${x.sugerida ? ` ¿Era «${esc(x.sugerida.titulo)}» (sem. ${x.sugerida.semana}, ${esc(x.sugerida.asignatura)})?` : ''}</p>
    <div class="fila-btn">${x.sugerida ? `<button type="button" class="btn oro chico" data-mover="${x.g}|${x.gr}|${x.lec.id}|${x.sugerida.id}">Mover a «${esc(x.sugerida.titulo)}»</button>` : ''}<button type="button" class="btn linea chico" data-correcta="${x.k}">Es correcta</button></div></div>`).join('')}</div>`,
    'Cuando quien capturó no es de la asignatura que califica esa lectura. Si fue un maestro que cubrió a otro, marca "Es correcta".')}
  ${seccion('⏰ Calificación atrasada', d.atrasadas.length, `<div class="rev-lista">${d.atrasadas.map(x => `<div class="rev"><p><b>${x.g}.° ${x.gr}</b> · «${esc(x.lec.titulo)}» <span class="chip-est proceso">${x.e.hechos}/${x.e.total}</span></p>
    <p class="ayuda">Iniciada hace ${x.dias} días. Califica: ${esc(nombresO(x.resp, x.lec.asignatura))}.</p><button type="button" class="btn linea chico" data-ver-sem="${x.lec.semana}">Ver en el calendario</button></div>`).join('')}</div>`,
    'Lecturas con más de 7 días desde la primera captura y menos del 80% calificado.')}
  ${seccion('👤 Alumnos sin calificar', d.faltantes.length, `<div class="rev-lista">${d.faltantes.map(x => `<div class="rev"><p><b>${x.g}.° ${x.gr}</b> · «${esc(x.lec.titulo)}» <span class="chip-est proceso">${x.e.hechos}/${x.e.total}</span></p>
    <p class="ayuda">Faltan: ${esc(x.falt.slice(0, 6).map(nombreCompleto).join(', '))}${x.falt.length > 6 ? ` y ${x.falt.length - 6} más` : ''}. Califica: ${esc(nombresO(maestrosDe(x.lec.asignatura, x.g, x.gr), x.lec.asignatura))}.</p></div>`).join('')}</div>`,
    'Grupos casi completos: suelen ser hojas traspapeladas o faltas sin registrar.')}
  ${seccion('🔴 Alumnos en alerta', d.alertas.length, `<div class="alertas-lista">${d.alertas.map(alertaHTML).join('')}</div>`, 'Dos rojos seguidos o a la baja respecto de sus lecturas anteriores. Canalízalos y da seguimiento.')}
  <div class="tarjeta"><h2>Alumnos canalizados <span class="etiqueta">${canal.length}</span></h2>
    ${canal.length ? `<div class="tabla-envol"><table><thead><tr><th>Alumno</th><th>Canalizado</th><th>Antes → después</th><th></th></tr></thead><tbody>${canal.map(({ s, a }) => { const t = tendenciaDesde(a, s.desde);
      return `<tr><td>${esc(nombreCompleto(a))}<br><span class="ayuda">${a.grado}.° ${esc(a.grupo)}</span></td><td>${esc(s.destino)}<br><span class="ayuda">${esc(s.desde)}</span></td><td><span class="prom ${colorDe(t.antes)}">${r1(t.antes)}</span> → <span class="prom ${colorDe(t.despues)}">${r1(t.despues)}</span></td><td class="acc"><button type="button" class="btn linea chico" data-seg="${a.curp}">Ver</button></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="vacio">Aún no hay alumnos canalizados.</p>'}
  </div>`;
  $('#f-aviso').addEventListener('submit', async e => {
    e.preventDefault(); const texto = $('#av-txt').value.trim(); if (!texto) { aviso('Escribe el mensaje.', true); return; }
    const lista = [...avisos, { id: Date.now().toString(36), texto, hasta: $('#av-hasta').value || null }];
    await setDoc(doc(db, 'config', 'escuela'), { avisos: lista }, { merge: true }); estado.config.avisos = lista; bitacora('aviso publicado', texto); aviso('Aviso publicado.'); tabRevision();
  });
  $('#panel').querySelectorAll('[data-av-quitar]').forEach(b => b.addEventListener('click', async () => {
    const lista = avisos.filter(a => a.id !== b.dataset.avQuitar); await setDoc(doc(db, 'config', 'escuela'), { avisos: lista }, { merge: true }); estado.config.avisos = lista; tabRevision(); }));
  $('#panel').querySelectorAll('[data-mover]').forEach(b => b.addEventListener('click', async () => { const [g, gr, de, a] = b.dataset.mover.split('|');
    try { await moverCapturas(+g, gr, de, a); } catch (x) { console.error(x); aviso('No se pudo completar. Revisa la conexión.', true); } }));
  $('#panel').querySelectorAll('[data-correcta]').forEach(b => b.addEventListener('click', async () => {
    const lista = [...new Set([...(estado.config?.revisadas || []), b.dataset.correcta])]; await setDoc(doc(db, 'config', 'escuela'), { revisadas: lista }, { merge: true }); estado.config.revisadas = lista; bitacora('captura revisada', b.dataset.correcta); tabRevision(); }));
  $('#panel').querySelectorAll('[data-ver-sem]').forEach(b => b.addEventListener('click', () => { cal.sem = +b.dataset.verSem; cal.modo = 'semana'; estado.pestana = 'calendario'; panelDirectivo(); scrollTo(0, 0); }));
  $('#panel').querySelectorAll('[data-seg]').forEach(b => b.addEventListener('click', () => abrirSeguimiento(b.dataset.seg)));
}

/* ---------- Análisis: cumplimiento por maestro y lecturas ---------- */
// Primera semana con alguna captura o aplicación en la escuela (las anteriores no se aplicaron).
function primeraSemanaConDatos(idx = indiceAplicadas()) {
  let m = Infinity; LECTURAS.forEach(l => { if (GRUPOS[l.grado].some(gr => idx.has(`${l.id}_${l.grado}${gr}`))) m = Math.min(m, l.semana); });
  return m === Infinity ? 1 : m;
}
const cum = { desde: null, filtro: 'todos' };
// Desde qué semana se cuenta: la que eligió la dirección o, si no eligió, la primera semana con datos.
function cumDesde(idx) {
  const tope = Math.max(semanaTranscurrida(), 1);
  let v = cum.desde; if (v == null) { try { v = +localStorage.getItem('rye_cum_desde') || null; } catch (e) { v = null; } }
  if (v == null) v = primeraSemanaConDatos(idx);
  return Math.min(Math.max(1, v), tope);
}
const ESTATUS = {
  nocumplio: { t: 'No ha calificado', color: 'rojo', chip: 'pendiente', ic: '🔴' },
  parcial: { t: 'Cumplimiento parcial', color: 'amarillo', chip: 'proceso', ic: '🟡' },
  cumplio: { t: 'Cumplió', color: 'verde', chip: 'completo', ic: '✅' },
  alcorriente: { t: 'Sin lecturas vencidas', color: 'gris', chip: 'futura', ic: '·' }
};
const TXT_EST = { completo: 'Completa', proceso: 'En proceso', pendiente: 'Sin iniciar' };
// Última vez que cada maestro subió algo a la nube (calificación, falta o aplicación).
function ultimasCapturas() {
  const u = {}, pon = (n, ms) => { if (n && ms) u[n] = Math.max(u[n] || 0, ms); };
  Object.values(estado.califs || {}).forEach(c => { if (hecho(c)) pon(c.docente, msDe(c.fecha)); });
  Object.values(estado.aplic || {}).forEach(a => pon(a.docente, msDe(a.fecha)));
  return u;
}
const fechaHora = ms => ms ? new Date(ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Sin capturas';
const haceDias = ms => { if (!ms) return ''; const d = Math.floor((Date.now() - ms) / DIA); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`; };
const gruposDe = m => (m.grados || []).slice().sort().flatMap(g => misGrupos(m, g).map(gr => `${g}.° ${gr}`)).join(', ');
/* Cumplimiento: por cada maestro, las lecturas que le tocaba calificar desde la semana elegida.
   La semana actual se muestra aparte (aún está en tiempo) y no cuenta como incumplimiento. */
function datosCumplimiento(desde = cumDesde()) {
  const idx = indiceAplicadas(), om = omitidas(), tope = semanaTranscurrida(), ult = ultimasCapturas();
  return estado.maestros.filter(m => m.activo !== false).map(m => {
    let total = 0, completo = 0, proceso = 0, pendiente = 0; const dias = [], detalle = [], enCurso = [];
    LECTURAS.filter(l => (m.asignaturas || []).includes(l.asignatura) && (m.grados || []).includes(l.grado) && l.semana >= desde && l.semana <= tope && !om.has(l.id))
      .sort((a, b) => a.semana - b.semana || a.grado - b.grado)
      .forEach(l => misGrupos(m, l.grado).forEach(gr => {
        const e = estadoGrupo(l, l.grado, gr, idx, om); if (e.clave === 'vacio') return;
        const fila = { l, g: l.grado, gr, e };
        if (l.semana === tope) { enCurso.push(fila); return; }
        total++; detalle.push(fila);
        if (e.clave === 'completo') { completo++; const u = Math.max(0, ...alumnosDe(l, l.grado, gr).map(a => msDe(califDe(a.curp, l.id)?.fecha))); if (u) dias.push(Math.max(0, Math.round((u - fISO(SEMANAS[l.semana - 1].fin).getTime()) / DIA))); }
        else if (e.clave === 'proceso') proceso++; else pendiente++;
      }));
    const estatus = !total ? 'alcorriente' : completo === total ? 'cumplio' : completo + proceso ? 'parcial' : 'nocumplio';
    return { m, total, completo, proceso, pendiente, detalle, enCurso, estatus, ultima: ult[m.nombre] || 0, dias: prom(dias), aTiempo: dias.filter(x => x <= 10).length };
  }).filter(x => x.total || x.enCurso.length)
    .sort((a, b) => (a.total ? a.completo / a.total : 2) - (b.total ? b.completo / b.total : 2) || a.m.nombre.localeCompare(b.m.nombre, 'es'));
}
// Lecturas vencidas, sin completar, de grupos que no tienen maestro registrado para calificarlas.
function sinResponsable(desde) {
  const idx = indiceAplicadas(), om = omitidas(), tope = semanaTranscurrida();
  return LECTURAS.filter(l => l.semana >= desde && l.semana < tope && !om.has(l.id)).sort((a, b) => a.semana - b.semana || a.grado - b.grado)
    .flatMap(l => GRUPOS[l.grado].filter(gr => !maestrosDe(l.asignatura, l.grado, gr).length).map(gr => ({ l, g: l.grado, gr, e: estadoGrupo(l, l.grado, gr, idx, om) })))
    .filter(x => !['vacio', 'completo'].includes(x.e.clave));
}
function datosLecturas(grado) {
  return LECTURAS.filter(l => !grado || l.grado === grado).map(l => {
    const cs = Object.values(estado.califs).filter(c => c.lectura === l.id && c.estado === 'calificado');
    if (!cs.length) return null;
    const crit = Object.fromEntries(CRIT.map(k => [k.id, prom(cs.map(c => c.niveles?.[k.id]).filter(Boolean))]));
    const debil = CRIT.filter(k => crit[k.id] != null).sort((x, y) => crit[x.id] - crit[y.id])[0];
    return { l, n: cs.length, prom: prom(cs.map(c => c.calificacion)), debil, crit, grupos: new Set(cs.map(c => c.grado + c.grupo)).size };
  }).filter(Boolean).sort((a, b) => a.prom - b.prom);
}
function filaCumHTML(x, m) {
  const otros = x.e.calificaron.filter(n => n !== m?.nombre);
  return `<li><span>Sem. ${x.l.semana}</span> <span class="etq g${x.g}">${x.g}.° ${esc(x.gr)}</span> ${esc(x.l.titulo)}
    <span class="chip-est ${x.e.clave}">${CHIP[x.e.clave]} ${TXT_EST[x.e.clave] || x.e.texto} <span>${x.e.hechos}/${x.e.total}</span></span>${otros.length ? ` <span class="ayuda">Capturó: ${esc(otros.join(', '))}</span>` : ''}</li>`;
}
const ana = { grado: 0 };
function tabAnalisis() {
  const idx = indiceAplicadas(), tope = Math.max(semanaTranscurrida(), 1), desde = cumDesde(idx);
  const cu = datosCumplimiento(desde), le = datosLecturas(ana.grado), sr = sinResponsable(desde);
  const cuenta = k => cu.filter(x => x.estatus === k).length;
  const lista = cum.filtro === 'todos' ? cu : cu.filter(x => x.estatus === cum.filtro);
  const filtros = [['todos', `Todos (${cu.length})`], ['nocumplio', `🔴 No han calificado (${cuenta('nocumplio')})`], ['parcial', `🟡 Parcial (${cuenta('parcial')})`], ['cumplio', `✅ Cumplieron (${cuenta('cumplio')})`]];
  const tarjeta = x => { const st = ESTATUS[x.estatus], pend = x.detalle.filter(f => f.e.clave !== 'completo'), comp = x.detalle.filter(f => f.e.clave === 'completo');
    return `<details class="tarjeta resp-m cum-m"><summary>
      <div class="cum-cab"><h3>${esc(x.m.nombre)}</h3><span class="chip-est ${st.chip}">${st.ic} ${st.t}</span></div>
      <span class="ayuda">${esc((x.m.asignaturas || []).join(', '))} · ${esc(gruposDe(x.m))}</span>
      ${x.total ? `<div class="cum-av"><b>${x.completo} de ${x.total}</b> lecturas completas<div class="progreso"><i style="width:${x.completo / x.total * 100}%"></i></div></div>` : ''}
      <span class="ayuda">Última captura en la nube: <b>${fechaHora(x.ultima)}</b>${x.ultima ? ` (${haceDias(x.ultima)})` : ''} · Toca para ver el detalle</span></summary>
      ${pend.length ? `<p><span class="et">Le falta</span></p><ul class="resp-lecs">${pend.map(f => filaCumHTML(f, x.m)).join('')}</ul>` : x.total ? '<p class="vacio">No tiene lecturas vencidas pendientes. ✅</p>' : ''}
      ${x.enCurso.length ? `<p><span class="et">Semana actual</span> <span class="ayuda">aún está en tiempo, no cuenta</span></p><ul class="resp-lecs">${x.enCurso.map(f => filaCumHTML(f, x.m)).join('')}</ul>` : ''}
      ${comp.length ? `<details class="cum-hechas"><summary class="ayuda">Ver las ${comp.length} completas</summary><ul class="resp-lecs">${comp.map(f => filaCumHTML(f, x.m)).join('')}</ul></details>` : ''}
    </details>`; };
  $('#panel').innerHTML = `
  <div class="tarjeta"><div class="tab-cab"><h2>Cumplimiento por maestro</h2><div class="fila-btn"><button type="button" class="btn oro chico" id="xls-cum">Descargar Excel</button><button type="button" class="btn linea chico" id="pdf-ana">PDF</button></div></div>
    <p class="ayuda">Solo visible para directivos. Por cada maestro, las lecturas que le tocaba calificar en sus grupos. La semana actual (${tope}) no cuenta porque todavía está en tiempo.</p>
    <div class="campo cum-desde"><label for="cum-desde">Contar desde la semana</label><select id="cum-desde">${Array.from({ length: tope }, (_, i) => i + 1).map(s => `<option value="${s}" ${s === desde ? 'selected' : ''}>Semana ${s} (${rangoSem(SEMANAS[s - 1])})</option>`).join('')}</select></div>
    <p class="ayuda">⚠️ Solo aparece lo que ya llegó a la nube. Si un maestro calificó sin señal y no ha vuelto a abrir la plataforma con internet, aquí sale como pendiente; revisa su «última captura».</p>
    <div class="pestanas mini" role="group">${filtros.map(([k, t]) => `<button type="button" data-cum-f="${k}" aria-pressed="${cum.filtro === k}" aria-selected="${cum.filtro === k}">${t}</button>`).join('')}</div>
  </div>
  ${lista.length ? lista.map(tarjeta).join('') : `<div class="tarjeta"><p class="vacio">${cu.length ? 'Nadie en este filtro.' : 'Aún no hay lecturas transcurridas con maestros asignados.'}</p></div>`}
  ${sr.length ? `<details class="tarjeta"><summary><h2>Pendientes sin maestro registrado <span class="etiqueta baja">${sr.length}</span></h2></summary>
    <p class="ayuda">Nadie las tiene asignadas, así que no le cuentan a ningún maestro. Corrígelo en la pestaña Maestros.</p>
    <ul class="resp-lecs">${sr.map(f => `${filaCumHTML(f).replace('</li>', ` <span class="ayuda">(${esc(f.l.asignatura)})</span></li>`)}`).join('')}</ul></details>` : ''}
  <div class="tarjeta"><h2>Análisis de las lecturas</h2>
    <p class="ayuda">Promedio que obtuvo cada lectura, de la más difícil a la más fácil, y el criterio que más falló. Si una lectura sale baja en todos los grupos, conviene revisar el texto o sus preguntas.</p>
    <div class="pestanas mini" role="group">${[0, 1, 2, 3].map(g => `<button type="button" data-ana-g="${g}" aria-pressed="${ana.grado === g}" aria-selected="${ana.grado === g}">${g ? NOM_GRADO[g] : 'Todas'}</button>`).join('')}</div>
    ${le.length ? `<div class="tabla-envol" style="margin-top:.6rem"><table><thead><tr><th>Lectura</th><th>Prom.</th><th>Criterio más bajo</th><th class="ocultar-movil">Alumnos</th></tr></thead><tbody>${le.map(x => `<tr><td>${esc(x.l.titulo)}<br><span class="ayuda">${x.l.grado}.° grado, sem. ${x.l.semana}</span></td><td><span class="prom ${colorDe(x.prom)}">${r1(x.prom)}</span></td><td>${x.debil ? `${esc(CORTO[x.debil.id])} <span class="ayuda">${x.crit[x.debil.id].toFixed(1)}</span>` : '—'}</td><td class="ocultar-movil">${x.n} en ${x.grupos} grupos</td></tr>`).join('')}</tbody></table></div>` : '<p class="vacio">Aún no hay lecturas calificadas.</p>'}
  </div>`;
  $('#panel').querySelectorAll('[data-ana-g]').forEach(b => b.addEventListener('click', () => { ana.grado = +b.dataset.anaG; tabAnalisis(); }));
  $('#panel').querySelectorAll('[data-cum-f]').forEach(b => b.addEventListener('click', () => { cum.filtro = b.dataset.cumF; tabAnalisis(); }));
  $('#cum-desde').addEventListener('change', e => { cum.desde = +e.target.value; try { localStorage.setItem('rye_cum_desde', String(cum.desde)); } catch (x) { } tabAnalisis(); });
  $('#pdf-ana').addEventListener('click', e => generarPDF(e.target, d => pdfAnalisis(d, desde)));
  $('#xls-cum').addEventListener('click', async e => {
    const b = e.target, t = b.textContent; b.disabled = true; b.textContent = 'Generando…';
    try { await cumplimientoExcel(desde); aviso('Excel descargado.'); } catch (x) { console.error(x); aviso('No se pudo generar el Excel.', true); }
    b.disabled = false; b.textContent = t;
  });
}
async function cumplimientoExcel(desde) {
  if (typeof ExcelJS === 'undefined') throw new Error('Sin ExcelJS');
  const cu = datosCumplimiento(desde), sr = sinResponsable(desde), tope = semanaTranscurrida();
  const wb = new ExcelJS.Workbook(); wb.creator = 'Raíces y Estrellas';
  const FILL = { verde: 'FF2E8B57', amarillo: 'FFE0B321', rojo: 'FFC8403A', gris: 'FFBDB3A3' };
  const SUAVE = { completo: 'FFDDF0E3', proceso: 'FFFFF1C9', pendiente: 'FFF8E1DF', curso: 'FFF1ECE2' };
  const corte = `Corte: ${fechaLarga(new Date())}. Se cuentan las semanas ${desde} a ${Math.max(desde, tope - 1)}; la semana ${tope} está en curso y no cuenta como incumplimiento. Solo incluye lo que ya llegó a la nube.`;
  const hoja = (nombre, titulo, cabs, anchos) => {
    const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 4 }] });
    ws.getCell('A1').value = titulo; ws.getCell('A1').font = { bold: true, size: 13 };
    ws.getCell('A2').value = corte; ws.getCell('A2').font = { italic: true, size: 9 };
    ws.getRow(4).values = cabs; ws.getRow(4).height = 30;
    ws.getRow(4).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16213F' } }; c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; });
    anchos.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cabs.length } };
    return ws;
  };
  const pinta = (c, argb, blanco) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } }; if (blanco !== undefined) c.font = { bold: true, color: { argb: blanco ? 'FFFFFFFF' : 'FF2A2118' } }; };
  // 1. Resumen por maestro
  const ws1 = hoja('Resumen por maestro', 'Cumplimiento de calificación · Raíces y Estrellas · EST 17 vespertino',
    ['Maestro', 'Asignaturas', 'Grupos', 'Lecturas por calificar', 'Completas', 'En proceso', 'Sin iniciar', '% cumplimiento', 'Estado', 'Última captura en la nube', 'Días promedio para completar'],
    [34, 30, 26, 12, 11, 11, 11, 13, 22, 22, 14]);
  cu.forEach((x, i) => {
    const st = ESTATUS[x.estatus], r = ws1.getRow(5 + i);
    r.values = [x.m.nombre, (x.m.asignaturas || []).join(', '), gruposDe(x.m), x.total, x.completo, x.proceso, x.pendiente, x.total ? x.completo / x.total : null, st.t, x.ultima ? `${fechaHora(x.ultima)} (${haceDias(x.ultima)})` : 'Sin capturas', x.dias == null ? null : Math.round(x.dias)];
    r.getCell(8).numFmt = '0%'; [4, 5, 6, 7, 8, 11].forEach(k => { r.getCell(k).alignment = { horizontal: 'center' }; });
    pinta(r.getCell(9), FILL[st.color], st.color !== 'amarillo' && st.color !== 'gris');
    r.getCell(2).alignment = r.getCell(3).alignment = { wrapText: true, vertical: 'top' };
  });
  // 2. Detalle por lectura y grupo
  const ws2 = hoja('Detalle', 'Detalle por maestro, lectura y grupo',
    ['Maestro', 'Asignatura', 'Semana', 'Fechas', 'Grupo', 'Lectura', 'Calificados', 'Alumnos', 'Avance', 'Estado', 'Capturó otro maestro'],
    [34, 22, 9, 22, 9, 40, 11, 10, 10, 18, 28]);
  let r2 = 5;
  cu.forEach(x => [...x.detalle.map(f => ({ ...f, curso: false })), ...x.enCurso.map(f => ({ ...f, curso: true }))].forEach(f => {
    const otros = f.e.calificaron.filter(n => n !== x.m.nombre), r = ws2.getRow(r2++);
    r.values = [x.m.nombre, f.l.asignatura, f.l.semana, rangoSem(SEMANAS[f.l.semana - 1]), `${f.g}.° ${f.gr}`, f.l.titulo, f.e.hechos, f.e.total, f.e.total ? f.e.hechos / f.e.total : null, f.curso ? 'Semana en curso' : TXT_EST[f.e.clave] || f.e.texto, otros.join(', ')];
    r.getCell(9).numFmt = '0%'; [3, 5, 7, 8, 9].forEach(k => { r.getCell(k).alignment = { horizontal: 'center' }; });
    pinta(r.getCell(10), f.curso ? SUAVE.curso : SUAVE[f.e.clave] || SUAVE.curso, false);
  }));
  // 3. Lecturas sin maestro registrado
  if (sr.length) {
    const ws3 = hoja('Sin maestro registrado', 'Lecturas vencidas, sin completar, que no tienen maestro registrado',
      ['Asignatura que califica', 'Semana', 'Fechas', 'Grupo', 'Lectura', 'Calificados', 'Alumnos', 'Estado', 'Capturó'], [26, 9, 22, 9, 40, 11, 10, 16, 28]);
    sr.forEach((f, i) => { const r = ws3.getRow(5 + i);
      r.values = [f.l.asignatura, f.l.semana, rangoSem(SEMANAS[f.l.semana - 1]), `${f.g}.° ${f.gr}`, f.l.titulo, f.e.hechos, f.e.total, TXT_EST[f.e.clave] || f.e.texto, f.e.calificaron.join(', ')];
      pinta(r.getCell(8), SUAVE[f.e.clave] || SUAVE.curso, false); });
  }
  const buf = await wb.xlsx.writeBuffer();
  descargar(`cumplimiento-raices-y-estrellas-${hoyISO()}.xlsx`, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  bitacora('reporte de cumplimiento', `Excel, semanas ${desde} a ${Math.max(desde, tope - 1)}`);
}
function pdfAnalisis(d, desde = cumDesde()) {
  const cu = datosCumplimiento(desde), le = datosLecturas(0), tope = semanaTranscurrida();
  d.titulo('Análisis de la estrategia'); d.parrafo(`Corte al ${fechaLarga(new Date())}. Se cuentan las semanas ${desde} a ${Math.max(desde, tope - 1)}; la semana ${tope} está en curso y no cuenta.`, 9, '#5B4E40');
  d.subtitulo('Cumplimiento por maestro');
  d.tabla([{ t: 'Maestro', w: 150 }, { t: 'Completas', w: 62, der: true }, { t: 'En proceso', w: 52, der: true }, { t: 'Sin iniciar', w: 52, der: true }, { t: 'Estado', w: 118 }, { t: 'Última captura', w: 86 }],
    cu.map(x => { const st = ESTATUS[x.estatus]; return [x.m.nombre, x.total ? `${x.completo} de ${x.total}` : '—', x.proceso, x.pendiente, { t: st.t, color: st.color }, x.ultima ? fechaHora(x.ultima) : 'Sin capturas']; }));
  const pend = cu.flatMap(x => x.detalle.filter(f => f.e.clave !== 'completo').map(f => ({ x, f })));
  if (pend.length) {
    d.subtitulo('Lo que falta por calificar');
    d.tabla([{ t: 'Maestro', w: 130 }, { t: 'Sem.', w: 32, der: true }, { t: 'Grupo', w: 42 }, { t: 'Lectura', w: 196 }, { t: 'Avance', w: 48, der: true }, { t: 'Estado', w: 72 }],
      pend.map(({ x, f }) => [x.m.nombre, f.l.semana, `${f.g}.° ${f.gr}`, f.l.titulo, `${f.e.hechos}/${f.e.total}`, { t: TXT_EST[f.e.clave], color: f.e.clave === 'proceso' ? 'amarillo' : 'rojo' }]));
  }
  d.subtitulo('Lecturas de la más difícil a la más fácil');
  d.tabla([{ t: 'Grado', w: 40 }, { t: 'Sem.', w: 34 }, { t: 'Lectura', w: 220 }, { t: 'Promedio', w: 86 }, { t: 'Criterio más bajo', w: 100 }, { t: 'Alumnos', w: 40, der: true }],
    le.map(x => [`${x.l.grado}.°`, x.l.semana, x.l.titulo, { t: `${r1(x.prom)}  ${NOMBRE_COLOR[colorDe(x.prom)]}`, color: colorDe(x.prom) }, x.debil ? CORTO[x.debil.id] : '—', x.n]));
  d.firmas();
  return `analisis-raices-y-estrellas-${hoyISO()}.pdf`;
}

/* ---------- Historial de movimientos ---------- */
const hist = { filas: null, filtro: '', tipo: '' };
async function cargarHistorial() {
  const s = await getDocs(query(collection(db, 'bitacora'), orderBy('fecha', 'desc'), limit(400)));
  hist.filas = s.docs.map(d => d.data()).map(x => ({ ...x, ms: msDe(x.fecha) }));
}
function historialHTML() {
  if (!hist.filas) return '<button type="button" class="btn linea" id="hist-cargar">Ver historial</button>';
  const tipos = [...new Set(hist.filas.map(x => x.accion))].sort();
  const q = normal(hist.filtro), filas = hist.filas.filter(x => (!hist.tipo || x.accion === hist.tipo) && (!q || normal(`${x.quien} ${x.detalle} ${x.accion}`).includes(q)));
  return `<div class="periodo-campos" style="margin-bottom:.6rem"><input id="hist-q" class="buscar" type="search" placeholder="Buscar por maestro, alumno o detalle" value="${esc(hist.filtro)}"><select id="hist-tipo"><option value="">Todos los movimientos</option>${tipos.map(t => `<option ${hist.tipo === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
    <div class="tabla-envol" style="max-height:60vh;overflow:auto"><table><thead><tr><th>Fecha</th><th>Quién</th><th>Movimiento</th></tr></thead><tbody>${filas.map(x => `<tr><td class="ayuda">${x.ms ? new Date(x.ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}</td><td>${esc(x.quien || '—')}</td><td><b>${esc(x.accion)}</b><br><span class="ayuda">${esc(x.detalle || '')}</span></td></tr>`).join('')}</tbody></table>${filas.length ? '' : '<p class="vacio">Sin movimientos con ese filtro.</p>'}</div>
    <p class="ayuda">Se muestran los últimos ${hist.filas.length} movimientos.</p>`;
}
function enlazarHistorial() {
  $('#hist-cargar')?.addEventListener('click', async e => { e.target.disabled = true; e.target.textContent = 'Cargando…'; try { await cargarHistorial(); } catch (x) { console.error(x); aviso('No se pudo cargar el historial.', true); } $('#hist-caja').innerHTML = historialHTML(); enlazarHistorial(); });
  $('#hist-q')?.addEventListener('input', e => { hist.filtro = e.target.value; const pos = e.target.selectionStart; $('#hist-caja').innerHTML = historialHTML(); enlazarHistorial(); const i = $('#hist-q'); i.focus(); i.setSelectionRange(pos, pos); });
  $('#hist-tipo')?.addEventListener('change', e => { hist.tipo = e.target.value; $('#hist-caja').innerHTML = historialHTML(); enlazarHistorial(); });
}

/* ---------- Concentrado de calificaciones (Excel y PDF) ---------- */
function datosConcentrado(grupos, semanas) {
  const tope = Math.max(semanaVigente().ultima, 1), om = omitidas();
  return grupos.map(x => {
    const lecs = LECTURAS.filter(l => l.grado === x.grado && semanas.has(l.semana) && l.semana <= tope && !om.has(l.id)).sort((a, b) => a.semana - b.semana);
    const al = estado.alumnos.filter(a => a.estado === 'activo' && a.grado === x.grado && a.grupo === x.grupo).sort(ordenAlumno);
    const filas = al.map(a => { const e = statsAlumno(a, semanas);
      return { a, celdas: lecs.map(l => { const c = califDe(a.curp, l.id); return !c ? '' : c.estado === 'calificado' ? c.calificacion : c.estado === 'falta' ? 'F' : 'NE'; }), prom: e.prom, color: e.color }; });
    return { ...x, lecs, filas };
  });
}
async function concentradoExcel(grupos, nombre) {
  const datos = datosConcentrado(grupos, semanasDe(rep.periodo)), wb = new ExcelJS.Workbook(); wb.creator = 'Raíces y Estrellas';
  const FILL = { verde: 'FF2E8B57', amarillo: 'FFE0B321', azul: 'FF2F6FD1', rojo: 'FFC8403A' };
  datos.forEach(gx => {
    const ws = wb.addWorksheet(`${gx.grado}° ${gx.grupo}`, { views: [{ state: 'frozen', xSplit: 2, ySplit: 4 }] });
    ws.getCell('A1').value = `Concentrado de comprensión lectora · ${gx.grado}.° ${gx.grupo} · ${nombrePeriodo(rep.periodo)}`; ws.getCell('A1').font = { bold: true, size: 13 };
    ws.getCell('A2').value = 'F = no asistió · NE = no entregó · vacío = sin registro. El promedio no cuenta faltas.'; ws.getCell('A2').font = { italic: true, size: 9 };
    ws.getRow(3).values = ['', '', ...gx.lecs.map(l => `Sem. ${l.semana}`), '', ''];
    ws.getRow(4).values = ['N.°', 'Alumno', ...gx.lecs.map(l => l.titulo), 'Promedio', 'Semáforo'];
    [3, 4].forEach(r => { ws.getRow(r).font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 }; ws.getRow(r).eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16213F' } }; c.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; }); });
    ws.getRow(4).height = 48; ws.getColumn(1).width = 5; ws.getColumn(2).width = 38;
    gx.lecs.forEach((_, i) => { ws.getColumn(3 + i).width = 12; });
    ws.getColumn(3 + gx.lecs.length).width = 10; ws.getColumn(4 + gx.lecs.length).width = 13;
    gx.filas.forEach((f, i) => {
      const row = ws.getRow(5 + i); row.values = [f.a.lista, nombreCompleto(f.a), ...f.celdas.map(v => v === '' ? null : v), f.prom == null ? null : Math.round(f.prom * 10) / 10, f.prom == null ? '' : NOMBRE_COLOR[f.color]];
      f.celdas.forEach((v, j) => { const c = row.getCell(3 + j); c.alignment = { horizontal: 'center' }; if (typeof v === 'number') { c.numFmt = '0.0'; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[colorDe(v)] } }; c.font = { color: { argb: colorDe(v) === 'amarillo' ? 'FF2A2118' : 'FFFFFFFF' }, bold: true }; } });
      const pc = row.getCell(3 + gx.lecs.length), cc = row.getCell(4 + gx.lecs.length); pc.numFmt = '0.0'; pc.alignment = cc.alignment = { horizontal: 'center' };
      if (f.prom != null) { [pc, cc].forEach(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[f.color] } }; c.font = { bold: true, color: { argb: f.color === 'amarillo' ? 'FF2A2118' : 'FFFFFFFF' } }; }); }
    });
  });
  const buf = await wb.xlsx.writeBuffer();
  descargar(`${nombre}.xlsx`, new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
function pdfConcentrado(d, grupos) {
  const datos = datosConcentrado(grupos, semanasDe(rep.periodo)), POR = 10;
  datos.forEach((gx, gi) => {
    if (gi > 0) d.pagina();
    d.titulo(`Concentrado de comprensión lectora · ${gx.grado}.° ${gx.grupo}`, 14);
    d.parrafo(`${nombrePeriodo(rep.periodo)}. F = no asistió, NE = no entregó. El promedio no cuenta faltas.`, 8.5, '#5B4E40');
    if (!gx.lecs.length) { d.parrafo('No hay lecturas en este periodo.'); return; }
    for (let i = 0; i < gx.lecs.length; i += POR) {
      const trozo = gx.lecs.slice(i, i + POR), ultimo = i + POR >= gx.lecs.length;
      const anchoL = 38, cols = [{ t: "N.°", w: 26 }, { t: "Alumno", w: 190 }, ...trozo.map(l => ({ t: `S${l.semana}`, w: anchoL, der: true }))];
      if (ultimo) cols.push({ t: 'Promedio', w: 88 });
      if (i > 0) d.parrafo(`Continuación (semanas ${trozo[0].semana} a ${trozo[trozo.length - 1].semana}).`, 8.5, '#5B4E40');
      d.tabla(cols, gx.filas.map(f => [f.a.lista, nombreCompleto(f.a), ...f.celdas.slice(i, i + POR).map(v => typeof v === 'number' ? r1(v) : v), ...(ultimo ? [f.prom == null ? 'Sin datos' : { t: `${r1(f.prom)}  ${NOMBRE_COLOR[f.color]}`, color: f.color }] : [])]));
    }
    d.parrafo(gx.lecs.map(l => `S${l.semana}: ${l.titulo}`).join(' · '), 7.5, '#5B4E40');
  });
  d.firmas();
  return `concentrado-${grupos.length === 1 ? `${grupos[0].grado}${grupos[0].grupo.toLowerCase()}` : 'escuela'}-${slugArch(nombrePeriodo(rep.periodo))}.pdf`;
}

/* ---------- Panel directivo ---------- */
function panelDirectivo() {
  const nRev = totalRevision();
  const cv = esCV(estado.pestana);
  const tabs = cv ? CV_TABS.map(([id, t]) => [id, id === 'cv-avisar' && incA.lista ? `${t}${(n => n ? ` <span class="badge">${n}</span>` : '')(nAvisar())}` : id === 'cv-seg' && incA.lista ? `${t}${(n => n ? ` <span class="badge">${n}</span>` : '')((incA.lista || []).filter(sinSegInc).length)}` : t])
    : [['tablero', 'Tablero'], ['revision', `Revisión${nRev ? ` <span class="badge">${nRev}</span>` : ''}`], ['calendario', 'Calendario'], ['responsables', 'Responsables'], ['analisis', 'Análisis'], ['alumnos', 'Alumnos'], ['maestros', 'Maestros'], ['datos', 'Ajustes']];
  const foco = document.activeElement && document.activeElement.id === 'filtro-alumnos';
  vista.innerHTML = `<nav class="areas" aria-label="Áreas"><button type="button" data-area="lectura" aria-pressed="${!cv}">📖 Raíces y Estrellas<small>Comprensión lectora</small></button><button type="button" data-area="cv" aria-pressed="${cv}">🤝 Convivencia y familias<small>Reportes, citas y mensajes a papás</small></button></nav>
    ${cv ? '<div class="cv-buscar"><div class="cv-buscar-fila"><input type="search" id="cv-q" placeholder="🔎 Buscar alumno por nombre o apellido…" autocomplete="off" aria-label="Buscar alumno"><button type="button" class="btn linea chico" id="cv-pegar" title="Copia en WhatsApp lo que contestó la familia y tócalo aquí">📩 Pegar respuesta</button></div><div id="cv-q-res" class="busq-lista busq-flota" hidden></div></div>' : ''}
    <nav class="pestanas" role="tablist">${tabs.map(([id, t]) => `<button type="button" role="tab" data-t="${id}" aria-selected="${(cv ? padreCV(estado.pestana) : estado.pestana) === id}">${t}</button>`).join('')}</nav><div id="panel"></div>`;
  // «Copiar» en WhatsApp y aquí «Pegar respuesta»: lee lo copiado y abre la ventana para guardarlo en el expediente.
  $('#cv-pegar')?.addEventListener('click', async () => {
    let t = ''; try { t = (await navigator.clipboard.readText()) || ''; } catch { /* sin permiso: se pega a mano */ }
    try { if (!incA.lista) await cargarIncidencias(); if (!contA.mapa) await cargarContactos(); } catch (e) { console.warn(e); }
    formRespuesta(t.trim(), null); if (!t.trim()) aviso('Pega aquí lo que contestó la familia (deja presionado el cuadro y toca «Pegar»).');
  });
  if (cv) { const q = $('#cv-q'), r = $('#cv-q-res');
    q.addEventListener('input', () => { if (!incA.lista) { cvCargar(estado.pestana); } const L = buscarAlumnos(q.value); r.hidden = !q.value.trim(); r.innerHTML = L.map(filaBusq).join('') || '<p class="ayuda" style="padding:.4rem .6rem">Ningún alumno coincide.</p>'; ligarIrAl(r); });
    q.addEventListener('keydown', e => { if (e.key === 'Escape') { q.value = ''; r.hidden = true; } if (e.key === 'Enter') r.querySelector('[data-ir-al]')?.click(); });
  }
  vista.querySelectorAll('[data-area]').forEach(b => b.addEventListener('click', () => { const a = b.dataset.area === 'cv'; if (a === cv) return; if (estado.pestana === 'reportes') soltarReporte(); estado.pestana = a ? 'cv-hoy' : 'tablero'; panelDirectivo(); }));
  vista.querySelectorAll('.pestanas button').forEach(b => b.addEventListener('click', () => { if (estado.pestana === 'reportes' && b.dataset.t !== 'reportes') soltarReporte(); if (b.dataset.t === 'cv-alumno') cvA.alumno = null; estado.pestana = b.dataset.t; panelDirectivo(); }));
  ({ tablero: () => tablero($('#panel')), revision: tabRevision, analisis: tabAnalisis, calendario: tabCalendario, responsables: () => vistaResponsables($('#panel')), alumnos: tabAlumnos, reportes: tabReportes, incidencias: tabIncidencias, maestros: tabMaestros, datos: tabDatos,
    'cv-hoy': tabHoy, 'cv-alumno': tabAlumno, 'cv-seg': tabSeguimiento, 'cv-ind': tabIndicadores, 'cv-docs': tabDocs, 'cv-grupo': tabGrupo, 'cv-avisar': tabAvisar, 'cv-avisos': tabAvisos, 'cv-cumpl': tabCumpl, 'cv-citas': tabCitas, 'cv-agenda': tabDirectorio, 'cv-personal': tabPersonal, 'cv-msj': tabMensajes, 'cv-links': tabLinks, 'cv-eia': tabResultadosEIA })[estado.pestana]();
  if (cv) vigilarSubnav(); else subObs?.disconnect();
  if (foco) { const f = $('#filtro-alumnos'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
}

/* ---------- Reporte general del alumno (solo Dirección) ----------
   La Dirección crea el reporte de un alumno y comparte un link (reporte.html?r=CLAVE) con los maestros.
   Cada maestro llena su asignatura sin contraseña; aquí se ve el avance, el resumen y se imprime en carta.
   Firebase: reportes/{clave} (lo que ve el maestro), reportes/{clave}/respuestas/{materia} y reportes/{clave}/privado/direccion. */
const repA = { lista: null, abierto: null, R: null, resp: {}, dir: null, borrador: null, subs: [], plantilla: null };
const urlReporte = t => new URL('reporte.html?r=' + t, location.href).href;
function nuevoToken() { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', a = crypto.getRandomValues(new Uint8Array(24)); return [...a].map(x => c[x % c.length]).join(''); }
const plantillaBase = () => Object.fromEntries(Object.entries(PLANTILLA_INICIAL).map(([g, l]) => [g, l.map(([materia, docente]) => ({ materia, docente }))]));
async function cargarPlantilla() {
  if (repA.plantilla) return repA.plantilla;
  let p = null; try { const s = await getDoc(doc(db, 'config', 'plantilla')); if (s.exists()) p = s.data().grupos; } catch (e) { console.warn(e); }
  repA.plantilla = p || plantillaBase(); return repA.plantilla;
}
// Una sola lectura a la vez aunque varias pantallas la pidan.
function cargarReportes() { return cargarReportes.p ||= cargarReportes0().finally(() => { cargarReportes.p = null; }); }
async function cargarReportes0() {
  try { const s = await getDocs(collection(db, 'reportes')); repA.lista = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.creadoISO || '').localeCompare(a.creadoISO || '') || a.alumno.nombre.localeCompare(b.alumno.nombre, 'es')); }
  catch (e) { console.error(e); repA.lista = []; aviso('No se pudieron leer los reportes. Revisa que las reglas de seguridad estén actualizadas (versión con reportes).', true); }
}
function soltarReporte() { repA.subs.forEach(f => f()); repA.subs = []; repA.abierto = null; repA.R = null; repA.resp = {}; repA.dir = null; repA.borrador = null; }
const sumarDias = (iso, n) => { const d = fISO(iso); d.setDate(d.getDate() + n); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fCorta = iso => iso ? fechaLarga(fISO(iso)) : '—';

function tabReportes() {
  if (repA.abierto) { detalleReporte(); return; }
  const p = $('#panel');
  if (!repA.lista) { p.innerHTML = '<div class="tarjeta"><p class="cargando">Cargando reportes…</p></div>'; cargarReportes().then(() => { if (estado.pestana === 'reportes' && !repA.abierto) tabReportes(); }); return; }
  const L = repA.lista;
  p.innerHTML = `
  <div class="tarjeta">
    <h2>Reporte general del alumno</h2>
    <p class="ayuda">Para citar a la familia de un alumno: crea su reporte, comparte el link con los maestros por WhatsApp y cada quien llena su asignatura desde el celular (asistencia, uniforme, tareas, trabajo, conducta, calificación y observaciones). Aquí ves quién falta, el resumen y lo imprimes en carta para la cita.</p>
    <div class="fila-btn"><button type="button" class="btn oro" id="rep-nuevo">Nuevo reporte</button><button type="button" class="btn linea" id="rep-plant">Maestros por grupo</button>${L.some(r => r.estado === 'abierto') ? '<button type="button" class="btn linea" id="rep-pend">¿Quién falta? (todos los reportes)</button>' : ''}</div>
  </div>
  <div class="tarjeta">
    <h2>Reportes</h2>
    ${L.length ? `<div class="rep-lista">${L.map(r => { const n = Object.keys(r.enviados || {}).filter(k => r.materiaIds?.includes(k)).length, t = r.materias.length;
      return `<div class="rep-fila"><div><b>${esc(r.alumno.nombre)}</b><small>${r.alumno.grado}.° ${esc(r.alumno.grupo)} · creado el ${fCorta(r.creadoISO)} · ${r.estado === 'abierto' ? 'abierto' : 'cerrado'}</small></div>
        <div style="display:flex;align-items:center;gap:.7rem"><div><div class="barra-av"><i style="width:${t ? Math.round(n / t * 100) : 0}%"></i></div><small>${n} de ${t} maestros</small></div>
        <button type="button" class="btn linea chico" data-rep="${r.id}">Abrir</button></div></div>`; }).join('')}</div>`
      : '<p class="vacio">Todavía no hay reportes. Crea el primero con «Nuevo reporte».</p>'}
  </div>`;
  $('#rep-nuevo').addEventListener('click', formNuevoReporte);
  $('#rep-plant').addEventListener('click', editarPlantilla);
  $('#rep-pend')?.addEventListener('click', pendientesReportes);
  p.querySelectorAll('[data-rep]').forEach(b => b.addEventListener('click', () => abrirReporte(b.dataset.rep)));
}

/* ---------- Recordatorio personal al maestro que no ha llenado el reporte general ---------- */
// La familia se cita el día hábil siguiente a la fecha de entrega.
const habilSig = f => { let d = f; do { d = sumarDias(d, 1); } while ([0, 6].includes(fISO(d).getDay())); return d; };
const diaNom = f => `${DIAS_SEM[fISO(f).getDay()].toLowerCase()} ${fISO(f).getDate()}`;
function venceTxt(lim) {
  if (!lim) return '';
  const hoy = hoyISO(), fam = habilSig(lim);
  const v = lim === hoy ? `La entrega es hoy, ${diaNom(lim)}` : lim === sumarDias(hoy, 1) ? `La entrega es mañana, ${diaNom(lim)}` : lim > hoy ? `La entrega es el ${diaNom(lim)}`
    : lim === sumarDias(hoy, -1) ? `La fecha de entrega venció ayer, ${diaNom(lim)},` : `La fecha de entrega venció el ${diaNom(lim)},`;
  const f = fam < hoy ? '' : fam === hoy ? ' y la familia se presenta hoy' : fam === sumarDias(hoy, 1) ? ` y la familia se presenta mañana, ${diaNom(fam)}` : ` y la familia se presenta el ${diaNom(fam)}`;
  return v + f + '.';
}
// Agrupa lo pendiente por alumno: un solo link por alumno, con todas las asignaturas que le faltan a ese maestro.
function porAlumnoRep(items) {
  const M = new Map(); items.forEach(({ r, m }) => { if (!M.has(r.id)) M.set(r.id, { r, mats: [] }); M.get(r.id).mats.push(m.materia); });
  return [...M.values()];
}
const listaY = L => L.length < 2 ? (L[0] || '') : `${L.slice(0, -1).join(', ')} y ${L[L.length - 1]}`;
function textoRecordatorio(docente, items) {
  const al = r => `*${r.alumno.nombre}*, de ${r.alumno.grado}.° ${r.alumno.grupo}`;
  const firma = `\n\nGracias.\n${estado.config?.subdirector || 'Subdirección'}`;
  const G = porAlumnoRep(items), varias = G.some(g => g.mats.length > 1);
  const como = varias ? 'Es un solo link por alumno: al abrirlo aparecen sus asignaturas; toque cada una, llénela y envíela, y luego siga con la siguiente. Le marcará «Ya enviado» en las que termine. Toma unos dos minutos por asignatura.' : 'Toma unos dos minutos.';
  const mats = g => g.mats.length > 1 ? `sus ${g.mats.length} asignaturas: ${listaY(g.mats)}` : `su asignatura de ${g.mats[0]}`;
  if (G.length === 1) return `Estimado(a) maestro(a) ${docente}: le solicito por favor el reporte general del alumno(a) ${al(G[0].r)}, en ${mats(G[0])}. ${venceTxt(G[0].r.limite)} ${como}\n${urlReporte(G[0].r.id)}${firma}`;
  return `Estimado(a) maestro(a) ${docente}: le solicito por favor el reporte general de estos ${G.length} alumnos (${items.length} reportes en total). ${como}\n\n${G.map(g => `• ${al(g.r)}: ${g.mats.length > 1 ? `le faltan sus ${g.mats.length} asignaturas (${listaY(g.mats)})` : `le falta ${g.mats[0]}`}. ${venceTxt(g.r.limite)}\n${urlReporte(g.r.id)}`).join('\n\n')}${firma}`;
}
const recordadoTxt = (r, m) => { const t = (r.recordados || {})[m.id]; return t ? `recordado ${fLoc(t) === hoyISO() ? 'hoy' : fTab(fLoc(t))}` : ''; };
async function recordarMaestro(docente, items) {
  await cargarTelPersonal();
  if (!abrirWA(docente, textoRecordatorio(docente, items))) aviso(`No tengo el WhatsApp de ${docente}: elige su chat. Agrégalo en Familias, «Agenda del personal», para que la próxima vez abra directo.`);
  const t = new Date().toISOString();
  for (const { r, m } of items) { (r.recordados ||= {})[m.id] = t; try { await updateDoc(doc(db, 'reportes', r.id), { [`recordados.${m.id}`]: t }); } catch (e) { console.warn(e); } }
  bitacora('recordatorio de reporte general', `${docente} (${items.length})`);
}
const btnRecordar = (k, txt, extra = '') => `<button type="button" class="btn linea chico" data-rec="${esc(k)}">📲 ${txt}</button>${extra ? ` <small style="color:#2E7D4F">✓ ${extra}</small>` : ''}`;

/* Concentrado de todos los reportes abiertos: qué maestros ya llenaron y quién falta, por alumno y por maestro,
   con un solo mensaje (con los links) para el grupo de WhatsApp y versión para imprimir en carta. */
function pendientesReportes() {
  const A = (repA.lista || []).filter(r => r.estado === 'abierto').sort((a, b) => `${a.alumno.grado}${a.alumno.grupo}`.localeCompare(`${b.alumno.grado}${b.alumno.grupo}`) || a.alumno.nombre.localeCompare(b.alumno.nombre, 'es'));
  const hecho = (r, m) => !!(r.enviados || {})[m.id];
  const hoy = hoyISO(), vencido = r => r.limite && r.limite < hoy;
  const alum = r => `${r.alumno.nombre} (${r.alumno.grado}.° ${r.alumno.grupo})`;
  const porMaestro = {};
  A.forEach(r => r.materias.forEach(m => { if (/sin docente/i.test(m.docente || '')) return; const k = m.docente || 'Sin nombre'; (porMaestro[k] ||= { faltan: [], listos: 0 }); if (hecho(r, m)) porMaestro[k].listos++; else porMaestro[k].faltan.push({ r, m }); }));
  const maestros = Object.entries(porMaestro).sort((a, b) => b[1].faltan.length - a[1].faltan.length || a[0].localeCompare(b[0], 'es'));
  const pend = maestros.filter(([, v]) => v.faltan.length), listos = maestros.filter(([, v]) => !v.faltan.length);
  const totM = A.reduce((n, r) => n + r.materias.filter(m => !/sin docente/i.test(m.docente || '')).length, 0), totH = A.reduce((n, r) => n + r.materias.filter(m => !/sin docente/i.test(m.docente || '') && hecho(r, m)).length, 0);
  const lim = [...new Set(A.map(r => r.limite).filter(Boolean))].sort();
  const msj = `*Reporte general del alumno · pendientes*\n` + (lim.length ? `Fecha de entrega: ${lim.map(fCorta).join(', ')}.\n` : '') +
    `Compañeros, les comparto los reportes que aún faltan por llenar. Cada link abre el reporte del alumno; elijan su asignatura y llénenlo desde el celular. ¡Gracias!\n\n` +
    pend.map(([d, v]) => `*${d}*\n` + porAlumnoRep(v.faltan).map(g => `• ${alum(g.r)} · ${listaY(g.mats)}\n  ${urlReporte(g.r.id)}`).join('\n')).join('\n\n') +
    (listos.length ? `\n\nYa entregaron todo: ${listos.map(([d]) => d).join('; ')}. ¡Gracias!` : '');
  const conDoc = r => r.materias.filter(m => !/sin docente/i.test(m.docente || ''));
  const tablaAlumnos = A.map(r => { const ok = conDoc(r).filter(m => hecho(r, m)), no = conDoc(r).filter(m => !hecho(r, m));
    return `<div class="rep-fila" style="display:block"><b>${esc(alum(r))}</b> <small>· ${ok.length} de ${conDoc(r).length} asignaturas${r.limite ? ` · entrega: ${fCorta(r.limite)}${vencido(r) && no.length ? ' <b style="color:#a3362a">(vencido)</b>' : ''}` : ''}</small>
      <div style="margin:.35rem 0 0;font-size:.92rem"><span style="color:#2f6b3f">✓ Ya llenaron:</span> ${ok.length ? ok.map(m => esc(`${m.docente} (${m.materia})`)).join('; ') : '—'}</div>
      <div style="font-size:.92rem"><span style="color:#a3362a">✗ Faltan:</span> ${no.length ? no.map(m => esc(`${m.docente} (${m.materia})`)).join('; ') : '¡nadie!'}</div>
      <div style="font-size:.8rem;word-break:break-all;opacity:.75">${esc(urlReporte(r.id))}</div></div>`; }).join('');
  const ultRec = v => v.faltan.map(({ r, m }) => (r.recordados || {})[m.id] || '').sort().pop();
  const tablaM = conBtn => pend.map(([d, v], k) => `<div class="rep-fila" style="display:block"><b>${esc(d)}</b> <small>· le faltan ${v.faltan.length}${v.listos ? `, ya entregó ${v.listos}` : ''}</small>${conBtn ? ` <span class="fila-btn" style="display:inline-flex;margin:0 0 0 .3rem">${btnRecordar(k, `Recordarle${v.faltan.length > 1 ? ` sus ${v.faltan.length}` : ''}`, ultRec(v) ? `recordado ${fLoc(ultRec(v)) === hoy ? 'hoy' : fTab(fLoc(ultRec(v)))}` : '')}</span>` : ''}
      <ul style="margin:.3rem 0 0 1.1rem;font-size:.92rem">${porAlumnoRep(v.faltan).map(g => `<li>${esc(alum(g.r))} · ${esc(listaY(g.mats))}${g.mats.length > 1 ? ` <small>(${g.mats.length} asignaturas, un solo link)</small>` : ''} <span style="word-break:break-all;opacity:.75;font-size:.8rem">${esc(urlReporte(g.r.id))}</span></li>`).join('')}</ul></div>`).join('')
    + (listos.length ? `<p class="ayuda" style="margin-top:.6rem">✓ Ya entregaron todos sus reportes: ${esc(listos.map(([d]) => d).join('; '))}</p>` : '');
  const tablaMaestros = tablaM(false);
  const p = $('#panel');
  p.innerHTML = `<div class="fila-btn" style="margin-bottom:.8rem"><button type="button" class="btn linea chico" id="pd-volver">← Todos los reportes</button></div>
  <div class="tarjeta"><h2>¿Quién falta?</h2>
    <p class="ayuda">${A.length} reportes abiertos · ${totH} de ${totM} asignaturas llenas · ${pend.length} ${pend.length === 1 ? 'maestro' : 'maestros'} con pendientes.</p>
    <div class="fila-btn"><button type="button" class="btn oro chico" id="pd-wa">Enviar pendientes por WhatsApp</button><button type="button" class="btn linea chico" id="pd-copiar">Copiar mensaje</button><button type="button" class="btn linea chico" id="pd-imp">Imprimir o guardar PDF</button></div></div>
  <div class="tarjeta"><h2>Por maestro (lo que le falta)</h2><p class="ayuda">«Recordarle» abre el WhatsApp de ese maestro con un mensaje personal: sus alumnos pendientes, cada uno con su link, cuándo vence y cuándo viene la familia.</p>${tablaM(true) || '<p class="vacio">¡Todos los maestros ya llenaron sus reportes!</p>'}</div>
  <div class="tarjeta"><h2>Por alumno</h2>${tablaAlumnos}</div>`;
  $('#pd-volver').addEventListener('click', () => { tabReportes(); scrollTo(0, 0); });
  p.querySelectorAll('[data-rec]').forEach(b => b.addEventListener('click', async () => { const [d, v] = pend[+b.dataset.rec]; await recordarMaestro(d, v.faltan); const y = scrollY; pendientesReportes(); scrollTo(0, y); }));
  $('#pd-wa').addEventListener('click', () => open('https://wa.me/?text=' + encodeURIComponent(msj), '_blank', 'noopener'));
  $('#pd-copiar').addEventListener('click', async () => { try { await navigator.clipboard.writeText(msj); aviso('Mensaje copiado. Pégalo en el grupo de maestros.'); } catch { prompt('Copia el mensaje:', msj); } });
  $('#pd-imp').addEventListener('click', () => imprimir(`<div class="hoja-imp"><h2 style="margin:0 0 .2rem">Reporte general del alumno · ¿quién falta?</h2>
    <p style="margin:0 0 .8rem">EST 17 · Turno Vespertino · corte al ${fCorta(hoy)} · ${totH} de ${totM} asignaturas llenas</p>
    <h3>Por maestro</h3>${tablaMaestros || '<p>Nadie tiene pendientes.</p>'}<h3>Por alumno</h3>${tablaAlumnos}</div>`));
  scrollTo(0, 0);
}

async function formNuevoReporte(curpPre = '') {
  const plant = await cargarPlantilla();
  const hoy = hoyISO(), tri = (SEMANAS.filter(s => s.inicio <= hoy).pop() || SEMANAS[0]).trimestre;
  const desde = (SEMANAS.find(s => s.trimestre === tri) || SEMANAS[0]).inicio;
  let dia = hoy, habiles = 0; while (habiles < 2) { dia = sumarDias(dia, 1); const w = fISO(dia).getDay(); if (w > 0 && w < 6) habiles++; }
  let sel = null;
  abrirModal('Nuevo reporte de alumno', `
    <div class="campo"><label for="nr-buscar">Alumno</label><input id="nr-buscar" type="search" placeholder="Escribe nombre o apellido" autocomplete="off"></div>
    <div id="nr-res" class="lista-nombres"></div>
    <div id="nr-sel" hidden></div>
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700">Motivo de la cita</legend>
      ${MOTIVOS_REPORTE.map((m, i) => `<label class="check"><input type="checkbox" data-mot="${i}"> ${esc(m)}</label>`).join('')}</fieldset>
    <div class="rp-nums">
      <div class="campo"><label for="nr-desde">Periodo: desde</label><input id="nr-desde" type="date" value="${desde}"></div>
      <div class="campo"><label for="nr-hasta">hasta</label><input id="nr-hasta" type="date" value="${hoy}"></div>
      <div class="campo"><label for="nr-limite">Los maestros lo llenan antes del</label><input id="nr-limite" type="date" value="${dia}"></div>
    </div>
    <div id="nr-mats"></div>
    <p id="nr-error" class="error" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="nr-crear">Crear reporte y obtener el link</button></div>`);
  const activos = estado.alumnos.filter(a => a.estado === 'activo');
  const pintarRes = () => {
    const q = normal($('#nr-buscar').value);
    const r = q.length < 2 ? [] : activos.filter(a => normal(nombreCompleto(a) + ' ' + a.nombres + ' ' + a.paterno).includes(q)).sort(ordenAlumno).slice(0, 8);
    $('#nr-res').innerHTML = r.map(a => `<button type="button" data-curp="${a.curp}"><b>${esc(nombreCompleto(a))}</b><span>${a.grado}.° ${esc(a.grupo)}</span></button>`).join('') || (q.length >= 2 ? '<p class="ayuda">Ningún alumno activo coincide.</p>' : '');
    $('#nr-res').querySelectorAll('[data-curp]').forEach(b => b.addEventListener('click', () => { sel = activos.find(a => a.curp === b.dataset.curp); elegido(); }));
  };
  const elegido = () => {
    $('#nr-res').innerHTML = ''; $('#nr-buscar').value = '';
    $('#nr-sel').hidden = false;
    $('#nr-sel').innerHTML = `<div class="aviso-dir"><b>${esc(nombreCompleto(sel))}</b> · ${sel.grado}.° ${esc(sel.grupo)} <button type="button" class="btn-texto" id="nr-otro" style="color:var(--corteza)">cambiar</button></div>`;
    $('#nr-otro').addEventListener('click', () => { sel = null; $('#nr-sel').hidden = true; $('#nr-mats').innerHTML = ''; $('#nr-buscar').focus(); });
    const mats = plant[sel.grado + sel.grupo] || [];
    const dosTec = mats.filter(m => /^tecnolog/i.test(m.materia)).length > 1;
    $('#nr-mats').innerHTML = `<fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700">Asignaturas que van en el reporte</legend>
      ${dosTec ? '<p class="ayuda">Este grupo tiene dos talleres de Tecnología: deja marcado solo el que lleva el alumno.</p>' : ''}
      ${mats.map((m, i) => `<label class="check"><input type="checkbox" data-mat="${i}" checked> ${esc(m.materia)} <span class="ayuda">· ${esc(m.docente)}</span></label>`).join('')}</fieldset>`;
  };
  $('#nr-buscar').addEventListener('input', pintarRes);
  if (typeof curpPre === 'string' && curpPre) { sel = activos.find(a => a.curp === curpPre) || null; if (sel) elegido(); }
  $('#nr-crear').addEventListener('click', async e => {
    const err = $('#nr-error');
    if (!sel) { err.textContent = 'Elige al alumno.'; return; }
    const mats = (plant[sel.grado + sel.grupo] || []).filter((m, i) => document.querySelector(`[data-mat="${i}"]`)?.checked);
    if (!mats.length) { err.textContent = 'Marca al menos una asignatura.'; return; }
    const d1 = $('#nr-desde').value, d2 = $('#nr-hasta').value;
    if (!d1 || !d2 || d1 > d2) { err.textContent = 'Revisa el periodo: la fecha «desde» debe ser anterior a «hasta».'; return; }
    e.target.disabled = true; e.target.textContent = 'Creando…';
    const token = nuevoToken(), materias = mats.map((m, i) => ({ id: 'm' + i, materia: m.materia, docente: m.docente }));
    const R = { token, curp: sel.curp, alumno: { nombre: nombreCompleto(sel), grado: sel.grado, grupo: sel.grupo, lista: sel.lista || null },
      desde: d1, hasta: d2, limite: $('#nr-limite').value || null, materias, materiaIds: materias.map(m => m.id), estado: 'abierto', enviados: {}, creado: serverTimestamp(), creadoISO: hoyISO() };
    const motivos = [...document.querySelectorAll('[data-mot]:checked')].map(x => MOTIVOS_REPORTE[+x.dataset.mot]);
    try {
      const lote = writeBatch(db);
      lote.set(doc(db, 'reportes', token), R);
      lote.set(doc(db, 'reportes', token, 'privado', 'direccion'), { motivos, antecedentes: '', acuerdos: '', compAlumno: '', compFamilia: '', cita: '', tutor: '' });
      await lote.commit();
      bitacora('reporte de alumno creado', `${R.alumno.nombre}, ${sel.grado}.° ${sel.grupo}`);
      cerrarModal(); repA.lista = null; abrirReporte(token);
    } catch (x) { console.error(x); e.target.disabled = false; e.target.textContent = 'Crear reporte y obtener el link'; err.textContent = 'No se pudo crear. Revisa la conexión y que las reglas de seguridad estén actualizadas (versión con reportes).'; }
  });
  $('#nr-buscar').focus();
}

function abrirReporte(id) {
  soltarReporte(); repA.abierto = id;
  repA.subs.push(onSnapshot(doc(db, 'reportes', id), s => { if (!s.exists()) { soltarReporte(); repA.lista = null; if (estado.pestana === 'reportes') tabReportes(); return; } repA.R = { id, ...s.data() }; if (estado.pestana === 'reportes' && repA.abierto === id) detalleReporte(); }, e => console.error(e)));
  repA.subs.push(onSnapshot(collection(db, 'reportes', id, 'respuestas'), s => { repA.resp = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); if (estado.pestana === 'reportes' && repA.abierto === id) detalleReporte(); }, e => console.error(e)));
  getDoc(doc(db, 'reportes', id, 'privado', 'direccion')).then(s => { repA.dir = s.exists() ? s.data() : {}; if (estado.pestana === 'reportes' && repA.abierto === id) detalleReporte(); }).catch(e => { console.error(e); repA.dir = {}; });
  detalleReporte(); scrollTo(0, 0);
}

// Resumen automático de las respuestas.
// Reprobada: solo si la calificación es menor de la mínima (el «en riesgo» que marca el maestro se muestra aparte).
const reprobada = r => r.calificacion != null && r.calificacion !== '' && +r.calificacion < MINIMA_REPORTE;
function resumenReporte(R, resp) {
  const filas = R.materias.map(m => ({ m, r: resp[m.id] || null }));
  const hechas = filas.filter(f => f.r);
  const riesgo = hechas.filter(f => f.r.riesgo || (f.r.calificacion != null && f.r.calificacion < MINIMA_REPORTE));
  const sum = k => hechas.reduce((s, f) => s + (f.r[k] || 0), 0);
  const conTareas = hechas.filter(f => f.r.tareasTot);
  const cals = hechas.map(f => f.r.calificacion).filter(x => x != null);
  const conductas = {}; hechas.forEach(f => (f.r.conducta || []).forEach(c => { (conductas[c] = conductas[c] || []).push(f.m.materia); }));
  const ops = Object.fromEntries(OPCIONES_REPORTE.map(o => [o.id, { mal: hechas.filter(f => f.r[o.id] === 2).map(f => f.m.materia), regular: hechas.filter(f => f.r[o.id] === 1).map(f => f.m.materia) }]));
  return { filas, hechas, riesgo, faltas: sum('faltas'), retardos: sum('retardos'), tareasEnt: conTareas.reduce((s, f) => s + (f.r.tareasEnt || 0), 0), tareasTot: conTareas.reduce((s, f) => s + f.r.tareasTot, 0),
    promedio: prom(cals), conductas: Object.entries(conductas).sort((a, b) => b[1].length - a[1].length), ops };
}
function lecturaDeReporte(R) {
  const a = estado.alumnos.find(x => x.curp === R.curp); if (!a) return null;
  const s = statsAlumno(a, semanasDe({ tipo: 'rango', desde: R.desde, hasta: R.hasta }));
  return s.cal.length ? s : null;
}
const semOp = v => `<span class="sem ${v == null ? 'nx' : 'n' + v}" title="${v == null ? 'Sin dato' : ['Bien', 'Regular', 'Atención'][v]}"></span>`;

function detalleReporte() {
  const p = $('#panel'), R = repA.R;
  if (!R) { p.innerHTML = '<div class="tarjeta"><p class="cargando">Abriendo reporte…</p></div>'; return; }
  const S = resumenReporte(R, repA.resp), url = urlReporte(R.id), abierto = R.estado === 'abierto';
  const dir = repA.borrador || repA.dir || {};
  const lec = lecturaDeReporte(R);
  const msj = `Maestros: les pido llenar el reporte del alumno *${R.alumno.nombre}* (${R.alumno.grado}.° ${R.alumno.grupo})${R.limite ? ` a más tardar el ${fCorta(R.limite)}` : ''}. Cada quien elige su asignatura; toma unos dos minutos:\n${url}`;
  const fila = (k, v, mal) => `<div class="${mal ? 'mal' : ''}"><b>${v}</b>${k}</div>`;
  p.innerHTML = `
  <div class="fila-btn" style="margin-bottom:.8rem"><button type="button" class="btn linea chico" id="rep-volver">← Todos los reportes</button></div>
  <div class="rp-alumno"><p class="rp-kicker">Reporte general del alumno · ${abierto ? 'abierto' : 'cerrado'}</p><h1>${esc(R.alumno.nombre)}</h1>
    <p>${R.alumno.grado}.° «${esc(R.alumno.grupo)}» · del ${fCorta(R.desde)} al ${fCorta(R.hasta)}${R.limite ? ` · los maestros lo llenan antes del ${fCorta(R.limite)}` : ''}</p></div>

  <div class="tarjeta">
    <h2>Link para los maestros</h2>
    ${abierto ? `<p class="ayuda">Mándalo al grupo de WhatsApp de maestros. No pide contraseña: solo abre este reporte y deja de funcionar cuando lo cierres.</p>
    <div class="rep-link"><span style="flex:1">${esc(url)}</span></div>
    <div class="fila-btn"><button type="button" class="btn oro chico" id="rep-wa">Enviar por WhatsApp</button><button type="button" class="btn linea chico" id="rep-copiar">Copiar mensaje</button></div>`
    : '<p class="ayuda">El reporte está cerrado: el link ya no funciona. Si un maestro aún debe llenarlo, vuelve a abrirlo.</p>'}
    <h3 style="margin-top:1rem">Avance: ${S.hechas.length} de ${R.materias.length} asignaturas</h3>
    <div class="rep-mats">${S.filas.map(f => `<div class="rep-mat${f.r ? ' ok' : ''}">${f.r ? '✓' : '⏳'} <b>${esc(f.m.materia)}</b><small>${esc(f.r?.docente || f.m.docente)}${!f.r && abierto && !/sin docente/i.test(f.m.docente || '') ? ` · <button type="button" class="btn-texto" data-cmae="${esc(f.m.id)}" style="color:var(--corteza);font-size:inherit">✏️ cambiar</button>` : ''}</small>${!f.r && abierto && !/sin docente/i.test(f.m.docente || '') ? `<span style="display:block;margin-top:.2rem">${btnRecordar(f.m.id, 'Recordarle', recordadoTxt(R, f.m))}</span>` : ''}${!f.r && abierto && /sin docente/i.test(f.m.docente || '') ? `<span style="display:block;margin-top:.2rem"><button type="button" class="btn linea chico" data-asig="${esc(f.m.materia)}">👤 Asignar maestro</button></span>` : ''}</div>`).join('')}</div>
    ${abierto && S.hechas.length < R.materias.length ? `<p class="ayuda">«Recordarle» le manda a ese maestro, por WhatsApp y en privado, el link de este alumno con la fecha de entrega y el día que viene la familia.</p>` : ''}
  </div>

  <div class="tarjeta">
    <h2>Resumen</h2>
    ${S.hechas.length ? `<div class="rep-res">
      ${fila('asignaturas en riesgo de reprobar', S.riesgo.length, S.riesgo.length)}
      ${fila('promedio de lo reportado', r1(S.promedio), S.promedio != null && S.promedio < MINIMA_REPORTE)}
      ${fila('faltas en total', S.faltas, S.faltas >= 5)}
      ${fila('retardos en total', S.retardos, S.retardos >= 5)}
      ${S.tareasTot ? fila('tareas entregadas', `${S.tareasEnt} / ${S.tareasTot}`, S.tareasEnt / S.tareasTot < .6) : ''}
      ${lec ? fila('comprensión lectora (Raíces y Estrellas)', r1(lec.prom), lec.prom < 6) : ''}
    </div>
    ${S.riesgo.length ? `<p><b>En riesgo:</b> ${S.riesgo.map(f => esc(f.m.materia) + (f.r.calificacion != null ? ` (${f.r.calificacion})` : '')).join(', ')}.</p>` : ''}
    ${S.conductas.length ? `<p><b>Conductas señaladas:</b></p><ul>${S.conductas.map(([c, ms]) => `<li>${esc(c)}: <b>${ms.length}</b> ${ms.length === 1 ? 'asignatura' : 'asignaturas'} <span class="ayuda">(${ms.map(esc).join(', ')})</span></li>`).join('')}</ul>` : '<p>Ningún maestro señaló problemas de conducta.</p>'}
    <div class="tabla-envol"><table class="rep-tabla"><thead><tr><th>Asignatura</th><th>Faltas</th><th>Ret.</th><th>Tareas</th><th>Calif.</th>${OPCIONES_REPORTE.map(o => `<th title="${esc(o.nombre)}">${esc(o.corto)}</th>`).join('')}</tr></thead>
      <tbody>${S.filas.map(({ m, r }) => r ? `<tr><td>${esc(m.materia)}</td><td>${r.faltas ?? '—'}</td><td>${r.retardos ?? '—'}</td><td>${r.tareasTot ? `${r.tareasEnt ?? 0}/${r.tareasTot}` : '—'}</td><td${reprobada(r) ? ' style="color:var(--rojo);font-weight:700"' : ''}>${r.calificacion ?? '—'}${r.riesgo && !reprobada(r) ? ' <span title="El maestro lo marcó en riesgo de reprobar" style="color:#B7791F;font-size:.8em">⚠</span>' : r.riesgo ? ' ⚠' : ''}</td>${OPCIONES_REPORTE.map(o => `<td>${semOp(r[o.id])}</td>`).join('')}</tr>`
        : `<tr><td>${esc(m.materia)}</td><td colspan="${4 + OPCIONES_REPORTE.length}" class="ayuda" style="text-align:left">Pendiente · ${esc(m.docente || '')}${abierto && !/sin docente/i.test(m.docente || '') ? ` ${btnRecordar(m.id, 'Recordarle', recordadoTxt(R, m))}` : ''}</td></tr>`).join('')}</tbody></table></div>
    <p class="ayuda">Calificación en <b style="color:var(--rojo)">rojo</b>: reprobatoria (menor de ${MINIMA_REPORTE}). <span style="color:#B7791F">⚠</span> el maestro lo marcó en riesgo de reprobar.</p>
    <p class="ayuda"><span class="sem n0"></span> bien · <span class="sem n1"></span> regular · <span class="sem n2"></span> requiere atención. Pasa el dedo o el ratón sobre los encabezados para ver el rubro.</p>
    <details><summary><b>Observaciones de los maestros</b></summary>
      ${S.hechas.map(({ m, r }) => TEXTOS_REPORTE.some(t => r[t.id]) ? `<div style="margin:.7rem 0"><b>${esc(m.materia)}</b> <span class="ayuda">· ${esc(r.docente)}</span>${TEXTOS_REPORTE.filter(t => r[t.id]).map(t => `<p style="margin:.2rem 0"><i>${esc(t.nombre)}:</i> ${esc(r[t.id])}</p>`).join('')}</div>` : '').join('') || '<p class="ayuda">Sin observaciones escritas.</p>'}
    </details>` : '<p class="ayuda">Todavía ningún maestro ha enviado su parte. El resumen aparece en cuanto llegue la primera.</p>'}
  </div>

  <form class="tarjeta" id="rep-dir">
    <h2>Lo que llena la Dirección</h2>
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700">Motivo de la cita</legend>
      ${MOTIVOS_REPORTE.map((m, i) => `<label class="check"><input type="checkbox" data-dmot="${i}" ${(dir.motivos || []).includes(m) ? 'checked' : ''}> ${esc(m)}</label>`).join('')}</fieldset>
    <div class="rp-nums"><div class="campo"><label for="rd-tutor">Madre, padre o tutor que asiste</label><input id="rd-tutor" value="${esc(dir.tutor || '')}"></div>
      <div class="campo"><label for="rd-cita">Fecha de la cita</label><input id="rd-cita" type="date" value="${esc(dir.cita || '')}"></div></div>
    ${[['antecedentes', 'Antecedentes', 'Ej.: Se citó a la familia en septiembre por tareas; se comprometió a revisar la libreta cada semana.'],
       ['acuerdos', 'Acuerdos de la reunión', 'Ej.: El alumno entregará las tareas pendientes de Matemáticas el viernes 20; la tutora revisará su avance cada lunes.'],
       ['compAlumno', 'Compromisos del alumno', 'Ej.: Traer el uniforme completo y dejar el celular en la mochila durante las clases.'],
       ['compFamilia', 'Compromisos de la familia', 'Ej.: Revisar y firmar la libreta todos los días y presentarse a la siguiente cita en un mes.']].map(([k, n, ej]) =>
      `<div class="campo"><label for="rd-${k}">${n}</label><textarea id="rd-${k}" rows="3">${esc(dir[k] || '')}</textarea><p class="rp-ej">💡 ${ej}</p></div>`).join('')}
    <div class="fila-btn"><button type="submit" class="btn">Guardar</button></div>
  </form>

  <div class="tarjeta">
    <h2>Imprimir y cerrar</h2>
    <p class="ayuda">La hoja sale en tamaño carta, con el concentrado de todas las asignaturas, las observaciones, lo de la Dirección y espacio para firmas.${S.hechas.length < R.materias.length ? ` <b>Aún faltan ${R.materias.length - S.hechas.length} asignaturas;</b> saldrán como «pendiente».` : ''}</p>
    <label class="check"><input type="checkbox" id="rep-inc" checked> Incluir las incidencias del alumno (los reportes de conducta de la pestaña Incidencias)</label>
    <label class="check"><input type="checkbox" id="rep-inc-conf"> Mostrar también lo que pasó en las incidencias 🔒 confidenciales <span class="ayuda">(si no, salen solo con la fecha, quién reportó y la leyenda de confidencial)</span></label>
    <div class="fila-btn">
      <button type="button" class="btn oro" id="rep-imprimir">Imprimir reporte</button>
      <button type="button" class="btn linea" id="rep-estado">${abierto ? 'Cerrar reporte (el link deja de funcionar)' : 'Volver a abrir el reporte'}</button>
      <button type="button" class="btn peligro" id="rep-borrar">Eliminar reporte</button>
    </div>
  </div>`;

  $('#rep-volver').addEventListener('click', () => { soltarReporte(); repA.lista = null; tabReportes(); scrollTo(0, 0); });
  if (abierto) {
    $('#rep-wa').addEventListener('click', () => open('https://wa.me/?text=' + encodeURIComponent(msj), '_blank', 'noopener'));
    p.querySelectorAll('[data-asig]').forEach(b => b.addEventListener('click', () => editarPlantilla(b.dataset.asig)));
    p.querySelectorAll('[data-cmae]').forEach(b => b.addEventListener('click', () => { const m = R.materias.find(x => x.id === b.dataset.cmae); if (m) cambiarMaestroRep(R, m); }));
    p.querySelectorAll('[data-rec]').forEach(b => b.addEventListener('click', async () => { const m = R.materias.find(x => x.id === b.dataset.rec); if (!m) return; await recordarMaestro(m.docente, [{ r: R, m }]); detalleReporte(); }));
    $('#rep-copiar').addEventListener('click', async () => { try { await navigator.clipboard.writeText(msj); aviso('Mensaje copiado. Pégalo en el grupo de maestros.'); } catch { prompt('Copia el mensaje:', msj); } });
  }
  const form = $('#rep-dir');
  const leerDir = () => ({ motivos: [...form.querySelectorAll('[data-dmot]:checked')].map(x => MOTIVOS_REPORTE[+x.dataset.dmot]), tutor: $('#rd-tutor').value.trim(), cita: $('#rd-cita').value,
    ...Object.fromEntries(['antecedentes', 'acuerdos', 'compAlumno', 'compFamilia'].map(k => [k, $('#rd-' + k).value.trim()])) });
  form.addEventListener('input', () => { repA.borrador = leerDir(); });
  form.addEventListener('change', () => { repA.borrador = leerDir(); });
  form.addEventListener('submit', async e => {
    e.preventDefault(); const d = leerDir();
    try { await setDoc(doc(db, 'reportes', R.id, 'privado', 'direccion'), d); repA.dir = d; repA.borrador = null; aviso('Guardado.'); }
    catch (x) { console.error(x); aviso('No se pudo guardar. Revisa la conexión.', true); }
  });
  $('#rep-imprimir').addEventListener('click', async e => {
    let inc = null; const conf = $('#rep-inc-conf').checked;
    if ($('#rep-inc').checked) {
      e.target.disabled = true;
      try { await cargarIncidencias(); } catch (x) { console.error(x); }
      e.target.disabled = false;
      const nom = normal(R.alumno.nombre);
      inc = (incA.lista || []).filter(i => R.curp ? i.curp === R.curp : normal(i.alumno || '') === nom).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    }
    imprimirReporte(R, S, repA.borrador || repA.dir || {}, lec, inc, conf);
  });
  $('#rep-estado').addEventListener('click', async () => {
    if (abierto && S.hechas.length < R.materias.length && !confirm(`Aún faltan ${R.materias.length - S.hechas.length} asignaturas. Si lo cierras, esos maestros ya no podrán llenarlo. ¿Cerrar?`)) return;
    try { await updateDoc(doc(db, 'reportes', R.id), { estado: abierto ? 'cerrado' : 'abierto' }); bitacora(abierto ? 'reporte de alumno cerrado' : 'reporte de alumno reabierto', R.alumno.nombre); }
    catch (x) { console.error(x); aviso('No se pudo cambiar. Revisa la conexión.', true); }
  });
  $('#rep-borrar').addEventListener('click', async () => {
    if (!confirm(`¿Eliminar el reporte de ${R.alumno.nombre}? Se borran también las respuestas de los maestros. No se puede deshacer.`)) return;
    try {
      const lote = writeBatch(db);
      Object.keys(repA.resp).forEach(k => lote.delete(doc(db, 'reportes', R.id, 'respuestas', k)));
      lote.delete(doc(db, 'reportes', R.id, 'privado', 'direccion')); lote.delete(doc(db, 'reportes', R.id));
      await lote.commit(); bitacora('reporte de alumno eliminado', R.alumno.nombre);
      soltarReporte(); repA.lista = null; tabReportes(); aviso('Reporte eliminado.');
    } catch (x) { console.error(x); aviso('No se pudo eliminar. Revisa la conexión.', true); }
  });
}

function imprimirReporte(R, S, D, lec, inc = null, conf = false) {
  const c = estado.config || {};
  const txt = v => v == null || v === '' ? '—' : esc(v);
  const opT = (o, v) => v == null ? '—' : ['✓', '±', '✗'][v];
  const caja = (t, v) => `<h2>${t}</h2><div class="rg-caja">${esc(v || '')}</div>`;
  imprimir(`<section class="hoja-imp rg">
    <div class="rg-cab"><img src="logo-escuela.jpg" alt=""><div><b>Escuela Secundaria Técnica N.° 17 · Turno Vespertino</b><span>C.C.T. 04DST0017E · San Francisco de Campeche, Campeche · Ciclo escolar ${CICLO}</span></div></div>
    <h1>Reporte general del alumno</h1>
    <div class="rg-datos">
      <div><small>Alumno(a)</small>${esc(R.alumno.nombre)}</div><div><small>Grado y grupo</small>${R.alumno.grado}.° «${esc(R.alumno.grupo)}»</div><div><small>Fecha de la cita</small>${D.cita ? fCorta(D.cita) : '________________'}</div>
      <div><small>Periodo que abarca</small>Del ${fCorta(R.desde)} al ${fCorta(R.hasta)}</div><div><small>Madre, padre o tutor</small>${txt(D.tutor)}</div><div><small>Motivo</small>${(D.motivos || []).map(esc).join('; ') || '—'}</div>
    </div>
    <div class="rg-res">
      <div>Asignaturas en riesgo<b>${S.riesgo.length} de ${R.materias.length}</b></div>
      <div>Faltas / retardos<b>${S.faltas} / ${S.retardos}</b></div>
      <div>Tareas entregadas<b>${S.tareasTot ? `${S.tareasEnt} de ${S.tareasTot}` : '—'}</b></div>
      <div>Comprensión lectora<b>${lec ? r1(lec.prom) : '—'}</b></div>
    </div>
    <h2>Concentrado por asignatura</h2>
    <table><thead><tr><th>Asignatura</th><th>Docente</th><th>Faltas</th><th>Ret.</th><th>Tareas</th><th>Calif.</th>${OPCIONES_REPORTE.map(o => `<th>${esc(o.corto)}</th>`).join('')}</tr></thead>
    <tbody>${S.filas.map(({ m, r }) => r ? `<tr><td class="izq">${esc(m.materia)}</td><td class="izq">${esc(r.docente)}</td><td>${txt(r.faltas)}</td><td>${txt(r.retardos)}</td><td>${r.tareasTot ? `${r.tareasEnt ?? 0}/${r.tareasTot}` : '—'}</td><td class="${reprobada(r) ? 'riesgo' : ''}">${txt(r.calificacion)}${r.riesgo ? ' *' : ''}</td>${OPCIONES_REPORTE.map(o => `<td>${opT(o, r[o.id])}</td>`).join('')}</tr>`
      : `<tr><td class="izq">${esc(m.materia)}</td><td class="izq">${esc(m.docente)}</td><td colspan="${4 + OPCIONES_REPORTE.length}">Pendiente</td></tr>`).join('')}</tbody></table>
    <p class="rg-ley">✓ bien · ± regular · ✗ requiere atención · * en riesgo de reprobar. ${OPCIONES_REPORTE.map(o => `${o.corto} = ${o.nombre}`).join('; ')}.</p>
    <h2>Conductas señaladas por los docentes</h2>
    ${S.conductas.length ? `<table><tbody>${S.conductas.map(([k, ms]) => `<tr><td class="izq" style="width:40%">${esc(k)}</td><td class="izq">${ms.map(esc).join(', ')}</td></tr>`).join('')}</tbody></table>` : '<p>Ningún docente señaló problemas de conducta.</p>'}
    <h2>Observaciones de los docentes</h2>
    <div class="rg-obs">${S.hechas.filter(({ r }) => TEXTOS_REPORTE.some(t => r[t.id])).map(({ m, r }) => `<p><b>${esc(m.materia)}:</b> ${TEXTOS_REPORTE.filter(t => r[t.id]).map(t => `<i>${esc(t.nombre)}:</i> ${esc(r[t.id])}`).join(' ')}</p>`).join('') || '<p>Sin observaciones escritas.</p>'}</div>
    ${inc ? `<h2>Incidencias registradas (${inc.length})</h2>${inc.length ? `<p style="margin:0 0 3pt">${(n => `${n} atendida${n === 1 ? '' : 's'}`)(inc.filter(i => estInc(i) === 'atendido').length)} · ${(n => `${n} en seguimiento`)(inc.filter(i => estInc(i) === 'seguimiento').length)} · ${(n => `${n} pendiente${n === 1 ? '' : 's'}`)(inc.filter(i => estInc(i) === 'pendiente').length)}${inc.some(i => (i.tipos || []).includes('Acta circunstanciada')) ? ' · incluye acta circunstanciada' : ''}.</p>${tablaIncAlumno(inc, conf)}` : '<p>Sin incidencias registradas en la Subdirección.</p>'}` : ''}
    ${D.antecedentes ? caja('Antecedentes', D.antecedentes) : ''}
    ${caja('Acuerdos', D.acuerdos)}
    ${caja('Compromisos del alumno', D.compAlumno)}
    ${caja('Compromisos de la familia', D.compFamilia)}
    <div class="rg-firmas"><div>Madre, padre o tutor<br>${esc(D.tutor || '')}</div><div>Alumno(a)<br>${esc(R.alumno.nombre)}</div><div>${esc(c.subdirector || 'Subdirección')}<br>${esc(c.cargoSubdirector || 'Subdirector')}</div><div>${esc(c.director || 'Dirección')}<br>${esc(c.cargoDirector || 'Director')}</div></div>
  </section>`);
}

// Guarda los maestros por grupo y pasa el cambio a los reportes abiertos (solo asignaturas que nadie ha llenado).
// Regresa cuántos reportes se actualizaron, o -1 si no se pudo guardar.
async function guardarPlantilla(copia) {
  try { await setDoc(doc(db, 'config', 'plantilla'), { grupos: copia, actualizado: serverTimestamp() }); repA.plantilla = copia; bitacora('maestros por grupo actualizados', ''); }
  catch (x) { console.error(x); aviso('No se pudo guardar. Revisa la conexión.', true); return -1; }
  let nRep = 0;
  try { if (!repA.lista) await cargarReportes();
    for (const r of (repA.lista || []).filter(x => x.estado === 'abierto')) {
      const P = copia[`${r.alumno.grado}${r.alumno.grupo}`] || []; let cambio = false;
      const mats = r.materias.map(m => { const n = P.find(x => x.materia === m.materia); if (n && n.docente && n.docente !== m.docente && !(r.enviados || {})[m.id]) { cambio = true; return { ...m, docente: n.docente }; } return m; });
      if (cambio) { await updateDoc(doc(db, 'reportes', r.id), { materias: mats }); r.materias = mats; if (repA.R?.id === r.id) repA.R.materias = mats; nRep++; }
    }
  } catch (x) { console.error(x); aviso('Se guardaron los maestros, pero no se pudieron actualizar los reportes abiertos.', true); }
  return nRep;
}
// Cambiar el maestro de una asignatura desde un reporte: solo en ese reporte o también en todos los grupos donde da esa materia.
async function cambiarMaestroRep(R, m) {
  const plant = await cargarPlantilla(), viejo = m.docente || '';
  const gruposDe = Object.entries(plant).filter(([, L]) => L.some(x => x.materia === m.materia && (x.docente === viejo || mismaPersona(x.docente, viejo)))).map(([g]) => g);
  const docs = [...new Set([...nombresPersonal(), ...Object.values(plant).flat().map(x => x.docente)].filter(n => n && !/sin docente/i.test(n)))].sort((a, b) => a.localeCompare(b, 'es'));
  abrirModal(`Cambiar maestro de ${m.materia}`, `<p>Ahora: <b>${esc(viejo || 'sin maestro')}</b></p>
    <datalist id="cm-docs">${docs.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="campo"><label for="cm-n">Nuevo maestro(a)</label><input id="cm-n" list="cm-docs" placeholder="Escribe el nombre"></div>
    <label class="check"><input type="radio" name="cm-donde" value="todos" checked> En este reporte y en <b>${gruposDe.length > 1 ? `los ${gruposDe.length} grupos` : 'el grupo'}</b> donde ${esc(viejo || 'nadie')} da ${esc(m.materia)}${gruposDe.length ? ` (${gruposDe.map(gNomInc).join(', ')})` : ''}. También cambia en los demás reportes abiertos.</label>
    <label class="check"><input type="radio" name="cm-donde" value="este"> Solo en este reporte</label>
    <div class="fila-btn"><button type="button" class="btn oro" id="cm-ok">Guardar</button></div>`);
  $('#cm-ok').addEventListener('click', async e => {
    const n = $('#cm-n').value.trim(); if (!n) { aviso('Escribe el nombre del maestro.', true); return; }
    e.target.disabled = true;
    const mats = R.materias.map(x => x.id === m.id ? { ...x, docente: n } : x);
    try { await updateDoc(doc(db, 'reportes', R.id), { materias: mats }); R.materias = mats; const L = (repA.lista || []).find(x => x.id === R.id); if (L) L.materias = mats; }
    catch (x) { console.error(x); aviso('No se pudo cambiar. Revisa la conexión.', true); e.target.disabled = false; return; }
    let extra = '';
    if (document.querySelector('[name=cm-donde]:checked').value === 'todos') {
      const g0 = `${R.alumno.grado}${R.alumno.grupo}`, copia = JSON.parse(JSON.stringify(plant));
      [...new Set([...gruposDe, g0])].forEach(g => (copia[g] || []).forEach(x => { if (x.materia === m.materia && (g === g0 || x.docente === viejo || mismaPersona(x.docente, viejo))) x.docente = n; }));
      const k = await guardarPlantilla(copia); if (k > 0) extra = ` y en ${k} reporte${k === 1 ? '' : 's'} abierto${k === 1 ? '' : 's'} más`;
      if (k >= 0) extra = ` en sus grupos${extra}`;
    }
    cerrarModal(); bitacora('maestro cambiado en reporte', `${m.materia}: ${n}`); aviso(`Listo: ${n} quedó en ${m.materia}${extra}.`); detalleReporte();
  });
}
function editarPlantilla(matIni) {
  cargarPlantilla().then(plant => {
    let g = LISTA_GRUPOS[0].id; const copia = JSON.parse(JSON.stringify(plant)), pl = { mat: typeof matIni === 'string' ? matIni : 'Español', abrir: true };
    const pintar = () => {
      const mats = [...new Set(Object.values(copia).flat().map(m => m.materia).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
      const docs = [...new Set([...nombresPersonal(), ...Object.values(copia).flat().map(m => m.docente)].filter(n => n && !/sin docente/i.test(n)))].sort((a, b) => a.localeCompare(b, 'es'));
      $('#modal-cuerpo').innerHTML = `<datalist id="pl-docs">${docs.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <details class="tarjeta" style="margin:0 0 .8rem" ${pl.abrir ? 'open' : ''}><summary><b>🔁 Cambiar el maestro de una asignatura en varios grupos</b></summary>
          <p class="ayuda">Por ejemplo, cuando llega la maestra de Español: escoge la asignatura, escribe su nombre (te sugiere los que ya están en la plataforma) y marca sus grupos.</p>
          <div class="rp-nums"><div class="campo"><label for="pl-cm">Asignatura</label><select id="pl-cm">${mats.map(x => `<option ${pl.mat === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
            <div class="campo"><label for="pl-cd">Nuevo maestro(a)</label><input id="pl-cd" list="pl-docs" value="${esc(pl.doc || '')}" placeholder="Escribe el nombre"></div></div>
          <div id="pl-cg"></div>
          <div class="fila-btn"><button type="button" class="btn oro chico" id="pl-cok">Guardar en los grupos marcados</button></div></details>
        <p class="ayuda">Asignaturas y maestros de cada grupo, tomados del Horario General Oficial 2026-2027. Corrige aquí cuando cambie un maestro. Al guardar, el cambio se usa en los reportes nuevos <b>y en los reportes abiertos</b> en las asignaturas que todavía no se llenan.</p>
        <div class="grupos" role="group" aria-label="Grupos">${LISTA_GRUPOS.map(x => `<button type="button" class="grupo g${x.grado}" data-pg="${x.id}" aria-pressed="${g === x.id}"><b>${x.grado}.° ${x.grupo}</b></button>`).join('')}</div>
        <div id="pl-filas" style="margin-top:.8rem">${(copia[g] || []).map((m, i) => `<div class="plant-fila"><input data-pm="${i}" value="${esc(m.materia)}" aria-label="Asignatura"><input data-pd="${i}" list="pl-docs" value="${esc(m.docente)}" aria-label="Docente"><button type="button" class="btn peligro chico" data-px="${i}" aria-label="Quitar">×</button></div>`).join('')}</div>
        <div class="fila-btn" style="margin-top:.6rem"><button type="button" class="btn linea chico" id="pl-mas">+ Agregar asignatura</button><button type="button" class="btn linea chico" id="pl-reset">Restaurar el horario oficial de este grupo</button></div>
        <div class="fila-btn" style="margin-top:1rem"><button type="button" class="btn oro" id="pl-guardar">Guardar cambios</button></div>`;
      const leer = () => { copia[g] = [...document.querySelectorAll('[data-pm]')].map((x, i) => ({ materia: x.value.trim(), docente: document.querySelector(`[data-pd="${i}"]`).value.trim() })); };
      document.querySelectorAll('[data-pg]').forEach(b => b.addEventListener('click', () => { leer(); g = b.dataset.pg; pintar(); }));
      document.querySelectorAll('[data-px]').forEach(b => b.addEventListener('click', () => { leer(); copia[g].splice(+b.dataset.px, 1); pintar(); }));
      $('#pl-mas').addEventListener('click', () => { leer(); (copia[g] = copia[g] || []).push({ materia: '', docente: '' }); pintar(); document.querySelector(`[data-pm="${copia[g].length - 1}"]`).focus(); });
      $('#pl-reset').addEventListener('click', () => { copia[g] = plantillaBase()[g]; pintar(); });
      // Cambio en varios grupos: se marcan solos los grupos donde la asignatura no tiene maestro.
      const pintarCG = () => { const mat = $('#pl-cm').value; pl.mat = mat;
        $('#pl-cg').innerHTML = LISTA_GRUPOS.filter(x => (copia[x.id] || []).some(m => m.materia === mat)).map(x => { const d = copia[x.id].find(m => m.materia === mat).docente; return `<label class="check"><input type="checkbox" data-cg="${x.id}" ${/sin docente/i.test(d) || !d ? 'checked' : ''}> <b>${x.grado}.° ${x.grupo}</b> <small>· ahora: ${esc(d || 'sin maestro')}</small></label>`; }).join(''); };
      $('#pl-cm').addEventListener('change', pintarCG); pintarCG();
      $('#modal-cuerpo details').addEventListener('toggle', e => { pl.abrir = e.target.open; });
      $('#pl-cok').addEventListener('click', () => { leer(); const mat = $('#pl-cm').value, d = $('#pl-cd').value.trim(), gs = [...document.querySelectorAll('[data-cg]:checked')].map(x => x.dataset.cg);
        if (!d) { aviso('Escribe el nombre del maestro.', true); return; } if (!gs.length) { aviso('Marca al menos un grupo.', true); return; }
        gs.forEach(k => copia[k].forEach(m => { if (m.materia === mat) m.docente = d; })); pl.doc = d;
        guardar($('#pl-cok'), `${d} quedó en ${mat} de ${gs.length} grupo${gs.length === 1 ? '' : 's'}.`); });
      $('#pl-guardar').addEventListener('click', e => { leer(); guardar(e.target); });
    };
    const guardar = async (btn, que = '') => {
      Object.keys(copia).forEach(k => { copia[k] = copia[k].filter(m => m.materia); }); btn.disabled = true;
      const n = await guardarPlantilla(copia);
      if (n < 0) { btn.disabled = false; return; }
      cerrarModal(); aviso(`Guardado. ${que}${n ? ` También se actualizaron ${n} reporte${n === 1 ? '' : 's'} abierto${n === 1 ? '' : 's'}.` : ''}`.trim());
      if (estado.pestana === 'reportes') { if (repA.abierto) detalleReporte(); else tabReportes(); } else if (estado.pestana === 'cv-personal') tabPersonal();
    };
    abrirModal('Maestros por grupo', ''); pintar();
  });
}

/* Alumnos */
function tabAlumnos() {
  const activos = estado.alumnos.filter(a => a.estado === 'activo');
  const bajas = estado.alumnos.filter(a => a.estado === 'baja');
  const [g, l] = [+estado.grupoSel[0], estado.grupoSel.slice(1)];
  let lista = estado.verBajas ? bajas : activos.filter(a => a.grado === g && a.grupo === l);
  const q = normal(estado.filtro);
  if (q) lista = (estado.verBajas ? bajas : activos).filter(a => normal(nombreCompleto(a) + ' ' + a.curp).includes(q));
  lista.sort(ordenAlumno);
  $('#panel').innerHTML = `
  <div class="tarjeta">
    <h2>Alumnos</h2>
    <div class="resumen"><div><b>${activos.length}</b>activos</div><div><b>${bajas.length}</b>dados de baja</div></div>
    <div class="fila-btn">
      <button type="button" class="btn oro" id="b-alta">Dar de alta a un alumno</button>
      <button type="button" class="btn linea" id="b-plantilla">Descargar plantilla Excel</button>
      <button type="button" class="btn linea" id="b-subir">Subir lista Excel</button>
      <input type="file" id="archivo-lista" accept=".xlsx" hidden>
    </div>
  </div>
  <div class="grupos" role="group" aria-label="Grupos">
    ${LISTA_GRUPOS.map(x => { const n = activos.filter(a => a.grado === x.grado && a.grupo === x.grupo).length;
      return `<button type="button" class="grupo g${x.grado}" data-g="${x.id}" aria-pressed="${!estado.verBajas && !q && estado.grupoSel === x.id}"><b>${x.grado}.° ${x.grupo}</b><span>${n} alumnos</span></button>`; }).join('')}
  </div>
  <div class="barra-acciones">
    <input id="filtro-alumnos" class="buscar" type="search" placeholder="Buscar en toda la escuela por nombre o CURP" value="${esc(estado.filtro)}" aria-label="Buscar alumno">
    <label class="check"><input type="checkbox" id="ver-bajas" ${estado.verBajas ? 'checked' : ''}> Ver alumnos dados de baja</label>
  </div>
  <div class="tabla-envol"><table>
    <thead><tr><th>N.°</th><th>Alumno</th><th class="ocultar-movil">CURP</th>${q || estado.verBajas ? '<th>Grupo</th>' : ''}<th></th></tr></thead>
    <tbody>${lista.map(a => `<tr>
      <td class="num">${a.lista || '—'}</td>
      <td>${esc(nombreCompleto(a))}${a.estado === 'baja' ? ` <span class="etiqueta baja">Baja</span>` : ''}</td>
      <td class="curp ocultar-movil">${esc(a.curp)}</td>
      ${q || estado.verBajas ? `<td>${a.grado}.° ${esc(a.grupo)}</td>` : ''}
      <td class="acc"><button type="button" class="btn linea chico" data-accion="ver" data-curp="${a.curp}">Opciones</button></td></tr>`).join('')}
    </tbody></table>
    ${lista.length ? '' : `<p class="vacio">${estado.verBajas ? 'No hay alumnos dados de baja.' : q ? 'Ningún alumno coincide con la búsqueda.' : 'Este grupo aún no tiene alumnos. Súbelos con la plantilla Excel o dalos de alta uno por uno.'}</p>`}
  </div>`;
  vista.querySelectorAll('.grupo').forEach(b => b.addEventListener('click', () => { estado.grupoSel = b.dataset.g; estado.verBajas = false; estado.filtro = ''; panelDirectivo(); }));
  $('#filtro-alumnos').addEventListener('input', e => { estado.filtro = e.target.value; panelDirectivo(); });
  $('#ver-bajas').addEventListener('change', e => { estado.verBajas = e.target.checked; panelDirectivo(); });
  $('#b-alta').addEventListener('click', () => formAlumno());
  $('#b-plantilla').addEventListener('click', plantillaAlumnos);
  $('#b-subir').addEventListener('click', () => $('#archivo-lista').click());
  $('#archivo-lista').addEventListener('change', e => { if (e.target.files[0]) leerLista(e.target.files[0]); e.target.value = ''; });
  vista.querySelectorAll('[data-accion="ver"]').forEach(b => b.addEventListener('click', () => opcionesAlumno(b.dataset.curp)));
}

const opcionesGrupo = (sel) => LISTA_GRUPOS.map(x => `<option value="${x.id}" ${sel === x.id ? 'selected' : ''}>${x.grado}.° ${x.grupo}</option>`).join('');

function formAlumno() {
  abrirModal('Dar de alta a un alumno', `
  <form id="f-alumno" novalidate>
    <div class="campo"><label for="a-curp">CURP</label><input id="a-curp" maxlength="18" autocapitalize="characters" autocomplete="off" required></div>
    <div class="campo"><label for="a-pat">Apellido paterno</label><input id="a-pat" required></div>
    <div class="campo"><label for="a-mat">Apellido materno</label><input id="a-mat"></div>
    <div class="campo"><label for="a-nom">Nombre(s)</label><input id="a-nom" required></div>
    <div class="campo"><label for="a-grupo">Grupo</label><select id="a-grupo">${opcionesGrupo(estado.grupoSel)}</select></div>
    <div class="campo"><label for="a-lista">Número de lista</label><input id="a-lista" type="number" min="1" max="99" inputmode="numeric"><span class="ayuda">Si lo dejas vacío, se le asigna el siguiente número del grupo.</span></div>
    <div class="campo"><label for="a-fecha">Fecha de ingreso</label><input id="a-fecha" type="date" value="${hoyISO()}"><span class="ayuda">Las lecturas anteriores a esta fecha no le contarán como pendientes.</span></div>
    <p id="a-error" class="error" role="alert"></p>
    <button class="btn oro" type="submit">Guardar alumno</button>
  </form>`);
  $('#f-alumno').addEventListener('submit', async e => {
    e.preventDefault();
    const curp = $('#a-curp').value.trim().toUpperCase(), err = $('#a-error');
    const paterno = limpiarNombre($('#a-pat').value), materno = limpiarNombre($('#a-mat').value), nombres = limpiarNombre($('#a-nom').value);
    if (!CURP_RE.test(curp)) { err.textContent = 'La CURP no es válida. Debe tener 18 caracteres, por ejemplo GORM120315HCCRDN05.'; return; }
    if (!paterno || !nombres) { err.textContent = 'Escribe al menos el apellido paterno y el nombre.'; return; }
    const existe = estado.alumnos.find(a => a.curp === curp);
    if (existe) { err.textContent = existe.estado === 'baja' ? 'Esa CURP pertenece a un alumno dado de baja. Búscalo en "Ver alumnos dados de baja" para reactivarlo.' : `Esa CURP ya está registrada: ${nombreCompleto(existe)}, ${existe.grado}.° ${existe.grupo}.`; return; }
    const gid = $('#a-grupo').value, grado = +gid[0], grupo = gid.slice(1);
    const mismos = estado.alumnos.filter(a => a.estado === 'activo' && a.grado === grado && a.grupo === grupo);
    const lista = +$('#a-lista').value || (Math.max(0, ...mismos.map(a => a.lista || 0)) + 1);
    const fecha = $('#a-fecha').value || hoyISO();
    await setDoc(doc(db, 'alumnos', curp), { curp, paterno, materno, nombres, grado, grupo, lista, estado: 'activo', fechaAlta: fecha, fechaBaja: null,
      historial: [{ ciclo: CICLO, grado, grupo, desde: fecha, movimiento: 'alta' }], actualizado: serverTimestamp() });
    bitacora('alta', `${nombreCompleto({ paterno, materno, nombres })} (${curp}) en ${grado}.° ${grupo}`);
    cerrarModal(); aviso('Alumno dado de alta.');
  });
}

function opcionesAlumno(curp) {
  const a = estado.alumnos.find(x => x.curp === curp); if (!a) return;
  const hist = (a.historial || []).map(h => `<li>${esc(h.desde)}: ${esc(h.movimiento || 'registro')}, ${h.grado}.° ${esc(h.grupo)}${h.motivo ? ` (${esc(h.motivo)})` : ''}</li>`).join('');
  abrirModal(nombreCompleto(a), `
    <p><span class="etiqueta">${a.grado}.° ${esc(a.grupo)}</span> <span class="etiqueta">N.° ${a.lista || '—'}</span> ${a.estado === 'baja' ? '<span class="etiqueta baja">Baja</span>' : ''}</p>
    <p class="ayuda">CURP ${esc(a.curp)}. Ingreso: ${esc(a.fechaAlta || '—')}${a.fechaBaja ? `. Baja: ${esc(a.fechaBaja)}` : ''}.</p>
    ${a.estado === 'activo' ? `
    <h3>Corregir datos</h3>
    <form id="f-editar" novalidate>
      <div class="campo"><label for="e-pat">Apellido paterno</label><input id="e-pat" value="${esc(a.paterno)}"></div>
      <div class="campo"><label for="e-mat">Apellido materno</label><input id="e-mat" value="${esc(a.materno)}"></div>
      <div class="campo"><label for="e-nom">Nombre(s)</label><input id="e-nom" value="${esc(a.nombres)}"></div>
      <div class="campo"><label for="e-lista">Número de lista</label><input id="e-lista" type="number" min="1" max="99" value="${a.lista || ''}"></div>
      <button class="btn chico" type="submit">Guardar corrección</button>
    </form>
    <h3 style="margin-top:1.4rem">Cambiar de grupo</h3>
    <form id="f-cambio" novalidate>
      <div class="campo"><label for="c-grupo">Nuevo grupo</label><select id="c-grupo">${opcionesGrupo(a.grado + a.grupo)}</select></div>
      <div class="campo"><label for="c-lista">Número de lista en el nuevo grupo</label><input id="c-lista" type="number" min="1" max="99"><span class="ayuda">Vacío: el siguiente disponible.</span></div>
      <button class="btn chico" type="submit">Cambiar de grupo</button>
    </form>
    <h3 style="margin-top:1.4rem">Dar de baja</h3>
    <form id="f-baja" novalidate>
      <div class="campo"><label for="b-fecha">Fecha de baja</label><input id="b-fecha" type="date" value="${hoyISO()}"></div>
      <div class="campo"><label for="b-motivo">Motivo (opcional)</label><input id="b-motivo" placeholder="Por ejemplo: cambio de escuela"></div>
      <p class="ayuda">No se borra nada: su historial se conserva y deja de contar en las estadísticas desde esta fecha.</p>
      <button class="btn peligro chico" type="submit">Dar de baja</button>
    </form>` : `
    <h3>Reactivar</h3>
    <form id="f-reactivar" novalidate>
      <div class="campo"><label for="r-grupo">Grupo</label><select id="r-grupo">${opcionesGrupo(a.grado + a.grupo)}</select></div>
      <div class="campo"><label for="r-fecha">Fecha de reingreso</label><input id="r-fecha" type="date" value="${hoyISO()}"></div>
      <button class="btn oro chico" type="submit">Reactivar alumno</button>
    </form>`}
    <h3 style="margin-top:1.4rem">Historial</h3><ul class="ayuda">${hist || '<li>Sin movimientos.</li>'}</ul>`);

  const ref = doc(db, 'alumnos', curp);
  const sigLista = (g, l) => Math.max(0, ...estado.alumnos.filter(x => x.estado === 'activo' && x.grado === g && x.grupo === l).map(x => x.lista || 0)) + 1;
  $('#f-editar')?.addEventListener('submit', async e => {
    e.preventDefault();
    const datos = { paterno: limpiarNombre($('#e-pat').value), materno: limpiarNombre($('#e-mat').value), nombres: limpiarNombre($('#e-nom').value), lista: +$('#e-lista').value || a.lista, actualizado: serverTimestamp() };
    if (!datos.paterno || !datos.nombres) { aviso('El apellido paterno y el nombre no pueden quedar vacíos.', true); return; }
    await updateDoc(ref, datos); bitacora('corrección', `${curp}: ${nombreCompleto(datos)}`); cerrarModal(); aviso('Datos corregidos.');
  });
  $('#f-cambio')?.addEventListener('submit', async e => {
    e.preventDefault(); const gid = $('#c-grupo').value, grado = +gid[0], grupo = gid.slice(1);
    if (grado === a.grado && grupo === a.grupo) { aviso('Elige un grupo distinto al actual.', true); return; }
    const lista = +$('#c-lista').value || sigLista(grado, grupo);
    await updateDoc(ref, { grado, grupo, lista, historial: [...(a.historial || []), { ciclo: CICLO, grado, grupo, desde: hoyISO(), movimiento: 'cambio de grupo' }], actualizado: serverTimestamp() });
    bitacora('cambio de grupo', `${nombreCompleto(a)}: ${a.grado}.° ${a.grupo} a ${grado}.° ${grupo}`); cerrarModal(); aviso(`Cambiado a ${grado}.° ${grupo}.`);
  });
  $('#f-baja')?.addEventListener('submit', async e => {
    e.preventDefault(); const fecha = $('#b-fecha').value || hoyISO(), motivo = $('#b-motivo').value.trim();
    if (!confirm(`¿Dar de baja a ${nombreCompleto(a)}?`)) return;
    await updateDoc(ref, { estado: 'baja', fechaBaja: fecha, historial: [...(a.historial || []), { ciclo: CICLO, grado: a.grado, grupo: a.grupo, desde: fecha, movimiento: 'baja', motivo }], actualizado: serverTimestamp() });
    bitacora('baja', `${nombreCompleto(a)} (${curp})${motivo ? ': ' + motivo : ''}`); cerrarModal(); aviso('Alumno dado de baja.');
  });
  $('#f-reactivar')?.addEventListener('submit', async e => {
    e.preventDefault(); const gid = $('#r-grupo').value, grado = +gid[0], grupo = gid.slice(1), fecha = $('#r-fecha').value || hoyISO();
    await updateDoc(ref, { estado: 'activo', grado, grupo, lista: sigLista(grado, grupo), fechaBaja: null, fechaAlta: fecha, historial: [...(a.historial || []), { ciclo: CICLO, grado, grupo, desde: fecha, movimiento: 'reingreso' }], actualizado: serverTimestamp() });
    bitacora('reingreso', `${nombreCompleto(a)} en ${grado}.° ${grupo}`); cerrarModal(); aviso('Alumno reactivado.');
  });
}

/* Plantilla Excel de alumnos */
async function plantillaAlumnos() {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Raíces y Estrellas';
  const ws = wb.addWorksheet('Alumnos', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'CURP', key: 'curp', width: 22 }, { header: 'Apellido paterno', key: 'paterno', width: 20 },
    { header: 'Apellido materno', key: 'materno', width: 20 }, { header: 'Nombre(s)', key: 'nombres', width: 26 },
    { header: 'Grado', key: 'grado', width: 9 }, { header: 'Grupo', key: 'grupo', width: 9 }, { header: 'Número de lista', key: 'lista', width: 16 }];
  const cab = ws.getRow(1); cab.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cab.height = 22;
  cab.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16213F' } }; c.alignment = { vertical: 'middle' }; });
  // Si ya hay alumnos, la plantilla sale con la lista actual para editarla.
  estado.alumnos.filter(a => a.estado === 'activo').sort((a, b) => a.grado - b.grado || a.grupo.localeCompare(b.grupo) || ordenAlumno(a, b))
    .forEach(a => ws.addRow({ curp: a.curp, paterno: a.paterno, materno: a.materno, nombres: a.nombres, grado: a.grado, grupo: a.grupo, lista: a.lista }));
  for (let r = 2; r <= 400; r++) {
    ws.getCell(`E${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"1,2,3"'], showErrorMessage: true, errorTitle: 'Grado', error: 'Escribe 1, 2 o 3.' };
    ws.getCell(`F${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"G,H,I"'], showErrorMessage: true, errorTitle: 'Grupo', error: 'Elige G, H o I.' };
    ws.getCell(`A${r}`).dataValidation = { type: 'textLength', operator: 'equal', allowBlank: true, formulae: [18], showErrorMessage: true, errorTitle: 'CURP', error: 'La CURP debe tener 18 caracteres.' };
  }
  const ins = wb.addWorksheet('Instrucciones');
  ins.getColumn(1).width = 100;
  ['Cómo llenar la lista de alumnos', '',
    '1. Llena una fila por alumno en la hoja "Alumnos". No cambies los títulos de las columnas.',
    '2. La CURP es obligatoria: es lo que conserva el historial del alumno durante sus tres años.',
    '3. Grado: 1, 2 o 3. Grupo: G o H (y también I en primer grado).',
    '4. Número de lista: si lo dejas vacío, la plataforma lo asigna en orden alfabético.',
    '5. Puedes subir la escuela completa en un solo archivo o solo algunos grupos.',
    '6. Si un alumno ya existe, se actualizan sus datos; si cambió de grupo, se registra el cambio en su historial.',
    '7. Subir el archivo nunca da de baja a nadie. Las bajas se hacen desde el panel, alumno por alumno.']
    .forEach((t, i) => { const c = ins.getCell(`A${i + 1}`); c.value = t; if (i === 0) c.font = { bold: true, size: 14 }; });
  const buf = await wb.xlsx.writeBuffer();
  descargar('plantilla-alumnos-raices-y-estrellas.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

/* Subir lista Excel */
async function leerLista(archivo) {
  let filas = [];
  try {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await archivo.arrayBuffer());
    const ws = wb.getWorksheet('Alumnos') || wb.worksheets[0];
    const mapa = {}; ws.getRow(1).eachCell((c, i) => { mapa[normal(c.text)] = i; });
    const col = (...n) => n.map(x => mapa[x]).find(Boolean);
    const cC = col('curp'), cP = col('apellido paterno', 'paterno'), cM = col('apellido materno', 'materno'), cN = col('nombre(s)', 'nombres', 'nombre'), cG = col('grado'), cGr = col('grupo'), cL = col('numero de lista', 'no. de lista', 'lista');
    if (!cC || !cP || !cN || !cG || !cGr) { aviso('El archivo no tiene las columnas de la plantilla. Descarga la plantilla y úsala.', true); return; }
    ws.eachRow((row, i) => {
      if (i === 1) return;
      const v = c => c ? String(row.getCell(c).text ?? '').trim() : '';
      if (![cC, cP, cN].some(c => v(c))) return;
      filas.push({ fila: i, curp: v(cC).toUpperCase().replace(/\s/g, ''), paterno: limpiarNombre(v(cP)), materno: limpiarNombre(v(cM)), nombres: limpiarNombre(v(cN)), grado: +v(cG), grupo: v(cGr).toUpperCase(), lista: +v(cL) || 0 });
    });
  } catch (e) { console.error(e); aviso('No se pudo leer el archivo. Verifica que sea un Excel (.xlsx).', true); return; }

  const vistos = new Set();
  filas.forEach(f => {
    f.errores = [];
    if (!CURP_RE.test(f.curp)) f.errores.push('CURP no válida');
    if (vistos.has(f.curp)) f.errores.push('CURP repetida en el archivo'); vistos.add(f.curp);
    if (!f.paterno || !f.nombres) f.errores.push('Falta apellido o nombre');
    if (!(GRUPOS[f.grado] || []).includes(f.grupo)) f.errores.push('Grado o grupo no existe');
    const ex = estado.alumnos.find(a => a.curp === f.curp);
    f.tipo = f.errores.length ? 'error' : !ex ? 'nuevo' : ex.estado === 'baja' ? 'reingreso' : (ex.grado !== f.grado || ex.grupo !== f.grupo) ? 'cambio' : 'actualiza';
    f.previo = ex;
  });
  // Números de lista faltantes: orden alfabético dentro de cada grupo.
  LISTA_GRUPOS.forEach(x => {
    const del = filas.filter(f => f.tipo !== 'error' && f.grado === x.grado && f.grupo === x.grupo);
    const sin = del.filter(f => !f.lista).sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es'));
    let n = Math.max(0, ...del.map(f => f.lista), ...estado.alumnos.filter(a => a.estado === 'activo' && a.grado === x.grado && a.grupo === x.grupo && !del.some(f => f.curp === a.curp)).map(a => a.lista || 0));
    sin.forEach(f => { f.lista = ++n; f.listaAuto = true; });
  });
  const cuenta = t => filas.filter(f => f.tipo === t).length;
  const validas = filas.filter(f => f.tipo !== 'error');
  const etiq = { nuevo: ['nuevo', 'Nuevo'], cambio: ['cambio', 'Cambio de grupo'], reingreso: ['cambio', 'Reingreso'], actualiza: ['', 'Actualiza'], error: ['error', 'Error'] };
  abrirModal('Revisar antes de guardar', `
    <div class="resumen"><div><b>${cuenta('nuevo')}</b>nuevos</div><div><b>${cuenta('cambio')}</b>cambios de grupo</div><div><b>${cuenta('reingreso')}</b>reingresos</div><div><b>${cuenta('actualiza')}</b>ya registrados</div><div><b>${cuenta('error')}</b>con error</div></div>
    ${cuenta('error') ? '<p class="error">Las filas con error no se guardarán. Corrígelas en el Excel y vuelve a subirlo cuando quieras.</p>' : ''}
    <label class="check" style="margin:.4rem 0 1rem"><input type="checkbox" id="mitad"> Los alumnos nuevos llegaron a mitad de ciclo (contar desde hoy y no desde el ${INICIO_CICLO.split('-').reverse().join('/')})</label>
    <div class="tabla-envol" style="max-height:45vh;overflow:auto"><table><thead><tr><th>Fila</th><th>Alumno</th><th>Grupo</th><th>Estado</th></tr></thead><tbody>
    ${filas.sort((a, b) => (a.tipo === 'error' ? -1 : 0) - (b.tipo === 'error' ? -1 : 0) || a.fila - b.fila).map(f => `<tr><td class="num">${f.fila}</td><td>${esc(nombreCompleto(f)) || '<em>Sin nombre</em>'}<br><span class="ayuda">${esc(f.curp)}</span></td><td>${f.grado || '?'}.° ${esc(f.grupo)}${f.lista ? `, n.° ${f.lista}` : ''}</td>
      <td><span class="etiqueta ${etiq[f.tipo][0]}">${etiq[f.tipo][1]}</span>${f.errores.length ? `<br><span class="ayuda">${f.errores.join('; ')}</span>` : ''}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="fila-btn" style="margin-top:1rem"><button type="button" class="btn oro" id="confirmar-lista" ${validas.length ? '' : 'disabled'}>Guardar ${validas.length} alumnos</button><button type="button" class="btn linea" id="cancelar-lista">Cancelar</button></div>`);
  $('#cancelar-lista').addEventListener('click', cerrarModal);
  $('#confirmar-lista').addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Guardando…';
    const fechaNuevos = $('#mitad').checked ? hoyISO() : INICIO_CICLO;
    try {
      for (let i = 0; i < validas.length; i += 400) {
        const lote = writeBatch(db);
        validas.slice(i, i + 400).forEach(f => {
          const ref = doc(db, 'alumnos', f.curp), p = f.previo;
          const base = { curp: f.curp, paterno: f.paterno, materno: f.materno, nombres: f.nombres, grado: f.grado, grupo: f.grupo, lista: f.lista, estado: 'activo', actualizado: serverTimestamp() };
          if (f.tipo === 'nuevo') lote.set(ref, { ...base, fechaAlta: fechaNuevos, fechaBaja: null, historial: [{ ciclo: CICLO, grado: f.grado, grupo: f.grupo, desde: fechaNuevos, movimiento: 'alta' }] });
          else if (f.tipo === 'cambio') lote.update(ref, { ...base, historial: [...(p.historial || []), { ciclo: CICLO, grado: f.grado, grupo: f.grupo, desde: hoyISO(), movimiento: 'cambio de grupo' }] });
          else if (f.tipo === 'reingreso') lote.update(ref, { ...base, fechaAlta: hoyISO(), fechaBaja: null, historial: [...(p.historial || []), { ciclo: CICLO, grado: f.grado, grupo: f.grupo, desde: hoyISO(), movimiento: 'reingreso' }] });
          else lote.update(ref, base);
        });
        await lote.commit();
      }
      bitacora('lista Excel', `${cuenta('nuevo')} nuevos, ${cuenta('cambio')} cambios, ${cuenta('reingreso')} reingresos, ${cuenta('actualiza')} actualizados`);
      cerrarModal(); aviso(`Lista guardada: ${validas.length} alumnos.`);
    } catch (x) { console.error(x); aviso('No se pudo guardar. Revisa la conexión e inténtalo de nuevo.', true); e.target.disabled = false; e.target.textContent = 'Reintentar'; }
  });
}

/* Maestros */
/* Calendario de aplicación y calificación */
const cal = { modo: 'semana', sem: null };

/* ---------- Responsables: quién aplica y quién califica ----------
   Misma información para docentes y directivos. Sale de las asignaturas,
   grados y grupos que la dirección registró para cada maestro. */
const resp = { modo: 'semana', sem: null };
function vistaResponsables(cont, volver) {
  const actual = Math.max(semanaVigente().ultima, 1);
  if (!resp.sem) resp.sem = actual;
  const yo = estado.rol === 'maestro' ? estado.nombre : null;
  const marca = lista => lista.length ? lista.map(n => n === yo ? `<b class="yo">${esc(n)} (tú)</b>` : esc(n)).join(', ') : '';
  const IC = 'Integración Curricular';
  let cuerpo = '';
  if (resp.modo === 'semana') {
    const s0 = SEMANAS[resp.sem - 1];
    cuerpo = `<div class="cal-nav"><button type="button" class="btn linea chico" id="r-ant" ${resp.sem === 1 ? 'disabled' : ''} aria-label="Semana anterior">‹</button>
      <div><b>Semana ${s0.sem} de 30</b><span>${rangoSem(s0)}${s0.sem === actual ? ' · semana actual' : ''}</span></div>
      <button type="button" class="btn linea chico" id="r-sig" ${resp.sem === 30 ? 'disabled' : ''} aria-label="Semana siguiente">›</button></div>
      ${resp.sem !== actual ? '<p style="text-align:center"><button type="button" class="btn-texto oscuro" id="r-hoy">Ir a la semana actual</button></p>' : ''}
      ${[1, 2, 3].map(g => { const l = LECTURAS.find(x => x.grado === g && x.semana === resp.sem);
        return `<div class="tarjeta cal-grado"><p class="lec-tit"><span class="etq g${g}">${g}.° grado</span> ${esc(l.titulo)}</p>
          <p class="ayuda">Aplica: <b>Integración Curricular</b> · Califica: <b>${esc(l.asignatura)}</b></p>
          <div class="cal-grupos">${GRUPOS[g].map(gr => { const ap = maestrosDe(IC, g, gr), ca = maestrosDe(l.asignatura, g, gr);
            return `<div class="cal-g"><div class="cal-g-cab"><b>${g}.° ${gr}</b></div>
              <p><span class="et">Aplica</span> ${marca(ap) || '<span class="falta-resp">Sin maestro de Integración Curricular registrado</span>'}</p>
              <p><span class="et">Califica</span> ${marca(ca) || `<span class="falta-resp">Sin maestro de ${esc(l.asignatura)} registrado</span>`}</p>
              ${ca.length ? `<p class="entrega">📄 Las hojas se entregan, en orden de lista, a ${marca(ca)}.</p>` : ''}</div>`; }).join('')}</div></div>`; }).join('')}`;
  } else {
    const activos = estado.maestros.filter(m => m.activo !== false).sort((a, b) => (b.nombre === yo) - (a.nombre === yo) || a.nombre.localeCompare(b.nombre, 'es'));
    cuerpo = activos.map(m => {
      const aplica = (m.asignaturas || []).includes(IC) ? (m.grados || []).slice().sort().flatMap(g => misGrupos(m, g).map(gr => `${g}.° ${gr}`)) : [];
      const lecs = LECTURAS.filter(l => (m.asignaturas || []).includes(l.asignatura) && (m.grados || []).includes(l.grado)).sort((a, b) => a.semana - b.semana || a.grado - b.grado);
      return `<details class="tarjeta resp-m" ${m.nombre === yo ? 'open' : ''}><summary><h3>${esc(m.nombre)}${m.nombre === yo ? ' <span class="etiqueta nuevo">Tú</span>' : ''}</h3><span class="ayuda">${esc((m.asignaturas || []).join(', ') || 'Sin asignaturas')}</span></summary>
        ${aplica.length ? `<p><span class="et">Aplica</span> todas las lecturas en ${esc(aplica.join(', '))}, en su hora de Integración Curricular.</p>` : ''}
        ${lecs.length ? `<p><span class="et">Califica</span> ${lecs.length} lecturas del ciclo:</p><ul class="resp-lecs">${lecs.map(l => `<li class="${l.semana === actual ? 'hoy' : ''}"><span>Sem. ${l.semana}</span> <span class="etq g${l.grado}">${l.grado}.°</span> ${esc(l.titulo)} <span class="ayuda">${esc(misGrupos(m, l.grado).map(gr => l.grado + '.° ' + gr).join(', '))}</span></li>`).join('')}</ul>`
          : aplica.length ? '' : '<p class="vacio">Sus asignaturas no tienen lecturas que calificar en sus grados.</p>'}
      </details>`; }).join('') || '<p class="vacio">Todavía no hay maestros registrados.</p>';
  }
  // Huecos: lecturas de un grupo que nadie tiene registrada para calificar.
  const huecos = {};
  LECTURAS.forEach(l => GRUPOS[l.grado].forEach(gr => { if (!maestrosDe(l.asignatura, l.grado, gr).length) { const k = `${l.asignatura}|${l.grado}${gr}`; (huecos[k] ||= { asig: l.asignatura, g: l.grado, gr, sems: [] }).sems.push(l.semana); } }));
  const listaH = Object.values(huecos).sort((a, b) => a.asig.localeCompare(b.asig, 'es') || a.g - b.g || a.gr.localeCompare(b.gr));
  // Orden: en cada grupo, lecturas aplicadas mientras otras anteriores (no omitidas) siguen sin aplicar.
  const idxR = indiceAplicadas(), omR = omitidas(), desorden = [];
  Object.entries(GRUPOS).forEach(([g, grs]) => grs.forEach(gr => { g = +g;
    if (!estado.alumnos.some(a => a.estado === 'activo' && a.grado === g && a.grupo === gr)) return;
    const f = frenteGrupo(g, gr, idxR); if (!f) return;
    const faltan = LECTURAS.filter(l => l.grado === g && l.semana < f && !omR.has(l.id) && !idxR.has(`${l.id}_${g}${gr}`)).map(l => l.semana);
    if (faltan.length) desorden.push({ g, gr, f, faltan, ult: LECTURAS.find(l => l.grado === g && l.semana === f) }); }));
  // Asignaturas de un maestro que no tienen lecturas en alguno de sus grados (no es error, pero explica por qué no le aparece nada).
  const sinLec = estado.maestros.filter(m => m.activo !== false).flatMap(m => (m.asignaturas || []).filter(x => x !== 'Integración Curricular').flatMap(x => (m.grados || []).filter(g => !LECTURAS.some(l => l.asignatura === x && l.grado === g)).map(g => `${m.nombre}: ${x} no tiene lecturas en ${g}.°`)));
  cont.innerHTML = `${volver ? '<button type="button" class="btn-texto oscuro" id="r-volver">← Volver al inicio</button>' : ''}
    <div class="tarjeta"><h2>Responsables</h2>
    <p class="ayuda"><b>Integración Curricular aplica</b> la lectura en su hora, registra las faltas y entrega las hojas en orden de lista. <b>La asignatura de la semana califica</b> esas hojas. Si un maestro cubre a otro, califica con la opción «Otra lectura» y la dirección lo marca como correcto.</p>
    <div class="pestanas mini" role="tablist"><button type="button" role="tab" data-rm="semana" aria-selected="${resp.modo === 'semana'}">Por semana</button><button type="button" role="tab" data-rm="maestro" aria-selected="${resp.modo === 'maestro'}">Por maestro</button></div></div>
    ${cuerpo}
    ${listaH.length ? `<details class="tarjeta"><summary><h2>Lecturas sin maestro registrado <span class="etiqueta baja">${listaH.length}</span></h2></summary>
      <p class="ayuda">${estado.rol === 'directivo' ? 'Combinaciones de asignatura y grupo que nadie tiene registradas. Corrígelas en la pestaña Maestros (asignaturas, grados y grupos).' : 'Si te corresponde alguna de estas, avisa a la dirección para que te registre.'}</p>
      <ul class="resp-lecs">${listaH.map(h => `<li><b>${esc(h.asig)}</b>, ${h.g}.° ${h.gr} <span class="ayuda">semanas ${h.sems.sort((a, b) => a - b).join(', ')}</span></li>`).join('')}</ul></details>` : ''}
    ${estado.rol === 'directivo' && desorden.length ? `<details class="tarjeta" open><summary><h2>Lecturas aplicadas fuera de orden <span class="etiqueta baja">${desorden.length}</span></h2></summary>
      <p class="ayuda">Grupos que ya trabajaron una lectura más adelante pero tienen anteriores sin aplicar ni capturar. Puede ser una lectura adelantada, una captura en la lectura equivocada o una lectura que se saltó. Si se saltó a propósito, márcala como omitida en Calendario.</p>
      <ul class="resp-lecs">${desorden.map(d => `<li><b>${d.g}.° ${d.gr}</b> va en la semana ${d.f} (${esc(d.ult?.titulo || '')}) <span class="ayuda">sin aplicar: semana${d.faltan.length > 1 ? 's' : ''} ${d.faltan.join(', ')}</span></li>`).join('')}</ul></details>` : ''}
    ${estado.rol === 'directivo' && sinLec.length ? `<details class="tarjeta"><summary><h2>Asignaturas sin lecturas en un grado <span class="etiqueta">${sinLec.length}</span></h2></summary>
      <p class="ayuda">No es un error: el calendario no tiene lecturas de esa asignatura en ese grado, por eso a ese maestro no le aparece nada ahí.</p>
      <ul class="resp-lecs">${sinLec.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}`;
  cont.querySelector('#r-volver')?.addEventListener('click', volver);
  cont.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { resp.modo = b.dataset.rm; vistaResponsables(cont, volver); }));
  cont.querySelector('#r-ant')?.addEventListener('click', () => { resp.sem--; vistaResponsables(cont, volver); });
  cont.querySelector('#r-sig')?.addEventListener('click', () => { resp.sem++; vistaResponsables(cont, volver); });
  cont.querySelector('#r-hoy')?.addEventListener('click', () => { resp.sem = actual; vistaResponsables(cont, volver); });
}
function tabCalendario() {
  const actual = Math.max(semanaVigente().ultima, 1);
  if (!cal.sem) cal.sem = actual;
  const idx = indiceAplicadas(), om = omitidas();
  const lista = LISTA_GRUPOS;
  let cuerpo = '';
  if (cal.modo === 'semana') {
    const s0 = SEMANAS[cal.sem - 1];
    cuerpo = `<div class="cal-nav"><button type="button" class="btn linea chico" id="c-ant" ${cal.sem === 1 ? 'disabled' : ''} aria-label="Semana anterior">‹</button>
      <div><b>Semana ${s0.sem} de 30</b><span>${rangoSem(s0)}, trimestre ${['I', 'II', 'III'][s0.trimestre - 1]}${s0.sem === actual ? ' · semana actual' : s0.sem > semanaTranscurrida() ? ' · próxima' : ''}</span></div>
      <button type="button" class="btn linea chico" id="c-sig" ${cal.sem === 30 ? 'disabled' : ''} aria-label="Semana siguiente">›</button></div>
      ${cal.sem !== actual ? `<p style="text-align:center"><button type="button" class="btn-texto oscuro" id="c-hoy">Ir a la semana actual</button></p>` : ''}
      ${[1, 2, 3].map(g => { const l = LECTURAS.find(x => x.grado === g && x.semana === cal.sem);
        return `<div class="tarjeta cal-grado"><p class="lec-tit"><span class="etq g${g}">${g}.° grado</span> ${esc(l.titulo)}${om.has(l.id) ? ' <span class="etiqueta">Omitida</span>' : ''}</p>
        <p class="ayuda"><b>Aplica:</b> Integración Curricular. <b>Califica:</b> ${esc(l.asignatura)}.</p>
        <div class="cal-grupos">${GRUPOS[g].map(gr => { const e = estadoGrupo(l, g, gr, idx, om);
          return `<div class="cal-g"><div class="cal-g-cab"><b>${g}.° ${gr}</b><span class="chip-est ${e.clave}">${CHIP[e.clave]} ${e.texto}${e.total && !['futura', 'omitida'].includes(e.clave) ? ` <span>${e.hechos}/${e.total}</span>` : ''}</span></div>
            <p><span class="et">Aplica</span> ${esc(nombresO(maestrosDe('Integración Curricular', g, gr), 'Integración Curricular'))}${e.aplicoIC ? ` <span class="ayuda">(registró ${e.faltasIC} faltas)</span>` : ''}</p>
            <p><span class="et">Califica</span> ${esc(nombresO(maestrosDe(l.asignatura, g, gr), 'Sin maestro registrado'))}${e.calificaron.length ? ` <span class="ayuda">(capturó: ${esc(e.calificaron.join(', '))})</span>` : ''}</p></div>`; }).join('')}</div></div>`; }).join('')}`;
  } else {
    cuerpo = `<div class="tabla-envol cuadricula"><table><thead><tr><th>Sem.</th>${lista.map(x => `<th>${x.grado}.° ${x.grupo}</th>`).join('')}</tr></thead><tbody>
      ${SEMANAS.map(s0 => `<tr class="${s0.sem === actual ? 'hoy' : ''}"><th scope="row"><button type="button" class="btn-texto oscuro" data-ir="${s0.sem}">${s0.sem}</button></th>${lista.map(x => {
        const l = LECTURAS.find(y => y.grado === x.grado && y.semana === s0.sem), e = estadoGrupo(l, x.grado, x.grupo, idx, om);
        return `<td class="cel ${e.clave}" title="${esc(l.titulo)}: ${e.texto}">${['futura', 'omitida', 'vacio'].includes(e.clave) ? (e.clave === 'omitida' ? '➖' : '') : `${e.hechos}/${e.total}`}</td>`; }).join('')}</tr>`).join('')}
      </tbody></table></div>
      <p class="ayuda">Verde: completo. Amarillo: en proceso. Rojo: semana transcurrida sin iniciar. Gris: próximas. Toca un número de semana para ver el detalle.</p>`;
  }
  const pend = avanceAplicacion(lista).pendientes.length;
  $('#panel').innerHTML = `<div class="tarjeta"><div class="tab-cab"><h2>Calendario</h2><button type="button" class="btn oro chico" id="pdf-cal">PDF del calendario</button></div>
    <p class="ayuda">Quién aplica (Integración Curricular) y quién califica cada lectura, y su avance por grupo. ${pend ? `Hay <b>${pend}</b> lecturas-grupo de semanas pasadas sin iniciar.` : 'Todas las semanas transcurridas tienen avance.'}</p>
    <div class="pestanas mini" role="tablist"><button type="button" role="tab" data-modo="semana" aria-selected="${cal.modo === 'semana'}">Por semana</button><button type="button" role="tab" data-modo="ciclo" aria-selected="${cal.modo === 'ciclo'}">Todo el ciclo</button></div></div>
    ${cuerpo}`;
  $('#panel').querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', () => { cal.modo = b.dataset.modo; tabCalendario(); }));
  $('#c-ant')?.addEventListener('click', () => { cal.sem--; tabCalendario(); });
  $('#c-sig')?.addEventListener('click', () => { cal.sem++; tabCalendario(); });
  $('#c-hoy')?.addEventListener('click', () => { cal.sem = actual; tabCalendario(); });
  $('#panel').querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () => { cal.sem = +b.dataset.ir; cal.modo = 'semana'; tabCalendario(); scrollTo(0, 0); }));
  $('#pdf-cal').addEventListener('click', e => generarPDF(e.target, pdfCalendario));
}
function pdfCalendario(d) {
  const idx = indiceAplicadas(), om = omitidas(), tope = semanaTranscurrida();
  d.titulo('Calendario de aplicación y calificación');
  d.parrafo(`Ciclo escolar ${CICLO}. Aplica: Integración Curricular${estado.maestros.some(m => (m.asignaturas || []).includes('Integración Curricular')) ? ` (${maestrosDe('Integración Curricular', 1, 'G').concat(maestrosDe('Integración Curricular', 2, 'G'), maestrosDe('Integración Curricular', 3, 'G')).filter((v, i, a) => a.indexOf(v) === i).join(', ')})` : ''}. Avance por grupo: alumnos ya capturados (calificados o con falta) de los alumnos del grupo. Semanas transcurridas hasta la ${tope}.`, 9, '#5B4E40');
  const filas = [];
  SEMANAS.forEach(s0 => [1, 2, 3].forEach(g => { const l = LECTURAS.find(x => x.grado === g && x.semana === s0.sem);
    const av = om.has(l.id) ? 'Omitida' : s0.sem > tope ? 'Próxima' : GRUPOS[g].map(gr => { const e = estadoGrupo(l, g, gr, idx, om); return `${gr} ${e.total ? `${e.hechos}/${e.total}` : '—'}`; }).join('  ');
    const nom = nombresO(maestrosDe(l.asignatura, g, GRUPOS[g][0]), '');
    filas.push([s0.sem, `${g}.°`, l.titulo, nom ? `${l.asignatura}: ${nom}` : l.asignatura, av]); }));
  d.tabla([{ t: 'Sem.', w: 30 }, { t: 'Grado', w: 36 }, { t: 'Lectura', w: 168 }, { t: 'Califica', w: 150 }, { t: 'Avance por grupo', w: 136 }], filas);
  d.firmas();
  return `calendario-raices-y-estrellas-${hoyISO()}.pdf`;
}

function tabMaestros() {
  const ms = [...estado.maestros].sort((a, b) => (b.activo !== false) - (a.activo !== false) || a.nombre.localeCompare(b.nombre, 'es'));
  $('#panel').innerHTML = `
  <div class="tarjeta"><h2>Maestros</h2>
    <p class="ayuda">Todos entran con la contraseña general de docentes y eligen su nombre de esta lista. Las asignaturas definen qué lecturas les toca calificar según el calendario.</p>
    <div class="fila-btn">
      <button type="button" class="btn oro" id="b-maestro">Agregar maestro</button>
      <button type="button" class="btn linea" id="b-plantilla-m">Descargar plantilla Excel</button>
      <button type="button" class="btn linea" id="b-subir-m">Subir lista Excel</button>
      <input type="file" id="archivo-maestros" accept=".xlsx" hidden>
    </div></div>
  <div class="tabla-envol"><table><thead><tr><th>Nombre</th><th>Asignaturas</th><th class="ocultar-movil">Grados</th><th></th></tr></thead><tbody>
  ${ms.map(m => `<tr><td>${esc(m.nombre)}${m.activo === false ? ' <span class="etiqueta baja">Inactivo</span>' : ''}</td><td>${esc((m.asignaturas || []).join(', '))}</td><td class="ocultar-movil">${(m.grados || []).map(g => g + '.°').join(', ')}${(m.grupos || []).length ? `<br><span class="ayuda">${m.grupos.map(x => x[0] + '.° ' + x.slice(1)).join(', ')}</span>` : ''}</td>
    <td class="acc"><button type="button" class="btn linea chico" data-m="${m.id}">Editar</button></td></tr>`).join('')}
  </tbody></table>${ms.length ? '' : '<p class="vacio">Aún no hay maestros registrados.</p>'}</div>`;
  $('#b-maestro').addEventListener('click', () => formMaestro());
  $('#b-plantilla-m').addEventListener('click', plantillaMaestros);
  $('#b-subir-m').addEventListener('click', () => $('#archivo-maestros').click());
  $('#archivo-maestros').addEventListener('change', e => { if (e.target.files[0]) leerMaestros(e.target.files[0]); e.target.value = ''; });
  vista.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => formMaestro(estado.maestros.find(m => m.id === b.dataset.m))));
}
/* Plantilla Excel de maestros */
const N_ASIG = 4;
async function plantillaMaestros() {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Raíces y Estrellas';
  const ws = wb.addWorksheet('Maestros', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [{ header: 'ID', key: 'id', width: 10 }, { header: 'Nombre', key: 'nombre', width: 36 },
    ...Array.from({ length: N_ASIG }, (_, i) => ({ header: `Asignatura ${i + 1}`, key: `a${i}`, width: 28 })),
    { header: '1.°', key: 'g1', width: 7 }, { header: '2.°', key: 'g2', width: 7 }, { header: '3.°', key: 'g3', width: 7 }, { header: 'Grupos (opcional)', key: 'grupos', width: 22 }, { header: 'Tutor de (opcional)', key: 'tutor', width: 18 }];
  ws.getColumn(1).hidden = true;
  const cab = ws.getRow(1); cab.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cab.height = 22;
  cab.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16213F' } }; c.alignment = { vertical: 'middle', horizontal: 'center' }; });
  // La plantilla sale con los maestros ya registrados para poder corregirlos.
  [...estado.maestros].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).forEach(m => {
    const fila = { id: m.id, nombre: m.nombre }; (m.asignaturas || []).slice(0, N_ASIG).forEach((x, i) => { fila['a' + i] = x; });
    [1, 2, 3].forEach(g => { fila['g' + g] = (m.grados || []).includes(g) ? 'Sí' : ''; }); fila.grupos = (m.grupos || []).map(x => `${x[0]}${x.slice(1)}`).join(', '); fila.tutor = m.tutorDe || ''; ws.addRow(fila);
  });
  const listas = wb.addWorksheet('Listas', { state: 'veryHidden' });
  ASIGNATURAS.forEach((x, i) => { listas.getCell(`A${i + 1}`).value = x; });
  const colAsig = ['C', 'D', 'E', 'F'].slice(0, N_ASIG);
  for (let r = 2; r <= 150; r++) {
    colAsig.forEach(c => { ws.getCell(`${c}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [`Listas!$A$1:$A$${ASIGNATURAS.length}`], showErrorMessage: true, errorTitle: 'Asignatura', error: 'Elige una asignatura de la lista.' }; });
    ['G', 'H', 'I'].forEach(c => { ws.getCell(`${c}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Sí"'], showErrorMessage: true, errorTitle: 'Grado', error: 'Elige Sí o deja la celda vacía.' }; ws.getCell(`${c}${r}`).alignment = { horizontal: 'center' }; });
  }
  const ins = wb.addWorksheet('Instrucciones'); ins.getColumn(1).width = 100;
  ['Cómo llenar la lista de maestros', '',
    '1. Una fila por maestro en la hoja "Maestros". No cambies los títulos de las columnas.',
    '2. Nombre: tal como aparecerá en la lista para entrar a la plataforma (por ejemplo, Profra. Ana López Pérez).',
    '3. Asignaturas: elígelas de la lista desplegable. Usa solo las columnas que necesites.',
    '4. Grados: escribe o elige "Sí" en los grados en que da clase.',
    '5. Si el archivo ya trae maestros registrados, puedes corregir sus datos o su nombre: se actualizan, no se duplican.',
    '6. Grupos (opcional): si el maestro atiende solo algunos grupos, escríbelos separados por coma, por ejemplo: 1G, 1H. Si lo dejas vacío, cubre todos los grupos de sus grados.',
    '7. Para agregar maestros nuevos, usa las filas vacías del final.',
    '8. Tutor de (opcional): si el maestro es tutor de un grupo, escríbelo, por ejemplo: 2G.',
    '9. Subir el archivo nunca elimina ni desactiva a nadie. Eso se hace desde el panel, maestro por maestro.']
    .forEach((t, i) => { const c = ins.getCell(`A${i + 1}`); c.value = t; if (i === 0) c.font = { bold: true, size: 14 }; });
  const buf = await wb.xlsx.writeBuffer();
  descargar('plantilla-maestros-raices-y-estrellas.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

async function leerMaestros(archivo) {
  const filas = [];
  const asigPorNormal = Object.fromEntries(ASIGNATURAS.map(x => [normal(x), x]));
  const esSi = t => ['si', 'x', '1', 'yes'].includes(normal(t));
  try {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await archivo.arrayBuffer());
    const ws = wb.getWorksheet('Maestros') || wb.worksheets[0];
    const mapa = {}; ws.getRow(1).eachCell((c, i) => { mapa[normal(c.text)] = i; });
    const cId = mapa['id'], cN = mapa['nombre'], cA = Array.from({ length: 8 }, (_, i) => mapa[`asignatura ${i + 1}`]).filter(Boolean);
    const cGr = mapa['grupos (opcional)'] || mapa['grupos'], cTu = mapa['tutor de (opcional)'] || mapa['tutor de'];
    const cG = { 1: mapa['1.°'] || mapa['1.o'] || mapa['1'], 2: mapa['2.°'] || mapa['2.o'] || mapa['2'], 3: mapa['3.°'] || mapa['3.o'] || mapa['3'] };
    if (!cN || !cA.length || !cG[1]) { aviso('El archivo no tiene las columnas de la plantilla. Descarga la plantilla y úsala.', true); return; }
    ws.eachRow((row, i) => {
      if (i === 1) return;
      const v = c => c ? String(row.getCell(c).text ?? '').trim() : '';
      const nombre = limpiarNombre(v(cN)), crudas = cA.map(v).filter(Boolean);
      if (!nombre && !crudas.length) return;
      filas.push({ fila: i, id: v(cId), nombre, crudas, grados: [1, 2, 3].filter(g => esSi(v(cG[g]))), gruposTxt: v(cGr), tutorTxt: v(cTu) });
    });
  } catch (e) { console.error(e); aviso('No se pudo leer el archivo. Verifica que sea un Excel (.xlsx).', true); return; }

  const vistos = new Set();
  filas.forEach(f => {
    f.errores = [];
    f.asignaturas = [...new Set(f.crudas.map(x => asigPorNormal[normal(x)]).filter(Boolean))];
    const malas = f.crudas.filter(x => !asigPorNormal[normal(x)]);
    f.grupos = [...new Set([...String(f.gruposTxt || '').matchAll(/([123])\s*\.?\s*[°ºo]?\s*([GHI])/gi)].map(x => x[1] + x[2].toUpperCase()))];
    const grInval = f.grupos.filter(x => !(GRUPOS[x[0]] || []).includes(x.slice(1)) || !f.grados.includes(+x[0]));
    if (f.gruposTxt && !f.grupos.length) f.errores.push('Grupos no reconocidos (escribe, por ejemplo, 1G, 1H)');
    if (grInval.length) f.errores.push(`Grupo fuera de sus grados o inexistente: ${grInval.join(', ')}`);
    const tu = String(f.tutorTxt || '').match(/([123])\s*\.?\s*[°ºo]?\s*([GHI])/i); f.tutorDe = tu ? tu[1] + tu[2].toUpperCase() : null;
    if (f.tutorTxt && (!f.tutorDe || !(GRUPOS[f.tutorDe[0]] || []).includes(f.tutorDe.slice(1)))) f.errores.push('Grupo de tutoría no reconocido (escribe, por ejemplo, 2G)');
    if (!f.nombre) f.errores.push('Falta el nombre');
    if (malas.length) f.errores.push(`Asignatura no reconocida: ${malas.join(', ')}`);
    if (!f.asignaturas.length) f.errores.push('Sin asignaturas');
    if (!f.grados.length) f.errores.push('Sin grados');
    const clave = normal(f.nombre); if (clave && vistos.has(clave)) f.errores.push('Nombre repetido en el archivo'); vistos.add(clave);
    f.previo = estado.maestros.find(m => m.id === f.id) || estado.maestros.find(m => normal(m.nombre) === clave);
    if (f.errores.length) { f.tipo = 'error'; return; }
    const p = f.previo, igual = p && p.nombre === f.nombre && JSON.stringify([...(p.asignaturas || [])].sort()) === JSON.stringify([...f.asignaturas].sort()) && JSON.stringify([...(p.grados || [])].sort()) === JSON.stringify(f.grados) && JSON.stringify([...(p.grupos || [])].sort()) === JSON.stringify([...f.grupos].sort()) && (p.tutorDe || null) === f.tutorDe;
    f.tipo = !p ? 'nuevo' : igual ? 'igual' : 'actualiza';
  });
  const n = t => filas.filter(f => f.tipo === t).length, aGuardar = filas.filter(f => f.tipo === 'nuevo' || f.tipo === 'actualiza');
  const etiq = { nuevo: ['nuevo', 'Nuevo'], actualiza: ['cambio', 'Se actualiza'], igual: ['', 'Sin cambios'], error: ['error', 'Error'] };
  abrirModal('Revisar maestros antes de guardar', `
    <div class="resumen"><div><b>${n('nuevo')}</b>nuevos</div><div><b>${n('actualiza')}</b>actualizados</div><div><b>${n('igual')}</b>sin cambios</div><div><b>${n('error')}</b>con error</div></div>
    ${n('error') ? '<p class="error">Las filas con error no se guardarán. Corrígelas en el Excel y vuelve a subirlo cuando quieras.</p>' : ''}
    <div class="tabla-envol" style="max-height:45vh;overflow:auto"><table><thead><tr><th>Maestro</th><th>Asignaturas y grados</th><th>Estado</th></tr></thead><tbody>
    ${filas.sort((a, b) => (a.tipo === 'error' ? -1 : 0) - (b.tipo === 'error' ? -1 : 0) || a.fila - b.fila).map(f => `<tr><td>${esc(f.nombre) || `<em>Fila ${f.fila}</em>`}${f.previo && f.tipo === 'actualiza' && f.previo.nombre !== f.nombre ? `<br><span class="ayuda">Antes: ${esc(f.previo.nombre)}</span>` : ''}</td>
      <td>${esc(f.asignaturas.join(', '))}<br><span class="ayuda">${f.grados.map(g => g + '.°').join(', ') || '—'}${f.grupos.length ? `; grupos ${f.grupos.join(', ')}` : ''}</span></td>
      <td><span class="etiqueta ${etiq[f.tipo][0]}">${etiq[f.tipo][1]}</span>${f.errores.length ? `<br><span class="ayuda">${esc(f.errores.join('; '))}</span>` : ''}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="fila-btn" style="margin-top:1rem"><button type="button" class="btn oro" id="confirmar-maestros" ${aGuardar.length ? '' : 'disabled'}>Guardar ${aGuardar.length} maestros</button><button type="button" class="btn linea" id="cancelar-maestros">Cancelar</button></div>`);
  $('#cancelar-maestros').addEventListener('click', cerrarModal);
  $('#confirmar-maestros').addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Guardando…';
    try {
      const lote = writeBatch(db);
      aGuardar.forEach(f => {
        const id = f.previo?.id || (normal(f.nombre).replace(/[^a-z0-9]+/g, '-').slice(0, 60) + '-' + Date.now().toString(36) + f.fila);
        const datos = { nombre: f.nombre, asignaturas: f.asignaturas, grados: f.grados, grupos: f.grupos, tutorDe: f.tutorDe, activo: f.previo ? f.previo.activo !== false : true, actualizado: serverTimestamp() };
        lote.set(doc(db, 'maestros', id), datos);
        mem.maestros.docs[id] = { ...datos, actualizado: null };
      });
      SYNC[1].aplicar(mem.maestros.docs); guardarLocal('maestros');
      await lote.commit();
      bitacora('lista Excel de maestros', `${n('nuevo')} nuevos, ${n('actualiza')} actualizados`);
      cerrarModal(); refrescar(); aviso(`Maestros guardados: ${aGuardar.length}.`);
    } catch (x) { console.error(x); aviso('No se pudo guardar. Revisa la conexión e inténtalo de nuevo.', true); e.target.disabled = false; e.target.textContent = 'Reintentar'; }
  });
}

function formMaestro(m) {
  const sel = new Set(m?.asignaturas || []), gr = new Set(m?.grados || [1, 2, 3]);
  abrirModal(m ? 'Editar maestro' : 'Agregar maestro', `
  <form id="f-maestro" novalidate>
    <div class="campo"><label for="m-nombre">Nombre como aparecerá en la lista</label><input id="m-nombre" value="${esc(m?.nombre || '')}" placeholder="Por ejemplo: Profra. Ana López Pérez"></div>
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700;margin-bottom:.4rem">Asignaturas</legend>
      <div class="chips">${ASIGNATURAS.map(a => `<label><input type="checkbox" name="asig" value="${esc(a)}" ${sel.has(a) ? 'checked' : ''}>${esc(a)}</label>`).join('')}</div></fieldset>
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700;margin-bottom:.4rem">Grados en los que da clase</legend>
      <div class="chips">${[1, 2, 3].map(g => `<label><input type="checkbox" name="grado" value="${g}" ${gr.has(g) ? 'checked' : ''}>${NOM_GRADO[g]}</label>`).join('')}</div></fieldset>
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700;margin-bottom:.4rem">Grupos (opcional)</legend>
      <div class="chips">${LISTA_GRUPOS.map(x => `<label><input type="checkbox" name="grupo" value="${x.id}" ${(m?.grupos || []).includes(x.id) ? 'checked' : ''}>${x.grado}.° ${x.grupo}</label>`).join('')}</div>
      <span class="ayuda">Márcalos si el maestro atiende solo algunos grupos; así el calendario indica exactamente quién aplica o califica en cada uno. Si no marcas ninguno, cubre todos los grupos de sus grados.</span></fieldset>
    <div class="campo"><label for="m-tutor">Tutor de grupo (opcional)</label><select id="m-tutor"><option value="">No es tutor</option>${LISTA_GRUPOS.map(x => `<option value="${x.id}" ${m?.tutorDe === x.id ? 'selected' : ''}>${x.grado}.° ${x.grupo}</option>`).join('')}</select><span class="ayuda">El tutor ve en su inicio las alertas de su grupo y puede dar seguimiento a los alumnos.</span></div>
    ${m ? `<label class="check" style="margin-bottom:1rem"><input type="checkbox" id="m-activo" ${m.activo !== false ? 'checked' : ''}> Activo (aparece en la lista para entrar)</label>` : ''}
    <p id="m-error" class="error" role="alert"></p>
    <div class="fila-btn"><button class="btn oro" type="submit">Guardar</button>${m ? '<button type="button" class="btn peligro" id="m-borrar">Eliminar maestro</button>' : ''}</div>
  </form>`);
  $('#m-borrar')?.addEventListener('click', async () => {
    if (!confirm(`¿Eliminar a ${m.nombre}? Sus calificaciones ya capturadas se conservan. Si solo dejará de participar un tiempo, mejor márcalo como inactivo.`)) return;
    await deleteDoc(doc(db, 'maestros', m.id)); delete mem.maestros.docs[m.id]; SYNC[1].aplicar(mem.maestros.docs); avisarBorrado(); bitacora('maestro eliminado', m.nombre); cerrarModal(); aviso('Maestro eliminado.');
  });
  $('#f-maestro').addEventListener('submit', async e => {
    e.preventDefault();
    const nombre = limpiarNombre($('#m-nombre').value);
    const asignaturas = [...document.querySelectorAll('[name="asig"]:checked')].map(x => x.value);
    const grados = [...document.querySelectorAll('[name="grado"]:checked')].map(x => +x.value);
    const grupos = [...document.querySelectorAll('[name="grupo"]:checked')].map(x => x.value).filter(x => grados.includes(+x[0]));
    if (!nombre) { $('#m-error').textContent = 'Escribe el nombre del maestro.'; return; }
    if (!asignaturas.length) { $('#m-error').textContent = 'Marca al menos una asignatura.'; return; }
    if (!grados.length) { $('#m-error').textContent = 'Marca al menos un grado.'; return; }
    const id = m?.id || (normal(nombre).replace(/[^a-z0-9]+/g, '-').slice(0, 60) + '-' + Date.now().toString(36));
    await setDoc(doc(db, 'maestros', id), { nombre, asignaturas, grados, grupos, tutorDe: $('#m-tutor').value || null, activo: m ? $('#m-activo').checked : true, actualizado: serverTimestamp() });
    bitacora(m ? 'edición de maestro' : 'alta de maestro', nombre); cerrarModal(); aviso('Maestro guardado.');
  });
}

/* Claves y respaldo */
function tabDatos() {
  const pct = Math.round(estado.claves / LECTURAS.length * 100);
  $('#panel').innerHTML = `
  <div class="tarjeta"><h2>Historial de movimientos</h2>
    <p class="ayuda">Altas, bajas, cambios de grupo, correcciones de calificaciones, capturas movidas, avisos y canalizaciones, con quién lo hizo y cuándo.</p>
    <div id="hist-caja">${historialHTML()}</div></div>
  <div class="tarjeta"><h2>Corregir lectura capturada</h2>
    <p class="ayuda">Si en un grupo se calificó por error en otra lectura (por ejemplo, se capturó en «Chaac» pero las hojas eran de «Kukulkán»), mueve aquí todas sus calificaciones y faltas a la lectura correcta.</p>
    <div class="campo"><label for="mv-grupo">Grupo</label><select id="mv-grupo">${LISTA_GRUPOS.map(x => `<option value="${x.id}">${x.grado}.° ${x.grupo}</option>`).join('')}</select></div>
    <div class="campo"><label for="mv-de">Lectura donde quedó capturado</label><select id="mv-de"></select></div>
    <div class="campo"><label for="mv-a">Lectura correcta</label><select id="mv-a"></select></div>
    <button type="button" class="btn oro" id="mv-ok">Mover calificaciones</button>
  </div>
  <div class="tarjeta"><h2>Lecturas omitidas</h2>
    <p class="ayuda">Si se decide no aplicar una lectura a un grado, márcala aquí: deja de contar como pendiente y no afecta las estadísticas. Queda registrada como omitida.</p>
    <div class="otra"><select id="om-lec" aria-label="Lectura a omitir">${[1, 2, 3].map(g => `<optgroup label="${NOM_GRADO[g]}">${LECTURAS.filter(l => l.grado === g && !omitidas().has(l.id)).map(l => `<option value="${l.id}">Semana ${l.semana}: ${esc(l.titulo)}</option>`).join('')}</optgroup>`).join('')}</select>
    <button type="button" class="btn linea" id="om-agregar">Marcar como omitida</button></div>
    ${omitidas().size ? `<ul class="lista-om">${[...omitidas()].map(id => lecturaPorId(id)).filter(Boolean).sort((a, b) => a.grado - b.grado || a.semana - b.semana).map(l => `<li><span>${l.grado}.° grado, semana ${l.semana}: ${esc(l.titulo)}</span><button type="button" class="btn-texto oscuro" data-om-quitar="${l.id}">Quitar</button></li>`).join('')}</ul>` : '<p class="vacio">No hay lecturas omitidas.</p>'}
  </div>
  <div class="tarjeta"><h2>Firmas de los reportes</h2>
    <p class="ayuda">Aparecen al final de los reportes PDF de grupo y de escuela.</p>
    <form id="f-firmas" novalidate>
      <div class="campo"><label for="fi-dir">Nombre del director</label><input id="fi-dir" value="${esc(estado.config.director || 'Aurelio May Euan')}"></div>
      <div class="campo"><label for="fi-cdir">Cargo</label><input id="fi-cdir" value="${esc(estado.config.cargoDirector || 'Director')}"></div>
      <div class="campo"><label for="fi-sub">Nombre del subdirector</label><input id="fi-sub" value="${esc(estado.config.subdirector || 'Jesús Rodríguez García')}"></div>
      <div class="campo"><label for="fi-csub">Cargo</label><input id="fi-csub" value="${esc(estado.config.cargoSubdirector || 'Subdirector del Turno Vespertino')}"></div>
      <div class="campo"><label for="fi-dom">Domicilio de la escuela (para la minuta y oficios)</label><input id="fi-dom" value="${esc(estado.config.domicilio || '')}" placeholder="Calle, número, colonia, C.P., San Francisco de Campeche, Campeche"></div>
      <div class="campo"><label for="fi-tel">Teléfono de la escuela</label><input id="fi-tel" value="${esc(estado.config.telEscuela || '')}" inputmode="tel"></div>
      <button class="btn chico" type="submit">Guardar firmas</button>
    </form>
  </div>
  <div class="tarjeta"><h2>Claves del docente</h2>
    <p>Las respuestas de las fábulas y las enseñanzas de leyendas y mitos solo se ven dentro de la plataforma.</p>
    <p><b>${estado.claves} de ${LECTURAS.length}</b> claves cargadas.</p>
    <div class="progreso" aria-hidden="true"><i style="width:${pct}%"></i></div>
    <div class="fila-btn" style="margin-top:1rem"><button type="button" class="btn ${estado.claves ? 'linea' : 'oro'}" id="b-claves">${estado.claves ? 'Volver a cargar el archivo de claves' : 'Cargar archivo de claves'}</button><input type="file" id="archivo-claves" accept=".json,application/json" hidden></div>
    <p class="ayuda" style="margin-top:.6rem">Usa el archivo <b>claves-docente-NO-SUBIR-A-GITHUB.json</b>.</p>
  </div>
  <div class="tarjeta"><h2>Respaldo completo</h2>
    <p>Descarga en un archivo toda la información: alumnos, maestros, claves, calificaciones e historial. Se recomienda hacerlo al cierre de cada mes y de cada trimestre.</p>
    <div class="fila-btn"><button type="button" class="btn oro" id="b-respaldo">Descargar respaldo</button><button type="button" class="btn linea" id="b-excel-alumnos">Descargar alumnos en Excel</button></div>
  </div>
  <div class="tarjeta"><h2>Borrar calificaciones de prueba</h2>
    <p>Elimina todas las calificaciones y faltas capturadas de una lectura, para empezar en limpio después de hacer pruebas. No se puede deshacer; descarga un respaldo antes.</p>
    <div class="campo"><label for="p-lec">Lectura</label><select id="p-lec">${[1, 2, 3].map(g => `<optgroup label="${NOM_GRADO[g]}">${LECTURAS.filter(l => l.grado === g).map(l => `<option value="${l.id}">Semana ${l.semana}: ${esc(l.titulo)}</option>`).join('')}</optgroup>`).join('')}</select></div>
    <button type="button" class="btn peligro" id="b-borrar-prueba">Borrar calificaciones de esta lectura</button>
  </div>`;
  const llenarMover = () => {
    const gid = $('#mv-grupo').value, g = +gid[0], gr = gid.slice(1);
    const lecs = LECTURAS.filter(l => l.grado === g);
    const cuenta = l => Object.values(estado.califs).filter(c => hecho(c) && c.lectura === l.id && c.grupo === gr && +c.grado === g).length;
    const conDatos = lecs.filter(l => cuenta(l) || estado.aplic?.[idAplic(l.id, g, gr)]);
    $('#mv-de').innerHTML = conDatos.length ? conDatos.map(l => `<option value="${l.id}">Sem. ${l.semana}: ${esc(l.titulo)} (${cuenta(l)} capturas)</option>`).join('') : '<option value="">Este grupo no tiene capturas</option>';
    $('#mv-a').innerHTML = lecs.map(l => `<option value="${l.id}">Sem. ${l.semana}: ${esc(l.titulo)}</option>`).join('');
  };
  $('#mv-grupo').addEventListener('change', llenarMover); llenarMover();
  $('#mv-ok').addEventListener('click', async e => {
    const gid = $('#mv-grupo').value, g = +gid[0], gr = gid.slice(1), de = $('#mv-de').value, a = $('#mv-a').value;
    if (!de) { aviso('Este grupo no tiene capturas que mover.', true); return; }
    if (de === a) { aviso('Elige una lectura correcta distinta.', true); return; }
    e.target.disabled = true;
    try { await moverCapturas(g, gr, de, a); } catch (x) { console.error(x); aviso('No se pudo completar. Revisa la conexión e inténtalo de nuevo.', true); }
    e.target.disabled = false;
  });
  enlazarHistorial();
  const guardarOmitidas = async lista => {
    try { await setDoc(doc(db, 'config', 'escuela'), { omitidas: lista }, { merge: true }); estado.config.omitidas = lista; refrescar(); }
    catch (x) { console.error(x); aviso('No se pudo guardar. Revisa la conexión.', true); }
  };
  $('#om-agregar').addEventListener('click', async () => { const l = lecturaPorId($('#om-lec').value); if (!l) return;
    if (!confirm(`¿Marcar «${l.titulo}» (${l.grado}.° grado) como omitida? Dejará de contar como pendiente.`)) return;
    await guardarOmitidas([...omitidas(), l.id]); bitacora('lectura omitida', l.id); aviso('Lectura marcada como omitida.'); });
  $('#panel').querySelectorAll('[data-om-quitar]').forEach(b => b.addEventListener('click', async () => {
    await guardarOmitidas([...omitidas()].filter(x => x !== b.dataset.omQuitar)); bitacora('lectura reactivada', b.dataset.omQuitar); aviso('La lectura vuelve a contar.'); }));
  $('#f-firmas').addEventListener('submit', async e => {
    e.preventDefault();
    const datos = { director: limpiarNombre($('#fi-dir').value), cargoDirector: limpiarNombre($('#fi-cdir').value), subdirector: limpiarNombre($('#fi-sub').value), cargoSubdirector: limpiarNombre($('#fi-csub').value), domicilio: $('#fi-dom').value.trim().replace(/\s+/g, ' '), telEscuela: $('#fi-tel').value.trim() };
    await setDoc(doc(db, 'config', 'escuela'), datos, { merge: true }); Object.assign(estado.config, datos); aviso('Firmas guardadas.');
  });
  $('#b-claves').addEventListener('click', () => $('#archivo-claves').click());
  $('#archivo-claves').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let datos; try { datos = JSON.parse(await f.text()); } catch { aviso('El archivo no es válido. Usa el archivo de claves que se te entregó.', true); return; }
    const ids = new Set(LECTURAS.map(l => l.id)), entradas = Object.entries(datos).filter(([k]) => ids.has(k));
    if (!entradas.length) { aviso('El archivo no contiene claves de estas lecturas.', true); return; }
    const lote = writeBatch(db); entradas.forEach(([k, v]) => lote.set(doc(db, 'claves', k), v));
    try { await lote.commit(); entradas.forEach(([k, v]) => { mem.claves.docs[k] = v; }); SYNC[4].aplicar(mem.claves.docs); guardarLocal('claves'); refrescar(); avisarBorrado(); bitacora('claves', `${entradas.length} claves cargadas`); aviso(`${entradas.length} claves cargadas.`); }
    catch (x) { console.error(x); aviso('No se pudieron guardar las claves. Revisa la conexión.', true); }
  });
  $('#b-respaldo').addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Preparando…';
    try {
      const salida = { plataforma: 'Raíces y Estrellas', ciclo: CICLO, fecha: new Date().toISOString() };
      for (const c of ['alumnos', 'maestros', 'claves', 'calificaciones', 'aplicaciones', 'config', 'bitacora']) {
        const s = await getDocs(collection(db, c));
        salida[c] = s.docs.map(d => { const x = d.data(); for (const k in x) if (x[k] && typeof x[k].toDate === 'function') x[k] = x[k].toDate().toISOString(); return { id: d.id, ...x }; });
      }
      descargar(`respaldo-raices-y-estrellas-${hoyISO()}.json`, new Blob([JSON.stringify(salida, null, 1)], { type: 'application/json' }));
      aviso('Respaldo descargado.');
    } catch (x) { console.error(x); aviso('No se pudo generar el respaldo. Revisa la conexión.', true); }
    e.target.disabled = false; e.target.textContent = 'Descargar respaldo';
  });
  $('#b-excel-alumnos').addEventListener('click', plantillaAlumnos);
  $('#b-borrar-prueba').addEventListener('click', async e => {
    const l = lecturaPorId($('#p-lec').value);
    const [cs, ap] = await Promise.all([getDocs(query(collection(db, 'calificaciones'), where('lectura', '==', l.id))), getDocs(query(collection(db, 'aplicaciones'), where('lectura', '==', l.id)))]);
    const total = cs.size + ap.size;
    if (!total) { aviso('Esa lectura no tiene calificaciones ni faltas registradas.'); return; }
    if (!confirm(`Se borrarán ${cs.size} calificaciones y ${ap.size} registros de faltas de «${l.titulo}». ¿Continuar?`)) return;
    e.target.disabled = true;
    const docs = [...cs.docs, ...ap.docs];
    for (let i = 0; i < docs.length; i += 400) { const lote = writeBatch(db); docs.slice(i, i + 400).forEach(d => lote.delete(d.ref)); await lote.commit(); }
    cs.docs.forEach(d => delete mem.calificaciones.docs[d.id]); ap.docs.forEach(d => delete mem.aplicaciones.docs[d.id]); avisarBorrado();
    bitacora('calificaciones borradas', `${l.id}: ${cs.size} calificaciones, ${ap.size} aplicaciones`);
    e.target.disabled = false; aviso(`Listo: se borraron ${total} registros de «${l.titulo}».`);
  });
}

/* ======================================================================
   INCIDENCIAS · reportes de conducta en papel, capturados desde fotos
   (Claude los lee y entrega un .json que se importa aquí) o a mano.
   Colección «incidencias»: solo la cuenta directiva lee y escribe.
   ====================================================================== */
const TIPOS_INC = ['Uniforme o presentación personal', 'Objetos no permitidos', 'Uso de celular', 'Conducta disruptiva en clase', 'Falta de respeto al docente o personal', 'Agresión física o verbal a compañeros', 'Acoso o uso indebido de redes sociales', 'Incumplimiento de tareas o material', 'Inasistencia, retardo o salida sin permiso', 'Daño a instalaciones o material', 'Conducta inadecuada durante el homenaje o acto cívico', 'Acta circunstanciada', 'Otro'];
const TUTORES = { '1G': 'Diana Cabañas Jau', '1H': 'Simón Pereira Azul', '1I': 'Ramonita Díaz Sanguino', '2G': 'Ingrid R. de la Gala Soberanis', '2H': 'Heidi Gómez Brito', '3G': 'Guadalupe Quiñones Heredia', '3H': 'Lisette Ortega Aranda' };
const PREFECTO = g => g === 1 ? 'Verónica Manrique Pérez' : 'Román (prefecto de 2.° y 3.°)';
const REGLA_INC = `    // Incidencias de alumnos (reportes de conducta): solo la cuenta directiva.
    match /incidencias/{id} {
      allow read, write: if esDirectivo();
    }`;
const incA = { lista: null, grupo: 'todos', est: 'todos', q: '' };
const alInc = i => (i.curp && estado.alumnos.find(a => a.curp === i.curp)) || null;
const nomInc = i => { const a = alInc(i); return a ? nombreCompleto(a) : (i.alumno || '¿?'); };
const grpInc = i => { const a = alInc(i); return a ? `${a.grado}${a.grupo}` : `${i.grado || ''}${i.grupo || ''}`; };
const claveAl = i => i.curp || normal(i.alumno || '') + '|' + grpInc(i);
// Confidencial: se marca a mano; si nunca se marcó, se propone sola para autolesiones, acoso y contacto indebido.
const esConf = i => typeof i.confidencial === 'boolean' ? i.confidencial
  : /^confidencial/i.test(i.nota || '') || (i.tipos || []).includes('Acoso o uso indebido de redes sociales') || /se corta|toquete|besos? en la mejilla|autolesi/i.test(i.hechos || '');
const TXT_CONF = 'Asunto confidencial: el tutor de grupo lo trata personalmente con la Subdirección.';
const MINUS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
const titulo = s => String(s || '').toLowerCase().split(/(\s+)/).map((w, k) => k && MINUS.has(w) ? w : w.replace(/^\p{L}/u, c => c.toUpperCase())).join('');
const cabEscuela = () => `<div class="rg-cab"><img src="logo-escuela.jpg" alt=""><div><b>Escuela Secundaria Técnica N.° 17 · Turno Vespertino</b><span>C.C.T. 04DST0017E · San Francisco de Campeche, Campeche · Ciclo escolar ${CICLO} · Subdirección</span></div></div>`;
// Seguimiento: varias anotaciones con fecha. Los reportes viejos (un solo campo) se leen como la primera anotación.
const ESTADOS_INC = { pendiente: 'Pendiente', seguimiento: 'En seguimiento', atendido: 'Atendido' };
const estInc = i => ESTADOS_INC[i.estado] ? i.estado : 'pendiente';
const estTxt = i => ESTADOS_INC[estInc(i)];
const segBase = i => Array.isArray(i.seg) ? i.seg : (i.acciones || i.atendidoPor || i.enterado) ? [{ fecha: i.fechaAtencion || i.fecha || '', quien: i.atendidoPor || '', que: i.acciones || '', enterado: i.enterado || '', docentes: true }] : [];
const CARGOS_PERS = ['Docente', 'Subdirección', 'Dirección', 'Prefectura', 'Trabajo social', 'Coordinación', 'Administrativo', 'Intendencia', 'Otro'];
const nombresPersonal = () => [...new Set([...(incA.personal || []), ...estado.maestros.map(m => m.nombre).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'es'));
const RES_CITA = { asistio: 'asistió', noasistio: 'no asistió', reprogramada: 'se reprogramó' };
const hora12 = h => { if (!h) return ''; const [H, M] = h.split(':').map(Number); return `${((H + 11) % 12) + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'a. m.' : 'p. m.'}`; };
// La cita con la familia (del link del maestro o de la Subdirección) también cuenta como seguimiento.
function citaAnots(i) {
  const fam = i.avisoFam ? [{ fecha: fLoc(i.avisoFam), quien: 'Escuela', que: `Se informó a la familia ${i.avisoMedio ? i.avisoMedio.toLowerCase() : 'por WhatsApp'}${i.avisoNota ? `: ${i.avisoNota}` : ''}`, enterado: '', docentes: true }] : [];
  if (i.avisoTutor) fam.push({ fecha: fLoc(i.avisoTutor), quien: 'Escuela', que: `Se turnó y se avisó al tutor del grupo (${TUTORES[grpInc(i)] || 'tutor'})`, enterado: '', docentes: true });
  if (i.avisoReporta) fam.push({ fecha: fLoc(i.avisoReporta), quien: 'Escuela', que: `Se le informó a ${i.reporta || 'quien reportó'} cómo va su reporte`, enterado: '', docentes: true });
  (i.pideSeg || []).forEach(x => fam.push({ fecha: fLoc(x.t), quien: 'Escuela', que: `Se le pidió seguimiento a ${x.a}`, enterado: '', docentes: false }));
  const c = i.cita; if (!c) return fam;
  const out = (c.hist || []).map(h => ({ fecha: h.fecha, quien: c.con || '', que: `Cita con la familia${h.cita ? ` del ${fTab(h.cita)}` : ''}: ${RES_CITA[h.resultado] || ''}${h.acuerdos ? `. Acuerdos: ${h.acuerdos}` : ''}`, enterado: '', docentes: true }));
  out.push(...fam);
  if (c.enviado) out.push({ fecha: fLoc(c.enviado), quien: 'Escuela', que: `Citatorio enviado a la familia por WhatsApp para el ${fTab(c.fecha)} a las ${hora12(c.hora)}`, enterado: '', docentes: true });
  return out;
}
const anotInc = i => [...segBase(i), ...citaAnots(i)].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
const refInc = i => i._ruta ? doc(db, i._ruta) : doc(db, 'incidencias', i.id);
const enteradoInc = i => anotInc(i).some(a => a.enterado);
// Lo que pueden ver los maestros: nunca de un confidencial y solo las anotaciones marcadas para ellos.
const segDocentes = i => esConf(i) ? [] : anotInc(i).filter(a => a.docentes !== false && (a.que || a.enterado));
// Cada anotación dice quién la escribió: «Escribió: Simón Perera Dzul, docente de Historia».
const anotTxt = (a, conEnt = true) => `${a.fecha ? fTab(a.fecha) + ': ' : ''}${a.que || 'Atención'}${a.quien ? ` (${a.quien})` : ''}${conEnt && a.enterado ? `. Enterado: ${a.enterado}` : ''}${a.firmas?.length ? `. ✍️ Firmó: ${a.firmas.map(f => f.quien).filter(Boolean).join(', ') || 'el familiar'}` : ''}${a.autor ? `. Escribió: ${a.autor}${a.rol ? `, ${a.rol}` : ''}` : ''}`;
const segHtml = (i, lista = anotInc(i)) => `<b>${estTxt(i)}</b>${lista.map(a => `<br>• ${esc(anotTxt(a))}`).join('')}`;
const segInc = i => segHtml(i);
const fTab = f => f ? `${+f.slice(8, 10)}/${+f.slice(5, 7)}/${f.slice(2, 4)}` : '—';
// Tabla de incidencias de un alumno para el reporte general (conf: mostrar el detalle de las confidenciales).
function tablaIncAlumno(L, conf) {
  return `<table><thead><tr><th>Fecha</th><th>Reporta</th><th>Tipo</th><th>Lo que pasó</th><th>Seguimiento</th></tr></thead><tbody>${L.map(i => {
    const oc = esConf(i) && !conf;
    return `<tr><td>${fTab(i.fecha)}</td><td class="izq">${esc(i.reporta || '—')}${i.asignatura ? `<br><i>${esc(i.asignatura)}</i>` : ''}</td><td class="izq">${oc ? 'Confidencial' : esc((i.tipos || []).join('; ') || '—')}</td><td class="izq">${oc ? TXT_CONF : esc(i.hechos || '')}</td><td class="izq">${oc ? `<b>${estTxt(i)}</b>` : segInc(i)}</td></tr>`; }).join('')}</tbody></table>`;
}
function errorInc(e) {
  console.error(e);
  const p = $('#panel'); if (!p) return;
  p.innerHTML = `<div class="tarjeta"><h2>Falta un paso en Firebase</h2>
    <p>Para guardar las incidencias hay que agregar un permiso a las reglas de seguridad (solo una vez):</p>
    <ol><li>Entra a <a href="https://console.firebase.google.com/project/raices-y-estrellas-est17/firestore/rules" target="_blank" rel="noopener">Firebase, Firestore, pestaña Reglas</a>.</li>
    <li>Busca la línea que dice <b>// Todo lo demás, cerrado.</b></li>
    <li>Justo <b>arriba</b> de esa línea pega este bloque y toca <b>Publicar</b>:</li></ol>
    <pre style="white-space:pre-wrap;background:#fff;border:1px solid var(--linea);border-radius:10px;padding:.7rem;font-size:.85rem">${esc(REGLA_INC)}</pre>
    <div class="fila-btn"><button type="button" class="btn oro" id="inc-copiar-regla">Copiar el bloque</button><button type="button" class="btn linea" id="inc-reintentar">Ya lo publiqué, reintentar</button></div></div>`;
  $('#inc-copiar-regla').addEventListener('click', async () => { try { await navigator.clipboard.writeText(REGLA_INC); aviso('Bloque copiado.'); } catch { prompt('Copia el bloque:', REGLA_INC); } });
  $('#inc-reintentar').addEventListener('click', () => { incA.lista = null; tabIncidencias(); });
}
async function cargarIncidencias() {
  const s = await getDocs(collection(db, 'incidencias'));
  let deMaestros = [];
  try { const b = await getDocs(collectionGroup(db, 'inc')); deMaestros = b.docs.map(d => ({ id: d.id, _ruta: d.ref.path, ...d.data() })); incA.buzonOk = true; }
  catch (e) { console.warn('Reportes del link de los maestros: falta la regla', e); incA.buzonOk = false; }
  try { const b = await getDocs(collection(db, 'buzon')); incA.links = b.docs.map(d => ({ id: d.id, ...d.data() })).filter(l => l.activo); } catch { incA.links = []; }
  setTimeout(() => syncTutores(), 50);
  const todo = [...s.docs.map(d => ({ id: d.id, ...d.data() })), ...deMaestros].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || nomInc(a).localeCompare(nomInc(b), 'es'));
  // Los avisos a la familia (el alumno no cometió falta) van aparte: no cuentan como reportes.
  incA.avisos = todo.filter(i => i.clase === 'aviso');
  // Tareas y material (reporte rápido de los maestros): tampoco son reportes de conducta; van a su propia pestaña.
  incA.cumpl = todo.filter(i => i.clase === 'cumplimiento');
  incA.salud = todo.filter(i => i.clase === 'salud');
  incA.lista = todo.filter(i => i.clase !== 'aviso' && i.clase !== 'cumplimiento' && i.clase !== 'salud');
}
function chipsTipos(t) { return (t || []).map(x => `<span class="etiqueta" style="background:#EEE7F7;color:#4B2A7A">${esc(x)}</span>`).join(' '); }
const colEst = { pendiente: 'pend', seguimiento: 'pend', atendido: 'ok' };
function cajaCita(i) {
  const c = i.cita; if (!c) return '';
  const venc = !c.resultado && c.fecha && c.fecha < hoyISO();
  return `<div style="margin:.4rem 0;padding:.45rem .6rem;border-radius:10px;background:${venc ? '#FBEDEC' : '#F1F5FB'}"><b>📅 Cita con la familia:</b> ${fCorta(c.fecha)}, ${hora12(c.hora)} · con ${esc(c.con || '—')}${c.motivo ? ` · ${esc(c.motivo)}` : ''}
    <br><small>${c.porConfirmar && !c.enviado ? '<b>Fecha propuesta por el maestro: confírmala o cámbiala antes de enviar el citatorio.</b> ' : ''}${c.enviado ? `📨 Citatorio enviado el ${fTab(c.enviado.slice(0, 10))}` : '<b>⏳ Falta enviar el citatorio</b>'}${c.resultado ? ` · <b>${RES_CITA[c.resultado]}</b>` : venc ? ' · <b style="color:var(--rojo)">la fecha ya pasó y no tiene resultado</b>' : ''}${(c.hist || []).filter(h => h.resultado === 'noasistio').length >= 2 ? ' · <b style="color:var(--rojo)">la familia no ha asistido dos veces: pasa a Subdirección</b>' : ''}</small>
    <div class="fila-btn" style="margin-top:.3rem">${c.resultado === 'asistio' ? '' : c.enviado ? `<button type="button" class="btn linea chico" data-inc-cit="${i.id}">Reenviar citatorio</button>` : btnCitaPend(i)}<button type="button" class="btn linea chico" data-inc-res="${i.id}">${c.minuta ? '✏️ Editar resultado y minuta' : 'Resultado de la cita'}</button>${c.minuta ? `<button type="button" class="btn linea chico" data-inc-min="${i.id}">📝 Minuta: imprimir o enviar</button>` : ''}</div>${c.minuta?.revision ? `<small>📌 Revisar acuerdos el ${fCorta(c.minuta.revision)}</small>` : ''}</div>`;
}
function avisoTutorTxt(i) {
  const g = grpInc(i);
  if (reportaEsTutor(i)) {
    const q = [i.avisoFam && 'la escuela ya informó a la familia', i.cita?.enviado && `se citó a la familia para el ${fTab(i.cita.fecha)} a las ${hora12(i.cita.hora)}`, estInc(i) === 'atendido' && 'el caso ya quedó atendido'].filter(Boolean);
    const qq = q.length ? q.length > 1 ? q.slice(0, -1).join(', ') + ' y ' + q[q.length - 1] : q[0] : 'la Subdirección ya lo recibió';
    return `Maestro(a) ${TUTORES[g]}: sobre el reporte que usted hizo de su alumno(a) ${titulo(nomInc(i))}, de ${g.replace(/^(\d)/, '$1.° ')}, del ${fCorta(i.fecha)}: ${qq}. Gracias por reportarlo.\n\nComo tutor(a) del grupo, le pido darle seguimiento y, si es necesario, citar a la familia. La Subdirección queda a sus órdenes.`;
  }
  return `Maestro(a) ${TUTORES[g] || ''}: le informo que ${i.reporta || 'el personal de la escuela'}${i.cargoReporta && i.cargoReporta !== 'Docente' ? ` (${i.cargoReporta})` : ''} reportó una incidencia de su alumno(a) ${titulo(nomInc(i))}, de ${g.replace(/^(\d)/, '$1.° ')}, el ${fCorta(i.fecha)}${i.asignatura ? ` (${i.asignatura})` : ''}:\n\n${esConf(i) ? 'Es un asunto confidencial; lo platicamos en persona.' : i.hechos}\n\nComo tutor(a) del grupo, le pido darle seguimiento y, si es necesario, citar a la familia. La Subdirección queda a sus órdenes.`;
}
// ¿Quién reportó es alguien distinto de la Subdirección? Entonces se le puede avisar cómo va.
// Si quien reportó es el mismo tutor del grupo, no hay un segundo aviso: el de «tutor» ya le dice cómo va su reporte.
const reportaEsTutor = i => !!(i.reporta && TUTORES[grpInc(i)] && mismaPersona(i.reporta, TUTORES[grpInc(i)]));
const reportaExterno = i => !!(i.reporta && i.cargoReporta !== 'Subdirección' && i.reporta !== (estado.config?.subdirector || '') && !reportaEsTutor(i));
// Los tres avisos de cada reporte, con su palomita: familia, tutor y quien reportó.
function avisosInc(i) {
  const g = grpInc(i), tut = TUTORES[g], f = iso => fTab(fLoc(iso));
  const pill = (hecho, attr, txtOk, txtNo, extra = '') => `<button type="button" class="aviso-pill ${hecho ? 'ok' : 'no'}${extra}" ${attr}>${hecho ? '✅ ' + txtOk : '📲 ' + txtNo}</button>`;
  // «No hace falta»: un aviso al tutor o a quien reportó que ya no tiene caso (por ejemplo, en un reporte leve ya cerrado).
  const omitido = (k, txt) => i.omitir?.[k] ? `<span class="aviso-pill na">${txt}: no hizo falta</span>` : null;
  const quitar = k => `<button type="button" class="aviso-omit" data-inc-omit="${i.id}|${k}" title="Ya no hace falta este aviso" aria-label="Ya no hace falta este aviso">✕ no hace falta</button>`;
  const fam = i.noAvisar ? '<span class="aviso-pill na">Familia: no requiere aviso</span>'
    : pill(avisadoInc(i), `data-inc-fam="${i.id}"`, `Familia · ${f(i.avisoFam || i.cita?.enviado)}`, citaPend(i) ? 'Avisar y citar a la familia' : 'Avisar a la familia');
  const nT = tut ? esc(tut.split(' ').slice(0, 2).join(' ')) : '', nR = reportaExterno(i) ? esc(titulo(i.reporta.split(' ')[0])) : '';
  // Si el tutor tiene link, el reporte ya le aparece ahí: no hace falta avisarle; se ve si ya marcó «Enterado».
  const lkT = tut && !i.avisoTutor && incA.links ? linkTutor(g) : null;
  const tu = lkT ? `<span class="aviso-pill ${i.tutorEnterado ? 'ok' : 'no opc'}" title="El reporte ya aparece en el link del tutor">${i.tutorEnterado ? `✅ Tutor ${nT}: enterado ${f(i.tutorEnterado)}` : `👀 Tutor ${nT}: en su link, sin «Enterado»`}</span>`
    : tut && omitido('tutor', `Tutor ${nT}`) ? omitido('tutor', `Tutor ${nT}`) : tut ? (i.avisoTutor ? '' : `<span class="aviso-grupo">`) + pill(!!i.avisoTutor, `data-inc-tut="${i.id}" title="Tutor de ${esc(g.replace(/^(\d)/, '$1.° '))}: ${esc(tut)}"`, `Tutor ${nT} · ${i.avisoTutor ? f(i.avisoTutor) : ''}`, `Avisar al tutor: ${nT}${reportaEsTutor(i) ? ' (también reportó)' : i.atiende === 'tutor' ? ' (turnado)' : ''}`, i.atiende === 'tutor' || i.avisoTutor ? '' : ' opc') + (i.avisoTutor ? '' : `${quitar('tutor')}</span>`) : '';
  const rp = !reportaExterno(i) ? '' : omitido('rep', nR) || ((i.avisoReporta ? '' : '<span class="aviso-grupo">') + pill(!!i.avisoReporta, `data-inc-rep="${i.id}"`, `${nR} · ${i.avisoReporta ? f(i.avisoReporta) : ''}`, `Avisar a ${nR}`, avisadoInc(i) || i.avisoTutor || estInc(i) === 'atendido' ? '' : ' opc') + (i.avisoReporta ? '' : `${quitar('rep')}</span>`));
  return `<div class="avisos-inc">${fam}${tu}${rp}</div>`;
}
/* ---------- Teléfonos del personal (config/personal): para abrir WhatsApp directo con el tutor o con quien reportó ---------- */
const telPA = { mapa: null };
async function cargarTelPersonal() {
  if (telPA.mapa) return telPA.mapa;
  try { const s = await getDoc(doc(db, 'config', 'personal')); telPA.mapa = s.exists() ? (s.data().tel || {}) : {}; } catch (e) { console.warn(e); telPA.mapa = {}; }
  return telPA.mapa;
}
// ¿Es la misma persona escrita de dos formas? «Guadalupe I. Quiñones Heredia» = «Guadalupe Quiñones Heredia»,
// «Ramonita Díaz S.» = «Ramonita Díaz Sanguino», «Simón Pereira Azul» = «Simón Perera Dzul». Se ignoran iniciales y
// «de, la, del…», el nombre de pila debe ser igual, en los apellidos se permite una letra de diferencia y basta que las palabras del nombre corto estén en el largo.
const palNom = n => normal(n).replace(/[^a-zñ ]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !['de', 'la', 'del', 'los', 'las', 'y', 'mtra', 'mtro', 'profr', 'profra', 'lic'].includes(w));
const casiIgual = (a, b) => { if (a === b) return true; if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return d + (a.length - i) + (b.length - j) <= 1; };
function mismaPersona(a, b) {
  const A = palNom(a), B = palNom(b); if (!A.length || !B.length) return false;
  const [c, l] = A.length <= B.length ? [A, B] : [B, A];
  return c.length >= 2 && c[0] === l[0] && c.every(w => l.some(x => casiIgual(w, x)));
}
// Busca el teléfono por nombre: exacto (sin acentos) o, si no, el de la misma persona escrita de otra forma.
function telDe(nombre) {
  const M = telPA.mapa || {}, n = normal(nombre); if (!n) return '';
  if (M[n]) return M[n];
  const k = Object.keys(M).find(x => mismaPersona(x, n)) || Object.keys(M).find(x => x.startsWith(n) || n.startsWith(x));
  return k ? M[k] : '';
}
const abrirWA = (nombre, txt) => { const t = telDe(nombre); open(soloDig(t).length === 10 ? waTel(t, txt) : 'https://wa.me/?text=' + encodeURIComponent(txt), '_blank', 'noopener'); return soloDig(t).length === 10; };
/* ---------- Personal: una ficha por persona (materias y grupos, tutoría, link y teléfono) ---------- */
async function personasEscuela() {
  let plant = null; try { plant = await cargarPlantilla(); } catch (e) { console.warn(e); }
  const M = await cargarTelPersonal(), P = [];
  const agregar = (n, f) => { n = String(n || '').trim(); if (!n || /sin docente/i.test(n)) return;
    let x = P.find(y => y.nombres.some(z => normal(z) === normal(n) || mismaPersona(z, n)));
    if (!x) { x = { nombres: [], mats: [], tutor: [], cargo: '', link: null }; P.push(x); }
    if (!x.nombres.some(z => normal(z) === normal(n))) x.nombres.push(n); f && f(x); };
  Object.entries(plant || {}).forEach(([g, L]) => (L || []).forEach(m => agregar(m.docente, x => x.mats.push({ g, mat: m.materia }))));
  Object.entries(TUTORES).forEach(([g, n]) => agregar(n, x => x.tutor.push(g)));
  (incA.links || []).forEach(l => agregar(l.maestro, x => { if (l.activo !== false) x.link = l; if (l.cargo && l.cargo !== 'Docente') x.cargo = l.cargo; }));
  Object.keys(M).forEach(k => agregar(k, x => { x.aMano = x.nombres.length === 1; }));
  P.forEach(x => { x.nom = x.nombres.filter(n => n !== normal(n)).sort((a, b) => b.length - a.length)[0] || titulo(x.nombres[0]); x.tel = x.nombres.map(n => M[normal(n)]).find(Boolean) || ''; });
  return { P: P.sort((a, b) => a.nom.localeCompare(b.nom, 'es')), plant, M };
}
async function tabPersonal() {
  if (!cvCargar('cv-personal')) return;
  const p = $('#panel'); p.innerHTML = '<div class="tarjeta"><p class="cargando">Cargando…</p></div>';
  telPA.mapa = null; const { P, plant } = await personasEscuela(); if (estado.pestana !== 'cv-personal') return;
  const f = cvA.perF || 'todos';
  const matsTxt = x => { const por = {}; x.mats.forEach(({ g, mat }) => (por[mat] ||= []).push(gNomInc(g))); return Object.entries(por).map(([m, gs]) => `${m} (${gs.join(', ')})`).join('; '); };
  const filtros = [['todos', `Todos (${P.length})`], ['tutores', 'Tutores'], ['sintel', `Sin teléfono (${P.filter(x => !x.tel).length})`], ['sinlink', `Sin link (${P.filter(x => !x.link).length})`]];
  const vis = P.filter(x => f === 'tutores' ? x.tutor.length : f === 'sintel' ? !x.tel : f === 'sinlink' ? !x.link : true);
  p.innerHTML = `<div class="tarjeta"><h2>👥 Personal</h2>
    <details class="ayuda-det"><summary>¿Cómo funciona?</summary><p class="ayuda">Una ficha por persona: lo que da y en qué grupos, si es tutor, si tiene su link para reportar y su WhatsApp. Si el nombre viene escrito distinto en dos lugares, aquí sale una sola vez. Cuando un maestro se va, usa «Reemplazar en sus grupos»: su reemplazo toma sus clases y también los reportes generales abiertos.</p></details>
    <div class="fila-btn"><button type="button" class="btn linea chico" id="per-plant">📚 Maestros por grupo</button><button type="button" class="btn linea chico" id="per-links">🔗 Ver y enviar los links</button></div>
    <input type="search" id="per-q" placeholder="Buscar por nombre o asignatura…" style="width:100%;margin:.6rem 0 .3rem">
    <div class="fila-btn" style="margin:0">${filtros.map(([k, t]) => `<button type="button" class="btn ${f === k ? 'oro' : 'linea'} chico" data-perf="${k}">${t}</button>`).join('')}</div></div>
  <div id="per-lista">${vis.map(x => { const i = P.indexOf(x); return `<div class="tarjeta per-ficha" data-n="${esc(normal(x.nombres.join(' ') + ' ' + x.mats.map(m => m.mat).join(' ')))}">
    <div class="per-cab"><b>${esc(x.nom)}</b>${x.tutor.length ? ` <span class="etiqueta" style="background:#E3ECF8;color:#1F3E6E">Tutor(a) de ${x.tutor.map(gNomInc).join(', ')}</span>` : ''}${x.cargo ? ` <span class="etiqueta">${esc(x.cargo)}</span>` : ''}${x.aMano && !x.mats.length && !x.tutor.length ? ' <span class="etiqueta">Agregado a mano</span>' : ''}</div>
    ${x.mats.length ? `<p class="per-mats">${esc(matsTxt(x))}</p>` : ''}
    <div class="per-fila"><label>📱 <input type="tel" inputmode="numeric" maxlength="14" placeholder="WhatsApp a diez dígitos" data-tp="${esc(x.nom)}" data-otros="${esc(x.nombres.filter(n => n !== x.nom).join('|'))}" value="${esc(x.tel)}"></label><i class="tp-ok">${soloDig(x.tel).length === 10 ? '✓' : ''}</i>
      <span class="per-link">${x.link ? '🔗 <span style="color:#2E7D4F">tiene su link</span>' : '🔗 <span style="color:var(--rojo)">sin link</span>'}</span></div>
    <div class="fila-btn" style="margin:.3rem 0 0">${soloDig(x.tel).length === 10 ? `<a class="btn linea chico" href="${waTel(x.tel)}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}${x.mats.length ? `<button type="button" class="btn linea chico" data-per-rem="${i}">🔁 Reemplazar en sus grupos</button>` : ''}</div></div>`; }).join('') || '<p class="vacio">Nadie coincide.</p>'}</div>
  <details class="tarjeta"><summary><b>➕ Agregar a alguien que no está en la lista</b></summary><div class="fila-btn"><input id="tp-nuevo-n" placeholder="Nombre completo" style="flex:1"><input id="tp-nuevo-t" type="tel" inputmode="numeric" placeholder="Diez dígitos" style="width:9rem"></div></details>
  <div class="per-guardar"><span id="tp-msg" class="ayuda" style="margin:0"></span><button type="button" class="btn oro" id="tp-guardar">Guardar teléfonos</button></div>`;
  $('#per-plant').addEventListener('click', () => editarPlantilla());
  $('#per-links').addEventListener('click', () => linksMaestros());
  p.querySelectorAll('[data-perf]').forEach(b => b.addEventListener('click', () => { cvA.perF = b.dataset.perf; tabPersonal(); }));
  $('#per-q').addEventListener('input', e => { const q = normal(e.target.value); p.querySelectorAll('.per-ficha').forEach(x => { x.hidden = q && !x.dataset.n.includes(q); }); });
  const sucio = () => { $('#tp-msg').innerHTML = '<b style="color:#B7791F">Tienes cambios sin guardar.</b>'; };
  p.querySelectorAll('[data-tp]').forEach(inp => inp.addEventListener('input', () => { const d = soloDig(inp.value); inp.closest('.per-fila').querySelector('.tp-ok').textContent = d.length === 10 ? '✓' : d ? '…' : ''; sucio(); }));
  ['#tp-nuevo-n', '#tp-nuevo-t'].forEach(q => $(q).addEventListener('input', sucio));
  p.querySelectorAll('[data-per-rem]').forEach(b => b.addEventListener('click', () => reemplazarMaestro(P[+b.dataset.perRem], plant)));
  $('#tp-guardar').addEventListener('click', async () => {
    // Se parte de lo guardado: así no se pierden los teléfonos de las fichas ocultas por el filtro.
    const nuevo = { ...(telPA.mapa || {}) }, malos = [];
    p.querySelectorAll('[data-tp]').forEach(inp => { const d = soloDig(inp.value), ns = [inp.dataset.tp, ...(inp.dataset.otros ? inp.dataset.otros.split('|') : [])];
      if (d && d.length !== 10) { malos.push(inp.dataset.tp); return; } ns.forEach(x => { if (d) nuevo[normal(x)] = d; else delete nuevo[normal(x)]; }); });
    const nn = $('#tp-nuevo-n').value.trim(), nt = soloDig($('#tp-nuevo-t').value); if (nn && nt) { if (nt.length === 10) nuevo[normal(nn)] = nt; else malos.push(nn); }
    if (malos.length) { $('#tp-msg').innerHTML = `<b style="color:#b3261e">Revisa estos números (deben ser diez dígitos): ${esc(malos.join(', '))}</b>`; return; }
    try { await setDoc(doc(db, 'config', 'personal'), { tel: nuevo, actualizado: serverTimestamp() }); telPA.mapa = nuevo; const nP = new Set(Object.values(nuevo)).size; bitacora('teléfonos del personal actualizados', `${nP} números`); aviso(`Guardado: ${nP} teléfono${nP === 1 ? '' : 's'} del personal.`); if (nn) tabPersonal(); else $('#tp-msg').innerHTML = `<b style="color:#2E7D4F">✓ Guardado: ${nP} teléfono${nP === 1 ? '' : 's'}.</b>`; }
    catch (e) { console.error(e); $('#tp-msg').innerHTML = '<b style="color:#b3261e">No se pudo guardar. Revisa tu conexión.</b>'; }
  });
}
// Cuando un maestro se va: su reemplazo toma sus asignaturas en los grupos que marques (y en los reportes abiertos).
function reemplazarMaestro(x, plant) {
  const docs = [...new Set([...nombresPersonal(), ...Object.values(plant || {}).flat().map(m => m.docente)].filter(n => n && !/sin docente/i.test(n) && !x.nombres.includes(n)))].sort((a, b) => a.localeCompare(b, 'es'));
  abrirModal(`Reemplazar a ${x.nom}`, `<p class="ayuda">Escribe quién se queda con sus clases. Si todavía no hay nadie, escribe «Sin docente asignado».</p>
    <datalist id="rm-docs"><option value="Sin docente asignado">${docs.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="campo"><label for="rm-n">Nuevo maestro(a)</label><input id="rm-n" list="rm-docs" placeholder="Escribe el nombre"></div>
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700">Clases que pasan al nuevo maestro</legend>
      ${x.mats.map(({ g, mat }, i) => `<label class="check"><input type="checkbox" data-rm="${i}" checked> ${esc(mat)} · ${gNomInc(g)}</label>`).join('')}</fieldset>
    ${x.tutor.length ? `<p class="ayuda">La tutoría de ${x.tutor.map(gNomInc).join(', ')} se cambia aparte, en el link del nuevo tutor («Links del personal», «Tutor de»).</p>` : ''}
    <div class="fila-btn"><button type="button" class="btn oro" id="rm-ok">Guardar</button></div>`);
  $('#rm-ok').addEventListener('click', async e => {
    const n = $('#rm-n').value.trim(), sel = x.mats.filter((m, i) => document.querySelector(`[data-rm="${i}"]`).checked);
    if (!n) { aviso('Escribe el nombre del nuevo maestro.', true); return; } if (!sel.length) { aviso('Marca al menos una clase.', true); return; }
    e.target.disabled = true; const copia = JSON.parse(JSON.stringify(plant));
    sel.forEach(({ g, mat }) => (copia[g] || []).forEach(m => { if (m.materia === mat && x.nombres.some(z => z === m.docente || mismaPersona(z, m.docente))) m.docente = n; }));
    const k = await guardarPlantilla(copia); if (k < 0) { e.target.disabled = false; return; }
    cerrarModal(); aviso(`Listo: ${n} quedó en ${sel.length} clase${sel.length === 1 ? '' : 's'}${k ? ` y en ${k} reporte${k === 1 ? '' : 's'} abierto${k === 1 ? '' : 's'}` : ''}.`); tabPersonal();
  });
}
async function avisarTutor(i, alVolver) {
  if (!i) return;
  if (i.avisoTutor && !confirm(`Al tutor ya se le avisó el ${fTab(fLoc(i.avisoTutor))}. ¿Se lo mando otra vez?`)) return;
  await cargarTelPersonal(); abrirWA(TUTORES[grpInc(i)] || '', avisoTutorTxt(i));
  const t = new Date().toISOString();
  const tambien = reportaEsTutor(i) ? { avisoReporta: t } : {};
  try { await updateDoc(refInc(i), { avisoTutor: t, ...tambien }); Object.assign(i, { avisoTutor: t }, tambien); bitacora('aviso al tutor', nomInc(i)); aviso('Quedó registrado el aviso al tutor.'); tutA.ult = 0; } catch (e) { errorInc(e); return; }
  alVolver ? alVolver() : panelDirectivo();
}
async function avisarReporta(i, alVolver) {
  if (!i) return;
  if (i.avisoReporta && !confirm(`A ${i.reporta} ya se le avisó el ${fTab(fLoc(i.avisoReporta))}. ¿Le mando la actualización?`)) return;
  await cargarTelPersonal(); abrirWA(i.reporta || '', avisoReportaTxt(i));
  const t = new Date().toISOString();
  try { await updateDoc(refInc(i), { avisoReporta: t }); i.avisoReporta = t; bitacora('aviso a quien reportó', nomInc(i)); aviso(`Quedó registrado el aviso a ${i.reporta.split(' ')[0]}.`); } catch (e) { errorInc(e); return; }
  alVolver ? alVolver() : panelDirectivo();
}
// Días hábiles (lunes a viernes) después de «a» y hasta «b».
const habilesEntre = (a, b) => { let n = 0, d = a; while (d < b) { d = sumarDias(d, 1); if (![0, 6].includes(fISO(d).getDay())) n++; } return n; };
// Último movimiento del caso: el reporte, una anotación, la cita, un aviso.
const ultMovInc = i => [i.fecha || '', ...anotInc(i).map(a => a.fecha || ''), ...(i.pideSeg || []).map(x => fLoc(x.t))].sort().pop();
const DIAS_SIN_SEG = 5;
const sinSegInc = i => estInc(i) !== 'atendido' && habilesEntre(ultMovInc(i), hoyISO()) > DIAS_SIN_SEG;
const urlLinkPersonal = id => new URL('reportar.html?t=' + id, location.href).href;
// Quién puede dar el seguimiento: el que reportó (si tiene link) y el tutor del grupo.
function responsablesInc(i) {
  const L = (incA.links || []).filter(l => l.activo !== false), out = [];
  const rep = L.find(l => l.id === i.token) || (i.reporta ? L.find(l => mismaPersona(l.maestro, i.reporta) || normal(l.maestro) === normal(i.reporta)) : null);
  const g = grpInc(i), tl = linkTutor(g);
  if (rep && i.cargoReporta !== 'Subdirección') out.push({ nom: titulo(rep.maestro), lk: rep, tutor: !!(tl && tl.id === rep.id), donde: tl && tl.id === rep.id ? '«Mi grupo»' : '«Mis reportes»' });
  if (tl && !out.some(x => x.lk.id === tl.id)) out.push({ nom: titulo(TUTORES[g] || tl.maestro), lk: tl, tutor: true, donde: '«Mi grupo»' });
  return out;
}
function textoPideSeg(i, r) {
  return `Estimado(a) maestro(a) ${r.nom}: ¿cómo va el caso de *${titulo(nomInc(i))}*, de ${gNomInc(grpInc(i))}, del reporte del ${fechaLarga(fISO(i.fecha))}${esConf(i) ? '' : ` (${(i.tipos || []).join(', ') || 'reporte'})`}?

Por favor anote lo que hizo${r.tutor ? ' como tutor(a)' : ''}: en su link, entre a ${r.donde} y toque «Registrar lo que hice» en ese reporte. Queda en el expediente del alumno con su nombre.
${urlLinkPersonal(r.lk.id)}

Gracias.
${estado.config?.subdirector || 'Subdirección'}`;
}
function pedirSeguimiento(i, alVolver = null) {
  const R = responsablesInc(i);
  if (!R.length) { aviso('Ni quien reportó ni el tutor de este grupo tienen link. Créalo en Personal, «Links del personal».', true); return; }
  abrirModal('Pedir seguimiento', `<p>Le llega por WhatsApp un mensaje personal con su link, para que anote qué hizo con <b>${esc(titulo(nomInc(i)))}</b>.</p>
    <div class="fila-btn">${R.map((r, k) => `<button type="button" class="btn ${k ? 'linea' : 'oro'}" data-ps="${k}">📲 A ${esc(r.nom)}${r.tutor ? ' (tutor)' : ' (reportó)'}</button>`).join('')}</div>
    ${(i.pideSeg || []).length ? `<p class="ayuda">Ya se le pidió: ${(i.pideSeg || []).map(x => `${esc(x.a)} el ${fTab(fLoc(x.t))}`).join('; ')}.</p>` : ''}`);
  document.querySelectorAll('[data-ps]').forEach(b => b.addEventListener('click', async () => {
    const r = R[+b.dataset.ps]; await cargarTelPersonal(); abrirWA(r.nom, textoPideSeg(i, r));
    const ps = [...(i.pideSeg || []), { t: new Date().toISOString(), a: r.nom }];
    try { await updateDoc(refInc(i), { pideSeg: ps }); i.pideSeg = ps; } catch (e) { console.warn(e); }
    b.disabled = true; b.textContent = `✓ ${b.textContent.replace('📲 ', '')}`; bitacora('se pidió seguimiento', `${r.nom}: ${nomInc(i)}`);
    if (R.every((x, k) => document.querySelector(`[data-ps="${k}"]`).disabled)) { cerrarModal(); alVolver && alVolver(); }
  }));
}
function botonesInc(i, exp = true) {
  return `${avisosInc(i)}<div class="fila-btn" style="margin-top:.4rem">${i.cita ? '' : `<button type="button" class="btn linea chico" data-inc-nc="${i.id}">Citar a la familia</button>`}<button type="button" class="btn ${estInc(i) === 'atendido' ? 'linea' : 'oro'} chico" data-inc-at="${i.id}">Seguimiento</button><button type="button" class="btn linea chico" data-inc-ed="${i.id}">Editar</button><button type="button" class="btn linea chico btn-borrar" data-inc-del="${i.id}">🗑️ Borrar</button>${estInc(i) !== 'atendido' ? `<button type="button" class="btn linea chico" data-inc-pide="${i.id}">📲 Pedir seguimiento</button>` : ''}<button type="button" class="btn linea chico" data-inc-afec="${i.id}" title="Si hubo un alumno afectado, avisa a su familia (no cuenta como reporte)">👥 Avisar a la familia del afectado</button>${exp ? `<button type="button" class="btn linea chico" data-inc-exp="${esc(claveAl(i))}">Expediente del alumno</button>` : ''}</div>`;
}
// El maestro puede corregir el texto desde su link; aquí se ve que lo corrigió y el texto original.
function cajaEditado(i) {
  const E = i.editado || []; if (!E.length) return '';
  const u = E[E.length - 1], env = [i.avisoFam, i.cita && i.cita.enviado].filter(Boolean).sort()[0];
  const tarde = env && env < u.t;
  return `<details style="margin:.2rem 0 .3rem;font-size:.92rem"><summary style="cursor:pointer;color:${tarde ? '#9A3B00' : '#6A5C4C'}">✏️ Corregido por quien lo reportó el ${fTab(String(u.t).slice(0, 10))}${E.length > 1 ? ` (${E.length} veces)` : ''}${tarde ? ' · <b>después de avisar a la familia: revisa si hay que mandarle la aclaración</b>' : ''} · ver texto original</summary>
    ${E.map((x, k) => `<div style="margin:.3rem 0;padding:.4rem .6rem;background:#F6F1E7;border-radius:8px"><small><b>${k === 0 ? 'Texto original' : `Versión ${k + 1}`}</b> (cambiado el ${fTab(String(x.t).slice(0, 10))}):</small><br>${esc(x.antes || '')}${x.antesHizo ? `<br><small>Lo que se hizo: ${esc(x.antesHizo)}</small>` : ''}</div>`).join('')}</details>`;
}
function filaInc(i, exp = true) {
  const S = anotInc(i), e = estInc(i);
  return `<div class="rep-fila" style="display:block">
    <div style="display:flex;justify-content:space-between;gap:.6rem;flex-wrap:wrap"><span><b>${esc(nomInc(i))}</b> <small>· ${esc(grpInc(i).replace(/^(\d)/, '$1.° '))} · ${fCorta(i.fecha)}</small>${i.revisar ? ' <span class="etiqueta" style="background:#FFF1C9;color:#5A4200">Por revisar</span>' : ''}${esConf(i) ? ' <span class="etiqueta" style="background:#F7D9D9;color:#7A1F1F">🔒 Confidencial</span>' : ''}${i.gravedad === 'grave' ? ' <span class="etiqueta" style="background:#B42318;color:#fff">⚠ Grave</span>' : ''}${i.origen === 'maestro' ? ' <span class="etiqueta" style="background:#E3ECF8;color:#1F3E6E">📲 Del link</span>' : ''}</span>
      <span class="envio ${colEst[e]}"${e === 'seguimiento' ? ' style="background:#E3ECF8;color:#1F3E6E"' : ''}>${estTxt(i)}</span></div>
    <div style="margin:.3rem 0">${chipsTipos(i.tipos)}</div>
    <p style="margin:.2rem 0">${esc(i.hechos || '')}</p>${cajaEditado(i)}
    <small class="ayuda">Reporta: ${esc(i.reporta || '—')}${i.cargoReporta && i.cargoReporta !== 'Docente' ? ` (${esc(i.cargoReporta)})` : ''}${i.capturo ? ' · lo capturó la Subdirección' : ''}${i.asignatura ? ` · ${esc(i.asignatura)}` : ''}${i.hora ? ` · ${hora12(i.hora)}` : ''}${i.origen === 'maestro' && !i.capturo ? ` · ${i.atiende === 'maestro' ? 'Lo atiende el maestro' : i.atiende === 'tutor' ? `Turnado al tutor: ${esc(TUTORES[grpInc(i)] || '—')}` : 'Lo atienden juntos con la Subdirección'}` : ''}</small>
    ${sinSegInc(i) ? `<p style="margin:.3rem 0 0;color:#9A5B00;font-size:.92rem">⏰ Sin movimiento desde el ${fTab(ultMovInc(i))}: nadie ha anotado nada en más de ${DIAS_SIN_SEG} días hábiles.</p>` : ''}
    ${cajaCita(i)}
    ${S.length ? `<ul style="margin:.35rem 0 0;padding-left:1.1rem;font-size:.92rem">${S.map(a => `<li>${esc(anotTxt(a))}${a.docentes === false ? ' <small class="ayuda">(solo Subdirección)</small>' : ''}</li>`).join('')}</ul>` : ''}
    ${botonesInc(i, exp)}</div>`;
}
function tabIncidencias() {
  const p = $('#panel');
  if (!incA.lista) { p.innerHTML = '<div class="tarjeta"><p class="cargando">Cargando incidencias…</p></div>'; cargarIncidencias().then(() => { if (estado.pestana === 'incidencias') tabIncidencias(); }).catch(errorInc); return; }
  const L = incA.lista;
  let vis = L.filter(i => (incA.grupo === 'todos' || grpInc(i) === incA.grupo) && (incA.est === 'todos' || incA.est === estInc(i)));
  const q = normal(incA.q); if (q) vis = vis.filter(i => normal(nomInc(i) + ' ' + (i.hechos || '') + ' ' + (i.reporta || '')).includes(q));
  const porAl = {}; L.filter(i => incA.grupo === 'todos' || grpInc(i) === incA.grupo).forEach(i => { const k = claveAl(i); (porAl[k] ||= { k, nom: nomInc(i), g: grpInc(i), n: 0, pend: 0, ult: '' }); porAl[k].n++; if (estInc(i) !== 'atendido') porAl[k].pend++; if ((i.fecha || '') > porAl[k].ult) porAl[k].ult = i.fecha; });
  const top = Object.values(porAl).sort((a, b) => b.n - a.n || b.pend - a.pend || b.ult.localeCompare(a.ult)).slice(0, 10);
  const pend = L.filter(i => estInc(i) === 'pendiente').length, segN = L.filter(i => estInc(i) === 'seguimiento').length;
  p.innerHTML = `
  <div class="tarjeta"><h2>Reportes</h2>
    <div class="resumen"><div><b>${L.length}</b>reportes</div><div><b>${pend}</b>pendientes</div><div><b>${segN}</b>en seguimiento</div><div><b>${L.length - pend - segN}</b>atendidos</div><div><b>${Object.keys(porAl).length}</b>alumnos</div></div>
    <div class="fila-btn"><button type="button" class="btn oro" id="inc-nueva">Registrar incidencia</button><button type="button" class="btn linea" id="inc-semana">Hoja semanal por grupo</button><button type="button" class="btn linea" id="inc-conc">Concentrado para docentes</button></div></div>
  <div class="grupos" role="group" aria-label="Grupos"><button type="button" class="grupo" data-ig="todos" aria-pressed="${incA.grupo === 'todos'}"><b>Todos</b><span>${L.length}</span></button>
    ${LISTA_GRUPOS.map(x => `<button type="button" class="grupo g${x.grado}" data-ig="${x.id}" aria-pressed="${incA.grupo === x.id}"><b>${x.grado}.° ${x.grupo}</b><span>${(n => `${n} reporte${n === 1 ? '' : 's'}`)(L.filter(i => grpInc(i) === x.id).length)}</span></button>`).join('')}</div>
  <div class="tarjeta"><h2>Los más reportados${incA.grupo === 'todos' ? '' : ` · ${incA.grupo[0]}.° ${incA.grupo.slice(1)}`}</h2>
    ${top.length ? `<ol style="margin:0;padding-left:1.3rem;line-height:1.7">${top.map(t => `<li><button type="button" class="enlace" data-inc-exp="${esc(t.k)}" style="background:none;border:0;padding:0;font:inherit;color:inherit;text-decoration:underline;cursor:pointer"><b>${esc(t.nom)}</b></button> <small>· ${esc(t.g.replace(/^(\d)/, '$1.° '))} · ${t.n} reporte${t.n === 1 ? '' : 's'}${t.pend ? ` · <b style="color:var(--rojo)">${t.pend} sin cerrar</b>` : ''} · último: ${fCorta(t.ult)}${t.n >= 5 ? ' · <b style="color:var(--rojo)">quinto reporte o más: acta y canalización</b>' : t.n >= 3 ? ' · <b style="color:#8A5A00">tercer reporte: cita con la familia</b>' : ''}</small></li>`).join('')}</ol>` : '<p class="vacio">Sin reportes todavía.</p>'}</div>
  <div class="barra-acciones"><input id="inc-q" class="buscar" type="search" placeholder="Buscar alumno, maestro o hecho" value="${esc(incA.q)}">
    <select id="inc-est"><option value="todos">Todos</option>${Object.entries(ESTADOS_INC).map(([k, v]) => `<option value="${k}" ${incA.est === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
  <div class="tarjeta">${vis.length ? vis.map(filaInc).join('') : '<p class="vacio">No hay reportes con este filtro.</p>'}</div>`;
  p.querySelectorAll('[data-ig]').forEach(b => b.addEventListener('click', () => { incA.grupo = b.dataset.ig; tabIncidencias(); }));
  $('#inc-est').addEventListener('change', e => { incA.est = e.target.value; tabIncidencias(); });
  $('#inc-q').addEventListener('change', e => { incA.q = e.target.value; tabIncidencias(); });
  $('#inc-nueva').addEventListener('click', () => formIncidencia());
  $('#inc-semana').addEventListener('click', hojaSemanalInc);
  $('#inc-conc').addEventListener('click', concentradoInc);
  ligarBotonesInc(p);
}
function ligarBotonesInc(cont, alVolver = null) {
  const L = incA.lista || [];
  cont.querySelectorAll('[data-inc-at]').forEach(b => b.addEventListener('click', () => formAtencion(L.find(i => i.id === b.dataset.incAt), alVolver)));
  cont.querySelectorAll('[data-inc-ed]').forEach(b => b.addEventListener('click', () => formIncidencia(L.find(i => i.id === b.dataset.incEd), alVolver)));
  cont.querySelectorAll('[data-inc-del]').forEach(b => b.addEventListener('click', () => borrarInc(L.find(i => i.id === b.dataset.incDel), alVolver)));
  cont.querySelectorAll('[data-inc-omit]').forEach(b => b.addEventListener('click', async () => {
    const [id, k] = b.dataset.incOmit.split('|'), i = L.find(z => z.id === id); if (!i) return;
    const om = { ...(i.omitir || {}), [k]: new Date().toISOString() };
    try { await updateDoc(refInc(i), { omitir: om }); i.omitir = om; bitacora(`aviso ${k === 'tutor' ? 'al tutor' : 'a quien reportó'}: no hizo falta`, nomInc(i)); alVolver ? alVolver() : panelDirectivo(); }
    catch (e) { console.error(e); aviso('No se pudo guardar. Revisa tu conexión.', true); }
  }));
  cont.querySelectorAll('[data-inc-pide]').forEach(b => b.addEventListener('click', () => pedirSeguimiento(L.find(i => i.id === b.dataset.incPide), alVolver)));
  cont.querySelectorAll('[data-inc-afec]').forEach(b => b.addEventListener('click', () => formAviso(null, alVolver, '', L.find(i => i.id === b.dataset.incAfec))));
  cont.querySelectorAll('[data-inc-exp]').forEach(b => b.addEventListener('click', () => expedienteInc(b.dataset.incExp)));
  cont.querySelectorAll('[data-inc-cit]').forEach(b => b.addEventListener('click', () => enviarCitatorio(L.find(i => i.id === b.dataset.incCit), alVolver)));
  cont.querySelectorAll('[data-inc-res]').forEach(b => b.addEventListener('click', () => formCita(L.find(i => i.id === b.dataset.incRes), alVolver, true)));
  cont.querySelectorAll('[data-inc-min]').forEach(b => b.addEventListener('click', () => opcionesMinuta(L.find(i => i.id === b.dataset.incMin), alVolver)));
  cont.querySelectorAll('[data-inc-fam]').forEach(b => b.addEventListener('click', () => { const i = L.find(z => z.id === b.dataset.incFam); if (avisadoInc(i) && !confirm('A la familia ya se le avisó. ¿Se lo mando otra vez?')) return; enviarAFamilia([i], alVolver); }));
  cont.querySelectorAll('[data-inc-tut]').forEach(b => b.addEventListener('click', () => avisarTutor(L.find(i => i.id === b.dataset.incTut), alVolver)));
  cont.querySelectorAll('[data-inc-rep]').forEach(b => b.addEventListener('click', () => avisarReporta(L.find(i => i.id === b.dataset.incRep), alVolver)));
  cont.querySelectorAll('[data-inc-nc]').forEach(b => b.addEventListener('click', () => formCita(L.find(i => i.id === b.dataset.incNc), alVolver, false)));
}
// Después de guardar: recarga la lista y vuelve a donde estaba (la pestaña o el expediente abierto).
async function trasGuardarInc(alVolver) {
  incA.lista = null; tutA.ult = 0;
  if (!alVolver) { if (esCV(estado.pestana)) { try { await cargarIncidencias(); } catch (e) { errorInc(e); return; } panelDirectivo(); } return; }
  try { await cargarIncidencias(); } catch (e) { errorInc(e); return; }
  if (esCV(estado.pestana)) panelDirectivo();
  alVolver();
}
function selectorAlumno(pref, curp) {
  const act = estado.alumnos.filter(a => a.estado === 'activo').sort((a, b) => a.grado - b.grado || a.grupo.localeCompare(b.grupo) || ordenAlumno(a, b));
  return `<select id="${pref}-al"><option value="">— Sin ligar a la lista —</option>${LISTA_GRUPOS.map(g => `<optgroup label="${g.grado}.° ${g.grupo}">${act.filter(a => a.grado === g.grado && a.grupo === g.grupo).map(a => `<option value="${a.curp}" ${a.curp === curp ? 'selected' : ''}>${esc(nombreCompleto(a))}</option>`).join('')}</optgroup>`).join('')}</select>`;
}
function formIncidencia(i, alVolver = null, curpPre = '') {
  const x = i || { fecha: hoyISO(), tipos: [], estado: 'pendiente', seg: [], curp: curpPre || undefined };
  abrirModal(i ? 'Editar incidencia' : 'Registrar incidencia', `
    <div class="campo"><label for="fi-al">Alumno</label>${selectorAlumno('fi', x.curp)}</div>
    ${!x.curp && x.alumno ? `<p class="ayuda">En el papel dice: <b>${esc(x.alumno)}</b> (${esc(String(x.grado || ''))}.° ${esc(x.grupo || '')}). Elígelo de la lista para ligarlo.</p>` : ''}
    <div class="rp-nums"><div class="campo"><label for="fi-fecha">Fecha</label><input id="fi-fecha" type="date" value="${x.fecha || hoyISO()}"></div>
      <div class="campo"><label for="fi-asig">Asignatura o taller</label><input id="fi-asig" value="${esc(x.asignatura || '')}"></div></div>
    <div class="rp-nums"><div class="campo"><label for="fi-cargo">Quién reporta: cargo</label><select id="fi-cargo">${CARGOS_PERS.map(c => `<option ${(x.cargoReporta || (x.reporta ? 'Docente' : 'Subdirección')) === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="campo"><label for="fi-rep">Nombre</label><input id="fi-rep" list="fi-reps" value="${esc(x.reporta || '')}" placeholder="Nombre de quien vio lo que pasó"><datalist id="fi-reps">${nombresPersonal().map(n => `<option>${esc(n)}</option>`).join('')}</datalist></div></div>
    <label class="check"><input type="checkbox" id="fi-inf" ${x.capturo ? 'checked' : ''}> Me lo informó de palabra y lo capturo yo (Subdirección)</label>
    <div class="campo"><label for="fi-hechos">Lo que pasó</label><textarea id="fi-hechos" rows="4">${esc(x.hechos || '')}</textarea></div>
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700">Tipo de falta</legend>${TIPOS_INC.map(t => `<label class="check"><input type="checkbox" data-ti="${esc(t)}" ${(x.tipos || []).includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</fieldset>
    <label class="check"><input type="checkbox" id="fi-conf" ${i && esConf(x) ? 'checked' : ''}> 🔒 <b>Confidencial</b>: en lo que se comparte con los maestros sale el nombre del alumno, pero no lo que pasó (autolesiones, acoso, temas de salud o familiares).</label>
    <p id="fi-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="fi-guardar">Guardar</button>${i ? '<button type="button" class="btn linea" id="fi-borrar">Eliminar</button>' : ''}</div>`);
  $('#fi-guardar').addEventListener('click', async e => {
    const curp = $('#fi-al').value, a = estado.alumnos.find(z => z.curp === curp);
    const d = { ...x, curp: curp || null, fecha: $('#fi-fecha').value, asignatura: $('#fi-asig').value.trim(), reporta: $('#fi-rep').value.trim() || ($('#fi-cargo').value === 'Subdirección' ? (estado.config?.subdirector || 'Subdirección') : ''), cargoReporta: $('#fi-cargo').value, capturo: $('#fi-inf').checked ? 'Subdirección' : '', hechos: $('#fi-hechos').value.trim(),
      tipos: [...$('#modal-cuerpo').querySelectorAll('[data-ti]:checked')].map(c => c.dataset.ti), confidencial: $('#fi-conf').checked, revisar: curp ? false : !!x.revisar };
    if (a) { d.alumno = nombreCompleto(a); d.grado = a.grado; d.grupo = a.grupo; }
    if (!d.alumno || !d.fecha || !d.hechos) { $('#fi-err').textContent = 'Falta el alumno, la fecha o lo que pasó.'; return; }
    delete d.id; e.target.disabled = true;
    try { delete d._ruta; if (i) await setDoc(refInc(i), d); else { d.creadoISO = new Date().toISOString();
        const lk = d.capturo && d.reporta ? (incA.links || []).find(l => normal(l.maestro) === normal(d.reporta)) : null;
        if (lk) { await addDoc(collection(db, 'buzon', lk.id, 'inc'), { ...d, origen: 'maestro', token: lk.id, atiende: 'subdireccion', estado: d.estado || 'pendiente', seg: d.seg || [] }); }
        else { d.origen = 'manual'; await addDoc(collection(db, 'incidencias'), d); } }
      bitacora(i ? 'incidencia editada' : 'incidencia registrada', d.alumno); cerrarModal(); await trasGuardarInc(alVolver); aviso('Guardado.'); }
    catch (er) { e.target.disabled = false; cerrarModal(); errorInc(er); }
  });
  $('#fi-borrar')?.addEventListener('click', () => borrarInc(i, alVolver));
}
// Borrar un reporte, con doble confirmación: 1) «Sí, quiero borrarlo»; 2) escribir BORRAR. No se puede deshacer.
function borrarInc(i, alVolver = null) {
  if (!i) return;
  const resumen = `<div class="tarjeta" style="margin:.4rem 0"><b>${esc(titulo(nomInc(i)))}</b> · ${esc(grpInc(i).replace(/^(\d)/, '$1.° '))} · ${fCorta(i.fecha)}<br><small>${esc((i.tipos || []).join(', '))}${i.reporta ? ` · Reportó: ${esc(i.reporta)}` : ''}</small>${esConf(i) ? '' : `<br><small>${esc((i.hechos || '').slice(0, 220))}${(i.hechos || '').length > 220 ? '…' : ''}</small>`}</div>`;
  const extra = [segBase(i).length ? `${segBase(i).length} anotación${segBase(i).length === 1 ? '' : 'es'} de seguimiento` : '', i.cita ? 'la cita con la familia' : '', i.cita?.minuta ? 'la minuta de acuerdos' : ''].filter(Boolean);
  abrirModal('🗑️ Borrar reporte', `${resumen}
    <p><b>Primera confirmación.</b> ¿Seguro que quieres borrar este reporte?${extra.length ? ` También se borra ${extra.join(', ')}.` : ''}</p>
    <p class="ayuda">Úsalo para reportes duplicados, de otro alumno o hechos por error. Si el caso ya se resolvió, mejor márcalo como «Atendido» en Seguimiento: así queda en el expediente.</p>
    <div class="fila-btn"><button type="button" class="btn linea" id="bd-no">No, regresar</button><button type="button" class="btn rojo" id="bd-1">Sí, quiero borrarlo</button></div>
    <div id="bd-paso2" hidden><p style="margin-top:.8rem"><b>Segunda confirmación.</b> Escribe <b>BORRAR</b> para confirmar. Esto no se puede deshacer.</p>
      <div class="campo"><input id="bd-txt" autocomplete="off" autocapitalize="characters" placeholder="BORRAR"></div>
      <p id="bd-err" class="error" role="alert"></p>
      <div class="fila-btn"><button type="button" class="btn rojo" id="bd-2" disabled>Borrar definitivamente</button></div></div>`);
  $('#bd-no').addEventListener('click', cerrarModal);
  $('#bd-1').addEventListener('click', e => { e.target.disabled = true; $('#bd-paso2').hidden = false; $('#bd-txt').focus(); });
  $('#bd-txt').addEventListener('input', e => { $('#bd-2').disabled = normal(e.target.value.trim()) !== 'borrar'; });
  $('#bd-2').addEventListener('click', async e => {
    if (normal($('#bd-txt').value.trim()) !== 'borrar') return;
    e.target.disabled = true; e.target.textContent = 'Borrando…';
    try { await deleteDoc(refInc(i)); bitacora('reporte borrado', `${nomInc(i)} · ${i.fecha || ''} · ${(i.tipos || []).join(', ')}`); cerrarModal(); await trasGuardarInc(alVolver); aviso('Reporte borrado.'); }
    catch (er) { console.error(er); if (er.code === 'permission-denied') { cerrarModal(); errorInc(er); return; } e.target.disabled = false; e.target.textContent = 'Borrar definitivamente'; $('#bd-err').textContent = 'No se pudo borrar. Revisa tu conexión y vuelve a intentarlo.'; }
  });
}
function formAtencion(i, alVolver = null) {
  const g = grpInc(i), S = segBase(i).map(a => ({ ...a }));
  const pintar = () => {
    $('#modal-cuerpo').innerHTML = `<p><b>${esc(nomInc(i))}</b> · ${fCorta(i.fecha)}${esConf(i) ? ' · 🔒 confidencial' : ''}<br><small>${esc(i.hechos || '')}</small></p>
    <h3 style="margin:.6rem 0 .3rem">Historial de seguimiento</h3>
    ${S.length ? S.map((a, k) => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;align-items:flex-start"><span>${esc(anotTxt(a))}${a.docentes === false ? ' <small class="ayuda">(solo Subdirección)</small>' : ''}${a.firmas?.length ? ` <button type="button" class="btn-texto" data-vfir="${k}" style="color:var(--corteza)">ver firma</button><span class="firmas-fila" id="vfir-${k}" hidden>${verFirmasHtml(i.curp, a.firmas)}</span>` : ''}</span><button type="button" class="btn linea chico" data-sx="${k}" aria-label="Quitar anotación">Quitar</button></div>`).join('') : '<p class="ayuda">Todavía no hay anotaciones.</p>'}
    <h3 style="margin:.9rem 0 .3rem">Agregar anotación</h3>
    <div class="rp-nums"><div class="campo"><label for="fa-fecha">Fecha</label><input id="fa-fecha" type="date" value="${hoyISO()}"></div>
      <div class="campo"><label for="fa-quien">Quién atendió</label><input id="fa-quien" value="${esc(S.length ? S[S.length - 1].quien : '')}" placeholder="Por ejemplo: Director, subdirector y tutora"></div></div>
    <div class="campo"><label for="fa-acc">Qué se hizo o qué se acordó</label><textarea id="fa-acc" rows="3" placeholder="Por ejemplo: vino la mamá; acuerdo: revisará la libreta todos los días y regresa en dos semanas."></textarea></div>
    <div class="campo"><label for="fa-ent">Familiar enterado (nombre)</label><input id="fa-ent" placeholder="Por ejemplo: Sra. Leydi Cu Sánchez (mamá)"></div>
    ${padFirma('fa-ff', 'Firma del familiar enterado (opcional)', 'Si el familiar está contigo, que firme con el dedo. Queda en el expediente como constancia de que se enteró.')}
    <label class="check"><input type="checkbox" id="fa-doc" ${esConf(i) ? 'disabled' : 'checked'}> Que los maestros vean esta anotación en el concentrado${esConf(i) ? ' <span class="ayuda">(no aplica: el reporte es confidencial)</span>' : ''}</label>
    <div class="campo"><label for="fa-est">¿Cómo queda el reporte?</label><select id="fa-est">${Object.entries(ESTADOS_INC).map(([k, v]) => `<option value="${k}" ${estInc(i) === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <p class="ayuda">«En seguimiento»: ya se atendió, pero falta algo (una cita, revisar un acuerdo). «Atendido»: el caso queda cerrado.</p></div>
    ${i.cita && !i.cita.resultado ? `<label class="check" style="background:#F1F5FB;padding:.45rem .6rem;border-radius:10px"><input type="checkbox" id="fa-cita" ${estInc(i) === 'atendido' ? 'checked' : ''}> La familia ya vino: dar por atendida la cita del ${fCorta(i.cita.fecha)}${i.cita.fecha > hoyISO() ? ' (se adelantó)' : ''}</label>` : ''}
    <p id="fa-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="fa-ok">Guardar</button></div>`;
    document.querySelectorAll('[data-sx]').forEach(b => b.addEventListener('click', () => { if (confirm('¿Quitar esta anotación?')) { S.splice(+b.dataset.sx, 1); pintar(); } }));
    document.querySelectorAll('[data-vfir]').forEach(b => b.addEventListener('click', async () => { const k = +b.dataset.vfir, z = $(`#vfir-${k}`);
      if (z.hidden && !contA.mapa) { try { await cargarContactos(); } catch (er) { console.warn(er); } }
      z.innerHTML = verFirmasHtml(i.curp, S[k].firmas) || '<small class="ayuda">No se encontró la imagen de la firma.</small>'; z.hidden = !z.hidden; b.textContent = z.hidden ? 'ver firma' : 'ocultar firma'; }));
    activarFirmas($('#modal-cuerpo'));
    $('#fa-est').addEventListener('change', e => { if ($('#fa-cita') && e.target.value === 'atendido') $('#fa-cita').checked = true; });
    $('#fa-ok').addEventListener('click', async e => {
      const que = $('#fa-acc').value.trim(), ent = $('#fa-ent').value.trim(), est = $('#fa-est').value;
      const nueva = que || ent ? { fecha: $('#fa-fecha').value || hoyISO(), quien: $('#fa-quien').value.trim(), que, enterado: ent, docentes: !esConf(i) && $('#fa-doc').checked, autor: estado.config?.subdirector || 'Subdirección', rol: estado.config?.subdirector ? 'Subdirección' : '' } : null;
      const pngFam = leerFirma('fa-ff');
      if (pngFam && !ent) { $('#fa-err').textContent = 'Escribe el nombre del familiar que firmó.'; return; }
      const seg = nueva ? [...S, nueva] : S;
      if (est !== 'pendiente' && !seg.length) { $('#fa-err').textContent = 'Escribe qué se hizo antes de marcarlo como atendido o en seguimiento.'; return; }
      const ult = seg[seg.length - 1] || {};
      // Si la familia ya vino (aunque la cita fuera otro día), la cita queda como «asistió» con los mismos acuerdos.
      const extra = {};
      if ($('#fa-cita')?.checked) { const c = i.cita, f = ult.fecha || hoyISO(), ac = [ult.que, ult.enterado ? `Enterado: ${ult.enterado}` : ''].filter(Boolean).join('. ');
        extra.cita = { ...c, resultado: 'asistio', acuerdos: ac, hist: [...(c.hist || []), { fecha: f, resultado: 'asistio', acuerdos: ac, cita: c.fecha }] }; }
      const err = $('#fa-err'); err.textContent = ''; e.target.disabled = true; e.target.textContent = 'Guardando…';
      try {
        // Si no hay internet, Firebase se queda esperando: a los 20 segundos se avisa en lugar de dejar el botón trabado.
        if (pngFam && nueva) nueva.firmas = await Promise.race([guardarFirmas(i.curp, [{ png: pngFam, quien: ent, rol: 'Familiar' }], i.id), new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('tardó'), { code: 'tardo' })), 20000))]);
        await Promise.race([updateDoc(refInc(i), { estado: est, seg, atendidoPor: ult.quien || '', fechaAtencion: ult.fecha || '', acciones: seg.map(a => a.que).filter(Boolean).join(' / '), enterado: seg.map(a => a.enterado).filter(Boolean).join(' / '), ...extra }),
          new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('tardó'), { code: 'tardo' })), 20000))]);
        bitacora('seguimiento de incidencia', `${nomInc(i)}: ${ESTADOS_INC[est]}`); cerrarModal(); await trasGuardarInc(alVolver); aviso('Seguimiento guardado.');
      } catch (er) {
        console.error(er);
        if (er.code === 'permission-denied') { cerrarModal(); errorInc(er); return; }
        e.target.disabled = false; e.target.textContent = 'Guardar';
        err.textContent = er.code === 'tardo' ? 'No se pudo confirmar el guardado: parece que no hay internet. Revisa la conexión y vuelve a tocar «Guardar».' : `No se pudo guardar (${er.code || er.message}). Vuelve a intentarlo; si sigue, mándame una captura.`;
      }
    });
  };
  abrirModal('Seguimiento', '<div></div>'); pintar();
}
// Liga el nombre escrito en el papel con la lista de alumnos (mismo grupo primero).
function ligarAlumno(nombre, grado, grupo) {
  const tok = s => normal(s).replace(/[^a-zñ ]/g, ' ').split(/\s+/).filter(w => w.length > 1);
  const t = tok(nombre); if (!t.length) return { a: null, p: 0 };
  const cand = estado.alumnos.filter(a => a.estado === 'activo');
  const punt = a => { const n = tok(nombreCompleto(a)); let s = 0; t.forEach(w => { if (n.includes(w)) s += 1; else if (n.some(m => m.startsWith(w.slice(0, 4)) || w.startsWith(m.slice(0, 4)))) s += .6; }); return s / Math.max(t.length, 2) + (a.grado === +grado && a.grupo === String(grupo || '').toUpperCase() ? .35 : 0); };
  let best = null, bp = 0; cand.forEach(a => { const s = punt(a); if (s > bp) { bp = s; best = a; } });
  return { a: bp >= .75 ? best : null, p: bp };
}
async function importarIncidencias(f) {
  let datos; try { datos = JSON.parse(await f.text()); } catch { aviso('El archivo no es válido.', true); return; }
  const filas = (Array.isArray(datos) ? datos : datos.incidencias || []).filter(x => x && x.hechos);
  if (!filas.length) { aviso('El archivo no trae reportes.', true); return; }
  filas.forEach(x => { const r = ligarAlumno(x.alumno, x.grado, x.grupo); x._a = r.a; });
  abrirModal(`Importar ${filas.length} reportes`, `<p class="ayuda">Revisa que cada reporte quede con el alumno correcto. Los que no se pudieron ligar con la lista quedan «por revisar».</p>
    ${filas.map((x, k) => `<div class="rep-fila" style="display:block"><small>${fCorta(x.fecha)} · en el papel: <b>${esc(x.alumno)}</b> (${esc(String(x.grado || ''))}.° ${esc(x.grupo || '')})${x.revisar ? ' · <span style="color:#5A4200">por revisar: ' + esc(x.nota || 'letra difícil') + '</span>' : ''}</small>
      <div class="campo" style="margin:.3rem 0">${selectorAlumno('imp' + k, x._a ? x._a.curp : '').replace(`id="imp${k}-al"`, `id="imp${k}-al" data-imp="${k}"`)}</div><small>${esc((x.hechos || '').slice(0, 140))}</small></div>`).join('')}
    <p id="imp-err" class="error" role="alert"></p><div class="fila-btn"><button type="button" class="btn oro" id="imp-ok">Guardar los ${filas.length} reportes</button></div>`);
  $('#imp-ok').addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Guardando…';
    try {
      const yaHay = new Set((incA.lista || []).map(i => i.huella).filter(Boolean));
      let n = 0, rep = 0; const lote = writeBatch(db);
      filas.forEach((x, k) => {
        const curp = $(`[data-imp="${k}"]`).value, a = estado.alumnos.find(z => z.curp === curp);
        const huella = normal(`${x.fecha}|${x.alumno}|${(x.hechos || '').slice(0, 40)}`);
        if (yaHay.has(huella)) { rep++; return; }
        lote.set(doc(collection(db, 'incidencias')), { fecha: x.fecha || hoyISO(), curp: curp || null, alumno: a ? nombreCompleto(a) : x.alumno, grado: a ? a.grado : +x.grado || null, grupo: a ? a.grupo : String(x.grupo || '').toUpperCase(),
          asignatura: x.asignatura || '', reporta: x.reporta || '', hechos: x.hechos, tipos: (x.tipos || []).filter(t => TIPOS_INC.includes(t)), estado: x.estado === 'atendido' ? 'atendido' : 'pendiente',
          atendidoPor: x.atendidoPor || '', fechaAtencion: x.fechaAtencion || '', acciones: x.acciones || '', enterado: x.enterado || '', seg: anotInc(x), revisar: !curp || !!x.revisar, nota: x.nota || '', ...(typeof x.confidencial === 'boolean' ? { confidencial: x.confidencial } : {}), origen: 'foto', huella, creadoISO: new Date().toISOString() });
        n++;
      });
      await lote.commit(); bitacora('incidencias importadas', `${n} reportes`); cerrarModal(); incA.lista = null; tabIncidencias();
      aviso(`Listo: ${n} reportes guardados${rep ? `; ${rep} ya estaban y no se duplicaron` : ''}.`);
    } catch (er) { cerrarModal(); errorInc(er); }
  });
}
/* ---------- Expediente del alumno: una página con lo pendiente, lo atendido y su historial ---------- */
function irAlumno(k) {
  if (estado.pestana !== 'cv-alumno') cvA.volverA = estado.pestana;
  if (estado.pestana === 'reportes') soltarReporte();
  cvA.alumno = k; estado.pestana = 'cv-alumno'; cerrarModal(); panelDirectivo(); scrollTo(0, 0);
}
const expedienteInc = k => irAlumno(k);
// Alumnos que se pueden buscar: los activos de la lista y los de incidencias sin ligar.
function alumnosBuscables() {
  const out = new Map();
  estado.alumnos.filter(a => a.estado === 'activo').forEach(a => out.set(a.curp, { k: a.curp, nom: nombreCompleto(a), g: `${a.grado}${a.grupo}` }));
  (incA.lista || []).forEach(i => { const k = claveAl(i); if (!out.has(k)) out.set(k, { k, nom: nomInc(i), g: grpInc(i) }); });
  return [...out.values()];
}
function buscarAlumnos(q, max = 8) {
  const n = normal(q).split(/\s+/).filter(Boolean); if (!n.length) return [];
  const cuenta = {}; (incA.lista || []).forEach(i => { const k = claveAl(i); cuenta[k] = (cuenta[k] || 0) + 1; });
  return alumnosBuscables().filter(x => n.every(w => normal(x.nom).includes(w))).map(x => ({ ...x, n: cuenta[x.k] || 0 })).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom, 'es')).slice(0, max);
}
const filaBusq = x => `<button type="button" class="busq-fila" data-ir-al="${esc(x.k)}"><b>${esc(titulo(x.nom))}</b><span>${gNomInc(x.g)}${x.n ? ` · ${x.n} incidencia${x.n === 1 ? '' : 's'}` : ''}</span></button>`;
function tabAlumno() {
  if (!cvCargar('cv-alumno')) return;
  if (!repA.lista) { cargarReportes().then(() => { if (estado.pestana === 'cv-alumno') tabAlumno(); }).catch(() => { repA.lista = []; }); }
  const p = $('#panel'), k = cvA.alumno;
  if (!k) {
    const cuenta = {}; (incA.lista || []).forEach(i => { const c = claveAl(i); (cuenta[c] ||= { k: c, nom: nomInc(i), g: grpInc(i), n: 0, p: 0 }); cuenta[c].n++; if (estInc(i) !== 'atendido') cuenta[c].p++; });
    const top = Object.values(cuenta).sort((a, b) => b.p - a.p || b.n - a.n).slice(0, 15);
    p.innerHTML = `<div class="tarjeta"><h2>Expediente del alumno</h2><p class="ayuda">Escribe el nombre o un apellido. También puedes buscar desde cualquier pantalla con el buscador de arriba.</p>
      <input type="search" id="al-q" placeholder="Nombre o apellido del alumno" style="width:100%" autocomplete="off"><div id="al-res" class="busq-lista"></div></div>
      ${top.length ? `<div class="tarjeta"><h3 style="margin:0 0 .4rem">Alumnos con más asuntos sin cerrar</h3><div class="busq-lista">${top.map(x => `<button type="button" class="busq-fila" data-ir-al="${esc(x.k)}"><b>${esc(titulo(x.nom))}</b><span>${gNomInc(x.g)} · ${x.n} incidencia${x.n === 1 ? '' : 's'}${x.p ? ` · <b style="color:var(--rojo)">${x.p} sin cerrar</b>` : ' · todo atendido'}</span></button>`).join('')}</div></div>` : ''}`;
    const pintar = () => { const r = buscarAlumnos($('#al-q').value, 12); $('#al-res').innerHTML = r.map(filaBusq).join('') || ($('#al-q').value.trim().length > 1 ? '<p class="ayuda">Ningún alumno coincide.</p>' : ''); ligarIrAl($('#al-res')); };
    $('#al-q').addEventListener('input', pintar); ligarIrAl(p); $('#al-q').focus(); return;
  }
  const a = estado.alumnos.find(x => x.curp === k) || null;
  const L = (incA.lista || []).filter(i => claveAl(i) === k).sort((x, y) => (y.fecha || '').localeCompare(x.fecha || ''));
  const i0 = L[0], nom = a ? nombreCompleto(a) : i0 ? nomInc(i0) : 'Alumno', g = a ? `${a.grado}${a.grupo}` : i0 ? grpInc(i0) : '';
  const curp = a?.curp || i0?.curp || '', c = curp ? contA.mapa?.[curp] : null;
  const pend = L.filter(i => estInc(i) !== 'atendido'), aten = L.filter(i => !pend.includes(i));
  const R = (repA.lista || []).filter(r => r.alumno?.curp === curp || (normal(r.alumno?.nombre) === normal(nom) && `${r.alumno.grado}${r.alumno.grupo}` === g));
  const Rab = R.filter(r => r.estado === 'abierto'), hoy = hoyISO();
  const citas = L.filter(i => i.cita && !i.cita.resultado);
  const msgs = (c?.msgs || []).slice().sort((x, y) => (y.t || '').localeCompare(x.t || ''));
  let lec = null; try { if (a) { const st = statsAlumno(a, semanasDe({ tipo: 'rango', desde: INICIO_CICLO, hasta: hoy })); if (st.cal.length) lec = st; } } catch { /* sin datos de lectura */ }
  const porTipo = {}; L.forEach(i => (esConf(i) ? ['Confidencial'] : i.tipos || ['Otro']).forEach(t => porTipo[t] = (porTipo[t] || 0) + 1));
  const resp = (c?.resp || []).slice().sort((x, y) => (y.fecha || '').localeCompare(x.fecha || ''));
  const fam = respuestaFamilia(L, msgs, resp);
  const AV = avisosDeAl(k);
  const SA = (incA.salud || []).filter(x => curp ? x.curp === curp : nomInc(x) === nom).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  // Historial: todo lo que pasó con el alumno, lo más reciente primero.
  const hist = [
    ...L.map(i => ({ f: i.fecha, ic: '📋', t: `Incidencia: ${esConf(i) ? 'asunto confidencial' : (i.tipos || []).join(', ') || 'reporte'}`, d: `Reporta ${i.reporta || '—'}${i.asignatura ? `, ${i.asignatura}` : ''} · ${estTxt(i)}`, inc: i.id })),
    ...L.filter(i => i.cita).map(i => ({ f: i.cita.fecha, ic: '📅', t: `Cita con la familia, ${hora12(i.cita.hora)}`, d: i.cita.resultado ? `La familia ${RES_CITA[i.cita.resultado] || i.cita.resultado}` : i.cita.enviado ? 'Citatorio enviado' : 'Citatorio por enviar', inc: i.id })),
    ...L.flatMap(i => segBase(i).filter(x => x.autor && x.que && !(x.familia && resp.length)).map(x => ({ f: x.fecha, ic: '✍️', t: `${x.autor}${x.rol ? `, ${x.rol}` : ''}`, d: x.que, inc: i.id }))),
    ...resp.map(r => ({ f: r.fecha, ic: '📩', t: `Respuesta de la familia: ${(TIPOS_RESP.find(x => x[0] === r.tipo) || [, 'otra respuesta'])[1].toLowerCase()}`, d: `«${r.texto}»${Array.isArray(r.inc) && r.inc.length > 1 ? ` (sobre ${r.inc.length} reportes)` : ''}`, inc: (Array.isArray(r.inc) ? r.inc[0] : r.inc) || null })),
    ...(incA.cumpl || []).filter(x => curp && x.curp === curp).map(x => ({ f: x.fecha, ic: (x.faltas || []).includes('uniforme') ? '👕' : '⚡', t: x.asignatura === 'Revisión de uniforme' ? 'Revisión de uniforme' : `Tareas y material · ${x.asignatura || ''}`, d: `${(x.faltas || []).map(f => FALTAS_TX[f] || f).join(', ')}${x.nota ? ` (${x.nota})` : ''}${x.avisoFam ? ' · se avisó a la familia' : ''}` })),
    ...SA.map(x => ({ f: x.fecha, ic: '🩺', t: 'Acta de entrega por salud', d: `${(x.sintomas || []).join(', ')}${x.que ? ` · ${x.que}` : ''} · Se entregó a ${x.entrega || 'la familia'}` })),
    ...AV.map(av => ({ f: av.fecha, ic: tipoAv(av)[2], t: `Aviso a la familia: ${tipoAv(av)[1].toLowerCase()}`, d: `${av.que || ''}${av.acuerdos ? ` · Acuerdos: ${av.acuerdos}` : ''} · ${EST_AV[estAv(av)][0].toLowerCase()}` })),
    ...msgs.map(m => ({ f: fLoc(m.t), ic: '💬', t: `${TIPO_MSG[m.tipo] || 'Mensaje'} a la familia${m.canal && m.canal !== 'wa' ? ` (por ${CANAL[m.canal]})` : ''}`, d: m.resumen || '' })),
    ...R.map(r => ({ f: r.creadoISO, ic: '📝', t: `Reporte general de sus maestros${r.estado === 'abierto' ? ' (abierto)' : ''}`, d: `${Object.keys(r.enviados || {}).length} de ${r.materias.length} asignaturas llenas`, rep: r.id })),
  ].filter(x => x.f).sort((x, y) => (y.f || '').localeCompare(x.f || ''));
  const volver = cvA.volverA && cvA.volverA !== 'cv-alumno' ? cvA.volverA : null;
  p.innerHTML = `<div class="fila-btn" style="margin-bottom:.6rem">${volver ? '<button type="button" class="btn linea chico" id="al-volver">← Regresar</button>' : ''}<button type="button" class="btn linea chico" id="al-otro">🔎 Otro alumno</button></div>
  <div class="tarjeta exp-cab"><p class="rp-kicker">Expediente del alumno</p><h2 style="margin:.1rem 0">${esc(titulo(nom))}</h2>
    <p style="margin:.2rem 0">${g ? gNomInc(g) : ''}${g ? ` · Tutor(a): <b>${esc(TUTORES[g] || '—')}</b> · Prefecto(a): ${esc(PREFECTO(+g[0]))}` : ''}${a && a.estado === 'baja' ? ' · <b style="color:var(--rojo)">dado de baja</b>' : ''}</p>
    <div class="al-fam">📇 ${c && c.tel ? `<b>${esc(c.tutor || 'Familia')}</b>${c.parentesco ? ` (${esc(c.parentesco)})` : ''} · ${fmtTel(c.tel)}${c.tel2 ? ` · ${fmtTel(c.tel2)}` : ''}${c.sinWA ? ' · sin WhatsApp (SMS)' : ''}${c.malo ? ' · <b style="color:var(--rojo)">número equivocado</b>' : ''}` : '<span style="color:var(--rojo)">Sin teléfono de la familia</span>'}${curp ? ' <button type="button" class="btn-texto" id="al-cont" style="color:var(--corteza)">✏️ editar</button>' : ''}</div>
    <div class="resumen" style="margin-top:.6rem"><div><b>${L.length}</b>incidencias</div><div${pend.length ? ' class="mal"' : ''}><b>${pend.length}</b>sin cerrar</div><div><b>${aten.length}</b>atendidas</div><div><b>${msgs.length}</b>mensajes a la familia</div>${lec ? `<div><b>${r1(lec.prom)}</b>comprensión lectora</div>` : ''}</div>
    ${L.length ? `<p style="margin:.5rem 0 0;padding:.45rem .7rem;border-radius:10px;background:${fam.alerta ? '#FBEAEA' : '#EEF5EE'}">👪 <b>Respuesta de la familia:</b> ${esc(fam.txt)}${fam.alerta ? `<br><b style="color:var(--rojo)">⚠️ ${esc(fam.alerta)}</b>` : ''}</p>` : ''}
    ${Object.keys(porTipo).length ? `<p class="ayuda" style="margin:.4rem 0 0">${Object.entries(porTipo).sort((x, y) => y[1] - x[1]).map(([t, n]) => `${esc(t)}: ${n}`).join(' · ')}</p>` : ''}
    <div class="fila-btn" style="margin-top:.6rem">${curp ? '<button type="button" class="btn oro chico" id="al-inc">Registrar incidencia</button><button type="button" class="btn linea chico" id="al-aviso">📣 Aviso a la familia</button><button type="button" class="btn linea chico" id="al-salud">🩺 Acta de salud</button>' + (c?.tel || c?.tel2 ? '<button type="button" class="btn oro chico" id="al-llam">📞 Llamar</button>' : '') + '<button type="button" class="btn linea chico" id="al-msg">💬 Mensaje a la familia</button><button type="button" class="btn linea chico" id="al-resp">📩 Anotar respuesta de la familia</button>' : ''}${L.length ? '<button type="button" class="btn linea chico" id="al-fam">📲 Avisar reportes a la familia</button>' : ''}${curp ? '<button type="button" class="btn linea chico" id="al-rep">📝 Pedir reporte general</button>' : ''}${L.length ? '<button type="button" class="btn linea chico" id="al-imp">🖨️ Imprimir expediente</button>' : ''}</div></div>
  <div class="tarjeta"><h3 style="margin:0 0 .4rem">🔴 Lo pendiente</h3>
    ${pend.length || citas.length || Rab.length ? `${Rab.map(r => { const no = r.materias.filter(m => !(r.enviados || {})[m.id] && !/sin docente/i.test(m.docente || '')); return `<div class="rep-fila" style="display:block"><b>📝 Reporte general abierto</b> <small>· ${Object.keys(r.enviados || {}).length} de ${r.materias.length} asignaturas${r.limite ? ` · entrega: ${fCorta(r.limite)}${r.limite < hoy && no.length ? ' <b style="color:var(--rojo)">(vencido)</b>' : ''}` : ''}</small>${no.length ? `<br><small>Faltan: ${esc(no.map(m => m.docente).join(', '))}</small>` : ''} <button type="button" class="btn linea chico" data-al-rep="${r.id}">Abrir</button></div>`; }).join('')}
      ${pend.map(i => filaInc(i, false)).join('')}` : '<p class="vacio">✅ Nada pendiente con este alumno.</p>'}</div>
  ${aten.length ? `<details class="tarjeta"><summary><h3 style="display:inline">🟢 Atendidas (${aten.length})</h3></summary><div>${aten.map(i => filaInc(i, false)).join('')}</div></details>` : ''}
  ${SA.length ? `<div class="tarjeta"><h3 style="margin:0 0 .2rem">🩺 Actas de salud (${SA.length})</h3><p class="ayuda" style="margin:0 0 .4rem">No son reportes: el alumno se sintió mal y se entregó a su familia.</p>${SA.map(x => `<div class="rep-fila" style="display:block"><b>${fCorta(x.fecha)}${x.hora ? `, ${hora12(x.hora)}` : ''}</b> · ${esc((x.sintomas || []).join(', ') || 'malestar')} · entregado a ${esc(x.entrega || '—')}${x.firmas?.fam ? ' · ✍️ firmada' : ''} <button type="button" class="btn linea chico" data-sa-op="${x.id}">Imprimir o enviar</button></div>`).join('')}</div>` : ''}
  ${AV.length ? `<div class="tarjeta" id="al-avisos"><h3 style="margin:0 0 .2rem">📣 Avisos a la familia (${AV.length})</h3><p class="ayuda" style="margin:0 0 .4rem">No son reportes: el alumno no cometió falta.</p>${AV.map(filaAviso).join('')}</div>` : ''}
  <div class="tarjeta"><h3 style="margin:0 0 .4rem">🕓 Historial</h3>
    ${hist.length ? `<ol class="al-hist">${hist.map(h => `<li><span class="al-f">${fTab(String(h.f).includes('T') ? fLoc(h.f) : h.f)}</span><span class="al-ic">${h.ic}</span><span><b>${esc(h.t)}</b>${h.d ? `<br><small>${esc(h.d)}</small>` : ''}${h.inc ? ` <button type="button" class="btn-texto" data-hoy-ver="${h.inc}" style="color:var(--corteza)">ver</button>` : ''}${h.rep ? ` <button type="button" class="btn-texto" data-al-rep="${h.rep}" style="color:var(--corteza)">abrir</button>` : ''}</span></li>`).join('')}</ol>` : '<p class="vacio">Sin movimientos registrados.</p>'}
    ${lec ? `<p class="ayuda" style="margin-top:.6rem">📖 Comprensión lectora en el ciclo: promedio <b>${r1(lec.prom)}</b> en ${lec.cal.length} lectura${lec.cal.length === 1 ? '' : 's'} calificada${lec.cal.length === 1 ? '' : 's'}${lec.faltas ? `, ${lec.faltas} falta${lec.faltas === 1 ? '' : 's'}` : ''}${lec.noEntrego ? `, ${lec.noEntrego} sin entregar` : ''}.</p>` : ''}</div>`;
  const aqui = () => { if (estado.pestana === 'cv-alumno') tabAlumno(); };
  $('#al-volver')?.addEventListener('click', () => { estado.pestana = volver; cvA.volverA = null; panelDirectivo(); });
  $('#al-otro').addEventListener('click', () => { cvA.alumno = null; tabAlumno(); });
  $('#al-cont')?.addEventListener('click', () => formContacto(curp, aqui));
  $('#al-inc')?.addEventListener('click', () => formIncidencia(null, aqui, curp));
  $('#al-aviso')?.addEventListener('click', () => formAviso(null, aqui, curp));
  $('#al-salud')?.addEventListener('click', () => formSalud(curp, aqui));
  document.querySelectorAll('[data-sa-op]').forEach(b => b.addEventListener('click', () => { const x = (incA.salud || []).find(z => z.id === b.dataset.saOp); if (x) opcionesSalud(x, aqui); }));
  if ($('#al-avisos')) ligarAvisos($('#al-avisos'), aqui);
  $('#al-msg')?.addEventListener('click', () => formMensaje(curp, aqui));
  $('#al-llam')?.addEventListener('click', () => formLlamar(curp, aqui));
  $('#al-resp')?.addEventListener('click', () => formRespuesta('', k));
  $('#al-fam')?.addEventListener('click', () => enviarAFamilia(L.slice().reverse(), aqui));
  $('#al-rep')?.addEventListener('click', () => { estado.pestana = 'reportes'; panelDirectivo(); setTimeout(() => { try { formNuevoReporte(curp); } catch { /* */ } }, 400); });
  $('#al-imp')?.addEventListener('click', () => imprimirExpediente(L.slice().reverse(), nom, g));
  p.querySelectorAll('[data-al-rep]').forEach(b => b.addEventListener('click', () => { estado.pestana = 'reportes'; panelDirectivo(); setTimeout(() => abrirReporte(b.dataset.alRep), 300); }));
  p.querySelectorAll('[data-hoy-ver]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.hoyVer; const ver = () => { const i = (incA.lista || []).find(z => z.id === id); if (!i) return; abrirModal('Incidencia', filaInc(i, false)); ligarBotonesInc($('#modal-cuerpo'), () => { ver(); aqui(); }); }; ver(); }));
  ligarBotonesInc(p, () => { cerrarModal(); aqui(); });
}
// Evidencia de cómo responde la familia: avisos enviados, citas a las que vino o no vino.
function respuestaFamilia(L, msgs, resp = []) {
  const av = Math.max(msgs.length, L.filter(i => i.avisoFam).length), h = L.flatMap(i => i.cita ? (i.cita.hist || []) : []), nr = resp.length;
  const si = h.filter(x => x.resultado === 'asistio').length, no = h.filter(x => x.resultado === 'noasistio').length, pend = L.filter(i => i.cita && !i.cita.resultado).length;
  // Las citas solo cuentan si hubo citatorio: un aviso leve (solo para que la familia esté enterada) no espera que vengan.
  const nc = L.filter(i => i.cita).length;
  const txt = `${av} aviso${av === 1 ? '' : 's'} enviado${av === 1 ? '' : 's'}; ${nr ? `${nr} respuesta${nr === 1 ? '' : 's'} de la familia` : 'ninguna respuesta registrada'}; ${nc ? `citas: ${si} asistió, ${no} no asistió${pend ? `, ${pend} por realizar` : ''}` : 'sin citatorios'}.`;
  const alerta = no >= 2 ? `La familia ha faltado a ${no} citas.` : no === 1 && !si ? 'La familia no se presentó a la cita.' : av >= 3 && !nr && !si ? `Se le han enviado ${av} avisos y la familia no ha respondido${nc ? ' ni se ha presentado' : ''}.` : '';
  return { av, si, no, pend, txt, alerta };
}
const ligarIrAl = cont => cont.querySelectorAll('[data-ir-al]').forEach(b => b.addEventListener('click', () => irAlumno(b.dataset.irAl)));
function imprimirExpediente(L, nom, g) {
  const c0 = L.find(i => i.curp) ? contA.mapa?.[L.find(i => i.curp).curp] : null, fam = respuestaFamilia(L, c0?.msgs || [], c0?.resp || []);
  const porTipo = {}; L.forEach(i => (i.tipos || ['Otro']).forEach(t => porTipo[t] = (porTipo[t] || 0) + 1));
  const cnt = e => L.filter(i => estInc(i) === e).length;
  const cab = `<p><b>${esc(nom)}</b> · ${esc(g.replace(/^(\d)/, '$1.° '))} · Tutor(a): ${esc(TUTORES[g] || '—')}</p>
    <p>${L.length} reporte${L.length === 1 ? '' : 's'} · ${cnt('pendiente')} pendiente${cnt('pendiente') === 1 ? '' : 's'} · ${cnt('seguimiento')} en seguimiento · ${cnt('atendido')} atendido${cnt('atendido') === 1 ? '' : 's'}</p>
    <p style="font-size:.92em">${Object.entries(porTipo).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(t)}: ${n}`).join(' · ')}</p>
    <p><b>Respuesta de la familia:</b> ${esc(fam.txt)}${fam.alerta ? ` <b>${esc(fam.alerta)}</b>` : ''}</p>`;
  const tabla = `<table><thead><tr><th>Fecha</th><th>Reporta</th><th>Lo que pasó</th><th>Seguimiento</th></tr></thead>
    <tbody>${L.map(i => `<tr><td>${fTab(i.fecha)}</td><td class="izq">${esc(i.reporta || '—')}${i.asignatura ? `<br><i>${esc(i.asignatura)}</i>` : ''}</td><td class="izq">${esc(i.hechos || '')}${esConf(i) ? ' <i>(confidencial)</i>' : ''}</td><td class="izq">${segInc(i)}</td></tr>`).join('')}</tbody></table>`;
  imprimir(`<section class="hoja-imp rg">${cabEscuela()}<h1>Expediente de incidencias</h1>${cab}${tabla}<div class="rg-firmas" style="grid-template-columns:repeat(3,1fr)"><div>Padre, madre o tutor</div><div>Tutor(a) de grupo</div><div>Subdirector</div></div><p style="font-size:8pt;margin-top:8pt">Impreso el ${fechaLarga(new Date())}.</p></section>`);
}
function hojaSemanalInc() {
  const hoy = hoyISO(), w = fISO(hoy).getDay(), lunes = sumarDias(hoy, -((w + 6) % 7));
  abrirModal('Hoja semanal por grupo', `<div class="rp-nums"><div class="campo"><label for="hs-g">Grupo</label><select id="hs-g">${LISTA_GRUPOS.map(g => `<option value="${g.id}" ${incA.grupo === g.id ? 'selected' : ''}>${g.grado}.° ${g.grupo}</option>`).join('')}<option value="todos">Todos los grupos (una hoja por grupo)</option></select></div>
    <div class="campo"><label for="hs-d">Semana del lunes</label><input id="hs-d" type="date" value="${lunes}"></div></div>
    <label class="check"><input type="checkbox" id="hs-pend" checked> Incluir también los pendientes de semanas anteriores</label>
    <div class="fila-btn"><button type="button" class="btn oro" id="hs-ok">Imprimir</button></div>`);
  $('#hs-ok').addEventListener('click', () => {
    const d = $('#hs-d').value, h = sumarDias(d, 6), gs = $('#hs-g').value === 'todos' ? LISTA_GRUPOS.map(g => g.id) : [$('#hs-g').value], ant = $('#hs-pend').checked;
    const hojas = gs.map(gid => {
      const L = (incA.lista || []).filter(i => grpInc(i) === gid && ((i.fecha >= d && i.fecha <= h) || (ant && estInc(i) !== 'atendido' && i.fecha < d))).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
      return `<section class="hoja-imp rg">${cabEscuela()}<h1>Registro semanal de incidencias · ${gid[0]}.° ${gid.slice(1)}</h1>
        <p>Semana del ${fCorta(d)} al ${fCorta(h)} · Tutor(a): ${esc(TUTORES[gid] || '—')} · Prefecto(a): ${esc(PREFECTO(+gid[0]))}</p>
        ${L.length ? `<table style="width:100%;border-collapse:collapse;font-size:10pt"><thead><tr><th style="text-align:left">Fecha</th><th style="text-align:left">Alumno</th><th style="text-align:left">Hechos</th><th style="text-align:left">Estado / acuerdo</th></tr></thead><tbody>${L.map(i => `<tr style="border-top:1px solid #999;vertical-align:top"><td>${fCorta(i.fecha)}</td><td class="izq">${esc(titulo(nomInc(i)))}</td><td class="izq">${esConf(i) ? TXT_CONF : esc(i.hechos || '')}<br><small>${esc(i.reporta || '')}</small></td><td class="izq">${esConf(i) ? `<b>${estTxt(i)}</b>` : segInc(i)}${estInc(i) !== 'atendido' ? '<br>__________________' : ''}</td></tr>`).join('')}</tbody></table>` : '<p>Sin incidencias registradas esta semana.</p>'}
        <p style="margin-top:3em;display:flex;justify-content:space-between;gap:2em"><span>____________________<br>Tutor(a) de grupo</span><span>____________________<br>Prefecto(a)</span><span>____________________<br>Subdirector</span></p></section>`;
    }).join('');
    cerrarModal(); imprimir(hojas);
  });
}

// Concentrado de incidencias. Dos versiones:
//  · «Para todos los docentes»: sin lo que pasó; dice quién reportó. Imprimir, PDF para compartir o mensaje de WhatsApp.
//  · «Para el tutor de grupo»: un solo grupo, con el detalle de cada reporte y firma de recibido.
// Los reportes confidenciales nunca muestran lo que pasó ni el tipo de falta, en ninguna de las dos.
const LEY_DOC = 'Este concentrado no incluye lo que pasó en cada reporte, para proteger la privacidad de los alumnos. El reporte completo de cada grupo se entrega únicamente a su tutor(a). Si usted necesita información de algún caso, acuda a la Subdirección.';
const LEY_TUT = 'Uso exclusivo del tutor(a) de grupo. No se comparte en grupos de WhatsApp ni con alumnos o familias ajenas al caso. Los asuntos confidenciales se tratan personalmente con la Subdirección.';
const gNomInc = g => g ? `${g[0]}.° «${g.slice(1)}»` : 'Sin grupo';
const quienInc = i => [i.reporta, i.cargoReporta && i.cargoReporta !== 'Docente' ? i.cargoReporta : '', i.asignatura].filter(Boolean).join(', ') || '—';
function modeloInc(gsel, d, h) {
  const L = (incA.lista || []).filter(i => i.fecha >= d && i.fecha <= h && (gsel === 'todos' || grpInc(i) === gsel));
  const cuenta = A => ({ n: A.length, at: A.filter(i => estInc(i) === 'atendido').length, sg: A.filter(i => estInc(i) === 'seguimiento').length, ent: A.filter(enteradoInc).length, al: new Set(A.map(claveAl)).size });
  const porTipo = {}; L.forEach(i => (esConf(i) ? ['Asuntos confidenciales'] : (i.tipos || []).length ? i.tipos : ['Otro']).forEach(t => porTipo[t] = (porTipo[t] || 0) + 1));
  const grupos = (gsel === 'todos' ? LISTA_GRUPOS.map(g => g.id) : [gsel]).filter(g => L.some(i => grpInc(i) === g)).map(g => {
    const G = L.filter(i => grpInc(i) === g).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')); const al = {};
    G.forEach(i => { const k = claveAl(i); (al[k] ||= { nom: titulo(nomInc(i)), n: 0, p: 0, sg: 0, at: 0, tipos: new Set(), quien: new Set(), ult: '', hecho: [] }); const x = al[k]; x.n++; x[{ pendiente: 'p', seguimiento: 'sg', atendido: 'at' }[estInc(i)]]++; segDocentes(i).forEach(a => x.hecho.push(a));
      (esConf(i) ? ['Asunto confidencial'] : i.tipos || []).forEach(t => x.tipos.add(t)); x.quien.add(quienInc(i)); if (i.fecha > x.ult) x.ult = i.fecha; });
    return { g, G, k: cuenta(G), filas: Object.values(al).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom, 'es')) };
  });
  return { gsel, d, h, L, T: cuenta(L), porTipo: Object.entries(porTipo).sort((a, b) => b[1] - a[1]), grupos };
}
// Estado de un alumno para los maestros (columna «Atención y seguimiento de la escuela»): «2 atendidos, 1 en seguimiento» y las dos últimas acciones compartibles.
const estAlTxt = a => [a.at && `${a.at} atendido${a.at === 1 ? '' : 's'}`, a.sg && `${a.sg} en seguimiento`, a.p && `${a.p} pendiente${a.p === 1 ? '' : 's'}`].filter(Boolean).join(', ');
const hechoAlTxt = a => a.hecho.sort((x, y) => (x.fecha || '').localeCompare(y.fecha || '')).slice(-2).map(h => anotTxt(h, false));
function concentradoInc(pre = {}) {
  const fechas = (incA.lista || []).map(i => i.fecha).filter(Boolean).sort();
  abrirModal('Concentrado de incidencias', `
    <fieldset class="campo" style="border:0;padding:0"><legend style="font-weight:700">¿Para quién es?</legend>
      <label class="check"><input type="radio" name="ci-modo" value="doc" ${pre.modo === 'tut' ? '' : 'checked'}> <b>Para todos los docentes</b>: quién tiene reportes, de qué tipo y quién los reportó, sin lo que pasó.</label>
      <label class="check"><input type="radio" name="ci-modo" value="tut" ${pre.modo === 'tut' ? 'checked' : ''}> <b>Para el tutor de grupo</b>: un solo grupo, con el detalle de cada reporte y su firma de recibido.</label></fieldset>
    <div class="rp-nums"><div class="campo"><label for="ci-g">Grupo</label><select id="ci-g"><option value="todos">Todos los grupos</option>${LISTA_GRUPOS.map(g => `<option value="${g.id}" ${(pre.g || incA.grupo) === g.id ? 'selected' : ''}>${g.grado}.° ${g.grupo}</option>`).join('')}</select></div>
      <div class="campo"><label for="ci-d">Desde</label><input id="ci-d" type="date" value="${fechas[0] || hoyISO()}"></div><div class="campo"><label for="ci-h">Hasta</label><input id="ci-h" type="date" value="${hoyISO()}"></div></div>
    <p id="ci-tutor" class="ci-tutor" role="status"></p>
    <p class="ayuda">🔒 Los ${(incA.lista || []).filter(esConf).length} reportes confidenciales salen solo con el nombre del alumno y la leyenda «${TXT_CONF}»</p>
    <p id="ci-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="ci-ok">Imprimir o guardar PDF</button><button type="button" class="btn linea" id="ci-pdf">Compartir PDF</button><button type="button" class="btn linea" id="ci-wa">Mandar como mensaje de WhatsApp</button></div>
    <p class="ayuda">«Compartir PDF», en el celular, abre el menú de compartir para mandarlo directo por WhatsApp; en la computadora lo descarga para que lo adjuntes.</p>`);
  // Tutor del grupo elegido, para saber a quién mandárselo.
  const tutorTxt = () => { const g = $('#ci-g').value, t = $('#ci-tutor');
    if (g === 'todos') { t.innerHTML = ''; return; }
    const nom = TUTORES[g], lk = nom ? (incA.links || []).find(l => normal(l.maestro) === normal(nom)) : null;
    t.innerHTML = `👤 Tutor(a) de ${esc(gNomInc(g))}: <b>${esc(nom || 'sin tutor registrado')}</b>${nom ? ` · Prefecto(a): ${esc(PREFECTO(+g[0]))}` : ' (regístralo en Maestros, «Tutor de»)'}${lk ? ' · tiene su link personal' : ''}`; };
  $('#ci-g').addEventListener('change', () => { $('#ci-err').textContent = ''; tutorTxt(); });
  document.querySelectorAll('[name=ci-modo]').forEach(r => r.addEventListener('change', () => { $('#ci-err').textContent = ''; }));
  tutorTxt();
  const leer = () => {
    const modo = document.querySelector('[name=ci-modo]:checked').value, g = $('#ci-g').value;
    if (modo === 'tut' && g === 'todos') { $('#ci-err').textContent = 'Para el tutor, elige un solo grupo.'; return null; }
    $('#ci-err').textContent = ''; return { modo, m: modeloInc(g, $('#ci-d').value, $('#ci-h').value) };
  };
  const alTutor = (o, via) => { if (o.modo === 'tut') registrarConc(o.m, via).then(() => { if (estado.pestana === 'cv-grupo') tabGrupo(); }); };
  $('#ci-ok').addEventListener('click', () => { const o = leer(); if (!o) return; cerrarModal(); imprimir(htmlConcentrado(o.m, o.modo)); alTutor(o, 'imprimir'); });
  $('#ci-wa').addEventListener('click', async () => { const o = leer(); if (!o) return; const txt = textoConcentrado(o.m, o.modo); await cargarTelPersonal(); if (o.modo === 'tut') abrirWA(TUTORES[$('#ci-g').value] || '', txt); else open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank', 'noopener'); alTutor(o, 'whatsapp'); });
  $('#ci-pdf').addEventListener('click', async e => { const o = leer(); if (!o) return; if (typeof PDFLib === 'undefined') { aviso('No se pudo cargar la herramienta de PDF. Revisa la conexión.', true); return; }
    const b = e.target, tx = b.textContent; b.disabled = true; b.textContent = 'Generando…';
    try {
      if (!logoBytes) logoBytes = await fetch('logo-escuela.jpg').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
      const bytes = await pdfIncidencias(o.m, o.modo); alTutor(o, 'pdf');
      const nombre = `Incidencias ${o.m.gsel === 'todos' ? 'todos los grupos' : o.m.gsel}${o.modo === 'tut' ? ' (tutor)' : ''}.pdf`;
      const f = new File([bytes], nombre, { type: 'application/pdf' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: nombre }); } catch (x) { if (x.name !== 'AbortError') descargar(nombre, f); } }
      else { descargar(nombre, f); aviso('PDF descargado. Adjúntalo en WhatsApp.'); }
    } catch (x) { console.error(x); aviso('No se pudo generar el PDF.', true); }
    b.disabled = false; b.textContent = tx; });
}
function htmlConcentrado(m, modo) {
  const c = estado.config || {}, { T } = m, tut = modo === 'tut';
  const firmas = `<div class="rg-firmas" style="grid-template-columns:repeat(2,1fr);max-width:70%;margin-left:auto;margin-right:auto"><div>${esc(c.subdirector || 'Subdirección')}<br>${esc(c.cargoSubdirector || 'Subdirector')}</div><div>${esc(c.director || 'Dirección')}<br>${esc(c.cargoDirector || 'Director')}</div></div>`;
  const portada = tut ? '' : `<section class="hoja-imp rg">${cabEscuela()}
    <h1>Concentrado de incidencias de los alumnos</h1>
    <div class="rg-datos"><div><small>Periodo</small>Del ${fCorta(m.d)} al ${fCorta(m.h)}</div><div><small>Grupos</small>${m.gsel === 'todos' ? 'Todos' : gNomInc(m.gsel)}</div><div><small>Fecha de impresión</small>${fCorta(hoyISO())}</div></div>
    <div class="rg-res" style="grid-template-columns:repeat(5,1fr)"><div>Reportes recibidos<b>${T.n}</b></div><div>Atendidos<b>${T.at}</b></div><div>En seguimiento<b>${T.sg}</b></div><div>Pendientes<b>${T.n - T.at - T.sg}</b></div><div>Familias enteradas<b>${T.ent}</b></div></div>
    <p style="margin:2pt 0 0">${T.al} alumnos con al menos un reporte.${T.n ? ` La escuela ya intervino en ${Math.round((T.at + T.sg) / T.n * 100)} de cada cien reportes recibidos.` : ''}</p>
    <h2>Por grupo</h2>
    <table><thead><tr><th>Grupo</th><th>Tutor(a)</th><th>Reportes</th><th>Alumnos</th><th>Atendidos</th><th>En seguimiento</th><th>Pendientes</th></tr></thead>
    <tbody>${m.grupos.map(({ g, k }) => `<tr><td>${gNomInc(g)}</td><td class="izq">${esc(TUTORES[g] || '—')}</td><td>${k.n}</td><td>${k.al}</td><td>${k.at}</td><td>${k.sg || '—'}</td><td>${k.n - k.at - k.sg || '—'}</td></tr>`).join('')}
      <tr><th>Total</th><th></th><th>${T.n}</th><th>${T.al}</th><th>${T.at}</th><th>${T.sg}</th><th>${T.n - T.at - T.sg}</th></tr></tbody></table>
    <h2>Por tipo de falta</h2>
    <table><thead><tr><th>Tipo de falta</th><th>Veces</th></tr></thead><tbody>${m.porTipo.map(([t, n]) => `<tr><td class="izq">${esc(t)}</td><td>${n}</td></tr>`).join('') || '<tr><td colspan="2">—</td></tr>'}</tbody></table>
    <p class="rg-ley">Un mismo reporte puede tener más de un tipo de falta. Cada reporte se atiende con el tutor del grupo y la prefectura; los acuerdos y las firmas de enterado de las familias quedan en el expediente de cada alumno.</p>
    <p style="border:1px solid #000;padding:4pt 6pt;margin-top:6pt"><b>Aviso:</b> ${LEY_DOC}</p>
    ${firmas}</section>`;
  const hojas = m.grupos.map(({ g, G, k, filas }) => `<section class="hoja-imp rg">${cabEscuela()}
    <h1>${tut ? 'Reporte de incidencias para el tutor' : 'Incidencias'} · ${gNomInc(g)}</h1>
    <div class="rg-datos"><div><small>Tutor(a) de grupo</small>${esc(TUTORES[g] || '—')}</div><div><small>Prefecto(a)</small>${esc(PREFECTO(+g[0]))}</div><div><small>Periodo</small>Del ${fCorta(m.d)} al ${fCorta(m.h)}</div></div>
    <div class="rg-res" style="grid-template-columns:repeat(5,1fr)"><div>Reportes<b>${k.n}</b></div><div>Alumnos<b>${k.al}</b></div><div>Atendidos<b>${k.at}</b></div><div>En seguimiento<b>${k.sg}</b></div><div>Pendientes<b>${k.n - k.at - k.sg}</b></div></div>
    <h2>Alumnos con reportes</h2>
    <table><thead><tr><th>N.°</th><th>Alumno(a)</th><th>Rep.</th><th>Tipo de falta</th><th>Reportado por</th><th>Atención y seguimiento de la escuela</th></tr></thead>
    <tbody>${filas.map((a, n) => `<tr><td>${n + 1}</td><td class="izq">${esc(a.nom)}</td><td>${a.n}</td><td class="izq">${esc([...a.tipos].join('; '))}</td><td class="izq">${esc([...a.quien].join('; '))}</td><td class="izq"><b>${estAlTxt(a)}</b>${hechoAlTxt(a).map(t => `<br>• ${esc(t)}`).join('')}</td></tr>`).join('')}</tbody></table>
    ${tut ? `<h2>Detalle de los reportes</h2>
    <table><thead><tr><th>Fecha</th><th>Alumno(a)</th><th>Reporta</th><th>Lo que pasó</th><th>Seguimiento</th></tr></thead>
    <tbody>${G.map(i => `<tr><td>${fTab(i.fecha)}</td><td class="izq">${esc(titulo(nomInc(i)))}</td><td class="izq">${esc(i.reporta || '—')}${i.asignatura ? `<br><i>${esc(i.asignatura)}</i>` : ''}</td><td class="izq">${esConf(i) ? `<i>${TXT_CONF}</i>` : esc(i.hechos || '')}</td><td class="izq">${esConf(i) ? `<b>${estTxt(i)}</b>` : segHtml(i, segDocentes(i))}</td></tr>`).join('')}</tbody></table>
    <p style="border:1px solid #000;padding:4pt 6pt;margin-top:6pt"><b>Aviso:</b> ${LEY_TUT}</p>
    <div class="rg-firmas" style="grid-template-columns:repeat(2,1fr);max-width:70%;margin-left:auto;margin-right:auto"><div>Recibí: ${esc(TUTORES[g] || 'Tutor(a) de grupo')}<br>Tutor(a) de grupo · fecha: ________</div><div>${esc(c.subdirector || 'Subdirección')}<br>${esc(c.cargoSubdirector || 'Subdirector')}</div></div>`
    : `<p class="rg-ley">${LEY_DOC}</p>`}
  </section>`).join('');
  return (portada + hojas) || `<section class="hoja-imp rg">${cabEscuela()}<p>Sin reportes en este periodo.</p></section>`;
}
async function pdfIncidencias(m, modo) {
  const tut = modo === 'tut', { T } = m;
  const d = await DocPDF.crear(false, `Subdirección · Incidencias de los alumnos · ciclo escolar ${CICLO}`);
  if (!tut) {
    d.titulo('Concentrado de incidencias de los alumnos');
    d.parrafo(`Del ${fCorta(m.d)} al ${fCorta(m.h)} · ${m.gsel === 'todos' ? 'Todos los grupos' : gNomInc(m.gsel)} · impreso el ${fCorta(hoyISO())}`, 9.5, '#5B4E40');
    d.y -= 4; d.cifras([[String(T.n), 'reportes recibidos'], [String(T.at), 'atendidos'], [String(T.sg), 'en seguimiento'], [String(T.n - T.at - T.sg), 'pendientes'], [String(T.ent), 'familias enteradas']]);
    d.parrafo(`${T.al} alumnos con al menos un reporte.${T.n ? ` La escuela ya intervino en ${Math.round((T.at + T.sg) / T.n * 100)} de cada cien reportes recibidos.` : ''}`);
    d.subtitulo('Por grupo');
    d.tablaW([{ t: 'Grupo', w: 46 }, { t: 'Tutor(a)', w: 160 }, { t: 'Reportes', w: 56 }, { t: 'Alumnos', w: 56 }, { t: 'Atendidos', w: 60 }, { t: 'En seguim.', w: 62 }, { t: 'Pendientes' }],
      [...m.grupos.map(({ g, k }) => [gNomInc(g), TUTORES[g] || '—', k.n, k.al, k.at, k.sg || '—', k.n - k.at - k.sg || '—']), ['Total', '', T.n, T.al, T.at, T.sg, T.n - T.at - T.sg]]);
    d.subtitulo('Por tipo de falta');
    d.tablaW([{ t: 'Tipo de falta', w: 440 }, { t: 'Veces' }], m.porTipo.map(([t, n]) => [t, n]));
    d.parrafo('Aviso: ' + LEY_DOC, 9, '#5B4E40');
    d.firmas();
  }
  m.grupos.forEach(({ g, G, k, filas }, n) => {
    if (n || !tut) d.pagina();
    d.titulo(`${tut ? 'Reporte de incidencias para el tutor' : 'Incidencias'} · ${gNomInc(g)}`, 15);
    d.parrafo(`Tutor(a): ${TUTORES[g] || '—'} · Prefecto(a): ${PREFECTO(+g[0])} · del ${fCorta(m.d)} al ${fCorta(m.h)}`, 9.5, '#5B4E40');
    d.y -= 4; d.cifras([[String(k.n), 'reportes'], [String(k.al), 'alumnos'], [String(k.at), 'atendidos'], [String(k.sg), 'en seguimiento'], [String(k.n - k.at - k.sg), 'pendientes']]);
    d.subtitulo('Alumnos con reportes');
    d.tablaW([{ t: 'N.°', w: 22 }, { t: 'Alumno(a)', w: 98 }, { t: 'Rep.', w: 26 }, { t: 'Tipo de falta', w: 112 }, { t: 'Reportado por', w: 112 }, { t: 'Atención y seguimiento de la escuela' }],
      filas.map((a, j) => [j + 1, a.nom, a.n, [...a.tipos].join('; '), [...a.quien].join('; '), [estAlTxt(a), ...hechoAlTxt(a)].join('. ')]), 8);
    if (tut) {
      d.subtitulo('Detalle de los reportes');
      d.tablaW([{ t: 'Fecha', w: 44 }, { t: 'Alumno(a)', w: 84 }, { t: 'Reporta', w: 84 }, { t: 'Lo que pasó', w: 180 }, { t: 'Seguimiento' }],
        G.map(i => [fTab(i.fecha), titulo(nomInc(i)), quienInc(i), esConf(i) ? TXT_CONF : i.hechos || '', [estTxt(i), ...segDocentes(i).map(a => anotTxt(a))].join('. ')]), 8);
      d.parrafo('Aviso: ' + LEY_TUT, 9, '#5B4E40');
      d.asegurar(70); d.y -= 40; const w = (d.W - 2 * d.M) / 2;
      d.p.drawLine({ start: { x: d.M + 20, y: d.y }, end: { x: d.M + w - 20, y: d.y }, thickness: .8, color: rgbHex('#1E1A16') });
      d.t(`Recibí: ${TUTORES[g] || 'Tutor(a) de grupo'}`, d.M + 20, d.y - 12, 9); d.t('Tutor(a) de grupo · fecha: ________', d.M + 20, d.y - 24, 8.5, false, '#5B4E40'); d.y -= 30;
    } else d.parrafo(LEY_DOC, 8.5, '#5B4E40');
  });
  return d.terminar();
}
function textoConcentrado(m, modo) {
  const tut = modo === 'tut', { T } = m, L = [];
  L.push(`*${tut ? 'Reporte de incidencias para el tutor' : 'Concentrado de incidencias'}${m.gsel === 'todos' ? '' : ' · ' + gNomInc(m.gsel)}*`, `EST 17 Vespertino · Subdirección`, `Del ${fCorta(m.d)} al ${fCorta(m.h)}`, '',
    `Reportes: ${T.n} · Atendidos: ${T.at} · En seguimiento: ${T.sg} · Pendientes: ${T.n - T.at - T.sg} · Familias enteradas: ${T.ent}`);
  m.grupos.forEach(({ g, G, k, filas }) => {
    L.push('', `*${gNomInc(g)}* · Tutor(a): ${TUTORES[g] || '—'} · ${k.n} reporte${k.n === 1 ? '' : 's'}`);
    filas.forEach((a, j) => L.push(`${j + 1}. ${a.nom}: ${a.n} reporte${a.n === 1 ? '' : 's'} (${estAlTxt(a)}). ${[...a.tipos].join('; ')}. Reportó: ${[...a.quien].join('; ')}.${hechoAlTxt(a).map(t => `\n   - ${t}`).join('')}`));
    if (tut) { L.push('', '_Detalle:_'); G.forEach(i => L.push(`• ${fTab(i.fecha)} · ${titulo(nomInc(i))} · ${quienInc(i)}: ${esConf(i) ? TXT_CONF : i.hechos || ''} _${[estTxt(i), ...segDocentes(i).map(a => anotTxt(a))].join('. ')}._`)); }
  });
  L.push('', `_${tut ? LEY_TUT : LEY_DOC}_`);
  return L.join('\n');
}

/* ======================================================================
   DIRECTORIO DE PAPÁS · colección «contactos» (un documento por alumno, id = CURP).
   Datos personales de las familias: solo la cuenta directiva los lee y escribe.
   ====================================================================== */
const REGLA_CONT = `    // Directorio de papás (teléfonos de las familias): solo la cuenta directiva.
    match /contactos/{id} {
      allow read, write: if esDirectivo();
    }`;
const contA = { mapa: null, grupo: '1G' };
const soloDig = t => String(t || '').replace(/\D/g, '').replace(/^52(?=\d{10}$)/, '');
const fmtTel = t => { const d = soloDig(t); return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : esc(t || ''); };
const waTel = (t, txt = '') => `https://wa.me/52${soloDig(t)}${txt ? '?text=' + encodeURIComponent(txt) : ''}`;
const telOk = c => c && soloDig(c.tel).length === 10 && !c.malo;
/* ---------- Canales de envío: WhatsApp, SMS, llamada o copiar (para familias sin WhatsApp) ---------- */
// SMS sin emojis ni asteriscos: con emojis el mensaje se parte en muchos y algunos celulares los ven como cuadritos.
const textoSMS = txt => String(txt || '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\*/g, '').replace(/^[ \t]+/gm, '').replace(/\n{3,}/g, '\n\n').trim();
const smsTel = (t, txt = '') => `sms:+52${soloDig(t)}${txt ? '?&body=' + encodeURIComponent(textoSMS(txt)) : ''}`;
const CANAL = { wa: 'WhatsApp', sms: 'SMS', tel: 'llamada', copia: 'mensaje copiado' };
const canalPref = c => telOk(c) && c.sinWA ? 'sms' : 'wa';
function abrirEnlace(url) {
  if (/^https?:/.test(url)) { open(url, '_blank', 'noopener'); return; }
  const a = document.createElement('a'); a.href = url; document.body.appendChild(a); a.click(); a.remove();
}
async function enviarCanal(canal, c, txt) {
  if (canal === 'sms') abrirEnlace(smsTel(c.tel, txt));
  else if (canal === 'tel') abrirEnlace('tel:' + soloDig(c.tel));
  else if (canal === 'copia') { const t = String(txt).replace(/\*/g, ''); try { await navigator.clipboard.writeText(t); } catch { prompt('Copia el mensaje:', t); } }
  else abrirEnlace(telOk(c) ? waTel(c.tel, txt) : 'https://wa.me/?text=' + encodeURIComponent(txt));
}
// Botón principal (WhatsApp, o SMS si la familia no tiene WhatsApp) y los otros caminos.
const btnPrincipal = (id, c, que) => `<button type="button" class="btn oro" id="${id}" data-canal="${canalPref(c)}">${canalPref(c) === 'sms' ? `💬 Enviar ${que} por SMS y registrar` : `Abrir WhatsApp y registrar envío`}</button>`;
const btnsCanal = c => `<div class="fila-btn canales"><span class="ayuda" style="margin:0;align-self:center">¿No tiene WhatsApp?</span>${telOk(c) ? `${canalPref(c) === 'sms' ? '<button type="button" class="btn linea chico" data-canal="wa">WhatsApp</button>' : '<button type="button" class="btn linea chico" data-canal="sms">💬 SMS</button>'}<button type="button" class="btn linea chico" data-canal="tel">📞 Llamar</button>` : ''}<button type="button" class="btn linea chico" data-canal="copia">📋 Copiar mensaje</button></div>`;
const avisoCanal = (canal, que) => canal === 'sms' ? `${que} enviado por SMS y registrado.` : canal === 'tel' ? `Llamada registrada como aviso: ${que.toLowerCase()} dado por teléfono.` : canal === 'copia' ? `Mensaje copiado y registrado: pégalo donde lo vayas a enviar. Si al final no lo envías, márcalo con «No se envió».` : `${que} registrado.`;
const lineaPara = (c, sufijo) => telOk(c) ? `${canalPref(c) === 'sms' ? 'Esta familia <b>no tiene WhatsApp</b>: se enviará por SMS' : 'Se abrirá WhatsApp'} ${sufijo} para <b>${esc(c.tutor || 'la familia')}</b> al <b>${fmtTel(c.tel)}</b>.` : `Se abrirá WhatsApp ${sufijo}. <b>Este alumno no tiene teléfono en el directorio</b>: elige el contacto en WhatsApp.`;
// Si WhatsApp dijo que el número no tiene WhatsApp: se manda el mismo mensaje por SMS y la familia queda marcada.
async function reenviarSMS(curp, id) {
  const c = contA.mapa?.[curp], m = c?.msgs?.find(x => x.id === id);
  if (!m || !telOk(c)) { aviso('Esta familia no tiene un teléfono válido en la agenda.', true); return; }
  let txt = m.txt;
  if (!txt) { const L = (m.inc || []).map(x => (incA.lista || []).find(i => i.id === x)).filter(Boolean); txt = !L.length ? '' : m.tipo === 'citatorio' ? textoCitatorio(L[0]) : textoAFamilia(L); }
  if (!txt) { aviso('No encontré el texto de este mensaje. Vuelve a enviarlo desde el reporte con el botón «💬 SMS».', true); return; }
  abrirEnlace(smsTel(c.tel, txt));
  m.canal = 'sms'; m.reenvioSMS = new Date().toISOString(); c.sinWA = true;
  try { await setDoc(doc(db, 'contactos', curp), { msgs: c.msgs, sinWA: true }, { merge: true }); bitacora('mensaje reenviado por SMS (sin WhatsApp)', m.alumno || curp); aviso('Se abrió el SMS. La familia quedó marcada como «sin WhatsApp»: los siguientes avisos saldrán por SMS.'); }
  catch (e) { errorCont(e); }
}
async function cargarContactos() {
  const s = await getDocs(collection(db, 'contactos'));
  contA.mapa = {}; s.docs.forEach(d => contA.mapa[d.id] = d.data());
}
function errorCont(e) {
  console.error(e);
  const p = $('#panel'); if (!p) return;
  p.innerHTML = `<div class="tarjeta"><h2>Falta un paso en Firebase</h2>
    <p>Para guardar el directorio de papás hay que agregar un permiso a las reglas de seguridad (solo una vez):</p>
    <ol><li>Entra a <a href="https://console.firebase.google.com/project/raices-y-estrellas-est17/firestore/rules" target="_blank" rel="noopener">Firebase, Firestore, pestaña Reglas</a> (con la cuenta jesusrodriguezgarcia749).</li>
    <li>Busca la línea que dice <b>// Todo lo demás, cerrado.</b></li>
    <li>Justo <b>arriba</b> de esa línea pega este bloque y toca <b>Publicar</b>:</li></ol>
    <pre style="white-space:pre-wrap;background:#fff;border:1px solid var(--linea);border-radius:10px;padding:.7rem;font-size:.85rem">${esc(REGLA_CONT)}</pre>
    <div class="fila-btn"><button type="button" class="btn oro" id="ct-copiar">Copiar el bloque</button><button type="button" class="btn linea" id="ct-reint">Ya lo publiqué, reintentar</button></div></div>`;
  $('#ct-copiar').addEventListener('click', async () => { try { await navigator.clipboard.writeText(REGLA_CONT); aviso('Bloque copiado.'); } catch { prompt('Copia el bloque:', REGLA_CONT); } });
  $('#ct-reint').addEventListener('click', () => { contA.mapa = null; tabDirectorio(); });
}
function tabDirectorio() {
  const p = $('#panel');
  if (!contA.mapa) { p.innerHTML = '<div class="tarjeta"><p class="cargando">Cargando el directorio…</p></div>'; cargarContactos().then(() => tabDirectorio()).catch(errorCont); return; }
  const act = estado.alumnos.filter(a => a.estado === 'activo');
  const cob = g => { const A = act.filter(a => `${a.grado}${a.grupo}` === g.id); return { A, con: A.filter(a => telOk(contA.mapa[a.curp])).length }; };
  const tot = act.length, conT = act.filter(a => telOk(contA.mapa[a.curp])).length;
  const g = contA.grupo, { A } = cob(LISTA_GRUPOS.find(x => x.id === g) || LISTA_GRUPOS[0]);
  const malos = act.filter(a => contA.mapa[a.curp]?.malo);
  p.innerHTML = `
  <div class="tarjeta">
    <h2>📇 Agenda de papás</h2>
    <p class="ayuda">Teléfonos de las familias, ligados a cada alumno. Solo la cuenta directiva los ve. <b>Para agregar o corregir uno por uno:</b> toca el grupo aquí abajo y, en el alumno, toca <b>Editar</b>. Cuando un papá cambie de número, corrígelo igual.</p>
    <div class="resumen"><div><b>${conT}</b>con teléfono</div><div><b>${tot - conT}</b>sin teléfono</div><div><b>${malos.length}</b>número equivocado</div><div><b>${tot ? Math.round(conT / tot * 100) : 0}%</b>completo</div></div>
    <div class="fila-btn"><button type="button" class="btn oro" id="ct-imp">Importar directorio de Claude</button><input type="file" id="ct-arch" accept=".json,application/json" hidden><button type="button" class="btn linea" id="ct-hoja">Hoja para que los tutores completen</button></div></div>
  <div class="grupos" role="group" aria-label="Grupos">${LISTA_GRUPOS.map(x => { const c = cob(x); return `<button type="button" class="grupo g${x.grado}" data-cg="${x.id}" aria-pressed="${g === x.id}"><b>${x.grado}.° ${x.grupo}</b><span>${c.con} de ${c.A.length}</span></button>`; }).join('')}</div>
  <div class="tarjeta"><h2>${g[0]}.° ${g.slice(1)} · Tutor(a): ${esc(TUTORES[g] || '—')}</h2>
    ${A.length ? A.sort(ordenAlumno).map(a => { const c = contA.mapa[a.curp]; return `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.6rem;align-items:center;flex-wrap:wrap">
      <span><b>${esc(nombreCompleto(a))}</b>${(m => m ? `<br><small style="color:var(--tinta2)">Último mensaje: ${fTab(fLoc(m.t))}, ${TIPO_MSG[m.tipo] || 'mensaje'}</small>` : '')((c?.msgs || []).slice(-1)[0])}<br><small>${c && (c.tel || c.tutor) ? `${esc(c.tutor || '—')}${c.parentesco ? ` (${esc(c.parentesco)})` : ''} · ${c.tel ? fmtTel(c.tel) : 'sin número'}${c.tel2 ? ` · ${fmtTel(c.tel2)}` : ''}${c.malo ? ' · <b style="color:var(--rojo)">número equivocado</b>' : ''}` : '<span style="color:var(--rojo)">Sin teléfono</span>'}</small></span>
      <span class="fila-btn" style="margin:0"><button type="button" class="btn ${telOk(c) ? 'oro' : 'linea'} chico" data-cmsg="${a.curp}">📲 Mensaje</button>${c?.tel || c?.tel2 ? `<button type="button" class="btn ${c?.malo ? 'linea' : 'oro'} chico" data-cllam="${a.curp}">📞 Llamar</button>` : ''}<button type="button" class="btn linea chico" data-ced="${a.curp}">Editar</button></span></div>`; }).join('') : '<p class="vacio">Este grupo no tiene alumnos activos.</p>'}</div>`;
  p.querySelectorAll('[data-cg]').forEach(b => b.addEventListener('click', () => { contA.grupo = b.dataset.cg; tabDirectorio(); }));
  p.querySelectorAll('[data-ced]').forEach(b => b.addEventListener('click', () => formContacto(b.dataset.ced, () => tabDirectorio())));
  p.querySelectorAll('[data-cmsg]').forEach(b => b.addEventListener('click', () => formMensaje(b.dataset.cmsg, () => tabDirectorio())));
  p.querySelectorAll('[data-cllam]').forEach(b => b.addEventListener('click', () => formLlamar(b.dataset.cllam, () => tabDirectorio())));
  $('#ct-imp').addEventListener('click', () => $('#ct-arch').click());
  $('#ct-arch').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importarContactos(f); });
  $('#ct-hoja').addEventListener('click', hojaContactos);
}

/* ---------- Llamar a la familia (emergencias) ----------
   Llamada normal (tel:) o por WhatsApp (abre el chat; ahí se toca el teléfono). Cada llamada queda en el
   historial de la familia con la hora, para que sirva de evidencia en actas y minutas. */
async function formLlamar(curp, alVolver = null) {
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const a = estado.alumnos.find(x => x.curp === curp), c = contA.mapa[curp] || {};
  const tels = [c.tel, c.tel2].map(soloDig).filter(t => t && t.length === 10);
  const llam = () => (c.msgs || []).filter(m => m.tipo === 'llamada').slice(-5).reverse();
  const pinta = () => {
    abrirModal('📞 Llamar a la familia', `<p style="margin-top:0"><b>${esc(a ? nombreCompleto(a) : '')}</b>${a ? ` · ${a.grado}.° ${esc(a.grupo)}` : ''}<br>${esc(c.tutor || 'Sin nombre de tutor')}${c.parentesco ? ` (${esc(c.parentesco)})` : ''}${c.malo ? '<br><b style="color:var(--rojo)">⚠ Marcado como número equivocado</b>' : ''}</p>
      <div class="campo"><label for="ll-mot">Motivo (opcional, queda en el historial)</label><input id="ll-mot" maxlength="140" placeholder="Por ejemplo: el alumno se siente mal; pasar por él"></div>
      ${tels.map((t, k) => `<div class="fila-btn" style="margin:.5rem 0"><a class="btn oro" href="tel:+52${t}" data-ll="tel" data-t="${t}">📞 Llamar al ${fmtTel(t)}${tels.length > 1 ? (k ? ' (otro)' : ' (principal)') : ''}</a><a class="btn linea" href="https://wa.me/52${t}" target="_blank" rel="noopener" data-ll="wa" data-t="${t}">🟢 WhatsApp</a></div>`).join('') || '<p class="vacio">No hay teléfono registrado.</p>'}
      <p class="ayuda">En WhatsApp se abre el chat de la familia: toca el ícono del teléfono arriba para llamar.</p>
      <h3 style="margin:.8rem 0 .3rem">Últimas llamadas</h3>
      ${llam().length ? llam().map(m => `<div class="rep-fila"><b>${fTab(fLoc(m.t))}, ${hora12(new Date(m.t).toTimeString().slice(0, 5))}</b> · ${m.canal === 'wa' ? 'por WhatsApp' : 'llamada'} al ${fmtTel(m.tel || '')}${m.txt && m.txt !== 'Llamada' ? ` · ${esc(m.txt)}` : ''}</div>`).join('') : '<p class="vacio">Sin llamadas registradas.</p>'}
      <div class="fila-btn" style="margin-top:.8rem"><button type="button" class="btn linea" id="ll-fin">Listo</button></div>`);
    document.querySelectorAll('#modal-cuerpo [data-ll]').forEach(b => b.addEventListener('click', () => {
      const mot = $('#ll-mot').value.trim();
      // Se registra sin detener la llamada (el enlace sigue su curso).
      registrarMsg(curp, { tipo: 'llamada', canal: b.dataset.ll, tel: b.dataset.t, txt: mot || 'Llamada', alumno: a ? titulo(nombreCompleto(a)) : '', g: a ? `${a.grado}${a.grupo}` : '', resumen: `Llamada${b.dataset.ll === 'wa' ? ' por WhatsApp' : ''}${mot ? `: ${mot}` : ''}` })
        .then(() => { bitacora('llamada a la familia', a ? nombreCompleto(a) : ''); setTimeout(pinta, 400); });
    }));
    $('#ll-fin').addEventListener('click', () => { cerrarModal(); alVolver && alVolver(); });
  };
  pinta();
}
function formContacto(curp, alVolver) {
  const a = estado.alumnos.find(x => x.curp === curp); if (!a) return;
  const c = contA.mapa?.[curp] || {};
  abrirModal('Contacto de la familia', `<p><b>${esc(nombreCompleto(a))}</b> · ${a.grado}.° ${esc(a.grupo)}</p>
    <div class="rp-nums"><div class="campo"><label for="fc-tutor">Madre, padre o tutor</label><input id="fc-tutor" value="${esc(c.tutor || '')}"></div>
      <div class="campo"><label for="fc-par">Parentesco</label><input id="fc-par" list="fc-pars" value="${esc(c.parentesco || '')}" placeholder="Mamá, papá, abuela…"><datalist id="fc-pars"><option>Mamá</option><option>Papá</option><option>Abuela</option><option>Abuelo</option><option>Tía</option><option>Tío</option><option>Hermano(a)</option><option>Tutor(a)</option></datalist></div></div>
    <div class="rp-nums"><div class="campo"><label for="fc-tel">Teléfono (diez dígitos)</label><input id="fc-tel" inputmode="tel" value="${esc(c.tel || '')}" placeholder="981 123 4567"></div>
      <div class="campo"><label for="fc-tel2">Otro teléfono (opcional)</label><input id="fc-tel2" inputmode="tel" value="${esc(c.tel2 || '')}"></div></div>
    <label class="check"><input type="checkbox" id="fc-malo" ${c.malo ? 'checked' : ''}> El número no funciona o es equivocado (hay que pedir uno nuevo)</label>
    <label class="check"><input type="checkbox" id="fc-sinwa" ${c.sinWA ? 'checked' : ''}> No tiene WhatsApp: los avisos salen por mensaje de texto (SMS)</label>
    <div class="campo"><label for="fc-nota">Nota (opcional)</label><input id="fc-nota" value="${esc(c.nota || '')}" placeholder="Por ejemplo: contesta solo por la tarde"></div>
    ${c.actualizado ? `<p class="ayuda">Última actualización: ${fCorta(c.actualizado)}${c.origen === 'directorio' ? ' (del directorio importado)' : ''}.</p>` : ''}
    <p id="fc-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="fc-ok">Guardar</button></div>`);
  $('#fc-ok').addEventListener('click', async e => {
    const tel = soloDig($('#fc-tel').value), tel2 = soloDig($('#fc-tel2').value);
    if (tel && tel.length !== 10) { $('#fc-err').textContent = 'El teléfono debe tener diez dígitos.'; return; }
    if (tel2 && tel2.length !== 10) { $('#fc-err').textContent = 'El otro teléfono debe tener diez dígitos.'; return; }
    const d = { curp, alumno: nombreCompleto(a), grado: a.grado, grupo: a.grupo, tutor: $('#fc-tutor').value.trim(), parentesco: $('#fc-par').value.trim(), tel, tel2, malo: $('#fc-malo').checked, sinWA: $('#fc-sinwa').checked, nota: $('#fc-nota').value.trim(), actualizado: hoyISO(), origen: 'manual' };
    e.target.disabled = true;
    try { await setDoc(doc(db, 'contactos', curp), d, { merge: true }); (contA.mapa ||= {})[curp] = { ...(contA.mapa?.[curp] || {}), ...d }; bitacora('contacto de familia actualizado', d.alumno); cerrarModal(); aviso('Contacto guardado.'); alVolver && alVolver(); }
    catch (er) { cerrarModal(); errorCont(er); }
  });
}
async function importarContactos(f) {
  let datos; try { datos = JSON.parse(await f.text()); } catch { aviso('El archivo no es válido.', true); return; }
  const filas = (Array.isArray(datos) ? datos : datos.contactos || []).filter(x => x && x.alumno);
  if (!filas.length) { aviso('El archivo no trae contactos.', true); return; }
  filas.forEach(x => { const r = ligarAlumno(x.alumno, x.grado, x.grupo); x._a = r.a; });
  const orden = [...filas.keys()].sort((i, j) => (filas[i]._a ? 1 : 0) - (filas[j]._a ? 1 : 0));
  const sinLigar = filas.filter(x => !x._a).length;
  abrirModal(`Importar ${filas.length} contactos`, `<p class="ayuda">${sinLigar ? `<b>${sinLigar}</b> no se pudieron ligar solos con tu lista y aparecen primero: elige al alumno o déjalos «sin ligar» para no guardarlos.` : 'Todos se ligaron con tu lista.'} Los contactos que ya corregiste a mano no se sobrescriben.</p>
    ${orden.map(k => { const x = filas[k]; return `<div class="rep-fila" style="display:block${x._a ? '' : ';background:#FFF6DD'}"><small>En el directorio: <b>${esc(x.alumno)}</b> (${esc(String(x.grado || ''))}.° ${esc(x.grupo || '')}) · ${esc(x.tutor || '—')} · ${x.telefono ? fmtTel(x.telefono) : '<b>sin número</b>'}</small>
      <div class="campo" style="margin:.3rem 0">${selectorAlumno('ic' + k, x._a ? x._a.curp : '').replace(`id="ic${k}-al"`, `id="ic${k}-al" data-ic="${k}"`)}</div></div>`; }).join('')}
    <div class="fila-btn"><button type="button" class="btn oro" id="ic-ok">Guardar contactos</button></div>`);
  $('#ic-ok').addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Guardando…';
    try {
      let n = 0, man = 0, sin = 0; const lote = writeBatch(db), usados = new Set();
      filas.forEach((x, k) => {
        const curp = $(`[data-ic="${k}"]`).value, a = estado.alumnos.find(z => z.curp === curp);
        if (!a) { sin++; return; } if (usados.has(curp)) return; usados.add(curp);
        if (contA.mapa?.[curp]?.origen === 'manual') { man++; return; }
        const tel = soloDig(x.telefono);
        lote.set(doc(db, 'contactos', curp), { ...(contA.mapa?.[curp]?.msgs ? { msgs: contA.mapa[curp].msgs } : {}), curp, alumno: nombreCompleto(a), grado: a.grado, grupo: a.grupo, tutor: x.tutor || '', parentesco: x.parentesco || '', tel: tel.length === 10 ? tel : '', tel2: '', malo: false, nota: tel && tel.length !== 10 ? `En el directorio venía «${x.telefono}» (incompleto).` : '', actualizado: hoyISO(), origen: 'directorio' });
        n++;
      });
      await lote.commit(); bitacora('directorio de papás importado', `${n} contactos`); cerrarModal(); contA.mapa = null; tabDirectorio();
      aviso(`Listo: ${n} contactos guardados${man ? `; ${man} ya los habías corregido y se respetaron` : ''}${sin ? `; ${sin} sin ligar no se guardaron` : ''}.`);
    } catch (er) { cerrarModal(); errorCont(er); }
  });
}
function hojaContactos() {
  abrirModal('Hoja para que los tutores completen', `<div class="campo"><label for="hc-g">Grupo</label><select id="hc-g">${LISTA_GRUPOS.map(g => `<option value="${g.id}" ${contA.grupo === g.id ? 'selected' : ''}>${g.grado}.° ${g.grupo}</option>`).join('')}<option value="todos">Todos los grupos (una hoja por grupo)</option></select></div>
    <label class="check"><input type="checkbox" id="hc-todos"> Incluir también a los que ya tienen teléfono, para que lo confirmen</label>
    <div class="fila-btn"><button type="button" class="btn oro" id="hc-ok">Imprimir (carta)</button></div>`);
  $('#hc-ok').addEventListener('click', () => {
    const gs = $('#hc-g').value === 'todos' ? LISTA_GRUPOS.map(g => g.id) : [$('#hc-g').value], todos = $('#hc-todos').checked;
    const hojas = gs.map(g => {
      const A = estado.alumnos.filter(a => a.estado === 'activo' && `${a.grado}${a.grupo}` === g && (todos || !telOk(contA.mapa[a.curp]))).sort(ordenAlumno);
      if (!A.length) return '';
      return `<section class="hoja-imp rg">${cabEscuela()}<h1>Actualización del directorio de padres de familia · ${g[0]}.° «${g.slice(1)}»</h1>
        <p>Tutor(a): ${esc(TUTORES[g] || '—')}. Por favor, pida a cada alumno el nombre y el teléfono de su madre, padre o tutor, y entregue esta hoja a la Subdirección.</p>
        <table><thead><tr><th>N.°</th><th>Alumno(a)</th><th>Teléfono registrado</th><th style="width:30%">Nombre del padre, madre o tutor</th><th style="width:22%">Teléfono (10 dígitos)</th></tr></thead>
        <tbody>${A.map((a, n) => { const c = contA.mapa[a.curp]; return `<tr style="height:26pt"><td>${n + 1}</td><td class="izq">${esc(titulo(nombreCompleto(a)))}</td><td>${telOk(c) ? fmtTel(c.tel) : (c?.malo ? 'Equivocado' : '—')}</td><td></td><td></td></tr>`; }).join('')}</tbody></table>
        <div class="rg-firmas" style="grid-template-columns:repeat(2,1fr);max-width:70%;margin-left:auto;margin-right:auto"><div>${esc(TUTORES[g] || 'Tutor(a) de grupo')}<br>Tutor(a) de grupo</div><div>Recibió: Subdirección</div></div></section>`;
    }).join('');
    cerrarModal(); if (!hojas) { aviso('Todos los alumnos de ese grupo ya tienen teléfono.'); return; } imprimir(hojas);
  });
}

/* ======================================================================
   CONVIVENCIA Y FAMILIAS · área propia del panel directivo
   Hoy · Reportes · Por avisar (envío en serie) · Citas · Agenda · Mensajes enviados · Reporte general · Links.
   Cada mensaje que sale de aquí queda en contactos/{CURP}.msgs (historial por familia) y en el reporte
   (avisoFam / cita.enviado), así lo ven el maestro que reportó y el tutor en su concentrado.
   ====================================================================== */
const CV_TABS = [['cv-hoy', 'Hoy'], ['cv-alumno', 'Alumnos'], ['cv-seg', 'Seguimiento'], ['cv-avisar', 'Familias'], ['cv-personal', 'Personal'], ['cv-docs', 'Documentos']];
// Sub-pestañas: Familias junta avisos, citas, agenda y mensajes; Tutores junta el semáforo por grupo y los links.
const CV_SUB = {
  'cv-alumno': [['cv-alumno', 'Expediente'], ['incidencias', 'Incidencias'], ['reportes', 'Reporte general']],
  'cv-avisar': [['cv-avisar', 'Por avisar'], ['cv-cumpl', 'Tareas y material'], ['cv-avisos', 'Avisos'], ['cv-citas', 'Citas'], ['cv-agenda', 'Agenda de papás'], ['cv-msj', 'Mensajes enviados']],
  'cv-personal': [['cv-personal', 'Fichas'], ['cv-grupo', 'Tutores por grupo'], ['cv-links', 'Links del personal']],
  'cv-docs': [['cv-docs', 'Documentos'], ['cv-ind', 'Indicadores'], ['cv-eia', 'Resultados EIA']] };
const padreCV = t => (Object.entries(CV_SUB).find(([, l]) => l.some(([k]) => k === t)) || [t])[0];
const esCV = t => CV_TABS.some(([k]) => k === padreCV(t));
// La barra de sub-pestañas se vuelve a poner sola cada vez que una pestaña se repinta.
let subObs = null;
function vigilarSubnav() {
  const panel = $('#panel'); if (!panel) return;
  const poner = () => {
    const sub = CV_SUB[padreCV(estado.pestana)]; if (!sub || panel.querySelector(':scope > .cv-subnav')) return;
    panel.insertAdjacentHTML('afterbegin', `<nav class="cv-subnav">${sub.map(([k, t]) => `<button type="button" data-sub="${k}" aria-pressed="${estado.pestana === k}">${t}${k === 'cv-avisar' && incA.lista ? (n => n ? ` <span class="badge">${n}</span>` : '')(nAvisar() - avPend().length) : k === 'cv-avisos' && incA.lista ? (n => n ? ` <span class="badge">${n}</span>` : '')(avPend().length) : ''}</button>`).join('')}</nav>`);
    panel.querySelectorAll(':scope > .cv-subnav [data-sub]').forEach(b => b.addEventListener('click', () => { if (estado.pestana === 'reportes' && b.dataset.sub !== 'reportes') soltarReporte(); if (b.dataset.sub === 'cv-alumno' && estado.pestana !== 'cv-alumno') cvA.alumno = null; estado.pestana = b.dataset.sub; panelDirectivo(); }));
  };
  subObs?.disconnect(); subObs = new MutationObserver(poner); subObs.observe(panel, { childList: true }); poner();
}
const fLoc = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? String(iso).slice(0, 10) : d.toLocaleDateString('en-CA'); };
const hLoc = iso => hora12(new Date(iso).toTimeString().slice(0, 5));
const avisadoInc = i => !!(i.avisoFam || i.cita?.enviado);
// Cita que todavía no se le manda a la familia. Si a la familia tampoco se le ha avisado, va todo en un solo mensaje.
const citaPend = i => !!(i?.cita && !i.cita.enviado && !i.cita.resultado);
const btnCitaPend = (i, cls = 'btn oro chico') => !citaPend(i) ? '' : !i.avisoFam ? `<button type="button" class="${cls}" data-inc-fam="${i.id}">📲 Avisar y citar a la familia</button>` : `<button type="button" class="${cls}" data-inc-cit="${i.id}">📲 Enviar citatorio</button>`;
// Campos para confirmar o cambiar la cita dentro de la misma ventana del mensaje.
function camposCita(c, pre) {
  return `<div style="margin:.3rem 0 .5rem;padding:.5rem .7rem;border-radius:10px;background:#F1F5FB"><b>📅 Cita con la familia</b>${c.porConfirmar ? ' <small>(la propuso quien reportó: confírmala o cámbiala)</small>' : ''}
    <div class="rp-nums"><div class="campo"><label for="${pre}-f">Día</label><input id="${pre}-f" type="date" value="${c.fecha || ''}"></div><div class="campo"><label for="${pre}-h">Hora</label><input id="${pre}-h" type="time" value="${c.hora || ''}"></div></div>
    <div class="campo"><label for="${pre}-con">Le atiende</label><input id="${pre}-con" value="${esc(c.con || 'Subdirección')}"></div>
    <div class="campo"><label for="${pre}-m">Motivo de la cita</label><input id="${pre}-m" value="${esc(c.motivo || '')}" placeholder="Por ejemplo: platicar sobre su conducta y acordar cómo apoyarlo desde casa"></div></div>`;
}
const leeCita = (c, pre) => ({ ...c, fecha: $(`#${pre}-f`)?.value || '', hora: $(`#${pre}-h`)?.value || '', con: $(`#${pre}-con`)?.value.trim() || 'Subdirección', motivo: $(`#${pre}-m`)?.value.trim() || '' });
const nAvisar = () => new Set(porAvisar(sumarDias(hoyISO(), -7)).map(claveAl)).size + citPorEnviar().length + avPend().length;
const porAvisar = desde => (incA.lista || []).filter(i => !avisadoInc(i) && !i.noAvisar && !i.cita && (!desde || (i.fecha || '') >= desde));
const citPorEnviar = () => (incA.lista || []).filter(i => i.cita && !i.cita.enviado && !i.cita.resultado);
const cvA = { rango: 'semana', mRango: 'hoy', mGrupo: 'todos' };
const TIPO_MSG = { reporte: 'Aviso de reporte', citatorio: 'Citatorio', aviso: 'Aviso general', recordatorio: 'Recordatorio', felicitacion: 'Felicitación', libre: 'Mensaje', minuta: 'Minuta de acuerdos', llamada: 'Llamada' };
function avisoReportaTxt(i) {
  const g = grpInc(i);
  const q = [i.avisoTutor && `se turnó al tutor del grupo, ${TUTORES[g] || 'el tutor'}, para su seguimiento`, i.avisoFam && 'la escuela ya informó a la familia', i.cita?.enviado && `se citó a la familia para el ${fTab(i.cita.fecha)} a las ${hora12(i.cita.hora)}`, estInc(i) === 'atendido' && 'el caso ya quedó atendido'].filter(Boolean);
  const qq = q.length ? q.length > 1 ? q.slice(0, -1).join(', ') + ' y ' + q[q.length - 1] : q[0] : 'la Subdirección ya lo recibió y le está dando seguimiento';
  return `Hola, ${i.reporta.split(' ').slice(0, 2).join(' ')}. Sobre el reporte de ${titulo(nomInc(i))} (${g.replace(/^(\d)/, '$1.° ')}) del ${fTab(i.fecha)}: ${qq}. Gracias por reportarlo.\n\n${estado.config?.subdirector || 'Subdirección'}`;
}
// Carga lo que necesita el área (reportes y agenda) y vuelve a pintar la pestaña.
// Resultados EIA: el módulo se carga solo cuando se abre la pestaña.
async function tabResultadosEIA() {
  if (!cvCargar('cv-eia')) return;
  const panel = $('#panel'); panel.innerHTML = '<div class="tarjeta"><p class="cargando">Cargando resultados…</p></div>';
  try {
    const { tabEIA } = await import('./eia.js?v=2026112703');
    const porNombre = {};
    (incA.lista || []).forEach(i => { const k = normal(nomInc(i)).replace(/\s+/g, ' ') + '|' + grpInc(i); porNombre[k] = (porNombre[k] || 0) + 1; });
    const act = estado.alumnos.filter(a => a.estado === 'activo'), matricula = {};
    act.forEach(a => { const g = `${a.grado}${a.grupo}`; matricula[g] = (matricula[g] || 0) + 1; });
    const sems = new Set(SEMANAS.map(x => x.sem)), idx = indiceAplicadas(), om = omitidas();
    const plat = act.map(a => ({ nombre: nombreCompleto(a), g: `${a.grado}${a.grupo}`, lectura: statsAlumno(a, sems, estado.califs, idx, om).prom ?? null }));
    await tabEIA({ db, panel, aviso, abrirModal, imprimir, matricula, plat, reportesDe: (nombre, g) => porNombre[normal(nombre).replace(/\s+/g, ' ') + '|' + g] || 0 });
  } catch (e) { console.error(e); panel.innerHTML = '<div class="tarjeta"><p>No se pudieron cargar los resultados. Recarga la página.</p></div>'; }
}
function cvCargar(tab, fn) {
  const falta = [];
  if (!incA.lista) falta.push(cargarIncidencias());
  if (!contA.mapa) falta.push(cargarContactos().catch(e => { console.warn(e); contA.mapa = {}; }));
  if (!falta.length) return true;
  $('#panel').innerHTML = '<div class="tarjeta"><p class="cargando">Cargando…</p></div>';
  Promise.all(falta).then(() => { if (estado.pestana === tab) panelDirectivo(); }).catch(errorInc);
  return false;
}
// Historial de mensajes por familia (en el documento de contactos del alumno).
async function registrarMsg(curp, m) {
  if (!curp) return null;
  const x = { id: nuevoToken().slice(0, 10), t: new Date().toISOString(), por: estado.config?.subdirector || 'Subdirección', ...m };
  const c = ((contA.mapa ||= {})[curp] ||= {}); c.msgs = [...(c.msgs || []), x];
  try { await setDoc(doc(db, 'contactos', curp), { msgs: c.msgs }, { merge: true }); } catch (e) { console.error(e); aviso('El mensaje se abrió, pero no se pudo guardar en el historial.', true); }
  return x;
}
async function anularMsg(curp, id) {
  const c = contA.mapa?.[curp]; const m = c?.msgs?.find(x => x.id === id); if (!m) return;
  c.msgs = c.msgs.filter(x => x.id !== id);
  try {
    await setDoc(doc(db, 'contactos', curp), { msgs: c.msgs }, { merge: true });
    for (const iid of m.inc || []) { const i = (incA.lista || []).find(z => z.id === iid); if (!i) continue;
      if (m.tipo === 'citatorio' && i.cita) { i.cita = { ...i.cita, enviado: '' }; await updateDoc(refInc(i), { cita: i.cita }); }
      if (m.tipo === 'reporte') { i.avisoFam = ''; await updateDoc(refInc(i), { avisoFam: '' }); } }
    bitacora('mensaje marcado como no enviado', m.alumno || curp); aviso('Listo: quedó como no enviado.');
  } catch (e) { errorInc(e); }
}
function todosMensajes() {
  const out = [], ligados = new Set();
  Object.entries(contA.mapa || {}).forEach(([curp, c]) => (c.msgs || []).forEach(m => { (m.inc || []).forEach(x => ligados.add(m.tipo + x)); out.push({ ...m, curp, alumno: m.alumno || c.alumno || '', g: m.g || (c.grado ? `${c.grado}${c.grupo}` : '') }); }));
  (incA.lista || []).forEach(i => {   // envíos anteriores al historial
    if (i.avisoFam && !ligados.has('reporte' + i.id)) out.push({ id: 'i' + i.id, t: i.avisoFam, tipo: 'reporte', alumno: nomInc(i), g: grpInc(i), curp: i.curp, inc: [i.id], viejo: true, resumen: (i.tipos || []).join(', ') });
    if (i.cita?.enviado && !ligados.has('citatorio' + i.id)) out.push({ id: 'c' + i.id, t: i.cita.enviado, tipo: 'citatorio', alumno: nomInc(i), g: grpInc(i), curp: i.curp, inc: [i.id], viejo: true, resumen: `Cita: ${fTab(i.cita.fecha)}, ${hora12(i.cita.hora)}` });
  });
  return out.sort((a, b) => (b.t || '').localeCompare(a.t || ''));
}
const filaCV = (i, extra = '') => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.6rem;align-items:center;flex-wrap:wrap">
  <span><button type="button" class="enlace-al" data-inc-exp="${esc(claveAl(i))}"><b>${esc(titulo(nomInc(i)))}</b></button> <small>· ${esc(grpInc(i).replace(/^(\d)/, '$1.° '))} · ${fCorta(i.fecha)} · ${esc(i.reporta || '—')}</small>${extra}</span>`;

document.addEventListener('click', e => { const r = $('#cv-q-res'); if (r && !e.target.closest('.cv-buscar')) r.hidden = true; });
// Pendientes que no son de una incidencia: el envío del mes al director y los reportes generales por vencer o vencidos.
function avisosHoyExtra(hoy) {
  if (!cvA.envios) cargarEnvios().then(() => { if (estado.pestana === 'cv-hoy') tabHoy(); });
  if (!repA.lista) cargarReportes().then(() => { if (estado.pestana === 'cv-hoy') tabHoy(); }).catch(() => { repA.lista = []; });
  const out = [], mes = mesPorEnviar();
  if (mes && cvA.envios && !(cvA.envios.mes || {})[mes]) out.push(`<p style="margin:.3rem 0">📬 Falta mandar al director los reportes de <b>${mesLargo(mes)}</b>. <button type="button" class="btn oro chico" id="hx-mes" data-mes="${mes}">Preparar los de ${MESES[+mes.slice(5) - 1]}</button></p>`);
  const SS = (incA.lista || []).filter(sinSegInc).sort((a, b) => ultMovInc(a).localeCompare(ultMovInc(b)));
  if (SS.length) out.push(`<p style="margin:.4rem 0 .2rem">⏰ <b>${SS.length} caso${SS.length === 1 ? '' : 's'} sin seguimiento</b> en más de ${DIAS_SIN_SEG} días hábiles. Pídeselo a quien reportó o al tutor:</p>
    ${SS.slice(0, 8).map(i => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${esc(titulo(nomInc(i)))}</b> <small>· ${gNomInc(grpInc(i))} · ${esConf(i) ? 'confidencial' : esc((i.tipos || []).join(', '))} · desde el ${fTab(ultMovInc(i))}${(i.pideSeg || []).length ? ` · ya se pidió ${i.pideSeg.length} ${i.pideSeg.length === 1 ? 'vez' : 'veces'}` : ''}</small></span><button type="button" class="btn linea chico" data-inc-pide="${i.id}">📲 Pedir seguimiento</button></div>`).join('')}${SS.length > 8 ? `<p class="ayuda">Y ${SS.length - 8} más: están marcados con ⏰ en Incidencias.</p>` : ''}`);
  const R = (repA.lista || []).filter(r => r.estado === 'abierto' && r.limite && r.limite <= sumarDias(hoy, 1));
  R.forEach(r => { const no = r.materias.filter(m => !(r.enviados || {})[m.id] && !/sin docente/i.test(m.docente || '')); if (!no.length) return;
    out.push(`<p style="margin:.3rem 0">📝 Reporte general de <b>${esc(titulo(r.alumno.nombre))}</b> (${r.alumno.grado}.° ${esc(r.alumno.grupo)}): ${r.limite < hoy ? `<b style="color:var(--rojo)">venció el ${fTab(r.limite)}</b>` : r.limite === hoy ? '<b>vence hoy</b>' : 'vence mañana'} · faltan ${no.length} maestro${no.length === 1 ? '' : 's'}. <button type="button" class="btn linea chico" data-hx-rep="${r.id}">Ver y recordarles</button></p>`); });
  return out.length ? `<div class="tarjeta" style="border-left:4px solid var(--oro, #E3B85C)"><h3 style="margin:0 0 .3rem">📌 También pendiente</h3>${out.join('')}${R.length > 1 ? '<div class="fila-btn" style="margin:.3rem 0 0"><button type="button" class="btn linea chico" id="hx-rg">¿Quién falta en todos los reportes generales?</button></div>' : ''}</div>` : '';
}
/* ---------- Seguimiento: concentrado de casos con sus pasos en colores (como el concentrado de calificaciones) ---------- */
// Cada caso tiene ocho pasos. Estado: ok (hecho), pe (en proceso), no (falta), na (no aplica).
const PASOS_SEG = [['fam', 'Familia', 'Familia avisada'], ['tut', 'Tutor', 'Tutor avisado'], ['rep', 'Reportó', 'Respuesta a quien reportó'], ['cit', 'Citatorio', 'Citatorio enviado'], ['cita', 'Cita', 'Cómo fue la cita'], ['mae', 'Maestro', 'Lo que anotó el maestro'], ['tan', 'Tutor anotó', 'Lo que anotó el tutor'], ['fin', 'Cerrado', 'Caso cerrado']];
const SEG_TXT = { ok: 'hecho', pe: 'en proceso', no: 'falta', na: 'no aplica' };
function pasosInc(i) {
  const hoy = hoyISO(), dias = habilesEntre(i.fecha || hoy, hoy), S = segBase(i), c = i.cita, R = responsablesInc(i);
  const repDoc = R.find(r => !r.tutor), tl = linkTutor(grpInc(i)), cerrado = estInc(i) === 'atendido';
  const P = {};
  P.fam = avisadoInc(i) ? ['ok'] : i.noAvisar ? ['na', 'No requiere aviso'] : cerrado ? ['na'] : [dias >= 1 ? 'no' : 'pe', 'Falta avisar a la familia'];
  P.tut = i.avisoTutor || i.tutorEnterado || reportaEsTutor(i) ? ['ok'] : incA.links && TUTORES[grpInc(i)] && linkTutor(grpInc(i)) ? ['pe', 'El tutor no ha marcado «Enterado»'] : i.omitir?.tutor ? ['na', 'No hizo falta'] : i.atiende === 'tutor' && TUTORES[grpInc(i)] ? ['no', 'Se turnó al tutor y no se le ha avisado'] : ['na', 'Opcional'];
  P.rep = !reportaExterno(i) ? ['na'] : i.avisoReporta ? ['ok'] : i.omitir?.rep ? ['na', 'No hizo falta'] : [cerrado || avisadoInc(i) ? 'no' : 'pe', `Falta contarle a ${titulo((i.reporta || '').split(' ')[0])} cómo va`];
  P.cit = !c ? ['na'] : c.enviado || c.resultado ? ['ok'] : ['no', i.avisoFam ? 'Falta enviar el citatorio' : 'Falta avisar y citar a la familia'];
  P.cita = !c ? ['na'] : c.resultado === 'asistio' ? ['ok', 'La familia asistió'] : c.resultado === 'noasistio' ? ['no', `La familia no vino a la cita del ${fTab(c.fecha)}`] : c.resultado === 'reprogramada' ? ['pe', 'Se reprogramó'] : c.fecha < hoy ? ['no', `La cita fue el ${fTab(c.fecha)} y nadie anotó cómo fue`] : ['pe', `Cita el ${fTab(c.fecha)}`];
  P.mae = !repDoc ? ['na'] : S.some(a => a.docente || a.token === repDoc.lk.id) ? ['ok'] : cerrado ? ['na'] : [dias > DIAS_SIN_SEG ? 'no' : 'pe', `${repDoc.nom} no ha anotado qué hizo`];
  P.tan = !tl ? ['na', 'El tutor no tiene link'] : S.some(a => a.tutor) ? ['ok'] : cerrado ? ['na'] : [dias > DIAS_SIN_SEG ? 'no' : 'pe', `${titulo(TUTORES[grpInc(i)] || 'El tutor')} no ha anotado qué hizo`];
  P.fin = cerrado ? ['ok'] : sinSegInc(i) ? ['no', `Atorado: sin movimiento desde el ${fTab(ultMovInc(i))}`] : ['pe'];
  return P;
}
const celdaSeg = (i, k, P, chico) => { const [e, t] = P[k], lab = PASOS_SEG.find(x => x[0] === k);
  return `<button type="button" class="sg-c sg-${e}" data-sgc="${i.id}|${k}" title="${esc(`${lab[2]}: ${SEG_TXT[e]}${t ? '. ' + t : ''}`)}" aria-label="${esc(`${lab[2]}: ${SEG_TXT[e]}`)}">${chico ? (e === 'ok' ? '✓' : e === 'no' ? '!' : e === 'pe' ? '…' : '·') : esc(k === 'cita' && i.cita ? `Cita ${fTab(i.cita.fecha)}` : lab[1])}</button>`; };
function tabSeguimiento() {
  if (!cvCargar('cv-seg')) return;
  const p = $('#panel'), f = cvA.seg ||= { vista: 'caso', g: 'todos', m: 'todos', k: '', cerr: false, tabla: innerWidth >= 900, abierto: null };
  const todos = (incA.lista || []).filter(i => f.cerr || estInc(i) !== 'atendido').map(i => ({ i, P: pasosInc(i) }));
  const cuenta = k => todos.filter(x => x.P[k][0] === 'no').length;
  const met = [['', todos.length, `caso${todos.length === 1 ? '' : 's'} ${f.cerr ? 'en total' : 'abiertos'}`, ''], ['fam', cuenta('fam'), 'familias sin avisar', 'no'], ['cita', cuenta('cita'), 'citas sin resultado o sin asistir', 'no'], ['mae', cuenta('mae'), 'sin nota del maestro', 'no'], ['tan', cuenta('tan'), 'sin nota del tutor', 'no'], ['fin', cuenta('fin'), `atorados, más de ${DIAS_SIN_SEG} días`, 'no']];
  const maestros = [...new Set(todos.map(x => x.i.reporta).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  let L = todos.filter(x => (f.g === 'todos' || grpInc(x.i) === f.g) && (f.m === 'todos' || x.i.reporta === f.m) && (!f.k || x.P[f.k][0] === 'no'));
  // Casos del mismo alumno juntos; primero los alumnos con más pasos en rojo.
  const rojos = x => Object.values(x.P).filter(v => v[0] === 'no').length, porAl = {};
  L.forEach(x => (porAl[claveAl(x.i)] ||= []).push(x));
  L = Object.values(porAl).map(A => A.sort((a, b) => (b.i.fecha || '').localeCompare(a.i.fecha || ''))).sort((a, b) => b.reduce((n, x) => n + rojos(x), 0) - a.reduce((n, x) => n + rojos(x), 0) || nomInc(a[0].i).localeCompare(nomInc(b[0].i), 'es')).flat();
  const gs = [...new Set((incA.lista || []).map(grpInc).filter(Boolean))].sort();
  const leyenda = `<p class="sg-ley"><span class="sg-c sg-ok">hecho</span><span class="sg-c sg-pe">en proceso</span><span class="sg-c sg-no">falta</span><span class="sg-c sg-na">no aplica</span> <small>Toca una casilla para resolverla.</small></p>`;
  const detalle = i => f.abierto === i.id ? `<div class="sg-det">${filaInc(i, true)}</div>` : '';
  const motivo = i => esConf(i) ? 'Confidencial' : (i.tipos || []).join(', ') || 'Reporte';
  let cuerpo = '';
  if (f.vista === 'caso') {
    cuerpo = !L.length ? '<div class="tarjeta"><p class="vacio">✅ Nada que mostrar con estos filtros.</p></div>' : f.tabla
      ? `<div class="tarjeta sg-tab-wrap"><table class="sg-tab"><thead><tr><th>Alumno</th><th>Caso</th>${PASOS_SEG.map(([, c, l]) => `<th title="${esc(l)}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${L.map((x, n) => { const prev = L[n - 1], mismo = prev && claveAl(prev.i) === claveAl(x.i);
          return `<tr class="${mismo ? 'sg-mismo' : ''}"><td>${mismo ? '<small class="ayuda">↳ mismo alumno</small>' : `<button type="button" class="btn-texto sg-al" data-sga="${x.i.id}"><b>${esc(titulo(nomInc(x.i)))}</b></button><br><small>${gNomInc(grpInc(x.i))}</small>`}</td>
            <td><button type="button" class="btn-texto" data-sga="${x.i.id}" style="text-align:left">${esc(motivo(x.i))}</button><br><small>${esc(x.i.reporta || '—')} · ${fTab(x.i.fecha)}</small></td>${PASOS_SEG.map(([k]) => `<td>${celdaSeg(x.i, k, x.P, true)}</td>`).join('')}</tr>${f.abierto === x.i.id ? `<tr><td colspan="${PASOS_SEG.length + 2}">${detalle(x.i)}</td></tr>` : ''}`; }).join('')}</tbody></table></div>`
      : L.map((x, n) => { const prev = L[n - 1], mismo = prev && claveAl(prev.i) === claveAl(x.i);
          return `<div class="tarjeta sg-caso${mismo ? ' sg-mismo' : ''}"><div style="display:flex;justify-content:space-between;gap:.5rem"><button type="button" class="btn-texto sg-al" data-sga="${x.i.id}"><b>${esc(titulo(nomInc(x.i)))}</b></button><small>${gNomInc(grpInc(x.i))}</small></div>
          <p class="sg-sub">${esc(motivo(x.i))} · reportó ${esc(x.i.reporta || '—')}${x.i.asignatura ? ` (${esc(x.i.asignatura)})` : ''} · ${fTab(x.i.fecha)}</p>
          <div class="sg-pasos">${PASOS_SEG.map(([k]) => celdaSeg(x.i, k, x.P, false)).join('')}</div>${detalle(x.i)}</div>`; }).join('');
  } else {
    // Por maestro o por grupo: qué debe cada quien, con un solo mensaje para pedirle todo.
    const deudas = [];
    if (f.vista === 'maestro') {
      const por = {}; L.forEach(x => { const r = responsablesInc(x.i).find(y => !y.tutor); if (!r) return; const falta = [x.P.cita[0] === 'no' && x.i.cita && !x.i.cita.resultado ? `cómo fue la cita del ${fTab(x.i.cita.fecha)}` : '', x.P.mae[0] === 'no' ? 'qué hizo con el caso' : ''].filter(Boolean); if (!falta.length) return; (por[r.lk.id] ||= { r, I: [] }).I.push({ i: x.i, falta }); });
      deudas.push(...Object.values(por).sort((a, b) => b.I.length - a.I.length));
    } else {
      const por = {}; L.forEach(x => { const g = grpInc(x.i), tl = linkTutor(g); if (!tl || x.P.tan[0] !== 'no') return; (por[g] ||= { r: { nom: titulo(TUTORES[g] || tl.maestro), lk: tl, tutor: true, donde: '«Mi grupo»' }, g, I: [] }).I.push({ i: x.i, falta: ['qué hizo como tutor(a)'] }); });
      deudas.push(...Object.values(por).sort((a, b) => a.g.localeCompare(b.g)));
    }
    cuerpo = `<div class="tarjeta">${deudas.length ? deudas.map((d, k) => `<div class="rep-fila" style="display:block"><div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${esc(d.r.nom)}</b> <small>· ${d.g ? `tutor(a) de ${gNomInc(d.g)}` : 'reportó'} · ${d.I.length} caso${d.I.length === 1 ? '' : 's'} pendiente${d.I.length === 1 ? '' : 's'}</small></span><button type="button" class="btn oro chico" data-sgp="${k}">📲 Pedirle todo</button></div>
      <ul class="sg-deuda">${d.I.map(({ i, falta }) => `<li><button type="button" class="btn-texto" data-ir-al="${esc(claveAl(i))}">${esc(titulo(nomInc(i)))}</button> <small>(${gNomInc(grpInc(i))}, ${fTab(i.fecha)}): falta ${esc(falta.join(' y '))}${(i.pideSeg || []).length ? ` · ya se pidió ${i.pideSeg.length} ${i.pideSeg.length === 1 ? 'vez' : 'veces'}` : ''}</small></li>`).join('')}</ul></div>`).join('') : `<p class="vacio">✅ ${f.vista === 'maestro' ? 'Ningún maestro debe anotaciones' : 'Ningún tutor debe anotaciones'} con estos filtros.</p>`}</div>`;
    cvA.segDeudas = deudas;
  }
  p.innerHTML = `<div class="tarjeta"><h2>📋 Seguimiento de casos</h2>
    <div class="sg-met">${met.map(([k, n, t, c]) => `<button type="button" class="sg-m${f.k === k && k ? ' sel' : ''}" data-sgk="${k}"><b${n && c ? ' style="color:var(--rojo)"' : ''}>${n}</b><span>${t}</span></button>`).join('')}</div>
    <div class="fila-btn" style="margin:.6rem 0 .2rem">${[['caso', 'Por caso'], ['maestro', 'Por maestro'], ['grupo', 'Por grupo (tutores)']].map(([k, t]) => `<button type="button" class="btn ${f.vista === k ? 'oro' : 'linea'} chico" data-sgv="${k}">${t}</button>`).join('')}${f.vista === 'caso' ? `<button type="button" class="btn linea chico" id="sg-tabla">${f.tabla ? '🗂️ Ver en tarjetas' : '📊 Ver en tabla'}</button>` : ''}<button type="button" class="btn linea chico" id="sg-imp">🖨️ Imprimir</button></div>
    <div class="rp-nums"><div class="campo"><label for="sg-g">Grupo</label><select id="sg-g"><option value="todos">Todos</option>${gs.map(g => `<option value="${g}" ${f.g === g ? 'selected' : ''}>${gNomInc(g)}</option>`).join('')}</select></div>
      <div class="campo"><label for="sg-mm">Quién reportó</label><select id="sg-mm"><option value="todos">Todos</option>${maestros.map(m => `<option ${f.m === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div></div>
    <label class="check"><input type="checkbox" id="sg-cerr" ${f.cerr ? 'checked' : ''}> Ver también los casos cerrados</label>
    ${f.k ? `<p style="margin:.3rem 0 0">Mostrando solo: <b>${esc(met.find(m => m[0] === f.k)[2])}</b> <button type="button" class="btn-texto" id="sg-quitar" style="color:var(--corteza)">quitar filtro</button></p>` : ''}
    ${f.vista === 'caso' ? leyenda : ''}</div>${cuerpo}`;
  const aqui = () => { if (estado.pestana === 'cv-seg') tabSeguimiento(); };
  p.querySelectorAll('[data-sgk]').forEach(b => b.addEventListener('click', () => { f.k = f.k === b.dataset.sgk ? '' : b.dataset.sgk; f.vista = 'caso'; aqui(); }));
  p.querySelectorAll('[data-sgv]').forEach(b => b.addEventListener('click', () => { f.vista = b.dataset.sgv; if (f.vista !== 'caso') f.k = ''; aqui(); }));
  $('#sg-tabla')?.addEventListener('click', () => { f.tabla = !f.tabla; aqui(); });
  $('#sg-quitar')?.addEventListener('click', () => { f.k = ''; aqui(); });
  $('#sg-g').addEventListener('change', e => { f.g = e.target.value; aqui(); });
  $('#sg-mm').addEventListener('change', e => { f.m = e.target.value; aqui(); });
  $('#sg-cerr').addEventListener('change', e => { f.cerr = e.target.checked; aqui(); });
  $('#sg-imp').addEventListener('click', () => imprimirSeguimiento(L));
  p.querySelectorAll('[data-sga]').forEach(b => b.addEventListener('click', () => { f.abierto = f.abierto === b.dataset.sga ? null : b.dataset.sga; const y = scrollY; aqui(); scrollTo(0, y); }));
  p.querySelectorAll('[data-sgc]').forEach(b => b.addEventListener('click', () => accionPaso(...b.dataset.sgc.split('|'), aqui)));
  p.querySelectorAll('[data-sgp]').forEach(b => b.addEventListener('click', () => pedirTodo(cvA.segDeudas[+b.dataset.sgp], aqui)));
  ligarIrAl(p); ligarBotonesInc(p, () => { cerrarModal(); aqui(); });
}
// Tocar una casilla: hace lo que falta en ese paso (o abre el caso si ya está hecho).
function accionPaso(id, k, alVolver) {
  const i = (incA.lista || []).find(z => z.id === id); if (!i) return;
  const e = pasosInc(i)[k][0];
  if (e === 'ok' || e === 'na') { cvA.seg.abierto = id; alVolver(); return; }
  if (k === 'fam') return enviarAFamilia([i], alVolver);
  if (k === 'tut') return avisarTutor(i, alVolver);
  if (k === 'rep') return avisarReporta(i, alVolver);
  if (k === 'cit') return enviarCitatorio(i, alVolver);
  if (k === 'cita') return abrirModal('Cómo fue la cita', `<p>${esc(pasosInc(i).cita[1] || '')}</p><div class="fila-btn"><button type="button" class="btn oro" id="pc-yo">Anotarlo yo</button><button type="button" class="btn linea" id="pc-pide">📲 Pedírselo a quien citó</button></div>`), $('#pc-yo').addEventListener('click', () => formCita(i, alVolver, true)), $('#pc-pide').addEventListener('click', () => pedirSeguimiento(i, alVolver));
  if (k === 'mae' || k === 'tan') return pedirSeguimiento(i, alVolver);
  if (k === 'fin') return formAtencion(i, alVolver);
}
// Un solo mensaje con todos los casos pendientes de un maestro o tutor.
async function pedirTodo(d, alVolver) {
  const txt = `Estimado(a) maestro(a) ${d.r.nom}: le pido por favor anotar el seguimiento de ${d.I.length === 1 ? 'este caso' : `estos ${d.I.length} casos`}. En su link, entre a ${d.r.donde} y toque «Registrar lo que hice» en cada uno${d.r.tutor ? '' : ' (si hubo cita, también «Anotar cómo fue la cita»)'}:\n\n${d.I.map(({ i, falta }) => `• *${titulo(nomInc(i))}*, ${gNomInc(grpInc(i))}, reporte del ${fTab(i.fecha)}: falta ${falta.join(' y ')}.`).join('\n')}\n\n${urlLinkPersonal(d.r.lk.id)}\n\nQueda en el expediente de cada alumno con su nombre. Gracias.\n${estado.config?.subdirector || 'Subdirección'}`;
  await cargarTelPersonal(); abrirWA(d.r.nom, txt);
  const t = new Date().toISOString();
  for (const { i } of d.I) { const ps = [...(i.pideSeg || []), { t, a: d.r.nom }]; try { await updateDoc(refInc(i), { pideSeg: ps }); i.pideSeg = ps; } catch (e) { console.warn(e); } }
  bitacora('se pidió seguimiento de varios casos', `${d.r.nom} (${d.I.length})`); aviso(`Mensaje listo para ${d.r.nom}. Quedó registrado que se le pidió.`); alVolver();
}
function imprimirSeguimiento(L) {
  const sim = { ok: '✓', pe: '…', no: '✗', na: '—' };
  imprimir(`<section class="hoja-imp rg">${cabEscuela()}<h1>Seguimiento de casos</h1><p>Al ${fechaLarga(new Date())} · ${L.length} caso${L.length === 1 ? '' : 's'}. ✓ hecho · … en proceso · ✗ falta · — no aplica.</p>
    <table style="font-size:8.5pt"><thead><tr><th>Alumno</th><th>Caso</th>${PASOS_SEG.map(([, c]) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${L.map(x => `<tr><td class="izq">${esc(titulo(nomInc(x.i)))}<br>${gNomInc(grpInc(x.i))}</td><td class="izq">${esc(esConf(x.i) ? 'Confidencial' : (x.i.tipos || []).join(', '))}<br>${esc(x.i.reporta || '—')}, ${fTab(x.i.fecha)}</td>${PASOS_SEG.map(([k]) => `<td>${sim[x.P[k][0]]}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`);
}
/* ---------- Respuestas de la familia: lo que contestan por WhatsApp queda en el expediente ---------- */
const TIPOS_RESP = [['enterado', 'Confirmó de enterado'], ['asiste', 'Confirmó que asistirá a la cita'], ['noasiste', 'Dijo que no puede asistir'], ['otra', 'Otra respuesta']];
async function revisarCompartido() {
  let t = ''; try { t = sessionStorage.getItem('rye_compartido') || ''; sessionStorage.removeItem('rye_compartido'); } catch { /* */ }
  if (!t || estado.rol !== 'directivo') return;
  try { if (!incA.lista) await cargarIncidencias(); if (!contA.mapa) await cargarContactos(); } catch (e) { console.warn(e); }
  formRespuesta(t, null);
}
// Propone de qué alumno es: por el teléfono que venga en el texto, por el nombre del contacto o por el nombre del alumno.
function sugerirAlumnos(t) {
  const n = normal(t), out = new Map(), M = contA.mapa || {};
  const tels = (t.replace(/[\s()-]/g, '').match(/\d{10,13}/g) || []).map(x => x.slice(-10));
  Object.entries(M).forEach(([curp, c]) => { if (tels.some(x => x === soloDig(c.tel).slice(-10) || x === soloDig(c.tel2).slice(-10))) out.set(curp, 'por su teléfono'); });
  const rem = (t.match(/\]\s*([^:\n]{2,40}):/) || [])[1];
  Object.entries(M).forEach(([curp, c]) => { if (out.has(curp)) return; const tw = palNom(c.tutor || ''), aw = palNom(c.alumno || '');
    if (tw.length >= 2 && tw.every(w => n.includes(w))) out.set(curp, 'por el nombre del papá o la mamá');
    else if (aw.length >= 2 && aw.slice(0, 2).every(w => n.includes(w))) out.set(curp, 'por el nombre del alumno'); });
  if (rem) buscarAlumnos(rem, 4).forEach(x => { if (!out.has(x.k)) out.set(x.k, `por «${rem.trim()}»`); });
  return [...out.entries()].slice(0, 5).map(([k, por]) => { const a = estado.alumnos.find(x => x.curp === k), c = M[k]; return { k, por, nom: a ? nombreCompleto(a) : c?.alumno || k, g: a ? `${a.grado}${a.grupo}` : c?.grado ? `${c.grado}${c.grupo}` : '' }; });
}
function formRespuesta(texto, kPre) {
  // WhatsApp, al compartir varios mensajes, pone «[5/12/26, 8:15 p. m.] Nombre: mensaje»: de ahí se toma la fecha.
  const mf = texto.match(/\[(\d{1,2})\/(\d{1,2})\/(\d{2,4})/), fecha = mf ? `${mf[3].length === 2 ? '20' + mf[3] : mf[3]}-${mf[2].padStart(2, '0')}-${mf[1].padStart(2, '0')}` : hoyISO();
  let k = kPre; const sug = kPre ? [] : sugerirAlumnos(texto);
  if (!k && sug.length === 1) k = sug[0].k;
  abrirModal('📩 Respuesta de la familia', `<div class="campo"><label for="rf-t">Lo que contestó la familia</label><textarea id="rf-t" rows="4" maxlength="2000" placeholder="Pega aquí lo que contestó la mamá o el papá">${esc(texto)}</textarea></div>
    <div class="campo"><label>¿De qué alumno?</label><div id="rf-al"></div>
      ${sug.length > 1 ? `<div class="busq-lista">${sug.map(x => `<button type="button" class="busq-fila" data-rf-k="${esc(x.k)}"><b>${esc(titulo(x.nom))}</b><span>${gNomInc(x.g)} · ${esc(x.por)}</span></button>`).join('')}</div>` : ''}
      <input type="search" id="rf-q" placeholder="Buscar al alumno por nombre o apellido" autocomplete="off" style="width:100%;margin-top:.4rem"><div id="rf-res" class="busq-lista"></div></div>
    <div class="rp-nums"><div class="campo"><label for="rf-tipo">¿Qué respondió?</label><select id="rf-tipo">${TIPOS_RESP.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
      <div class="campo"><label for="rf-f">Fecha</label><input type="date" id="rf-f" value="${fecha}" max="${hoyISO()}"></div></div>
    <fieldset class="campo" id="rf-inc-c" hidden style="border:0;padding:0"><legend style="font-weight:700">¿Sobre qué reportes? <small class="ayuda">(puedes marcar varios)</small></legend><div id="rf-inc"></div></fieldset>
    <div class="fila-btn"><button type="button" class="btn oro" id="rf-ok">Guardar en el expediente</button></div>`);
  const pintarAl = () => {
    const a = estado.alumnos.find(x => x.curp === k), L = (incA.lista || []).filter(i => claveAl(i) === k).sort((x, y) => (y.fecha || '').localeCompare(x.fecha || ''));
    const nom = a ? nombreCompleto(a) : L[0] ? nomInc(L[0]) : contA.mapa?.[k]?.alumno || '';
    $('#rf-al').innerHTML = k ? `<p style="margin:.2rem 0"><b>✓ ${esc(titulo(nom))}</b> ${a ? `<small>· ${a.grado}.° ${esc(a.grupo)}</small>` : ''} <button type="button" class="btn-texto" id="rf-cambiar" style="color:var(--corteza)">cambiar</button></p>` : '<p class="ayuda" style="margin:.2rem 0">Escoge al alumno.</p>';
    $('#rf-cambiar')?.addEventListener('click', () => { k = null; pintarAl(); $('#rf-q').focus(); });
    // Vienen marcados todos los reportes abiertos: la respuesta de la familia suele ser sobre todo lo pendiente.
    const ab = L.filter(i => estInc(i) !== 'atendido');
    $('#rf-inc-c').hidden = !L.length;
    $('#rf-inc').innerHTML = `${ab.length > 1 ? `<div class="fila-btn" style="margin:.1rem 0 .3rem"><button type="button" class="btn-texto" data-rf-todos="1" style="color:var(--corteza)">Marcar todos los abiertos</button> · <button type="button" class="btn-texto" data-rf-todos="0" style="color:var(--corteza)">Ninguno</button></div>` : ''}${L.slice(0, 15).map(i => `<label class="check"><input type="checkbox" data-rf-inc="${i.id}" ${estInc(i) !== 'atendido' ? 'checked' : ''}> ${fTab(i.fecha)} · ${esc(esConf(i) ? 'confidencial' : (i.tipos || []).join(', ') || 'reporte')}${i.cita && !i.cita.resultado ? ` · cita ${fTab(i.cita.fecha)}` : ''}${estInc(i) === 'atendido' ? ' (cerrado)' : ''}</label>`).join('')}`;
    $('#rf-inc').querySelectorAll('[data-rf-todos]').forEach(b => b.addEventListener('click', () => $('#rf-inc').querySelectorAll('[data-rf-inc]').forEach(ch => { const i = L.find(z => z.id === ch.dataset.rfInc); ch.checked = b.dataset.rfTodos === '1' && estInc(i) !== 'atendido'; })));
  };
  pintarAl();
  document.querySelectorAll('[data-rf-k]').forEach(b => b.addEventListener('click', () => { k = b.dataset.rfK; pintarAl(); }));
  $('#rf-q').addEventListener('input', e => { $('#rf-res').innerHTML = buscarAlumnos(e.target.value, 6).map(filaBusq).join(''); $('#rf-res').querySelectorAll('[data-ir-al]').forEach(b => b.addEventListener('click', () => { k = b.dataset.irAl; $('#rf-res').innerHTML = ''; e.target.value = ''; pintarAl(); })); });
  $('#rf-ok').addEventListener('click', async ev => {
    const t = $('#rf-t').value.trim(), tipo = $('#rf-tipo').value, f = $('#rf-f').value || hoyISO(), ids = [...document.querySelectorAll('[data-rf-inc]:checked')].map(x => x.dataset.rfInc);
    if (!k) { aviso('Escoge de qué alumno es la respuesta.', true); return; }
    if (t.length < 2) { aviso('Escribe o pega lo que contestó la familia.', true); return; }
    const I = ids.map(id => (incA.lista || []).find(z => z.id === id)).filter(Boolean), curp = estado.alumnos.find(x => x.curp === k)?.curp || I.find(i => i.curp)?.curp || (contA.mapa?.[k] ? k : '');
    if (!curp && !I.length) { aviso('Este alumno no está ligado a la lista; marca el reporte al que corresponde.', true); return; }
    ev.target.disabled = true; const tipoTxt = TIPOS_RESP.find(x => x[0] === tipo)[1];
    try {
      if (curp) { const c = contA.mapa?.[curp] || {}, r = { id: Date.now().toString(36), fecha: f, t: new Date().toISOString(), tipo, texto: t.slice(0, 2000), inc: I.map(i => i.id) };
        const resp = [...(c.resp || []), r]; await setDoc(doc(db, 'contactos', curp), { resp }, { merge: true }); (contA.mapa ||= {})[curp] = { ...c, resp }; }
      for (const i of I) { const an = { fecha: f, quien: '', que: `${tipoTxt}: «${t.slice(0, 600)}»`, enterado: '', docentes: false, familia: true, autor: 'La familia', rol: 'respondió por WhatsApp' };
        const upd = { seg: [...segBase(i), an] }; if (i.cita && !i.cita.resultado && tipo === 'asiste') upd.cita = { ...i.cita, confirmada: f };
        await updateDoc(refInc(i), upd); Object.assign(i, upd); }
      bitacora('respuesta de la familia guardada', k); cerrarModal(); aviso(`Guardado en el expediente${I.length ? ` y en ${I.length} reporte${I.length === 1 ? '' : 's'}` : ''}: ${tipoTxt.toLowerCase()}.`); irAlumno(k);
    } catch (e) { console.error(e); ev.target.disabled = false; aviso('No se pudo guardar. Revisa tu conexión.', true); }
  });
}
/* ---------- Indicadores: gráficas para el CTE y la supervisión ---------- */
const barraH = (L, max, col = '#B8862B') => `<div class="ind-barras">${L.map(([t, n, sub]) => `<div class="ind-bar"><span title="${esc(t)}">${esc(t)}</span><div><i style="width:${max ? Math.max(2, Math.round(n / max * 100)) : 0}%;background:${col}"></i></div><b>${n}${sub ? ` <small>${esc(sub)}</small>` : ''}</b></div>`).join('')}</div>`;
const barrasV = (L, col = '#16213f') => { const max = Math.max(1, ...L.map(x => x[1])); return `<div class="ind-col">${L.map(([t, n]) => `<div class="ind-c"><b>${n || ''}</b><i style="height:${Math.round(n / max * 100)}%;background:${col}"></i><span>${esc(t)}</span></div>`).join('')}</div>`; };
const promInd = A => A.length ? A.reduce((a, b) => a + b, 0) / A.length : null;
function datosIndicadores(d, h) {
  const T = (incA.lista || []).filter(i => i.fecha && i.fecha >= d && i.fecha <= h), hoy = hoyISO();
  const porAl = {}; T.forEach(i => (porAl[claveAl(i)] ||= []).push(i));
  const cuenta = f => { const o = {}; T.forEach(i => [].concat(f(i)).forEach(k => { if (k) o[k] = (o[k] || 0) + 1; })); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const avisadas = T.filter(i => avisadoInc(i)), dAviso = avisadas.map(i => habilesEntre(i.fecha, fLoc(i.avisoFam || i.cita?.enviado) || i.fecha));
  const cerr = T.filter(i => estInc(i) === 'atendido'), dCierre = cerr.map(i => habilesEntre(i.fecha, ultMovInc(i) || i.fecha));
  const H = T.flatMap(i => i.cita?.hist || []), asis = H.filter(x => x.resultado === 'asistio').length, noAs = H.filter(x => x.resultado === 'noasistio').length;
  // Casos que mejoran: alumnos cuya familia fue avisada y que no volvieron a tener reporte en los 30 días siguientes (solo si ya pasaron 30 días).
  const ev = Object.values(porAl).map(I => { const a = I.filter(i => avisadoInc(i)).map(i => fLoc(i.avisoFam || i.cita?.enviado) || i.fecha).sort()[0]; if (!a || sumarDias(a, 30) > hoy) return null;
    return !(incA.lista || []).some(i => claveAl(i) === claveAl(I[0]) && i.fecha > a && i.fecha <= sumarDias(a, 30)); }).filter(x => x !== null);
  const semanas = {}; T.forEach(i => { const l = semanaDe(i.fecha); semanas[l] = (semanas[l] || 0) + 1; });
  const sems = []; for (let l = semanaDe(d < INICIO_CICLO ? INICIO_CICLO : d); l <= h && l <= hoy; l = sumarDias(l, 7)) sems.push([`${fISO(l).getDate()}/${fISO(l).getMonth() + 1}`, semanas[l] || 0]);
  const meses = {}; T.forEach(i => { const m = i.fecha.slice(0, 7); meses[m] = (meses[m] || 0) + 1; });
  const horas = {}; T.filter(i => i.hora).forEach(i => { const x = +i.hora.slice(0, 2); horas[x] = (horas[x] || 0) + 1; });
  return { T, porAl, avisadas, dAviso, cerr, dCierre, asis, noAs, ev, sems, meses, horas, cuenta,
    reinc: Object.values(porAl).filter(I => I.length >= 3).sort((a, b) => b.length - a.length) };
}
function tabIndicadores() {
  if (!cvCargar('cv-ind')) return;
  const p = $('#panel'), hoy = hoyISO(), st = cvA.ind ||= { tipo: 'ciclo', mes: hoy.slice(0, 7), d: INICIO_CICLO, h: hoy };
  const meses = MESES_CICLO.filter(x => x <= hoy.slice(0, 7));
  const P = periodoDe(st.tipo, hoy, st.mes, st.d, st.h), d = P.d || INICIO_CICLO, h = P.h === '9999' ? hoy : P.h > hoy ? hoy : P.h;
  const X = datosIndicadores(d, h), n = X.T.length, nAl = Object.keys(X.porAl).length, r1d = v => v == null ? '—' : (Math.round(v * 10) / 10).toString();
  const pct = (a, b) => b ? `${Math.round(a / b * 100)}%` : '—';
  const porGrupo = X.cuenta(i => grpInc(i)).filter(([g]) => g).sort((a, b) => a[0].localeCompare(b[0])).map(([g, k]) => [gNomInc(g), k, `${pct(X.T.filter(i => grpInc(i) === g && estInc(i) === 'atendido').length, k)} cerrados`]);
  const porTipo = X.cuenta(i => esConf(i) ? 'Confidencial' : (i.tipos || ['Otro'])).map(([t, k]) => [t, k]);
  const porQuien = X.cuenta(i => i.reporta || 'Sin nombre').slice(0, 12).map(([t, k]) => [titulo(t), k]);
  const porMes = Object.entries(X.meses).sort().map(([m, k]) => [MESES[+m.slice(5) - 1].slice(0, 3), k]);
  const porHora = Object.entries(X.horas).sort((a, b) => a[0] - b[0]).map(([hh, k]) => [hora12(`${String(hh).padStart(2, '0')}:00`).replace(':00', ''), k]);
  const kpi = (v, t, sub = '', mal = false) => `<div class="ind-k"><b${mal ? ' style="color:var(--rojo)"' : ''}>${v}</b><span>${t}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const mej = X.ev.filter(Boolean).length;
  p.innerHTML = `<div class="tarjeta"><h2>📈 Indicadores de convivencia</h2>
    <div class="rp-nums"><div class="campo"><label for="ind-per">Periodo</label><select id="ind-per">${[['ciclo', 'Todo el ciclo'], ['mes', 'Un mes'], ['tri1', 'Primer trimestre'], ['tri2', 'Segundo trimestre'], ['tri3', 'Tercer trimestre'], ['semana', 'Esta semana'], ['rango', 'De una fecha a otra']].map(([k, t]) => `<option value="${k}" ${st.tipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="campo" ${st.tipo === 'mes' ? '' : 'hidden'}><label for="ind-mes">Mes</label><select id="ind-mes">${meses.map(m => `<option value="${m}" ${st.mes === m ? 'selected' : ''}>${mesLargo(m)}</option>`).join('')}</select></div></div>
    <div class="rp-nums" ${st.tipo === 'rango' ? '' : 'hidden'}><div class="campo"><label for="ind-d">Desde</label><input type="date" id="ind-d" value="${st.d}" max="${hoy}"></div><div class="campo"><label for="ind-h">Hasta</label><input type="date" id="ind-h" value="${st.h}" max="${hoy}"></div></div>
    <p class="ayuda" style="margin:.2rem 0 0">Reportes ${esc(rangoNom(d, h))}. <button type="button" class="btn linea chico" id="ind-imp">🖨️ Imprimir para el CTE</button></p></div>
  <div id="ind-hoja">
  <div class="tarjeta"><h3 style="margin:0 0 .5rem">En números</h3><div class="ind-ks">
    ${kpi(n, 'reportes')}${kpi(nAl, 'alumnos con reporte')}${kpi(X.reinc.length, 'alumnos con tres o más', '', X.reinc.length > 0)}
    ${kpi(pct(X.avisadas.length, n), 'familias avisadas')}${kpi(r1d(promInd(X.dAviso)), 'días hábiles para avisar', 'promedio')}${kpi(pct(X.cerr.length, n), 'casos cerrados')}
    ${kpi(r1d(promInd(X.dCierre)), 'días hábiles para cerrar', 'promedio')}${kpi(X.asis + X.noAs ? pct(X.asis, X.asis + X.noAs) : '—', 'asistencia a citas', `${X.asis} vinieron, ${X.noAs} no`)}${kpi(X.ev.length ? pct(mej, X.ev.length) : '—', 'casos que mejoran', X.ev.length ? `${mej} de ${X.ev.length} sin nuevo reporte en 30 días tras avisar` : 'aún no hay casos de más de 30 días')}
  </div></div>
  ${n ? `<div class="tarjeta"><h3 style="margin:0 0 .5rem">Reportes por semana</h3>${barrasV(X.sems)}</div>
  ${porMes.length > 1 ? `<div class="tarjeta"><h3 style="margin:0 0 .5rem">Comparativo por mes</h3>${barrasV(porMes, '#B8862B')}</div>` : ''}
  <div class="tarjeta"><h3 style="margin:0 0 .5rem">Por grupo</h3>${barraH(porGrupo, Math.max(...porGrupo.map(x => x[1]), 1), '#16213f')}</div>
  <div class="tarjeta"><h3 style="margin:0 0 .5rem">Por tipo de conducta</h3>${barraH(porTipo, porTipo[0]?.[1], '#A84B2F')}</div>
  <div class="tarjeta"><h3 style="margin:0 0 .5rem">Quién reporta</h3>${barraH(porQuien, porQuien[0]?.[1], '#2E6B4F')}</div>
  ${porHora.length ? `<div class="tarjeta"><h3 style="margin:0 0 .5rem">A qué hora pasan</h3>${barrasV(porHora, '#6B4FA0')}</div>` : ''}
  ${X.reinc.length ? `<div class="tarjeta"><h3 style="margin:0 0 .5rem">Alumnos con tres reportes o más</h3>${barraH(X.reinc.slice(0, 15).map(I => [`${titulo(nomInc(I[0]))} (${gNomInc(grpInc(I[0]))})`, I.length]), X.reinc[0].length, '#A32D2D')}</div>` : ''}` : '<div class="tarjeta"><p class="vacio">No hay reportes en este periodo.</p></div>'}
  </div>`;
  const aqui = () => tabIndicadores();
  $('#ind-per').addEventListener('change', e => { st.tipo = e.target.value; aqui(); });
  $('#ind-mes')?.addEventListener('change', e => { st.mes = e.target.value; aqui(); });
  $('#ind-d')?.addEventListener('change', e => { st.d = e.target.value; aqui(); });
  $('#ind-h')?.addEventListener('change', e => { st.h = e.target.value; aqui(); });
  $('#ind-imp').addEventListener('click', () => imprimir(`<section class="hoja-imp rg ind-imp">${cabEscuela()}<h1>Indicadores de convivencia escolar</h1><p>Reportes ${esc(rangoNom(d, h))} · impreso el ${fechaLarga(new Date())}.</p>${$('#ind-hoja').innerHTML}</section>`));
}
/* ---------- Documentos: todo lo que se imprime o se manda a la Dirección y a los tutores ---------- */
// Registro de envíos mensuales al director (config/envios), para recordarlo en «Hoy».
async function cargarEnvios() { if (cvA.envios) return cvA.envios; if (cargarEnvios.p) return cargarEnvios.p; return cargarEnvios.p = (async () => { try { const s = await getDoc(doc(db, 'config', 'envios')); cvA.envios = s.exists() ? s.data() : {}; } catch (e) { console.warn(e); cvA.envios = {}; } return cvA.envios; })(); }
// Cada envío al director (todos los grupos) queda con su rango de fechas, para saber desde dónde sigue el próximo.
async function marcarEnvioDir(P, via) { const e = await cargarEnvios(), x = { d: P.d || INICIO_CICLO, h: P.h === '9999' ? hoyISO() : P.h, t: new Date().toISOString(), via };
  e.dir = [x, ...(e.dir || [])].slice(0, 12); try { await setDoc(doc(db, 'config', 'envios'), { dir: e.dir }, { merge: true }); } catch (y) { console.warn(y); } }
// Último concentrado entregado a cada tutor (se guarda en su link): rango y fecha de envío.
async function ultimosTutores() {
  if (cvA.ultTut) return cvA.ultTut; const out = {};
  await Promise.all(LISTA_GRUPOS.map(async ({ id: g }) => { const lk = linkTutor(g); if (!lk) return;
    try { const sn = await getDocs(collection(db, 'buzon', lk.id, 'conc')); const L = sn.docs.map(d => d.data()).sort((a, b) => (b.creado || '').localeCompare(a.creado || '')); if (L[0]) out[g] = L[0]; } catch (e) { console.warn(e); } }));
  return cvA.ultTut = out;
}
async function marcarEnvioMes(mes, via) { const e = await cargarEnvios(); (e.mes ||= {})[mes] = { t: new Date().toISOString(), via }; try { await setDoc(doc(db, 'config', 'envios'), { mes: e.mes }, { merge: true }); } catch (x) { console.warn(x); } }
// Mes que toca mandar: el actual desde el día 25, o el anterior durante la primera semana.
function mesPorEnviar() { const h = hoyISO(), d = +h.slice(8), m = h.slice(0, 7); if (d >= 25) return m; if (d <= 7) { const x = fISO(m + '-01'); x.setDate(0); return x.toLocaleDateString('en-CA').slice(0, 7); } return null; }
const mesLargo = m => { const [y, mo] = m.split('-').map(Number); return `${MESES[mo - 1]} de ${y}`; };
function tabDocs() {
  if (!cvCargar('cv-docs')) return;
  const p = $('#panel'), e = cvA.envios, hoy = hoyISO();
  if (!e) { cargarEnvios().then(() => { if (estado.pestana === 'cv-docs') tabDocs(); }); }
  const env = Object.entries(e?.mes || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 4);
  const tarjeta = (ic, t, d, btn, id) => `<div class="tarjeta doc-tar"><h3 style="margin:0 0 .2rem">${ic} ${t}</h3><p class="ayuda" style="margin:0 0 .5rem">${d}</p><button type="button" class="btn oro chico" id="${id}">${btn}</button></div>`;
  p.innerHTML = `<div class="tarjeta"><h2>Documentos</h2><p class="ayuda">Todo lo que se imprime o se manda a la Dirección, a los tutores y a los docentes. Todos salen en carta, con el logo de la escuela.</p>
    ${env.length ? `<p style="margin:.3rem 0 0">📬 Reportes del mes enviados al director: ${env.map(([m, v]) => `<b>${mesLargo(m)}</b> (${fTab(fLoc(v.t))})`).join(' · ')}</p>` : ''}</div>
  <div class="docs-rejilla">
    ${tarjeta('📄', 'Reportes para el director y los tutores', 'Por día, semana, mes, trimestre o todo el ciclo: quién reporta, qué pasó y qué ha hecho la escuela. En PDF, impreso o por WhatsApp; a cada tutor, solo su grupo.', 'Abrir', 'doc-parte')}
    ${tarjeta('📊', 'Concentrado de incidencias', 'Para todos los docentes (quién tiene reportes y de qué tipo, sin los hechos) o para el tutor de un grupo, con el detalle y su firma de recibido.', 'Abrir', 'doc-conc')}
    ${tarjeta('🗓️', 'Hoja semanal por grupo', 'La hoja de registro de la semana para cada grupo, con los pendientes de semanas anteriores.', 'Abrir', 'doc-sem')}
    ${tarjeta('📝', 'Reporte general: ¿quién falta?', 'Los reportes generales abiertos y qué maestros no han llenado, con su recordatorio personal por WhatsApp.', 'Abrir', 'doc-falta')}
    ${tarjeta('💾', 'Respaldo en Excel', 'Descarga en un archivo de Excel las incidencias, los contactos de las familias, los mensajes enviados, los reportes generales y el personal. Guárdalo cada mes.', 'Descargar respaldo', 'doc-resp')}
  </div>`;
  $('#doc-parte').addEventListener('click', () => parteDia(hoy));
  $('#doc-conc').addEventListener('click', () => concentradoInc());
  $('#doc-sem').addEventListener('click', () => hojaSemanalInc());
  $('#doc-falta').addEventListener('click', async e => { e.target.disabled = true; if (!repA.lista) await cargarReportes(); estado.pestana = 'reportes'; panelDirectivo(); setTimeout(() => pendientesReportes(), 50); });
  $('#doc-resp').addEventListener('click', e => respaldoExcel(e.target));
}

/* ---------- Respaldo en Excel: un archivo con una hoja por tema ---------- */
async function respaldoExcel(btn) {
  const tx = btn.textContent; btn.disabled = true; btn.textContent = 'Preparando…';
  try {
    const X = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm'), XL = X.utils || X.default.utils;
    if (!repA.lista) await cargarReportes();
    const { P } = await personasEscuela();
    const si = v => v ? 'Sí' : '', fh = iso => iso ? `${fTab(fLoc(iso))} ${hLoc(iso)}` : '';
    const inc = (incA.lista || []).slice().sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')).map(i => ({
      Fecha: i.fecha || '', Hora: i.hora ? hora12(i.hora) : '', Alumno: titulo(nomInc(i)), Grupo: gNomInc(grpInc(i)), Reporta: i.reporta || '', Cargo: i.cargoReporta || '', Asignatura: i.asignatura || '',
      Motivos: (i.tipos || []).join('; '), Gravedad: i.gravedad || '', Confidencial: si(esConf(i)), 'Qué pasó': i.hechos || '', Estado: estTxt(i),
      'Familia avisada': fh(i.avisoFam), 'Cita con la familia': i.cita ? `${i.cita.fecha} ${hora12(i.cita.hora)}` : '', 'Resultado de la cita': i.cita?.resultado ? RES_CITA[i.cita.resultado] || i.cita.resultado : '',
      'Tutor avisado': fh(i.avisoTutor), Seguimiento: anotInc(i).map(a => anotTxt(a)).join(' | ') }));
    const C = Object.entries(contA.mapa || {}).map(([curp, c]) => ({ Alumno: titulo(c.alumno || ''), Grupo: c.grado ? `${c.grado}.° ${c.grupo}` : '', 'Madre, padre o tutor': c.tutor || '', Parentesco: c.parentesco || '', Teléfono: c.tel || '', 'Otro teléfono': c.tel2 || '', 'Sin WhatsApp': si(c.sinWA), 'Número equivocado': si(c.malo), Nota: c.nota || '', CURP: curp }))
      .sort((a, b) => a.Grupo.localeCompare(b.Grupo) || a.Alumno.localeCompare(b.Alumno, 'es'));
    const Ms = todosMensajes().filter(m => !m.viejo).map(m => ({ Fecha: fLoc(m.t), Hora: m.t ? hLoc(m.t) : '', Alumno: titulo(m.alumno || ''), Grupo: m.g ? gNomInc(m.g) : '', Tipo: TIPO_MSG[m.tipo] || 'Mensaje', Medio: CANAL[m.canal || 'wa'], Resumen: m.resumen || '' }));
    const Rg = (repA.lista || []).map(r => { const no = r.materias.filter(m => !(r.enviados || {})[m.id]); return { Alumno: r.alumno.nombre, Grupo: `${r.alumno.grado}.° ${r.alumno.grupo}`, Creado: r.creadoISO || '', Entrega: r.limite || '', Estado: r.estado, 'Asignaturas llenas': r.materias.length - no.length, Total: r.materias.length, 'Faltan': no.map(m => `${m.materia} (${m.docente})`).join('; ') }; });
    const Pe = P.map(x => ({ Nombre: x.nom, WhatsApp: x.tel, Asignaturas: x.mats.map(m => `${m.mat} ${gNomInc(m.g)}`).join('; '), 'Tutor(a) de': x.tutor.map(gNomInc).join(', '), Link: x.link ? 'Sí' : 'No' }));
    const wb = XL.book_new();
    [['Incidencias', inc], ['Contactos de familias', C], ['Mensajes enviados', Ms], ['Reportes generales', Rg], ['Personal', Pe]].forEach(([n, d]) => {
      const ws = XL.json_to_sheet(d.length ? d : [{ Aviso: 'Sin datos' }]);
      ws['!cols'] = Object.keys(d[0] || { Aviso: 1 }).map(k => ({ wch: Math.min(60, Math.max(k.length + 2, ...d.slice(0, 200).map(r => String(r[k] ?? '').length + 1))) }));
      XL.book_append_sheet(wb, ws, n); });
    const out = (X.write || X.default.write)(wb, { bookType: 'xlsx', type: 'array' });
    descargar(`Respaldo Raíces y Estrellas ${hoyISO()}.xlsx`, new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    bitacora('respaldo en Excel descargado', `${inc.length} incidencias`); aviso('Respaldo descargado. Guárdalo en tu computadora o en Drive.');
  } catch (e) { console.error(e); aviso('No se pudo preparar el respaldo. Revisa tu conexión.', true); }
  btn.disabled = false; btn.textContent = tx;
}

/* ---------- Reportes de un periodo (día, semana, mes, trimestre o ciclo) para la Dirección y los tutores ---------- */
const TRI_NOM = ['primer', 'segundo', 'tercer'];
// Trimestres corridos: del primer lunes del trimestre al día antes de que empiece el siguiente.
const triRango = t => { const ini = SEMANAS.find(x => x.trimestre === t)?.inicio, sig = SEMANAS.find(x => x.trimestre === t + 1)?.inicio; return [ini, sig ? sumarDias(sig, -1) : '2027-07-31']; };
const rangoNom = (d, h) => d === h ? `del ${fechaLarga(fISO(d))}` : `del ${fISO(d).getDate()}${d.slice(0, 4) !== h.slice(0, 4) ? ` de ${MESES[fISO(d).getMonth()]} de ${d.slice(0, 4)}` : d.slice(5, 7) !== h.slice(5, 7) ? ` de ${MESES[fISO(d).getMonth()]}` : ''} al ${fechaLarga(fISO(h))}`;
function periodoDe(tipo, dia, mes, d = '', h = '') {
  if (tipo === 'rango') { const a = d || INICIO_CICLO, b = h && h >= a ? h : a; return { d: a, h: b, nom: rangoNom(a, b), archivo: `del ${a} al ${b}` }; }
  if (tipo === 'semana') { const l = semanaDe(dia), v = sumarDias(l, 4); return { d: l, h: sumarDias(l, 6), nom: `de la semana del ${fISO(l).getDate()}${l.slice(5, 7) === v.slice(5, 7) ? '' : ` de ${MESES[fISO(l).getMonth()]}`} al ${fechaLarga(fISO(v))}`, archivo: `semana del ${l}` }; }
  if (tipo === 'mes') { const [y, mo] = mes.split('-').map(Number); return { d: `${mes}-01`, h: `${mes}-31`, nom: `de ${MESES[mo - 1]} de ${y}`, archivo: `${MESES[mo - 1]} ${y}` }; }
  if (/^tri\d$/.test(tipo)) { const t = +tipo[3], [d, h] = triRango(t); return { d, h, nom: `del ${TRI_NOM[t - 1]} trimestre (ciclo escolar ${CICLO})`, archivo: `trimestre ${t}` }; }
  if (tipo === 'ciclo') return { d: '', h: '9999', nom: `de todo el ciclo escolar ${CICLO}`, archivo: `ciclo ${CICLO}` };
  return { d: dia, h: dia, uno: true, nom: `del ${fechaLarga(fISO(dia))}`, archivo: `del ${dia}` };
}
const enPer = (i, per) => (i.fecha || '') >= per.d && (i.fecha || '') <= per.h;
function modeloDia(per, gsel) {
  const L = (incA.lista || []).filter(i => enPer(i, per) && (gsel === 'todos' || grpInc(i) === gsel))
    .sort((a, b) => grpInc(a).localeCompare(grpInc(b)) || (a.fecha || '').localeCompare(b.fecha || '') || (a.hora || '').localeCompare(b.hora || '') || nomInc(a).localeCompare(nomInc(b), 'es'));
  const grupos = [...new Set(L.map(grpInc))].map(g => ({ g, G: L.filter(i => grpInc(i) === g) }));
  const T = { n: L.length, al: new Set(L.map(claveAl)).size, gr: grupos.length, fam: L.filter(avisadoInc).length, cit: L.filter(i => i.cita).length, at: L.filter(i => estInc(i) === 'atendido').length, conf: L.filter(esConf).length };
  return { per, dia: per.d, gsel, L, grupos, T };
}
const motivoDia = i => esConf(i) ? 'Confidencial' : (i.tipos || []).join('; ') || '—';
const reportaDia = i => `${i.reporta || '—'}${i.cargoReporta && i.cargoReporta !== 'Docente' ? ` (${i.cargoReporta})` : i.asignatura ? `, ${i.asignatura}` : ''}`;
const hechosDia = i => esConf(i) ? TXT_CONF : (i.hechos || '').trim() || '—';
const escuelaDia = i => [estTxt(i), ...anotInc(i).map(a => anotTxt(a))];
const tituloDia = m => `Reportes ${m.per.nom}${m.gsel === 'todos' ? '' : ` · ${gNomInc(m.gsel)}`}`;
// Un solo día: la hora; un periodo: la fecha y la hora.
const cuandoDia = (m, i) => m.per.uno ? (i.hora ? hora12(i.hora) : '—') : `${fTab(i.fecha)}${i.hora ? `, ${hora12(i.hora)}` : ''}`;
const cifrasDia = T => [[T.n, `reporte${T.n === 1 ? '' : 's'}`], [T.al, `alumno${T.al === 1 ? '' : 's'}`], [T.gr, `grupo${T.gr === 1 ? '' : 's'}`], [T.fam, 'con familia avisada'], [T.cit, `citatorio${T.cit === 1 ? '' : 's'}`], [T.at, `atendido${T.at === 1 ? '' : 's'}`]];
// Para quién es: el director (todos los grupos) o el tutor de un grupo.
const paraDia = m => m.tutor ? [TUTORES[m.gsel] || 'Tutor(a) de grupo', `Tutor(a) de ${gNomInc(m.gsel)}`] : [estado.config?.director || 'Dirección', estado.config?.cargoDirector || 'Director'];
function htmlParteDia(m) {
  const c = estado.config || {}, { T } = m, [pN, pC] = paraDia(m);
  return `<section class="hoja-imp rg">${cabEscuela()}
    <h1>${esc(tituloDia(m))}</h1>
    <div class="rg-datos"><div><small>Para</small>${esc(pN)}, ${esc(pC)}</div><div><small>De</small>${esc(c.subdirector || 'Subdirección')}, ${esc(c.cargoSubdirector || 'Subdirector')}</div><div><small>Fecha de impresión</small>${fCorta(hoyISO())}</div></div>
    <div class="rg-res" style="grid-template-columns:repeat(6,1fr)">${cifrasDia(T).map(([n, t]) => `<div>${t[0].toUpperCase() + t.slice(1)}<b>${n}</b></div>`).join('')}</div>
    ${m.grupos.map(({ g, G }) => `<h2>${gNomInc(g)} · Tutor(a): ${esc(TUTORES[g] || '—')} · ${G.length} reporte${G.length === 1 ? '' : 's'}</h2>
    <table style="font-size:9.5pt;table-layout:fixed;width:100%"><colgroup><col style="width:9%"><col style="width:15%"><col style="width:15%"><col style="width:13%"><col style="width:26%"><col style="width:22%"></colgroup><thead><tr><th>${m.per.uno ? 'Hora' : 'Fecha'}</th><th>Alumno(a)</th><th>Reporta</th><th>Motivo</th><th>Qué pasó</th><th>Qué ha hecho la escuela</th></tr></thead>
    <tbody>${G.map(i => `<tr style="break-inside:avoid"><td>${cuandoDia(m, i)}</td><td class="izq">${esc(titulo(nomInc(i)))}${i.gravedad === 'grave' ? '<br><b>Grave</b>' : ''}</td><td class="izq">${esc(reportaDia(i))}</td><td class="izq">${esc(motivoDia(i))}</td><td class="izq">${esConf(i) ? `<i>${esc(TXT_CONF)}</i>` : esc(hechosDia(i))}</td><td class="izq">${segInc(i)}</td></tr>`).join('')}</tbody></table>`).join('') || `<p>No se registró ningún reporte ${esc(m.per.uno ? 'este día' : 'en este periodo')}.</p>`}
    ${T.conf ? `<p class="rg-ley">Los reportes confidenciales salen sin los hechos; se tratan en persona con la Subdirección.</p>` : ''}
    <div class="rg-firmas" style="grid-template-columns:repeat(2,1fr);max-width:80%;margin-left:auto;margin-right:auto"><div>${esc(c.subdirector || 'Subdirección')}<br>${esc(c.cargoSubdirector || 'Subdirector')}</div><div>Recibí: ${esc(pN)}<br>${esc(pC)}</div></div>
  </section>`;
}
async function pdfParteDia(m) {
  const d = await DocPDF.crear(true, `Subdirección · Reportes de alumnos · ciclo escolar ${CICLO}`), c = estado.config || {}, [pN, pC] = paraDia(m);
  d.titulo(tituloDia(m));
  d.parrafo(`Para: ${pN}, ${pC} · De: ${c.subdirector || 'Subdirección'}, ${c.cargoSubdirector || 'Subdirector'}`, 9.5, '#5B4E40');
  d.y -= 4; d.cifras(cifrasDia(m.T).map(([n, t]) => [String(n), t]));
  if (!m.L.length) d.parrafo(`No se registró ningún reporte ${m.per.uno ? 'este día' : 'en este periodo'}.`);
  m.grupos.forEach(({ g, G }) => {
    d.subtitulo(`${gNomInc(g)} · Tutor(a): ${TUTORES[g] || '—'} · ${G.length} reporte${G.length === 1 ? '' : 's'}`);
    d.tablaW([{ t: m.per.uno ? 'Hora' : 'Fecha', w: m.per.uno ? 46 : 66 }, { t: 'Alumno(a)', w: 104 }, { t: 'Reporta', w: 104 }, { t: 'Motivo', w: 96 }, { t: 'Qué pasó', w: 180 }, { t: 'Qué ha hecho la escuela' }],
      G.map(i => [cuandoDia(m, i), titulo(nomInc(i)) + (i.gravedad === 'grave' ? ' (grave)' : ''), reportaDia(i), motivoDia(i), hechosDia(i), escuelaDia(i).join('. ')]), 8);
  });
  if (m.T.conf) d.parrafo('Los reportes confidenciales salen sin los hechos; se tratan en persona con la Subdirección.', 9, '#5B4E40');
  d.firmas(m.tutor ? [[`Recibí: ${pN}`, pC], [c.subdirector || 'Subdirección', c.cargoSubdirector || 'Subdirector']] : null);
  return d.terminar();
}
function textoParteDia(m) {
  const c = estado.config || {}, { T } = m, cuando = m.per.uno ? 'del día' : m.per.nom;
  const cab = `*${tituloDia(m)}*\n\n${m.tutor ? `Maestro(a) ${TUTORES[m.gsel] || ''}: le comparto los reportes de su grupo, ${gNomInc(m.gsel)}, ${cuando}. Le pido darles seguimiento y registrarlo en su link.` : `${c.director ? `Maestro ${c.director}: ` : ''}le comparto los reportes de alumnos ${cuando}.`} ${cifrasDia(T).filter(([n]) => n).map(([n, t]) => `${n} ${t}`).join(', ') || 'No hubo reportes'}.`;
  // Con muchos reportes, el mensaje va por alumno (cuántos y de qué); el detalle completo va en el PDF.
  const corto = T.n > 12;
  const grupos = m.grupos.map(({ g, G }) => {
    if (corto) { const por = {}; G.forEach(i => (por[claveAl(i)] ||= []).push(i));
      return `*${gNomInc(g)}* (tutor(a): ${TUTORES[g] || '—'}), ${G.length} reporte${G.length === 1 ? '' : 's'}\n${Object.values(por).sort((x, y) => y.length - x.length).map(I => `• ${titulo(nomInc(I[0]))}: ${I.length} reporte${I.length === 1 ? '' : 's'} (${[...new Set(I.map(motivoDia))].join('; ')}). ${I.filter(i => estInc(i) !== 'atendido').length ? `${I.filter(i => estInc(i) !== 'atendido').length} sin cerrar` : 'Todos atendidos'}.`).join('\n')}`; }
    return `*${gNomInc(g)}* (tutor(a): ${TUTORES[g] || '—'})\n${G.map(i => `• ${titulo(nomInc(i))} (${m.per.uno ? (i.hora ? hora12(i.hora) : 'sin hora') : cuandoDia(m, i)}). Reporta: ${reportaDia(i)}. Motivo: ${motivoDia(i)}.${esConf(i) ? '' : ` Qué pasó: ${hechosDia(i)}`} Estado: ${estTxt(i)}${avisadoInc(i) ? ', familia avisada' : ''}${i.cita ? `, citatorio para el ${fTab(i.cita.fecha)}` : ''}.`).join('\n')}`;
  }).join('\n\n');
  return `${cab}${grupos ? '\n\n' + grupos : ''}${corto ? '\n\nEl detalle de cada reporte va en el PDF.' : ''}\n\n${c.subdirector || 'Subdirección'}`;
}
// Último mes con reportes y los meses del ciclo hasta hoy, para escoger.
function parteDia(dia, pre = null) {
  const hoy = hoyISO(), triHoy = (SEMANAS.filter(x => x.inicio <= dia).pop() || SEMANAS[0]).trimestre;
  const meses = MESES_CICLO.filter(x => x <= hoy.slice(0, 7)); if (!meses.includes(hoy.slice(0, 7))) meses.push(hoy.slice(0, 7));
  const mesNom = x => { const [y, mo] = x.split('-').map(Number); return `${MESES[mo - 1][0].toUpperCase() + MESES[mo - 1].slice(1)} ${y}`; };
  const st = parteDia.st ||= { tipo: 'dia', mes: dia.slice(0, 7), d: INICIO_CICLO, h: hoy }; if (pre) Object.assign(st, pre);
  const tipos = [['dia', `El día (${fTab(dia)})`], ['semana', 'La semana'], ['mes', 'Un mes'], ['rango', 'De una fecha a otra'], ...[1, 2, 3].filter(t => t <= triHoy).map(t => [`tri${t}`, `${TRI_NOM[t - 1][0].toUpperCase() + TRI_NOM[t - 1].slice(1)} trimestre`]), ['ciclo', 'Todo el ciclo escolar']];
  abrirModal('Reportes: director y tutores', `<p>Con el logo de la escuela: quién reporta, qué pasó y qué ha hecho la escuela, separados por grupo.</p>
    <div class="rp-nums"><div class="campo"><label for="pd-per">¿De cuándo?</label><select id="pd-per">${tipos.map(([k, t]) => `<option value="${k}" ${st.tipo === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="campo" id="pd-mes-c"><label for="pd-mes">Mes</label><select id="pd-mes">${meses.map(x => `<option value="${x}" ${st.mes === x ? 'selected' : ''}>${mesNom(x)}</option>`).join('')}</select></div></div>
    <div class="rp-nums" id="pd-rango"><div class="campo"><label for="pd-d">Desde</label><input type="date" id="pd-d" value="${st.d || INICIO_CICLO}" min="${INICIO_CICLO}" max="${hoy}"></div><div class="campo"><label for="pd-h">Hasta</label><input type="date" id="pd-h" value="${st.h || hoy}" min="${INICIO_CICLO}" max="${hoy}"></div></div>
    <div id="pd-ult" class="pd-ult"></div>
    <div id="pd-cuerpo"></div>`);
  const per = () => periodoDe(st.tipo, dia, st.mes, st.d, st.h);
  // Últimos envíos: al director (config/envios) y a cada tutor (su historial de concentrados).
  const ult = { dir: null, tut: {} };
  const pintarUlt = () => {
    const sig = x => x ? habilSig(x.h) : null, dSig = sig(ult.dir);
    const hs = Object.values(ult.tut).map(x => x.h).filter(Boolean).sort(), tSig = hs.length ? habilSig(hs[hs.length - 1]) : null;
    const usar = (k, d) => !d ? '' : d <= hoy ? ` <button type="button" class="btn linea chico" data-pd-sig="${d}">Siguiente: del ${fTab(d)} a hoy</button>` : ` <small>El siguiente empieza el ${diaNom(d)}.</small>`;
    $('#pd-ult').innerHTML = `<p style="margin:.2rem 0">📬 <b>Último al director:</b> ${ult.dir ? `${esc(rangoNom(ult.dir.d, ult.dir.h))} <small>(enviado el ${fTab(fLoc(ult.dir.t))})</small>${usar('dir', dSig)}` : '<span class="ayuda">todavía no hay envíos registrados.</span>'}</p>
      <p style="margin:.2rem 0">👥 <b>Último a los tutores:</b> ${hs.length ? `hasta el ${fTab(hs[hs.length - 1])}${hs[0] !== hs[hs.length - 1] ? ` <small>(no todos igual: mira cada grupo abajo)</small>` : ''}${usar('tut', tSig)}` : '<span class="ayuda">todavía no hay envíos registrados.</span>'}</p>`;
    $('#pd-ult').querySelectorAll('[data-pd-sig]').forEach(b => b.addEventListener('click', () => { st.tipo = 'rango'; st.d = b.dataset.pdSig; st.h = hoy; $('#pd-per').value = 'rango'; $('#pd-d').value = st.d; $('#pd-h').value = st.h; pintar(); }));
  };
  cargarEnvios().then(e => { ult.dir = (e.dir || [])[0] || null; pintarUlt(); });
  ultimosTutores().then(t => { ult.tut = t; pintarUlt(); if (!$('#modal').hidden && $('#pd-cuerpo')) pintar(); });
  pintarUlt();
  const pintar = () => {
    $('#pd-mes-c').hidden = st.tipo !== 'mes'; $('#pd-rango').hidden = st.tipo !== 'rango';
    const P = per(), L = (incA.lista || []).filter(i => enPer(i, P)), gs = [...new Set(L.map(grpInc))].sort(), k = P.d + P.h;
    $('#pd-cuerpo').innerHTML = `<p style="margin:.2rem 0 .5rem"><b>Reportes ${esc(P.nom)}: ${L.length}</b></p>
    <div class="campo"><label for="pd-g">Grupos</label><select id="pd-g"><option value="todos">Todos los grupos (${L.length} reportes)</option>${gs.map(g => `<option value="${g}">${gNomInc(g)} (${L.filter(i => grpInc(i) === g).length})</option>`).join('')}</select></div>
    <p class="ayuda">🔒 Los reportes confidenciales salen sin los hechos.</p>
    <div class="fila-btn"><button type="button" class="btn oro" id="pd-pdf">📄 Compartir PDF</button><button type="button" class="btn linea" id="pd-imp">🖨️ Imprimir</button><button type="button" class="btn linea" id="pd-wa">💬 Mandar como mensaje de WhatsApp</button></div>
    <p class="ayuda">«Compartir PDF», en el celular, abre el menú de compartir para mandárselo al director por WhatsApp; en la computadora lo descarga. «Imprimir» también deja guardarlo como PDF.${L.length > 12 ? ' Con muchos reportes, el mensaje de WhatsApp va resumido por alumno; el detalle completo va en el PDF.' : ''}</p>
    <h3 style="margin:1rem 0 .2rem">👥 A cada tutor, solo su grupo</h3>
    <p class="ayuda" style="margin:0 0 .4rem">El mensaje abre directo el chat del tutor si su número está en la Agenda del personal, y queda en su historial de concentrados.</p>
    ${gs.filter(Boolean).map(g => { const n = L.filter(i => grpInc(i) === g).length; return `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${gNomInc(g)}</b> <small>· ${esc(TUTORES[g] || 'sin tutor')} · ${n} reporte${n === 1 ? '' : 's'}</small>${tutDiaEnv[k + g] ? ' <small style="color:#2E7D4F">✓ enviado</small>' : ''}${ult.tut[g] ? `<br><small class="ayuda">Último que se le mandó: ${esc(rangoNom(ult.tut[g].d, ult.tut[g].h))} (el ${fTab(fLoc(ult.tut[g].creado))})</small>` : ''}</span><span class="fila-btn" style="margin:0"><button type="button" class="btn oro chico" data-pdt-wa="${g}">💬 WhatsApp</button><button type="button" class="btn linea chico" data-pdt-pdf="${g}">📄 PDF</button></span></div>`; }).join('') || '<p class="vacio">No hay reportes en este periodo.</p>'}`;
    const m = () => modeloDia(P, $('#pd-g').value), mT = g => ({ ...modeloDia(P, g), tutor: true });
    const alTutor = (x, via) => { tutDiaEnv[k + x.gsel] = true; ult.tut[x.gsel] = { d: P.d || INICIO_CICLO, h: P.h === '9999' ? hoy : P.h, creado: new Date().toISOString() }; cvA.ultTut = ult.tut; pintarUlt(); registrarConc({ gsel: x.gsel, d: P.d || (x.L[0]?.fecha || hoy), h: P.h === '9999' ? hoy : P.h, L: x.L }, via); bitacora(`reportes ${P.nom} al tutor (${via})`, gNomInc(x.gsel)); };
    document.querySelectorAll('[data-pdt-wa]').forEach(b => b.addEventListener('click', async () => { const x = mT(b.dataset.pdtWa); await cargarTelPersonal(); abrirWA(TUTORES[x.gsel] || '', textoParteDia(x)); alTutor(x, 'whatsapp'); b.closest('.rep-fila').querySelector('span small').insertAdjacentHTML('afterend', ' <small style="color:#2E7D4F">✓ enviado</small>'); }));
    document.querySelectorAll('[data-pdt-pdf]').forEach(b => b.addEventListener('click', async () => { const x = mT(b.dataset.pdtPdf); if (await compartirPdfDia(b, x)) alTutor(x, 'pdf'); }));
    // Si es el mes completo de todos los grupos, queda registrado como «enviado al director» (para el recordatorio de Hoy).
    const alDir = (x, via) => { if (x.gsel !== 'todos') return; if (st.tipo === 'mes') marcarEnvioMes(st.mes, via); marcarEnvioDir(P, via).then(() => { ult.dir = cvA.envios.dir[0]; pintarUlt(); }); };
    $('#pd-imp').addEventListener('click', () => { const x = m(); cerrarModal(); imprimir(htmlParteDia(x)); bitacora(`reportes ${P.nom} impresos`, x.gsel); alDir(x, 'impreso'); });
    $('#pd-wa').addEventListener('click', async () => { const x = m(); await cargarTelPersonal(); abrirWA(estado.config?.director || '', textoParteDia(x)); bitacora(`reportes ${P.nom} por WhatsApp`, x.gsel); alDir(x, 'whatsapp'); });
    $('#pd-pdf').addEventListener('click', async e => { const x = m(); if (await compartirPdfDia(e.target, x)) { bitacora(`reportes ${P.nom} en PDF`, 'Dirección'); alDir(x, 'pdf'); } });
  };
  $('#pd-per').addEventListener('change', e => { st.tipo = e.target.value; pintar(); });
  $('#pd-mes').addEventListener('change', e => { st.mes = e.target.value; pintar(); });
  $('#pd-d').addEventListener('change', e => { st.d = e.target.value; pintar(); });
  $('#pd-h').addEventListener('change', e => { st.h = e.target.value; pintar(); });
  pintar();
}
const tutDiaEnv = {};
async function compartirPdfDia(b, x) {
  if (typeof PDFLib === 'undefined') { aviso('No se pudo cargar la herramienta de PDF. Revisa la conexión.', true); return false; }
  const tx = b.textContent; b.disabled = true; b.textContent = 'Generando…'; let ok = false;
  try {
    if (!logoBytes) logoBytes = await fetch('logo-escuela.jpg').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
    const bytes = await pdfParteDia(x), nombre = `Reportes ${x.per.archivo}${x.gsel === 'todos' ? '' : ' ' + x.gsel}.pdf`;
    const f = new File([bytes], nombre, { type: 'application/pdf' }); ok = true;
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: nombre }); } catch (y) { if (y.name !== 'AbortError') descargar(nombre, f); } }
    else { descargar(nombre, f); aviso('PDF descargado. Adjúntalo en WhatsApp o en el correo.'); }
  } catch (y) { console.error(y); aviso('No se pudo generar el PDF.', true); }
  b.disabled = false; b.textContent = tx; return ok;
}
/* ---------- Hoy ---------- */
// Lo que le falta a un reporte: avisos y citas. Sirve para la bandeja de «Hoy».
function faltasInc(i) {
  const hoy = hoyISO(), F = [];
  if (!avisadoInc(i) && !i.noAvisar && !i.cita) F.push('avisar a la familia');
  if (citaPend(i)) F.push(i.avisoFam ? 'enviar el citatorio' : 'avisar y citar a la familia');
  if (i.cita?.enviado && !i.cita.resultado && i.cita.fecha < hoy) F.push('anotar cómo fue la cita');
  if (i.cita?.minuta?.revision && i.cita.minuta.revision <= hoy && !i.cita.minuta.revisado && estInc(i) !== 'atendido') F.push('revisar los acuerdos de la minuta');
  const lkT = incA.links && TUTORES[grpInc(i)] ? linkTutor(grpInc(i)) : null;
  if (lkT) { if (!i.tutorEnterado && !i.avisoTutor && estInc(i) !== 'atendido' && (i.fecha || '') < hoy) F.push('que el tutor marque «Enterado»'); }
  else if (i.atiende === 'tutor' && !i.avisoTutor && !i.omitir?.tutor && TUTORES[grpInc(i)]) F.push('avisar al tutor');
  if (reportaExterno(i) && !i.avisoReporta && !i.omitir?.rep && (avisadoInc(i) || i.avisoTutor || estInc(i) === 'atendido')) F.push(`avisar a ${titulo(i.reporta.split(' ')[0])}`);
  return F;
}
// «Mi día»: todo lo que toca hoy en una sola lista, por orden de importancia, cada cosa con su botón.
function cajaMiDia(hoy, citasHoy) {
  const L = incA.lista || [], viernes = fISO(hoy).getDay() === 5;
  const graves = L.filter(i => i.gravedad === 'grave' && estInc(i) === 'pendiente');
  const urgT = (incA.cumpl || []).filter(i => i.urgente && !i.avisoFam);
  const cit = citPorEnviar(), famP = L.filter(i => faltasInc(i).some(f => /familia/.test(f) && !/citar/.test(f)));
  const sinRes = L.filter(i => i.cita?.enviado && !i.cita.resultado && i.cita.fecha < hoy);
  const avP = avPend(), sinEnt = Object.values(sinEnterado()).reduce((a, I) => a + I.length, 0), nTut = Object.keys(sinEnterado()).length;
  const revis = L.filter(i => i.cita?.minuta?.revision && i.cita.minuta.revision <= hoy && !i.cita.minuta.revisado && estInc(i) !== 'atendido');
  const semG = viernes ? [...new Set(cumplSemana().map(grpInc))].length : 0;
  const items = [
    [graves.length, `⚠️ ${graves.length} reporte${graves.length === 1 ? '' : 's'} grave${graves.length === 1 ? '' : 's'} sin atender`, '#hoy-hacer'],
    [citasHoy.length, `📅 ${citasHoy.length} cita${citasHoy.length === 1 ? '' : 's'} con familias hoy${citasHoy.length ? ': ' + citasHoy.sort((a, b) => (a.cita.hora || '').localeCompare(b.cita.hora || '')).map(i => hora12(i.cita.hora)).join(', ') : ''}`, '#hoy-hacer'],
    [urgT.length, `⚡ ${urgT.length} aviso${urgT.length === 1 ? '' : 's'} urgente${urgT.length === 1 ? '' : 's'} de tareas o material`, 'cv-cumpl'],
    [cit.length, `📨 ${cit.length} citatorio${cit.length === 1 ? '' : 's'} por enviar`, 'cv-avisar'],
    [famP.length, `📲 ${famP.length} reporte${famP.length === 1 ? '' : 's'} sin avisar a la familia`, 'cv-avisar'],
    [avP.length, `📣 ${avP.length} aviso${avP.length === 1 ? '' : 's'} a familias por enviar`, '#hoy-avisos'],
    [sinRes.length, `📝 ${sinRes.length} cita${sinRes.length === 1 ? '' : 's'} pasada${sinRes.length === 1 ? '' : 's'} sin anotar cómo fue`, '#hoy-hacer'],
    [revis.length, `📌 ${revis.length} minuta${revis.length === 1 ? '' : 's'} con acuerdos por revisar`, '#hoy-hacer'],
    [nTut, `👀 ${nTut} tutor${nTut === 1 ? '' : 'es'} con ${sinEnt} reporte${sinEnt === 1 ? '' : 's'} sin «Enterado»`, 'cv-avisar'],
    [semG, `📋 Es viernes: ${semG} grupo${semG === 1 ? '' : 's'} con resumen semanal para las familias`, 'cv-cumpl'],
  ].filter(x => x[0]);
  return `<div class="tarjeta" style="border-left:5px solid var(--oro, #E3B85C)"><h2 style="margin:0 0 .4rem">✅ Mi día</h2>
    ${items.length ? items.map(([, t, ir]) => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;align-items:center;flex-wrap:wrap"><span>${t}</span><button type="button" class="btn linea chico" data-md="${ir}">Ir</button></div>`).join('') : '<p class="vacio">🎉 No tienes pendientes para hoy.</p>'}</div>`;
}
function tabHoy() {
  if (!cvCargar('cv-hoy')) return;
  const L = incA.lista, hoy = hoyISO(), p = $('#panel');
  const desde = { '7': sumarDias(hoy, -7), '30': sumarDias(hoy, -31), todo: '' }[cvA.hRango || '7'];
  const enRango = L.filter(i => !desde || (i.fecha || '') >= desde || (i.gravedad === 'grave' && estInc(i) === 'pendiente'));
  const orden = (a, b) => (b.gravedad === 'grave') - (a.gravedad === 'grave') || (b.fecha || '').localeCompare(a.fecha || '');
  const porHacer = enRango.filter(i => faltasInc(i).length).sort(orden);
  const enSeg = enRango.filter(i => !faltasInc(i).length && estInc(i) !== 'atendido').sort(orden);
  const listos = enRango.filter(i => !faltasInc(i).length && estInc(i) === 'atendido').sort(orden);
  // Día que se está viendo (por defecto hoy): se cambia con las flechas, el calendario o «Volver a hoy».
  const dia = cvA.hDia && cvA.hDia <= hoy ? cvA.hDia : hoy, esHoy = dia === hoy;
  const pend = i => faltasInc(i).length > 0;
  const listaDiaTodo = L.filter(i => i.fecha === dia).sort(orden), deHoy = listaDiaTodo.length, pendDia = listaDiaTodo.filter(pend).length;
  const listaHoy = cvA.hSinEnviar ? listaDiaTodo.filter(pend) : listaDiaTodo;
  const verDia = !!cvA.hSoloHoy || !esHoy;
  const diasDe = f => f ? Math.round((fISO(hoy) - fISO(f)) / 86400000) : 0;
  const citasHoy = L.filter(i => i.cita?.fecha === dia && !i.cita.resultado);
  const proxCitas = L.filter(i => i.cita?.enviado && !i.cita.resultado && i.cita.fecha >= hoy && i.cita.fecha <= sumarDias(hoy, 7)).sort((a, b) => (a.cita.fecha + a.cita.hora).localeCompare(b.cita.fecha + b.cita.hora));
  const msj = todosMensajes().filter(m => fLoc(m.t) === dia).length;
  const nomDia = esHoy ? 'Hoy' : dia === sumarDias(hoy, -1) ? 'Ayer' : dia === sumarDias(hoy, -2) ? 'Antier' : DIAS_SEM[fISO(dia).getDay()];
  const deDia = esHoy ? 'de hoy' : nomDia === 'Ayer' || nomDia === 'Antier' ? `de ${nomDia.toLowerCase()}` : `del ${fTab(dia)}`;
  const tarjeta = (i, tono) => `<div class="hoy-inc ${tono}${i.gravedad === 'grave' ? ' grave' : ''}">
    <div class="hoy-cab"><button type="button" class="enlace-al" data-hoy-ver="${i.id}"><b>${esc(titulo(nomInc(i)))}</b></button> <small>· ${esc(grpInc(i).replace(/^(\d)/, '$1.° '))} · ${i.fecha === hoy ? 'hoy' : fTab(i.fecha)}${i.hora ? ', ' + hora12(i.hora) : ''} · ${esc(i.reporta || '—')}</small>${i.gravedad === 'grave' ? ' <span class="etiqueta" style="background:#B42318;color:#fff">⚠ Grave</span>' : ''} <span class="envio ${colEst[estInc(i)]}">${estTxt(i)}</span></div>
    <div class="hoy-tipos">${esc(esConf(i) ? 'Asunto confidencial' : (i.tipos || []).join(', ') || 'Reporte')}</div>
    ${tono === 'rojo' ? `<p class="hoy-falta">Falta: ${faltasInc(i).join(' · ')}${i.fecha && i.fecha < hoy ? ` <span class="hoy-dias">· pendiente desde hace ${(d => d === 1 ? 'un día' : d + ' días')(diasDe(i.fecha))}</span>` : ''}</p>` : ''}
    ${avisosInc(i)}
    <div class="fila-btn" style="margin:.3rem 0 0">${citaPend(i) && i.avisoFam ? btnCitaPend(i) : ''}${i.cita?.enviado && !i.cita.resultado && i.cita.fecha < hoy ? `<button type="button" class="btn oro chico" data-inc-res="${i.id}">Anotar cómo fue la cita</button>` : ''}<button type="button" class="btn ${estInc(i) === 'atendido' ? 'linea' : 'oro'} chico" data-inc-at="${i.id}">Seguimiento</button><button type="button" class="btn linea chico" data-hoy-ver="${i.id}">Ver reporte</button></div></div>`;
  p.innerHTML = `<div class="tarjeta"><div class="hoy-dia">
      <button type="button" class="hoy-flecha" id="hd-ant" aria-label="Día anterior">‹</button>
      <button type="button" class="hoy-fecha" id="hd-cal" title="Toca para escoger otro día"><span>${nomDia}</span> · ${fechaLarga(fISO(dia))} <small>📅 Cambiar día</small></button>
      <button type="button" class="hoy-flecha" id="hd-sig" aria-label="Día siguiente" ${esHoy ? 'disabled' : ''}>›</button>
      ${esHoy ? '' : '<button type="button" class="btn linea chico" id="hd-hoy">Volver a hoy</button>'}</div>
    <div class="resumen hoy-res"><button type="button" data-ir="hoy-solo" aria-pressed="${verDia}"><b>${deHoy}</b>reportes ${deDia}${pendDia ? `<small class="hoy-pend">${pendDia} con avisos pendientes</small>` : ''}</button><button type="button" data-ir="hoy-hacer"><b>${porHacer.length}</b>por hacer</button><button type="button" data-ir="cv-citas"><b>${citasHoy.length}</b>citas ${deDia}</button><button type="button" data-ir="cv-msj"><b>${msj}</b>mensajes ${deDia}</button></div>
    ${esHoy ? cajaMiDia(hoy, citasHoy) : ''}
    <div class="fila-btn"><button type="button" class="btn oro" id="cv-nueva">Registrar incidencia</button><button type="button" class="btn linea" id="cv-aviso">📣 Aviso a la familia</button><button type="button" class="btn linea" id="cv-salud">🩺 Acta de salud</button><button type="button" class="btn linea" id="cv-unif">👕 Revisión de uniforme</button>${nAvisar() ? `<button type="button" class="btn linea" id="cv-ir-av">📲 Avisos a familias en serie (${nAvisar()})</button>` : ''}<button type="button" class="btn linea" id="cv-ir-lk">🔗 Links del personal</button><button type="button" class="btn linea" id="cv-parte">📄 Reportes: director y tutores</button></div>
    <div class="fila-btn" style="margin:.2rem 0 0"><small class="ayuda" style="align-self:center">Mostrar reportes de:</small>${[['7', 'Última semana'], ['30', 'Último mes'], ['todo', 'Todos']].map(([k, t]) => `<button type="button" class="btn ${(cvA.hRango || '7') === k ? 'oro' : 'linea'} chico" data-hr="${k}">${t}</button>`).join('')}</div></div>
    ${(() => { const P = avPend(); return P.length ? `<div class="tarjeta" id="hoy-avisos" style="border-left:4px solid #D9822B"><h3 style="margin:0 0 .3rem">📣 Avisos a familias por enviar (${P.length})</h3><p class="ayuda" style="margin:0 0 .4rem">Accidentes o alumnos afectados por un compañero: no son reportes, pero la familia debe saberlo.</p>${P.map(filaAviso).join('')}</div>` : ''; })()}
    ${cajaAcoso()}
    ${avisosHoyExtra(hoy)}
    ${citasHoy.length || proxCitas.length ? `<div class="tarjeta"><h3 style="margin:0 0 .3rem">📅 Citas de esta semana</h3>${[...new Set([...citasHoy, ...proxCitas])].map(i => `<p style="margin:.2rem 0"><b>${i.cita.fecha === hoy ? 'Hoy' : fTab(i.cita.fecha)}, ${hora12(i.cita.hora)}</b> · ${esc(titulo(nomInc(i)))} <small>· ${esc(grpInc(i).replace(/^(\d)/, '$1.° '))} · con ${esc(i.cita.con || '—')}</small> ${i.cita.fecha <= hoy ? `<button type="button" class="btn linea chico" data-inc-res="${i.id}">Anotar cómo fue</button>` : ''}</p>`).join('')}</div>` : ''}
    ${verDia ? `<div class="tarjeta" id="hoy-solo" style="border:2px solid var(--oro, #E3B85C)"><div class="fila-btn" style="justify-content:space-between;align-items:center;margin:0 0 .4rem"><h2 style="margin:0">📋 Reportes ${deDia} (${deHoy})</h2>
        <span class="fila-btn" style="margin:0"><button type="button" class="btn ${cvA.hSinEnviar ? 'oro' : 'linea'} chico" id="hoy-sinenv" aria-pressed="${!!cvA.hSinEnviar}">${cvA.hSinEnviar ? '✓ ' : ''}Solo con avisos pendientes${pendDia ? ` (${pendDia})` : ''}</button>${esHoy ? '<button type="button" class="btn linea chico" id="hoy-todos">Ver todos</button>' : ''}</span></div>
      ${listaHoy.length ? listaHoy.map(i => tarjeta(i, pend(i) ? 'rojo' : estInc(i) === 'atendido' ? 'verde' : 'amarillo')).join('') : `<p class="vacio">${deHoy && cvA.hSinEnviar ? '✅ Todo avisado en este día.' : `No se registró ningún reporte ${deDia}.`}</p>`}</div>` : ''}
    <div class="tarjeta" id="hoy-hacer"><h2 style="margin-bottom:.2rem">🔴 Por hacer (${porHacer.length})</h2><p class="ayuda" style="margin:0 0 .5rem">Reportes a los que todavía les falta algún aviso. Cuando los avisos tienen palomita, el reporte baja solo.</p>
      ${porHacer.length ? porHacer.map(i => tarjeta(i, 'rojo')).join('') : '<p class="vacio">✅ Todo avisado. No hay pendientes.</p>'}</div>
    ${enSeg.length ? `<div class="tarjeta"><h2 style="margin-bottom:.2rem">🟡 Avisados, en seguimiento (${enSeg.length})</h2><p class="ayuda" style="margin:0 0 .5rem">Ya se avisó a todos; falta cerrar el caso con «Seguimiento» cuando quede atendido.</p>${enSeg.map(i => tarjeta(i, 'amarillo')).join('')}</div>` : ''}
    ${listos.length ? `<details class="tarjeta hoy-listos"><summary><h2 style="display:inline">🟢 Resueltos (${listos.length})</h2></summary>${listos.map(i => tarjeta(i, 'verde')).join('')}</details>` : ''}`;
  $('#cv-nueva').addEventListener('click', () => formIncidencia());
  $('#cv-aviso')?.addEventListener('click', () => formAviso());
  $('#cv-salud')?.addEventListener('click', () => formSalud());
  $('#cv-unif')?.addEventListener('click', () => formUniforme());
  p.querySelectorAll('[data-md]').forEach(b => b.addEventListener('click', () => { const t = b.dataset.md;
    if (t.startsWith('#')) { const el = $(t); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else if (t === '#hoy-hacer') $('#hoy-hacer')?.scrollIntoView({ behavior: 'smooth' }); }
    else { estado.pestana = t; panelDirectivo(); } }));
  if ($('#hoy-avisos')) ligarAvisos($('#hoy-avisos'), null);
  ligarIrAl(p);
  $('#cv-ir-av')?.addEventListener('click', () => { estado.pestana = 'cv-avisar'; panelDirectivo(); });
  $('#cv-ir-lk').addEventListener('click', () => linksMaestros());
  $('#cv-parte')?.addEventListener('click', () => parteDia(dia));
  $('#hx-mes')?.addEventListener('click', () => parteDia(dia, { tipo: 'mes', mes: $('#hx-mes').dataset.mes }));
  $('#hx-rg')?.addEventListener('click', () => { estado.pestana = 'reportes'; panelDirectivo(); setTimeout(() => pendientesReportes(), 50); });
  p.querySelectorAll('[data-hx-rep]').forEach(b => b.addEventListener('click', () => { estado.pestana = 'reportes'; panelDirectivo(); setTimeout(() => abrirReporte(b.dataset.hxRep), 300); }));
  p.querySelectorAll('[data-hr]').forEach(b => b.addEventListener('click', () => { cvA.hRango = b.dataset.hr; tabHoy(); }));
  p.querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () => { const t = b.dataset.ir; if (t === 'hoy-hacer') $('#hoy-hacer').scrollIntoView({ behavior: 'smooth' }); else if (t === 'hoy-solo') { cvA.hSoloHoy = !cvA.hSoloHoy; tabHoy(); if (cvA.hSoloHoy) $('#hoy-solo')?.scrollIntoView({ behavior: 'smooth' }); } else { estado.pestana = t; panelDirectivo(); } }));
  $('#hoy-todos')?.addEventListener('click', () => { cvA.hSoloHoy = false; tabHoy(); });
  const irDia = d => { cvA.hDia = d >= hoy ? null : d; tabHoy(); setTimeout(() => $('#hoy-solo')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  $('#hd-ant').addEventListener('click', () => irDia(sumarDias(dia, -1)));
  $('#hd-sig').addEventListener('click', () => irDia(sumarDias(dia, 1)));
  $('#hd-hoy')?.addEventListener('click', () => { cvA.hDia = null; tabHoy(); });
  $('#hd-cal').addEventListener('click', () => calendarioDias(dia, irDia));
  $('#hoy-sinenv')?.addEventListener('click', () => { cvA.hSinEnviar = !cvA.hSinEnviar; tabHoy(); });
  p.querySelectorAll('[data-hoy-ver]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.hoyVer; const ver = () => { const i = (incA.lista || []).find(z => z.id === id); if (!i) return; abrirModal('Reporte', filaInc(i)); ligarBotonesInc($('#modal-cuerpo'), () => { ver(); tabHoy(); }); }; ver(); }));
  ligarBotonesInc(p, () => { cerrarModal(); tabHoy(); });
}

/* ---------- Calendario para escoger el día de «Hoy»: punto rojo = reportes con avisos pendientes; punto gris = hubo reportes ---------- */
const DIAS_SEM = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
function calendarioDias(sel, alElegir, mes) {
  const hoy = hoyISO(); mes = mes || sel.slice(0, 7);
  const [y, m] = mes.split('-').map(Number), primero = new Date(y, m - 1, 1), nDias = new Date(y, m, 0).getDate();
  const info = {}; (incA.lista || []).forEach(i => { if (!i.fecha || i.fecha.slice(0, 7) !== mes) return; const o = info[i.fecha] ||= { n: 0, p: 0 }; o.n++; if (faltasInc(i).length) o.p++; });
  const pad = n => String(n).padStart(2, '0'), mesAnt = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`, mesSig = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  let celdas = ''; for (let k = 0; k < (primero.getDay() + 6) % 7; k++) celdas += '<span></span>';
  for (let d = 1; d <= nDias; d++) {
    const f = `${y}-${pad(m)}-${pad(d)}`, o = info[f], fut = f > hoy;
    celdas += `<button type="button" class="cal-dia${f === sel ? ' sel' : ''}${f === hoy ? ' hoy' : ''}" data-cal="${f}" ${fut ? 'disabled' : ''} title="${o ? `${o.n} reporte${o.n === 1 ? '' : 's'}${o.p ? `, ${o.p} con avisos pendientes` : ''}` : ''}">${d}${o ? `<i class="${o.p ? 'p' : 'n'}"></i>` : ''}</button>`;
  }
  abrirModal('Escoge un día', `<div class="cal-cab"><button type="button" class="btn linea chico" data-cal-mes="${mesAnt}">‹</button><b>${MESES[m - 1][0].toUpperCase() + MESES[m - 1].slice(1)} ${y}</b><button type="button" class="btn linea chico" data-cal-mes="${mesSig}" ${mesSig > hoy.slice(0, 7) ? 'disabled' : ''}>›</button></div>
    <div class="cal-grid">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<b>${x}</b>`).join('')}${celdas}</div>
    <p class="ayuda" style="margin:.6rem 0 0"><i class="cal-pt p"></i> reportes con avisos pendientes · <i class="cal-pt n"></i> reportes ya avisados</p>`);
  $('#modal-cuerpo').querySelectorAll('[data-cal]').forEach(b => b.addEventListener('click', () => { cerrarModal(); alElegir(b.dataset.cal); }));
  $('#modal-cuerpo').querySelectorAll('[data-cal-mes]').forEach(b => b.addEventListener('click', () => calendarioDias(sel, alElegir, b.dataset.calMes)));
}

/* ---------- Por avisar: envío en serie ---------- */
/* ---------- Avisos a la familia ----------
   Comunicaciones con la familia cuando el alumno NO cometió una falta: fue afectado por un compañero, tuvo un accidente
   o hay algo que la familia debe saber. Se guardan como incidencias con clase 'aviso' (en «incidencias» o en el link del
   maestro), quedan en el expediente y en el historial de mensajes, pero no cuentan como reportes. */
const TIPOS_AVISO = [['afectado', 'Fue afectado(a) por un compañero', '👥'], ['accidente', 'Accidente o salud', '🩹'], ['informativo', 'Aviso informativo', 'ℹ️']];
const tipoAv = av => TIPOS_AVISO.find(t => t[0] === av.tipoAviso) || TIPOS_AVISO[2];
const estAv = av => av.estado === 'cerrado' ? 'cerrado' : av.avisoFam ? 'enviado' : 'pendiente';
const EST_AV = { pendiente: ['Falta avisar a la familia', '#FBEAEA', '#8A1C1C'], enviado: ['Familia avisada', '#FFF4D6', '#5A4200'], cerrado: ['Cerrado', '#E6F2E8', '#1E5B2E'] };
const avPend = () => (incA.avisos || []).filter(a => estAv(a) === 'pendiente');
const avisosDeAl = k => (incA.avisos || []).filter(a => claveAl(a) === k).sort((x, y) => (y.fecha || '').localeCompare(x.fecha || ''));
const horaYa = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
// Alumnos afectados por compañeros dos o más veces en los últimos 30 días: posible acoso.
function posibleAcoso() {
  const desde = sumarDias(hoyISO(), -30), por = {};
  (incA.avisos || []).filter(a => a.tipoAviso === 'afectado' && (a.fecha || '') >= desde).forEach(a => (por[claveAl(a)] ||= []).push(a));
  return Object.values(por).filter(L => L.length >= 2).sort((a, b) => b.length - a.length);
}
function textoAviso(av) {
  const cuando = `${av.fecha === hoyISO() ? 'hoy' : `el ${fCorta(av.fecha)}`}${av.hora ? `, a las ${hora12(av.hora)}` : ''}`;
  const que = { afectado: `${cuando} su hijo(a) fue afectado(a) por la conducta de un compañero`, accidente: `${cuando} su hijo(a) tuvo un accidente en la escuela`, informativo: 'tenemos un aviso sobre su hijo(a)' }[av.tipoAviso] || 'tenemos un aviso sobre su hijo(a)';
  return `Buenas tardes, familia de ${titulo(nomInc(av))}, de ${gNomInc(grpInc(av)).replace(/[«»]/g, '')}. Le escribe la Subdirección de la Escuela Secundaria Técnica 17, turno vespertino, para informarle que ${que}${av.asignatura ? ` (${av.asignatura})` : ''}.

Lo que pasó: ${av.que || ''}${av.hizo ? `

Lo que hizo la escuela: ${av.hizo}` : ''}${av.tipoAviso === 'afectado' ? `

Su hijo(a) no cometió ninguna falta. Le avisamos para que esté enterado(a) y pueda platicarlo con él o ella en casa.` : ''}

Quedamos a sus órdenes para cualquier duda. Gracias.`;
}
function filaAviso(av) {
  const t = tipoAv(av), e = EST_AV[estAv(av)], li = av.incId ? (incA.lista || []).find(i => i.id === av.incId) : null;
  return `<div class="rep-fila" style="display:block;border-left:4px solid ${av.tipoAviso === 'accidente' ? '#D9822B' : av.tipoAviso === 'afectado' ? '#7A5BC4' : '#6B8BB5'}">
    <b>${t[2]} ${esc(titulo(nomInc(av)))}</b> <small>· ${gNomInc(grpInc(av))} · ${esc(t[1])} · ${fCorta(av.fecha)}${av.hora ? `, ${hora12(av.hora)}` : ''}${av.reporta ? ` · informa ${esc(av.reporta)}` : ''}${av.origen === 'maestro' ? ' (desde su link)' : ''}</small>
    <span class="etiqueta" style="background:${e[1]};color:${e[2]}">${e[0]}</span>
    <p style="margin:.3rem 0 0"><small><b>Lo que pasó:</b> ${esc(av.que || '')}${av.hizo ? `<br><b>Lo que hizo la escuela:</b> ${esc(av.hizo)}` : ''}${li ? `<br>🔗 Ligado al reporte de ${esc(titulo(nomInc(li)))} del ${fCorta(li.fecha)} (esto no se le dice a la familia)` : ''}${av.respuesta ? `<br>📩 <b>Respuesta de la familia:</b> ${esc(av.respuesta)}` : ''}${av.acuerdos ? `<br>🤝 <b>Acuerdos:</b> ${esc(av.acuerdos)}` : ''}${av.avisoFam ? `<br>📨 Avisado el ${fTab(fLoc(av.avisoFam))}` : ''}</small></p>
    ${cajaEditado(av)}
    <div class="fila-btn" style="margin-top:.35rem">${estAv(av) === 'pendiente' ? `<button type="button" class="btn oro chico" data-av-env="${av.id}">📲 Avisar a la familia</button>` : `<button type="button" class="btn linea chico" data-av-env="${av.id}">Volver a enviar</button>`}${estAv(av) !== 'cerrado' ? `<button type="button" class="btn linea chico" data-av-cer="${av.id}">Respuesta y cierre</button>` : ''}<button type="button" class="btn linea chico" data-av-ed="${av.id}">Editar</button>${av.curp ? `<button type="button" class="btn linea chico" data-ir-al="${esc(claveAl(av))}">Expediente</button>` : ''}</div></div>`;
}
function ligarAvisos(cont, alVolver) {
  const de = id => (incA.avisos || []).find(a => a.id === id);
  cont.querySelectorAll('[data-av-env]').forEach(b => b.addEventListener('click', () => enviarAviso(de(b.dataset.avEnv), alVolver)));
  cont.querySelectorAll('[data-av-cer]').forEach(b => b.addEventListener('click', () => cerrarAviso(de(b.dataset.avCer), alVolver)));
  cont.querySelectorAll('[data-av-ed]').forEach(b => b.addEventListener('click', () => formAviso(de(b.dataset.avEd), alVolver)));
}
function formAviso(av = null, alVolver = null, curpPre = '', liga = null) {
  const x = av || { fecha: liga?.fecha || hoyISO(), hora: liga?.hora || horaYa(), tipoAviso: liga ? 'afectado' : 'accidente', curp: curpPre || undefined, asignatura: liga?.asignatura || '', incId: liga?.id || null,
    hizo: liga ? `Se levantó un reporte al alumno responsable y se le dará seguimiento.` : '' };
  abrirModal(av ? 'Editar aviso a la familia' : 'Nuevo aviso a la familia', `
    <p class="ayuda" style="margin-top:0">Un aviso no es un reporte: el alumno no cometió falta. Queda en su expediente y en el historial de mensajes, pero no cuenta en sus reportes.</p>
    ${liga ? `<p class="aviso-dir" style="margin:.2rem 0 .6rem">🔗 Ligado al reporte de <b>${esc(titulo(nomInc(liga)))}</b> del ${fCorta(liga.fecha)}. Elige abajo al alumno <b>afectado</b>.</p>` : ''}
    <div class="campo"><label for="av-al">Alumno ${liga ? 'afectado' : ''}</label>${selectorAlumno('av', x.curp).replace('id="av-al"', 'id="av-al"')}</div>
    <div class="rp-nums"><div class="campo"><label for="av-tipo">Tipo de aviso</label><select id="av-tipo">${TIPOS_AVISO.map(([k, t, ic]) => `<option value="${k}" ${x.tipoAviso === k ? 'selected' : ''}>${ic} ${t}</option>`).join('')}</select></div>
      <div class="campo"><label for="av-asig">Clase o lugar</label><input id="av-asig" value="${esc(x.asignatura || '')}" placeholder="Educación Física, receso, entrada…"></div></div>
    <div class="rp-nums"><div class="campo"><label for="av-f">Fecha</label><input id="av-f" type="date" value="${x.fecha || hoyISO()}"></div><div class="campo"><label for="av-h">Hora</label><input id="av-h" type="time" value="${x.hora || ''}"></div></div>
    <div class="campo"><label for="av-rep">Quién informa</label><input id="av-rep" list="av-reps" value="${esc(x.reporta || '')}" placeholder="Nombre del maestro o de quien vio lo que pasó"><datalist id="av-reps">${nombresPersonal().map(n => `<option>${esc(n)}</option>`).join('')}</datalist></div>
    <div class="campo"><label for="av-que">Lo que pasó</label><textarea id="av-que" rows="3" maxlength="1500">${esc(x.que || '')}</textarea>
      <p class="rp-ej">💡 Ejemplo: En la clase de Educación Física se cortó la palma de la mano izquierda con la orilla de una banca. ${liga ? '<br><b>No escribas el nombre del otro alumno:</b> el mensaje dice «un compañero».' : ''}</p></div>
    <div class="campo"><label for="av-hizo">Lo que hizo la escuela</label><textarea id="av-hizo" rows="2" maxlength="1000">${esc(x.hizo || '')}</textarea>
      <p class="rp-ej">💡 Ejemplo: Se le lavó la herida y se le puso una gasa; está tranquilo y se quedó en clases.</p></div>
    <p id="av-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="av-ok">${av ? 'Guardar' : 'Guardar y avisar a la familia'}</button>${av ? '<button type="button" class="btn linea" id="av-borrar">Eliminar</button>' : ''}</div>`);
  $('#av-ok').addEventListener('click', async e => {
    const curp = $('#av-al').value, a = estado.alumnos.find(z => z.curp === curp);
    const d = { ...x, clase: 'aviso', curp: curp || null, tipoAviso: $('#av-tipo').value, asignatura: $('#av-asig').value.trim(), fecha: $('#av-f').value, hora: $('#av-h').value,
      reporta: $('#av-rep').value.trim(), que: $('#av-que').value.trim(), hizo: $('#av-hizo').value.trim(), estado: x.estado || 'pendiente' };
    if (a) { d.alumno = nombreCompleto(a); d.grado = a.grado; d.grupo = a.grupo; }
    if (!a && !av) { $('#av-err').textContent = 'Elige al alumno de la lista.'; return; }
    if (!d.fecha || d.que.length < 5) { $('#av-err').textContent = 'Falta la fecha o lo que pasó.'; return; }
    delete d.id; delete d._ruta; e.target.disabled = true;
    try {
      let id = av?.id;
      if (av) await setDoc(refInc(av), d); else { d.origen = 'manual'; d.creadoISO = new Date().toISOString(); id = (await addDoc(collection(db, 'incidencias'), d)).id; }
      bitacora(av ? 'aviso a la familia editado' : 'aviso a la familia registrado', d.alumno); cerrarModal();
      await trasGuardarInc(alVolver);
      if (!av) { const nuevo = (incA.avisos || []).find(z => (id && z.id === id) || (z.creadoISO === d.creadoISO && z.curp === d.curp)); if (nuevo) enviarAviso(nuevo, alVolver); }
      else aviso('Aviso guardado.');
    } catch (er) { e.target.disabled = false; cerrarModal(); errorInc(er); }
  });
  $('#av-borrar')?.addEventListener('click', async () => { if (!confirm('¿Eliminar este aviso? No se puede deshacer.')) return;
    try { await deleteDoc(refInc(av)); bitacora('aviso a la familia eliminado', x.alumno); cerrarModal(); await trasGuardarInc(alVolver); } catch (er) { cerrarModal(); errorInc(er); } });
}
async function enviarAviso(av, alVolver) {
  if (!av) return;
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const cont = av.curp ? contA.mapa[av.curp] : null;
  abrirModal('Avisar a la familia', `<p>${lineaPara(cont, 'con el aviso ya escrito')}</p>
    <div class="campo"><label for="ea-txt">Mensaje (puedes corregirlo antes de enviar)</label><textarea id="ea-txt" rows="11">${esc(textoAviso(av))}</textarea></div>
    <p class="ayuda">Revisa que no aparezca el nombre de otro alumno. Al enviar queda registrado que la escuela avisó a la familia (fecha y hora), como evidencia.</p>
    <div class="fila-btn">${btnPrincipal('ea-env', cont, 'el aviso')}${av.curp ? '<button type="button" class="btn linea" id="ea-tel">Editar teléfono</button>' : ''}</div>${btnsCanal(cont)}`);
  $('#ea-tel')?.addEventListener('click', () => formContacto(av.curp, () => enviarAviso(av, alVolver)));
  document.querySelectorAll('#modal-cuerpo [data-canal]').forEach(b => b.addEventListener('click', async () => {
    const canal = b.dataset.canal, txt = $('#ea-txt').value.trim(); if (!txt) return;
    await enviarCanal(canal, cont, txt);
    const t = new Date().toISOString();
    try { await updateDoc(refInc(av), { avisoFam: t, canalAviso: canal, estado: av.estado === 'cerrado' ? 'cerrado' : 'enviado' }); av.avisoFam = t;
      if (av.curp) await registrarMsg(av.curp, { tipo: 'aviso', canal, txt, inc: [av.id], alumno: titulo(nomInc(av)), g: grpInc(av), resumen: tipoAv(av)[1] });
      bitacora('aviso enviado a la familia', nomInc(av)); cerrarModal(); await trasGuardarInc(alVolver); aviso('Aviso registrado como enviado.'); }
    catch (e) { cerrarModal(); errorInc(e); }
  }));
}

/* ---------- Acta de entrega por salud ----------
   Cuando un alumno se siente mal y se entrega a su familia: lo que presentó, lo que hizo la escuela, a quién se
   entregó, las recomendaciones y las firmas con el dedo. No es un reporte: se guarda en «incidencias» con
   clase 'salud' y no cuenta en las faltas del alumno. La escuela no diagnostica: el acta solo dice lo observado. */
const SINTOMAS = ['Dolor abdominal', 'Fiebre', 'Vómito o náusea', 'Dolor de cabeza', 'Mareo o desmayo', 'Golpe o lesión', 'Dificultad para respirar', 'Crisis de ansiedad'];
function recomSalud(sint, urg) {
  const L = [`Llevar hoy mismo al alumno(a) a valoración médica${urg ? ', de preferencia al área de urgencias' : ''}.`];
  if (sint.includes('Dolor abdominal')) L.push('No darle alimentos, laxantes ni medicamentos para el dolor hasta que lo valore un médico.');
  else L.push('No darle medicamentos sin indicación del médico.');
  if (sint.includes('Golpe o lesión')) L.push('Vigilar si aparecen somnolencia, vómito, dolor de cabeza intenso o hinchazón, y en ese caso acudir de inmediato a urgencias.');
  L.push('Acudir de inmediato a urgencias si el malestar aumenta o aparecen fiebre alta, vómito persistente o dificultad para respirar.');
  L.push('Informar a la escuela el diagnóstico y entregar el justificante médico para las faltas que se presenten.');
  return L.join('\n');
}
async function formSalud(curpPre = '', alVolver = null) {
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const mf = miFirma.get();
  abrirModal('🩺 Acta de entrega por salud', `
    <p class="ayuda" style="margin-top:0">Para cuando un alumno se siente mal y se entrega a su familia. <b>No es un reporte</b>: no cuenta como falta. La escuela no diagnostica: anota solo lo que se observó.</p>
    <div class="campo"><label for="sa-al">Alumno</label>${selectorAlumno('sa', curpPre)}</div>
    <div class="rp-nums"><div class="campo"><label for="sa-f">Fecha</label><input id="sa-f" type="date" value="${hoyISO()}"></div><div class="campo"><label for="sa-h">Hora de entrega</label><input id="sa-h" type="time" value="${horaYa()}"></div></div>
    <div class="campo"><label>Lo que presentó</label><div class="fila-btn" style="gap:.3rem .9rem">${SINTOMAS.map((t, k) => `<label class="check"><input type="checkbox" data-sint="${k}"> ${t}</label>`).join('')}</div></div>
    <div class="campo"><label for="sa-que">Descripción</label><textarea id="sa-que" rows="3" maxlength="1200"></textarea>
      <p class="rp-ej">💡 Ejemplo: Durante la clase de Matemáticas refirió dolor de cabeza fuerte y se le vio pálido; dijo que no había desayunado.</p></div>
    <div class="campo"><label for="sa-at">Lo que hizo la escuela</label><textarea id="sa-at" rows="2" maxlength="800"></textarea>
      <p class="rp-ej">💡 Ejemplo: Se le llevó a la Subdirección, se le dio agua y se le mantuvo en reposo acompañado; se llamó a su mamá a las 5:40 p. m.</p></div>
    <div class="rp-nums"><div class="campo"><label for="sa-ent">Se entrega a (nombre)</label><input id="sa-ent" placeholder="Por ejemplo: Sra. Leydi Cu Sánchez"></div>
      <div class="campo"><label for="sa-par">Parentesco</label><input id="sa-par" placeholder="mamá, papá, tío, abuela…"></div></div>
    <label class="check"><input type="checkbox" id="sa-urg"> Se recomienda acudir a <b>urgencias</b> hoy mismo</label>
    <div class="campo"><label for="sa-rec">Recomendaciones a la familia (una por renglón; puedes cambiarlas)</label><textarea id="sa-rec" rows="6"></textarea></div>
    <p style="margin:.7rem 0 .2rem"><b>✍️ Firmas en tu celular</b></p>
    ${padFirma('sa-ff', 'Firma de quien recibe al alumno')}
    <div id="sa-fsw">${mf ? `<label class="check"><input type="checkbox" id="sa-mf" checked> Poner mi firma (Subdirección) <img src="${mf}" alt="Tu firma guardada" style="height:2.4rem;vertical-align:middle;background:#fff;border-radius:6px"></label> <button type="button" class="btn-texto" id="sa-mf-camb" style="color:var(--corteza)">cambiar mi firma</button>` : padFirma('sa-fs', 'Tu firma (Subdirección)', 'Se guarda en este celular para las siguientes actas y minutas.')}</div>
    <p id="sa-err" class="error" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="sa-ok">Guardar el acta</button></div>`);
  activarFirmas($('#modal-cuerpo'));
  const sint = () => [...document.querySelectorAll('[data-sint]:checked')].map(b => SINTOMAS[+b.dataset.sint]);
  let editada = false; const rec = $('#sa-rec');
  const regen = () => { if (!editada) rec.value = recomSalud(sint(), $('#sa-urg').checked); };
  regen(); rec.addEventListener('input', () => { editada = true; });
  document.querySelectorAll('[data-sint]').forEach(b => b.addEventListener('change', () => { if (b.checked && b.dataset.sint === '0') $('#sa-urg').checked = true; regen(); }));
  $('#sa-urg').addEventListener('change', regen);
  const llenaFam = () => { const c = contA.mapa?.[$('#sa-al').value]; if (c && !$('#sa-ent').value) { $('#sa-ent').value = c.tutor || ''; $('#sa-par').value = c.parentesco || ''; } };
  llenaFam(); $('#sa-al').addEventListener('change', llenaFam);
  $('#sa-mf-camb')?.addEventListener('click', () => { $('#sa-fsw').innerHTML = padFirma('sa-fs', 'Tu firma (Subdirección)', 'Se guarda en este celular.'); activarFirmas($('#sa-fsw')); });
  $('#sa-ok').addEventListener('click', async e => {
    const curp = $('#sa-al').value, a = estado.alumnos.find(z => z.curp === curp), err = $('#sa-err');
    if (!a) { err.textContent = 'Elige al alumno de la lista.'; return; }
    const d = { clase: 'salud', curp, alumno: nombreCompleto(a), grado: a.grado, grupo: a.grupo, fecha: $('#sa-f').value, hora: $('#sa-h').value,
      sintomas: sint(), que: $('#sa-que').value.trim(), atencion: $('#sa-at').value.trim(), entrega: $('#sa-ent').value.trim(), parentesco: $('#sa-par').value.trim(),
      urgencias: $('#sa-urg').checked, recomendaciones: rec.value.split('\n').map(t => t.trim()).filter(Boolean), estado: 'cerrado', origen: 'manual', creadoISO: new Date().toISOString(), reporta: estado.config?.subdirector || 'Subdirección', cargoReporta: 'Subdirección' };
    if (!d.fecha) { err.textContent = 'Falta la fecha.'; return; }
    if (!d.sintomas.length && d.que.length < 5) { err.textContent = 'Marca lo que presentó o descríbelo.'; return; }
    if (!d.entrega) { err.textContent = 'Escribe a quién se entrega al alumno.'; return; }
    const fF = leerFirma('sa-ff'), fSn = leerFirma('sa-fs'), fS = fSn || ($('#sa-mf')?.checked ? mf : '');
    if (fSn) miFirma.set(fSn);
    e.target.disabled = true; e.target.textContent = 'Guardando…';
    try {
      const pend = [fF && ['fam', fF, `${d.entrega}${d.parentesco ? ` (${d.parentesco})` : ''}`, 'Quien recibe'], fS && ['sub', fS, estado.config?.subdirector || 'Subdirección', 'Subdirector']].filter(Boolean);
      if (pend.length) { const refs = await guardarFirmas(curp, pend.map(([, png, quien, rol]) => ({ png, quien, rol })), 'salud'); d.firmas = {}; pend.forEach(([k], n) => { d.firmas[k] = refs[n]; }); }
      const id = (await Promise.race([addDoc(collection(db, 'incidencias'), d), new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('tardó'), { code: 'tardo' })), 20000))])).id;
      bitacora('acta de entrega por salud', d.alumno); cerrarModal();
      await trasGuardarInc(alVolver);
      opcionesSalud({ ...d, id }, alVolver);
    } catch (er) { console.error(er); e.target.disabled = false; e.target.textContent = 'Guardar el acta'; err.textContent = er.code === 'tardo' ? 'No hay conexión estable. Revisa el internet e inténtalo otra vez.' : 'No se pudo guardar. Vuelve a intentarlo.'; }
  });
}
const notaFirmasSalud = s => { const F = Object.values(s.firmas || {}); return F.length ? `Firmado digitalmente en el celular de la Subdirección el ${fechaLarga(fISO(F[0].fecha || s.fecha))} por: ${F.map(f => f.quien).join(', ')}.` : ''; };
function htmlSalud(s) {
  const f = estado.config || {}, g = grpInc(s), sub = conTitulo(f.subdirector || 'Jesús Rodríguez García'), alumno = iniciales(nomInc(s));
  const gradoTxt = ['', 'Primer', 'Segundo', 'Tercer'][+g[0]] || g[0], d = fISO(s.fecha), fechaTxt = `${String(d.getDate()).padStart(2, '0')} de ${fechaLarga(d).replace(/^\d+ de /, '')}`;
  const b = t => `<b>${esc(t)}</b>`, quien = `C. ${s.entrega}${s.parentesco ? ` (${s.parentesco})` : ''}`;
  const fp = k => pngFirma(s.curp, s.firmas?.[k]);
  const firma = (nom, cargo, png = '') => `<td width="50%" style="width:50%;padding:0 12pt;text-align:center;vertical-align:bottom;border:none">${png ? `<p style="margin:0;text-align:center;line-height:0"><img src="${png}" alt="" style="height:44pt;width:auto;max-width:160pt;margin-bottom:-10pt"></p>` : '<p style="margin:0;line-height:40pt">&nbsp;</p>'}<p style="margin:0;text-align:center">_________________________________</p><p style="margin:2pt 0 0;text-align:center"><b>${esc(nom)}</b></p><p style="margin:0;text-align:center">${esc(cargo)}</p></td>`;
  const presento = [(s.sintomas || []).join(', ').toLowerCase(), s.que ? sinOtrosAlumnos(s.que, s.curp) : ''].filter(Boolean).join('. ');
  return `<section class="hoja-imp rg" style="font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.45;text-align:justify">${membreteOficial('')}
    <p style="text-align:center;font-weight:700;margin:6pt 0 10pt">ACTA DE ENTREGA DEL ALUMNO(A) POR MOTIVOS DE SALUD</p>
    <p>En la Ciudad de San Francisco de Campeche, Campeche; siendo las ${b(`${s.hora || '____'} horas`)} del día ${b(fechaTxt)}, en las instalaciones de la Escuela ${b('Secundaria Técnica N.° 17')} Turno ${b('Vespertino')}, ubicada en ${b(f.domicilio || DOMICILIO_EST17)}, se hace constar lo siguiente:</p>
    <p>Durante la jornada escolar, el alumno(a) ${b(alumno)} del ${b(gradoTxt)} grado, grupo ${b(g.slice(1))}, presentó: ${esc(presento.replace(/\.?\s*$/, '.'))}</p>
    ${s.atencion ? `<p><b>Atención brindada por la escuela:</b> ${esc(s.atencion.replace(/\.?\s*$/, '.'))}</p>` : ''}
    <p>Por lo anterior, se hace entrega del alumno(a) a ${b(quien)}, a quien la escuela hace las siguientes <b>recomendaciones</b>:</p>
    <ol style="margin:4pt 0 8pt 16pt;padding:0">${(s.recomendaciones || []).map(r => `<li style="margin:0 0 5pt">${esc(r)}</li>`).join('')}</ol>
    ${s.urgencias ? '<p style="border:1pt solid #000;padding:5pt 8pt;font-weight:700;text-align:center">Por la intensidad de lo observado, la escuela recomienda acudir HOY MISMO al área de urgencias.</p>' : ''}
    <p>La escuela no realiza diagnósticos médicos: lo aquí descrito corresponde a lo observado durante la jornada escolar. ${b(quien)} manifiesta recibir al alumno(a) y quedar enterado(a) de las recomendaciones anteriores, comprometiéndose a informar a la escuela el diagnóstico médico.</p>
    <p style="margin-top:6pt">Con fundamento en el <b>Interés Superior de la Niñez</b> y en el derecho a la protección de la salud de niñas, niños y adolescentes.</p>
    <div style="break-inside:avoid"><p style="text-align:center;font-weight:700;margin:18pt 0 0">FIRMAN DE CONFORMIDAD</p>
    <table width="100%" style="width:100%;border-collapse:collapse;font-size:9.5pt"><tr>${firma(sub, 'Subdirector de la Escuela', fp('sub'))}${firma(quien, 'Recibe al alumno(a)', fp('fam'))}</tr></table>
    ${notaFirmasSalud(s) ? `<p style="margin:8pt 0 0;font-size:8pt;text-align:center">${esc(notaFirmasSalud(s))}</p>` : ''}</div></section>`;
}
const textoSalud = s => {
  const f = estado.config || {};
  return `ESCUELA SECUNDARIA TÉCNICA N.° 17 · Turno Vespertino\nActa de entrega por salud\n\nEstimado(a) ${s.entrega}:\n\nLe confirmamos que hoy ${fechaLarga(fISO(s.fecha))}${s.hora ? `, a las ${hora12(s.hora)}` : ''}, se le entregó a su hijo(a) ${titulo(nomInc(s))} porque durante la jornada escolar presentó: ${[(s.sintomas || []).join(', ').toLowerCase(), s.que].filter(Boolean).join('. ')}.${s.urgencias ? '\n\n⚠️ Le recomendamos acudir HOY MISMO al área de urgencias.' : ''}\n\nRecomendaciones:\n${(s.recomendaciones || []).map((r, k) => `${k + 1}. ${r}`).join('\n')}\n\nPor favor infórmenos el diagnóstico. Le deseamos una pronta recuperación.${notaFirmasSalud(s) ? `\n\n✍️ ${notaFirmasSalud(s)}` : ''}\n\nAtentamente,\n${f.subdirector || 'Jesús Rodríguez García'}\nSubdirector del Turno Vespertino`;
};
async function opcionesSalud(s, alVolver = null) {
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const cont = s.curp ? contA.mapa[s.curp] : null;
  abrirModal('🩺 Acta de entrega por salud', `<p>Acta de <b>${esc(titulo(nomInc(s)))}</b>, ${fCorta(s.fecha)}${s.firmas?.fam ? ' · ✍️ firmada por quien lo recibió' : ''}.</p>
    <div class="fila-btn"><button type="button" class="btn oro" id="so-imp">🖨️ Imprimir o guardar en PDF</button></div>
    <div class="campo" style="margin-top:.8rem"><label for="so-txt">Mensaje para la familia (puedes corregirlo)</label><textarea id="so-txt" rows="9">${esc(textoSalud(s))}</textarea></div>
    <div class="fila-btn">${btnPrincipal('so-env', cont, 'el acta')}</div>${btnsCanal(cont)}`);
  $('#so-imp').addEventListener('click', async () => { if (s.firmas && !contA.mapa) { try { await cargarContactos(); } catch {} } imprimir(htmlSalud(s)); });
  document.querySelectorAll('#modal-cuerpo [data-canal]').forEach(b => b.addEventListener('click', async () => {
    const canal = b.dataset.canal, txt = $('#so-txt').value.trim(); if (!txt) return;
    await enviarCanal(canal, cont, txt);
    try { if (s.curp) await registrarMsg(s.curp, { tipo: 'aviso', canal, txt, inc: [s.id], alumno: titulo(nomInc(s)), g: grpInc(s), resumen: 'Acta de entrega por salud' }); bitacora('acta de salud enviada a la familia', nomInc(s)); aviso('Mensaje registrado.'); } catch (e) { console.warn(e); }
  }));
}

/* ---------- Revisión de uniforme (grupal y rápida) ----------
   Se escoge una falta y se va tocando a los alumnos que la tienen; se pueden mezclar grupos y varias faltas por alumno.
   A cada alumno le queda su registro como «Tareas y material» (clase 'cumplimiento', falta 'uniforme'): no es un
   reporte de conducta. Después sale la fila de mensajes, uno por familia, y un mensaje general por grupo sin nombres. */
const UNIF = ['Uniforme que no es del día', 'Tenis en lugar de zapatos', 'Uniforme incompleto', 'Prenda que no es del uniforme', 'Sin suéter o chamarra del uniforme'];
const unifMes = (curp, iso = hoyISO()) => (incA.cumpl || []).filter(i => i.curp === curp && (i.faltas || []).includes('uniforme') && (i.fecha || '').slice(0, 7) === iso.slice(0, 7)).length;
const ORD_TX = ['', 'primera', 'segunda', 'tercera', 'cuarta', 'quinta', 'sexta', 'séptima', 'octava', 'novena', 'décima'];
function formUniforme(alVolver = null) {
  const marcas = {}; let pincel = UNIF[0], g = (() => { try { return sessionStorage.getItem('rye_unif_g') || ''; } catch { return ''; } })() || LISTA_GRUPOS[0].id;
  abrirModal('👕 Revisión de uniforme', `
    <p class="ayuda" style="margin-top:0"><b>1.</b> Toca qué le falta. <b>2.</b> Toca a los alumnos que lo tienen. Puedes cambiar de falta y de grupo sin perder lo marcado; si un alumno tiene dos faltas, tócalo con cada una. No es un reporte de conducta.</p>
    <div class="rp-nums"><div class="campo"><label for="un-g">Grupo</label><select id="un-g">${LISTA_GRUPOS.map(x => `<option value="${x.id}" ${x.id === g ? 'selected' : ''}>${x.grado}.° ${x.grupo}</option>`).join('')}</select></div>
      <div class="campo"><label for="un-f">Fecha</label><input id="un-f" type="date" value="${hoyISO()}"></div></div>
    <div class="campo"><label>¿Qué le falta?</label><div class="fila-btn" id="un-pin" style="gap:.35rem">${UNIF.map((t, k) => `<button type="button" class="btn chico ${k ? 'linea' : 'oro'}" data-pin="${esc(t)}">${t}</button>`).join('')}<button type="button" class="btn linea chico" data-pin="__otro">Otro…</button></div>
      <input id="un-otro" maxlength="80" placeholder="Por ejemplo: gorra o accesorios que no son del uniforme" hidden style="margin-top:.4rem;width:100%"></div>
    <p style="margin:.6rem 0 .3rem"><b id="un-tit"></b> <small id="un-n"></small></p>
    <div id="un-lista" class="busq-lista"></div>
    <p class="error" id="un-err" role="alert"></p>
    <div class="fila-btn"><button type="button" class="btn oro" id="un-ok">Guardar</button></div>`);
  const nMarc = () => Object.values(marcas).filter(m => m.f.size).length;
  const pinta = () => {
    const A = estado.alumnos.filter(a => a.estado === 'activo' && `${a.grado}${a.grupo}` === g).sort(ordenAlumno);
    $('#un-tit').textContent = `Marcando: ${pincel === '__otro' ? ($('#un-otro').value.trim() || 'otro (escríbelo arriba)') : pincel}`;
    $('#un-n').textContent = nMarc() ? `· ${nMarc()} alumno${nMarc() === 1 ? '' : 's'} marcado${nMarc() === 1 ? '' : 's'} en total` : '';
    $('#un-lista').innerHTML = A.length ? A.map(a => { const m = marcas[a.curp]?.f, n = unifMes(a.curp);
      return `<button type="button" class="busq-fila" data-un="${a.curp}" style="${m?.size ? 'background:#FBEDEC;border-color:#C0392B' : ''}"><b>${m?.size ? '✔ ' : ''}${esc(nombreCompleto(a))}</b><span>${m?.size ? esc([...m].join(', ')) : ''}${n ? `${m?.size ? ' · ' : ''}${n} vez${n === 1 ? '' : 'es'} este mes` : ''}</span></button>`; }).join('') : '<p class="ayuda">No hay alumnos en este grupo.</p>';
    $('#un-lista').querySelectorAll('[data-un]').forEach(b => b.addEventListener('click', () => {
      const t = pincel === '__otro' ? $('#un-otro').value.trim() : pincel;
      if (!t) { $('#un-err').textContent = 'Escribe qué le falta en el cuadro de «Otro».'; return; }
      $('#un-err').textContent = '';
      const a = estado.alumnos.find(z => z.curp === b.dataset.un), m = marcas[a.curp] ||= { a, f: new Set() };
      m.f.has(t) ? m.f.delete(t) : m.f.add(t); pinta();
    }));
  };
  pinta();
  $('#un-g').addEventListener('change', e => { g = e.target.value; try { sessionStorage.setItem('rye_unif_g', g); } catch { /* */ } pinta(); });
  $('#un-otro').addEventListener('input', pinta);
  $('#un-pin').querySelectorAll('[data-pin]').forEach(b => b.addEventListener('click', () => {
    pincel = b.dataset.pin; $('#un-pin').querySelectorAll('[data-pin]').forEach(x => x.className = `btn chico ${x === b ? 'oro' : 'linea'}`);
    $('#un-otro').hidden = pincel !== '__otro'; if (pincel === '__otro') $('#un-otro').focus(); pinta();
  }));
  $('#un-ok').addEventListener('click', async e => {
    const M = Object.values(marcas).filter(m => m.f.size), fecha = $('#un-f').value, err = $('#un-err');
    if (!M.length) { err.textContent = 'Toca al menos a un alumno.'; return; }
    if (!fecha) { err.textContent = 'Falta la fecha.'; return; }
    e.target.disabled = true; e.target.textContent = 'Guardando…';
    const lote = 'u' + Date.now().toString(36), ahora = new Date().toISOString(), quien = estado.config?.subdirector || 'Subdirección';
    const tot = gg => estado.alumnos.filter(a => a.estado === 'activo' && `${a.grado}${a.grupo}` === gg).length;
    try {
      const docs = M.map(({ a, f }) => ({ clase: 'cumplimiento', origen: 'subdireccion', reporta: quien, cargoReporta: 'Subdirección', curp: a.curp, alumno: nombreCompleto(a), grado: a.grado, grupo: a.grupo,
        fecha, asignatura: 'Revisión de uniforme', faltas: ['uniforme'], uniforme: [...f], nota: [...f].join(', ').toLowerCase(), urgente: true, lote: `${lote}-${a.grado}${a.grupo}`, nLote: M.filter(m => m.a.grado === a.grado && m.a.grupo === a.grupo).length, totalGrupo: tot(`${a.grado}${a.grupo}`), creadoISO: ahora }));
      const ids = await Promise.race([Promise.all(docs.map(d => addDoc(collection(db, 'incidencias'), d))), new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('tardó'), { code: 'tardo' })), 25000))]);
      const R = docs.map((d, k) => ({ ...d, id: ids[k].id }));
      (incA.cumpl ||= []).push(...R.filter(r => !incA.cumpl.some(x => x.id === r.id)));
      bitacora(`revisión de uniforme (${R.length} alumnos)`, ''); cerrarModal();
      aviso(`Listo: quedó registrado para ${R.length} alumno${R.length === 1 ? '' : 's'}.`);
      colaUniforme(R, alVolver);
    } catch (er) { console.error(er); e.target.disabled = false; e.target.textContent = 'Guardar'; err.textContent = er.code === 'tardo' ? 'No hay conexión estable. Revisa el internet e inténtalo otra vez.' : 'No se pudo guardar. Vuelve a intentarlo.'; }
  });
}
function textoUnifFam(i) {
  const n = unifMes(i.curp, i.fecha), d = fISO(i.fecha), hoy = i.fecha === hoyISO(), L = i.uniforme || [i.nota];
  return `Estimada familia de *${titulo(nomInc(i))}* (${grpInc(i)[0]}.° ${grpInc(i).slice(1)}):\nLe informamos que ${hoy ? 'hoy, ' : 'el '}${DIAS_SEMX[d.getDay()]} ${d.getDate()}${hoy ? ',' : ''} su hijo(a) se presentó a la escuela sin el uniforme correcto: ${L.join(', ').toLowerCase()}.\nLe pedimos su apoyo para que asista con el uniforme completo que corresponde a cada día.${n >= 3 ? `\n\nCon esta, suman ${n} ocasiones en el mes, por lo que le pediremos acudir a la escuela para platicarlo.` : n === 2 ? '\n\nEs la segunda ocasión en el mes.' : ''}\n\nAtentamente,\n${estado.config?.subdirector || 'Subdirección'}\nSubdirector del Turno Vespertino`;
}
function textoUnifGrupo(I) {
  const g = grpInc(I[0]), F = [...new Set(I.flatMap(i => i.uniforme || []))].map(t => t.toLowerCase()), quienes = I.length >= (I[0].totalGrupo || 99) * 0.5 ? 'la mayoría de los alumnos' : 'varios alumnos';
  return `Buenas tardes, padres de familia de ${g[0]}.° ${g.slice(1)}.\nHoy, en la revisión de uniforme, ${quienes} se presentaron sin el uniforme correcto${F.length ? ` (${F.join('; ')})` : ''}.\nLes pedimos revisar que sus hijos asistan con el uniforme completo que corresponde a cada día, y zapatos escolares. A cada familia se le avisa en lo personal.\n\nAtentamente,\n${estado.config?.subdirector || 'Subdirección'}\nSubdirector del Turno Vespertino`;
}
async function colaUniforme(R, alVolver = null) {
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const porG = {}; R.forEach(i => (porG[grpInc(i)] ||= []).push(i));
  const grEnv = new Set();
  const pinta = () => {
    const falta = R.filter(i => !i.avisoFam).length;
    abrirModal('👕 Avisos de uniforme', `<p class="ayuda" style="margin-top:0">Toca «Enviar», manda el mensaje y regresa para el siguiente. Cada familia solo ve lo de su hijo(a). ${falta ? `Faltan <b>${falta}</b>.` : '<b>✅ Ya se avisó a todas las familias.</b>'} Si lo dejas para después, siguen en Convivencia, en «Tareas y material», en la lista de «Avisar hoy».</p>
      ${Object.entries(porG).sort().map(([g, I]) => `<h3 style="margin:.8rem 0 .3rem">${gNomInc(g)} · ${I.length}</h3>
        ${I.map(i => { const c = contA.mapa?.[i.curp], n = unifMes(i.curp, i.fecha); return `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${esc(titulo(nomInc(i)))}</b><br><small>${esc((i.uniforme || []).join(', '))}${n >= 2 ? ` · ${n >= 3 ? '⚠ ' : ''}${n} veces este mes${n >= 3 ? ', conviene citar' : ''}` : ''}${telOk(c) ? '' : ' · sin teléfono registrado'}</small></span><button type="button" class="btn ${i.avisoFam ? 'linea' : 'oro'} chico" data-uf="${i.id}">${i.avisoFam ? '✓ Enviado' : '📲 Enviar'}</button></div>`; }).join('')}
        <div class="fila-btn" style="margin-top:.3rem"><button type="button" class="btn ${grEnv.has(g) ? 'linea' : 'linea'} chico" data-ug="${g}">📢 ${grEnv.has(g) ? '✓ ' : ''}Mensaje general al grupo de papás (sin nombres)</button></div>`).join('')}
      <div class="fila-btn" style="margin-top:.8rem"><button type="button" class="btn linea" id="uf-fin">Terminar</button></div>`);
    document.querySelectorAll('#modal-cuerpo [data-uf]').forEach(b => b.addEventListener('click', async () => {
      const i = R.find(z => z.id === b.dataset.uf), c = contA.mapa?.[i.curp], txt = textoUnifFam(i);
      await enviarCanal(canalPref(c), c, txt);
      try { const t = new Date().toISOString(); await updateDoc(refInc(i), { avisoFam: t }); i.avisoFam = t; const x = (incA.cumpl || []).find(z => z.id === i.id); if (x) x.avisoFam = t;
        await registrarMsg(i.curp, { tipo: 'reporte', canal: canalPref(c), txt, inc: [i.id], alumno: titulo(nomInc(i)), g: grpInc(i), resumen: 'Revisión de uniforme' }); } catch (e) { console.warn(e); }
      pinta();
    }));
    document.querySelectorAll('#modal-cuerpo [data-ug]').forEach(b => b.addEventListener('click', () => { grEnv.add(b.dataset.ug); open('https://wa.me/?text=' + encodeURIComponent(textoUnifGrupo(porG[b.dataset.ug])), '_blank', 'noopener'); pinta(); }));
    $('#uf-fin').addEventListener('click', () => { cerrarModal(); alVolver ? alVolver() : (esCV(estado.pestana) && panelDirectivo()); });
  };
  pinta();
}
function cerrarAviso(av, alVolver) {
  if (!av) return;
  abrirModal('Respuesta de la familia y cierre', `<p><b>${esc(titulo(nomInc(av)))}</b> · ${esc(tipoAv(av)[1])} · ${fCorta(av.fecha)}</p>
    <div class="campo"><label for="ca-resp">¿Qué contestó la familia?</label><textarea id="ca-resp" rows="3">${esc(av.respuesta || '')}</textarea><p class="rp-ej">💡 Ejemplo: La mamá agradeció el aviso y dijo que lo llevará al médico por la tarde.</p></div>
    <div class="campo"><label for="ca-ac">Acuerdos (si hubo)</label><textarea id="ca-ac" rows="2">${esc(av.acuerdos || '')}</textarea><p class="rp-ej">💡 Ejemplo: Si mañana le duele, la mamá avisará por la mañana.</p></div>
    <label class="check"><input type="checkbox" id="ca-cerrar" checked> Cerrar el aviso (ya no requiere nada más)</label>
    <div class="fila-btn"><button type="button" class="btn oro" id="ca-ok">Guardar</button></div>`);
  $('#ca-ok').addEventListener('click', async e => { e.target.disabled = true;
    const d = { respuesta: $('#ca-resp').value.trim(), acuerdos: $('#ca-ac').value.trim(), estado: $('#ca-cerrar').checked ? 'cerrado' : (av.avisoFam ? 'enviado' : 'pendiente') };
    if (d.estado === 'cerrado') d.cerradoISO = new Date().toISOString();
    try { await updateDoc(refInc(av), d); bitacora('aviso a la familia ' + (d.estado === 'cerrado' ? 'cerrado' : 'actualizado'), nomInc(av)); cerrarModal(); await trasGuardarInc(alVolver); aviso('Guardado.'); }
    catch (er) { cerrarModal(); errorInc(er); } });
}
function cajaAcoso() {
  const A = posibleAcoso(); if (!A.length) return '';
  return `<div class="tarjeta" style="border-left:4px solid #8A1C1C"><h3 style="margin:0 0 .3rem">⚠️ Posible acoso</h3><p class="ayuda" style="margin:0 0 .4rem">Alumnos afectados por compañeros dos o más veces en los últimos 30 días. Conviene revisar sus casos con su tutor.</p>
    ${A.map(L => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${esc(titulo(nomInc(L[0])))}</b> <small>· ${gNomInc(grpInc(L[0]))} · ${L.length} veces: ${L.map(a => fCorta(a.fecha)).join(', ')}</small></span><button type="button" class="btn linea chico" data-ir-al="${esc(claveAl(L[0]))}">Ver expediente</button></div>`).join('')}</div>`;
}
function tabAvisos() {
  if (!cvCargar('cv-avisos')) return;
  const A = incA.avisos || [], P = A.filter(a => estAv(a) === 'pendiente'), E = A.filter(a => estAv(a) === 'enviado'), C = A.filter(a => estAv(a) === 'cerrado');
  const p = $('#panel');
  p.innerHTML = `<div class="tarjeta"><h2>📣 Avisos a la familia</h2>
    <p class="ayuda">Para cuando el alumno <b>no cometió una falta</b>: lo ofendió o lo agredió un compañero, tuvo un accidente o hay algo que su familia debe saber. Queda en su expediente, pero <b>no cuenta como reporte</b>.</p>
    <details class="ayuda-det"><summary>¿Cómo funciona?</summary><p class="ayuda">1. Toca «Nuevo aviso» o, desde el reporte del alumno que agredió, «👥 Avisar a la familia del afectado». 2. Se abre el mensaje listo para WhatsApp o SMS; revísalo y envíalo. 3. Cuando la familia conteste, toca «Respuesta y cierre» y anota la respuesta y los acuerdos. Los maestros también pueden mandar avisos desde su link (por ejemplo, un accidente en su clase) y te llegan aquí.</p></details>
    <div class="fila-btn"><button type="button" class="btn oro" id="av-nuevo">Nuevo aviso</button></div></div>
  ${cajaAcoso()}
  <div class="tarjeta"><h3 style="margin:0 0 .3rem">🔴 Por avisar (${P.length})</h3>${P.length ? P.map(filaAviso).join('') : '<p class="vacio">✅ No hay avisos pendientes.</p>'}</div>
  ${E.length ? `<div class="tarjeta"><h3 style="margin:0 0 .3rem">🟡 Avisados, sin cerrar (${E.length})</h3>${E.map(filaAviso).join('')}</div>` : ''}
  ${C.length ? `<details class="tarjeta"><summary><h3 style="display:inline">🟢 Cerrados (${C.length})</h3></summary>${C.map(filaAviso).join('')}</details>` : ''}`;
  const aqui = () => { if (estado.pestana === 'cv-avisos') tabAvisos(); };
  $('#av-nuevo').addEventListener('click', () => formAviso(null, aqui));
  ligarAvisos(p, aqui); ligarIrAl(p);
}
// Reportes que el tutor ya tiene en su link pero no ha marcado «Enterado» (desde el día siguiente al reporte).
function sinEnterado() {
  const hoy = hoyISO(), porG = {};
  (incA.lista || []).filter(i => !i.tutorEnterado && !i.avisoTutor && estInc(i) !== 'atendido' && (i.fecha || '') < hoy && !reportaEsTutor(i)).forEach(i => { const g = grpInc(i); if (TUTORES[g] && linkTutor(g)) (porG[g] ||= []).push(i); });
  return porG;
}
function cajaEnterados() {
  const porG = sinEnterado(), G = Object.keys(porG).sort(); if (!G.length) return '';
  return `<div class="tarjeta" style="border-left:5px solid #D9A441"><h3 style="margin:0 0 .3rem">👀 Tutores que no han marcado «Enterado»</h3>
    <p class="ayuda">Los reportes ya les aparecen en su link («Mi grupo»). Si no los marcan como enterados, recuérdaselo con un mensaje: no lleva nombres de alumnos.</p>
    ${G.map(g => { const I = porG[g], lk = linkTutor(g), mas = I.map(i => i.fecha).sort()[0];
      return `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${gNomInc(g)}</b> · ${esc(titulo(lk.maestro))} <small>· ${I.length} reporte${I.length === 1 ? '' : 's'} sin «Enterado» · el más antiguo del ${fCorta(mas)}</small></span><button type="button" class="btn oro chico" data-rec-tut="${g}">📲 Recordarle</button></div>`; }).join('')}</div>`;
}
function ligarEnterados(p) {
  p.querySelectorAll('[data-rec-tut]').forEach(b => b.addEventListener('click', async () => {
    const g = b.dataset.recTut, I = sinEnterado()[g] || [], lk = linkTutor(g); if (!lk) return;
    await cargarTelPersonal();
    const txt = `Maestro(a) ${titulo(lk.maestro)}: en su link de tutor(a) de ${g[0]}.° ${g.slice(1)} tiene ${I.length} reporte${I.length === 1 ? '' : 's'} de su grupo sin marcar «Enterado». Por favor entre a «Mi grupo», léalos y toque «Enterado»; si les dio seguimiento, regístrelo ahí mismo.\n${urlLinkPersonal(lk.id)}\n\nGracias.\n${estado.config?.subdirector || 'Subdirección'}`;
    abrirWA(TUTORES[g], txt); aviso('Se abrió WhatsApp con el recordatorio para el tutor.');
  }));
}
function tabAvisar() {
  if (!cvA.vistos) cvA.vistos = [];
  if (!cvCargar('cv-avisar')) return;
  const hoy = hoyISO(), desde = { hoy, semana: sumarDias(hoy, -7), mes: sumarDias(hoy, -31), todo: '' }[cvA.rango];
  const cit = citPorEnviar();
  const porAl = {}; porAvisar(desde).forEach(i => (porAl[claveAl(i)] ||= []).push(i));
  const items = Object.entries(porAl).map(([k, I]) => ({ k, I: I.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')) })).sort((a, b) => grpInc(a.I[0]).localeCompare(grpInc(b.I[0])) || nomInc(a.I[0]).localeCompare(nomInc(b.I[0]), 'es'));
  const p = $('#panel'), contDe = i => i.curp ? contA.mapa?.[i.curp] : null;
  p.innerHTML = `${cajaEnterados()}<div class="tarjeta"><h2>📲 Por avisar a las familias</h2>
    <details class="ayuda-det"><summary>¿Cómo funciona?</summary><p class="ayuda">Toca <b>Enviar</b>: se abre WhatsApp con el mensaje listo y al teléfono del directorio. Regresa a esta página y sigue con el siguiente. Cada envío queda registrado solo; si alguno no salió, márcalo con <b>No se envió</b> abajo. Si WhatsApp te dice que el número no tiene WhatsApp, regresa y toca <b>💬 No tiene WhatsApp: mandar SMS</b>: sale el mismo mensaje por SMS y esa familia queda marcada para que los siguientes avisos salgan por SMS. Con <b>Otra forma</b> también puedes llamar o copiar el mensaje.</p></details>
    <div class="fila-btn">${[['hoy', 'De hoy'], ['semana', 'Últimos 7 días'], ['mes', 'Último mes'], ['todo', 'Todos']].map(([k, t]) => `<button type="button" class="btn ${cvA.rango === k ? 'oro' : 'linea'} chico" data-rg="${k}">${t}</button>`).join('')}</div></div>
  ${cvA.vistos.length ? `<div class="tarjeta"><h3 style="margin:0 0 .3rem">Enviados hace un momento</h3>${cvA.vistos.map(v => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span>✓ <b>${esc(v.alumno)}</b> <small>· ${esc(TIPO_MSG[v.tipo])} · ${hLoc(v.t)}${v.canal && v.canal !== 'wa' ? ` · por ${CANAL[v.canal]}` : ''}</small></span><span class="fila-btn" style="margin:0">${(!v.canal || v.canal === 'wa') && v.curp && v.id && telOk(contA.mapa?.[v.curp]) ? `<button type="button" class="btn linea chico" data-sms="${v.curp}|${v.id}">💬 No tiene WhatsApp: mandar SMS</button>` : ''}<button type="button" class="btn linea chico" data-anu="${v.curp}|${v.id}">No se envió</button></span></div>`).join('')}</div>` : ''}
  ${cit.length ? `<div class="tarjeta"><h3 style="margin:0 0 .3rem">Citatorios por enviar (${cit.length})</h3>${cit.map(i => `${filaCV(i, `<br><small>📅 Cita: ${fCorta(i.cita.fecha)}, ${hora12(i.cita.hora)}${i.cita.porConfirmar ? ' · <b>propuesta por el maestro, confirma la fecha</b>' : ''}</small>`)}<span class="fila-btn" style="margin:0">${btnCitaPend(i)}</span></div>`).join('')}</div>` : ''}
  <div class="tarjeta"><h3 style="margin:0 0 .3rem">Avisos de reporte (${items.length} familia${items.length === 1 ? '' : 's'})</h3>
    ${items.length ? items.map((x, n) => { const i = x.I[0], c = contDe(i); return `${filaCV(i, `<br><small>${x.I.length} reporte${x.I.length === 1 ? '' : 's'}: ${esc([...new Set(x.I.flatMap(z => esConf(z) ? ['Asunto confidencial'] : z.tipos || []))].join(', '))} · ${telOk(c) ? `${esc(c.tutor || 'Familia')} · ${fmtTel(c.tel)}` : '<b style="color:var(--rojo)">sin teléfono en la agenda</b>'}</small>`)}
      <span class="fila-btn" style="margin:0">${n === 0 ? '<span class="etiqueta" style="background:#FFF1C9;color:#5A4200">Siguiente</span>' : ''}<button type="button" class="btn oro chico" data-av="${esc(x.k)}">${canalPref(c) === 'sms' ? '💬 Enviar SMS' : '📲 Enviar'}</button><button type="button" class="btn linea chico" data-av-otro="${esc(x.k)}" title="SMS, llamada o copiar">Otra forma</button>${!telOk(c) && i.curp ? `<button type="button" class="btn linea chico" data-av-tel="${i.curp}">Agregar teléfono</button>` : ''}<button type="button" class="btn linea chico" data-av-no="${esc(x.k)}">No requiere aviso</button></span></div>`; }).join('') : '<p class="vacio">✓ No hay avisos pendientes en este periodo.</p>'}</div>`;
  p.querySelectorAll('[data-rg]').forEach(b => b.addEventListener('click', () => { cvA.rango = b.dataset.rg; tabAvisar(); }));
  p.querySelectorAll('[data-av-tel]').forEach(b => b.addEventListener('click', () => formContacto(b.dataset.avTel, () => panelDirectivo())));
  p.querySelectorAll('[data-av-otro]').forEach(b => b.addEventListener('click', () => enviarAFamilia(porAl[b.dataset.avOtro], () => panelDirectivo())));
  p.querySelectorAll('[data-sms]').forEach(b => b.addEventListener('click', async () => { const [curp, id] = b.dataset.sms.split('|'); await reenviarSMS(curp, id); panelDirectivo(); }));
  p.querySelectorAll('[data-av]').forEach(b => b.addEventListener('click', async () => {
    const I = porAl[b.dataset.av], i0 = I[0], c = contDe(i0), txt = textoAFamilia(I), canal = canalPref(c);
    await enviarCanal(canal, c, txt);
    const t = new Date().toISOString(); I.forEach(i => i.avisoFam = t);
    try { await Promise.all(I.map(i => updateDoc(refInc(i), { avisoFam: t }))); } catch (e) { errorInc(e); return; }
    const m = await registrarMsg(i0.curp, { tipo: 'reporte', canal, txt, inc: I.map(i => i.id), alumno: titulo(nomInc(i0)), g: grpInc(i0), resumen: [...new Set(I.flatMap(z => z.tipos || []))].join(', ') });
    cvA.vistos = [{ ...(m || { id: '', t }), tipo: 'reporte', canal, alumno: titulo(nomInc(i0)), curp: i0.curp }, ...cvA.vistos].slice(0, 8);
    bitacora('aviso de reporte enviado a la familia', nomInc(i0)); panelDirectivo();
  }));
  p.querySelectorAll('[data-av-no]').forEach(b => b.addEventListener('click', async () => {
    const I = porAl[b.dataset.avNo]; I.forEach(i => i.noAvisar = true);
    try { await Promise.all(I.map(i => updateDoc(refInc(i), { noAvisar: true }))); panelDirectivo(); } catch (e) { errorInc(e); }
  }));
  p.querySelectorAll('[data-anu]').forEach(b => b.addEventListener('click', async () => { const [curp, id] = b.dataset.anu.split('|'); if (!curp || !id) { aviso('Este envío no tiene familia ligada; corrígelo desde el reporte.', true); return; } await anularMsg(curp, id); cvA.vistos = cvA.vistos.filter(v => v.id !== id); panelDirectivo(); }));
  ligarBotonesInc(p); ligarEnterados(p);
}

/* ---------- Citas ---------- */
function tabCitas() {
  if (!cvCargar('cv-citas')) return;
  const hoy = hoyISO(), C = (incA.lista || []).filter(i => i.cita), p = $('#panel');
  const porEnv = C.filter(i => !i.cita.enviado && !i.cita.resultado);
  const prox = C.filter(i => i.cita.enviado && !i.cita.resultado && i.cita.fecha >= hoy).sort((a, b) => (a.cita.fecha + a.cita.hora).localeCompare(b.cita.fecha + b.cita.hora));
  const venc = C.filter(i => i.cita.enviado && !i.cita.resultado && i.cita.fecha < hoy);
  const hechas = C.filter(i => i.cita.resultado).sort((a, b) => (b.cita.fecha || '').localeCompare(a.cita.fecha || '')).slice(0, 25);
  const fila = (i, btn) => `${filaCV(i, `<br><small>📅 ${fCorta(i.cita.fecha)}, ${hora12(i.cita.hora)} · con ${esc(i.cita.con || '—')}${i.cita.motivo ? ` · ${esc(i.cita.motivo)}` : ''}${i.cita.resultado ? ` · <b>${RES_CITA[i.cita.resultado] || ''}</b>${i.cita.acuerdos ? `: ${esc(i.cita.acuerdos)}` : ''}` : ''}</small>`)}<span class="fila-btn" style="margin:0">${btn}</span></div>`;
  const sec = (t, A, f) => A.length ? `<div class="tarjeta"><h3 style="margin:0 0 .3rem">${t} (${A.length})</h3>${A.map(f).join('')}</div>` : '';
  p.innerHTML = `<div class="tarjeta"><h2>📅 Citas con las familias</h2><p class="ayuda">Todas las citas: las que falta avisar, las próximas, las que ya pasaron sin anotar cómo fueron y las últimas atendidas.</p></div>
    ${sec('Falta enviar el citatorio', porEnv, i => fila(i, btnCitaPend(i)))}
    ${sec('Próximas', prox, i => fila(i, `${i.cita.fecha === hoy ? '<span class="etiqueta" style="background:#FFF1C9;color:#5A4200">Hoy</span>' : ''}<button type="button" class="btn linea chico" data-inc-res="${i.id}">Anotar resultado</button>`))}
    ${sec('Ya pasaron y no tienen resultado', venc, i => fila(i, `<button type="button" class="btn oro chico" data-inc-res="${i.id}">Anotar resultado</button>`))}
    ${sec('Últimas atendidas', hechas, i => fila(i, ''))}
    ${C.length ? '' : '<div class="tarjeta"><p class="vacio">Todavía no hay citas registradas.</p></div>'}`;
  ligarBotonesInc(p);
}

/* ---------- Mensajes enviados ---------- */
function tabMensajes() {
  if (!cvCargar('cv-msj')) return;
  const hoy = hoyISO(), desde = { hoy, semana: sumarDias(hoy, -7), mes: sumarDias(hoy, -31), todo: '' }[cvA.mRango];
  const M = todosMensajes().filter(m => (!desde || fLoc(m.t) >= desde) && (cvA.mGrupo === 'todos' || m.g === cvA.mGrupo));
  const p = $('#panel'); let dia = '';
  p.innerHTML = `<div class="tarjeta"><h2>Mensajes enviados</h2>
    <p class="ayuda">Todo lo que salió desde la plataforma por WhatsApp, SMS o llamada: avisos de reporte, citatorios y mensajes de la agenda. Si WhatsApp dijo que el número no tiene WhatsApp, toca <b>💬 Mandar SMS</b>. Si alguno no se envió de verdad, márcalo con <b>No se envió</b> y regresa a «Por avisar».</p>
    <div class="fila-btn">${[['hoy', 'Hoy'], ['semana', 'Últimos 7 días'], ['mes', 'Último mes'], ['todo', 'Todos']].map(([k, t]) => `<button type="button" class="btn ${cvA.mRango === k ? 'oro' : 'linea'} chico" data-mr="${k}">${t}</button>`).join('')}
      <select id="cv-mg" style="max-width:12rem"><option value="todos">Todos los grupos</option>${LISTA_GRUPOS.map(g => `<option value="${g.id}" ${cvA.mGrupo === g.id ? 'selected' : ''}>${g.grado}.° ${g.grupo}</option>`).join('')}</select></div>
    <p style="margin:.4rem 0 0"><b>${M.length}</b> mensaje${M.length === 1 ? '' : 's'}</p></div>
  <div class="tarjeta">${M.length ? M.map(m => { const d = fLoc(m.t), cab = d !== dia ? `<h3 style="margin:.6rem 0 .2rem">${fechaLarga(fISO(d))}</h3>` : ''; dia = d;
    return `${cab}<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${esc(titulo(m.alumno || '—'))}</b> <small>· ${esc((m.g || '').replace(/^(\d)/, '$1.° '))} · ${hLoc(m.t)} · ${esc(TIPO_MSG[m.tipo] || 'Mensaje')}${m.canal && m.canal !== 'wa' ? ` · <b>por ${CANAL[m.canal]}</b>` : ''}${m.resumen ? ` · ${esc(m.resumen.slice(0, 90))}` : ''}</small></span>
      <span class="fila-btn" style="margin:0">${!m.viejo && (!m.canal || m.canal === 'wa') && telOk(contA.mapa?.[m.curp]) && (m.txt || (m.inc || []).length) ? `<button type="button" class="btn linea chico" data-sms="${m.curp}|${m.id}">💬 Mandar SMS</button>` : ''}<button type="button" class="btn linea chico" data-anu="${m.viejo ? 'v|' + m.id : `${m.curp}|${m.id}`}">No se envió</button></span></div>`; }).join('') : '<p class="vacio">No hay mensajes en este periodo.</p>'}</div>`;
  p.querySelectorAll('[data-mr]').forEach(b => b.addEventListener('click', () => { cvA.mRango = b.dataset.mr; tabMensajes(); }));
  $('#cv-mg').addEventListener('change', e => { cvA.mGrupo = e.target.value; tabMensajes(); });
  p.querySelectorAll('[data-sms]').forEach(b => b.addEventListener('click', async () => { const [curp, id] = b.dataset.sms.split('|'); await reenviarSMS(curp, id); tabMensajes(); }));
  p.querySelectorAll('[data-anu]').forEach(b => b.addEventListener('click', async () => {
    const [a, id] = b.dataset.anu.split('|');
    if (!confirm('¿Marcar este mensaje como NO enviado? Volverá a «Por avisar».')) return;
    if (a === 'v') { const i = (incA.lista || []).find(z => z.id === id.slice(1)); if (!i) return;
      try { if (id[0] === 'c') { i.cita = { ...i.cita, enviado: '' }; await updateDoc(refInc(i), { cita: i.cita }); } else { i.avisoFam = ''; await updateDoc(refInc(i), { avisoFam: '' }); } aviso('Listo: quedó como no enviado.'); } catch (e) { errorInc(e); return; } }
    else await anularMsg(a, id);
    panelDirectivo();
  }));
}

/* ---------- Mensaje libre desde la agenda ---------- */
const PLANT_MSG = {
  aviso: n => `Le informamos que ____ . Para cualquier duda sobre ${n}, puede responder este mensaje o acudir a la escuela.`,
  recordatorio: n => `Le recordamos que ____ . Su apoyo es muy importante para que ${n} cumpla a tiempo.`,
  felicitacion: n => `Nos da mucho gusto informarle que ${n} ____ . ¡Felicidades! Le pedimos reconocerle este logro en casa.`,
  libre: () => '',
};
function formMensaje(curp, alVolver) {
  const a = estado.alumnos.find(z => z.curp === curp), c = contA.mapa?.[curp] || {}, cf = estado.config || {};
  const nom = a ? titulo(nombreCompleto(a)) : titulo(c.alumno || ''), g = a ? `${a.grado}${a.grupo}` : `${c.grado || ''}${c.grupo || ''}`;
  const arma = (k, cuerpo) => `*Escuela Secundaria Técnica N.° 17 · Turno Vespertino*\n\n${c.tutor ? `Estimado(a) ${c.tutor}:` : 'Estimado padre, madre o tutor:'}\n\n${cuerpo ?? PLANT_MSG[k](`su hijo(a) ${nom}`)}\n\nAtentamente,\n${cf.subdirector || 'Subdirección'}\n${cf.cargoSubdirector || 'Subdirector del Turno Vespertino'}`;
  let k = 'aviso';
  abrirModal('Mensaje a la familia', `<p><b>${esc(nom)}</b> · ${esc(g.replace(/^(\d)/, '$1.° '))} · ${telOk(c) ? `${esc(c.tutor || 'Familia')} · ${fmtTel(c.tel)}${c.sinWA ? ' · <b>sin WhatsApp (sale por SMS)</b>' : ''}` : '<b style="color:var(--rojo)">sin teléfono: elige el contacto en WhatsApp</b>'}</p>
    <div class="fila-btn" id="fm-pl">${Object.keys(PLANT_MSG).map(x => `<button type="button" class="btn ${x === k ? 'oro' : 'linea'} chico" data-pl="${x}">${TIPO_MSG[x]}</button>`).join('')}</div>
    <div class="campo"><label for="fm-txt">Mensaje (cambia los ____ por lo que quieras decir)</label><textarea id="fm-txt" rows="11">${esc(arma(k))}</textarea></div>
    <p class="ayuda">Al tocar el botón se abre ${canalPref(c) === 'sms' ? 'el SMS' : 'WhatsApp'} y el mensaje queda en el historial de esta familia.</p>
    <div class="fila-btn">${btnPrincipal('fm-env', c, 'el mensaje')}</div>${btnsCanal(c)}`);
  $('#fm-pl').querySelectorAll('[data-pl]').forEach(b => b.addEventListener('click', () => { k = b.dataset.pl; $('#fm-pl').querySelectorAll('[data-pl]').forEach(x => x.className = `btn ${x === b ? 'oro' : 'linea'} chico`); $('#fm-txt').value = arma(k); }));
  document.querySelectorAll('#modal-cuerpo [data-canal]').forEach(b => b.addEventListener('click', async () => {
    const txt = $('#fm-txt').value.trim(); if (txt.includes('____')) { aviso('Te faltó cambiar los ____ por el mensaje.', true); return; }
    const canal = b.dataset.canal; await enviarCanal(canal, c, txt);
    const cuerpo = txt.split('\n\n').slice(2, -1).join(' ').replace(/\s+/g, ' ');
    await registrarMsg(curp, { tipo: k, canal, txt, alumno: nom, g, resumen: cuerpo.slice(0, 140) });
    bitacora(`mensaje a la familia (${CANAL[canal]})`, nom); cerrarModal(); aviso(avisoCanal(canal, 'Mensaje')); alVolver && alVolver();
  }));
}

/* ---------- Links del personal ---------- */
function tabLinks() {
  const p = $('#panel');
  p.innerHTML = `<div class="tarjeta"><h2>🔗 Links del personal</h2>
    <p class="ayuda">Cada maestro, prefecto u otra persona del personal tiene su link para reportar desde su celular. En «Mis reportes» de su link ve en automático lo que hizo la escuela: si ya se informó a la familia, si se envió el citatorio, cómo fue la cita y el estado del reporte. Lo que tú registres con «me lo informó» a nombre de alguien con link también le aparece ahí.</p>
    <div class="fila-btn"><button type="button" class="btn oro" id="cv-lk">Ver y enviar los links</button></div></div>`;
  $('#cv-lk').addEventListener('click', () => linksMaestros());
}

/* ======================================================================
   TUTORES DE GRUPO: vista «Por grupo», copia de los reportes en el link del tutor,
   seguimiento que registra el tutor y concentrados entregados (con «Enterado»).
   - buzon/{link del tutor}.tutorDe = '1G'
   - buzon/{link}/grupo/{id}: copia de cada reporte del grupo (la escribe esta cuenta). El tutor ve todo, también lo grave.
   - buzon/{link}/seg/{id}: lo que registra el tutor; aquí se pasa al seguimiento del reporte y se borra.
   - buzon/{link}/conc/{id}: concentrados del tutor (entregado / enterado).
   ====================================================================== */
const REGLA_BUZON2 = `    // Links personales del personal (reportes) y de los tutores de grupo.
    match /buzon/{token} {
      allow get: if esDirectivo() || resource.data.activo == true;
      allow list, write: if esDirectivo();
      match /inc/{id} {
        allow read: if esDirectivo() || get(/databases/$(database)/documents/buzon/$(token)).data.activo == true;
        allow create: if get(/databases/$(database)/documents/buzon/$(token)).data.activo == true
          && request.resource.data.token == token && request.resource.data.origen == 'maestro';
        allow update: if esDirectivo() || (get(/databases/$(database)/documents/buzon/$(token)).data.activo == true
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['cita', 'actualizado', 'hechos', 'que', 'hizo', 'editado']));
        allow delete: if esDirectivo();
      }
      // Copia de los reportes del grupo para el tutor (solo la escribe la Subdirección).
      match /grupo/{id} {
        allow read: if esDirectivo() || get(/databases/$(database)/documents/buzon/$(token)).data.activo == true;
        allow write: if esDirectivo();
      }
      // Lo que registra el tutor («Registrar lo que hice»).
      match /seg/{id} {
        allow read: if esDirectivo() || get(/databases/$(database)/documents/buzon/$(token)).data.activo == true;
        allow create: if get(/databases/$(database)/documents/buzon/$(token)).data.activo == true && request.resource.data.token == token;
        allow update, delete: if esDirectivo();
      }
      // Concentrados entregados al tutor: el tutor solo puede marcar «Enterado».
      match /conc/{id} {
        allow read: if esDirectivo() || get(/databases/$(database)/documents/buzon/$(token)).data.activo == true;
        allow write: if esDirectivo();
        allow update: if get(/databases/$(database)/documents/buzon/$(token)).data.activo == true
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['enterado']);
      }
      // Resumen semanal de tareas y material para el tutor (con el teléfono de cada familia de su grupo):
      // lo escribe la Subdirección; el tutor solo puede marcarlo como enviado.
      match /sem/{id} {
        allow read: if esDirectivo() || get(/databases/$(database)/documents/buzon/$(token)).data.activo == true;
        allow write: if esDirectivo();
        allow update: if get(/databases/$(database)/documents/buzon/$(token)).data.activo == true
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['enviado']);
      }
    }
    match /{ruta=**}/inc/{id} {
      allow read: if esDirectivo();
    }`;
// El link del tutor: el del personal cuyo nombre coincide con el del tutor (tolera segundos nombres).
function linkTutor(g) {
  const nom = TUTORES[g]; if (!nom) return null;
  const w = normal(nom).replace(/[.]/g, ' ').split(/\s+/).filter(x => x.length >= 3);
  const L = (incA.links || []).filter(l => l.activo);
  const fijo = L.find(l => l.tutorDe === g && l.tutorFijo); if (fijo) return fijo;
  return L.find(l => normal(l.maestro) === normal(nom))
    || L.find(l => { const m = normal(l.maestro); return w.every(x => m.includes(x)); })
    || L.find(l => { const m = normal(l.maestro); return w.filter(x => m.includes(x)).length >= Math.min(3, w.length) && m.includes(w[0]); })
    || L.find(l => { const m = normal(l.maestro).split(/\s+/); return w.filter(x => m.includes(x)).length >= 2; }) || null;
}
const hashTxt = s => { let h = 2166136261; for (let k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
// Lo que ve el tutor de cada reporte (todo, también lo grave y lo confidencial).
function espejoInc(i) {
  const x = { id: i.id, alumno: titulo(nomInc(i)), curp: i.curp || '', g: grpInc(i), fecha: i.fecha || '', hora: i.hora || '', asignatura: i.asignatura || '', tipos: i.tipos || [], gravedad: i.gravedad || '',
    hechos: i.hechos || '', reporta: i.reporta || '', cargoReporta: i.cargoReporta || '', estado: estInc(i), confidencial: esConf(i), avisoFam: i.avisoFam || '', tutorEnterado: i.tutorEnterado || '',
    cita: i.cita ? { fecha: i.cita.fecha || '', hora: i.cita.hora || '', con: i.cita.con || '', enviado: i.cita.enviado || '', resultado: i.cita.resultado || '', acuerdos: i.cita.acuerdos || '' } : null,
    anots: anotInc(i).map(a => ({ fecha: a.fecha || '', quien: a.quien || '', que: a.que || '' })) };
  return { ...x, h: hashTxt(JSON.stringify(x)) };
}
const tutA = { espejo: {}, ult: 0, error: null };
async function syncTutores(forzar = false) {
  if (tutA.corriendo || !incA.lista) return;
  if (!forzar && Date.now() - tutA.ult < 90000) return;
  tutA.corriendo = true; tutA.ult = Date.now(); let cambios = 0;
  try {
    const porG = {}; LISTA_GRUPOS.forEach(g => { const lk = linkTutor(g.id); if (lk) porG[g.id] = lk; });
    for (const lk of incA.links || []) { const g = Object.keys(porG).find(k => porG[k].id === lk.id) || '';
      if ((lk.tutorDe || '') !== g) { const upd = { tutorDe: g }; if (!g) upd.tutorFijo = false; await updateDoc(doc(db, 'buzon', lk.id), upd); lk.tutorDe = g; if (!g) lk.tutorFijo = false; } }
    // 1) Lo que registraron tutores y maestros en su link («Registrar lo que hice») pasa al seguimiento del reporte, con su nombre.
    for (const lk of (incA.links || []).filter(l => l.activo !== false)) {
      let ss; try { ss = await getDocs(collection(db, 'buzon', lk.id, 'seg')); } catch (e) { console.warn(e); continue; }
      for (const d of ss.docs) { const x = d.data(), i = incA.lista.find(z => z.id === x.inc);
        // «Enterado» del tutor: solo marca el reporte como leído por el tutor (no es una anotación de seguimiento).
        if (i && x.enterado) { if (!i.tutorEnterado) { const upd = { tutorEnterado: x.t || new Date().toISOString() }; await updateDoc(refInc(i), upd); Object.assign(i, upd); cambios++; } await deleteDoc(d.ref); continue; }
        if (i) { const tut = x.rol === 'tutor' || (!x.rol && !!lk.tutorDe), gT = x.grupo || lk.tutorDe || grpInc(i);
          const an = { fecha: x.fecha || hoyISO(), quien: '', que: [...(x.acciones || []), x.nota].filter(Boolean).join('. ') + (x.resuelto ? '. Lo da por resuelto' : ''), enterado: '', docentes: true, tutor: tut, docente: !tut, token: lk.id,
            autor: titulo(lk.maestro), rol: tut ? `tutor(a) de ${gNomInc(gT)}` : `${lk.cargo && lk.cargo !== 'Docente' ? lk.cargo.toLowerCase() : 'docente'}${x.asig || i.asignatura ? ` de ${x.asig || i.asignatura}` : ''}` };
          const upd = { seg: [...segBase(i), an] }; if (x.resuelto) upd.estado = 'atendido'; else if (estInc(i) === 'pendiente') upd.estado = 'seguimiento';
          await updateDoc(refInc(i), upd); Object.assign(i, upd); cambios++; }
        await deleteDoc(d.ref); } }
    for (const [g, lk] of Object.entries(porG)) {
      // 2) Copia de los reportes del grupo en su link (solo lo que cambió).
      if (!tutA.espejo[g]) { const ex = await getDocs(collection(db, 'buzon', lk.id, 'grupo')); tutA.espejo[g] = new Map(ex.docs.map(d => [d.id, d.data().h])); }
      const M = tutA.espejo[g], vivos = new Set();
      for (const i of incA.lista.filter(z => grpInc(z) === g)) { const e = espejoInc(i); vivos.add(i.id);
        if (M.get(i.id) !== e.h) { await setDoc(doc(db, 'buzon', lk.id, 'grupo', i.id), e); M.set(i.id, e.h); } }
      for (const id of [...M.keys()]) if (!vivos.has(id)) { await deleteDoc(doc(db, 'buzon', lk.id, 'grupo', id)); M.delete(id); }
    }
    // 3) Resumen semanal de tareas y material de cada alumno del grupo, con el teléfono de su familia, para que el tutor lo envíe.
    try { await publicarSemanal(porG); } catch (e) { console.warn('resumen semanal', e); tutA.semError = e; }
    tutA.error = null;
  } catch (e) { console.warn('tutores', e); tutA.error = e; }
  finally { tutA.corriendo = false; }
  // No se repinta si estás escribiendo o tienes una ventana abierta (para no perder lo que llevas).
  if (cambios && esCV(estado.pestana) && $('#modal').hidden && !document.activeElement?.matches('input,textarea,select') && !($('#tp-msg')?.textContent || '').includes('sin guardar')) panelDirectivo();
}
// Revisa cada minuto y medio lo que escriben tutores y maestros en su link, mientras la plataforma esté abierta.
setInterval(() => { if (document.visibilityState === 'visible' && incA.lista && esCV(estado.pestana)) syncTutores(); }, 90000);
/* ---------- Tareas y material (reporte rápido de los maestros) ---------- */
const FALTAS_TX = { tarea: 'no entregó la tarea', material: 'no trajo material', libro: 'no trajo libro o cuaderno', trabajo: 'no trabajó en clase', uniforme: 'no traía el uniforme correcto' };
const DIAS_SEMX = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const diaTx = iso => { const d = fISO(iso); return `${DIAS_SEMX[d.getDay()]} ${d.getDate()}`; };
function semanaCumpl(iso = hoyISO()) { const d = fISO(iso), w = d.getDay(), lun = sumarDias(iso, w === 0 ? -6 : 1 - w); return { desde: lun, hasta: sumarDias(lun, 4) }; }
const cumplSemana = (sem = semanaCumpl()) => (incA.cumpl || []).filter(i => i.fecha >= sem.desde && i.fecha <= sumarDias(sem.hasta, 2));
// Un solo resumen por alumno con todas las materias; nunca menciona a otros alumnos.
function resumenesSemana(g, sem = semanaCumpl()) {
  const porAl = {};
  cumplSemana(sem).filter(i => grpInc(i) === g).forEach(i => (porAl[i.curp || nomInc(i)] ||= []).push(i));
  return Object.entries(porAl).map(([curp, I]) => {
    const porMat = {}; I.forEach(i => { const k = i.asignatura || 'Clase'; (porMat[k] ||= []).push(i); });
    const lineas = Object.entries(porMat).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([m, L]) => {
      const porF = {}; L.forEach(i => (i.faltas || []).forEach(f => (porF[f] ||= []).push(i)));
      return `• ${m}: ` + Object.entries(porF).map(([f, X]) => `${FALTAS_TX[f] || f} (${[...new Set(X.sort((a, b) => a.fecha.localeCompare(b.fecha)).map(x => diaTx(x.fecha) + (x.nota ? `, ${x.nota}` : '')))].join('; ')})`).join('; ') + '.';
    });
    const n = I.reduce((a, i) => a + (i.faltas || []).length, 0);
    return { curp, alumno: titulo(nomInc(I[0])), n, alerta: n >= 3, lineas, detalle: Object.keys(porMat).join(', ') };
  }).sort((a, b) => b.n - a.n || a.alumno.localeCompare(b.alumno, 'es'));
}
const rangoSemC = sem => { const a = fISO(sem.desde), b = fISO(sem.hasta); return a.getMonth() === b.getMonth() ? `del ${a.getDate()} al ${fCorta(sem.hasta).replace(/ de \d{4}$/, '')}` : `del ${fCorta(sem.desde).replace(/ de \d{4}$/, '')} al ${fCorta(sem.hasta).replace(/ de \d{4}$/, '')}`; };
function textoSemanal(r, g, sem, firma) {
  return `Estimada familia de *${r.alumno}* (${g[0]}.° ${g.slice(1)}):\nLe compartimos el resumen de tareas y material de esta semana, ${rangoSemC(sem)}:\n\n${r.lineas.join('\n')}\n\nLe pedimos platicar con su hijo(a) y apoyarlo para ponerse al corriente. Si tiene alguna duda, puede responder este mensaje.\n\nAtentamente,\n${firma}`;
}
function textoGrupoPapas(I) {
  const i = I[0], g = grpInc(i), fa = (i.faltas || []).map(f => FALTAS_TX[f] || f), quienes = I.length >= (i.totalGrupo || 99) * 0.5 ? 'la mayoría de los alumnos' : 'varios alumnos';
  return `Buenas tardes, padres de familia de ${g[0]}.° ${g.slice(1)}.\nHoy en ${i.asignatura || 'clase'}, ${quienes} ${fa.join(' y ')}${i.nota ? ` (${i.nota})` : ''}.\nLes pedimos revisar con sus hijos sus tareas y su material para la próxima clase. Si su hijo(a) estuvo en este caso, recibirá su resumen personal el viernes.\nGracias por su apoyo.\nSubdirección · EST 17 Vespertino`;
}
async function publicarSemanal(porG) {
  if (!incA.cumpl) return;
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const sem = semanaCumpl(); tutA.sem ||= {};
  for (const [g, lk] of Object.entries(porG)) {
    if (!tutA.sem[g]) { const ex = await getDocs(collection(db, 'buzon', lk.id, 'sem')); tutA.sem[g] = new Map(ex.docs.map(d => [d.id, d.data()])); }
    const M = tutA.sem[g], vivos = new Set(), firma = `${titulo(lk.maestro)}, tutor(a) del grupo ${g[0]}.° ${g.slice(1)}`;
    for (const r of resumenesSemana(g, sem)) {
      const id = String(r.curp).replace(/[^A-Za-z0-9]/g, '').slice(0, 30) || nuevoToken().slice(0, 12); vivos.add(id);
      const c = contA.mapa[r.curp], texto = textoSemanal(r, g, sem, firma), prev = M.get(id);
      const x = { alumno: r.alumno, n: r.n, alerta: r.alerta, detalle: r.detalle, texto, tel: telOk(c) ? soloDig(c.tel) : '', desde: sem.desde, hasta: sem.hasta,
        enviado: prev && prev.desde === sem.desde && prev.texto === texto ? prev.enviado || '' : '' };
      if (!prev || prev.texto !== x.texto || prev.tel !== x.tel || prev.desde !== x.desde) { await setDoc(doc(db, 'buzon', lk.id, 'sem', id), x); M.set(id, x); }
    }
    for (const id of [...M.keys()]) if (!vivos.has(id)) { await deleteDoc(doc(db, 'buzon', lk.id, 'sem', id)); M.delete(id); }
  }
}
function tabCumpl() {
  if (!cvCargar('cv-cumpl')) return;
  const hoy = hoyISO(), sem = semanaCumpl(), C = incA.cumpl || [];
  const lotes = {}; C.forEach(i => (lotes[i.lote || i.id] ||= []).push(i));
  const LH = Object.values(lotes).filter(I => I[0].fecha >= sumarDias(hoy, -2)).sort((a, b) => (b[0].creadoISO || '').localeCompare(a[0].creadoISO || ''));
  const urg = C.filter(i => i.urgente && !i.avisoFam);
  const grupos = [...new Set(cumplSemana(sem).map(grpInc))].sort();
  const p = $('#panel');
  p.innerHTML = `<div class="tarjeta"><h2>⚡ Tareas y material</h2>
    <p class="ayuda">Lo que reportan los maestros con «Tareas y material» en su link. A cada alumno le queda su propio registro. <b>Cada viernes, el tutor de cada grupo envía a cada familia un solo resumen</b> de la semana desde su link; los urgentes los avisas tú el mismo día. Al grupo de papás va un mensaje general <b>sin nombres</b>.</p><div class="fila-btn"><button type="button" class="btn oro" id="cu-unif">👕 Revisión de uniforme</button></div></div>
  <div class="tarjeta"><h3 style="margin-top:0">🔴 Avisar hoy (urgentes) · ${urg.length}</h3>${urg.length ? urg.map(i => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${esc(titulo(nomInc(i)))}</b> <small>· ${gNomInc(grpInc(i))} · ${esc(i.asignatura || '')} · ${(i.faltas || []).map(f => FALTAS_TX[f] || f).join(', ')}${i.nota ? ` (${esc(i.nota)})` : ''} · ${fCorta(i.fecha)} · ${esc(i.reporta || '')}</small></span><button type="button" class="btn oro chico" data-cu-av="${esc(i.id)}">📲 Avisar a la familia</button></div>`).join('') : '<p class="vacio">✅ No hay urgentes por avisar.</p>'}</div>
  <div class="tarjeta"><h3 style="margin-top:0">📅 Reportes de los últimos días</h3>${LH.length ? LH.map(I => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${fCorta(I[0].fecha)}</b> · ${gNomInc(grpInc(I[0]))} · ${esc(I[0].asignatura || '')} <small>· ${esc(I[0].reporta || '')} · ${(I[0].faltas || []).map(f => FALTAS_TX[f] || f).join(', ')}${I[0].nota ? ` (${esc(I[0].nota)})` : ''}</small><br><small><b>${I.length}</b>${I[0].totalGrupo ? ` de ${I[0].totalGrupo}` : ''} alumno${I.length === 1 ? '' : 's'}${I[0].urgente ? ' · urgente' : ''}</small></span><button type="button" class="btn linea chico" data-cu-gr="${esc(I[0].lote || I[0].id)}">📢 Mensaje general al grupo de papás</button></div>`).join('') : '<p class="vacio">Sin reportes en los últimos días.</p>'}</div>
  <div class="tarjeta"><h3 style="margin-top:0">📋 Resumen semanal por grupo</h3><p class="ayuda">Semana del ${fCorta(sem.desde)} al ${fCorta(sem.hasta)}. Se publica solo en el link de cada tutor (cada hora, y también al abrir tu panel) y se va actualizando. Si un grupo no tiene tutor con link, envíalo tú.</p>
    <div class="fila-btn"><button type="button" class="btn linea chico" id="cu-pub">Actualizar ahora en los links de los tutores</button></div>
    ${grupos.length ? grupos.map(g => { const R = resumenesSemana(g, sem), lk = linkTutor(g), M = tutA.sem?.[g], env = M ? R.filter(r => [...M.values()].some(x => x.alumno === r.alumno && x.enviado)).length : 0;
      return `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${gNomInc(g)}</b> <small>· ${R.length} alumno${R.length === 1 ? '' : 's'} · ${R.filter(r => r.alerta).length} con 3 o más</small><br><small>${lk ? `Tutor(a): ${esc(titulo(lk.maestro))} · enviados ${env} de ${R.length}` : '⚠ Sin tutor con link: envíalo tú'}</small></span><button type="button" class="btn ${lk ? 'linea' : 'oro'} chico" data-cu-sem="${g}">Ver y enviar yo</button></div>`; }).join('') : '<p class="vacio">Esta semana no hay reportes de tareas o material.</p>'}</div>`;
  const aqui = () => { if (estado.pestana === 'cv-cumpl') tabCumpl(); };
  p.querySelectorAll('[data-cu-gr]').forEach(b => b.addEventListener('click', () => { const I = lotes[b.dataset.cuGr]; if (I) open('https://wa.me/?text=' + encodeURIComponent(I[0].asignatura === 'Revisión de uniforme' ? textoUnifGrupo(I) : textoGrupoPapas(I)), '_blank', 'noopener'); }));
  p.querySelectorAll('[data-cu-av]').forEach(b => b.addEventListener('click', async () => {
    const i = C.find(z => z.id === b.dataset.cuAv); if (!i) return; const c = i.curp ? contA.mapa[i.curp] : null;
    const txt = i.asignatura === 'Revisión de uniforme' ? textoUnifFam(i) : `Estimada familia de *${titulo(nomInc(i))}* (${gNomInc(grpInc(i))}):\nLe informamos que hoy, en ${i.asignatura || 'clase'}, su hijo(a) ${(i.faltas || []).map(f => FALTAS_TX[f] || f).join(' y ')}${i.nota ? ` (${i.nota})` : ''}.\nLe pedimos platicarlo con él (ella) y apoyarlo para la próxima clase.\n\nAtentamente,\n${estado.config?.subdirector || 'Subdirección'}`;
    await enviarCanal(canalPref(c), c, txt);
    try { const t = new Date().toISOString(); await updateDoc(refInc(i), { avisoFam: t }); i.avisoFam = t; await registrarMsg(i.curp, { tipo: 'reporte', canal: canalPref(c), txt, inc: [i.id], alumno: titulo(nomInc(i)), g: grpInc(i), resumen: i.asignatura === 'Revisión de uniforme' ? 'Revisión de uniforme' : 'Tareas y material' }); } catch (e) { console.warn(e); }
    aqui();
  }));
  $('#cu-pub').addEventListener('click', async e => { e.target.disabled = true; e.target.textContent = 'Actualizando…'; await syncTutores(true); aviso(tutA.semError ? 'No se pudo publicar en los links de los tutores: falta el permiso en las reglas de Firebase.' : 'Listo: los tutores ya tienen el resumen actualizado.', !!tutA.semError); aqui(); });
  p.querySelectorAll('[data-cu-sem]').forEach(b => b.addEventListener('click', () => colaSemanal(b.dataset.cuSem)));
  $('#cu-unif')?.addEventListener('click', () => formUniforme(aqui));
}
function colaSemanal(g) {
  const sem = semanaCumpl(), R = resumenesSemana(g, sem), firma = `${estado.config?.subdirector || 'Subdirección'}, Subdirección`, env = new Set();
  const pinta = () => abrirModal(`Resumen semanal · ${gNomInc(g)}`, `<p class="ayuda">Toca «Enviar», manda el mensaje en WhatsApp y regresa para el siguiente. Cada familia solo ve lo de su hijo(a).</p>
    ${R.map((r, k) => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><span><b>${esc(r.alumno)}</b> <small>· ${r.n} falta${r.n === 1 ? '' : 's'}${r.alerta ? ' · ⚠ 3 o más' : ''}</small><br><small>${esc(r.lineas.join(' '))}</small></span><button type="button" class="btn ${env.has(k) ? 'linea' : 'oro'} chico" data-cs="${k}">${env.has(k) ? '✓ Enviado' : '📲 Enviar'}</button></div>`).join('')}`);
  pinta();
  const ligar = () => document.querySelectorAll('#modal-cuerpo [data-cs]').forEach(b => b.addEventListener('click', async () => {
    const r = R[+b.dataset.cs], c = contA.mapa?.[r.curp], txt = textoSemanal(r, g, sem, firma);
    await enviarCanal(canalPref(c), c, txt); env.add(+b.dataset.cs);
    try { await registrarMsg(r.curp, { tipo: 'reporte', canal: canalPref(c), txt, alumno: r.alumno, g, resumen: 'Resumen semanal de tareas y material' }); } catch (e) { console.warn(e); }
    pinta(); ligar(); }));
  ligar();
}
function avisoReglasTutor() {
  return `<div class="tarjeta" style="border-left:5px solid var(--rojo)"><h2>Falta un paso en Firebase</h2>
    <p>Para que los tutores vean los reportes de su grupo en su link y registren su seguimiento, hay que cambiar un bloque de las reglas (solo una vez):</p>
    <ol><li>Entra a <a href="https://console.firebase.google.com/project/raices-y-estrellas-est17/firestore/rules" target="_blank" rel="noopener">Firebase, Firestore, pestaña Reglas</a>.</li>
      <li>Busca el bloque que empieza con <b>// Links personales de los maestros</b> y termina con <b>match /{ruta=**}/inc/{id}</b> y su llave de cierre.</li>
      <li>Bórralo completo, pega en su lugar el bloque de abajo y toca <b>Publicar</b>.</li></ol>
    <pre style="white-space:pre-wrap;background:#fff;border:1px solid var(--linea);border-radius:10px;padding:.7rem;font-size:.8rem;max-height:16rem;overflow:auto">${esc(REGLA_BUZON2)}</pre>
    <div class="fila-btn"><button type="button" class="btn oro" id="rt-copiar">Copiar el bloque</button><button type="button" class="btn linea" id="rt-reint">Ya lo publiqué, reintentar</button></div></div>`;
}
function ligarAvisoReglas(p) {
  $('#rt-copiar', p)?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(REGLA_BUZON2); aviso('Bloque copiado.'); } catch { prompt('Copia el bloque:', REGLA_BUZON2); } });
  $('#rt-reint', p)?.addEventListener('click', async () => { tutA.espejo = {}; await syncTutores(true); panelDirectivo(); });
}
// Historial de concentrados del tutor.
async function registrarConc(m, via) {
  const g = m.gsel, lk = linkTutor(g); cvA.ultTut = null;
  if (!lk) { aviso(`El tutor de ${gNomInc(g)} no tiene link personal: el concentrado no queda en el historial. Créalo en «Links del personal».`, true); return; }
  const t = new Date().toISOString();
  try { await addDoc(collection(db, 'buzon', lk.id, 'conc'), { g, d: m.d, h: m.h, ids: m.L.map(i => i.id), n: m.L.length, al: new Set(m.L.map(claveAl)).size, creado: t, via, entregado: via !== 'imprimir' ? t : '', enterado: '' }); }
  catch (e) { console.warn(e); tutA.error = e; }
}
const semanaDe = f => { const [y, mo, d] = f.split('-').map(Number), x = new Date(y, mo - 1, d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toLocaleDateString('en-CA'); };
const COL_GRAV = { leve: '#E5B92E', moderada: '#E07B24', grave: '#C0392B' };
const tutorSiguio = (i, nom) => anotInc(i).some(a => a.tutor || (nom && normal(a.quien || '').includes(normal(nom).split(' ')[0]) && /tutor/i.test(a.quien || '')));
// ---- Atajos de la tabla «Por grupo»: un reporte, la familia y el tutor, sin salir de la vista.
const repsDe = k => (incA.lista || []).filter(i => claveAl(i) === k).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
const volverGrupo = () => { if (estado.pestana === 'cv-grupo') tabGrupo(); };
function verRepGrupo(id) {
  const i = (incA.lista || []).find(z => z.id === id); if (!i) return;
  abrirModal('Reporte', filaInc(i));
  ligarBotonesInc($('#modal-cuerpo'), () => { verRepGrupo(id); volverGrupo(); });
}
const MEDIOS = ['En persona', 'Por llamada', 'Por WhatsApp (fuera de la plataforma)', 'Con citatorio en papel', 'En reunión de padres'];
function resolverFamilia(k) {
  const I = repsDe(k); if (!I.length) return;
  const nom = titulo(nomInc(I[0])), falta = I.filter(i => !avisadoInc(i) && !i.noAvisar), listos = I.filter(i => avisadoInc(i) || i.noAvisar);
  abrirModal(`Familia de ${nom}`, `<p class="ayuda">Reportes sin aviso a la familia. Si ya se avisó antes del sistema, regístralo con la fecha y el medio; si no amerita aviso, márcalo.</p>
    ${falta.length ? falta.map(i => `<div class="rep-fila" style="display:block"><b>${fCorta(i.fecha)}</b> <small>· ${esc((i.tipos || []).join(', ') || 'Reporte')} · ${estTxt(i)}</small><p style="margin:.2rem 0">${esc((i.hechos || '').slice(0, 220))}</p>
      <div class="fila-btn" style="margin:.2rem 0"><button type="button" class="btn oro chico" data-rf-env="${i.id}">📲 Enviar ahora</button><button type="button" class="btn linea chico" data-rf-antes="${i.id}">Ya se avisó antes</button><button type="button" class="btn linea chico" data-rf-no="${i.id}">No requiere aviso</button></div>
      <div id="rf-f-${i.id}" hidden class="tg-form"><div class="rp-nums"><div class="campo"><label>¿Cuándo?</label><input type="date" data-rf-fecha value="${i.fecha || hoyISO()}"></div>
        <div class="campo"><label>¿Cómo?</label><select data-rf-medio>${MEDIOS.map(x => `<option>${esc(x)}</option>`).join('')}</select></div></div>
        <div class="campo"><label>Nota (opcional)</label><input data-rf-nota maxlength="300" placeholder="Ej.: Habló la mamá; se comprometió a revisar la mochila."></div>
        <div class="fila-btn"><button type="button" class="btn oro chico" data-rf-ok="${i.id}">Guardar</button></div></div></div>`).join('') : '<p>✅ Todos sus reportes ya tienen aviso a la familia.</p>'}
    ${listos.length ? `<details style="margin-top:.6rem"><summary>Ya resueltos (${listos.length})</summary>${listos.map(i => `<p style="margin:.3rem 0"><b>${fCorta(i.fecha)}</b> · ${i.noAvisar ? 'No requiere aviso' : i.cita?.enviado && !i.avisoFam ? 'Citatorio enviado' : `Avisada ${i.avisoMedio ? i.avisoMedio.toLowerCase() : 'por WhatsApp'} el ${fTab(fLoc(i.avisoFam))}`} <button type="button" class="btn-texto" data-rf-des="${i.id}">deshacer</button></p>`).join('')}</details>` : ''}`);
  const q = s => document.querySelector(s), bus = id => I.find(z => z.id === id);
  document.querySelectorAll('[data-rf-env]').forEach(b => b.addEventListener('click', () => enviarAFamilia([bus(b.dataset.rfEnv)], () => resolverFamilia(k))));
  document.querySelectorAll('[data-rf-antes]').forEach(b => b.addEventListener('click', () => { q('#rf-f-' + b.dataset.rfAntes).hidden = false; b.hidden = true; }));
  document.querySelectorAll('[data-rf-ok]').forEach(b => b.addEventListener('click', async () => {
    const i = bus(b.dataset.rfOk), f = q('#rf-f-' + i.id), fecha = f.querySelector('[data-rf-fecha]').value || hoyISO();
    const upd = { avisoFam: new Date(fecha + 'T12:00:00').toISOString(), avisoMedio: f.querySelector('[data-rf-medio]').value, avisoNota: f.querySelector('[data-rf-nota]').value.trim(), noAvisar: false };
    b.disabled = true; try { await updateDoc(refInc(i), upd); Object.assign(i, upd); bitacora('aviso a la familia registrado', nomInc(i)); aviso('Registrado.'); resolverFamilia(k); volverGrupo(); } catch (e) { errorInc(e); } }));
  document.querySelectorAll('[data-rf-no]').forEach(b => b.addEventListener('click', async () => { const i = bus(b.dataset.rfNo);
    try { await updateDoc(refInc(i), { noAvisar: true }); i.noAvisar = true; resolverFamilia(k); volverGrupo(); } catch (e) { errorInc(e); } }));
  document.querySelectorAll('[data-rf-des]').forEach(b => b.addEventListener('click', async () => { const i = bus(b.dataset.rfDes);
    if (!confirm('¿Quitar el registro de aviso de este reporte? Volverá a «Por avisar».')) return;
    try { await updateDoc(refInc(i), { noAvisar: false, avisoFam: '', avisoMedio: '', avisoNota: '' }); Object.assign(i, { noAvisar: false, avisoFam: '', avisoMedio: '', avisoNota: '' }); resolverFamilia(k); volverGrupo(); } catch (e) { errorInc(e); } }));
}
const ACC_TUT_D = ['Platicó con el alumno', 'Habló con la familia', 'Lo canalizó a orientación o a trabajo social', 'Acordaron un compromiso'];
function resolverTutor(k) {
  const I = repsDe(k); if (!I.length) return;
  const g = grpInc(I[0]), nomT = TUTORES[g] || 'Tutor', nom = titulo(nomInc(I[0]));
  abrirModal(`Seguimiento del tutor · ${nom}`, `<p class="ayuda">Lo normal es que ${esc(nomT)} lo registre desde su link. Si ya le dio seguimiento antes del sistema o te lo contó, regístralo aquí a su nombre.</p>
    ${I.map(i => { const hechos = anotInc(i).filter(a => a.tutor || /\(tutor\)/.test(a.quien || '')); return `<div class="rep-fila" style="display:block"><b>${fCorta(i.fecha)}</b> <small>· ${esc((i.tipos || []).join(', ') || 'Reporte')} · ${estTxt(i)}</small><p style="margin:.2rem 0">${esc((i.hechos || '').slice(0, 200))}</p>
      ${hechos.map(a => `<p class="tg-seg">• ${fTab(a.fecha)}: ${esc(a.que)}</p>`).join('')}
      <button type="button" class="btn ${hechos.length ? 'linea' : 'oro'} chico" data-rt="${i.id}">Registrar seguimiento del tutor</button>
      <div id="rt-f-${i.id}" hidden class="tg-form"><div class="rp-conductas">${ACC_TUT_D.map(a => `<label class="check"><input type="checkbox" data-rt-a="${esc(a)}"> ${esc(a)}</label>`).join('')}</div>
        <div class="rp-nums"><div class="campo"><label>Fecha</label><input type="date" data-rt-f value="${hoyISO()}"></div></div>
        <div class="campo"><label>Nota</label><input data-rt-n maxlength="400" placeholder="Ej.: Habló con el papá en la junta; quedaron en revisar tareas."></div>
        <label class="check"><input type="checkbox" data-rt-at> Marcar el reporte como atendido</label>
        <div class="fila-btn"><button type="button" class="btn oro chico" data-rt-ok="${i.id}">Guardar</button></div></div></div>`; }).join('')}`);
  const q = s => document.querySelector(s), bus = id => I.find(z => z.id === id);
  document.querySelectorAll('[data-rt]').forEach(b => b.addEventListener('click', () => { q('#rt-f-' + b.dataset.rt).hidden = false; b.hidden = true; }));
  document.querySelectorAll('[data-rt-ok]').forEach(b => b.addEventListener('click', async () => {
    const i = bus(b.dataset.rtOk), f = q('#rt-f-' + i.id), acc = [...f.querySelectorAll('[data-rt-a]:checked')].map(x => x.dataset.rtA), nota = f.querySelector('[data-rt-n]').value.trim();
    if (!acc.length && nota.length < 4) { aviso('Marca qué hizo el tutor o escribe una nota.', true); return; }
    const an = { fecha: f.querySelector('[data-rt-f]').value || hoyISO(), quien: '', que: [...acc, nota].filter(Boolean).join('. '), enterado: '', docentes: true, tutor: true, autor: nomT, rol: `tutor(a) de ${gNomInc(k)} (lo anotó la Subdirección)` };
    const upd = { seg: [...segBase(i), an] }; if (f.querySelector('[data-rt-at]').checked) upd.estado = 'atendido'; else if (estInc(i) === 'pendiente') upd.estado = 'seguimiento';
    b.disabled = true; try { await updateDoc(refInc(i), upd); Object.assign(i, upd); tutA.ult = 0; syncTutores(true); aviso('Registrado a nombre del tutor.'); resolverTutor(k); volverGrupo(); } catch (e) { errorInc(e); } }));
}
function tabGrupo() {
  if (!cvCargar('cv-grupo')) return;
  syncTutores();
  const g = incA.grupoVista || LISTA_GRUPOS[0].id, p = $('#panel'), nomT = TUTORES[g], lk = linkTutor(g);
  const L = (incA.lista || []).filter(i => grpInc(i) === g), porAl = {};
  L.forEach(i => (porAl[claveAl(i)] ||= []).push(i));
  const act = estado.alumnos.filter(a => a.estado === 'activo' && `${a.grado}${a.grupo}` === g);
  let filas = Object.entries(porAl).map(([k, I]) => ({ k, I: I.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')), nom: titulo(nomInc(I[0])) }));
  if (incA.verTodos) act.forEach(a => { if (!porAl[a.curp]) filas.push({ k: a.curp, I: [], nom: titulo(nombreCompleto(a)) }); });
  filas.sort((a, b) => b.I.length - a.I.length || a.nom.localeCompare(b.nom, 'es'));
  const hoy = hoyISO(); let sem = [];
  if (L.length) { let s = semanaDe(L.map(i => i.fecha).filter(Boolean).sort()[0]); const fin = semanaDe(hoy); while (s <= fin && sem.length < 60) { sem.push(s); s = sumarDias(s, 7); } }
  const recorte = sem.length > 10; if (recorte) sem = sem.slice(-10);
  const fam = I => I.length && I.every(i => avisadoInc(i) || i.noAvisar), tut = I => I.some(i => tutorSiguio(i, nomT));
  const est = I => I.some(i => estInc(i) === 'pendiente') ? ['Pendiente', '#C0392B'] : I.some(i => estInc(i) === 'seguimiento') ? ['En seguimiento', '#B7791F'] : ['Atendido', '#2E7D4F'];
  const semf = I => !I.length ? '' : I.length >= 4 || I.some(i => i.gravedad === 'grave') ? '🔴' : I.length >= 2 ? '🟡' : '🟢';
  const tot = { n: L.length, p: L.filter(i => estInc(i) === 'pendiente').length, fam: L.filter(avisadoInc).length, tut: L.filter(i => tutorSiguio(i, nomT)).length };
  p.innerHTML = `<div class="tarjeta"><div class="grupos" role="group" aria-label="Grupos">${LISTA_GRUPOS.map(x => `<button type="button" class="grupo" data-gv="${x.id}" aria-pressed="${x.id === g}">${x.grado}.° ${x.grupo}</button>`).join('')}</div>
    <h2 style="margin:.6rem 0 .2rem">${gNomInc(g)}</h2>
    <p style="margin:0">👤 Tutor(a): <b>${esc(nomT || 'sin tutor registrado')}</b> · Prefecto(a): ${esc(PREFECTO(+g[0]))} · ${lk ? '<span style="color:#2E7D4F">✓ tiene link: ve estos reportes y registra su seguimiento</span>' : `<b style="color:var(--rojo)">no encuentro su link</b>${nomT ? ` <span class="fila-btn" style="display:inline-flex;margin:.2rem 0"><select id="gv-lk-sel" style="max-width:15rem"><option value="">— Elige su link —</option>${(incA.links || []).filter(l => l.activo).sort((a, b) => a.maestro.localeCompare(b.maestro, 'es')).map(l => `<option value="${l.id}">${esc(l.maestro)}${l.tutorDe ? ` (tutor de ${l.tutorDe})` : ''}</option>`).join('')}</select><button type="button" class="btn oro chico" id="gv-lk-ok">Es su link</button><button type="button" class="btn linea chico" id="gv-links">Crear uno nuevo</button></span>` : ''}`}</p>
    <div class="fila-btn" style="margin:.5rem 0 0"><button type="button" class="btn oro" id="gv-enviar">📤 Mandar reporte del grupo al tutor</button></div>
    <div class="resumen" style="margin-top:.6rem"><div><b>${tot.n}</b>reportes</div><div><b>${tot.p}</b>pendientes</div><div><b>${tot.fam}</b>avisados a la familia</div><div><b>${tot.tut}</b>con seguimiento del tutor</div></div></div>
  ${tutA.error && tutA.error.code === 'permission-denied' ? avisoReglasTutor() : ''}
  <div class="tarjeta"><div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><h3 style="margin:0">Reportes por alumno y semana</h3>
    <label class="check" style="margin:0"><input type="checkbox" id="gv-todos" ${incA.verTodos ? 'checked' : ''}> Ver también a los alumnos sin reportes</label></div>
    <p class="ayuda" style="margin:.3rem 0">Cada punto es un reporte: <span style="color:${COL_GRAV.leve}">●</span> leve · <span style="color:${COL_GRAV.moderada}">●</span> moderado · <span style="color:${COL_GRAV.grave}">●</span> grave · <span style="color:#8A8072">●</span> sin gravedad. Toca un nombre o un punto para ver sus tarjetas.${recorte ? ' Se muestran las últimas 10 semanas.' : ''}</p>
    ${filas.length ? `<div class="gv-wrap"><table class="gv"><thead><tr><th class="gv-al">Alumno</th>${sem.map(s => `<th title="Semana del ${fTab(s)}">${fTab(s).replace(/ de [a-z]+$/i, '')}</th>`).join('')}<th>Total</th><th>Familia</th><th>Tutor</th><th>Estado</th></tr></thead><tbody>
      ${filas.map(f => { const e = est(f.I); return `<tr><td class="gv-al">${semf(f.I)} ${f.I.length ? `<button type="button" class="enlace-al" data-inc-exp="${esc(f.k)}">${esc(f.nom)}</button>` : esc(f.nom)}</td>
        ${sem.map(s => `<td>${f.I.filter(i => i.fecha && semanaDe(i.fecha) === s).map(i => `<button type="button" class="gv-pt" data-inc-exp="${esc(f.k)}" data-gv-inc="${esc(i.id)}" title="${esc(`${fTab(i.fecha)} · ${(i.tipos || []).join(', ') || 'Reporte'}${i.gravedad ? ' · ' + i.gravedad : ''} · ${estTxt(i)}\n${(i.hechos || '').slice(0, 160)}`)}" style="color:${COL_GRAV[i.gravedad] || '#8A8072'}">●</button>`).join('')}</td>`).join('')}
        <td><b>${f.I.length || ''}</b></td><td>${f.I.length ? `<button type="button" class="gv-x" data-gv-fam="${esc(f.k)}" title="${fam(f.I) ? 'Familia avisada. Toca para ver.' : 'Falta avisar a la familia. Toca para resolverlo.'}">${fam(f.I) ? '✅' : '❌'}</button>` : ''}</td><td>${f.I.length ? `<button type="button" class="gv-x" data-gv-tut="${esc(f.k)}" title="${tut(f.I) ? 'El tutor ya dio seguimiento. Toca para ver.' : 'Falta el seguimiento del tutor. Toca para registrarlo.'}">${tut(f.I) ? '✅' : '❌'}</button>` : ''}</td><td>${f.I.length ? `<span style="color:${e[1]};font-weight:700">${e[0]}</span>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : '<p class="vacio">Este grupo no tiene reportes.</p>'}</div>
  <div class="tarjeta"><div style="display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;align-items:center"><h3 style="margin:0">Concentrados para el tutor</h3><button type="button" class="btn oro chico" id="gv-nuevo">Nuevo concentrado para el tutor</button></div>
    <div id="gv-conc"><p class="cargando">Cargando…</p></div></div>`;
  p.querySelectorAll('[data-gv]').forEach(b => b.addEventListener('click', () => { incA.grupoVista = b.dataset.gv; tabGrupo(); }));
  $('#gv-todos').addEventListener('change', e => { incA.verTodos = e.target.checked; tabGrupo(); });
  $('#gv-links')?.addEventListener('click', () => { estado.pestana = 'cv-links'; panelDirectivo(); });
  $('#gv-lk-ok')?.addEventListener('click', async () => { const id = $('#gv-lk-sel').value; if (!id) { aviso('Elige el link del tutor en la lista.', true); return; }
    try { for (const l of (incA.links || []).filter(x => x.tutorDe === g && x.id !== id)) { await updateDoc(doc(db, 'buzon', l.id), { tutorDe: '', tutorFijo: false }); l.tutorDe = ''; l.tutorFijo = false; }
      await updateDoc(doc(db, 'buzon', id), { tutorDe: g, tutorFijo: true }); const l = incA.links.find(x => x.id === id); l.tutorDe = g; l.tutorFijo = true;
      delete tutA.espejo[g]; await syncTutores(true); aviso('Listo: ese link ya es el del tutor del grupo.'); tabGrupo(); } catch (e) { errorInc(e); } });
  $('#gv-nuevo').addEventListener('click', () => concentradoInc({ g, modo: 'tut' }));
  $('#gv-enviar').addEventListener('click', () => concentradoInc({ g, modo: 'tut' }));
  p.querySelectorAll('.gv-pt').forEach(b => b.removeAttribute('data-inc-exp'));
  p.querySelectorAll('[data-gv-inc]').forEach(b => b.addEventListener('click', () => verRepGrupo(b.dataset.gvInc)));
  p.querySelectorAll('[data-gv-fam]').forEach(b => b.addEventListener('click', () => resolverFamilia(b.dataset.gvFam)));
  p.querySelectorAll('[data-gv-tut]').forEach(b => b.addEventListener('click', () => resolverTutor(b.dataset.gvTut)));
  ligarBotonesInc(p); ligarAvisoReglas(p);
  // Historial de concentrados
  const cc = $('#gv-conc');
  if (!lk) { cc.innerHTML = '<p class="ayuda">El historial de concentrados se guarda en el link del tutor. Crea su link para llevar el control de entregas.</p>'; return; }
  getDocs(collection(db, 'buzon', lk.id, 'conc')).then(sn => {
    const C = sn.docs.map(d => ({ ref: d.ref, ...d.data() })).sort((a, b) => (b.creado || '').localeCompare(a.creado || ''));
    const fh = iso => `${fTab(fLoc(iso))}, ${hLoc(iso)}`;
    cc.innerHTML = C.length ? C.map((c, k) => `<div class="rep-fila" style="display:flex;justify-content:space-between;gap:.6rem;flex-wrap:wrap;align-items:center">
      <span><b>Del ${fTab(c.d)} al ${fTab(c.h)}</b> <small>· ${c.n} reporte${c.n === 1 ? '' : 's'} de ${c.al || '—'} alumno${c.al === 1 ? '' : 's'} · hecho el ${fh(c.creado)}</small><br>
        <small>${c.entregado ? `<b style="color:#2E7D4F">✓ Entregado al tutor</b> (${fh(c.entregado)})` : '<b style="color:var(--rojo)">No entregado al tutor</b>'}${c.enterado ? ` · <b style="color:#2E7D4F">El tutor marcó «Enterado»</b> (${fh(c.enterado)})` : c.entregado ? ' · el tutor aún no marca «Enterado»' : ''}</small></span>
      <span class="fila-btn" style="margin:0"><button type="button" class="btn linea chico" data-cpdf="${k}">PDF</button><button type="button" class="btn linea chico" data-cimp="${k}">Imprimir</button><button type="button" class="btn ${c.entregado ? 'linea' : 'oro'} chico" data-cent="${k}">${c.entregado ? 'Marcar no entregado' : 'Marcar entregado'}</button></span></div>`).join('')
      : '<p class="vacio">Todavía no hay concentrados para este tutor. Se guardan aquí al generarlos para el tutor.</p>';
    const mod = c => { const m = modeloInc(g, c.d, c.h), S = new Set(c.ids || []); if (S.size) { m.L = m.L.filter(i => S.has(i.id)); m.grupos.forEach(x => { x.G = x.G.filter(i => S.has(i.id)); }); } return m; };
    cc.querySelectorAll('[data-cimp]').forEach(b => b.addEventListener('click', () => imprimir(htmlConcentrado(mod(C[+b.dataset.cimp]), 'tut'))));
    cc.querySelectorAll('[data-cpdf]').forEach(b => b.addEventListener('click', async () => { const c = C[+b.dataset.cpdf]; b.disabled = true;
      try { if (!logoBytes) logoBytes = await fetch('logo-escuela.jpg').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
        const bytes = await pdfIncidencias(mod(c), 'tut'), nombre = `Incidencias ${g} (tutor) ${c.d} a ${c.h}.pdf`, f = new File([bytes], nombre, { type: 'application/pdf' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: nombre }); } catch (x) { if (x.name !== 'AbortError') descargar(nombre, f); } } else descargar(nombre, f);
      } catch (x) { console.error(x); aviso('No se pudo generar el PDF.', true); } b.disabled = false; }));
    cc.querySelectorAll('[data-cent]').forEach(b => b.addEventListener('click', async () => { const c = C[+b.dataset.cent];
      try { await updateDoc(c.ref, { entregado: c.entregado ? '' : new Date().toISOString() }); tabGrupo(); } catch (e) { errorInc(e); } }));
  }).catch(e => { tutA.error = e; cc.innerHTML = e.code === 'permission-denied' ? '<p class="ayuda" style="color:var(--rojo)">Falta actualizar las reglas de Firebase (ver arriba).</p>' : '<p class="ayuda">No se pudo cargar el historial.</p>'; if (e.code === 'permission-denied' && !$('#rt-copiar')) { p.insertAdjacentHTML('afterbegin', avisoReglasTutor()); ligarAvisoReglas(p); } });
}

/* ======================================================================
   BANDEJA, CITAS Y LINKS DE LOS MAESTROS
   Los maestros reportan con su link personal (reportar.html?t=CLAVE); los reportes quedan en
   buzon/CLAVE/inc y aquí se leen junto con los demás. La cita con la familia la envía la escuela.
   ====================================================================== */
const REGLA_BUZON = `    // Links personales de los maestros para reportar incidencias.
    match /buzon/{token} {
      allow get: if esDirectivo() || resource.data.activo == true;
      allow list, write: if esDirectivo();
      match /inc/{id} {
        allow read: if esDirectivo() || get(/databases/$(database)/documents/buzon/$(token)).data.activo == true;
        allow create: if get(/databases/$(database)/documents/buzon/$(token)).data.activo == true
          && request.resource.data.token == token && request.resource.data.origen == 'maestro';
        allow update: if esDirectivo() || (get(/databases/$(database)/documents/buzon/$(token)).data.activo == true
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['cita', 'actualizado', 'hechos', 'que', 'hizo', 'editado']));
        allow delete: if esDirectivo();
      }
    }
    match /{ruta=**}/inc/{id} {
      allow read: if esDirectivo();
    }`;
function textoCitatorio(i, c = i.cita) {
  const cf = estado.config || {}, cont = i.curp ? contA.mapa?.[i.curp] : null;
  return `*Escuela Secundaria Técnica N.° 17 · Turno Vespertino*\n\n${cont?.tutor ? `Estimado(a) ${cont.tutor}:` : 'Estimado padre, madre o tutor:'}\n\nPor medio del presente, se le cita para tratar asuntos relacionados con su hijo(a) *${titulo(nomInc(i))}*, de ${grpInc(i).replace(/^(\d)/, '$1.° ')}.\n\n📅 Día: ${c.fecha ? fechaLarga(fISO(c.fecha)) : '____'}\n🕐 Hora: ${c.hora ? hora12(c.hora) : '____'}\n👤 Le atiende: ${c.con || 'Subdirección'}${c.motivo ? `\n📝 Motivo: ${c.motivo}` : ''}\n\nLe pedimos su puntual asistencia. Si no le es posible acudir, por favor responda este mensaje para acordar otra fecha.\n\nAtentamente,\n${cf.subdirector || 'Subdirección'}\n${cf.cargoSubdirector || 'Subdirector del Turno Vespertino'}`;
}
// Reporte a la familia por WhatsApp (uno o varios). Lo confidencial no lleva los hechos: se trata en persona.
function textoAFamilia(L, cita = null) {
  const i0 = L[0], cf = estado.config || {}, cont = i0.curp ? contA.mapa?.[i0.curp] : null, uno = L.length === 1;
  const quien = i => { if (esConf(i) || !i.reporta) return ''; const cargo = i.cargoReporta && i.cargoReporta !== 'Docente' ? i.cargoReporta : '';
    return `\n👤 Reporta: ${i.reporta}${cargo ? ` (${cargo})` : i.asignatura ? `, docente de ${i.asignatura}` : ''}`; };
  const item = (i, n) => `${uno ? '' : `*Reporte ${n + 1}*\n`}📅 Fecha: ${fechaLarga(fISO(i.fecha))}${i.hora ? `, ${hora12(i.hora)}` : ''}${quien(i)}${i.asignatura && (esConf(i) || !i.reporta || (i.cargoReporta && i.cargoReporta !== 'Docente')) ? `\n📚 Asignatura: ${i.asignatura}` : ''}\n🏷️ Motivo: ${(i.tipos || ['Otro']).join(', ')}\n📝 Qué pasó: ${esConf(i) ? 'Asunto confidencial: se lo explicaremos en persona.' : (i.hechos || '').trim()}`;
  return `*Escuela Secundaria Técnica N.° 17 · Turno Vespertino*\n\n${cont?.tutor ? `Estimado(a) ${cont.tutor}:` : 'Estimado padre, madre o tutor:'}\n\nLe informamos que su hijo(a) *${titulo(nomInc(i0))}*, de ${grpInc(i0).replace(/^(\d)/, '$1.° ')}, tiene ${uno ? 'el siguiente reporte' : `los siguientes ${L.length} reportes`}:\n\n${L.map(item).join('\n\n')}\n\n${cita ? `Por este motivo, se le cita a la escuela para platicarlo en persona:\n\n📅 Día: ${cita.fecha ? fechaLarga(fISO(cita.fecha)) : '____'}\n🕐 Hora: ${cita.hora ? hora12(cita.hora) : '____'}\n👤 Le atiende: ${cita.con || 'Subdirección'}${cita.motivo ? `\n📝 Motivo de la cita: ${cita.motivo}` : ''}\n\nLe pedimos su puntual asistencia. Si no le es posible acudir, por favor responda este mensaje para acordar otra fecha.` : 'Le pedimos platicar con su hijo(a) sobre esta situación y apoyarnos desde casa para que no se repita. Si tiene alguna duda, puede responder este mensaje o acudir a la escuela.'}\n\nAtentamente,\n${cf.subdirector || 'Subdirección'}\n${cf.cargoSubdirector || 'Subdirector del Turno Vespertino'}`;
}
async function enviarAFamilia(L0, alVolver) {
  L0 = (L0 || []).filter(Boolean); if (!L0.length) return;
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const i0 = L0[0], cont = i0.curp ? contA.mapa[i0.curp] : null;
  // Si uno de los reportes trae cita sin enviar, el mismo mensaje lleva el citatorio.
  const cd = {};
  const pinta = sel => {
    const L = L0.filter(i => sel.has(i.id)), ic = L.find(citaPend), cita = () => ic ? leeCita(cd[ic.id] || ic.cita, 'fa') : null;
    const txt = L.length ? textoAFamilia(L, ic ? cd[ic.id] || ic.cita : null) : '';
    abrirModal(ic ? 'Avisar y citar a la familia' : 'Enviar reporte a la familia', `<p>${lineaPara(cont, ic ? 'con el reporte y el citatorio en un solo mensaje' : 'con el reporte ya escrito')}</p>
      ${L0.length > 1 ? `<p class="ayuda" style="margin:.2rem 0">Elige qué reportes enviar:</p>${L0.map(i => `<label class="check"><input type="checkbox" data-fsel="${i.id}" ${sel.has(i.id) ? 'checked' : ''}> ${fTab(i.fecha)} · ${esc((i.tipos || ['Otro']).join(', '))}${i.avisoFam ? ' <small class="ayuda">(ya enviado)</small>' : ''}</label>`).join('')}` : ''}
      ${ic ? camposCita(cd[ic.id] || ic.cita, 'fa') : ''}
      <pre id="fa-txt" style="white-space:pre-wrap;background:#fff;border:1px solid var(--linea);border-radius:10px;padding:.7rem;font:inherit;font-size:.9rem">${esc(txt || 'Elige al menos un reporte.')}</pre>
      <p class="ayuda">Al tocar el botón queda registrado que la escuela envió el reporte${ic ? ' y el citatorio' : ''} a la familia (fecha y hora), como evidencia. Lo confidencial no lleva los hechos.</p><p id="fa-err" class="error" role="alert"></p>
      <div class="fila-btn">${btnPrincipal('fa-env', cont, 'el reporte')}${i0.curp ? '<button type="button" class="btn linea" id="fa-tel">Editar teléfono</button>' : ''}</div>${L.length ? btnsCanal(cont) : ''}`);
    if (!L.length) $('#fa-env').disabled = true;
    if (ic) ['f', 'h', 'con', 'm'].forEach(k => $(`#fa-${k}`).addEventListener('input', () => { cd[ic.id] = cita(); $('#fa-txt').textContent = textoAFamilia(L, cd[ic.id]); }));
    document.querySelectorAll('[data-fsel]').forEach(c => c.addEventListener('change', () => { if (ic) cd[ic.id] = cita(); c.checked ? sel.add(c.dataset.fsel) : sel.delete(c.dataset.fsel); pinta(sel); }));
    $('#fa-tel')?.addEventListener('click', () => formContacto(i0.curp, () => enviarAFamilia(L0, alVolver)));
    document.querySelectorAll('#modal-cuerpo [data-canal]').forEach(b => b.addEventListener('click', async () => {
      const c = cita(); if (c && (!c.fecha || !c.hora)) { $('#fa-err').textContent = 'Pon el día y la hora de la cita.'; return; }
      const canal = b.dataset.canal, txt = textoAFamilia(L, c); await enviarCanal(canal, cont, txt);
      const t = new Date().toISOString();
      try { await Promise.all(L.map(i => updateDoc(refInc(i), { avisoFam: t, ...(i === ic ? { cita: { ...c, enviado: t, porConfirmar: false }, ...(estInc(i) === 'pendiente' ? { estado: 'seguimiento' } : {}) } : {}) }))); L.forEach(i => i.avisoFam = t); await registrarMsg(i0.curp, { tipo: 'reporte', canal, txt, inc: L.map(i => i.id), alumno: titulo(nomInc(i0)), g: grpInc(i0), resumen: [...new Set(L.flatMap(z => z.tipos || []))].join(', ') + (c ? ` · Cita: ${fTab(c.fecha)}, ${hora12(c.hora)}` : '') }); bitacora(`reporte enviado a la familia (${CANAL[canal]})`, nomInc(i0)); cerrarModal(); await trasGuardarInc(alVolver); aviso(avisoCanal(canal, 'Aviso a la familia')); }
      catch (e) { cerrarModal(); errorInc(e); }
    }));
  };
  pinta(new Set(L0.filter(i => !i.avisoFam).map(i => i.id).concat(L0.every(i => i.avisoFam) ? L0.map(i => i.id) : [])));
}
async function enviarCitatorio(i, alVolver) {
  if (!i?.cita) return;
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const cont = i.curp ? contA.mapa[i.curp] : null, edita = !i.cita.enviado;
  abrirModal('Enviar citatorio', `<p>${lineaPara(cont, 'con el citatorio ya escrito')}</p>
    ${edita ? camposCita(i.cita, 'ci') : ''}
    <pre id="ci-txt" style="white-space:pre-wrap;background:#fff;border:1px solid var(--linea);border-radius:10px;padding:.7rem;font:inherit;font-size:.9rem">${esc(textoCitatorio(i))}</pre>
    <p class="ayuda">Al tocar el botón queda registrado que la escuela envió el citatorio (fecha y hora), como evidencia.</p><p id="ci-err" class="error" role="alert"></p>
    <div class="fila-btn">${btnPrincipal('ci-env', cont, 'el citatorio')}${i.curp ? '<button type="button" class="btn linea" id="ci-tel">Editar teléfono</button>' : ''}</div>${btnsCanal(cont)}`);
  const cita = () => edita ? leeCita(i.cita, 'ci') : i.cita;
  if (edita) ['f', 'h', 'con', 'm'].forEach(k => $(`#ci-${k}`).addEventListener('input', () => { $('#ci-txt').textContent = textoCitatorio(i, cita()); }));
  $('#ci-tel')?.addEventListener('click', () => formContacto(i.curp, () => enviarCitatorio(i, alVolver)));
  document.querySelectorAll('#modal-cuerpo [data-canal]').forEach(b => b.addEventListener('click', async () => {
    const c = cita(); if (!c.fecha || !c.hora) { $('#ci-err').textContent = 'Pon el día y la hora de la cita.'; return; }
    const canal = b.dataset.canal, txt = textoCitatorio(i, c); await enviarCanal(canal, cont, txt);
    try { await updateDoc(refInc(i), { cita: { ...c, enviado: new Date().toISOString(), porConfirmar: false }, ...(estInc(i) === 'pendiente' ? { estado: 'seguimiento' } : {}) }); await registrarMsg(i.curp, { tipo: 'citatorio', canal, txt, inc: [i.id], alumno: titulo(nomInc(i)), g: grpInc(i), resumen: `Cita: ${fTab(c.fecha)}, ${hora12(c.hora)}` }); bitacora(`citatorio enviado (${CANAL[canal]})`, nomInc(i)); cerrarModal(); await trasGuardarInc(alVolver); aviso(avisoCanal(canal, 'Citatorio')); }
    catch (e) { cerrarModal(); errorInc(e); }
  }));
}
/* ---------- Firma digital con el dedo (en el celular del directivo, frente al familiar) ----------
   La imagen de la firma se guarda en el directorio de papás (contactos/{curp}.firmas), que solo lee la
   cuenta directiva; en el reporte queda solo la referencia (id y quién firmó). Si el alumno no está ligado
   a la lista, la imagen va dentro de la referencia. Es constancia de que el familiar estuvo y quedó
   enterado; no es una firma electrónica oficial (e.firma). */
const padFirma = (k, etiqueta, ayuda = 'Que firme con el dedo dentro del recuadro.') => `<div class="campo firma-campo"><label>${etiqueta}</label>
  <div class="firma-caja"><canvas class="firma-pad" data-firma="${k}" width="720" height="260" aria-label="${esc(etiqueta)}"></canvas><span class="firma-guia">Firme aquí</span></div>
  <div class="fila-btn" style="margin-top:.2rem"><button type="button" class="btn-texto" data-fborra="${k}" style="color:var(--corteza)">Borrar firma</button></div><p class="ayuda">${ayuda}</p></div>`;
function activarFirmas(raiz = document) {
  raiz.querySelectorAll('canvas[data-firma]').forEach(cv => {
    if (cv.dataset.listo) return; cv.dataset.listo = '1';
    const ctx = cv.getContext('2d'); let on = false, last = null;
    const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    const pinta = () => { ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = '#10204a'; };
    // En iPhone, el dedo dentro de una ventana con scroll manda «pointercancel» y la firma se corta en el primer punto.
    // Por eso el dedo se maneja con eventos táctiles (que sí se pueden bloquear) y el ratón o lápiz con pointer.
    const ini = p => { on = true; last = p; pinta(); ctx.beginPath(); ctx.arc(p[0], p[1], 2.5, 0, 7); ctx.fill(); cv.parentElement.classList.add('firmada'); };
    const mueve = p => { if (!on) return; pinta(); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke(); cv.dataset.largo = (+cv.dataset.largo || 0) + Math.hypot(p[0] - last[0], p[1] - last[1]); last = p; };
    const fin = () => { on = false; };
    const tp = e => pt(e.touches[0] || e.changedTouches[0]);
    cv.addEventListener('touchstart', e => { e.preventDefault(); ini(tp(e)); }, { passive: false });
    cv.addEventListener('touchmove', e => { e.preventDefault(); mueve(tp(e)); }, { passive: false });
    cv.addEventListener('touchend', e => { e.preventDefault(); fin(); }, { passive: false });
    cv.addEventListener('touchcancel', fin);
    cv.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch {} ini(pt(e)); });
    cv.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || !on) return; e.preventDefault(); mueve(pt(e)); });
    ['pointerup', 'pointercancel'].forEach(t => cv.addEventListener(t, e => { if (e.pointerType !== 'touch') fin(); }));
  });
  raiz.querySelectorAll('[data-fborra]').forEach(b => b.addEventListener('click', () => { const cv = raiz.querySelector(`canvas[data-firma="${b.dataset.fborra}"]`); if (!cv) return; cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); cv.dataset.largo = 0; cv.parentElement.classList.remove('firmada'); }));
}
// PNG reducido (360 × 130) o '' si no firmaron (un punto o una rayita no cuentan como firma).
function leerFirma(k) {
  const cv = document.querySelector(`canvas[data-firma="${k}"]`);
  if (!cv || (+cv.dataset.largo || 0) < 60) return '';
  const o = document.createElement('canvas'); o.width = 360; o.height = 130; o.getContext('2d').drawImage(cv, 0, 0, 360, 130);
  return o.toDataURL('image/png');
}
async function guardarFirmas(curp, lista, incId) {
  const t = new Date().toISOString(), refs = lista.map((f, n) => ({ id: `${Date.now().toString(36)}${n}`, quien: f.quien || '', rol: f.rol || '', fecha: hoyISO(), t, ...(curp ? {} : { png: f.png }) }));
  if (curp && refs.length) {
    const firmas = Object.fromEntries(refs.map((r, n) => [r.id, { png: lista[n].png, quien: r.quien, rol: r.rol, fecha: r.fecha, t, inc: incId || '' }]));
    await setDoc(doc(db, 'contactos', curp), { firmas }, { merge: true });
    if (contA.mapa) { const c = contA.mapa[curp] ||= {}; c.firmas = { ...(c.firmas || {}), ...firmas }; }
  }
  return refs;
}
const pngFirma = (curp, ref) => !ref ? '' : ref.png || contA.mapa?.[curp]?.firmas?.[ref.id]?.png || '';
const miFirma = { get: () => { try { return localStorage.getItem('rye-mi-firma') || ''; } catch { return ''; } }, set: p => { try { localStorage.setItem('rye-mi-firma', p); } catch {} } };
const verFirmasHtml = (curp, refs) => (refs || []).map(r => { const p = pngFirma(curp, r); return p ? `<figure class="firma-ver"><img src="${p}" alt="Firma de ${esc(r.quien)}"><figcaption>${esc(r.quien)}${r.rol ? ` · ${esc(r.rol)}` : ''} · ${fCorta(r.fecha)}</figcaption></figure>` : ''; }).join('');
// Nueva cita (desde la Subdirección) o resultado de la cita.
// Minuta de acuerdos de la reunión con la familia: se imprime en carta para firmar y se le manda copia a la familia.
const acuerdosTxt = mi => [['El alumno', mi.acAlumno], ['La familia', mi.acFamilia], ['La escuela', mi.acEscuela]].filter(([, L]) => L?.length).map(([q, L]) => `${q} se compromete a: ${L.join('; ')}.`).join(' ') + (mi.revision ? ` Revisión: ${fCorta(mi.revision)}.` : '');
function textoMinuta(i) {
  const mi = i.cita.minuta, g = grpInc(i), sec = (q, L) => L?.length ? `\n\n*${q}:*\n${L.map((x, k) => `${k + 1}. ${x}`).join('\n')}` : '';
  return `*Escuela Secundaria Técnica N.° 17 · Turno Vespertino*\n*Minuta de acuerdos*\n\nAlumno(a): ${iniciales(nomInc(i))}, ${g[0]}.° ${g.slice(1)}\nFecha: ${fechaLarga(fISO(mi.fecha))}\nAsistieron: ${mi.familia}${mi.alumno ? ', el alumno(a)' : ''} y, por la escuela, ${mi.presentes}.\nMotivo: ${i.cita.motivo || tiposMinuta(i).join(', ') || 'seguimiento de un reporte'}.${mi.otros?.length ? `\nReportes tratados en la reunión: ${mi.otros.length + 1} (${[i.fecha, ...mi.otros.map(o => o.fecha)].sort().map(fCorta).join(', ')}).` : ''}` +
    sec('El alumno se compromete a', mi.acAlumno) + sec('La familia se compromete a', mi.acFamilia) + sec('La escuela se compromete a', mi.acEscuela) +
    (mi.revision ? `\n\nRevisaremos estos acuerdos el ${fechaLarga(fISO(mi.revision))}.` : '') + (notaFirmas(i) ? `\n\n✍️ ${notaFirmas(i)}` : '') + `\n\nGracias por su asistencia y su apoyo.\n${estado.config?.subdirector || 'Subdirección'}`;
}
// Membrete oficial para documentos que firma la familia (minuta): escudo, datos de la escuela, domicilio y folio.
function membreteOficial(folio, logo = 'logo-escuela.jpg') {
  const f = estado.config || {};
  return `<table style="width:100%;border-collapse:collapse;border-bottom:2.5pt double #1D2A44;margin-bottom:10pt"><tr>
    <td width="80" style="width:70pt;border:none;padding:0 0 6pt;vertical-align:middle"><img src="${logo}" alt="" width="69" height="80" style="width:60pt;height:70pt"></td>
    <td style="border:none;padding:0 0 6pt;text-align:center;line-height:1.3;vertical-align:middle;font-family:Arial,Helvetica,sans-serif"><div style="font-size:8pt;letter-spacing:.06em">SECRETARÍA DE EDUCACIÓN DEL ESTADO DE CAMPECHE</div>
      <div style="font-size:14pt;font-weight:bold">ESCUELA SECUNDARIA TÉCNICA N.° 17</div>
      <div style="font-size:9pt">Turno Vespertino · C.C.T. 04DST0017E · Zona Escolar 05</div>
      <div style="font-size:8pt">${esc(f.domicilio || DOMICILIO_EST17)}, San Francisco de Campeche, Campeche${f.telEscuela ? ` · Tel. ${esc(f.telEscuela)}` : ''}</div></td>
    <td width="90" style="width:76pt;border:none;padding:0 0 6pt;text-align:right;font-size:7.5pt;line-height:1.35;vertical-align:middle;font-family:Arial,Helvetica,sans-serif">Ciclo escolar<br><b>${CICLO}</b>${folio ? `<br>Folio<br><b>${esc(folio)}</b>` : ''}</td></tr></table>`;
}
// Por ley no se expone a otros alumnos: en la minuta el alumno va solo con iniciales (Jesús Rodríguez García, JRG)
// y del texto se quitan los nombres de otros alumnos de la escuela, que quedan como «un(a) compañero(a)».
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
const iniciales = n => String(n || '').split(/\s+/).filter(w => w && !PARTICULAS.has(normal(w))).map(w => w[0].toUpperCase()).join('');
function sinOtrosAlumnos(texto, curp) {
  if (!texto) return '';
  // El propio alumno también queda con iniciales; los demás, como «un(a) compañero(a)».
  const pal = texto.split(/(\s+)/), sets = (estado.alumnos || []).map(a => [a, a.nombre || nombreCompleto(a)]).filter(([, n]) => n).map(([a, n]) => Object.assign(new Set(normal(n).split(/\s+/).filter(w => !PARTICULAS.has(w))), { propio: a.curp === curp, ini: iniciales(n) }));
  const limpia = w => normal(w).replace(/[^a-zñü]/g, '');
  const out = []; let k = 0;
  while (k < pal.length) {
    if (/^\s+$/.test(pal[k]) || !/^[A-ZÁÉÍÓÚÑ]/.test(pal[k])) { out.push(pal[k]); k++; continue; }
    let mejor = 0, quien = null;
    for (const S of sets) { let n = 0, j = k, cuenta = 0; while (j < pal.length) { if (/^\s+$/.test(pal[j])) { j++; continue; } const w = limpia(pal[j]); if (w && S.has(w) && /^[A-ZÁÉÍÓÚÑ]/.test(pal[j])) { cuenta++; n = j - k + 1; j++; } else if (PARTICULAS.has(w) && cuenta) { j++; } else break; } if (cuenta >= 2 && n > mejor) { mejor = n; quien = S; } }
    if (mejor) { const fin = pal[k + mejor - 1].match(/[.,;:)]+$/); out.push((quien.propio ? quien.ini : 'un(a) compañero(a)') + (fin ? fin[0] : '')); k += mejor; } else { out.push(pal[k]); k++; }
  }
  return out.join('');
}
// Minuta con el formato de la escuela (MINUTA DE ACUERDOS de la Subdirección): Arial justificada, acta con
// domicilio y autoridades, «Asunto a tratar», «Puntos de acuerdo», fundamento y tabla de firmas.
const DOMICILIO_EST17 = 'Calle 105 N.° 25 entre Calle Carlos Sansores y Calle 4, Colonia Ampliación Bellavista, C.P. 24020';
const conTitulo = (n, t = 'Mtro.') => !n ? '' : /^(mtr[oa]|profr?a?|lic|dr[a]?|ing|c)\.?\s/i.test(n) ? n : `${t} ${n}`;
function htmlMinuta(i, logo) {
  const mi = i.cita.minuta, g = grpInc(i), f = estado.config || {};
  const dir = conTitulo(f.director || 'Aurelio May Euan'), sub = conTitulo(f.subdirector || 'Jesús Rodríguez García');
  // «C.» solo si no trae ya «Sr./Sra.»; «padre, madre y/o Tutor» solo si no dice ya el parentesco entre paréntesis.
  const fam = mi.familia, famC = /^(sr|sra|srita|c)\.?\s/i.test(fam) ? fam : `C. ${fam}`, famRol = /\(.+\)/.test(fam) ? famC : `${famC}, padre, madre y/o Tutor`, alumno = iniciales(nomInc(i)), gradoTxt = ['', 'Primer', 'Segundo', 'Tercer'][+g[0]] || g[0];
  const d = fISO(mi.fecha), fechaTxt = `${String(d.getDate()).padStart(2, '0')} de ${fechaLarga(d).replace(/^\d+ de /, '')}`;
  const b = t => `<b>${esc(t)}</b>`;
  const punto = (lab, L) => L?.length ? L.map(x => `<li style="margin:0 0 7pt"><b>${lab}:</b> ${esc(x.replace(/\.?$/, '.'))}</li>`).join('') : '';
  const tiposM = tiposMinuta(i), motivo = tiposM.length ? `la situación de ${tiposM.join(', ').toLowerCase()}` : 'la conducta';
  const fp = k => pngFirma(i.curp, mi.firmas?.[k]);
  const firma = (nom, cargo, png = '') => `<td width="50%" style="width:50%;padding:0 12pt;text-align:center;vertical-align:bottom;border:none">${png ? `<p style="margin:0;text-align:center;line-height:0"><img src="${png}" alt="" style="height:44pt;width:auto;max-width:160pt;margin-bottom:-10pt"></p>` : '<p style="margin:0;line-height:40pt">&nbsp;</p>'}<p style="margin:0;text-align:center;letter-spacing:0">_________________________________</p><p style="margin:0;font-weight:bold;text-align:center"><b>${esc(nom)}</b></p><p style="margin:0;text-align:center">${cargo}</p></td>`;
  const otros = [mi.alumno ? firma(alumno, 'Alumno(a)', fp('alu')) : '', i.reporta && !/subdirec/i.test(i.cargoReporta || '') && !/direc/i.test(i.reporta) ? firma(i.reporta, esc(i.cargoReporta || 'Quien reportó')) : ''].filter(Boolean);
  const filasF = [[firma(dir, 'Director de la Escuela'), firma(sub, 'Subdirector de la Escuela', fp('sub'))], [firma(famC, 'Padre, madre y/o Tutor', fp('fam')), otros[0] || '<td style="border:none"></td>'], ...(otros[1] ? [[otros[1], '<td style="border:none"></td>']] : [])];
  return (`<section class="hoja-imp rg" style="font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.45;text-align:justify">${membreteOficial('', logo)}
    <p style="text-align:center;font-weight:700;margin:6pt 0 10pt">MINUTA DE ACUERDOS</p>
    <p>En la Ciudad de San Francisco de Campeche, Campeche; siendo las ${b(`${mi.hora || '____'} horas`)}, del día de hoy ${b(fechaTxt)}, estando reunidos en el domicilio que ocupa la Escuela ${b('Secundaria Técnica N.° 17')} Turno ${b('Vespertino')}, ubicado en ${b(f.domicilio || DOMICILIO_EST17)} de esta ciudad, por parte de la escuela ${b(mi.presentes)}, se hace constar que comparece ante nosotros el(la) ${b(famRol)}${mi.alumno ? `, acompañado(a) del alumno(a)` : ''}. Que el motivo de celebrar la presente Minuta de Acuerdos es relativo a ${b(motivo)}${i.cita.motivo ? `, con el propósito de ${esc(i.cita.motivo.charAt(0).toLowerCase() + i.cita.motivo.slice(1))}` : ''}, del alumno(a) ${b(alumno)} del ${b(gradoTxt)} grado, grupo ${b(g.slice(1))} de este Centro Educativo. Acto seguido se procede a desahogar la reunión en los términos siguientes:</p>
    <p style="margin:2pt 0 8pt;border-bottom:1pt dashed #000;line-height:2pt;font-size:2pt">&nbsp;</p>
    <p style="text-align:center;font-weight:700;margin:0 0 6pt">ASUNTO A TRATAR:</p>
    <p>El alumno(a) ${b(alumno)} del ${b(gradoTxt)} grado, grupo ${b(g.slice(1))}: ${esc(asuntoMinuta(i).replace(/\.?\s*$/, '.'))} La institución, en estricto cumplimiento del ${b('Interés Superior de la Niñez')}, establece los presentes acuerdos de corresponsabilidad con la familia.</p>
    <p style="text-align:center;font-weight:700;margin:12pt 0 6pt">PUNTOS DE ACUERDO:</p>
    <p>La presente Minuta tiene la finalidad de hacer del conocimiento del(la) ${b(famRol)} del alumno(a) ${b(alumno)} la situación expuesta y las acciones que la escuela implementará a favor del alumno(a). Por último, las partes MANIFIESTAN que se encuentran enteradas y asumen los siguientes compromisos:</p>
    <ul style="margin:6pt 0 0 14pt;padding:0">${punto('Compromiso del alumno(a)', mi.acAlumno)}${punto('Compromiso del padre, madre y/o Tutor', mi.acFamilia)}${punto('Compromiso de la institución', mi.acEscuela)}${mi.revision ? `<li style="margin:0 0 7pt"><b>Seguimiento:</b> los presentes acuerdos se revisarán el día ${fechaLarga(fISO(mi.revision))}.</li>` : ''}</ul>
    <p style="margin-top:8pt">Los presentes acuerdos se sustentan en:</p>
    <ul style="margin:4pt 0 0 14pt;padding:0"><li style="margin:0 0 4pt"><b>Ley de los Derechos de Niñas, Niños y Adolescentes del Estado de Campeche:</b> garantizando su derecho a un entorno escolar seguro y a una vida libre de violencia.</li>
      <li style="margin:0 0 4pt"><b>Marco Local de Convivencia Escolar de Campeche:</b> estableciendo medidas formativas y preventivas para la sana convivencia.</li>
      <li style="margin:0 0 4pt"><b>Nueva Escuela Mexicana (NEM):</b> enfocada en el bienestar socioemocional y la corresponsabilidad de la familia como pilar del aprendizaje.</li></ul>
    <div style="break-inside:avoid"><p style="text-align:center;font-weight:700;margin:16pt 0 0">FIRMAN DE CONFORMIDAD MINUTA DE ACUERDOS</p>
    <table width="100%" style="width:100%;border-collapse:collapse;font-size:9.5pt">${filasF.map(r => `<tr>${r.join('')}</tr>`).join('')}</table>${notaFirmas(i) ? `<p style="margin:8pt 0 0;font-size:8pt;text-align:center">${esc(notaFirmas(i))}</p>` : ''}</div></section>`);
}
const notaFirmas = i => { const F = Object.values(i.cita?.minuta?.firmas || {}); return F.length ? `Firmado digitalmente en el celular de la Subdirección el ${fechaLarga(fISO(F[0].fecha || i.cita.minuta.fecha))} por: ${F.map(f => f.quien).join(', ')}.` : ''; };
const asuntoBase = i => i.cita.minuta?.asunto || (esConf(i) ? 'se trata un asunto de carácter confidencial que obra en el expediente del alumno(a)' : sinOtrosAlumnos(i.hechos || '', i.curp));
const otrosRepMinuta = i => (incA.lista || []).filter(x => x.id !== i.id && (i.curp ? x.curp === i.curp : nomInc(x) === nomInc(i))).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
// Los demás reportes del alumno que se trataron en la misma reunión (se eligen en «Resultado de la cita»).
const otrosMinutaTxt = i => { const O = i.cita?.minuta?.otros || []; return O.length ? ` Asimismo, en esta reunión se tratan ${O.length === 1 ? 'el siguiente reporte' : `los siguientes ${O.length} reportes`} del alumno(a): ${O.map(o => `el ${fechaLarga(fISO(o.fecha))}, por ${(o.tipos || []).join(', ').toLowerCase() || 'conducta'}${o.hechos ? ` (${o.hechos.replace(/\.?\s*$/, '')})` : ''}`).join('; ')}.` : ''; };
const asuntoMinuta = i => asuntoBase(i).replace(/\.?\s*$/, '.') + otrosMinutaTxt(i);
const tiposMinuta = i => [...new Set([...(esConf(i) ? [] : i.tipos || []), ...(i.cita?.minuta?.otros || []).flatMap(o => o.tipos || [])])];
const imprimirMinuta = async i => { if (i.cita?.minuta?.firmas && !contA.mapa) { try { await cargarContactos(); } catch (e) { console.warn(e); } } imprimir(htmlMinuta(i)); };
// Word editable: .docx real armado aquí mismo (JSZip), para que abra en Word, WPS y el celular.
async function descargarMinutaWord(i) {
  const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;
  const mi = i.cita.minuta, g = grpInc(i), f = estado.config || {};
  const dir = conTitulo(f.director || 'Aurelio May Euan'), sub = conTitulo(f.subdirector || 'Jesús Rodríguez García');
  const fam = mi.familia, famC = /^(sr|sra|srita|c)\.?\s/i.test(fam) ? fam : `C. ${fam}`, famRol = /\(.+\)/.test(fam) ? famC : `${famC}, padre, madre y/o Tutor`;
  const alumno = iniciales(nomInc(i)), gradoTxt = ['', 'Primer', 'Segundo', 'Tercer'][+g[0]] || g[0], grupo = g.slice(1);
  const d = fISO(mi.fecha), fechaTxt = `${String(d.getDate()).padStart(2, '0')} de ${fechaLarga(d).replace(/^\d+ de /, '')}`;
  const tiposM = tiposMinuta(i), motivo = tiposM.length ? `la situación de ${tiposM.join(', ').toLowerCase()}` : 'la conducta';
  const x = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // r: [texto, negrita] · P: párrafo con alineación, tamaño (medios puntos), espacio después y sangría
  const r = (t, b, sz) => `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${b ? '<w:b/>' : ''}${sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : ''}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
  const P = (runs, { al = 'both', sz, after = 120, ind, hang } = {}) => `<w:p><w:pPr><w:spacing w:after="${after}" w:line="276" w:lineRule="auto"/>${ind ? `<w:ind w:left="${ind}"${hang ? ` w:hanging="${hang}"` : ''}/>` : ''}<w:jc w:val="${al}"/></w:pPr>${runs.map(z => typeof z === 'string' ? r(z, false, sz) : r(z[0], z[1], sz)).join('')}</w:p>`;
  const B = t => [t, true];
  const vineta = (lab, t) => P(['•\t', B(lab + ': '), t], { ind: 360, hang: 360, after: 100 });
  const celda = (w, cont, al = 'center') => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${cont}</w:tc>`;
  const sinBordes = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
  const tabla = (filas, anchos, extra = '') => `<w:tbl><w:tblPr><w:tblW w:w="${anchos.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${sinBordes}<w:tblLayout w:type="fixed"/>${extra}</w:tblPr><w:tblGrid>${anchos.map(a => `<w:gridCol w:w="${a}"/>`).join('')}</w:tblGrid>${filas.map(c => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${c}</w:tr>`).join('')}</w:tbl>`;
  // Membrete: escudo, datos de la escuela y folio
  const img = `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="764540" cy="889000"/><wp:docPr id="1" name="Escudo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="escudo.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="764540" cy="889000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const centro = [P(['SECRETARÍA DE EDUCACIÓN DEL ESTADO DE CAMPECHE'], { al: 'center', sz: 16, after: 0 }), P([B('ESCUELA SECUNDARIA TÉCNICA N.° 17')], { al: 'center', sz: 28, after: 0 }),
    P(['Turno Vespertino · C.C.T. 04DST0017E · Zona Escolar 05'], { al: 'center', sz: 18, after: 0 }),
    P([`${f.domicilio || DOMICILIO_EST17}, San Francisco de Campeche, Campeche${f.telEscuela ? ` · Tel. ${f.telEscuela}` : ''}`], { al: 'center', sz: 15, after: 0 })].join('');
  const derecha = [P(['Ciclo escolar'], { al: 'right', sz: 15, after: 0 }), P([B(CICLO)], { al: 'right', sz: 15, after: 0 })].join('');
  const membrete = tabla([celda(1400, img, 'left') + celda(6700, centro) + celda(1838, derecha)], [1400, 6700, 1838]) + `<w:p><w:pPr><w:pBdr><w:bottom w:val="double" w:sz="6" w:space="1" w:color="1D2A44"/></w:pBdr><w:spacing w:after="200"/></w:pPr></w:p>`;
  const tit = t => P([B(t)], { al: 'center', after: 120 });
  // Firmas hechas con el dedo: van como imagen sobre la línea de firma.
  if (mi.firmas && !contA.mapa) { try { await cargarContactos(); } catch (e) { console.warn(e); } }
  const imgsF = [], fp = k => pngFirma(i.curp, mi.firmas?.[k]);
  const imgFirma = png => { const n = imgsF.push(png); return `<w:p><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1371600" cy="495300"/><wp:docPr id="${10 + n}" name="Firma ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${10 + n}" name="firma${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdF${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1371600" cy="495300"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`; };
  const firma = (nom, cargo, png = '') => celda(4969, [P([''], { al: 'center', after: 0 }), png ? imgFirma(png) : P([''], { al: 'center', after: 0 }) + P([''], { al: 'center', after: 0 }), P(['_______________________________'], { al: 'center', after: 0 }), P([B(nom)], { al: 'center', sz: 19, after: 0 }), P([cargo], { al: 'center', sz: 19, after: 0 })].join(''));
  const otros = [mi.alumno ? firma(alumno, 'Alumno(a)', fp('alu')) : '', i.reporta && !/subdirec/i.test(i.cargoReporta || '') && !/direc/i.test(i.reporta) ? firma(i.reporta, i.cargoReporta || 'Quien reportó') : ''].filter(Boolean);
  const vacia = celda(4969, P(['']));
  const filasF = [firma(dir, 'Director de la Escuela') + firma(sub, 'Subdirector de la Escuela', fp('sub')), firma(famC, 'Padre, madre y/o Tutor', fp('fam')) + (otros[0] || vacia), ...(otros[1] ? [otros[1] + vacia] : [])];
  const cuerpo = [membrete, tit('MINUTA DE ACUERDOS'),
    P(['En la Ciudad de San Francisco de Campeche, Campeche; siendo las ', B(`${mi.hora || '____'} horas`), ', del día de hoy ', B(fechaTxt), ', estando reunidos en el domicilio que ocupa la Escuela ', B('Secundaria Técnica N.° 17'), ' Turno ', B('Vespertino'), ', ubicado en ', B(f.domicilio || DOMICILIO_EST17), ' de esta ciudad, por parte de la escuela ', B(mi.presentes), ', se hace constar que comparece ante nosotros el(la) ', B(famRol), mi.alumno ? ', acompañado(a) del alumno(a)' : '', '. Que el motivo de celebrar la presente Minuta de Acuerdos es relativo a ', B(motivo), i.cita.motivo ? `, con el propósito de ${i.cita.motivo.charAt(0).toLowerCase() + i.cita.motivo.slice(1)}` : '', ', del alumno(a) ', B(alumno), ' del ', B(gradoTxt), ' grado, grupo ', B(grupo), ' de este Centro Educativo. Acto seguido se procede a desahogar la reunión en los términos siguientes:']),
    `<w:p><w:pPr><w:pBdr><w:bottom w:val="dashed" w:sz="6" w:space="1" w:color="000000"/></w:pBdr><w:spacing w:after="200"/></w:pPr></w:p>`,
    tit('ASUNTO A TRATAR:'),
    P(['El alumno(a) ', B(alumno), ' del ', B(gradoTxt), ' grado, grupo ', B(grupo), ': ', asuntoMinuta(i).replace(/\.?\s*$/, '.'), ' La institución, en estricto cumplimiento del ', B('Interés Superior de la Niñez'), ', establece los presentes acuerdos de corresponsabilidad con la familia.'], { after: 200 }),
    tit('PUNTOS DE ACUERDO:'),
    P(['La presente Minuta tiene la finalidad de hacer del conocimiento del(la) ', B(famRol), ' del alumno(a) ', B(alumno), ' la situación expuesta y las acciones que la escuela implementará a favor del alumno(a). Por último, las partes MANIFIESTAN que se encuentran enteradas y asumen los siguientes compromisos:']),
    ...(mi.acAlumno || []).map(t => vineta('Compromiso del alumno(a)', t.replace(/\.?$/, '.'))),
    ...(mi.acFamilia || []).map(t => vineta('Compromiso del padre, madre y/o Tutor', t.replace(/\.?$/, '.'))),
    ...(mi.acEscuela || []).map(t => vineta('Compromiso de la institución', t.replace(/\.?$/, '.'))),
    ...(mi.revision ? [vineta('Seguimiento', `los presentes acuerdos se revisarán el día ${fechaLarga(fISO(mi.revision))}.`)] : []),
    P(['Los presentes acuerdos se sustentan en:'], { after: 100 }),
    vineta('Ley de los Derechos de Niñas, Niños y Adolescentes del Estado de Campeche', 'garantizando su derecho a un entorno escolar seguro y a una vida libre de violencia.'),
    vineta('Marco Local de Convivencia Escolar de Campeche', 'estableciendo medidas formativas y preventivas para la sana convivencia.'),
    vineta('Nueva Escuela Mexicana (NEM)', 'enfocada en el bienestar socioemocional y la corresponsabilidad de la familia como pilar del aprendizaje.'),
    P([''], { after: 120 }), tit('FIRMAN DE CONFORMIDAD MINUTA DE ACUERDOS').replace('<w:pPr>', '<w:pPr><w:keepNext/>'), tabla(filasF, [4969, 4969]), ...(notaFirmas(i) ? [P([notaFirmas(i)], { al: 'center', sz: 16, after: 0 })] : [])].join('');
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${cuerpo}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/escudo.jpg"/>${imgsF.map((_, n) => `<Relationship Id="rIdF${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/firma${n + 1}.png"/>`).join('')}<Relationship Id="rIdSt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  z.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="es-MX"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>');
  z.file('word/document.xml', docXml);
  z.file('word/media/escudo.jpg', await (await fetch('logo-escuela.jpg')).arrayBuffer());
  imgsF.forEach((png, n) => z.file(`word/media/firma${n + 1}.png`, png.split(',')[1], { base64: true }));
  const blob = await z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `Minuta de acuerdos ${alumno} ${g[0]}${g.slice(1)} ${mi.fecha}.docx`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
}
async function opcionesMinuta(i, alVolver) {
  if (!contA.mapa) { try { await cargarContactos(); } catch { contA.mapa = {}; } }
  const cont = i.curp ? contA.mapa[i.curp] : null;
  abrirModal('Minuta de acuerdos', `<p>✅ Quedó guardada en el expediente de <b>${esc(titulo(nomInc(i)))}</b>.</p>
    <div class="fila-btn"><button type="button" class="btn oro" id="mi-imp">🖨️ Imprimir para firmar</button><button type="button" class="btn linea" id="mi-doc">📄 Descargar en Word</button></div>
    <p style="margin:.6rem 0 .2rem">Mandarle su copia a la familia:</p>
    <pre style="white-space:pre-wrap;background:#fff;border:1px solid var(--linea);border-radius:10px;padding:.7rem;font:inherit;font-size:.88rem;max-height:14rem;overflow:auto">${esc(textoMinuta(i))}</pre>
    <div class="fila-btn">${btnPrincipal('mi-env', cont, 'la minuta')}</div>${btnsCanal(cont)}`);
  $('#mi-imp').addEventListener('click', () => imprimirMinuta(i));
  $('#mi-doc').addEventListener('click', async e => { e.target.disabled = true; try { await descargarMinutaWord(i); aviso('Minuta descargada en Word: ábrela para hacer cambios.'); } catch (er) { console.error(er); aviso('No se pudo armar el Word. Revisa tu conexión e inténtalo de nuevo.', true); } e.target.disabled = false; });
  document.querySelectorAll('#modal-cuerpo [data-canal]').forEach(b => b.addEventListener('click', async () => {
    const canal = b.dataset.canal, txt = textoMinuta(i); await enviarCanal(canal, cont, txt);
    try { await registrarMsg(i.curp, { tipo: 'minuta', canal, txt, inc: [i.id], alumno: titulo(nomInc(i)), g: grpInc(i), resumen: 'Minuta de acuerdos' }); } catch (e) { console.warn(e); }
    aviso(avisoCanal(canal, 'Minuta'));
  }));
}
function formCita(i, alVolver, resultado) {
  const c = i.cita || {}, g = grpInc(i);
  abrirModal(resultado ? 'Resultado de la cita' : c.porConfirmar ? 'Confirmar la cita' : 'Citar a la familia', `<p><b>${esc(nomInc(i))}</b> · ${esc(g.replace(/^(\d)/, '$1.° '))}</p>
    ${resultado ? `<p>Cita del ${fCorta(c.fecha)}, ${hora12(c.hora)}, con ${esc(c.con || '—')}.</p>
      <div class="campo"><label for="fr-r">¿Cómo fue?</label><select id="fr-r"><option value="asistio">Asistió</option><option value="noasistio">No asistió</option><option value="reprogramada">Se reprogramó</option></select></div>
      <div id="fr-acw"><p style="margin:.4rem 0 .2rem"><b>📝 Minuta de acuerdos</b> <small>(escribe un acuerdo por renglón)</small></p>
        <div class="campo"><label for="fr-fam">Familiar que asistió</label><input id="fr-fam" placeholder="Por ejemplo: Sra. Wendy Dzib Colli (mamá)" value="${esc(c.minuta?.familia || '')}"></div>
        <div class="campo"><label for="fr-pres">Por la escuela estuvieron</label><input id="fr-pres" value="${esc(c.minuta?.presentes || c.con || 'Subdirección')}"></div>
        <label class="check"><input type="checkbox" id="fr-alu" ${c.minuta?.alumno === false ? '' : 'checked'}> El alumno estuvo presente</label>
        <div class="campo"><label for="fr-as">Asunto a tratar (lo que pasó)</label><textarea id="fr-as" rows="3">${esc(c.minuta?.asunto ?? (esConf(i) ? '' : sinOtrosAlumnos(i.hechos, i.curp)))}</textarea><p class="ayuda">Por ley no se nombra a otros alumnos: escribe «un compañero» o «varios alumnos». En la minuta el alumno aparece solo con sus iniciales.</p></div>
        ${(() => { const O = otrosRepMinuta(i); if (!O.length) return ''; const sel = c.minuta?.otros ? new Set(c.minuta.otros.map(o => o.id)) : null;
          return `<div class="campo"><label>Otros reportes del alumno que se tratan en esta reunión</label>
          <label class="check"><input type="checkbox" id="fr-otodos" ${!sel || O.every(x => sel.has(x.id)) ? 'checked' : ''}> <b>Incluir todos los reportes (${O.length})</b></label>
          <div id="fr-olist" style="margin-left:1.2rem">${O.map(x => `<label class="check"><input type="checkbox" data-fro="${x.id}" ${!sel || sel.has(x.id) ? 'checked' : ''}> ${fCorta(x.fecha)} · ${esc(esConf(x) ? 'Confidencial' : (x.tipos || []).join(', ') || 'Reporte')}${x.reporta ? ` <small>(${esc(x.reporta)})</small>` : ''}</label>`).join('')}</div>
          <p class="ayuda">Los que marques salen en la minuta, en «Asunto a tratar», con su fecha y lo que pasó (sin nombres de otros alumnos).</p></div>`; })()}
        <div class="campo"><label for="fr-a1">Se compromete el alumno a…</label><textarea id="fr-a1" rows="2" placeholder="Por ejemplo: no traer objetos que no se piden en la escuela.">${esc((c.minuta?.acAlumno || []).join('\n'))}</textarea></div>
        <div class="campo"><label for="fr-a2">Se compromete la familia a…</label><textarea id="fr-a2" rows="2" placeholder="Por ejemplo: revisar la mochila antes de salir de casa.">${esc((c.minuta?.acFamilia || []).join('\n'))}</textarea></div>
        <div class="campo"><label for="fr-a3">Se compromete la escuela a…</label><textarea id="fr-a3" rows="2" placeholder="Por ejemplo: informar a la familia de cualquier situación nueva.">${esc((c.minuta?.acEscuela || []).join('\n'))}</textarea></div>
        <div class="campo"><label for="fr-rev">Fecha para revisar si se cumplió (opcional)</label><input id="fr-rev" type="date" value="${c.minuta?.revision || ''}"></div>
        <p style="margin:.7rem 0 .2rem"><b>✍️ Firmas en tu celular</b> <small>(opcionales: si firman aquí, salen en la minuta impresa y en el Word)</small></p>
        ${c.minuta?.firmas && Object.keys(c.minuta.firmas).length ? `<p class="ayuda">Esta minuta ya tiene firma de: ${esc(Object.values(c.minuta.firmas).map(f => f.quien).join(', '))}. Si vuelven a firmar abajo, se reemplaza; si no, se queda la que tiene.</p>` : ''}
        ${padFirma('fr-ff', 'Firma del familiar')}
        <div id="fr-faw">${padFirma('fr-fa', 'Firma del alumno')}</div>
        <div id="fr-fsw">${miFirma.get() ? `<label class="check"><input type="checkbox" id="fr-mf" checked> Poner mi firma (Subdirección) <img src="${miFirma.get()}" alt="Tu firma guardada" style="height:2.4rem;vertical-align:middle;background:#fff;border-radius:6px"></label> <button type="button" class="btn-texto" id="fr-mf-camb" style="color:var(--corteza)">cambiar mi firma</button>` : padFirma('fr-fs', 'Tu firma (Subdirección)', 'Se guarda en este celular: en las siguientes minutas solo palomeas «Poner mi firma».')}</div></div>` : ''}
    <div id="fr-nueva" ${resultado ? 'hidden' : ''}><div class="rp-nums"><div class="campo"><label for="fr-f">${resultado ? 'Nuevo día' : 'Día'}</label><input id="fr-f" type="date" value="${resultado ? '' : c.fecha || hoyISO()}"></div><div class="campo"><label for="fr-h">Hora</label><input id="fr-h" type="time" value="${c.hora || ''}"></div></div>
      ${resultado ? '' : `<div class="campo"><label for="fr-con">Le atiende</label><input id="fr-con" value="${esc(c.con || 'Subdirección')}"></div><div class="campo"><label for="fr-m">Motivo</label><input id="fr-m" value="${esc(c.motivo || '')}" placeholder="Por ejemplo: platicar sobre su conducta y acordar apoyos"></div>`}</div>
    <p id="fr-err" class="error" role="alert"></p><div class="fila-btn"><button type="button" class="btn oro" id="fr-ok">Guardar</button></div>`);
  if (resultado) $('#fr-r').addEventListener('change', e => { $('#fr-acw').hidden = e.target.value !== 'asistio'; $('#fr-nueva').hidden = e.target.value === 'asistio'; });
  if (resultado) { activarFirmas($('#modal-cuerpo'));
    $('#fr-otodos')?.addEventListener('change', e => document.querySelectorAll('[data-fro]').forEach(x => { x.checked = e.target.checked; }));
    document.querySelectorAll('[data-fro]').forEach(x => x.addEventListener('change', () => { $('#fr-otodos').checked = [...document.querySelectorAll('[data-fro]')].every(y => y.checked); }));
    const verAlu = () => { $('#fr-faw').hidden = !$('#fr-alu').checked; }; verAlu(); $('#fr-alu').addEventListener('change', verAlu);
    $('#fr-mf-camb')?.addEventListener('click', () => { $('#fr-fsw').innerHTML = padFirma('fr-fs', 'Tu firma (Subdirección)', 'Se guarda en este celular para las siguientes minutas.'); activarFirmas($('#fr-fsw')); }); }
  $('#fr-ok').addEventListener('click', async ev => {
    const err = $('#fr-err'); let cita, extra = {}, firmasPend = [];
    if (!resultado) {
      if (!$('#fr-f').value || !$('#fr-h').value) { err.textContent = 'Pon el día y la hora.'; return; }
      cita = { fecha: $('#fr-f').value, hora: $('#fr-h').value, con: $('#fr-con').value.trim(), motivo: $('#fr-m').value.trim(), enviado: '', resultado: '', acuerdos: '', hist: c.hist || [], porConfirmar: false };
      if (estInc(i) === 'pendiente') extra.estado = 'seguimiento';
    } else {
      const r = $('#fr-r').value, hist = [...(c.hist || [])];
      if (r === 'asistio') {
        const ren = id => $(id).value.split('\n').map(x => x.trim().replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);
        const mi = { fecha: hoyISO(), hora: new Date().toTimeString().slice(0, 5), familia: $('#fr-fam').value.trim(), asunto: $('#fr-as').value.trim(), presentes: $('#fr-pres').value.trim(), alumno: $('#fr-alu').checked,
          acAlumno: ren('#fr-a1'), acFamilia: ren('#fr-a2'), acEscuela: ren('#fr-a3'), revision: $('#fr-rev').value || '' };
        if (!mi.acAlumno.length && !mi.acFamilia.length && !mi.acEscuela.length) { err.textContent = 'Escribe al menos un acuerdo.'; return; }
        if (!mi.familia) { err.textContent = 'Escribe quién de la familia asistió.'; return; }
        const elegidos = new Set([...document.querySelectorAll('[data-fro]:checked')].map(x => x.dataset.fro));
        mi.otros = otrosRepMinuta(i).filter(x => elegidos.has(x.id)).map(x => ({ id: x.id, fecha: x.fecha || '', tipos: esConf(x) ? [] : (x.tipos || []), hechos: esConf(x) ? 'asunto confidencial' : sinOtrosAlumnos(x.hechos || '', x.curp).slice(0, 300) }));
        const fF = leerFirma('fr-ff'), fA = mi.alumno ? leerFirma('fr-fa') : '', fSn = leerFirma('fr-fs'), fS = fSn || ($('#fr-mf')?.checked ? miFirma.get() : '');
        if (fSn) miFirma.set(fSn);
        mi.firmas = { ...(c.minuta?.firmas || {}) }; if (!mi.alumno) delete mi.firmas.alu; if ($('#fr-mf') && !$('#fr-mf').checked && !fSn) delete mi.firmas.sub;
        firmasPend = [fF && ['fam', fF, mi.familia, 'Padre, madre y/o tutor'], fA && ['alu', fA, iniciales(nomInc(i)), 'Alumno(a)'], fS && ['sub', fS, estado.config?.subdirector || 'Subdirección', 'Subdirector']].filter(Boolean);
        const ac = acuerdosTxt(mi);
        cita = { ...c, resultado: 'asistio', acuerdos: ac, minuta: mi, hist: [...hist, { fecha: hoyISO(), resultado: 'asistio', acuerdos: ac, cita: c.fecha }] }; }
      else { const nf = $('#fr-f').value; if (r === 'reprogramada' && !nf) { err.textContent = 'Pon el nuevo día.'; return; }
        hist.push({ fecha: hoyISO(), resultado: r, cita: c.fecha });
        cita = nf ? { ...c, fecha: nf, hora: $('#fr-h').value || c.hora, resultado: '', enviado: '', acuerdos: '', hist } : { ...c, resultado: r, hist }; }
    }
    ev.target.disabled = true;
    try {
      if (firmasPend.length) { const refs = await guardarFirmas(i.curp, firmasPend.map(([, png, quien, rol]) => ({ png, quien, rol })), i.id); firmasPend.forEach(([k], n) => { cita.minuta.firmas[k] = refs[n]; }); }
      await updateDoc(refInc(i), { cita, ...extra }); bitacora(resultado ? 'resultado de cita' : 'cita con la familia', nomInc(i)); cerrarModal(); await trasGuardarInc(alVolver);
      if (cita.minuta && cita.resultado === 'asistio') { i.cita = cita; opcionesMinuta(i, alVolver); }
      else aviso(resultado ? 'Resultado guardado. Si ya quedó resuelto, márcalo como atendido en «Seguimiento».' : 'Cita guardada. Ahora envía el citatorio.'); }
    catch (e) { cerrarModal(); errorInc(e); }
  });
}
// Asignaturas que aparecen en «Maestros por grupo», para dar de alta a un maestro nuevo.
const MATS_PLANT = plant => [...new Set(Object.values(plant || {}).flat().map(m => m.materia).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
// Links personales: uno por maestro (de la plantilla de maestros por grupo).
async function linksMaestros() {
  abrirModal('Links del personal', '<p class="cargando">Cargando…</p>');
  let plant, links = [];
  try { await cargarTelPersonal(); plant = await cargarPlantilla(); const s = await getDocs(collection(db, 'buzon')); links = s.docs.map(d => ({ id: d.id, ...d.data() })); }
  catch (e) { console.error(e); $('#modal-cuerpo').innerHTML = `<p>Falta un permiso en las reglas de Firebase para los links de los maestros. Pega este bloque arriba de <b>// Todo lo demás, cerrado.</b> y publica:</p>
    <pre style="white-space:pre-wrap;background:#fff;border:1px solid var(--linea);border-radius:10px;padding:.7rem;font-size:.8rem">${esc(REGLA_BUZON)}</pre><div class="fila-btn"><button type="button" class="btn oro" id="lk-copiar">Copiar el bloque</button></div>`;
    $('#lk-copiar').addEventListener('click', async () => { try { await navigator.clipboard.writeText(REGLA_BUZON); aviso('Bloque copiado.'); } catch { prompt('Copia el bloque:', REGLA_BUZON); } }); return; }
  const roster = {}, cargo = {}; Object.entries(plant || {}).forEach(([g, ms]) => (ms || []).forEach(m => { const n = (m.docente || '').trim(); if (!n || /sin docente/i.test(n)) return; (roster[n] ||= new Set()).add(m.materia); cargo[n] = 'Docente'; }));
  links.filter(l => l.activo && l.cargo && l.cargo !== 'Docente').forEach(l => { roster[l.maestro] ||= new Set(); cargo[l.maestro] = l.cargo; });
  const extra = []; // personas agregadas en esta sesión que todavía no tienen link
  let nombres = Object.keys(roster).sort((a, b) => (cargo[a] === 'Docente') - (cargo[b] === 'Docente') || a.localeCompare(b, 'es'));
  incA.personal = Object.keys(roster);
  const activos = new Map(links.filter(l => l.activo).map(l => [l.maestro, l]));
  const snap = () => estado.alumnos.filter(a => a.estado === 'activo').sort((a, b) => `${a.grado}${a.grupo}`.localeCompare(`${b.grado}${b.grupo}`) || ordenAlumno(a, b)).map(a => ({ c: a.curp, n: nombreCompleto(a), g: `${a.grado}${a.grupo}` }));
  const url = t => new URL('reportar.html?t=' + t, location.href).href;
  const msj = (n, t) => cargo[n] && cargo[n] !== 'Docente' ? `${n}: este es su link personal para reportar incidencias de los alumnos (receso, entrada, salida, pasillos…). El reporte llega al momento a la Subdirección y puede ver cómo se atiende. Es solo para usted, no lo comparta:\n${url(t)}` : `Maestro(a) ${n}: este es su link personal para reportar incidencias de los alumnos. Desde ahí también puede agendar la cita con el papá y ver cómo se atiende cada reporte. Es solo para usted, no lo comparta:\n${url(t)}`;
  const pintar = () => {
    $('#modal-cuerpo').innerHTML = `<p class="ayuda">Cada maestro tiene su propio link: sus reportes llegan con su nombre. Mándaselo una vez por WhatsApp. Si alguien pierde el suyo o deja la escuela, desactívalo y genera otro.</p>
      <div class="fila-btn"><button type="button" class="btn oro" id="lk-todos">Generar los links que faltan (${nombres.filter(n => !activos.has(n)).length})</button><button type="button" class="btn linea" id="lk-act">Actualizar la lista de alumnos en los links</button></div>
      <p class="ayuda">Usa «Actualizar la lista de alumnos» cuando des de alta o de baja a un alumno.</p>
      <div class="rep-fila" style="display:block;background:#F6EEDC"><b>Agregar otra persona</b> <small class="ayuda">(maestro nuevo, prefectura, trabajo social, administrativos, intendencia, Dirección…)</small>
        <div class="rp-nums"><div class="campo"><label for="lk-nom">Nombre completo</label><input id="lk-nom" placeholder="Por ejemplo: Verónica Pérez"></div><div class="campo"><label for="lk-car">Cargo</label><select id="lk-car">${CARGOS_PERS.map(c => `<option ${c === 'Docente' ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>
        <div id="lk-doc"><div class="campo"><label for="lk-mat">Asignatura que da</label><select id="lk-mat">${MATS_PLANT(plant).map(m => `<option>${esc(m)}</option>`).join('')}</select></div>
          <p class="ayuda" style="margin:.2rem 0">¿En qué grupos? Queda como su maestro(a) de esa asignatura; si el grupo ya tenía a alguien, lo reemplaza solo en los grupos que marques.</p>
          <div class="fila-btn" style="margin:.1rem 0 .4rem">${Object.keys(plant || {}).sort().map(g => { return `<label class="check" style="margin-right:.6rem"><input type="checkbox" data-lk-g="${g}"> ${g[0]}.° ${esc(g.slice(1))}</label>`; }).join('')}</div>
          <p class="ayuda" id="lk-ahora" style="margin:0 0 .3rem"></p></div>
        <div class="fila-btn" style="margin:0"><button type="button" class="btn oro chico" id="lk-add">Agregar y generar su link</button></div></div>
      ${nombres.map(n => { const l = activos.get(n); return `<div class="rep-fila" style="display:block"><b>${esc(n)}</b> <small class="ayuda">· ${cargo[n] === 'Docente' ? esc([...roster[n]].join(', ')) : esc(cargo[n])}</small>
        <div class="fila-btn" style="margin-top:.3rem">${l ? `<a class="btn oro chico" href="${soloDig(telDe(n)).length === 10 ? waTel(telDe(n), msj(n, l.id)) : 'https://wa.me/?text=' + encodeURIComponent(msj(n, l.id))}" target="_blank" rel="noopener">Enviar por WhatsApp${soloDig(telDe(n)).length === 10 ? '' : ' (escoger contacto)'}</a><button type="button" class="btn linea chico" data-lk-cp="${l.id}">Copiar link</button><button type="button" class="btn linea chico" data-lk-off="${l.id}">Desactivar</button>` : `<button type="button" class="btn linea chico" data-lk-new="${esc(n)}">Generar link</button>`}</div></div>`; }).join('') || '<p>No hay maestros en la plantilla. Revisa «Maestros por grupo» en la pestaña de Reportes.</p>'}`;
    const crear = async lista => { const lote = writeBatch(db), al = snap(); lista.forEach(n => { const t = nuevoToken(), d = { maestro: n, cargo: cargo[n] || 'Docente', materias: [...(roster[n] || [])], activo: true, alumnos: al, creadoISO: new Date().toISOString() }; lote.set(doc(db, 'buzon', t), d); activos.set(n, { id: t, ...d }); }); await lote.commit(); bitacora('links de maestros generados', `${lista.length}`); };
    // Maestro nuevo: se agrega a «Maestros por grupo» en la asignatura y grupos que se marquen, y se le genera su link.
    const verDoc = () => { $('#lk-doc').hidden = $('#lk-car').value !== 'Docente'; ahora(); };
    const ahora = () => { const mat = $('#lk-mat').value, gs = [...document.querySelectorAll('[data-lk-g]:checked')].map(c => c.dataset.lkG);
      const prev = gs.map(g => [g, ((plant[g] || []).find(m => m.materia === mat) || {}).docente]).filter(([, d]) => d && !/sin docente/i.test(d));
      $('#lk-ahora').innerHTML = prev.length ? `Reemplaza a: ${prev.map(([g, d]) => `${esc(d)} (${g[0]}.° ${esc(g.slice(1))})`).join(', ')}.` : ''; };
    $('#lk-car').addEventListener('change', verDoc); $('#lk-mat').addEventListener('change', ahora); document.querySelectorAll('[data-lk-g]').forEach(c => c.addEventListener('change', ahora)); verDoc();
    $('#lk-add').addEventListener('click', async e => { const n = $('#lk-nom').value.replace(/\s+/g, ' ').trim(); if (n.length < 3) { aviso('Escribe el nombre.', true); return; }
      if (activos.has(n)) { aviso('Esa persona ya tiene link.', true); return; }
      const car = $('#lk-car').value, mat = $('#lk-mat').value, gs = [...document.querySelectorAll('[data-lk-g]:checked')].map(c => c.dataset.lkG);
      if (car === 'Docente' && !gs.length) { aviso('Marca al menos un grupo donde da clase.', true); return; }
      e.target.disabled = true;
      if (car === 'Docente') {
        const copia = JSON.parse(JSON.stringify(plant || {}));
        gs.forEach(g => { const L = copia[g] ||= [], k = L.findIndex(m => m.materia === mat); if (k >= 0) L[k] = { ...L[k], docente: n }; else L.push({ materia: mat, docente: n }); });
        if (await guardarPlantilla(copia) === -1) { e.target.disabled = false; return; }
        plant = copia;
      }
      roster[n] = new Set(car === 'Docente' ? [mat] : []); cargo[n] = car; nombres = [n, ...Object.keys(roster).filter(x => x !== n).sort((a, b) => (cargo[a] === 'Docente') - (cargo[b] === 'Docente') || a.localeCompare(b, 'es'))];
      try { await crear([n]); aviso(car === 'Docente' ? `Listo: ${n} quedó en «Maestros por grupo» y ya tiene su link. Envíaselo.` : 'Link generado. Ahora envíaselo.'); pintar(); } catch (x) { console.error(x); aviso('No se pudo generar.', true); e.target.disabled = false; } });
    $('#lk-todos').addEventListener('click', async e => { const f = nombres.filter(n => !activos.has(n)); if (!f.length) return; e.target.disabled = true; try { await crear(f); aviso(`${f.length} links generados.`); pintar(); } catch (x) { console.error(x); aviso('No se pudieron generar. Revisa las reglas.', true); e.target.disabled = false; } });
    $('#lk-act').addEventListener('click', async e => { e.target.disabled = true; try { const lote = writeBatch(db), al = snap(); activos.forEach(l => lote.update(doc(db, 'buzon', l.id), { alumnos: al })); await lote.commit(); aviso('Listas actualizadas.'); } catch (x) { console.error(x); aviso('No se pudo actualizar.', true); } e.target.disabled = false; });
    document.querySelectorAll('[data-lk-new]').forEach(b => b.addEventListener('click', async () => { try { await crear([b.dataset.lkNew]); pintar(); } catch (x) { console.error(x); aviso('No se pudo generar.', true); } }));
    document.querySelectorAll('[data-lk-cp]').forEach(b => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(url(b.dataset.lkCp)); aviso('Link copiado.'); } catch { prompt('Copia el link:', url(b.dataset.lkCp)); } }));
    document.querySelectorAll('[data-lk-off]').forEach(b => b.addEventListener('click', async () => { if (!confirm('¿Desactivar este link? El maestro ya no podrá usarlo; sus reportes anteriores se conservan.')) return;
      try { await updateDoc(doc(db, 'buzon', b.dataset.lkOff), { activo: false }); [...activos].forEach(([n, l]) => { if (l.id === b.dataset.lkOff) activos.delete(n); }); pintar(); } catch (x) { console.error(x); aviso('No se pudo desactivar.', true); } }));
  };
  pintar();
}
