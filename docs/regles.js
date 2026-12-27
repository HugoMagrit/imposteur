// Règles du jeu, sans affichage. Tout est calculé à partir de la graine : deux téléphones
// qui ont la même graine et le même numéro de manche obtiennent la même distribution.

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

const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

export function versLien(donnees, p) {
  const tous = groupes(donnees, p.mode);
  return b64(JSON.stringify([donnees.version, p.mode, p.regle, p.graine, p.noms, p.animes.map((a) => tous.indexOf(a))]));
}

// Renvoie la partie, "version" si la base a changé depuis, ou null si le lien est abîmé.
export function depuisLien(donnees, code) {
  try {
    const [version, mode, regle, graine, noms, ids] = JSON.parse(deb64(code));
    if (version !== donnees.version) return "version";
    if (!["personnage", "lieu"].includes(mode) || !["ignore", "sait", "sans"].includes(regle)) return null;
    if (!Array.isArray(noms) || noms.length < 3 || noms.length > 8) return null;
    const tous = groupes(donnees, mode);
    const animes = ids.map((i) => tous[i]).filter(Boolean);
    if (!tirables(donnees, mode, new Set(animes)).length) return null;
    return { mode, regle, graine: String(graine), noms: noms.map((n) => String(n).slice(0, 16)), animes };
  } catch { return null; }
}
