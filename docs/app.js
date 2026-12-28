import donnees from "./donnees.js?v=f7c88916";
import { hasard, melanger, base, tirables, cle, distribuer, distribuerDuel, points, pointsDuo, pareil, simple, MAX_JOUEURS } from "./regles.js?v=f7c88916";
import { app, h, lire, garder, afficher, liste, de, TEXTES, DESCRIPTIONS, resume, fiche, reglagesDe, garderReglages, compter, choixAnimes, choixRegle, gestesReglages,
  VERSIONS, versionDe, derniereVersion, choixVersion, questionsDe, carteImposteur, formulaireAvis, bilanDuo, pointsCommuns, EQUIPES } from "./commun.js?v=f7c88916";
import { bandeau, savoir, annonce, decouverte, choixCible, dejaDits, ecartes, grille, proposee, autreNom, nomSaisi, barreChoix, barreReponse, marquerGrille, montrerChoix, devoiles } from "./duel.js?v=f7c88916";
import { creer, rejoindre, reprendre } from "./salle.js?v=f7c88916";

const graineNeuve = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (o) => o.toString(36)).join("");

let reglages = null; // écran de préparation
let partie = null;   // partie en cours
let e = null;        // état de la manche
const nom = (i) => h(partie.noms[i]);
const tousLes = () => partie.noms.map((_, i) => i);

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
    </div>`, { creer: () => creer(accueil), rejoindre: () => rejoindre("", accueil), local: () => choisirMode(derniereVersion()) });
}

function choisirMode(version) {
  afficher(`<button class="lien" data-a="retour">Retour</button><h1>À quoi jouez-vous ?</h1>${choixVersion(version)}
    <div class="cases">
      ${VERSIONS[version].modes.map((m) => `<button class="case" data-a="mode" data-v="${m}"><strong>${TEXTES[m].titre}</strong><span>${DESCRIPTIONS[m]}</span></button>`).join("")}
    </div>`, { retour: () => accueil(), mode: preparer,
    version: (v) => { garder("version", v); choisirMode(v); app.querySelector("[name=version]:checked").focus(); } });
}

/* ---------- Préparation ---------- */

function preparer(mode) {
  reglages = { ...reglagesDe(mode), noms: lire("noms", ["", "", ""]) };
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
        ${R.noms.length > 2 ? `<button class="lien" data-a="retirer" data-v="${i}" aria-label="Retirer le joueur ${i + 1}">Retirer</button>` : ""}</li>`).join("")}</ol>
      ${R.noms.length < MAX_JOUEURS ? `<button class="lien" data-a="ajouter">Ajouter un joueur</button>` : ""}
      <p class="note" role="status">${resume(R.mode, R.noms.length, false)}</p>
    </section>
    ${choixAnimes(R)}${R.noms.length > 2 ? choixRegle(R, R.noms.length) : ""}
    <button class="gros" data-a="lancer">Commencer</button>`, {
    ...gestesReglages(R, maj),
    retour: () => choisirMode(versionDe(R.mode)),
    nom: (v, c) => { R.noms[c.dataset.v] = v; },
    ajouter: () => { R.noms.push(""); redessiner(); app.querySelectorAll(".joueurs input")[R.noms.length - 1].focus(); },
    retirer: (i) => { R.noms.splice(i, 1); redessiner(); },
    lancer,
  });
  maj();
}

function lancer() {
  const R = reglages;
  garder("noms", R.noms);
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
  const nb = partie.noms.length, commun = { graine: partie.graine, manche, nb };
  if (partie.mode === "duel") {
    const d = distribuerDuel({ equipes: EQUIPES, animes: partie.animes, ...commun });
    e = { ...d, cartes: d.caches.map((mot) => ({ mot, averti: false })), qui: d.premier, rang: 0, dits: [], trouves: new Map(), barres: {}, cible: null, choix: null, question: null };
  } else {
    e = { ...distribuer({ paquet: paquet(), mode: partie.mode, regle: partie.regle, ...commun }),
      tour: 0, dits: partie.noms.map(() => []), idees: melanger(questionsDe(partie.mode), hasard(partie.graine + "q" + manche)), idee: 0 };
    garder("vues", [...lire("vues", []).filter((k) => k !== cle(e.paire)), cle(e.paire)].slice(-400));
  }
  passer(0);
}

/* ---------- Carte secrète ---------- */

function carte(i) {
  const { mot, averti } = e.cartes[i];
  const dessous = averti ? carteImposteur(e.imposteurs.length, TEXTES[partie.mode], mot) : fiche(mot);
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

const marquer = (gains) => gains.forEach((p, i) => (partie.scores[i] += p));
const scores = () => `<h2>Scores</h2><ol class="scores">${tousLes().sort((a, b) => partie.scores[b] - partie.scores[a]).map((i) => `<li><span>${nom(i)}</span><b>${partie.scores[i]}</b></li>`).join("")}</ol>
  <button class="gros" data-a="suivante">Manche suivante</button>`;
const suivante = () => commencer(partie.manche + 1);

function passer(i) {
  const suite = i + 1 < partie.noms.length;
  afficher(`${entete()}
    <h1>${nom(i)}, à toi</h1>
    <p>Prends le téléphone et regarde ta carte sans la montrer.</p>
    ${carte(i)}
    <button class="gros" data-a="suite" disabled>${suite ? `Passer à ${nom(i + 1)}` : "Commencer la manche"}</button>`,
  { suite: () => (suite ? passer(i + 1) : table()), quitter });
  brancherCarte(() => { app.querySelector("[data-a=suite]").disabled = false; });
}

function revoir(i) {
  afficher(`${entete()}<h1>Carte ${de(nom(i))}</h1><p>Seulement ${nom(i)} regarde l'écran.</p>${carte(i)}
    <button class="gros" data-a="retour">Reprendre la manche</button>`, { retour: () => table(), quitter });
  brancherCarte();
}

/* ---------- Personnage et Lieu ---------- */

function tableau() {
  return `<div class="tableau">${e.ordre.map((i) => `<div><h3>${nom(i)}</h3>
    <ul>${e.dits[i].map((d) => d.rep === undefined ? `<li>${h(d.mot)}</li>` : `<li>${h(d.mot)} <mark class="${d.rep ? "oui" : "non"}">${d.rep ? "Oui" : "Non"}</mark></li>`).join("")}</ul>
    <button class="lien" data-a="revoir" data-v="${i}">Revoir sa carte</button></div>`).join("")}</div>`;
}

function table() {
  if (e.forme === "duel") return tableDuel();
  const duo = e.forme === "duo";
  const qui = e.ordre[e.tour % e.ordre.length];
  const communs = { quitter, revoir: (i) => revoir(+i), voter: () => (duo ? avis(0, []) : vote()) };
  const bas = `${tableau()}<div class="actions"><button class="gros creux" data-a="voter">${duo ? "Même carte, ou pas ?" : "Passer au vote"}</button></div>`;
  if (base(partie.mode) === "personnage") {
    const T = TEXTES[partie.mode];
    const dire = () => {
      const mot = app.querySelector("#mot").value.trim();
      if (mot) e.dits[qui].push({ mot });
      e.tour++; table();
    };
    afficher(`${entete()}<h1>${nom(qui)}, ${T.dire}</h1>
      <p>${duo ? `Assez précis pour comparer, assez vague pour ne pas donner ${T.secret}.` : "Assez précis pour rassurer, assez vague pour ne rien donner à l'imposteur."}</p>
      <div class="saisie"><input id="mot" data-entree="dire" maxlength="40" placeholder="Noter ${T.ledit} (facultatif)" aria-label="Noter ${T.ledit} ${de(nom(qui))}" autocomplete="off">
      <button class="gros" data-a="dire">Suivant</button></div>${bas}`, { ...communs, dire });
    return;
  }
  const autres = tousLes().filter((i) => i !== qui);
  if (!autres.includes(e.cible)) e.cible = autres.reduce((a, b) => (e.dits[b].length < e.dits[a].length ? b : a));
  const repondre = (v) => {
    const mot = app.querySelector("#question").value.trim() || "Question libre";
    e.dits[e.cible].push({ mot, rep: v === "oui" });
    e.tour++; e.idee++; e.cible = null; table();
  };
  afficher(`${entete()}<h1>${nom(qui)} pose une question${duo ? ` à ${nom(autres[0])}` : ""}</h1>
    ${duo ? "" : `<div class="choix" role="radiogroup" aria-label="À qui ?">${autres.map((i) => `<label><input type="radio" name="cible" data-c="cible" value="${i}" ${i === e.cible ? "checked" : ""}><span>à ${nom(i)}</span></label>`).join("")}</div>`}
    <div class="saisie"><textarea id="question" rows="2" maxlength="120" aria-label="Question">${h(e.idees[e.idee % e.idees.length])}</textarea>
    <button class="lien" data-a="idee">Autre idée de question</button></div>
    <div class="ouinon"><button class="gros" data-a="rep" data-v="oui">Oui</button><button class="gros" data-a="rep" data-v="non">Non</button></div>${bas}`,
  { ...communs, rep: repondre, cible: (v) => { e.cible = +v; },
    idee: () => { e.idee++; app.querySelector("#question").value = e.idees[e.idee % e.idees.length]; } });
}

/* ---------- À 2 : même carte, ou pas ? ---------- */

function avis(i, donnes) {
  const autre = 1 - i;
  let choix = null;
  const dessiner = (garde) => afficher(`${entete()}<h1>${nom(i)}, réponds en secret</h1><p>${nom(autre)} ne regarde pas l'écran.</p>
    ${formulaireAvis(partie.mode, nom(autre), choix)}${i === 0 ? `<button class="lien" data-a="retour">Reprendre la manche</button>` : ""}`, {
    quitter, retour: () => table(),
    avis: (v) => { choix = v === "true"; dessiner(true); },
    valider: () => {
      const essai = choix ? "" : app.querySelector("#essai").value.trim();
      const suite = [...donnes, { meme: choix, essai, trouve: !choix && !e.meme && pareil(essai, e.cartes[autre].mot[0]) }];
      if (i === 0) return avis(1, suite);
      marquer(pointsDuo({ meme: e.meme, avis: suite }));
      resultatDuo(suite);
    },
  }, garde);
  dessiner(false);
}

function resultatDuo(donnes, garde = false) {
  const T = TEXTES[partie.mode];
  afficher(`${entete()}<h1>${e.meme ? T.meme : T.differents}</h1>
    ${bilanDuo(e.meme, donnes.map((a, i) => ({ nom: nom(i), avis: a,
      accepter: !e.meme && a.essai && !a.trouve ? `<button class="lien" data-a="accepter" data-v="${i}">Accepter quand même sa réponse</button>` : "" })))}
    ${devoiles(e.meme ? [{ titre: "Vous aviez", mot: e.cartes[0].mot }] : e.cartes.map((c, i) => ({ titre: `${nom(i)} avait`, mot: c.mot })))}
    ${!e.meme && base(partie.mode) === "personnage" ? pointsCommuns(e.paire.c) : ""}${scores()}`, {
    quitter, suivante, accepter: (i) => { donnes[i].trouve = true; partie.scores[i]++; resultatDuo(donnes, true); } }, garde);
}

/* ---------- À partir de 3 : trouver les imposteurs ---------- */

function vote() {
  const k = e.imposteurs.length;
  if (k === 1) {
    return afficher(`${entete()}<h1>Qui est l'imposteur ?</h1>
      <p>Comptez jusqu'à trois et pointez quelqu'un du doigt. Choisissez ici celui qui a le plus de voix.</p>
      <div class="actions">${tousLes().map((i) => `<button class="gros" data-a="accuse" data-v="${i}">${nom(i)}</button>`).join("")}
        <button class="gros creux" data-a="accuse" data-v="">Égalité, personne</button></div>
      <button class="lien" data-a="retour">Reprendre la manche</button>`,
    { quitter, retour: () => table(), accuse: (v) => verdict(v === "" ? [] : [+v]) });
  }
  const accuses = new Set();
  const dessiner = (garde) => afficher(`${entete()}<h1>Qui sont les ${k} imposteurs ?</h1>
    <p>Chacun désigne ${k} joueurs. Choisissez ici les ${k} qui ont le plus de voix, ou moins en cas d'égalité.</p>
    <div class="noms">${tousLes().map((i) => `<button class="gros ${accuses.has(i) ? "" : "creux"}" data-a="accuse" data-v="${i}" aria-pressed="${accuses.has(i)}">${nom(i)}</button>`).join("")}</div>
    <button class="gros" data-a="valider">${accuses.size ? `Accuser ${liste([...accuses].map(nom))}` : "N'accuser personne"}</button>
    <button class="lien" data-a="retour">Reprendre la manche</button>`, {
    quitter, retour: () => table(), valider: () => verdict([...accuses]),
    accuse: (v) => { if (!accuses.delete(+v) && accuses.size < k) accuses.add(+v); dessiner(true); },
  }, garde);
  dessiner(false);
}

function verdict(accuses) {
  const pris = accuses.filter((i) => e.imposteurs.includes(i)), innocents = accuses.filter((i) => !e.imposteurs.includes(i));
  if (!pris.length) return resultat([]);
  const seul = pris.length === 1;
  afficher(`${entete()}<h1>${seul ? "Démasqué" : "Démasqués"}</h1>
    <p class="verdict"><strong>${liste(pris.map(nom))}</strong> ${seul ? (e.imposteurs.length > 1 ? "était un imposteur" : "était l'imposteur") : "étaient imposteurs"}.${innocents.length ? ` Mais pas ${liste(innocents.map(nom))}.` : ""}</p>
    <p>Dernière chance : ${seul ? `${nom(pris[0])}, annonce à voix haute` : "comptez jusqu'à trois et annoncez en même temps"} ${TEXTES[partie.mode].le} des autres.</p>
    <button class="gros" data-a="voir">Voir la réponse</button>`, { quitter, voir: () => resultat(pris) });
}

function resultat(demasques) {
  const k = e.imposteurs.length, libres = e.imposteurs.filter((i) => !demasques.includes(i));
  const restants = [...demasques], devines = [];
  const suite = () => {
    const zone = app.querySelector("#fin");
    if (restants.length) {
      zone.innerHTML = `<h2>${nom(restants[0])} avait trouvé ?</h2><div class="ouinon"><button class="gros" data-a="devine" data-v="oui">Oui</button><button class="gros" data-a="devine" data-v="non">Non</button></div>`;
      return;
    }
    marquer(points({ nb: partie.noms.length, imposteurs: e.imposteurs, demasques, devines }));
    zone.innerHTML = scores();
  };
  afficher(`${entete()}<h1>${demasques.length ? "La réponse" : k > 1 ? "Les imposteurs s'échappent" : "L'imposteur s'échappe"}</h1>
    ${libres.length ? `<p class="verdict">${demasques.length ? `<strong>${liste(libres.map(nom))}</strong> ${libres.length > 1 ? "s'échappent" : "s'échappe"}.` : `C'${libres.length > 1 ? "étaient" : "était"} <strong>${liste(libres.map(nom))}</strong>.`}</p>` : ""}
    ${devoiles([{ titre: "Les autres avaient", mot: e.commun }, { titre: k > 1 ? "Les imposteurs avaient" : `${nom(e.imposteurs[0])} avait`, mot: e.autre, fort: true }])}
    ${base(partie.mode) === "personnage" && e.autre ? pointsCommuns(e.paire.c) : ""}<div id="fin"></div>`,
  { quitter, suivante, devine: (v) => { const i = restants.shift(); if (v === "oui") devines.push(i); suite(); } });
  suite();
}

/* ---------- Plus fort que ---------- */

function tableDuel() {
  const deux = partie.noms.length === 2, qui = e.qui, suivant = (qui + 1) % partie.noms.length;
  const noms = tousLes().map(nom), cibles = tousLes().filter((i) => i !== qui && !e.trouves.has(i));
  if (!cibles.includes(e.cible)) e.cible = cibles.find((i) => i > qui) ?? cibles[0];
  const sur = (i) => e.dits.filter((d) => d.a === i);
  const noter = (a, x, rep) => e.dits.push({ rang: e.rang, de: qui, a, nom: x, rep });
  const revoirCartes = deux ? `<p class="outils">${[qui, cibles[0]].map((i) => `<button class="lien" data-a="revoir" data-v="${i}">Carte ${de(noms[i])}</button>`).join("")}</p>`
    : `<details id="cartes"><summary>Revoir une carte</summary><div class="noms">${noms.map((n, i) => `<button class="gros creux" data-a="revoir" data-v="${i}">${n}</button>`).join("")}</div></details>`;
  const communs = { quitter, revoir: (i) => revoir(+i) };

  if (e.question) {
    const q = e.question, trouves = e.dits.filter((d) => d.rang === e.rang && d.rep === "trouve").map((d) => d.a);
    const valider = () => { for (const i of cibles) noter(i, q.nom, q.reponses.get(i)); e.qui = suivant; e.rang++; e.choix = e.question = null; tableDuel(); };
    return afficher(`${entete()}${bandeau(noms, cibles, true, -1, suivant)}<h1>${noms[qui]} a choisi ${h(q.nom)}</h1>${decouverte(trouves, -1, nom)}
      ${cibles.length === 1 ? `<p>${noms[cibles[0]]}, dis si ton personnage est plus fort ou moins fort.</p>${proposee(e.persos, q.nom)}${barreReponse(q.nom)}`
      : `<p>${liste(cibles.map((i) => noms[i]))}, dites si votre personnage est plus fort ou moins fort.</p>${proposee(e.persos, q.nom)}
        <div class="rangees">${cibles.map((i) => `<div role="radiogroup" aria-label="Réponse ${de(noms[i])}"><strong>${noms[i]}</strong><div class="choix">${[["plus", "Plus fort"], ["moins", "Moins fort"]].map(([r, t]) => `<label class="${r}"><input type="radio" name="rep${i}" data-c="note" data-v="${i}" value="${r}" ${q.reponses.get(i) === r ? "checked" : ""}><span>${t}</span></label>`).join("")}</div></div>`).join("")}</div>
        <button class="gros" data-a="valider" ${q.reponses.size < cibles.length ? "disabled" : ""}>Valider les réponses</button>`}
      ${trouves.length ? "" : `<button class="lien" data-a="annuler">Changer de personnage</button>`}${revoirCartes}`, {
      ...communs, valider,
      rep: (r) => { q.reponses.set(cibles[0], r); valider(); },
      note: (r, c) => { q.reponses.set(+c.dataset.v, r); app.querySelector("[data-a=valider]").disabled = q.reponses.size < cibles.length; },
      annuler: () => { e.question = null; tableDuel(); },
    });
  }

  const barres = () => (e.barres[`${qui}>${e.cible}`] ??= new Set());
  const ficheCible = () => savoir(`Le personnage ${de(noms[e.cible])} est`, sur(e.cible));
  const marque = () => marquerGrille(e.choix, barres(), ecartes(e.dits, e.cible, e.doubles), deux ? "" : noms[e.cible]);
  const proposer = (x) => {
    if (!x) return;
    const pris = cibles.filter((i) => simple(x) === simple(e.caches[i][0]));
    for (const i of pris) { noter(i, e.caches[i][0], "trouve"); e.trouves.set(i, qui); partie.scores[qui]++; }
    const reste = tousLes().filter((i) => !e.trouves.has(i));
    if (reste.length > 1) { e.question = { nom: x, reponses: new Map() }; return tableDuel(); }
    if (!deux && reste.length) partie.scores[reste[0]]++;
    finDuel(reste[0]);
  };
  const regle = deux ? ` ${noms[cibles[0]]} dira si le sien est plus fort ou moins fort. Si c'est justement le sien, tu gagnes.`
    : ` Tous ceux qui sont encore cachés diront si le leur est plus fort ou moins fort. Si c'est justement celui de quelqu'un, tu marques 1 point.${e.doubles ? " Plusieurs joueurs peuvent avoir le même personnage." : ""}`;
  afficher(`${entete()}${bandeau(noms, [qui], false, -1, suivant)}${annonce(deux ? sur(qui) : e.dits, nom, deux)}
    <h1>${noms[qui]}, choisis un personnage</h1>
    <p>Animé : <strong>${h(e.anime)}</strong>.${e.dits.some((d) => d.de === qui) ? "" : regle}</p>
    ${choixCible(cibles, e.cible, nom)}<div id="fiche">${ficheCible()}</div>
    ${grille(e.persos, "choisir", dejaDits(e.dits, cibles))}${autreNom}${revoirCartes}${barreChoix}`, {
    ...communs,
    cible: (i) => { e.cible = +i; app.querySelector("#fiche").innerHTML = ficheCible(); marque(); },
    choisir: (x) => { e.choix = e.choix === x ? null : x; marque(); montrerChoix(); },
    barrer: (x) => { barres().delete(x) || barres().add(x); e.choix = null; marque(); },
    proposer: () => proposer(e.choix),
    proposerAutre: () => proposer(nomSaisi(e.persos)),
  });
  marque();
}

function finDuel(dernier) {
  const deux = partie.noms.length === 2, perdant = 1 - dernier;
  afficher(`${entete()}<h1>${deux ? `${nom(dernier)} a gagné` : dernier === undefined ? "Tous les personnages sont trouvés" : `Personne n'a trouvé ${nom(dernier)}`}</h1>
    ${deux ? `<p class="verdict">Le personnage ${de(nom(perdant))} était bien <strong>${h(e.caches[perdant][0])}</strong>.</p>` : dernier === undefined ? "" : "<p>Rester le dernier caché rapporte 1 point.</p>"}
    ${devoiles(tousLes().map((i) => ({ titre: `${nom(i)} avait`, mot: e.caches[i], fort: i === dernier, note: deux ? "" : e.trouves.has(i) ? `Trouvé par ${nom(e.trouves.get(i))}` : "Jamais trouvé" })))}
    ${scores()}`, { quitter, suivante });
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
