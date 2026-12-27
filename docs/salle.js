// Jeu en ligne : la salle est tenue par le serveur, l'écran la relit régulièrement.
import donnees from "./donnees.js?v=81a46f5d";
import { tirables, melanger } from "./regles.js?v=81a46f5d";
import { URL_API, CLE } from "./config.js?v=81a46f5d";
import { app, h, lire, garder, afficher, TEXTES, REGLES, fiche, image, reglagesDe, garderReglages, compter, choixAnimes, choixRegle, gestesReglages, EQUIPES } from "./commun.js?v=81a46f5d";
import { REGLE_DUEL, de, bandeau, savoir, annonce, grille, proposee, autreNom, nomSaisi, barreChoix, barreReponse, marquer, montrerChoix, devoiles } from "./duel.js?v=81a46f5d";

const MESSAGES = {
  SALLE_INCONNUE: "Cette salle n'existe pas ou a été fermée. Vérifie le code.",
  JOUEUR_INCONNU: "Tu ne fais plus partie de cette salle.",
  SALLE_PLEINE: "Cette salle est pleine : 8 joueurs maximum.",
  TROP_DE_SALLES: "Trop de salles sont ouvertes. Réessaie plus tard.",
  NOM_VIDE: "Écris ton nom.",
  TEXTE_VIDE: "Écris quelque chose avant d'envoyer.",
  MOT_INTERDIT: "Tu ne peux pas écrire le nom qui est sur ta carte.",
  TROIS_JOUEURS: "Il faut au moins trois joueurs connectés.",
  DEUX_JOUEURS: "Le duel se joue à deux : il faut exactement deux joueurs connectés.",
  PAS_HOTE: "Seul l'hôte de la salle peut faire ça.",
  PAS_TON_TOUR: "Ce n'est pas ton tour.",
  BASE_ANCIENNE: "La base en ligne n'est pas à jour : il faut relancer serveur/salles.sql dans Supabase.",
  RESEAU: "Le serveur ne répond pas. Vérifie ta connexion, puis réessaie.",
};

async function appeler(nom, args) {
  let rep;
  try {
    rep = await fetch(`${URL_API}/rest/v1/rpc/imposteur_${nom}`, {
      method: "POST", headers: { apikey: CLE, "Content-Type": "application/json" }, body: JSON.stringify(args), signal: AbortSignal.timeout(12000),
    });
  } catch { throw new Error("RESEAU"); }
  const texte = await rep.text();
  let corps = null;
  try { corps = texte ? JSON.parse(texte) : null; } catch { /* page d'erreur */ }
  if (corps?.code === "PGRST202") throw new Error("BASE_ANCIENNE"); // fonction inconnue du serveur
  if (!rep.ok) throw new Error(MESSAGES[corps?.message] ? corps.message : rep.status >= 500 || !corps ? "RESEAU" : "REFUSE");
  return corps;
}
const expliquer = (err) => MESSAGES[err.message] ?? "Action impossible : la partie a avancé entre-temps.";

let S = null;       // { code, jeton }
let v = null;       // dernier état reçu
let R = null;       // réglages (hôte)
let sortie = null;  // retour à l'accueil
let duel = { manche: "", choix: null, barres: new Set() }; // choix et personnages barrés, propres à cet écran
let minuteur = 0, lecture = 0, erreur = "", coupure = false, idees = [], cible = null, ecran = "";

/* ---------- Entrer dans une salle ---------- */

function formulaire({ titre, texte, code, bouton, envoi }, retour) {
  sortie = retour;
  const envoyer = async () => {
    const b = app.querySelector("[data-a=envoyer]"), alerte = app.querySelector("#alerte");
    const nom = app.querySelector("#nom").value.trim();
    garder("nom", nom);
    b.disabled = true; alerte.textContent = "";
    try {
      const s = await envoi(nom, app.querySelector("#code")?.value ?? "");
      ouvrir(s);
    } catch (err) { alerte.textContent = expliquer(err); b.disabled = false; }
  };
  afficher(`<button class="lien" data-a="retour">Retour</button><h1>${titre}</h1><p>${texte}</p>
    <section class="saisie">
      ${code === null ? "" : `<label for="code">Code de la salle</label><input id="code" class="code" value="${h(code)}" maxlength="5" autocomplete="off" autocapitalize="characters" spellcheck="false" data-entree="envoyer">`}
      <label for="nom">Ton nom</label><input id="nom" value="${h(lire("nom", ""))}" maxlength="16" autocomplete="off" data-entree="envoyer">
    </section>
    <p id="alerte" class="alerte" role="alert"></p>
    <button class="gros" data-a="envoyer">${bouton}</button>`, { retour: () => retour(), envoyer });
  app.querySelector(code === "" ? "#code" : "#nom").focus();
}

