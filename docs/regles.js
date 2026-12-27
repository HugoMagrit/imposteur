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

export const groupes = (donnees, mode) => [...new Set(donnees[mode].map((p) => p.g))];

// Une paire « entre animés » n'est gardée que si ses deux animés sont cochés.
export function tirables(donnees, mode, choisis) {
  const connus = new Set(groupes(donnees, mode));
  const ok = (anime) => !connus.has(anime) || choisis.has(anime);
  return donnees[mode].filter((p) => choisis.has(p.g) && ok(p.a[1]) && ok(p.b[1]));
}

export const cle = (p) => p.a.join("/") + "|" + p.b.join("/");

// regle : "ignore" (mot proche, il ne le sait pas), "sait" (mot proche, il le sait), "sans" (aucun mot)
export function distribuer({ paquet, graine, manche, nb, mode, regle }) {
  const paire = melanger(paquet, hasard(graine))[(manche - 1) % paquet.length];
  const r = hasard(graine + ":" + manche);
  const inverse = mode === "personnage" && r() < 0.5;
  const commun = inverse ? paire.b : paire.a;
  const autre = regle === "sans" ? null : inverse ? paire.a : paire.b;
  const imposteur = Math.floor(r() * nb);
  let premier = Math.floor(r() * nb);
  // Sans mot, l'imposteur ne peut pas ouvrir la manche.
  if (regle === "sans" && premier === imposteur) premier = (premier + 1) % nb;
  return {
    paire, commun, autre, imposteur,
    ordre: Array.from({ length: nb }, (_, i) => (premier + i) % nb),
    cartes: Array.from({ length: nb }, (_, i) => ({
      mot: i === imposteur ? autre : commun,
      averti: i === imposteur && regle !== "ignore",
    })),
  };
}

export function points({ nb, imposteur, demasque, devine }) {
  return Array.from({ length: nb }, (_, i) =>
    i === imposteur ? (!demasque ? 2 : devine ? 1 : 0) : demasque && !devine ? 1 : 0);
}

/* ---------- Duel ---------- */

// Comparaison tolérante des noms : majuscules, accents, ponctuation.
export const simple = (nom) => nom.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

// Les personnages de chaque animé, une fois chacun : ceux des paires (sauf « Entre animés ») et ceux réservés au duel.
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

export function distribuerDuel({ equipes, animes, graine, manche }) {
  const anime = melanger(animes, hasard(graine))[(manche - 1) % animes.length];
  const persos = equipes.get(anime);
  const caches = melanger(persos, hasard(graine + ":" + manche)).slice(0, 2);
  return { anime, persos, caches, premier: (manche - 1) % 2 };
}
