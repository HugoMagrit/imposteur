import donnees from "./donnees.js?v=81a46f5d";
import { hasard, melanger, tirables, cle, distribuer, distribuerDuel, points, simple } from "./regles.js?v=81a46f5d";
import { app, h, lire, garder, afficher, TEXTES, fiche, reglagesDe, garderReglages, compter, choixAnimes, choixRegle, gestesReglages, EQUIPES } from "./commun.js?v=81a46f5d";
import { REGLE_DUEL, de, bandeau, savoir, annonce, grille, proposee, autreNom, nomSaisi, barreChoix, barreReponse, marquer, montrerChoix, devoiles } from "./duel.js?v=81a46f5d";
import { creer, rejoindre, reprendre } from "./salle.js?v=81a46f5d";

const graineNeuve = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (o) => o.toString(36)).join("");

let reglages = null; // écran de préparation
let partie = null;   // partie en cours
let e = null;        // état de la manche

/* ---------- Accueil ---------- */

export function accueil(message = "") {
  partie = e = reglages = null;
  if (location.hash) history.replaceState(null, "", location.pathname);
  document.title = "L'imposteur";
  afficher(`
    <h1 class="logo">L'imposteur</h1>
    ${message ? `<p class="alerte" role="alert">${h(message)}</p>` : ""}
    <div class="cases">
      <button class="case" data-a="creer"><strong>Créer une salle</strong><span>Jouez à distance, chacun sur son écran, sans vous parler.</span></button>
      <button class="case" data-a="rejoindre"><strong>Rejoindre une salle</strong><span>Entre le code qu'un ami t'a donné.</span></button>
      <button class="case creuse" data-a="local"><strong>Un seul téléphone</strong><span>Vous êtes ensemble et vous vous le passez.</span></button>
    </div>`, { creer: () => creer(accueil), rejoindre: () => rejoindre("", accueil), local: choisirMode });
}

function choisirMode() {
  afficher(`<button class="lien" data-a="retour">Retour</button><h1>À quoi jouez-vous ?</h1>
    <div class="cases">
      <button class="case" data-a="mode" data-v="personnage"><strong>Personnage</strong><span>Tout le monde a le même, sauf un. Dites un mot chacun, trouvez l'intrus.</span></button>
      <button class="case" data-a="mode" data-v="lieu"><strong>Lieu</strong><span>L'imposteur ne sait pas où vous êtes. Posez-vous des questions pour le coincer.</span></button>
      <button class="case" data-a="mode" data-v="duel"><strong>Duel</strong><span>À deux. ${REGLE_DUEL}</span></button>
    </div>`, { retour: () => accueil(), mode: preparer });
}

/* ---------- Préparation ---------- */

function preparer(mode) {
  reglages = { ...reglagesDe(mode), noms: mode === "duel" ? lire("noms.duel", ["", ""]) : lire("noms", ["", "", ""]) };
  ecranPreparation();
}

function ecranPreparation() {
  const R = reglages;
  const maj = () => { app.querySelector("[data-a=lancer]").disabled = !compter(R); };
  const redessiner = () => { const y = scrollY; ecranPreparation(); scrollTo(0, y); };
  afficher(`
    <button class="lien" data-a="retour">Retour</button>
    <h1>${TEXTES[R.mode].titre}</h1>
    <section><h2>Joueurs</h2>
      <ol class="joueurs">${R.noms.map((n, i) => `<li><input data-i="nom" data-v="${i}" value="${h(n)}" maxlength="16" placeholder="Joueur ${i + 1}" aria-label="Nom du joueur ${i + 1}" autocomplete="off">
        ${R.noms.length > 3 ? `<button class="lien" data-a="retirer" data-v="${i}" aria-label="Retirer le joueur ${i + 1}">Retirer</button>` : ""}</li>`).join("")}</ol>
      ${R.mode !== "duel" && R.noms.length < 8 ? `<button class="lien" data-a="ajouter">Ajouter un joueur</button>` : ""}
    </section>
    ${choixAnimes(R)}${choixRegle(R)}
    <button class="gros" data-a="lancer">Commencer</button>`, {
    ...gestesReglages(R, maj),
    retour: choisirMode,
    nom: (v, c) => { R.noms[c.dataset.v] = v; },
    ajouter: () => { R.noms.push(""); redessiner(); app.querySelectorAll(".joueurs input")[R.noms.length - 1].focus(); },
    retirer: (i) => { R.noms.splice(i, 1); redessiner(); },
    lancer,
  });
  maj();
}