export const creer = (retour) => formulaire({
  titre: "Créer une salle", texte: "Tu recevras un code à envoyer à tes amis.", code: null, bouton: "Créer la salle",
  envoi: (nom) => appeler("creer", { p_nom: nom }),
}, retour);

export const rejoindre = (code, retour) => formulaire({
  titre: "Rejoindre une salle", texte: "Choisis le nom que les autres verront.", code, bouton: "Rejoindre",
  envoi: (nom, c) => appeler("rejoindre", { p_code: c.trim().toUpperCase(), p_nom: nom }),
}, retour);

// Ouverture par un lien, ou page rechargée en pleine partie.
export function reprendre(code, retour) {
  sortie = retour;
  const s = lire("salle", null);
  if (s?.code === code) ouvrir(s); else rejoindre(code, retour);
}

function ouvrir(s) {
  S = s; v = null; R = null; erreur = ""; ecran = ""; cible = null;
  garder("salle", s);
  history.replaceState(null, "", "#" + s.code);
  afficher(`<h1>Salle ${h(s.code)}</h1><p>Connexion…</p>`);
  relire();
}

function fermer(message = "") {
  clearTimeout(minuteur); lecture++;
  S = v = null;
  garder("salle", null);
  sortie(message);
}

/* ---------- Lecture de l'état ---------- */

async function relire() {
  clearTimeout(minuteur);
  const n = ++lecture, moi = S;
  let delai = document.hidden ? 6000 : 1500;
  try {
    const r = await appeler("voir", { p_code: S.code, p_jeton: S.jeton, p_h: v?.h ?? "" });
    if (n !== lecture || S !== moi) return;
    const retabli = coupure;
    coupure = false;
    if (r.phase) { v = r; v.mode_manche ??= v.mode; dessiner(); } else if (retabli) dessiner();
  } catch (err) {
    if (n !== lecture || S !== moi) return;
    if (err.message === "SALLE_INCONNUE" || err.message === "JOUEUR_INCONNU") return fermer(expliquer(err));
    if (!coupure) { coupure = true; if (v) dessiner(); else afficher(`<h1>Salle ${h(S.code)}</h1><p class="alerte">${MESSAGES.RESEAU} Nouvel essai en cours.</p><button class="lien" data-a="quitter">Retour à l'accueil</button>`, { quitter: () => fermer() }); }
    delai = 4000;
  }
  minuteur = setTimeout(relire, delai);
}
document.addEventListener("visibilitychange", () => { if (S && !document.hidden) relire(); });

async function faire(nom, args = {}, bouton) {
  if (bouton) bouton.disabled = true;
  erreur = "";
  try { await appeler(nom, { p_code: S.code, p_jeton: S.jeton, ...args }); }
  catch (err) {
    erreur = expliquer(err);
    if (bouton) bouton.disabled = false;
    dessiner();
    app.querySelector("[role=alert]")?.scrollIntoView({ block: "center" });
    return false;
  }
  await relire();
  return true;
}

/* ---------- Écrans ---------- */

const nom = (id) => h(v.joueurs.find((j) => j.id === id)?.nom ?? "Parti");
const hote = () => v.moi === v.hote;
const vider = (id) => { const c = document.getElementById(id); if (c) c.value = ""; };

function entete() {
  return `<p class="manche"><span>Salle <b class="code">${h(v.code)}</b></span><button class="lien" data-a="quitter">Quitter</button></p>
    ${coupure ? `<p class="alerte" role="status">Connexion perdue. Nouvel essai en cours.</p>` : ""}${erreur ? `<p class="alerte" role="alert">${h(erreur)}</p>` : ""}`;
}

