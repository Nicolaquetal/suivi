// Seul fichier qui touche IndexedDB. Remplaçable par une API sans toucher au reste.
const STORES = {
  aliments:{autoIncrement:true, keyPath:'id'},
  saisies:{autoIncrement:true, keyPath:'id', index:['date']},
  indicateurs:{keyPath:'date'},
  menus:{autoIncrement:true, keyPath:'id'},
  menu_lignes:{autoIncrement:true, keyPath:'id'},
  resumes_legacy:{keyPath:'date'},   // jours sans fiche : résumés importés + estimations saisies à la main (le détail des saisies prime)
};
let _db;
export const open = () => _db ||= new Promise((ok, ko) => {
  const r = indexedDB.open('suivi', 2);
  r.onupgradeneeded = () => {
    for (const [n, o] of Object.entries(STORES)) {
      if (r.result.objectStoreNames.contains(n)) continue;
      const s = r.result.createObjectStore(n, {keyPath:o.keyPath, autoIncrement:!!o.autoIncrement});
      (o.index || []).forEach(i => s.createIndex(i, i));
    }
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const st = async (n, m = 'readonly') => (await open()).transaction(n, m).objectStore(n);
export const all = async n => req((await st(n)).getAll());
export const get = async (n, k) => req((await st(n)).get(k));
export const count = async n => req((await st(n)).count());
export const put = async (n, v) => req((await st(n, 'readwrite')).put(v));
export const del = async (n, k) => req((await st(n, 'readwrite')).delete(k));
export const saisiesDuJour = async d => req((await st('saisies')).index('date').getAll(d));

export async function exporter() {
  const o = {schema_version:1, exporte_le:new Date().toISOString()};
  for (const n of Object.keys(STORES)) o[n] = await all(n);
  return o;
}
// Remplace tout le contenu (le PC est en lecture seule : chaque import écrase sa copie).
export async function importer(o) {
  if (o.schema_version !== 1) throw new Error('version de sauvegarde inconnue');
  const tx = (await open()).transaction(Object.keys(STORES), 'readwrite');
  for (const n of Object.keys(STORES)) {
    const s = tx.objectStore(n); s.clear();
    (o[n] || []).forEach(v => s.put(v));
  }
  return new Promise((ok, ko) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => ko(tx.error); });
}