function lancer() {
  const R = reglages;
  garder(R.mode === "duel" ? "noms.duel" : "noms", R.noms);
  garderReglages(R);
  const pris = new Set();
  const noms = R.noms.map((n, i) => {
    const base = n.trim() || `Joueur ${i + 1}`;
    let nom = base;
    for (let k = 2; pris.has(nom.toLowerCase()); k++) nom = `${base} ${k}`;
    pris.add(nom.toLowerCase());
    return nom;
  });
  partie = { mode: R.mode, regle: R.regle, graine: graineNeuve(), noms, animes: R.tous.filter((a) => R.choisis.has(a)), scores: noms.map(() => 0) };
  commencer(1);
}

// On évite les paires déjà sorties lors des parties précédentes.
function paquet() {
  if (!partie.paquet) {
    const tout = tirables(donnees, partie.mode, new Set(partie.animes));
    const vues = new Set(lire("vues", []));
    const neuves = tout.filter((p) => !vues.has(cle(p)));
    partie.paquet = neuves.length ? neuves : tout;
  }
  return partie.paquet;
}

function commencer(manche) {
  partie.manche = manche;
  if (partie.mode === "duel") {
    const d = distribuerDuel({ equipes: EQUIPES, animes: partie.animes, graine: partie.graine, manche });
    e = { ...d, cartes: d.caches.map((mot) => ({ mot, averti: false })), tour: d.premier, dits: [[], []], barres: [new Set(), new Set()], choix: null, question: null };
    return passer(0);
  }
  e = { ...distribuer({ paquet: paquet(), graine: partie.graine, manche, nb: partie.noms.length, mode: partie.mode, regle: partie.regle }),
    tour: 0, dits: partie.noms.map(() => []), idees: melanger(donnees.questions, hasard(partie.graine + "q" + manche)), idee: 0 };
  garder("vues", [...lire("vues", []).filter((k) => k !== cle(e.paire)), cle(e.paire)].slice(-150));
  passer(0);
}

/* ---------- Carte secrète ---------- */

function carte(i) {
  const { mot, averti } = e.cartes[i];
  const T = TEXTES[partie.mode];
  const dessous = averti
    ? `<em>Tu es l'imposteur</em>${mot ? fiche(mot) : `<i>${T.rien} Bluffe, écoute, et devine celui des autres.</i>`}`
    : fiche(mot);
  return `<button class="carte" id="carte" aria-label="Carte secrète : maintiens appuyé pour la voir">
    <span class="dessus">Maintiens appuyé pour voir</span><span class="dessous" hidden>${dessous}</span></button>`;
}

function brancherCarte(vue) {
  const c = app.querySelector("#carte");
  const dessous = c.querySelector(".dessous");
  const montrer = (oui) => {
    c.classList.toggle("ouverte", oui);
    dessous.hidden = !oui;
    if (oui) vue?.();
  };
  c.addEventListener("pointerdown", (ev) => { try { c.setPointerCapture(ev.pointerId); } catch { /* sans gravité */ } montrer(true); });
  for (const t of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) c.addEventListener(t, () => montrer(false));
  c.addEventListener("keydown", (ev) => { if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); montrer(true); } });
  c.addEventListener("keyup", () => montrer(false));
  c.addEventListener("contextmenu", (ev) => ev.preventDefault());
}
document.addEventListener("visibilitychange", () => { if (document.hidden) app.querySelector("#carte")?.blur(); });

const entete = () => `<p class="manche"><span>Manche ${partie.manche}</span><button class="lien" data-a="quitter">Quitter</button></p>`;
const quitter = () => { if (confirm("Quitter la partie ?")) accueil(); };

function passer(i) {
  const nom = partie.noms[i], suite = partie.noms[i + 1];
  afficher(`${entete()}
    <h1>${h(nom)}, à toi</h1>
    <p>Prends le téléphone et regarde ta carte sans la montrer.</p>
    ${carte(i)}
    <button class="gros" data-a="suite" disabled>${suite ? `Passer à ${h(suite)}` : "Commencer la manche"}</button>`,
  { suite: () => (suite ? passer(i + 1) : table()), quitter });
  brancherCarte(() => { app.querySelector("[data-a=suite]").disabled = false; });
}

function revoir(i) {
  afficher(`${entete()}<h1>Carte ${de(h(partie.noms[i]))}</h1><p>Seulement ${h(partie.noms[i])} regarde l'écran.</p>${carte(i)}
    <button class="gros" data-a="retour">Reprendre la manche</button>`, { retour: table, quitter });
  brancherCarte();
}

/* ---------- Duel sur un seul téléphone ---------- */

