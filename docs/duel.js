// Mode Duel : éléments d'écran partagés par les salles et le jeu sur un téléphone.
// Un tour : un joueur choisit un personnage, l'autre répond plus fort ou moins fort, puis on échange.
import { h, image, fiche } from "./commun.js?v=81a46f5d";
import { simple } from "./regles.js?v=81a46f5d";

export const REGLE_DUEL = "Vos personnages secrets viennent du même animé. Chacun son tour, on choisit un personnage et l'autre dit si le sien est plus fort ou moins fort. Le premier qui tombe sur le bon gagne.";

// « d'Alice », « de Hugo » ; « plus fort qu'Ace », « plus fort que Zoro »
const voyelle = (nom) => /^[aeiouàâéèêëîïôöùûü]/i.test(nom);
export const de = (nom) => (voyelle(nom) ? "d'" : "de ") + nom;
const que = (nom) => (voyelle(nom) ? "qu'" : "que ") + nom;

// À qui le tour : reste collé en haut de l'écran. moi : case de la personne qui regarde, -1 si l'écran est partagé.
export function bandeau(noms, actif, repond, moi = -1) {
  const texte = (nom, i) => {
    if (i !== actif) return i === moi ? "Toi" : nom;
    if (i === moi) return repond ? "À toi de répondre" : "C'est ton tour";
    return repond ? `${nom} répond` : `Au tour ${de(nom)}`;
  };
  const classe = (i) => (i !== actif ? "" : i === moi || moi < 0 ? "joue" : "attendu");
  return `<p class="tour" role="status">${noms.map((nom, i) => `<span class="${classe(i)}">${texte(nom, i)}</span>`).join("")}</p>`;
}

// Tout ce qu'on sait d'un personnage caché.
export const savoir = (titre, dits) => (dits.length ? `<section class="savoir"><h2>${titre}</h2><div>${[["plus", "plus fort que"], ["moins", "moins fort que"]].map(([rep, t]) => `<div class="${rep}"><h3>${t}</h3>
  <ul>${dits.filter((d) => d.rep === rep).map((d) => `<li>${h(d.nom)}</li>`).join("") || `<li class="vide">—</li>`}</ul></div>`).join("")}</div></section>` : "");
// La dernière réponse, en une phrase.
export const annonce = (qui, d) => (d ? `<p class="verdict" role="status">Le personnage ${de(qui)} est <mark class="${d.rep === "plus" ? "oui" : "non"}">${d.rep === "plus" ? "plus fort" : "moins fort"}</mark> ${que(h(d.nom))}.</p>` : "");

// geste : « choisir » quand c'est son tour, « barrer » en attendant. faits : déjà proposés, donc éliminés.
export const grille = (persos, geste, faits) => `<div class="grille ${geste}" role="group" aria-label="Personnages">${persos.map((p) => {
  const url = p[2] ?? image(p[0], p[1]), nom = h(p[0]);
  return `<button data-a="${geste}" data-v="${nom}" ${faits.has(p[0]) ? `class="barre" disabled aria-label="${nom}, déjà proposé"` : ""}>${url ? `<img src="${h(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<span>${nom}</span></button>`;
}).join("")}</div>`;

// La carte du personnage proposé : juste son nom s'il n'est pas dans la liste.
export const proposee = (persos, nom) => `<div class="macarte neutre">${fiche(persos.find((p) => p[0] === nom) ?? [nom, ""])}</div>`;

export const autreNom = `<details id="autre"><summary>Choisir quelqu'un qui n'est pas dans la liste</summary>
  <div class="ligne"><input id="autre-nom" maxlength="40" placeholder="Son nom" aria-label="Nom du personnage" autocomplete="off" data-entree="proposerAutre"><button class="gros" data-a="proposerAutre">Choisir</button></div></details>`;
// Un nom de la liste tapé à la main vaut un clic dans la grille.
export function nomSaisi(persos) {
  const t = document.getElementById("autre-nom").value.trim();
  return persos.find((p) => simple(p[0]) === simple(t))?.[0] ?? t;
}

export const barreChoix = `<div class="bas" id="choix"></div>`;
export const barreReponse = (nom) => `<div class="bas rep"><p>Ton personnage est…</p><div class="ouinon"><button class="gros plus" data-a="rep" data-v="plus">plus fort ${que(h(nom))}</button><button class="gros" data-a="rep" data-v="moins">moins fort ${que(h(nom))}</button></div></div>`;

// Montre le personnage choisi et ceux qui sont barrés sans redessiner l'écran : les images ne clignotent pas.
export function marquer(choix, barres) {
  for (const b of document.querySelectorAll(".grille button:enabled")) {
    const nom = b.dataset.v, barre = barres.has(nom), choisi = nom === choix;
    b.className = `${barre ? "barre" : ""} ${choisi ? "choisi" : ""}`;
    b.setAttribute("aria-label", nom + (barre ? ", barré" : ""));
    b.setAttribute("aria-pressed", b.dataset.a === "barrer" ? barre : choisi);
  }
  const bas = document.getElementById("choix");
  if (!bas) return;
  bas.innerHTML = choix ? `<button class="gros" data-a="proposer">Choisir ${h(choix)}</button><button class="lien" data-a="barrer" data-v="${h(choix)}">${barres.has(choix) ? "Ne plus barrer" : "Barrer"} ${h(choix)}</button>`
    : `<p class="note">Touche un personnage pour le choisir.</p>`;
}
// Après un choix, la barre du bas grandit : elle ne doit pas cacher le personnage.
export const montrerChoix = () => document.querySelector(".grille .choisi")?.scrollIntoView({ block: "nearest" });

export const devoiles = (paires) => `<dl class="reponse">${paires.map(([titre, mot]) => `<div><dt>${titre}</dt><dd>${fiche(mot)}</dd></div>`).join("")}</dl>`;
