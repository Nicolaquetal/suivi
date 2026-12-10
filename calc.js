// Calculs purs : aucune dépendance au DOM ni à la base.
export const NUTR = ['kcal','prot','glucides','sucre','lipides','satures','fibres','sel','sodium','kcal_alcool'];
export const LIBELLES = {kcal:'Kcal',prot:'Prot',glucides:'Gluc.',sucre:'dont sucre',lipides:'Lip.',
  satures:'dont sat.',fibres:'Fibres',sel:'Sel',sodium:'dont sodium',kcal_alcool:'Kcal alcool'};

// Valeurs d'une saisie = valeurs pour 100 g × poids / 100 (null = inconnu).
export function ligne(a, poids) {
  const s = {nom:a.nom, unite_desc:a.unite_desc ?? null, unite_poids:a.unite_poids ?? null, poids};
  for (const k of NUTR) {
    const v = (k === 'sodium' && a.sodium == null && a.sel != null) ? a.sel / 2.5 : a[k];
    s[k] = v == null ? null : Math.round(v * poids) / 100;
  }
  return s;
}
// Les valeurs inconnues comptent pour 0 dans les totaux. Kcal = hors alcool.
export const total = l => Object.fromEntries(NUTR.map(k => [k, l.reduce((t, s) => t + (s[k] || 0), 0)]));
// Entier le plus proche (fiche quotidienne et résumés).
export const fmt0 = v => v == null ? '–' : String(Math.round(v));
export const fmt = v => v == null ? '–' : (Math.round(v * 10) / 10).toString().replace('.', ',');

// Regroupe les saisies par jour ; les jours absents des saisies viennent de resumes_legacy
// (valeur inconnue = null ; « estimé » quand seules les kcal sont connues).
export function parJour(saisies, legacy = []) {
  const m = new Map();
  for (const s of saisies) {
    if (s.separateur) continue;                  // lignes de séparation de la fiche : sans valeurs
    let j = m.get(s.date);
    if (!j) m.set(s.date, j = {date:s.date, n:0, estime:false, ...Object.fromEntries(NUTR.map(k => [k, 0]))});
    j.n++;
    for (const k of NUTR) j[k] += s[k] || 0;
  }
  for (const r of legacy) if (!m.has(r.date))
    m.set(r.date, {date:r.date, n:0, estime:!!r.partiel, ...Object.fromEntries(NUTR.map(k => [k, r[k] ?? null]))});
  return [...m.values()].sort((a, b) => b.date.localeCompare(a.date));
}
// Lundi (ISO) de la semaine d'une date « AAAA-MM-JJ ».
export function lundi(d) {
  const x = new Date(d + 'T00:00Z');
  x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7);
  return x.toISOString().slice(0, 10);
}
// Numéro de semaine ISO à partir du lundi : « 2026-S50 ».
export function semaineISO(l) {
  const t = new Date(l + 'T00:00Z');
  t.setUTCDate(t.getUTCDate() + 3);                         // le jeudi décide de l'année ISO
  const n = Math.floor((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 / 7) + 1;
  return `${t.getUTCFullYear()}-S${String(n).padStart(2, '0')}`;
}
// Semaines lundi-dimanche : somme de chaque champ et nombre de jours où il est connu
// (la moyenne par jour se fait donc sur les jours renseignés).
export function parSemaine(jours) {
  const m = new Map();
  for (const j of jours) {
    const l = lundi(j.date);
    let w = m.get(l);
    if (!w) m.set(l, w = {lundi:l, jours:0, tot:Object.fromEntries(NUTR.map(k => [k, 0])), nb:Object.fromEntries(NUTR.map(k => [k, 0]))});
    w.jours++;
    for (const k of NUTR) if (j[k] != null) { w.tot[k] += j[k]; w.nb[k]++; }
  }
  return [...m.values()].sort((a, b) => b.lundi.localeCompare(a.lundi));
}

// Valeurs d'un menu : somme des ingrédients ramenée à 100 g (valeurs inconnues = 0).
export function menuValeurs(lignes, aliments) {
  const par = new Map(aliments.map(a => [a.id, a]));
  const tot = Object.fromEntries(NUTR.map(k => [k, 0]));
  let poids = 0;
  for (const l of lignes) {
    const a = par.get(l.aliment_id);
    if (!a || !(l.poids > 0)) continue;
    poids += l.poids;
    for (const k of NUTR) {
      const v = (k === 'sodium' && a.sodium == null && a.sel != null) ? a.sel / 2.5 : a[k];
      if (v != null) tot[k] += v * l.poids / 100;
    }
  }
  const r = {poids_total: Math.round(poids * 10) / 10};
  for (const k of NUTR) r[k] = poids ? Math.round(tot[k] / poids * 1e4) / 100 : null;
  return r;
}
// Poids moyen par semaine : [[lundi, moyenne], ...] trié par date.
export function poidsParSemaine(indicateurs) {
  const m = new Map();
  for (const x of indicateurs) {
    if (x.poids == null) continue;
    const l = lundi(x.date), w = m.get(l) || {t:0, n:0};
    w.t += x.poids; w.n++; m.set(l, w);
  }
  return [...m].map(([l, w]) => [l, w.t / w.n]).sort((a, b) => a[0].localeCompare(b[0]));
}
