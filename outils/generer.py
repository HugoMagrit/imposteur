"""Lit la base du coffre Obsidian et génère docs/donnees.js.
Usage : python outils/generer.py [dossier 30-Ressources/Imposteur]"""
import hashlib, json, re, sys, unicodedata
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent


def trouver_base():
    if len(sys.argv) > 1:
        return Path(sys.argv[1])
    trouves = list((RACINE.parent / "Obsidian").glob("*/30-Ressources/Imposteur"))
    if not trouves:
        sys.exit("Base introuvable : Documents\\Claude\\Obsidian\\<coffre>\\30-Ressources\\Imposteur")
    return trouves[0]


def propriete(texte, cle):
    m = re.search(rf"^{cle}:\s*(.+)$", texte.split("\n---", 1)[0], re.M)
    return m.group(1).strip() if m else ""


def nettoyer(cellule):
    cellule = re.sub(r"\[\[(?:[^\]|]*\\?\|)?([^\]|]+)\]\]", r"\1", cellule)
    return cellule.replace("**", "").strip()


def lire_tableau(texte):
    """Lignes de données des tableaux Markdown (l'en-tête et le séparateur sont sautés)."""
    lignes = [l.strip() for l in texte.splitlines()]
    rangs = []
    for i, ligne in enumerate(lignes):
        separateur = re.fullmatch(r"\|[|\s:\-]+", ligne)
        avant_separateur = i + 1 < len(lignes) and re.fullmatch(r"\|[|\s:\-]+", lignes[i + 1])
        if not ligne.startswith("|") or separateur or avant_separateur:
            continue
        # les | échappés (liens Obsidian avec alias) ne séparent pas les colonnes
        cellules = [nettoyer(c) for c in re.split(r"(?<!\\)\|", ligne)[1:]]
        rangs.append((cellules + ["", "", ""])[:3])
    return rangs


def lire_parties(texte):
    """Découpe une note en parties : [(titre, contenu)] pour chaque « ## Titre »."""
    l = re.split(r"^##[ \t]+(.+?)[ \t]*$", texte, flags=re.M)
    return [(unicodedata.normalize("NFC", nettoyer(t)), c) for t, c in zip(l[1::2], l[2::2])]


def lire_puces(texte):
    return [p for l in texte.splitlines() if re.match(r"[-*] ", l) and (p := nettoyer(l[2:]))]


def lire_duel(texte):
    """Puces de la partie « Personnages du duel » d'une note d'animé."""
    return [n for titre, contenu in lire_parties(texte) if titre == "Personnages du duel" for n in lire_puces(contenu)]


def simple(nom):
    """Même comparaison que le jeu : sans majuscules, accents ni ponctuation."""
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", nom.lower()))


def nom_et_anime(cellule, defaut):
    m = re.fullmatch(r"(.+?)\s*\(([^()]+)\)", cellule)
    return [m.group(1), m.group(2)] if m and defaut is None else [cellule, defaut or ""]


def verifier_cle():
    """Le site est public : on refuse de publier sans clé, ou avec une clé secrète."""
    m = re.search(r'CLE\s*=\s*"([^"]*)"', (RACINE / "docs" / "config.js").read_text(encoding="utf-8-sig"))
    cle = m.group(1).strip() if m else ""
    if cle.startswith("sb_secret_"):
        sys.exit("STOP : docs\\config.js contient la clé SECRÈTE. Remplace-la par la clé « publishable » (sb_publishable_...). Rien n'a été publié.")
    if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{20,}", cle):
        sys.exit("Il manque la clé Supabase dans docs\\config.js : remplace COLLE_ICI par la clé « publishable » (sb_publishable_...). Rien n'a été publié.")


def versionner():
    """Ajoute ?v=... aux fichiers du site, différent à chaque nouveauté. Sans ça, les navigateurs gardent
    les anciens dix minutes, ou mélangent anciens et nouveaux, et la page reste blanche."""
    docs = RACINE / "docs"
    fichiers = [docs / "index.html", docs / "style.css", *sorted(docs.glob("*.js"))]
    textes = [re.sub(r"\.(js|css)\?v=\w+", r".\1", f.read_bytes().decode("utf-8")) for f in fichiers]
    version = hashlib.sha256("".join(textes).replace("\r", "").encode()).hexdigest()[:8]
    for f, texte in zip(fichiers, textes):
        texte = re.sub(r'((?:from "\./|src="|href=")\w+\.(?:js|css))"', rf'\1?v={version}"', texte)
        if texte.encode("utf-8") != f.read_bytes():
            f.write_bytes(texte.encode("utf-8"))


