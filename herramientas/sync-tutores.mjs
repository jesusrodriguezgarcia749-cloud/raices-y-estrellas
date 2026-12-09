/* Actualización automática (GitHub Actions, cada hora): hace lo mismo que el panel directivo cuando está abierto,
   para que no dependa de que alguien lo abra:
   1) pasa al reporte lo que tutores y maestros registran en su link («Registrar lo que hice», «Enterado»);
   2) copia los reportes de cada grupo al link de su tutor;
   3) publica el resumen semanal de tareas y material en el link de cada tutor.
   Usa EXACTAMENTE las mismas funciones de app.js (se leen del archivo), para que el resultado sea idéntico. */
import fs from 'node:fs';
import vm from 'node:vm';
import * as acorn from 'acorn';
const admin = process.env.SYNC_PRUEBA ? null : (await import('firebase-admin')).default;

let F;
if (process.env.SYNC_PRUEBA) F = (await import(process.env.SYNC_PRUEBA)).default;   // solo para pruebas locales
else {
  const cred = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!cred) { console.log('Falta el secreto FIREBASE_SERVICE_ACCOUNT: no se hace nada.'); process.exit(0); }
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(cred)) });
  F = admin.firestore();
}

// Mismas funciones de Firestore que usa la página, pero con la cuenta de servicio.
const ref = p => ({ path: p, id: p.split('/').pop() });
const envolver = d => ({ id: d.id, ref: ref(d.ref.path), exists: () => d.exists, data: () => d.data() });
const shim = {
  db: {},
  collection: (_db, ...s) => ({ ...ref(s.join('/')), tipo: 'col' }),
  doc: (_db, ...s) => ({ ...ref(s.join('/')), tipo: 'doc' }),
  collectionGroup: (_db, id) => ({ tipo: 'grupo', id }),
  getDocs: async r => { const q = r.tipo === 'grupo' ? F.collectionGroup(r.id) : F.collection(r.path); const s = await q.get(); return { docs: s.docs.map(envolver), size: s.size }; },
  getDoc: async r => envolver(await F.doc(r.path).get()),
  setDoc: (r, d) => F.doc(r.path).set(d),
  updateDoc: (r, d) => F.doc(r.path).update(d),
  deleteDoc: r => F.doc(r.path).delete(),
  addDoc: async (r, d) => ref((await F.collection(r.path).add(d)).path),
};

// Toma de app.js solo las declaraciones que hacen falta, tal cual.
const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' });
const decl = {};
for (const n of ast.body) {
  if (n.type === 'FunctionDeclaration') decl[n.id.name] = src.slice(n.start, n.end);
  else if (n.type === 'VariableDeclaration') for (const d of n.declarations) if (d.id.type === 'Identifier') decl[d.id.name] = src.slice(n.start, n.end);
}
const NOMBRES = ['MESES', 'fISO', 'fechaLarga', 'fCorta', 'fTab', 'fLoc', 'sumarDias', 'hoyISO', 'normal', 'nombreCompleto', 'MINUS', 'titulo', 'TUTORES',
  'alInc', 'nomInc', 'grpInc', 'esConf', 'ESTADOS_INC', 'estInc', 'segBase', 'RES_CITA', 'hora12', 'citaAnots', 'anotInc', 'refInc', 'hashTxt', 'linkTutor',
  'espejoInc', 'gNomInc', 'soloDig', 'telOk', 'nuevoToken', 'FALTAS_TX', 'DIAS_SEMX', 'diaTx', 'semanaCumpl', 'cumplSemana', 'resumenesSemana', 'rangoSemC',
  'textoSemanal', 'publicarSemanal', 'cargarContactos', 'cargarIncidencias', 'tutA', 'syncTutores', 'LISTA_GRUPOS'];
const faltan = NOMBRES.filter(n => !decl[n]); if (faltan.length) throw new Error('No se encontraron en app.js: ' + faltan.join(', '));
const vistos = new Set(), codigo = NOMBRES.map(n => decl[n]).filter(t => !vistos.has(t) && vistos.add(t)).join('\n');
const datos = fs.readFileSync(new URL('../datos-lecturas.js', import.meta.url), 'utf8');
const GRUPOS = JSON.parse(datos.match(/const GRUPOS = (\{[^\n;]*\});/)[1]);

const estado = { alumnos: [], config: {}, pestana: '' };
const ctx = vm.createContext({ ...shim, estado, incA: {}, contA: {}, GRUPOS, console, crypto: globalThis.crypto, Intl, URL,
  setTimeout: () => 0, esCV: () => false, panelDirectivo: () => {}, $: () => null, document: { activeElement: null } });
vm.runInContext(codigo + '\nthis.__f = { cargarIncidencias, cargarContactos, syncTutores, tutA, incA };', ctx);

const ini = Date.now();
estado.alumnos = (await F.collection('alumnos').get()).docs.map(d => d.data());
await ctx.__f.cargarIncidencias();
await ctx.__f.cargarContactos();
await ctx.__f.syncTutores(true);
const t = ctx.__f.tutA;
if (t.error || t.semError) { console.error('Error:', t.error || t.semError); process.exit(1); }
console.log(`Listo en ${Math.round((Date.now() - ini) / 1000)} s: ${ctx.incA.lista.length} reportes, ${(ctx.incA.cumpl || []).length} de tareas y material, ${(ctx.incA.links || []).length} links activos.`);
