// Règles du jeu sur un seul téléphone, sans affichage. En ligne, les mêmes règles sont appliquées
// par le serveur (serveur/salles.sql), pour que personne ne puisse voir la carte des autres.

export function hasard(texte) {
  let h = 1779033703 ^ texte.length;
  for (let i = 0; i < texte.length; i++) {
    h = Math.imul(h ^ texte.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909) ^ h;
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function melanger(liste, r) {
  const l = [...liste];
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
  return l;
}

// Sans animé, « mot » se joue comme « personnage » et « endroit » comme « lieu », avec d'autres listes.
// Le serveur ne connaît que ces modes de base.
export const base = (mode) => ({ mot: "personnage", endroit: "lieu" })[mode] ?? mode;

export const groupes = (donnees, mode) => [...new Set(donnees[mode].map((p) => p.g))];

// Une paire « entre animés » n'est gardée que si ses deux animés sont cochés.
export function tirables(donnees, mode, choisis) {
  const connus = new Set(groupes(donnees, mode));
  const ok = (anime) => !connus.has(anime) || choisis.has(anime);
  return donnees[mode].filter((p) => choisis.has(p.g) && ok(p.a[1]) && ok(p.b[1]));
}

export const cle = (p) => p.a.join("/") + "|" + p.b.join("/");

/* ---------- Selon le nombre de joueurs (mêmes règles que serveur/salles.sql) ---------- */

export const MAX_JOUEURS = 20;
// 1 imposteur jusqu'à 6 joueurs, puis un de plus tous les 5 joueurs. À 2, il n'y en a pas : voir « duo ».
export const nbImposteurs = (n) => (n < 3 ? 0 : Math.floor((n + 3) / 5));
// En ligne, un tour compte 4 étapes au plus : au-delà de 4 joueurs, on écrit par petits groupes.
export const nbEtapes = (n) => Math.min(n, 4);

// regle : "ignore" (carte proche, il ne le sait pas), "sait" (carte proche, il le sait), "sans" (aucune carte)
// À 2 joueurs (« duo ») : la même carte ou deux cartes proches, une fois sur deux.
export function distribuer({ paquet, graine, manche, nb, mode, regle }) {
  const paire = melanger(paquet, hasard(graine))[(manche - 1) % paquet.length];
  const r = hasard(graine + ":" + manche);
  const inverse = r() < 0.5 && (base(mode) === "personnage" || nb === 2);
  const [commun, proche] = inverse ? [paire.b, paire.a] : [paire.a, paire.b];
  let premier = Math.floor(r() * nb);
  if (nb === 2) {
    const meme = r() < 0.5;
    return { forme: "duo", paire, meme, ordre: [premier, 1 - premier], cartes: [commun, meme ? commun : proche].map((mot) => ({ mot, averti: false })) };
  }
  const places = Array.from({ length: nb }, (_, i) => i);
  const imposteurs = melanger(places, r).slice(0, nbImposteurs(nb)).sort((a, b) => a - b);
  // Sans carte, un imposteur ne peut pas ouvrir la manche.
  while (regle === "sans" && imposteurs.includes(premier)) premier = (premier + 1) % nb;
  const autre = regle === "sans" ? null : proche;
  return {
    forme: "imposteur", paire, commun, autre, imposteurs,
    ordre: places.map((i) => (premier + i) % nb),
    cartes: places.map((i) => ({ mot: imposteurs.includes(i) ? autre : commun, averti: imposteurs.includes(i) && regle !== "ignore" })),
  };
}

// Imposteur jamais démasqué : 2 points. Démasqué mais il devine : 1 point. Sinon : 1 point pour chacun des autres.
export function points({ nb, imposteurs, demasques, devines }) {
  const perdus = demasques.filter((i) => !devines.includes(i)).length;
  return Array.from({ length: nb }, (_, i) => (!imposteurs.includes(i) ? perdus : !demasques.includes(i) ? 2 : devines.includes(i) ? 1 : 0));
}

// À 2 : 1 point pour avoir senti juste, 1 de plus pour avoir trouvé la carte de l'autre.
export const pointsDuo = ({ meme, avis }) => avis.map((a) => (a.meme !== meme ? 0 : !meme && a.trouve ? 2 : 1));

// Comparaison tolérante des noms : majuscules, accents, ponctuation.
export const simple = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
// « Kakashi Hatake » compte pour « Kakashi », « Todoroki » pour « Shoto Todoroki ».
export function pareil(essai, mot) {
  const a = simple(essai), b = simple(mot);
  return a !== "" && b !== "" && (a === b || (b.length >= 4 && a.includes(b)) || (a.length >= 4 && b.includes(a)));
}

/* ---------- Plus fort que ---------- */

// Les personnages de chaque animé, une fois chacun : ceux des paires (sauf « Entre animés ») et ceux réservés à ce mode.
export function equipes(donnees) {
  const l = new Map();
  for (const p of donnees.personnage) {
    if (p.g === "Entre animés") continue;
    if (!l.has(p.g)) l.set(p.g, new Map());
    for (const x of [p.a, p.b]) l.get(p.g).set(x[0], x);
  }
  for (const [g, noms] of Object.entries(donnees.duel)) for (const n of noms) l.get(g)?.set(n, [n, g]);
  return new Map([...l].map(([g, m]) => [g, [...m.values()].sort((x, y) => x[0].localeCompare(y[0], "fr"))]).filter(([, m]) => m.length >= 4));
}

// Un personnage différent chacun, et deux de plus pour garder le doute jusqu'au bout.
// Si aucun animé coché n'en a assez, plusieurs joueurs peuvent recevoir le même (doubles).
export function distribuerDuel({ equipes, animes, graine, manche, nb }) {
  const assez = animes.filter((a) => equipes.get(a).length >= nb + 2);
  const doubles = !assez.length;
  const possibles = doubles ? animes : assez;
  const anime = melanger(possibles, hasard(graine))[(manche - 1) % possibles.length];
  const persos = equipes.get(anime), r = hasard(graine + ":" + manche);
  const caches = doubles ? Array.from({ length: nb }, () => persos[Math.floor(r() * persos.length)]) : melanger(persos, r).slice(0, nb);
  return { forme: "duel", anime, persos, caches, doubles, premier: (manche - 1) % nb };
}