function maCarte() {
  if (!v.dedans) return `<p class="note">La manche a commencé sans toi. Tu joueras à la prochaine.</p>`;
  const T = TEXTES[v.mode_manche], c = v.carte;
  return `<div class="macarte" aria-label="${T.ton}">${c.averti ? "<em>Tu es l'imposteur</em>" : ""}${c.mot ? fiche(c.mot) : `<i>${T.rien} Bluffe, observe, et devine celui des autres.</i>`}</div>`;
}

function tableau(actif) {
  return `<div class="tableau">${v.ordre.map((id) => `<div class="${id === actif ? "actif" : ""}"><h3>${nom(id)}${id === v.moi ? " (toi)" : ""}</h3>
    <ul>${v.dits.filter((d) => (v.mode_manche === "lieu" ? d.a : d.de) === id).map((d) => v.mode_manche === "lieu"
      ? `<li><small>${nom(d.de)} demande</small> ${h(d.texte)} <mark class="${d.oui ? "oui" : "non"}">${d.oui ? "Oui" : "Non"}</mark></li>` : `<li>${h(d.texte)}</li>`).join("")}</ul></div>`).join("")}</div>`;
}

const discussion = () => `<section class="discussion"><h2>Discussion</h2>
  <ul id="fil">${v.messages.map((m) => `<li><b>${h(m.nom)}</b> ${h(m.texte)}</li>`).join("") || `<li class="vide">Aucun message.</li>`}</ul>
  <div class="ligne"><input id="message" maxlength="200" placeholder="Écrire un message" aria-label="Message" autocomplete="off" data-entree="message"><button class="gros" data-a="message">Envoyer</button></div></section>`;

const attente = (texte, passer) => `<p class="note" role="status">${texte}</p>${hote() ? `<button class="lien" data-a="passer">${passer}</button>` : ""}`;

function reglagesHote(ouvert) {
  if (!hote()) {
    const exclus = v.reglages.animes;
    return `<section><h2>Réglages</h2><p>Mode ${TEXTES[v.mode].titre}${v.mode === "duel" ? `, à deux. ${REGLE_DUEL}` : `, ${v.tours} tour${v.tours > 1 ? "s" : ""}. ${REGLES[v.mode].find(([r]) => r === v.regle)[1].replace(/^Il/, "L'imposteur")}.`}</p>
      ${exclus?.length ? `<p>Animés : ${exclus.map(h).join(", ")}.</p>` : ""}</section>`;
  }
  const corps = `<section><h2>Mode</h2><div class="choix deux">${["personnage", "lieu", "duel"].map((m) => `<label><input type="radio" name="mode" data-c="mode" value="${m}" ${R.mode === m ? "checked" : ""}><span>${TEXTES[m].titre}</span></label>`).join("")}</div>${R.mode === "duel" ? `<p>${REGLE_DUEL}</p>` : ""}</section>
    ${choixAnimes(R)}${choixRegle(R)}
    ${R.mode === "duel" ? "" : `<section><h2>${R.mode === "lieu" ? "Questions" : "Mots"} par joueur</h2><div class="choix">${[1, 2, 3, 4].map((n) => `<label><input type="radio" name="tours" data-c="tours" value="${n}" ${R.tours === n ? "checked" : ""}><span>${n}</span></label>`).join("")}</div></section>`}`;
  return ouvert ? corps : `<details id="reglages"><summary>Changer les réglages</summary>${corps}</details>`;
}

function lancement() {
  const la = v.joueurs.filter((j) => j.la).length;
  if (!hote()) return `<p class="note" role="status">${nom(v.hote)} lance la ${v.manche ? "manche suivante" : "partie"}.</p>`;
  const n = `${la} pour l'instant`;
  const manque = R.mode === "duel" ? (la === 2 ? "" : `Le duel se joue à deux : il faut exactement deux joueurs connectés (${n}).`)
    : la < 3 ? `Il faut au moins trois joueurs connectés (${n}).${la === 2 ? " À deux, choisis le mode Duel." : ""}` : "";
  return `<button class="gros" data-a="lancer" ${manque || !compter(R) ? "disabled" : ""}>${v.manche ? "Manche suivante" : "Lancer la partie"}</button>
    ${manque ? `<p class="note" role="status">${manque}</p>` : ""}`;
}

