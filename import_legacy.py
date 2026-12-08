#!/usr/bin/env python3
"""Import du legacy -> suivi_import.json (stdlib uniquement).

Usage : python import_legacy.py Import_legacy_20_26.ods [sortie.json]

Onglets lus dans le classeur :
  - « Liste aliments »      -> aliments (avec catégories proposées)
  - « Import_legacy_... »   -> historique des saisies (Date, Nom, Poids_en_g, Kcal...)
  - « Poids »               -> indicateurs (poids réel par jour)
  - « resume quotidien »    -> 1) vérification des dates présentes dans l'historique
                               (verification_resume.csv)
                               2) dates absentes de l'historique, reportées telles quelles
                               dans la table « resumes_legacy » du JSON
Produit aussi categories_a_revoir.csv et rejets.csv à côté du JSON.
"""
import csv, json, re, sys, zipfile
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

NS = {"t": "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
      "o": "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
      "x": "urn:oasis:names:tc:opendocument:xmlns:text:1.0"}
T = "{%s}" % NS["t"]
O = "{%s}" % NS["o"]

# Colonnes nutritionnelles, dans l'ordre du legacy (colonnes B..K de la liste)
NUTR = ["kcal", "prot", "glucides", "sucre", "lipides", "satures",
        "fibres", "sel", "sodium", "kcal_alcool"]


# ---------------------------------------------------------------- lecture ODS
def lire_ods(chemin):
    """Retourne {nom_onglet: [lignes]} ; chaque ligne est une liste de valeurs
    (float, str ou None). Les erreurs de formule (#N/D...) deviennent None."""
    with zipfile.ZipFile(chemin) as z:
        racine = ET.fromstring(z.read("content.xml"))
    onglets = {}
    for tab in racine.iterfind(".//t:table", NS):
        lignes = []
        for row in tab.iterfind("t:table-row", NS):
            rep_l = int(row.get(T + "number-rows-repeated", "1"))
            vals = []
            for cell in row:
                if not cell.tag.endswith("table-cell") and not cell.tag.endswith("covered-table-cell"):
                    continue
                rep_c = int(cell.get(T + "number-columns-repeated", "1"))
                typ = cell.get(O + "value-type")
                if typ in ("float", "percentage", "currency"):
                    v = float(cell.get(O + "value"))
                elif typ == "date":
                    v = cell.get(O + "date-value")[:10]
                elif typ == "boolean":
                    v = cell.get(O + "boolean-value") == "true"
                elif typ == "string":
                    v = "".join("".join(p.itertext()) for p in cell.iterfind("x:p", NS)).strip()
                    if v == "" or v.startswith("#"):
                        v = None
                else:
                    v = None
                vals.extend([v] * min(rep_c, 40))
            if not any(v is not None for v in vals):
                rep_l = 1 if rep_l < 50 else 0      # on ignore les gros blocs vides
            lignes.extend([vals] * rep_l)
        onglets[tab.get(T + "name")] = lignes
    return onglets


def col(ligne, i):
    return ligne[i] if i < len(ligne) else None


