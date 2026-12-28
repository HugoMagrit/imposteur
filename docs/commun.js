// Affichage et réglages partagés par le jeu sur un téléphone et le jeu en ligne.
import donnees from "./donnees.js?v=f7c88916";
import { base, groupes, tirables, equipes, nbImposteurs } from "./regles.js?v=f7c88916";

export const app = document.getElementById("app");
export const h = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
export const lire = (k, defaut) => { try { return JSON.parse(localStorage.getItem("imposteur." + k)) ?? defaut; } catch { return defaut; } };
export const garder = (k, v) => { try { localStorage.setItem("imposteur." + k, JSON.stringify(v)); } catch { /* navigation privée */ } };

// Espaces insécables dans le texte (pas dans les balises ni les champs) : un « ? » ou un guillemet ne reste jamais seul à la ligne.
const insecable = (html) => html.replace(/(<textarea[^>]*)?>[^<]+/g, (t, champ) => (champ ? t : t.replace(/ (?=[?!:;»])/g, "\u00a0").replace(/« /g, "«\u00a0")));

let actions = {};
// garde : même écran redessiné (partie en ligne), on conserve la saisie, le curseur et la position.
export function afficher(html, gestes = {}, garde = false) {
  const actif = garde ? document.activeElement?.id : null;
  const champs = (garde ? [...app.querySelectorAll("input[id], textarea[id]")] : []).map((c) => [c.id, c.value, c.selectionStart, c.selectionEnd]);
  const ouverts = garde ? [...app.querySelectorAll("details[open]")].map((d) => d.id) : [];
  const y = scrollY;
  app.innerHTML = insecable(html);
  actions = gestes;
  for (const [id, v, a, b] of champs) {
    const c = document.getElementById(id);
    if (!c) continue;
    c.value = v;
    if (id === actif) { c.focus({ preventScroll: true }); c.setSelectionRange?.(a, b); }
  }
  for (const id of ouverts) document.getElementById(id)?.setAttribute("open", "");
  scrollTo(0, garde ? y : 0);
  if (!garde) {
    const titre = app.querySelector("h1");
    if (titre) { titre.tabIndex = -1; titre.focus({ preventScroll: true }); }
  }
}
app.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-a]");
  if (b && !b.disabled) actions[b.dataset.a]?.(b.dataset.v, b);
});
app.addEventListener("change", (ev) => { const c = ev.target; if (c.dataset.c) actions[c.dataset.c]?.(c.value, c); });
app.addEventListener("input", (ev) => { const c = ev.target; if (c.dataset.i) actions[c.dataset.i]?.(c.value, c); });
app.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing && ev.target.dataset.entree) { ev.preventDefault(); actions[ev.target.dataset.entree]?.(); }
});

