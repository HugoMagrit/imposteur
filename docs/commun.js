// Affichage et réglages partagés par le jeu sur un téléphone et le jeu en ligne.
import donnees from "./donnees.js?v=81a46f5d";
import { groupes, tirables, equipes } from "./regles.js?v=81a46f5d";

export const app = document.getElementById("app");
export const h = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
export const lire = (k, defaut) => { try { return JSON.parse(localStorage.getItem("imposteur." + k)) ?? defaut; } catch { return defaut; } };
export const garder = (k, v) => { try { localStorage.setItem("imposteur." + k, JSON.stringify(v)); } catch { /* navigation privée */ } };

let actions = {};
// garde : même écran redessiné (partie en ligne), on conserve la saisie, le curseur et la position.
export function afficher(html, gestes = {}, garde = false) {
  const actif = document.activeElement?.id;
  const champs = garde ? [...app.querySelectorAll("input[id], textarea[id]")].map((c) => [c.id, c.value, c.selectionStart, c.selectionEnd]) : [];
  const ouverts = garde ? [...app.querySelectorAll("details[open]")].map((d) => d.id) : [];
  const y = scrollY;
  app.innerHTML = html;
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

export const TEXTES = {
  personnage: { titre: "Personnage", le: "le personnage", ton: "Ton personnage", rien: "Tu n'as aucun personnage." },
  lieu: { titre: "Lieu", le: "le lieu", ton: "Ton lieu", rien: "Tu n'as aucun lieu." },
  duel: { titre: "Duel", le: "le personnage", ton: "Ton personnage", rien: "" },
};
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
  duel: [["ignore", ""]], // pas d'imposteur dans ce mode
};

export const image = (nom, anime) => donnees.images[nom + "|" + anime] ?? "";
// Nom, animé et image d'une carte. Sans image (ou si elle ne charge pas), le nom suffit.
export function fiche(mot, balise = "b") {
  const url = mot[2] ?? image(mot[0], mot[1]);
  return `${url ? `<img src="${h(url)}" alt="" referrerpolicy="no-referrer">` : ""}<span class="nom"><${balise}>${h(mot[0])}</${balise}><i>${h(mot[1])}</i></span>`;
}
addEventListener("error", (ev) => { if (ev.target.tagName === "IMG") ev.target.remove(); }, true);

export function reglagesDe(mode) {
  const tous = mode === "duel" ? [...EQUIPES.keys()] : groupes(donnees, mode);
  const memo = lire("reglages." + mode, {});
  const exclus = new Set(memo.exclus ?? ({ lieu: ["Vie réelle"], duel: ["Death Note"] }[mode] ?? []));
  return { mode, tous, regle: REGLES[mode].some(([r]) => r === memo.regle) ? memo.regle : REGLES[mode][0][0],
    tours: memo.tours ?? 2, choisis: new Set(tous.filter((a) => !exclus.has(a))) };
}
export const garderReglages = (R) => garder("reglages." + R.mode, { regle: R.regle, tours: R.tours, exclus: R.tous.filter((a) => !R.choisis.has(a)) });
export const compter = (R) => (R.mode === "duel" ? R.choisis.size : tirables(donnees, R.mode, R.choisis).length);
export const texteCompte = (R) => { const n = compter(R); return n ? (R.mode === "duel" ? "Un animé est tiré au sort parmi ceux que tu as cochés." : `${n} ${R.mode === "lieu" ? "lieux" : "paires"} dans la pioche.`) : "Coche au moins un animé pour jouer."; };

export const choixAnimes = (R) => `<section><h2>Animés</h2>
  <p class="outils"><button class="lien" data-a="tout">Tout cocher</button><button class="lien" data-a="rien">Tout décocher</button></p>
  <div class="choix">${R.tous.map((a) => `<label><input type="checkbox" data-c="anime" value="${h(a)}" ${R.choisis.has(a) ? "checked" : ""}><span>${h(a)}</span></label>`).join("")}</div>
  <p id="compte" role="status">${texteCompte(R)}</p></section>`;
export const choixRegle = (R) => (R.mode === "duel" ? "" : `<section><h2>L'imposteur</h2>
  <div class="regles">${REGLES[R.mode].map(([v, t]) => `<label><input type="radio" name="regle" data-c="regle" value="${v}" ${R.regle === v ? "checked" : ""}><span>${t}</span></label>`).join("")}</div></section>`);
// Gestes des deux blocs ci-dessus ; apres() est appelé à chaque changement.
export const gestesReglages = (R, apres) => {
  const cocher = (tout) => { R.choisis = new Set(tout ? R.tous : []); app.querySelectorAll("[data-c=anime]").forEach((c) => (c.checked = tout)); maj(); };
  const maj = () => { app.querySelector("#compte").textContent = texteCompte(R); apres(); };
  return { anime: (v, c) => { c.checked ? R.choisis.add(v) : R.choisis.delete(v); maj(); }, tout: () => cocher(true), rien: () => cocher(false),
    regle: (v) => { R.regle = v; apres(); } };
};