def main():
    verifier_cle()
    base = trouver_base()
    personnages, lieux, questions, vus, notes, images, duel = [], [], [], set(), [], {}, {}
    mots, endroits, questions_anime = [], [], []  # version sans animé, et questions réservées aux animés
    for note in base.rglob("*.md"):
        texte = note.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
        if propriete(texte, "type") == "imposteur":
            ordre = propriete(texte, "ordre")
            notes.append((int(ordre) if ordre.isdigit() else 999, unicodedata.normalize("NFC", note.stem), texte))
    for _, nom, texte in sorted(notes):
        mode = propriete(texte, "mode")
        if mode == "questions":
            questions += lire_puces(re.split(r"^## ", texte, maxsplit=1, flags=re.M)[0])
            for titre, contenu in lire_parties(texte):
                (questions_anime if "animé" in titre.lower() else questions).extend(lire_puces(contenu))
        elif mode in ("mot", "endroit"):
            for theme, contenu in lire_parties(texte):
                for a, b, _ in lire_tableau(contenu):
                    cle = (mode, frozenset((simple(a), simple(b))))
                    if not simple(a) or not simple(b) or len(cle[1]) < 2 or cle in vus or max(len(a), len(b)) > 60:
                        print(f"  ! {nom}, {theme} : ligne ignorée (case vide, trop longue ou paire en double) : {a} / {b}")
                        continue
                    vus.add(cle)
                    if mode == "mot":
                        mots.append(dict(g=theme, a=[a, theme], b=[b, theme], c=""))
                        continue
                    for x, y in ((a, b), (b, a)):  # chacun des deux lieux peut sortir, une seule fois
                        if (mode, simple(x)) not in vus:
                            vus.add((mode, simple(x)))
                            endroits.append(dict(g=theme, a=[x, theme], b=[y, theme], c=""))
        elif mode == "personnage":
            for a, b, commun in lire_tableau(texte):
                defaut = None if nom == "Entre animés" else nom
                a, b = nom_et_anime(a, defaut), nom_et_anime(b, defaut)
                cle = frozenset((tuple(a), tuple(b)))
                if not a[0] or not b[0] or len(cle) < 2 or cle in vus:
                    print(f"  ! {nom} : ligne ignorée (nom manquant ou paire en double) : {a[0]} / {b[0]}")
                    continue
                vus.add(cle)
                personnages.append(dict(g=nom, a=a, b=b, c=commun))
            pris = {simple(x[0]) for p in personnages if p["g"] == nom for x in (p["a"], p["b"])}
            for perso in lire_duel(texte):
                if not simple(perso) or simple(perso) in pris or len(perso) > 40:
                    print(f"  ! {nom} : personnage du duel ignoré (en double ou nom trop long) : {perso}")
                    continue
                pris.add(simple(perso))
                duel.setdefault(nom, []).append(perso)
        elif mode == "images":
            for perso, anime, image in lire_tableau(texte):
                url = re.search(r"https://[^)\s]+", image)
                if url:
                    images[f"{perso}|{anime}"] = url.group(0)
        elif mode == "lieu":
            for lieu, anime, proche in lire_tableau(texte):
                if not lieu or not anime or not proche or proche == lieu or (lieu, anime) in vus:
                    print(f"  ! {nom} : ligne ignorée (case vide ou lieu en double) : {lieu}")
                    continue
                vus.add((lieu, anime))
                lieux.append(dict(g=anime, a=[lieu, anime], b=[proche, anime], c=""))
    if not all((personnages, lieux, questions, mots, endroits)):
        sys.exit("Il manque des personnages, des mots, des lieux ou des questions : rien n'a été modifié.")
    animes = {p["g"] for p in personnages + lieux}
    if pris := {p["g"] for p in mots + endroits} & animes:
        sys.exit(f"Un thème sans animé porte le nom d'un animé : renomme-le ({', '.join(sorted(pris))}). Rien n'a été modifié.")
    noms = {f"{n}|{a}" for p in personnages for n, a in (p["a"], p["b"])} | {f"{n}|{a}" for a, l in duel.items() for n in l}
    images = {k: v for k, v in sorted(images.items()) if k in noms}
    for k in sorted(noms - images.keys()):
        print(f"  ! sans image : {k.replace('|', ' (')})")
    donnees = dict(personnage=personnages, lieu=lieux, questions=questions, questionsAnime=questions_anime, images=images, duel=duel, mot=mots, endroit=endroits)
    version = hashlib.sha256(json.dumps(donnees, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:6]
    donnees = dict(version=version, **donnees)
    (RACINE / "docs" / "donnees.js").write_text(
        "// Généré depuis le coffre Obsidian par outils/generer.py : ne pas modifier à la main.\nexport default "
        + json.dumps(donnees, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8", newline="\n")
    versionner()
    print(f"Avec animé : {len(personnages)} paires de personnages, {sum(map(len, duel.values()))} personnages en plus pour le duel, {len(lieux)} lieux, {len(images)} images.")
    print(f"Sans animé : {len(mots)} paires de mots, {len(endroits)} lieux. Questions : {len(questions)}, plus {len(questions_anime)} avec les animés (version {version}).")


main()