export const liste = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`);
// « d'Alice », « de Hugo » ; « plus fort qu'Ace », « plus fort que Zoro »
const voyelle = (nom) => /^[aeiouàâéèêëîïôöùûü]/i.test(nom);
export const de = (nom) => (voyelle(nom) ? "d'" : "de ") + nom;
export const que = (nom) => (voyelle(nom) ? "qu'" : "que ") + nom;

/* ---------- Les deux versions du jeu : avec ou sans animé ---------- */

export const VERSIONS = { anime: { titre: "Animé", modes: ["personnage", "lieu", "duel"] }, sans: { titre: "Sans animé", modes: ["mot", "endroit"] } };
export const versionDe = (mode) => (VERSIONS.sans.modes.includes(mode) ? "sans" : "anime");
// Le même mode dans l'autre version. « Plus fort que » n'existe qu'avec les animés.
export const dansVersion = (mode, version) => VERSIONS[version].modes.find((m) => base(m) === base(mode)) ?? VERSIONS[version].modes[0];
// La dernière version choisie sur cet appareil.
export const derniereVersion = () => { const v = lire("version", "anime"); return VERSIONS[v] ? v : "anime"; };
const THEMES = new Set([...groupes(donnees, "mot"), ...groupes(donnees, "endroit")]);
export const carteSansAnime = (mot) => THEMES.has(mot[1]);
export const questionsDe = (mode) => (versionDe(mode) === "sans" ? donnees.questions : [...donnees.questions, ...donnees.questionsAnime]);

const LIEU = { titre: "Lieu", le: "le lieu", ton: "Ton lieu", rien: "Tu n'as aucun lieu.", meme: "Le même lieu", differents: "Deux lieux différents", proches: "le même lieu, soit deux lieux proches", pareil: "Même lieu, ou pas ?", dit: "question", dits: "Questions" };
// dit : ce que chacun écrit à son tour. Avec un mot secret, c'est un indice, pour ne pas confondre les deux.
export const TEXTES = {
  personnage: { titre: "Personnage", le: "le personnage", ton: "Ton personnage", rien: "Tu n'as aucun personnage.", meme: "Le même personnage", differents: "Deux personnages différents", proches: "le même personnage, soit deux personnages proches", pareil: "Même personnage, ou pas ?", secret: "ton personnage", dire: "dis un mot", dit: "mot", ledit: "le mot", dits: "Mots" },
  mot: { titre: "Mot secret", le: "le mot secret", ton: "Ton mot secret", rien: "Tu n'as aucun mot secret.", meme: "Le même mot", differents: "Deux mots différents", proches: "le même mot, soit deux mots proches", pareil: "Même mot, ou pas ?", secret: "ton mot secret", dire: "donne un indice", dit: "indice", ledit: "l'indice", dits: "Indices" },
  lieu: LIEU,
  endroit: LIEU,
  duel: { titre: "Plus fort que", le: "le personnage", ton: "Ton personnage", rien: "" },
};
export const DESCRIPTIONS = {
  personnage: "Tout le monde a le même, sauf l'imposteur. Dites un mot chacun et trouvez l'intrus.",
  mot: "Tout le monde a le même mot, sauf l'imposteur. Donnez un indice chacun et trouvez l'intrus.",
  lieu: "L'imposteur ne sait pas où vous êtes. Posez-vous des questions pour le coincer.",
  endroit: "L'imposteur ne sait pas où vous êtes. Posez-vous des questions pour le coincer.",
  duel: "Vos personnages secrets viennent du même animé. Chacun son tour, on choisit un personnage et les autres disent si le leur est plus fort ou moins fort.",
};
// Comment le mode se joue à n joueurs, en une ou deux phrases.
export function resume(mode, n, enLigne) {
  if (n < 2) return "";
  if (mode === "duel") return n === 2 ? "À 2 : le premier qui tombe sur le personnage de l'autre gagne."
    : `À ${n} : tomber sur le personnage de quelqu'un rapporte 1 point. Le dernier que personne n'a trouvé en gagne 1 aussi.`;
  if (n === 2) return `À 2 : vous avez soit ${TEXTES[mode].proches}. À la fin, chacun dit ce qu'il en pense.`;
  const k = nbImposteurs(n);
  return `À ${n} : ${k} imposteur${k > 1 ? "s" : ""}.${enLigne && n > 4 ? " Vous écrivez par petits groupes, en même temps." : ""}`;
}
export const EQUIPES = equipes(donnees);
export const REGLES = {
  personnage: [
    ["ignore", "Il a un personnage proche et ne sait pas qu'il est l'imposteur"],
    ["sait", "Il a un personnage proche et sait qu'il est l'imposteur"],
    ["sans", "Il n'a aucun personnage"],
  ],
  lieu: [
    ["sans", "Il n'a aucun lieu et doit bluffer"],
    ["sait", "Il a un lieu proche et sait qu'il est l'imposteur"],
    ["ignore", "Il a un lieu proche et ne sait pas qu'il est l'imposteur"],
  ],
  mot: [
    ["ignore", "Il a un mot proche et ne sait pas qu'il est l'imposteur"],
    ["sait", "Il a un mot proche et sait qu'il est l'imposteur"],
    ["sans", "Il n'a aucun mot"],
  ],
  duel: [["ignore", ""]], // pas d'imposteur dans ce mode
};
REGLES.endroit = REGLES.lieu;

export const image = (nom, anime) => donnees.images[nom + "|" + anime] ?? "";
// Nom, animé et image d'une carte. Sans image (ou si elle ne charge pas), le nom suffit. Sans animé, juste le mot.
export function fiche(mot, balise = "b") {
  const url = mot[2] ?? image(mot[0], mot[1]);
  return `${url ? `<img src="${h(url)}" alt="" referrerpolicy="no-referrer">` : ""}<span class="nom"><${balise}${/[^\s-]{11}/.test(mot[0]) ? ' class="long"' : ""}>${h(mot[0])}</${balise}>${carteSansAnime(mot) ? "" : `<i>${h(mot[1])}</i>`}</span>`;
}
addEventListener("error", (ev) => { if (ev.target.tagName === "IMG") ev.target.remove(); }, true);