def nombre(v):
    """float, 'virgule décimale' acceptée ; None si vide/illisible."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(str(v).replace(",", ".").replace(" ", ""))
    except ValueError:
        return None


# ------------------------------------------------------------- catégorisation
# (motif sur le nom en minuscules, catégorie) — premier motif qui correspond.
REGLES = [
    (r"pizza", "Pizza"),
    (r"glace|sorbet|halo top|magnum|sundae|cornet|esquimau", "Glaces"),
    (r"chips|pop ?corn|bretzel|cacahu|tortilla|apero|cracker", "Snacks salés"),
    (r"protein|prozis|prozix|nutrimuscle|myprotein|whey|foodspring|\bbar\b|barre|gainer|collagen|xrips|hyperprot|vitafiber|fibre|fiber|omega|\bpb2\b|peanut butter|albumine", "Barres & compléments"),
    (r"sandwi|burger|bagel|wrap|tacos|kebab|croque|hot ?dog|\bbun\b", "Sandwichs & burgers"),
    (r"saucisson|jambon|chorizo|rosette|mortadel|bacon|lardon|coppa|bresaola|salami|\bpate\b|\bpaté\b|\bpâté\b|mousse|rillette|chiffonn?ade|allumettes|saucisse|merguez|boudin|guanciale|grisons|knaki|chipolata|pastrami", "Charcuterie"),
    (r"thon|saumon|sardine|cabillaud|crevette|jacques|merlu|poisson|surimi|maquereau|colin|truite|ceviche|sashimi|anchois|calmar|gambas|tentacule", "Poisson & fruits de mer"),
    (r"poulet|dinde|boeuf|bœuf|beef|porc|pork|veau|escalope|onglet|steak|filet|cordon|gesier|canard|agneau|volaille|brochette|bavette|entrecote|aiguillette|nugget|tender|bifteck|carpacio|pulled|crousti|pan[eé]s? ", "Viande & volaille"),
    (r"\boeufs?\b|œuf", "Œufs"),
    (r"\bpain\b|tartine|toast|\bpita\b|brioche|baguette|muffin|croissant|biscotte", "Pain & viennoiseries"),
    (r"\briz\b|\bpates\b|pâtes|penne|spaghetti|nouille|semoule|quinoa|boulgour|lentille|pomme de terre|\bpdt\b|frites|puree|purée|gnocchi|flocons|farine|couscous", "Féculents"),
    (r"huile|beurre|creme|crème|margarine", "Matières grasses & crèmes"),
    (r"sauce|ketchup|mayo|moutarde|vinaigre|pesto|aioli|bechamel|béchamel|guacamole|tzatziki|houmous", "Sauces & condiments"),
    (r"chocolat|choco|kinder|galak|bonbon|caramel|nutella|bounty|haribo|confiture|confipote|\bmiel\b", "Chocolat & confiserie"),
    (r"cookie|biscuit|gateau|gâteau|cake|brownie|madeleine|speculoos|tarte|brookie|fondant|crepe|crêpe|gaufre|beignet|donut|pancake|clafoutis|panettone|flan\b|panna|cheesecake|churros|chouquette", "Biscuits, gâteaux & desserts"),
]
PAR_ORIGINE = {   # catégorie par défaut selon l'ancienne catégorie
    "Boisson": "Boisson", "Yaourt": "Yaourts & laitages", "Fromage": "Fromage",
    "Fruit": "Fruits", "Fruit à coque": "Fruits à coque", "Légume": "Légumes",
    "Condiment": "Sauces & condiments", "Glucide": "Féculents",
    "Plats cuisinés": "Plats cuisinés", "Fibre": "Barres & compléments",
    "Omega 3": "Barres & compléments", "Autre": "Charcuterie",
    "Bonbon-chocolat-glace-dessert": "Biscuits, gâteaux & desserts",
    "Prot": "À classer",
}
# Catégories que les règles ont le droit d'attribuer, selon l'ancienne catégorie
# (les autres origines gardent leur catégorie par défaut, sans règles).
_DESSERT = {"Glaces", "Snacks salés", "Barres & compléments", "Chocolat & confiserie", "Biscuits, gâteaux & desserts"}
AUTORISE = {
    "Bonbon-chocolat-glace-dessert": _DESSERT,
    "Prot": {"Barres & compléments", "Sandwichs & burgers", "Charcuterie", "Poisson & fruits de mer",
             "Viande & volaille", "Œufs", "Pizza", "Snacks salés"},
    "Glucide": {"Pizza", "Snacks salés", "Barres & compléments", "Sandwichs & burgers",
                "Pain & viennoiseries", "Féculents", "Biscuits, gâteaux & desserts", "Chocolat & confiserie"},
    "Plats cuisinés": {"Pizza", "Sandwichs & burgers"},
    "Légume": {"Sauces & condiments"},
    "Condiment": {"Matières grasses & crèmes", "Sauces & condiments"},
    "Autre": {"Charcuterie", "Barres & compléments"},
    "Fibre": {"Barres & compléments"}, "Omega 3": {"Barres & compléments"},
}
SECTIONS_FIXES = {"Mcdo": "Fast-food", "Quick": "Fast-food", "Burger King": "Fast-food",
                  "Melt": "Fast-food", "Planete Sushi": "Restaurant japonais"}


def categoriser(nom, origine, section):
    if nom.lower().startswith("eval "):
        return "Étalon"
    if section in SECTIONS_FIXES:
        return SECTIONS_FIXES[section]
    n = nom.lower()
    permis = AUTORISE.get(origine, set())
    for motif, cat in REGLES:
        if cat in permis and re.search(motif, n):
            return cat
    return PAR_ORIGINE.get(origine, "À classer")


# -------------------------------------------------------------------- aliments
def lire_aliments(lignes):
    aliments, rejets = [], []
    section, estimation = None, False
    for n, l in enumerate(lignes, 1):
        # Début de la zone de brouillon (blocs de calcul de menus) : on arrête.
        if col(l, 2) == "g" and str(col(l, 3)).startswith("kcal portion"):
            rejets.extend(("brouillon, ligne %d" % k, " | ".join(str(c) for c in x if c is not None))
                          for k, x in enumerate(lignes[n - 1:], n)
                          if any(c is not None for c in x))
            break
        nom = col(l, 1)
        if n == 1 or nom is None:
            continue
        nom = str(nom).strip()
        if nom.startswith("---"):
            section = nom.strip("-").strip()
            estimation = section == "Estimation"
            continue
        vals = [nombre(col(l, 2 + i)) for i in range(10)]
        if nom.lower() == "lait avoine bjorg" and any(a["nom"].lower() == nom.lower() for a in aliments):
            rejets.append(("doublon supprimé", nom))
            continue
        origine = col(l, 0)
        origine = str(origine).strip() if origine else None
        a = {"nom": nom,
             "categorie": "Estimation" if estimation else categoriser(nom, origine, section),
             "categorie_origine": origine or (section if section in SECTIONS_FIXES else None)}
        a.update(dict(zip(NUTR, vals)))
        if a["sodium"] is None and a["sel"] is not None:
            a["sodium"] = round(a["sel"] / 2.5, 4)
        a["unite_desc"] = (str(col(l, 12)).strip() if col(l, 12) else None)
        a["unite_poids"] = nombre(col(l, 13))
        aliments.append(a)
    for i, a in enumerate(aliments, 1):
        a["id"] = i
    return aliments, rejets


def total(saisies, k):
    return sum(s[k] or 0 for s in saisies)


# ------------------------------------------------------------------ historique
def lire_historique(lignes):
    """Onglet plat : Date | Nom | Poids_en_g | Kcal | Prot | Glucides | Dont sucre |
    Lipide | Dont saturés | Fibres | Sel | Dont sodium | Kcal Alcool.
    Les valeurs sont déjà celles de la ligne (pas pour 100 g)."""
    saisies, rejets = [], []
    for n, l in enumerate(lignes[1:], 2):
        date, nom = col(l, 0), col(l, 1)
        if not date or not nom:
            continue
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(date)):
            rejets.append(("historique ligne %d" % n, "date illisible : %s" % date))
            continue
        poids = nombre(col(l, 2))
        if not poids:
            rejets.append(("historique ligne %d" % n, "%s | %s | poids vide ou 0" % (date, nom)))
            continue
        brut = [col(l, 3 + i) for i in range(10)]
        note = None
        if isinstance(brut[9], str):               # commentaire tapé dans « Kcal Alcool »
            note, brut[9] = brut[9], None
        v = [nombre(x) or 0.0 for x in brut]
        if v[8] == 0 and v[7] > 0:                  # sodium absent -> sel / 2,5
            v[8] = round(v[7] / 2.5, 4)
        s = {"date": str(date), "nom": str(nom).strip(), "unite_desc": None,
             "unite_poids": None, "poids": poids}
        s.update(dict(zip(NUTR, v)))
        if note:
            s["note"] = note
        saisies.append(s)
    saisies.sort(key=lambda s: s["date"])           # stable : l'ordre dans la journée est conservé
    return saisies, rejets


# ------------------------------------------------------------------------ main
def lire_poids(lignes):
    """Onglet « Poids » : col. B = date, col. C = poids réel (kg)."""
    return [{"date": col(l, 1), "poids": nombre(col(l, 2)), "km_parcourus": None,
             "muscu": None, "tension": None, "commentaire": None}
            for l in lignes[1:]
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(col(l, 1))) and nombre(col(l, 2)) is not None]


def lire_resume(lignes):
    """Onglet « resume quotidien » : Jour | Date | Kcal total | Kcal Bouffe | Prot | Glucides |
    Dont sucre | Lipide | Dont saturés | Fibres | Sel | Dont sodium | Alcool. Kcal = hors alcool."""
    res = {}
    for l in lignes[1:]:
        date = col(l, 1)
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(date)):
            res[date] = {"date": date, "kcal_total": nombre(col(l, 2)),
                         **dict(zip(NUTR, [nombre(col(l, 3 + i)) for i in range(10)]))}
    return res


def verifier_resume(res, saisies):
    """Compare les totaux recalculés de l'historique à l'onglet résumé (sodium exclu :
    il est recalculé à l'import). Retourne les écarts et les dates propres au résumé."""
    tot = {}
    for s in saisies:
        t = tot.setdefault(s["date"], dict.fromkeys(NUTR, 0.0))
        for k in NUTR:
            t[k] += s[k] or 0
    ecarts = []
    for date, t in sorted(tot.items()):
        r = res.get(date)
        if not r:
            ecarts.append((date, "date absente du résumé", "", "", ""))
            continue
        for k in NUTR:
            if k == "sodium":
                continue
            a, b = t[k], r[k] or 0.0
            if abs(a - b) > max(0.5, 0.005 * abs(b)):
                ecarts.append((date, k, round(a, 2), round(b, 2), round(a - b, 2)))
    seuls = []
    for date, r in sorted(res.items()):
        if date in tot or not ((r["kcal"] or 0) > 0 or (r["kcal_total"] or 0) > 0):
            continue                                  # déjà dans l'historique, ou jour vide/futur
        r = dict(r)
        if abs((r.pop("kcal_total") or 0) - ((r["kcal"] or 0) + (r["kcal_alcool"] or 0))) > 0.5:
            r["incoherent"] = True
        r["partiel"] = all(r[k] is None for k in NUTR[1:])   # kcal seules : jour estimé
        seuls.append(r)
    return ecarts, seuls


NOM_ESTIM = "Estimation repas extérieur"


def completer(saisies, res):
    """Jours où le total calorique (kcal + alcool) du résumé dépasse celui de l'historique :
    on prend le plus élevé, l'excédent étant une estimation de repas à l'extérieur. On ajoute
    donc à la journée une ligne d'estimation égale à l'excédent positif de chaque champ.
    Si l'historique est le plus élevé (ou égal), il est conservé tel quel."""
    tot = {}
    for s in saisies:
        t = tot.setdefault(s["date"], dict.fromkeys(NUTR, 0.0))
        for k in NUTR:
            t[k] += s[k] or 0
    ajouts, decisions = [], {}
    for date, t in sorted(tot.items()):
        r = res.get(date)
        if not r:
            continue
        h, rr = t["kcal"] + t["kcal_alcool"], (r["kcal"] or 0) + (r["kcal_alcool"] or 0)
        tol = max(0.5, 0.005 * rr)
        if rr - h > tol:
            a = {"date": date, "nom": NOM_ESTIM, "unite_desc": None, "unite_poids": None,
                 "poids": None, "estimation": True,
                 "note": "Écart repris de l'onglet résumé quotidien (repas à l'extérieur estimés)"}
            for k in NUTR:
                d = (r[k] or 0) - t[k]
                a[k] = round(d, 2) if d > 0.5 and k != "sodium" else 0.0
            a["sodium"] = round(a["sel"] / 2.5, 4)
            ajouts.append(a)
            decisions[date] = "résumé plus élevé : écart ajouté (ligne d'estimation)"
        elif h - rr > tol:
            decisions[date] = "historique plus élevé : conservé"
        else:
            decisions[date] = "kcal identiques, écart sur les macros : historique conservé"
    return ajouts, decisions


def main():
    args = sys.argv[1:]
    src = Path(args[0] if args else "Import_legacy_20_26.ods")
    out = Path(args[1] if len(args) > 1 else "suivi_import.json")
    onglets = lire_ods(src)
    nom_hist = next(n for n in onglets if n.lower().startswith("import_legacy"))

    aliments, rejets = lire_aliments(onglets["Liste aliments"])
    saisies, rej = lire_historique(onglets[nom_hist])
    rejets += rej
    indicateurs = lire_poids(onglets["Poids"]) if "Poids" in onglets else []
    print("historique : %d lignes, %d jours, %s -> %s" % (
        len(saisies), len({s["date"] for s in saisies}), saisies[0]["date"], saisies[-1]["date"]))
    res = lire_resume(onglets["resume quotidien"]) if "resume quotidien" in onglets else {}
    ecarts, resumes_legacy = verifier_resume(res, saisies)
    print("vérification : %d écarts sur %d dates ; %d dates propres au résumé (%d kcal seules)" % (
        len({e[0] for e in ecarts}), len({s["date"] for s in saisies}),
        len(resumes_legacy), sum(r["partiel"] for r in resumes_legacy)))
    ajouts, decisions = completer(saisies, res)
    saisies += ajouts
    saisies.sort(key=lambda s: s["date"])
    print("estimations ajoutées : %d jours (+%.0f kcal au total)" % (
        len(ajouts), sum(a["kcal"] + a["kcal_alcool"] for a in ajouts)))
    for dec, n in Counter(decisions[e[0]] for e in {e[0]: e for e in ecarts}.values()).most_common():
        print("  %3d jours : %s" % (n, dec))
    print("poids : %d jours, %s -> %s" % (len(indicateurs), indicateurs[0]["date"], indicateurs[-1]["date"]))

    sauvegarde = {"schema_version": 1, "source": src.name,
                  "aliments": aliments, "menus": [], "menu_lignes": [],
                  "saisies": saisies, "indicateurs": indicateurs,
                  "resumes_legacy": resumes_legacy}
    out.write_text(json.dumps(sauvegarde, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    with open(out.with_name("categories_a_revoir.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["id", "nom", "categorie_origine", "categorie_proposee"])
        for a in sorted(aliments, key=lambda a: (a["categorie"], a["nom"].lower())):
            w.writerow([a["id"], a["nom"], a["categorie_origine"] or "", a["categorie"]])
    with open(out.with_name("verification_resume.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["date", "champ", "historique", "resume", "ecart", "decision"])
        w.writerows(e + (decisions.get(e[0], ""),) for e in ecarts)
    with open(out.with_name("rejets.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["raison", "contenu"])
        w.writerows(rejets)

    print("\n%d aliments, %d saisies, %d lignes écartées" % (len(aliments), len(saisies), len(rejets)))
    for cat, n in Counter(a["categorie"] for a in aliments).most_common():
        print("  %-30s %4d" % (cat, n))


if __name__ == "__main__":
    main()