const listeJoueurs = (scores) => `<ol class="scores">${[...v.joueurs].sort((a, b) => (scores ? b.score - a.score : 0)).map((j) => `<li><span>${h(j.nom)}${j.id === v.moi ? " (toi)" : ""}${j.id === v.hote ? " <small>hôte</small>" : ""}${j.la ? "" : " <small>déconnecté</small>"}</span>
  ${scores ? `<b>${j.score}</b>` : ""}${hote() && j.id !== v.moi ? `<button class="lien" data-a="retirer" data-v="${j.id}" aria-label="Retirer ${h(j.nom)}">Retirer</button>` : ""}</li>`).join("")}</ol>`;

function dessiner() {
  if (!v) return;
  if (hote() && !R) R = { ...reglagesDe(v.reglages.animes ? v.mode : "personnage") };
  if (!hote()) R = null;
  const joueur = v.phase === "tour" || v.phase === "duel" ? v.ordre[v.rang % v.ordre.length] : v.phase === "reponse" ? v.question.a
    : v.phase === "duel_reponse" ? v.ordre.find((i) => i !== v.question.de) : null;
  const aMoi = joueur === v.moi || (v.phase === "vote" && v.dedans && v.mon_vote == null) || (v.phase === "chance" && v.imposteur === v.moi);
  document.title = aMoi ? "À toi ! L'imposteur" : "L'imposteur";
  const cleEcran = [v.phase, v.manche, v.rang, hote()].join();
  const garde = cleEcran === ecran;
  if (!garde) { cible = duel.choix = null; if (v.phase === "tour") idees = melanger(donnees.questions, Math.random); }
  ecran = cleEcran;

  let corps = "";
  const g = {
    quitter: () => { if (confirm("Quitter la salle ?")) { const s = S; fermer(); appeler("quitter", { p_code: s.code, p_jeton: s.jeton }).catch(() => {}); } },
    retirer: (id) => { if (confirm(`Retirer ${v.joueurs.find((j) => j.id === +id)?.nom} de la salle ?`)) faire("quitter", { p_qui: +id }); },
    passer: (_, b) => faire("passer", { p_phase: v.phase, p_rang: v.rang }, b),
    message: async () => { const t = app.querySelector("#message").value.trim(); if (!t) return; vider("message"); if (!(await faire("message", { p_texte: t }))) { const c = document.getElementById("message"); if (c && !c.value) c.value = t; } },
  };
  if (hote() && (v.phase === "salon" || v.phase === "fin")) Object.assign(g, gestesHote());

  if (v.phase === "salon") {
    const lien = location.origin + location.pathname + "#" + v.code;
    corps = `<h1>Salle <span class="code">${h(v.code)}</span></h1>${v.info ? `<p class="note">${h(v.info)}</p>` : ""}
      <p>Envoie ce code ou le lien à tes amis.</p>
      <button class="gros creux" data-a="partager">${navigator.share ? "Envoyer le lien" : "Copier le lien"}</button>
      <section><h2>Joueurs</h2>${listeJoueurs(v.manche > 0)}</section>${reglagesHote(true)}${lancement()}${discussion()}`;
    g.partager = async (_, b) => {
      try { if (navigator.share) await navigator.share({ title: "L'imposteur", text: "Rejoins ma salle", url: lien }); else { await navigator.clipboard.writeText(lien); b.textContent = "Lien copié"; } }
      catch (err) { if (err.name !== "AbortError") b.textContent = lien; }
    };
  } else if (v.mode_manche === "duel") {
    corps = ecranDuel(joueur, g);
  } else if (v.phase === "tour") {
    if (joueur === v.moi && v.mode_manche === "personnage") {
      corps = `<h1>À toi, dis un mot</h1>${maCarte()}<div class="ligne"><input id="mot" maxlength="40" placeholder="Ton mot" aria-label="Ton mot" autocomplete="off" data-entree="dire"><button class="gros" data-a="dire">Envoyer</button></div>
        <p class="note">Assez précis pour rassurer, assez vague pour ne rien donner à l'imposteur.</p>`;
      g.dire = () => faire("dire", { p_texte: app.querySelector("#mot").value, p_cible: null }, app.querySelector("[data-a=dire]"));
    } else if (joueur === v.moi) {
      const autres = v.ordre.filter((i) => i !== v.moi);
      const recues = (i) => v.dits.filter((d) => d.a === i).length;
      cible ??= autres.reduce((a, b) => (recues(b) < recues(a) ? b : a));
      corps = `<h1>À toi, pose une question</h1>${maCarte()}
        <div class="choix" role="radiogroup" aria-label="À qui ?">${autres.map((i) => `<label><input type="radio" name="cible" data-c="cible" value="${i}" ${i === cible ? "checked" : ""}><span>à ${nom(i)}</span></label>`).join("")}</div>
        <div class="saisie"><textarea id="question" rows="2" maxlength="120" aria-label="Question" data-entree="dire">${h(idees[0])}</textarea>
        <button class="lien" data-a="idee">Autre idée de question</button><button class="gros" data-a="dire">Envoyer la question</button></div>`;
      g.cible = (x) => { cible = +x; };
      g.idee = () => { idees.push(idees.shift()); app.querySelector("#question").value = idees[0]; };
      g.dire = () => faire("dire", { p_texte: app.querySelector("#question").value, p_cible: cible }, app.querySelector("[data-a=dire]"));
    } else corps = `<h1>Au tour de ${nom(joueur)}</h1>${maCarte()}${attente(v.mode_manche === "lieu" ? "Une question arrive…" : "Un mot arrive…", "Passer son tour")}`;
    corps += tableau(joueur);
  } else if (v.phase === "reponse") {
    const q = v.question;
    corps = `<h1>${q.a === v.moi ? `${nom(q.de)} te demande` : `${nom(q.de)} demande à ${nom(q.a)}`}</h1><p class="question">${h(q.texte)}</p>
      ${q.a === v.moi ? `<div class="ouinon"><button class="gros" data-a="rep" data-v="oui">Oui</button><button class="gros" data-a="rep" data-v="non">Non</button></div>` : attente(`${nom(q.a)} réfléchit…`, "Passer cette question")}
      ${maCarte()}${tableau(q.a)}`;
    g.rep = (x, b) => faire("repondre", { p_oui: x === "oui" }, b);
  } else if (v.phase === "vote") {
    const manquent = v.ordre.filter((i) => !v.ont_vote.includes(i));
    corps = `<h1>Qui est l'imposteur ?</h1>${tableau()}
      ${v.dedans ? `<div class="votes">${v.ordre.filter((i) => i !== v.moi).map((i) => `<button class="gros ${v.mon_vote === i ? "" : "creux"}" data-a="vote" data-v="${i}" aria-pressed="${v.mon_vote === i}">${nom(i)}</button>`).join("")}</div>` : ""}
      ${attente(`${v.mon_vote != null ? "Vote enregistré, tu peux encore en changer. " : ""}On attend ${manquent.map(nom).join(", ")}.`, "Clore le vote")}
      ${maCarte()}${discussion()}`;
    g.vote = (x, b) => faire("voter", { p_pour: +x }, b);
  } else if (v.phase === "chance") {
    corps = v.imposteur === v.moi
      ? `<h1>Tu es démasqué</h1><p>Dernière chance : quel est ${TEXTES[v.mode_manche].le} des autres ?</p><div class="ligne"><input id="essai" maxlength="60" placeholder="Ta réponse" aria-label="Ta réponse" autocomplete="off" data-entree="deviner"><button class="gros" data-a="deviner">Valider</button></div>${maCarte()}${tableau()}`
      : `<h1>${nom(v.imposteur)} est démasqué</h1>${attente(`Dernière chance : ${nom(v.imposteur)} essaie de deviner ${TEXTES[v.mode_manche].le} des autres.`, "Ne plus attendre")}${tableau()}`;
    g.deviner = () => faire("deviner", { p_texte: app.querySelector("#essai").value }, app.querySelector("[data-a=deviner]"));
  } else {
    const imp = nom(v.imposteur), perdu = v.demasque && !v.devine;
    corps = `<h1>${!v.demasque ? "L'imposteur s'échappe" : perdu ? "L'imposteur a perdu" : "L'imposteur a deviné"}</h1>
      <p class="verdict">C'était <strong>${v.imposteur === v.moi ? "toi" : imp}</strong>.${v.essai ? ` Sa réponse : « ${h(v.essai)} ».` : ""}</p>
      ${perdu && v.essai && v.dedans && v.imposteur !== v.moi ? `<button class="lien" data-a="accepter">Accepter quand même sa réponse</button>` : ""}
      <dl class="reponse"><div><dt>Les autres avaient</dt><dd>${fiche(v.commun)}</dd></div><div><dt>${imp} avait</dt><dd>${v.autre ? fiche(v.autre) : "<b>Rien</b>"}</dd></div></dl>
      ${v.mode_manche === "personnage" && v.autre && v.points_communs ? `<p>Leurs points communs : ${h(v.points_communs)}.</p>` : ""}
      <p>Votes : ${v.ordre.map((i) => `${nom(i)} contre ${v.votes[i] ? nom(v.votes[i]) : "personne"}`).join(", ")}.</p>
      <section><h2>Scores</h2>${listeJoueurs(true)}</section>${lancement()}${hote() ? reglagesHote(false) : ""}${discussion()}`;
    g.accepter = (_, b) => faire("accepter", {}, b);
  }
  afficher(entete() + corps, g, garde);
  if (v.mode_manche === "duel") marquer(duel.choix, duel.barres);
  const fil = app.querySelector("#fil");
  if (fil) fil.scrollTop = fil.scrollHeight;
}