export function reglagesDe(mode) {
  const tous = mode === "duel" ? [...EQUIPES.keys()] : groupes(donnees, mode);
  const memo = lire("reglages." + mode, {});
  const exclus = new Set(memo.exclus ?? ({ lieu: ["Vie réelle"], duel: ["Death Note"] }[mode] ?? []));
  return { mode, tous, regle: REGLES[mode].some(([r]) => r === memo.regle) ? memo.regle : REGLES[mode][0][0],
    tours: memo.tours ?? 2, choisis: new Set(tous.filter((a) => !exclus.has(a))) };
}
export const garderReglages = (R) => {
  garder("version", versionDe(R.mode));
  garder("reglages." + R.mode, { regle: R.regle, tours: R.tours, exclus: R.tous.filter((a) => !R.choisis.has(a)) });
};
export const compter = (R) => (R.mode === "duel" ? R.choisis.size : tirables(donnees, R.mode, R.choisis).length);
export const texteCompte = (R) => { const n = compter(R); return n ? (R.mode === "duel" ? "Un animé est tiré au sort parmi ceux que tu as cochés." : `${n} ${base(R.mode) === "lieu" ? "lieux" : "paires"} dans la pioche.`) : `Coche au moins un ${versionDe(R.mode) === "sans" ? "thème" : "animé"} pour jouer.`; };

export const choixVersion = (version) => `<div class="choix deux" role="radiogroup" aria-label="Version du jeu">${Object.entries(VERSIONS).map(([v, { titre }]) => `<label><input type="radio" name="version" data-c="version" value="${v}" ${v === version ? "checked" : ""}><span>${titre}</span></label>`).join("")}</div>`;
export const choixAnimes = (R) => `<section><h2>${versionDe(R.mode) === "sans" ? "Thèmes" : "Animés"}</h2>
  <p class="outils"><button class="lien" data-a="tout">Tout cocher</button><button class="lien" data-a="rien">Tout décocher</button></p>
  <div class="choix">${R.tous.map((a) => `<label><input type="checkbox" data-c="anime" value="${h(a)}" ${R.choisis.has(a) ? "checked" : ""}><span>${h(a)}</span></label>`).join("")}</div>
  <p id="compte" role="status">${texteCompte(R)}</p></section>`;
export const choixRegle = (R, n) => (R.mode === "duel" ? "" : `<section><h2>L'imposteur${n < 3 ? ", à partir de 3 joueurs" : ""}</h2>
  <div class="regles">${REGLES[R.mode].map(([v, t]) => `<label><input type="radio" name="regle" data-c="regle" value="${v}" ${R.regle === v ? "checked" : ""}><span>${t}</span></label>`).join("")}</div></section>`);
// Gestes des deux blocs ci-dessus ; apres() est appelé à chaque changement.
export const gestesReglages = (R, apres) => {
  const cocher = (tout) => { R.choisis = new Set(tout ? R.tous : []); app.querySelectorAll("[data-c=anime]").forEach((c) => (c.checked = tout)); maj(); };
  const maj = () => { app.querySelector("#compte").textContent = texteCompte(R); apres(); };
  return { anime: (v, c) => { c.checked ? R.choisis.add(v) : R.choisis.delete(v); maj(); }, tout: () => cocher(true), rien: () => cocher(false),
    regle: (v) => { R.regle = v; apres(); } };
};

export const carteImposteur = (k, T, mot) => `<em>${k > 1 ? `Tu es l'un des ${k} imposteurs` : "Tu es l'imposteur"}</em>${mot ? fiche(mot) : `<i>${T.rien} Bluffe, observe, et devine celui des autres.</i>`}`;

// À 2 joueurs : même carte ou pas ? choix vaut true, false ou null (pas encore répondu).
export const formulaireAvis = (mode, autre, choix) => {
  const T = TEXTES[mode];
  const bouton = (valeur, texte) => `<button class="gros ${choix === valeur ? "" : "creux"}" data-a="avis" data-v="${valeur}" aria-pressed="${choix === valeur}">${texte}</button>`;
  return `<div class="votes">${bouton(true, T.meme)}${bouton(false, T.differents)}</div>
    ${choix === false ? `<div class="saisie"><label for="essai">${T.le[0].toUpperCase() + T.le.slice(1)} ${de(autre)}, d'après toi (1 point de plus si c'est ça)</label>
      <input id="essai" maxlength="60" placeholder="Facultatif" autocomplete="off" data-entree="valider"></div>` : ""}
    <button class="gros" data-a="valider" ${choix === null ? "disabled" : ""}>Valider</button>`;
};

// À 2 joueurs, fin de manche : ce que chacun avait répondu. joueurs : { nom, avis, accepter (bouton éventuel) }
export const bilanDuo = (meme, joueurs) => `<ul class="bilan">${joueurs.map(({ nom, avis: a, accepter }) => `<li><p><strong>${nom}</strong> ${!a ? "n'a pas répondu." : a.meme === meme ? "a raison." : "a tort."}${a?.essai ? ` Sa réponse : « ${h(a.essai)} »${a.trouve ? ", trouvé." : "."}` : ""}</p>${accepter ?? ""}</li>`).join("")}</ul>`;

export const pointsCommuns = (c) => (c ? `<p>Leurs points communs : ${h(c)}.</p>` : "");
