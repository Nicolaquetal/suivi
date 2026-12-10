import * as db from './db.js';
import {NUTR, LIBELLES, ligne, total, fmt, fmt0, parJour, parSemaine, lundi, semaineISO, menuValeurs, poidsParSemaine} from './calc.js';

const main = document.querySelector('main'), dlg = document.querySelector('dialog');
const $ = (s, r = main) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const num = v => { const x = parseFloat(String(v).replace(',', '.')); return isNaN(x) ? null : x; };
// Ordre d'affichage de la fiche quotidienne (le plus utile en premier sur smartphone).
const ORDRE = ['kcal','prot','fibres','glucides','sucre','lipides','satures','sel','sodium','kcal_alcool'];
// Affichage « 30 derniers jours » par défaut ; le bouton Tout élargit à tout l'historique.
let derniereCat = '';   // catégorie parcourue dans la fiche quotidienne (conservée entre deux ajouts)
const TOUT = {ind:false, jour:false, sem:false, mode:'moy', graf:365};
const aujourdhui = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const decaler = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };

// ---------------------------------------------------------------- menu principal
async function menu() {
  const vieux = Date.now() - (+localStorage.getItem('dernier_export') || 0) > 7 * 864e5;
  const [na, ns] = await Promise.all([db.count('aliments'), db.count('saisies')]);
  main.innerHTML = `${vieux ? '<p class="alerte">Aucune sauvegarde depuis plus de 7 jours.</p>' : ''}
  <nav class="grille"><a href="#jour">Fiche quotidienne</a><a href="#aliments">Liste d’aliments</a>
  <a href="#indicateurs">Saisie indicateurs</a>
  <a href="#menus">Liste menus</a><a href="#resume-jour">Résumé quotidien</a>
  <a href="#resume-semaine">Résumé semaine</a><a href="#graphiques">Graphiques</a></nav>
  <div class="card"><h3>Sauvegarde</h3><div class="row"><button id="ex">Exporter</button>
  <button id="im">Importer…</button><input id="f" type="file" accept=".json" hidden></div>
  <small>${na} aliments, ${ns} saisies sur cet appareil.</small></div>`;
  $('#ex').onclick = exporter;
  $('#im').onclick = () => $('#f').click();
  $('#f').onchange = e => importerFichier(e.target.files[0]);
}
async function importerFichier(f) {
  if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    if (!confirm(`Remplacer toutes les données de cet appareil par cette sauvegarde (${o.saisies?.length ?? 0} saisies) ?`)) return;
    await db.importer(o); localStorage.setItem('dernier_export', Date.now()); route();
  } catch (x) { alert('Import impossible : ' + x.message); }
}
// Un fichier déposé sur la page est importé (sinon le navigateur tente de l'ouvrir : file:///).
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); importerFichier(e.dataTransfer.files[0]); });
async function exporter() {
  const f = new File([JSON.stringify(await db.exporter())], `suivi_${aujourdhui()}.json`, {type:'application/json'});
  let fait = false;
  if (navigator.canShare?.({files:[f]})) {
    try { await navigator.share({files:[f]}); fait = true; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (!fait) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); }
  localStorage.setItem('dernier_export', Date.now()); menu();
}