function tableDuel() {
  const qui = e.tour % 2, autre = 1 - qui;
  const noms = partie.noms.map(h), barres = e.barres[qui];
  const communs = { quitter, revoir: (i) => revoir(+i) };
  const carteDe = (i, texte) => `<button class="lien" data-a="revoir" data-v="${i}">${texte}</button>`;
  if (e.question) {
    return afficher(`${entete()}${bandeau(noms, autre, true)}<h1>${noms[qui]} a choisi ${h(e.question)}</h1>
      <p>${noms[autre]}, dis si ton personnage est plus fort ou moins fort.</p>
      ${proposee(e.persos, e.question)}${barreReponse(e.question)}
      <p class="outils">${carteDe(autre, "Revoir ma carte")}<button class="lien" data-a="annuler">Changer de personnage</button></p>`, {
      ...communs,
      annuler: () => { e.question = null; tableDuel(); },
      rep: (rep) => { e.dits[autre].push({ nom: e.question, rep }); e.tour++; e.question = e.choix = null; tableDuel(); },
    });
  }
  const proposer = (nom) => {
    if (!nom) return;
    if (simple(nom) === simple(e.caches[autre][0])) { partie.scores[qui]++; return finDuel(qui); }
    e.question = nom; tableDuel();
  };
  const marque = () => marquer(e.choix, barres);
  afficher(`${entete()}${bandeau(noms, qui, false)}${annonce(noms[qui], e.dits[qui].at(-1))}
    <h1>${noms[qui]}, choisis un personnage</h1>
    <p>Animé : <strong>${h(e.anime)}</strong>.${e.dits[autre].length ? "" : ` ${noms[autre]} dira si le sien est plus fort ou moins fort. Si c'est justement le sien, tu gagnes.`}</p>
    ${savoir(`Le personnage ${de(noms[autre])} est`, e.dits[autre])}
    ${grille(e.persos, "choisir", new Set(e.dits[autre].map((d) => d.nom)))}${autreNom}
    <p class="outils">${[qui, autre].map((i) => carteDe(i, `Carte ${de(noms[i])}`)).join("")}</p>${barreChoix}`, {
    ...communs,
    choisir: (n) => { e.choix = e.choix === n ? null : n; marque(); montrerChoix(); },
    barrer: (n) => { barres.delete(n) || barres.add(n); e.choix = null; marque(); },
    proposer: () => proposer(e.choix),
    proposerAutre: () => proposer(nomSaisi(e.persos)),
  });
  marque();
}

function finDuel(gagnant) {
  afficher(`${entete()}<h1>${h(partie.noms[gagnant])} a gagné</h1>
    <p class="verdict">Le personnage ${de(h(partie.noms[1 - gagnant]))} était bien <strong>${h(e.caches[1 - gagnant][0])}</strong>.</p>
    ${devoiles(partie.noms.map((n, i) => [`${h(n)} avait`, e.caches[i]]))}
    <h2>Scores</h2><ol class="scores">${partie.noms.map((n, i) => `<li><span>${h(n)}</span><b>${partie.scores[i]}</b></li>`).join("")}</ol>
    <button class="gros" data-a="suivante">Manche suivante</button>`, { quitter, suivante: () => commencer(partie.manche + 1) });
}

/* ---------- Manche sur un seul téléphone ---------- */

function tableau() {
  return `<div class="tableau">${e.ordre.map((i) => `<div><h3>${h(partie.noms[i])}</h3>
    <ul>${e.dits[i].map((d) => d.rep === undefined ? `<li>${h(d.mot)}</li>` : `<li>${h(d.mot)} <mark class="${d.rep ? "oui" : "non"}">${d.rep ? "Oui" : "Non"}</mark></li>`).join("")}</ul>
    <button class="lien" data-a="revoir" data-v="${i}">Revoir sa carte</button></div>`).join("")}</div>`;
}

function table() {
  if (partie.mode === "duel") return tableDuel();
  const nb = partie.noms.length;
  const qui = e.ordre[e.tour % nb];
  const communs = { quitter, revoir: (i) => revoir(+i), voter: vote };
  const bas = `${tableau()}<div class="actions"><button class="gros creux" data-a="voter">Passer au vote</button></div>`;
  if (partie.mode === "personnage") {
    const dire = () => {
      const mot = app.querySelector("#mot").value.trim();
      if (mot) e.dits[qui].push({ mot });
      e.tour++; table();
    };
    afficher(`${entete()}<h1>${h(partie.noms[qui])}, dis un mot</h1>
      <p>Assez précis pour rassurer, assez vague pour ne rien donner à l'imposteur.</p>
      <div class="saisie"><input id="mot" data-entree="dire" maxlength="40" placeholder="Noter le mot (facultatif)" aria-label="Mot de ${h(partie.noms[qui])}" autocomplete="off">
      <button class="gros" data-a="dire">Suivant</button></div>${bas}`, { ...communs, dire });
    return;
  }
  const autres = partie.noms.map((_, i) => i).filter((i) => i !== qui);
  if (!autres.includes(e.cible)) e.cible = autres.reduce((a, b) => (e.dits[b].length < e.dits[a].length ? b : a));
  const repondre = (v) => {
    const mot = app.querySelector("#question").value.trim() || "Question libre";
    e.dits[e.cible].push({ mot, rep: v === "oui" });
    e.tour++; e.idee++; e.cible = null; table();
  };
  afficher(`${entete()}<h1>${h(partie.noms[qui])} pose une question</h1>
    <div class="choix" role="radiogroup" aria-label="À qui ?">${autres.map((i) => `<label><input type="radio" name="cible" data-c="cible" value="${i}" ${i === e.cible ? "checked" : ""}><span>à ${h(partie.noms[i])}</span></label>`).join("")}</div>
    <div class="saisie"><textarea id="question" rows="2" maxlength="120" aria-label="Question">${h(e.idees[e.idee % e.idees.length])}</textarea>
    <button class="lien" data-a="idee">Autre idée de question</button></div>
    <div class="ouinon"><button class="gros" data-a="rep" data-v="oui">Oui</button><button class="gros" data-a="rep" data-v="non">Non</button></div>${bas}`,
  { ...communs, rep: repondre, cible: (v) => { e.cible = +v; },
    idee: () => { e.idee++; app.querySelector("#question").value = e.idees[e.idee % e.idees.length]; } });
}

function vote() {
  afficher(`${entete()}<h1>Qui est l'imposteur ?</h1>
    <p>Comptez jusqu'à trois et pointez quelqu'un du doigt. Choisissez ici celui qui a le plus de voix.</p>
    <div class="actions">${partie.noms.map((n, i) => `<button class="gros" data-a="accuse" data-v="${i}">${h(n)}</button>`).join("")}
      <button class="gros creux" data-a="accuse" data-v="-1">Égalité, personne</button></div>
    <button class="lien" data-a="retour">Reprendre la manche</button>`,
  { quitter, retour: table, accuse: (v) => verdict(+v) });
}

function verdict(accuse) {
  const nom = h(partie.noms[e.imposteur]);
  if (accuse !== e.imposteur) return resultat(false);
  afficher(`${entete()}<h1>Démasqué</h1>
    <p class="verdict"><strong>${nom}</strong> était l'imposteur.</p>
    <p>Dernière chance pour ${nom} : annonce à voix haute ${TEXTES[partie.mode].le} des autres.</p>
    <button class="gros" data-a="voir">Voir la réponse</button>`, { quitter, voir: () => resultat(true) });
}

const reponse = () => `<dl class="reponse"><div><dt>Les autres avaient</dt><dd>${fiche(e.commun)}</dd></div>
  <div class="impo"><dt>${h(partie.noms[e.imposteur])} avait</dt><dd>${e.autre ? fiche(e.autre) : "<b>Rien</b>"}</dd></div></dl>
  ${partie.mode === "personnage" && e.autre && e.paire.c ? `<p>Leurs points communs : ${h(e.paire.c)}.</p>` : ""}`;

function resultat(demasque) {
  const nom = h(partie.noms[e.imposteur]);
  const finir = (devine) => {
    points({ nb: partie.noms.length, imposteur: e.imposteur, demasque, devine }).forEach((p, i) => (partie.scores[i] += p));
    const zone = app.querySelector("#fin");
    const classement = partie.noms.map((n, i) => [n, partie.scores[i]]).sort((a, b) => b[1] - a[1]);
    zone.innerHTML = `<h2>Scores</h2><ol class="scores">${classement.map(([n, s]) => `<li><span>${h(n)}</span><b>${s}</b></li>`).join("")}</ol>
      <button class="gros" data-a="suivante">Manche suivante</button>`;
  };
  afficher(`${entete()}<h1>${demasque ? "La réponse" : "L'imposteur s'échappe"}</h1>
    ${demasque ? "" : `<p class="verdict">C'était <strong>${nom}</strong>.</p>`}
    ${reponse()}
    <div id="fin">${demasque ? `<h2>${nom} avait trouvé ?</h2><div class="ouinon"><button class="gros" data-a="devine" data-v="oui">Oui</button><button class="gros" data-a="devine" data-v="non">Non</button></div>` : ""}</div>`,
  { quitter, devine: (v) => finir(v === "oui"), suivante: () => commencer(partie.manche + 1) });
  if (!demasque) finir(false);
}

/* ---------- Démarrage ---------- */

function demarrer() {
  const code = location.hash.slice(1).toUpperCase();
  if (!code) return accueil();
  if (!/^[A-Z]{5}$/.test(code)) return accueil("Ce lien n'est plus valable. Crée une salle ou demande un nouveau lien.");
  reprendre(code, accueil);
}
addEventListener("hashchange", () => { if (location.hash) demarrer(); });
demarrer();
