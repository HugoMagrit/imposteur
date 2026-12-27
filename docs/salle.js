// Jeu en ligne : la salle est tenue par le serveur, l'écran la relit régulièrement.
import donnees from "./donnees.js";
import { tirables, melanger } from "./regles.js";
import { URL_API, CLE } from "./config.js";
import { app, h, lire, garder, afficher, TEXTES, REGLES, fiche, image, reglagesDe, garderReglages, compter, choixAnimes, choixRegle, gestesReglages } from "./commun.js";

const MESSAGES = {
  SALLE_INCONNUE: "Cette salle n'existe pas ou a été fermée. Vérifie le code.",
  JOUEUR_INCONNU: "Tu ne fais plus partie de cette salle.",
  SALLE_PLEINE: "Cette salle est pleine : 8 joueurs maximum.",
  TROP_DE_SALLES: "Trop de salles sont ouvertes. Réessaie plus tard.",
  NOM_VIDE: "Écris ton nom.",
  TEXTE_VIDE: "Écris quelque chose avant d'envoyer.",
  MOT_INTERDIT: "Tu ne peux pas écrire le nom qui est sur ta carte.",
  TROIS_JOUEURS: "Il faut au moins trois joueurs connectés.",
  PAS_HOTE: "Seul l'hôte de la salle peut faire ça.",
  PAS_TON_TOUR: "Ce n'est pas ton tour.",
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
  if (!rep.ok) throw new Error(MESSAGES[corps?.message] ? corps.message : rep.status >= 500 || !corps ? "RESEAU" : "REFUSE");
  return corps;
}
const expliquer = (err) => MESSAGES[err.message] ?? "Action impossible : la partie a avancé entre-temps.";

let S = null;       // { code, jeton }
let v = null;       // dernier état reçu
let R = null;       // réglages (hôte)
let sortie = null;  // retour à l'accueil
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
    if (r.phase) { v = r; dessiner(); } else if (retabli) dessiner();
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
  catch (err) { erreur = expliquer(err); if (bouton) bouton.disabled = false; dessiner(); return false; }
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
  const T = TEXTES[v.mode], c = v.carte;
  return `<div class="macarte" aria-label="${T.ton}">${c.averti ? "<em>Tu es l'imposteur</em>" : ""}${c.mot ? fiche(c.mot) : `<i>${T.rien} Bluffe, observe, et devine celui des autres.</i>`}</div>`;
}

function tableau(actif) {
  return `<div class="tableau">${v.ordre.map((id) => `<div class="${id === actif ? "actif" : ""}"><h3>${nom(id)}${id === v.moi ? " (toi)" : ""}</h3>
    <ul>${v.dits.filter((d) => (v.mode === "lieu" ? d.a : d.de) === id).map((d) => v.mode === "lieu"
      ? `<li><small>${nom(d.de)} demande</small> ${h(d.texte)} <mark class="${d.oui ? "oui" : "non"}">${d.oui ? "Oui" : "Non"}</mark></li>` : `<li>${h(d.texte)}</li>`).join("")}</ul></div>`).join("")}</div>`;
}

const discussion = () => `<section class="discussion"><h2>Discussion</h2>
  <ul id="fil">${v.messages.map((m) => `<li><b>${h(m.nom)}</b> ${h(m.texte)}</li>`).join("") || `<li class="vide">Aucun message.</li>`}</ul>
  <div class="ligne"><input id="message" maxlength="200" placeholder="Écrire un message" aria-label="Message" autocomplete="off" data-entree="message"><button class="gros" data-a="message">Envoyer</button></div></section>`;

const attente = (texte, passer) => `<p class="note" role="status">${texte}</p>${hote() ? `<button class="lien" data-a="passer">${passer}</button>` : ""}`;

function reglagesHote(ouvert) {
  if (!hote()) {
    const exclus = v.reglages.animes;
    return `<section><h2>Réglages</h2><p>Mode ${TEXTES[v.mode].titre}, ${v.tours} tour${v.tours > 1 ? "s" : ""}. ${REGLES[v.mode].find(([r]) => r === v.regle)[1].replace(/^Il/, "L'imposteur")}.</p>
      ${exclus?.length ? `<p>Animés : ${exclus.map(h).join(", ")}.</p>` : ""}</section>`;
  }
  const corps = `<section><h2>Mode</h2><div class="choix deux">${["personnage", "lieu"].map((m) => `<label><input type="radio" name="mode" data-c="mode" value="${m}" ${R.mode === m ? "checked" : ""}><span>${TEXTES[m].titre}</span></label>`).join("")}</div></section>
    ${choixAnimes(R)}${choixRegle(R)}
    <section><h2>${R.mode === "lieu" ? "Questions" : "Mots"} par joueur</h2><div class="choix">${[1, 2, 3, 4].map((n) => `<label><input type="radio" name="tours" data-c="tours" value="${n}" ${R.tours === n ? "checked" : ""}><span>${n}</span></label>`).join("")}</div></section>`;
  return ouvert ? corps : `<details id="reglages"><summary>Changer les réglages</summary>${corps}</details>`;
}

