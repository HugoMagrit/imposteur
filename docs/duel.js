// Mode « Plus fort que » : éléments d'écran partagés par les salles et le jeu sur un téléphone.
// Un tour : un joueur choisit un personnage, tous ceux qui sont encore cachés disent si le leur est plus fort ou moins fort.
// dits : ce qui a été dit en public, dans l'ordre. { rang, de, a, nom, rep } : au tour rang, « de » a choisi « nom » ; le
// personnage de « a » est plus fort (plus), moins fort (moins), ou c'est justement lui (trouve). parti : « a » a quitté la partie.
import { h, image, fiche, liste, de, que } from "./commun.js?v=52462989";
import { simple } from "./regles.js?v=52462989";

const marque = (rep) => `<mark class="${rep}">${{ plus: "plus fort", moins: "moins fort", trouve: "trouvé" }[rep]}</mark>`;

// À qui le tour : reste collé en haut de l'écran. actifs : cases de ceux qu'on attend. moi : case de la personne
// qui regarde, -1 si l'écran est partagé. suivant : à plus de deux, case de celui qui choisira ensuite.
export function bandeau(noms, actifs, repond, moi, suivant) {
  const aMoi = actifs.includes(moi), qui = actifs.map((i) => noms[i]);
  const texte = aMoi ? (repond ? "À toi de répondre" : "C'est ton tour") : !repond ? `Au tour ${de(qui[0] ?? "")}`
    : `${qui.length > 3 ? `${qui.length} joueurs` : liste(qui)} ${qui.length > 1 ? "répondent" : "répond"}`;
  const actif = `<span class="${aMoi || moi < 0 ? "joue" : "attendu"}">${texte}</span>`;
  const autre = (i) => (i === moi ? "Toi" : noms[i]);
  return `<p class="tour" role="status">${noms.length === 2 ? noms.map((_, i) => (actifs.includes(i) ? actif : `<span>${autre(i)}</span>`)).join("")
    : `${actif}${suivant >= 0 ? `<span>Ensuite : ${suivant === moi ? "toi" : noms[suivant]}</span>` : ""}`}</p>`;
}

// Tout ce qu'on sait d'un personnage caché. dits : seulement ceux qui le concernent.
export function savoir(titre, dits) {
  const noms = (rep) => [...new Set(dits.filter((d) => d.rep === rep).map((d) => d.nom))];
  if (!noms("plus").length && !noms("moins").length) return "";
  return `<section class="savoir"><h2>${titre}</h2><div>${[["plus", "plus fort que"], ["moins", "moins fort que"]].map(([rep, t]) => `<div class="${rep}"><h3>${t}</h3>
  <ul>${noms(rep).map((x) => `<li>${h(x)}</li>`).join("") || `<li class="vide">—</li>`}</ul></div>`).join("")}</div></section>`;
}

// Ce que le dernier tour a appris : une phrase à deux, une liste au-delà. nom(i) : nom du joueur i, déjà protégé.
export function annonce(dits, nom, deux) {
  const d = dits.findLast((x) => x.rep !== "parti"), partis = dits.slice(dits.indexOf(d) + 1);
  let texte = "";
  if (d && deux) texte = `<p>Le personnage ${de(nom(d.a))} est ${marque(d.rep)} ${que(h(d.nom))}.</p>`;
  else if (d) {
    const qui = (rep) => liste(dits.filter((x) => x.rang === d.rang && x.rep === rep).map((x) => nom(x.a)));
    texte = `<p>${nom(d.de)} a choisi <strong>${h(d.nom)}</strong></p><ul>${["trouve", "plus", "moins"].filter(qui).map((rep) => `<li>${marque(rep)} ${qui(rep)}</li>`).join("")}</ul>`;
  }
  texte += partis.map((x) => `<p>${nom(x.a)} a quitté la partie : c'était ${h(x.nom)}.</p>`).join("");
  return texte && `<div class="verdict annonce" role="status">${texte}</div>`;
}
// Pendant les réponses : le personnage choisi était celui de quelqu'un.
export const decouverte = (trouves, moi, nom) => (!trouves.length ? "" : `<p class="verdict" role="status">${trouves.includes(moi) ? "C'était ton personnage !" : `C'était le personnage ${liste(trouves.map((i) => de(nom(i))))}.`}</p>`);

// À plusieurs, on cherche quelqu'un à la fois : sa fiche, et les personnages qu'on barre pour lui.
export const choixCible = (cibles, cible, nom) => (cibles.length < 2 ? "" : `<section><h2>Qui cherches-tu ?</h2>
  <div class="choix" role="radiogroup" aria-label="Qui cherches-tu ?">${cibles.map((i) => `<label><input type="radio" name="cible" data-c="cible" value="${i}" ${i === cible ? "checked" : ""}><span>${nom(i)}</span></label>`).join("")}</div></section>`);

// Personnages auxquels tous ceux qu'on cherche se sont déjà comparés : inutile de les choisir à nouveau.
export const dejaDits = (dits, cibles) => new Set(dits.map((d) => d.nom).filter((x) => cibles.every((i) => dits.some((d) => d.a === i && d.nom === x))));
// Personnages éliminés d'office pour la cible : elle s'y est comparée, ou c'est celui d'un joueur découvert.
export const ecartes = (dits, cible, doubles) => new Set(dits.filter((d) => d.a === cible || (!doubles && (d.rep === "trouve" || d.rep === "parti"))).map((d) => d.nom));

// geste : « choisir » quand c'est son tour, « barrer » en attendant. faits : voir dejaDits.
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
// barres : barrés à la main ; doffice : voir ecartes ; pour : nom de la personne cherchée, vide à deux.
export function marquerGrille(choix, barres, doffice, pour) {
  for (const b of document.querySelectorAll(".grille button:enabled")) {
    const nom = b.dataset.v, barre = barres.has(nom) || doffice.has(nom), choisi = nom === choix;
    b.className = `${barre ? "barre" : ""} ${choisi ? "choisi" : ""}`;
    b.setAttribute("aria-label", nom + (barre ? ", barré" : ""));
    b.setAttribute("aria-pressed", b.dataset.a === "barrer" ? barre : choisi);
  }
  const bas = document.getElementById("choix");
  if (!bas) return;
  const barrer = doffice.has(choix) ? "" : `<button class="lien" data-a="barrer" data-v="${h(choix)}">${barres.has(choix) ? "Ne plus barrer" : "Barrer"} ${h(choix)}${pour ? ` pour ${pour}` : ""}</button>`;
  bas.innerHTML = choix ? `<button class="gros" data-a="proposer">Choisir ${h(choix)}</button>${barrer}` : `<p class="note">Touche un personnage pour le choisir.</p>`;
}
// Après un choix, la barre du bas grandit : elle ne doit pas cacher le personnage.
export const montrerChoix = () => document.querySelector(".grille .choisi")?.scrollIntoView({ block: "nearest" });

// cartes : { titre, mot, note, fort }
export const devoiles = (cartes) => `<dl class="reponse ${cartes.length > 4 ? "serre" : ""}">${cartes.map((c) => `<div class="${c.fort ? "fort" : ""}"><dt>${c.titre}</dt><dd>${c.mot ? fiche(c.mot) : "<b>Rien</b>"}${c.note ? `<small>${c.note}</small>` : ""}</dd></div>`).join("")}</dl>`;
