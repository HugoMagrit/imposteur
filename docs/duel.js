// Mode Duel : éléments d'écran partagés par les salles et le jeu sur un téléphone.
import { h, image, fiche } from "./commun.js";

const REPONSES = [["plus", "Plus fort que"], ["moins", "Moins fort que"], ["egal", "À égalité avec"], ["rate", "Ce n'est pas"]];

// Ce qu'on sait d'un personnage caché. dits : questions et tentatives le concernant.
export function savoir(titre, dits) {
  const colonnes = REPONSES.map(([r, t]) => [r, t, dits.filter((d) => d.rep === r)]).filter(([r, , l]) => l.length || r === "plus" || r === "moins");
  return `<section class="savoir"><h2>${titre}</h2><div>${colonnes.map(([r, t, l]) => `<div class="${r}"><h3>${t}</h3><ul>${l.map((d) => `<li>${h(d.nom)}</li>`).join("") || `<li class="vide">Personne</li>`}</ul></div>`).join("")}</div></section>`;
}

export const grille = (persos, choix, barres) => `<div class="grille" role="group" aria-label="Personnages">${persos.map((p) => {
  const url = p[2] ?? image(p[0], p[1]);
  return `<button data-a="choisir" data-v="${h(p[0])}" class="${barres.has(p[0]) ? "barre" : ""}" aria-pressed="${choix === p[0]}" ${barres.has(p[0]) ? `aria-label="${h(p[0])}, barré"` : ""}>${url ? `<img src="${h(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<span>${h(p[0])}</span></button>`;
}).join("")}</div>`;

// Barre d'actions du personnage choisi, collée en bas de l'écran.
export function barreActions(choix, barres, monTour) {
  if (!choix) return `<div class="bas"><p class="note">${monTour ? "Choisis un personnage dans la liste." : "En attendant, tu peux barrer des personnages."}</p></div>`;
  return `<div class="bas">${monTour ? `<button class="gros" data-a="demander">Plus fort que ${h(choix)} ?</button><button class="gros creux" data-a="deviner">C'est ${h(choix)} !</button>` : ""}
    <button class="${monTour ? "lien" : "gros creux"}" data-a="barrer">${barres.has(choix) ? "Ne plus barrer" : "Barrer"} ${h(choix)}</button></div>`;
}

export const autreNom = `<details id="autre"><summary>Comparer avec quelqu'un qui n'est pas dans la liste</summary>
  <div class="ligne"><input id="autre-nom" maxlength="40" placeholder="Son nom" aria-label="Nom du personnage" autocomplete="off" data-entree="demanderAutre"><button class="gros" data-a="demanderAutre">Demander</button></div></details>`;

export const boutonsReponse = (egalite) => `<div class="votes">${egalite ? "" : `<div class="ouinon"><button class="gros" data-a="rep" data-v="plus">Plus fort</button><button class="gros" data-a="rep" data-v="moins">Moins fort</button></div>`}
  <button class="gros creux" data-a="rep" data-v="egal">À égalité</button></div>`;

export const devoiles = (paires) => `<dl class="reponse">${paires.map(([titre, mot]) => `<div><dt>${titre}</dt><dd>${fiche(mot)}</dd></div>`).join("")}</dl>`;

// La barre d'actions grandit quand on choisit : le personnage ne doit pas passer dessous.
export const montrerChoix = () => document.querySelector(".grille [aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