function ecranDuel(joueur, g) {
  const cleManche = v.code + v.manche;
  if (duel.manche !== cleManche) {
    const memo = lire("barres", null);
    duel = { manche: cleManche, choix: null, barres: new Set(memo?.manche === cleManche ? memo.liste : []) };
  }
  if (v.phase === "fin") {
    const perdant = v.ordre.find((i) => i !== v.gagnant);
    const trouve = v.gagnant === v.moi ? `Tu as trouvé le personnage ${de(nom(perdant))}` : `${nom(v.gagnant)} a trouvé ${perdant === v.moi ? "ton personnage" : `le personnage ${de(nom(perdant))}`}`;
    return `<h1>${v.gagnant === v.moi ? "Tu as gagné" : `${nom(v.gagnant)} a gagné`}</h1>
      <p class="verdict">${v.abandon ? (perdant === v.moi ? "Tu as abandonné" : `${nom(perdant)} a abandonné`) : trouve}.</p>
      ${devoiles(v.ordre.map((i) => [`${nom(i)} avait`, v.caches[i]]))}
      <section><h2>Scores</h2>${listeJoueurs(true)}</section>${lancement()}${hote() ? reglagesHote(false) : ""}${discussion()}`;
  }

  const autre = v.ordre.find((i) => i !== v.moi);
  const duo = v.dedans ? [v.moi, autre] : v.ordre;
  const sur = (id) => v.dits.filter((d) => d.de !== id); // réponses sur le personnage de id
  const question = v.phase === "duel_reponse" ? v.question.nom : "";
  const monTour = joueur === v.moi;
  const haut = bandeau(duo.map(nom), duo.indexOf(joueur), !!question, duo.indexOf(v.moi));
  const absent = monTour || v.joueurs.find((j) => j.id === joueur)?.la ? "" : attente(`${nom(joueur)} a perdu la connexion.`, "Passer son tour");
  if (!v.dedans) return `${haut}<h1>${question ? `${nom(v.question.de)} a choisi ${h(question)}` : `${nom(joueur)} choisit un personnage`}</h1>${absent}${maCarte()}
    ${v.ordre.map((i) => savoir(`Le personnage ${de(nom(i))} est`, sur(i))).join("")}${discussion()}`;

  const [monNom, anime, monImage] = v.mien;
  const mien = `<div class="macarte neutre petite">${fiche([monNom, `Ton personnage (${anime})`, monImage])}</div>`;
  const sien = savoir(`Le personnage ${de(nom(autre))} est`, sur(autre));
  const bas = `${savoir(`${nom(autre)} sait que le tien est`, sur(v.moi))}<button class="lien" data-a="abandonner">Abandonner la manche</button>${discussion()}`;
  const faits = new Set(sur(autre).map((d) => d.nom));
  const marque = () => marquer(duel.choix, duel.barres);
  const proposer = (p_nom, b) => faire("duel_choisir", { p_nom }, b);
  Object.assign(g, {
    abandonner: (_, b) => { if (confirm("Abandonner la manche ? L'autre joueur marque un point.")) faire("duel_abandonner", {}, b); },
    rep: (p_rep, b) => faire("duel_repondre", { p_rep }, b),
    choisir: (n) => { duel.choix = duel.choix === n ? null : n; marque(); montrerChoix(); },
    barrer: (n) => {
      duel.barres.delete(n) || duel.barres.add(n);
      garder("barres", { manche: cleManche, liste: [...duel.barres] });
      duel.choix = null; marque();
    },
    proposer: (_, b) => proposer(duel.choix, b),
    proposerAutre: () => proposer(nomSaisi(v.persos), app.querySelector("[data-a=proposerAutre]")),
  });
  if (monTour && question) return `${haut}<h1>${nom(autre)} a choisi ${h(question)}</h1>
    <div class="face"><div class="macarte">${fiche([monNom, "Ton personnage", monImage])}</div>${proposee(v.persos, question)}</div>${barreReponse(question)}${bas}`;
  // Les explications disparaissent dès qu'une réponse a été donnée.
  if (monTour) return `${haut}<h1>Choisis un personnage</h1>${sien ? "" : `<p>${nom(autre)} dira si le sien est plus fort ou moins fort. Si c'est justement le sien, tu gagnes.</p>`}
    ${mien}${sien}${grille(v.persos, "choisir", faits)}${autreNom}${bas}${barreChoix}`;
  return `${haut}${question ? `<h1>Tu as choisi ${h(question)}</h1><p>${nom(autre)} doit dire si le sien est plus fort ou moins fort.</p>`
    : `<h1>${nom(autre)} choisit un personnage</h1>${annonce(nom(autre), sur(autre).at(-1))}${sur(v.moi).length ? "" : "<p>Ensuite, tu diras si le tien est plus fort ou moins fort.</p>"}`}
    ${absent}${mien}${sien}<section><h2>En attendant, barre ceux que tu élimines</h2>${grille(v.persos, "barrer", faits)}</section>${bas}`;
}

function gestesHote() {
  let envoi;
  const envoyer = () => { garderReglages(R); return appeler("regler", { p_code: S.code, p_jeton: S.jeton, p_mode: R.mode, p_regle: R.regle, p_tours: R.tours,
    p_reglages: { animes: R.tous.filter((a) => R.choisis.has(a)) } }); };
  // Les réglages partent un peu après le dernier clic, pour que les autres les voient.
  const change = () => {
    const b = app.querySelector("[data-a=lancer]");
    const la = v.joueurs.filter((j) => j.la).length;
    if (b) b.disabled = (R.mode === "duel" ? la !== 2 : la < 3) || !compter(R);
    clearTimeout(envoi);
    envoi = setTimeout(() => { if (S && R) envoyer().catch(() => {}); }, 500);
  };
  return {
    ...gestesReglages(R, change),
    mode: (m) => { R = reglagesDe(m); change(); dessiner(); },
    tours: (n) => { R.tours = +n; change(); },
    lancer: async (_, b) => {
      clearTimeout(envoi); b.disabled = true; erreur = "";
      try {
        await envoyer();
        if (R.mode === "duel") await appeler("duel_lancer", { p_code: S.code, p_jeton: S.jeton, p_paquet: R.tous.filter((a) => R.choisis.has(a))
          .map((g) => ({ g, p: EQUIPES.get(g).map((x) => [...x, image(...x)]) })) });
        else await appeler("lancer", { p_code: S.code, p_jeton: S.jeton, p_paquet: tirables(donnees, R.mode, R.choisis)
          .map((p) => ({ a: [...p.a, image(...p.a)], b: [...p.b, image(...p.b)], c: p.c })) });
      } catch (err) { erreur = expliquer(err); dessiner(); return; }
      relire();
    },
  };
}