function lancement() {
  const la = v.joueurs.filter((j) => j.la).length;
  if (!hote()) return `<p class="note" role="status">${nom(v.hote)} lance la ${v.manche ? "manche suivante" : "partie"}.</p>`;
  return `<button class="gros" data-a="lancer" ${la < 3 || !compter(R) ? "disabled" : ""}>${v.manche ? "Manche suivante" : "Lancer la partie"}</button>
    ${la < 3 ? `<p class="note" role="status">Il faut au moins trois joueurs connectés (${la} pour l'instant).</p>` : ""}`;
}

const listeJoueurs = (scores) => `<ol class="scores">${[...v.joueurs].sort((a, b) => (scores ? b.score - a.score : 0)).map((j) => `<li><span>${h(j.nom)}${j.id === v.moi ? " (toi)" : ""}${j.id === v.hote ? " <small>hôte</small>" : ""}${j.la ? "" : " <small>déconnecté</small>"}</span>
  ${scores ? `<b>${j.score}</b>` : ""}${hote() && j.id !== v.moi ? `<button class="lien" data-a="retirer" data-v="${j.id}" aria-label="Retirer ${h(j.nom)}">Retirer</button>` : ""}</li>`).join("")}</ol>`;

function dessiner() {
  if (!v) return;
  if (hote() && !R) R = { ...reglagesDe(v.reglages.animes ? v.mode : "personnage") };
  if (!hote()) R = null;
  const joueur = v.phase === "tour" ? v.ordre[v.rang % v.ordre.length] : v.phase === "reponse" ? v.question.a : null;
  const aMoi = joueur === v.moi || (v.phase === "vote" && v.dedans && v.mon_vote == null) || (v.phase === "chance" && v.imposteur === v.moi);
  document.title = aMoi ? "À toi ! L'imposteur" : "L'imposteur";
  const cleEcran = [v.phase, v.manche, v.rang, hote()].join();
  const garde = cleEcran === ecran;
  if (!garde) { cible = null; if (v.phase === "tour") idees = melanger(donnees.questions, Math.random); }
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
  } else if (v.phase === "tour") {
    if (joueur === v.moi && v.mode === "personnage") {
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
    } else corps = `<h1>Au tour de ${nom(joueur)}</h1>${maCarte()}${attente(v.mode === "lieu" ? "Une question arrive…" : "Un mot arrive…", "Passer son tour")}`;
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
      ? `<h1>Tu es démasqué</h1><p>Dernière chance : quel est ${TEXTES[v.mode].le} des autres ?</p><div class="ligne"><input id="essai" maxlength="60" placeholder="Ta réponse" aria-label="Ta réponse" autocomplete="off" data-entree="deviner"><button class="gros" data-a="deviner">Valider</button></div>${maCarte()}${tableau()}`
      : `<h1>${nom(v.imposteur)} est démasqué</h1>${attente(`Dernière chance : ${nom(v.imposteur)} essaie de deviner ${TEXTES[v.mode].le} des autres.`, "Ne plus attendre")}${tableau()}`;
    g.deviner = () => faire("deviner", { p_texte: app.querySelector("#essai").value }, app.querySelector("[data-a=deviner]"));
  } else {
    const imp = nom(v.imposteur), perdu = v.demasque && !v.devine;
    corps = `<h1>${!v.demasque ? "L'imposteur s'échappe" : perdu ? "L'imposteur a perdu" : "L'imposteur a deviné"}</h1>
      <p class="verdict">C'était <strong>${v.imposteur === v.moi ? "toi" : imp}</strong>.${v.essai ? ` Sa réponse : « ${h(v.essai)} ».` : ""}</p>
      ${perdu && v.essai && v.dedans && v.imposteur !== v.moi ? `<button class="lien" data-a="accepter">Accepter quand même sa réponse</button>` : ""}
      <dl class="reponse"><div><dt>Les autres avaient</dt><dd>${fiche(v.commun)}</dd></div><div><dt>${imp} avait</dt><dd>${v.autre ? fiche(v.autre) : "<b>Rien</b>"}</dd></div></dl>
      ${v.mode === "personnage" && v.autre && v.points_communs ? `<p>Leurs points communs : ${h(v.points_communs)}.</p>` : ""}
      <p>Votes : ${v.ordre.map((i) => `${nom(i)} contre ${v.votes[i] ? nom(v.votes[i]) : "personne"}`).join(", ")}.</p>
      <section><h2>Scores</h2>${listeJoueurs(true)}</section>${lancement()}${hote() ? reglagesHote(false) : ""}${discussion()}`;
    g.accepter = (_, b) => faire("accepter", {}, b);
  }
  afficher(entete() + corps, g, garde);
  const fil = app.querySelector("#fil");
  if (fil) fil.scrollTop = fil.scrollHeight;
}

function gestesHote() {
  let envoi;
  const envoyer = () => { garderReglages(R); return appeler("regler", { p_code: S.code, p_jeton: S.jeton, p_mode: R.mode, p_regle: R.regle, p_tours: R.tours,
    p_reglages: { animes: R.tous.filter((a) => R.choisis.has(a)) } }); };
  // Les réglages partent un peu après le dernier clic, pour que les autres les voient.
  const change = () => {
    const b = app.querySelector("[data-a=lancer]");
    if (b) b.disabled = v.joueurs.filter((j) => j.la).length < 3 || !compter(R);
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
        await appeler("lancer", { p_code: S.code, p_jeton: S.jeton, p_paquet: tirables(donnees, R.mode, R.choisis)
          .map((p) => ({ a: [...p.a, image(...p.a)], b: [...p.b, image(...p.b)], c: p.c })) });
      } catch (err) { erreur = expliquer(err); dessiner(); return; }
      relire();
    },
  };
}