// ------------------------------------------------------------- fiche quotidienne
async function jour(d = aujourdhui()) {
  main.className = 'vfiche';   // mise en page pleine hauteur : le tableau occupe l'espace restant, total visible
  const [lignes, al] = await Promise.all([db.saisiesDuJour(d), db.all('aliments')]);
  const t = total(lignes), cats = [...new Set(al.map(a => a.categorie).filter(Boolean))].sort();
  main.innerHTML = `<div class="nav"><button id="p" aria-label="Jour précédent">◀</button>
  <input type="date" id="d" value="${d}"><button id="n" aria-label="Jour suivant">▶</button></div>
  <div class="card"><div class="row"><input id="q" type="search" placeholder="Rechercher un aliment…" autocomplete="off"><button id="mn" class="x">Ajouter menu</button></div>
  <div class="row"><select id="cat" aria-label="Catégorie"><option value="">Parcourir par catégorie…</option>${cats.map(c => `<option${c === derniereCat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select><button id="sp" class="x">Séparateur</button></div>
  <div id="res" class="res"></div>
  <div id="sel" hidden><b id="sn"></b><div class="row"><input id="nb" type="text" inputmode="decimal" maxlength="5" autocomplete="off" hidden>
  <input id="pg" type="text" inputmode="decimal" maxlength="6" autocomplete="off" placeholder="g"><button id="ok">Ajouter</button></div></div></div>
  <div class="scroll fiche"><table class="j"><thead><tr><th>Nom</th><th>g</th>${ORDRE.map(k => `<th>${LIBELLES[k]}</th>`).join('')}<th></th></tr></thead>
  <tbody>${lignes.map(s => s.separateur ? `<tr class="sep ${s.separateur}"><td colspan="5"><div class="sp"><span class="tt">${esc(s.nom)}</span><button class="x" data-id="${s.id}" aria-label="Effacer">✕</button></div></td><td colspan="8"></td></tr>`
    : `<tr data-id="${s.id}"><td title="${esc(s.nom)}">${esc(s.nom)}</td><td${s.poids > 0 ? ' class="qte"' : ''}>${fmt0(s.poids)}</td>${ORDRE.map(k => `<td>${fmt0(s[k])}</td>`).join('')}
  <td><button class="x" data-id="${s.id}" aria-label="Effacer">✕</button></td></tr>`).join('')}</tbody>
  <tfoot><tr><th>Total</th><th></th>${ORDRE.map(k => `<th>${fmt0(t[k])}</th>`).join('')}<th></th></tr></tfoot></table></div>`;
  const go = x => location.hash = '#jour/' + x;
  $('#p').onclick = () => go(decaler(d, -1)); $('#n').onclick = () => go(decaler(d, 1));
  $('#d').onchange = e => e.target.value && go(e.target.value);
  let choix = null;
  const chercher = () => {
    const m = norm($('#q').value).split(' ').filter(Boolean), c = derniereCat = $('#cat').value;
    $('#res').innerHTML = !m.length && !c ? '' : al.filter(a => (!c || a.categorie === c) && m.every(w => norm(a.nom).includes(w)))
      .sort((a, b) => a.nom.localeCompare(b.nom)).slice(0, c ? 400 : 30)
      .map(a => `<button data-id="${a.id}"><span>${esc(a.nom)}<small>${esc(a.categorie)}</small></span><span>${fmt0(a.kcal)}</span></button>`).join('');
  };
  $('#q').oninput = $('#cat').onchange = chercher;
  chercher();
  $('#res').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    choix = al.find(a => a.id == b.dataset.id);
    $('#sn').textContent = choix.nom; $('#sel').hidden = false; $('#res').innerHTML = '';
    $('#nb').hidden = !choix.unite_poids; $('#nb').placeholder = choix.unite_desc || 'nombre';
    $('#pg').focus();
  };
  $('#nb').oninput = e => $('#pg').value = Math.round((num(e.target.value) || 0) * choix.unite_poids * 10) / 10 || '';
  $('#ok').onclick = async () => {
    const p = num($('#pg').value); if (!choix || !(p > 0)) return;
    await db.put('saisies', {...ligne(choix, p), date:d}); jour(d);
  };
  $('tbody').onclick = async e => {
    const b = e.target.closest('.x');
    if (b) { await db.del('saisies', +b.dataset.id); return jour(d); }
    const c = e.target.closest('td.qte');                     // un clic sur la quantité (g) permet de la modifier
    if (c) editerQte(lignes.find(s => s.id == c.parentNode.dataset.id), d);
  };
  $('#sp').onclick = () => {                                  // ligne de séparation entre deux repas
    dlg.innerHTML = `<h3>Séparateur</h3><label>Titre (facultatif, ex. Déjeuner)<input id="st" maxlength="30" autocomplete="off"></label>
    <div class="row"><button id="s1">Ligne en tirets</button><button id="s2" class="x">Ligne vide</button><button id="an" class="x">Annuler</button></div>`;
    dlg.showModal();
    dlg.querySelector('#an').onclick = () => dlg.close();
    const ajouter = style => async () => {
      await db.put('saisies', {date:d, nom:dlg.querySelector('#st').value.trim(), separateur:style, unite_desc:null, unite_poids:null, poids:null,
        ...Object.fromEntries(NUTR.map(k => [k, null]))});
      dlg.close(); jour(d);
    };
    dlg.querySelector('#s1').onclick = ajouter('tirets'); dlg.querySelector('#s2').onclick = ajouter('vide');
  };
  // Un menu n'est qu'un raccourci de saisie : ses aliments sont ajoutés un par un à la fiche.
  $('#mn').onclick = async () => {
    const mn = (await db.all('menus')).sort((a, b) => a.nom.localeCompare(b.nom));
    dlg.innerHTML = '<h3>Ajouter un menu</h3>' + (mn.length ? `<label>Portion (× la recette)<input id="fct" inputmode="decimal" value="1"></label>
      <div class="liste">${mn.map(m => `<button data-id="${m.id}"><span>${esc(m.nom)}<small>${m.lignes.length} aliment(s)</small></span><span>${fmt(m.kcal * m.poids_total / 100)} kcal</span></button>`).join('')}</div>`
      : '<p>Aucun menu. <a href="#menus">Créer un menu</a></p>') + '<div class="row"><button id="an" class="x">Fermer</button></div>';
    dlg.showModal();
    dlg.querySelector('#an').onclick = () => dlg.close();
    const lst = dlg.querySelector('.liste');
    if (lst) lst.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const m = mn.find(x => x.id == b.dataset.id), f = num(dlg.querySelector('#fct').value) || 1, absents = [];
      for (const l of m.lignes) {
        const a = al.find(x => x.id === l.aliment_id);
        if (a) await db.put('saisies', {...ligne(a, Math.round(l.poids * f * 10) / 10), date:d}); else absents.push(l.nom);
      }
      dlg.close();
      if (absents.length) alert('Aliments introuvables (supprimés) : ' + absents.join(', '));
      jour(d);
    };
  };
}

// Modifier la quantité d'une ligne : les valeurs enregistrées sont remises à l'échelle (l'aliment d'origine n'est pas relu).
function editerQte(s, d) {
  if (!s) return;
  dlg.innerHTML = `<h3>${esc(s.nom)}</h3><label>Quantité (g)<input id="eq" type="text" inputmode="decimal" maxlength="6" autocomplete="off" value="${s.poids}"></label>
  ${s.unite_poids ? `<label>ou nombre d’unités (${esc(s.unite_desc || 'unité')})<input id="en" type="text" inputmode="decimal" maxlength="5" autocomplete="off"></label>` : ''}
  <div class="row"><button id="ok2">Enregistrer</button><button id="an" class="x">Annuler</button></div>`;
  dlg.showModal();
  const eq = dlg.querySelector('#eq'), en = dlg.querySelector('#en'), ok = dlg.querySelector('#ok2');
  eq.select();
  if (en) en.oninput = () => eq.value = Math.round((num(en.value) || 0) * s.unite_poids * 10) / 10 || '';
  eq.onkeydown = e => { if (e.key === 'Enter') ok.click(); };
  dlg.querySelector('#an').onclick = () => dlg.close();
  ok.onclick = async () => {
    const p = num(eq.value); if (!(p > 0)) return;
    const r = p / s.poids;
    for (const k of NUTR) if (s[k] != null) s[k] = Math.round(s[k] * r * 100) / 100;
    s.poids = p; await db.put('saisies', s); dlg.close(); jour(d);
  };
}

// --------------------------------------------------------------- liste d'aliments
const TEXTE = ['nom', 'categorie', 'unite_desc'];
const CHAMPS = [['nom','Nom'], ['categorie','Catégorie'], ...NUTR.map(k => [k, LIBELLES[k] + ' / 100 g']),
  ['unite_desc','Unité (ex. 1 pizza)'], ['unite_poids','Poids d’une unité (g)']];

async function aliments() {
  const al = await db.all('aliments'), cats = [...new Set(al.map(a => a.categorie).filter(Boolean))].sort();
  main.innerHTML = `<div class="card"><div class="row"><input id="q" type="search" placeholder="Rechercher…">
  <select id="c"><option value="">Toutes les catégories</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
  <button id="nv">Nouvel aliment</button></div><div id="lst" class="liste"></div>`;
  const rendre = () => {
    const m = norm($('#q').value).split(' ').filter(Boolean), c = $('#c').value;
    const r = al.filter(a => (!c || a.categorie === c) && m.every(w => norm(a.nom).includes(w))).sort((a, b) => a.nom.localeCompare(b.nom));
    $('#lst').innerHTML = `<small>${r.length} aliment(s)${r.length > 100 ? ', 100 affichés' : ''}</small>` +
      r.slice(0, 100).map(a => `<button data-id="${a.id}"><span>${esc(a.nom)}<small>${esc(a.categorie)}</small></span><span>${fmt(a.kcal)} kcal</span></button>`).join('');
  };
  $('#q').oninput = $('#c').onchange = rendre; rendre();
  $('#lst').onclick = e => { const b = e.target.closest('button'); if (b) editer(al.find(a => a.id == b.dataset.id), cats); };
  $('#nv').onclick = () => editer({}, cats);
}
function editer(a, cats) {
  dlg.innerHTML = `<h3>${a.id ? 'Modifier l’aliment' : 'Nouvel aliment'}</h3>
  <datalist id="dc">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>` +
    CHAMPS.map(([k, l]) => `<label>${l}<input name="${k}" ${TEXTE.includes(k) ? '' : 'inputmode="decimal"'} ${k === 'categorie' ? 'list="dc"' : ''} value="${esc(a[k])}"></label>`).join('') +
    `<div class="row"><button id="sv">Enregistrer</button>${a.id ? '<button id="rm" class="danger">Supprimer</button>' : ''}<button id="an" class="x">Annuler</button></div>`;
  dlg.showModal();
  const f = k => dlg.querySelector(`[name="${k}"]`).value.trim();
  dlg.querySelector('#an').onclick = () => dlg.close();
  dlg.querySelector('#sv').onclick = async () => {
    if (!f('nom')) return;
    const n = {...a}; for (const [k] of CHAMPS) n[k] = TEXTE.includes(k) ? f(k) || null : num(f(k));
    await db.put('aliments', n); dlg.close(); aliments();
  };
  const rm = dlg.querySelector('#rm');
  if (rm) rm.onclick = async () => {
    if (confirm('Supprimer cet aliment ? Les saisies déjà faites sont conservées.')) { await db.del('aliments', a.id); dlg.close(); aliments(); }
  };
}

// -------------------------------------------------------------------- indicateurs
const IND = [['poids','Poids (kg)'], ['km_parcourus','Km parcourus'], ['muscu','Muscu'], ['tension','Tension (ex. 12/8)'], ['commentaire','Commentaire']];
const NOMBRES = ['poids', 'km_parcourus'];
const DEBUT = '2020-02-10';   // début du suivi : tous les jours depuis cette date sont listés
async function indicateurs(d = aujourdhui()) {
  const tous = (await db.all('indicateurs')).sort((a, b) => b.date.localeCompare(a.date)), cur = tous.find(x => x.date === d) || {};
  const par = new Map(tous.map(x => [x.date, x])), fin = tous.length && tous[0].date > aujourdhui() ? tous[0].date : aujourdhui();
  const jours = []; const debut = TOUT.ind ? DEBUT : decaler(fin, -29);
  for (let j = fin; j >= debut; j = decaler(j, -1)) jours.push(j);
  main.innerHTML = `<div class="card"><label>Date<input type="date" id="d" value="${d}"></label>
  ${IND.map(([k, l]) => `<label>${l}<input name="${k}" ${NOMBRES.includes(k) ? 'inputmode="decimal"' : ''} value="${esc(cur[k])}"></label>`).join('')}
  <div class="row"><button id="sv">Enregistrer</button>${cur.date ? '<button id="rm" class="danger">Effacer ce jour</button>' : ''}</div></div>
  <div class="row"><small>${jours.length} jour(s)</small><button id="tt" class="x">${TOUT.ind ? '30 derniers jours' : 'Tout'}</button></div>
  <div class="scroll long"><table><thead><tr><th>Date</th>${IND.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>
  <tbody>${jours.map(j => { const x = par.get(j) || {};
    return `<tr data-d="${j}"${j === d ? ' class="sel"' : ''}><td>${j}</td>${IND.map(([k]) => `<td>${esc(x[k])}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
  $('tbody').onclick = e => { const tr = e.target.closest('tr'); if (tr) { location.hash = '#indicateurs/' + tr.dataset.d; scrollTo(0, 0); } };
  $('#tt').onclick = () => { TOUT.ind = !TOUT.ind; indicateurs(d); };
  $('#d').onchange = e => e.target.value && (location.hash = '#indicateurs/' + e.target.value);
  $('#sv').onclick = async () => {
    const o = {date:d};
    for (const [k] of IND) { const v = $(`[name="${k}"]`).value.trim(); o[k] = NOMBRES.includes(k) ? num(v) : v || null; }
    await db.put('indicateurs', o); indicateurs(d);
  };
  const rm = $('#rm'); if (rm) rm.onclick = async () => { await db.del('indicateurs', d); indicateurs(d); };
}

// ----------------------------------------------------------------------- résumés
const COLS = ORDRE.map(k => `<th${k === 'kcal_alcool' ? ' class="alc"' : ''}>${LIBELLES[k]}</th>`).join('');
const jm = d => d.slice(8) + '/' + d.slice(5, 7);
const lib = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', {weekday:'short', day:'2-digit', month:'2-digit'});
const cl = k => k === 'kcal_alcool' ? ' class="alc"' : '';
const charger = () => Promise.all([db.all('saisies'), db.all('resumes_legacy')]);

async function resumeJour() {
  const [sa, lg] = await charger(), auj = aujourdhui(), debut = decaler(auj, -29);
  const tous = parJour(sa, lg), par = new Map(tous.map(j => [j.date, j]));
  const jours = tous.filter(j => TOUT.jour || j.date >= debut);
  const rec = tous.filter(j => j.n && j.date >= decaler(auj, -14) && j.date < auj);
  const moy = rec.length ? Math.round(rec.reduce((t, j) => t + j.kcal, 0) / rec.length) : '';
  const restants = [];                                     // aujourd'hui -> dimanche, sans fiche
  for (let d = auj; d <= decaler(lundi(auj), 6); d = decaler(d, 1)) if (!par.get(d)?.n) restants.push(d);
  main.innerHTML = (restants.length ? `<div class="card" id="est"><h3>Estimer le reste de la semaine</h3>
  <small>Kcal hors alcool et kcal d’alcool par jour. Dès qu’une fiche est saisie, ses données remplacent l’estimation.${moy ? ` Moyenne des 14 derniers jours : ${moy} kcal.` : ''}</small>` +
    restants.map(d => { const e = par.get(d); return `<div class="row" data-d="${d}"><b class="jr">${lib(d)}</b>
    <input name="kcal" inputmode="decimal" placeholder="${moy || 'kcal'}" value="${e?.kcal ?? ''}"><input name="alc" inputmode="decimal" placeholder="alcool" value="${e?.kcal_alcool ?? ''}"></div>`; }).join('') +
    `<button id="se">Enregistrer les estimations</button></div>` : '') +
  `<div class="row"><small>${jours.length} jour(s)</small><button id="tt" class="x">${TOUT.jour ? '30 derniers jours' : 'Tout'}</button></div>
  <div class="scroll long"><table class="r"><thead><tr><th>Date</th>${COLS}</tr></thead><tbody>` +
    jours.map(j => `<tr data-d="${j.date}"><td>${j.date}${j.estime ? ' <small>estimé</small>' : ''}</td>${ORDRE.map(k => `<td${cl(k)}>${fmt0(j[k])}</td>`).join('')}</tr>`).join('') +
    `</tbody></table></div><p><small>Un clic sur un jour ouvre sa fiche. « estimé » : jour sans fiche (kcal seules).</small></p>`;
  $('#tt').onclick = () => { TOUT.jour = !TOUT.jour; resumeJour(); };
  $('tbody').onclick = e => { const tr = e.target.closest('tr'); if (tr) location.hash = '#jour/' + tr.dataset.d; };
  const se = $('#se');
  if (se) se.onclick = async () => {
    for (const r of main.querySelectorAll('#est [data-d]')) {
      const d = r.dataset.d, k = num(r.querySelector('[name=kcal]').value), al = num(r.querySelector('[name=alc]').value);
      if (k == null) await db.del('resumes_legacy', d);
      else await db.put('resumes_legacy', {date:d, kcal:k, prot:null, glucides:null, sucre:null, lipides:null, satures:null,
        fibres:null, sel:null, sodium:null, kcal_alcool:al, partiel:true});
    }
    resumeJour();
  };
}
async function resumeSemaine() {
  const [sa, lg] = await charger(), debut = decaler(lundi(aujourdhui()), -77);
  const sem = parSemaine(parJour(sa, lg)).filter(w => TOUT.sem || w.lundi >= debut);
  const val = (w, k) => !w.nb[k] ? null : TOUT.mode === 'moy' ? w.tot[k] / w.nb[k] : w.tot[k];
  main.innerHTML = `<div class="row"><button id="md" class="x">${TOUT.mode === 'moy' ? 'Moyenne par jour' : 'Total de la semaine'} ⇄</button>
  <button id="tt" class="x">${TOUT.sem ? '12 dernières semaines' : 'Tout'}</button><small>${sem.length} semaine(s)</small></div>
  <div class="scroll long"><table class="r"><thead><tr><th>Semaine</th>${COLS}<th>Jours</th></tr></thead><tbody>` +
    sem.map(w => `<tr><td>${semaineISO(w.lundi)} <small>${jm(w.lundi)} → ${jm(decaler(w.lundi, 6))}</small></td>${ORDRE.map(k => `<td${cl(k)}>${fmt0(val(w, k))}</td>`).join('')}<td>${w.jours}</td></tr>`).join('') +
    `</tbody></table></div><p><small>Semaines du lundi au dimanche. « Jours » = jours renseignés ; la moyenne porte sur ces jours.</small></p>`;
  $('#md').onclick = () => { TOUT.mode = TOUT.mode === 'moy' ? 'tot' : 'moy'; resumeSemaine(); };
  $('#tt').onclick = () => { TOUT.sem = !TOUT.sem; resumeSemaine(); };
}

// ------------------------------------------------------------------------- menus
async function menus() {
  const ms = (await db.all('menus')).sort((a, b) => a.nom.localeCompare(b.nom));
  main.innerHTML = `<div class="card"><button id="nv">Nouveau menu</button></div><div class="liste">` +
    (ms.map(m => `<button data-id="${m.id}"><span>${esc(m.nom)}<small>${m.lignes.length} ingrédient(s) · ${fmt(m.poids_total)} g</small></span><span>${fmt(m.kcal)} kcal/100 g</span></button>`).join('') || '<small>Aucun menu pour l’instant.</small>') + '</div>';
  $('#nv').onclick = () => location.hash = '#menu-edit/new';
  $('.liste').onclick = e => { const b = e.target.closest('button'); if (b) location.hash = '#menu-edit/' + b.dataset.id; };
}
async function menuEdit(arg) {
  const al = await db.all('aliments'), par = new Map(al.map(a => [a.id, a]));
  const m = arg && arg !== 'new' ? await db.get('menus', +arg) : null, cur = m || {nom:'', lignes:[]};
  main.innerHTML = `<div class="card"><label>Nom du menu<input id="mn" value="${esc(cur.nom)}"></label>
  <input id="q" type="search" placeholder="Ajouter un ingrédient…" autocomplete="off"><div id="res" class="res"></div>
  <div id="sel" class="row" hidden><b id="sn"></b><input id="pg" type="number" inputmode="decimal" step="any" placeholder="grammes"><button id="ok">Ajouter</button></div></div>
  <div class="scroll"><table class="r"><thead><tr><th>Ingrédient</th><th>g</th><th>Kcal</th><th></th></tr></thead><tbody id="lg"></tbody></table></div>
  <div class="scroll" style="margin-top:1rem"><table class="r" id="pv"></table></div>
  <div class="row" style="margin-top:1rem"><button id="sv">Enregistrer</button>${m ? '<button id="rm" class="danger">Supprimer</button>' : ''}</div>`;
  const kc = l => { const a = par.get(l.aliment_id); return a?.kcal == null ? null : a.kcal * l.poids / 100; };
  const pv = () => {
    const v = menuValeurs(cur.lignes, al), ligneT = (nom, f, g) => `<tr><td>${nom}</td><td>${g}</td>${ORDRE.map(k => `<td${cl(k)}>${fmt(f(v[k]))}</td>`).join('')}</tr>`;
    $('#pv').innerHTML = `<thead><tr><th></th><th>g</th>${COLS}</tr></thead><tbody>${ligneT('Pour 100 g', x => x, '')}${ligneT('Recette entière', x => x == null ? null : x * v.poids_total / 100, fmt(v.poids_total))}</tbody>`;
  };
  const lg = () => {
    $('#lg').innerHTML = cur.lignes.map((l, i) => `<tr><td>${esc(l.nom)}${par.has(l.aliment_id) ? '' : ' <small>(supprimé)</small>'}</td>
    <td><input class="pgl" data-i="${i}" type="number" inputmode="decimal" step="any" value="${l.poids}"></td><td>${fmt(kc(l))}</td><td><button class="x" data-i="${i}">✕</button></td></tr>`).join('');
    pv();
  };
  lg();
  $('#lg').oninput = e => { cur.lignes[e.target.dataset.i].poids = num(e.target.value) || 0; pv(); };
  $('#lg').onchange = lg;
  $('#lg').onclick = e => { const b = e.target.closest('button'); if (b) { cur.lignes.splice(+b.dataset.i, 1); lg(); } };
  let choix = null;
  $('#q').oninput = e => {
    const w = norm(e.target.value).split(' ').filter(Boolean);
    $('#res').innerHTML = !w.length ? '' : al.filter(a => w.every(t => norm(a.nom).includes(t))).slice(0, 15)
      .map(a => `<button data-id="${a.id}"><span>${esc(a.nom)}<small>${esc(a.categorie)}</small></span><span>${fmt(a.kcal)}</span></button>`).join('');
  };
  $('#res').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    choix = par.get(+b.dataset.id); $('#sn').textContent = choix.nom; $('#sel').hidden = false; $('#res').innerHTML = ''; $('#pg').focus();
  };
  $('#ok').onclick = () => {
    const p = num($('#pg').value); if (!choix || !(p > 0)) return;
    cur.lignes.push({aliment_id:choix.id, nom:choix.nom, poids:p}); $('#pg').value = ''; $('#sel').hidden = true; $('#q').value = ''; choix = null; lg();
  };
  $('#sv').onclick = async () => {
    const nom = $('#mn').value.trim(), lignes = cur.lignes.filter(l => l.poids > 0);
    if (!nom || !lignes.length) return alert('Il faut un nom et au moins un ingrédient avec un poids.');
    const v = menuValeurs(lignes, al);
    await db.put('menus', {...cur, nom, lignes, ...v, categorie:'Menu', unite_desc:'recette entière', unite_poids:v.poids_total});
    location.hash = '#menus';
  };
  const rm = $('#rm');
  if (rm) rm.onclick = async () => { if (confirm('Supprimer ce menu ? Les saisies déjà faites sont conservées.')) { await db.del('menus', m.id); location.hash = '#menus'; } };
}

// ---------------------------------------------------------------------- graphiques
function courbe(el, titre, series, unite) {
  const W = 640, H = 260, G = 44, D = 12, B = 26, Hh = 8, pts = series.flatMap(s => s.pts);
  if (!pts.length) { el.innerHTML = '<small>Pas de données sur cette période.</small>'; return; }
  const t = p => Date.parse(p[0] + 'T00:00Z'), ts = pts.map(t), t0 = Math.min(...ts), t1 = Math.max(...ts);
  const vs = pts.map(p => p[1]), lo0 = Math.min(...vs), hi0 = Math.max(...vs), pad = (hi0 - lo0 || 1) * .1, lo = lo0 - pad, hi = hi0 + pad;
  const x = p => G + (t(p) - t0) / ((t1 - t0) || 1) * (W - G - D), y = v => Hh + (1 - (v - lo) / (hi - lo)) * (H - Hh - B);
  const dec = hi - lo < 10 ? 1 : 0;
  const grille = [0, 1, 2, 3, 4].map(i => { const v = lo + (hi - lo) * i / 4;
    return `<line x1="${G}" x2="${W - D}" y1="${y(v)}" y2="${y(v)}" class="gr"/><text x="${G - 6}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(dec).replace('.', ',')}</text>`; }).join('');
  const dates = [0, 1, 2, 3, 4].map(i => { const ms = t0 + (t1 - t0) * i / 4;
    return `<text x="${G + (W - G - D) * i / 4}" y="${H - 8}" text-anchor="${i == 0 ? 'start' : i == 4 ? 'end' : 'middle'}">${new Date(ms).toISOString().slice(0, 7)}</text>`; }).join('');
  const lignes = series.map((s, i) => `<polyline class="s${i}" points="${s.pts.map(p => x(p).toFixed(1) + ',' + y(p[1]).toFixed(1)).join(' ')}"/>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(titre)}">${grille}${dates}${lignes}<line class="mk" y1="${Hh}" y2="${H - B}" style="display:none"/></svg>
  <small class="ci">${series.length > 1 ? series.map((s, i) => `<span class="lg s${i}">${esc(s.nom)}</span>`).join(' ') : '&nbsp;'}</small>`;
  const svg = $('svg', el), info = $('.ci', el), mk = $('.mk', el);
  svg.onpointermove = e => {
    const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
    const p = series[0].pts.reduce((m, q) => Math.abs(x(q) - px) < Math.abs(x(m) - px) ? q : m);
    mk.setAttribute('x1', x(p)); mk.setAttribute('x2', x(p)); mk.style.display = '';
    info.textContent = `Semaine du ${p[0]} : ` + series.map(s => { const q = s.pts.find(q => q[0] === p[0]); return q ? `${s.nom} ${fmt(q[1])} ${unite}` : null; }).filter(Boolean).join(' · ');
  };
}
async function graphiques() {
  const [sa, lg, ind] = await Promise.all([db.all('saisies'), db.all('resumes_legacy'), db.all('indicateurs')]);
  const debut = TOUT.graf ? decaler(aujourdhui(), -TOUT.graf) : '0000', cut = pts => pts.filter(p => p[0] >= debut);
  const sem = parSemaine(parJour(sa, lg)).reverse().filter(w => w.nb.kcal);
  main.innerHTML = `<div class="row"><label>Période<select id="per">${[[90, '3 mois'], [180, '6 mois'], [365, '1 an'], [730, '2 ans'], [0, 'Tout']]
    .map(([v, l]) => `<option value="${v}"${v === TOUT.graf ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
  <div class="card"><h3>Poids : moyenne par semaine</h3><div class="ch" id="c1"></div></div>
  <div class="card"><h3>Calories : moyenne par jour, par semaine</h3><div class="ch" id="c2"></div></div>
  <p><small>Les jours estimés comptent pour les kcal. Survole ou touche un graphique pour lire une semaine.</small></p>`;
  $('#per').onchange = e => { TOUT.graf = +e.target.value; graphiques(); };
  courbe($('#c1'), 'Poids', [{nom:'Poids', pts:cut(poidsParSemaine(ind))}], 'kg');
  courbe($('#c2'), 'Calories', [
    {nom:'Kcal (hors alcool)', pts:cut(sem.map(w => [w.lundi, w.tot.kcal / w.nb.kcal]))},
    {nom:'Kcal + alcool', pts:cut(sem.map(w => [w.lundi, (w.tot.kcal + w.tot.kcal_alcool) / w.nb.kcal]))}], 'kcal');
}

// ------------------------------------------------------------------------ routeur
const vues = {menu, jour, aliments, indicateurs, 'resume-jour':resumeJour, 'resume-semaine':resumeSemaine, menus, 'menu-edit':menuEdit, graphiques};
async function route() {
  const [n, arg] = (location.hash.slice(1) || 'menu').split('/');
  if (dlg.open) dlg.close();
  main.className = '';
  document.querySelector('#retour').hidden = !vues[n] || n === 'menu';
  await (vues[n] || menu)(arg);
}
addEventListener('hashchange', route);
route();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
