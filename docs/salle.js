// Jeu en ligne : la salle est tenue par le serveur (serveur/salles.sql), l'écran la relit régulièrement.
// v.attendus : les joueurs dont le serveur attend quelque chose à cette étape.
import donnees from "./donnees.js?v=f7c88916";
import { base, groupes, tirables, melanger, nbEtapes, MAX_JOUEURS } from "./regles.js?v=f7c88916";
import { URL_API, CLE } from "./config.js?v=f7c88916";
import { app, h, lire, garder, afficher, liste, de, TEXTES, DESCRIPTIONS, REGLES, resume, fiche, image, reglagesDe, garderReglages, compter, choixAnimes, choixRegle, gestesReglages,
  VERSIONS, versionDe, dansVersion, derniereVersion, choixVersion, carteSansAnime, questionsDe, carteImposteur, formulaireAvis, bilanDuo, pointsCommuns, EQUIPES } from "./commun.js?v=f7c88916";
import { bandeau, savoir, annonce, decouverte, choixCible, dejaDits, ecartes, grille, proposee, autreNom, nomSaisi, barreChoix, barreReponse, marquerGrille, montrerChoix, devoiles } from "./duel.js?v=f7c88916";

const PROTO = 3; // à changer en même temps que dans serveur/salles.sql

const MESSAGES = {
  SALLE_INCONNUE: "Cette salle n'existe pas ou a été fermée. Vérifie le code.",
  JOUEUR_INCONNU: "Tu ne fais plus partie de cette salle.",
  SALLE_PLEINE: `Cette salle est pleine : ${MAX_JOUEURS} joueurs maximum.`,
  TROP_DE_SALLES: "Trop de salles sont ouvertes. Réessaie plus tard.",
  NOM_VIDE: "Écris ton nom.",
  TEXTE_VIDE: "Écris quelque chose avant d'envoyer.",
  MOT_INTERDIT: "Tu ne peux pas écrire ce qui est sur ta carte.",
  DEUX_JOUEURS: "Il faut au moins deux joueurs connectés.",
  PAS_HOTE: "Seul l'hôte de la salle peut faire ça.",
  PAS_TON_TOUR: "Ce n'est pas ton tour.",
  SERVEUR_ANCIEN: "Le serveur des salles n'est pas à jour. Relance salles.sql dans Supabase, puis réessaie.",
  PAGE_ANCIENNE: "Le jeu a été mis à jour. Recharge la page pour continuer.",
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
  if (corps?.code === "PGRST202") throw new Error("SERVEUR_ANCIEN"); // fonction inconnue du serveur
  if (!rep.ok) throw new Error(MESSAGES[corps?.message] ? corps.message : rep.status >= 500 || !corps ? "RESEAU" : "REFUSE");
  return corps;
}
const verifierVersion = (r) => { if (r.proto !== PROTO) throw new Error(r.proto > PROTO ? "PAGE_ANCIENNE" : "SERVEUR_ANCIEN"); return r; };
const expliquer = (err) => MESSAGES[err.message] ?? "Action impossible : la partie a avancé entre-temps.";

let S = null;       // { code, jeton }
let v = null;       // dernier état reçu
let R = null;       // réglages (hôte)
let sortie = null;  // retour à l'accueil
let duel = { manche: "", choix: null, cible: null, barres: {} }; // Plus fort que : choix et personnages barrés, propres à cet écran
let minuteur = 0, lecture = 0, erreur = "", coupure = false, idees = [], cible = null, avis = null, ecran = "";
let brouillon = ""; // message en cours d'écriture, gardé même quand un écran sans discussion s'intercale

/* ---------- Entrer dans une salle ---------- */

function formulaire({ titre, texte, code, bouton, envoi }, retour) {
  sortie = retour;
  const envoyer = async () => {
    const b = app.querySelector("[data-a=envoyer]"), alerte = app.querySelector("#alerte");
    const nom = app.querySelector("#nom").value.trim();
    garder("nom", nom);
    b.disabled = true; alerte.textContent = "";
    try {
      const { code: c, jeton } = verifierVersion(await envoi(nom, app.querySelector("#code")?.value ?? ""));
      ouvrir({ code: c, jeton });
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
  S = s; v = null; R = null; erreur = ""; ecran = ""; brouillon = "";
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
    if (r.phase) { v = verifierVersion(r); dessiner(); } else if (retabli) dessiner();
  } catch (err) {
    if (n !== lecture || S !== moi) return;
    if (err.message === "SALLE_INCONNUE" || err.message === "JOUEUR_INCONNU") return fermer(expliquer(err));
    if (err.message === "PAGE_ANCIENNE" || err.message === "SERVEUR_ANCIEN") {
      return afficher(`<h1>Mise à jour</h1><p>${expliquer(err)}</p><button class="gros" data-a="recharger">Recharger la page</button>`, { recharger: () => location.reload() });
    }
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

/* ---------- Morceaux d'écran ---------- */

const present = (id) => v.joueurs.some((j) => j.id === id);
const nomBrut = (id) => v.noms?.[id] ?? v.joueurs.find((j) => j.id === id)?.nom ?? "Quelqu'un";
const nom = (id) => h(nomBrut(id));
const noms = (ids) => liste(ids.map(nom));
const toi = (id) => (id === v.moi ? " (toi)" : v.phase !== "fin" && !present(id) ? " <small>a quitté</small>" : "");
const hote = () => v.moi === v.hote;
const connectes = () => v.joueurs.filter((j) => j.la).length;
const attendu = () => v.attendus.includes(v.moi);
const autresAttendus = () => v.attendus.filter((i) => i !== v.moi);
const quiManque = (f) => { const l = autresAttendus(); return l.length > 6 ? `${l.length} joueurs` : liste(l.map(f)); };
const pluriel = (l) => (l.length > 1 ? "s" : "");
// Le serveur ne connaît que les modes de base. La version (avec ou sans animé) se lit dans les réglages de la salle
// et, pour la manche, sur les cartes : l'hôte peut déjà avoir changé les réglages quand on regarde le résultat.
const modeChoisi = () => dansVersion(v.mode, VERSIONS[v.reglages.version] ? v.reglages.version : "anime");
function modeManche() {
  const mot = v.carte?.mot ?? v.commun ?? Object.values(v.cartes ?? {})[0];
  return mot ? dansVersion(v.mode_manche, carteSansAnime(mot) ? "sans" : "anime") : v.phase === "fin" ? v.mode_manche : modeChoisi();
}

function entete() {
  const tour = (v.phase === "tour" || v.phase === "reponse") && v.tours > 1 ? `, tour ${Math.floor(v.rang / nbEtapes(v.ordre.length)) + 1} sur ${v.tours}` : "";
  return `<p class="manche"><span>Salle <b class="code">${h(v.code)}</b>${tour}</span><button class="lien" data-a="quitter">Quitter</button></p>
    ${coupure ? `<p class="alerte" role="status">Connexion perdue. Nouvel essai en cours.</p>` : ""}${erreur ? `<p class="alerte" role="alert">${h(erreur)}</p>` : ""}`;
}

function maCarte() {
  if (!v.dedans) return `<p class="note">La manche a commencé sans toi. Tu joueras à la prochaine.</p>`;
  const T = TEXTES[modeManche()], mot = v.mien ?? v.carte.mot;
  return `<div class="macarte" aria-label="${T.ton}">${v.carte?.averti ? carteImposteur(v.nb_imposteurs, T, mot) : fiche(mot)}</div>`;
}

// Ce que chacun a dit (Personnage) ou répondu (Lieu). bouton(id) : bouton de vote éventuel.
function tableau(bouton = () => "") {
  const lieu = v.mode_manche === "lieu";
  const ligne = (d) => !lieu ? `<li>${h(d.texte)}</li>` : `<li><small>${nom(d.de)} demande</small> ${h(d.texte)} ${d.oui === null ? "<small>Sans réponse</small>" : `<mark class="${d.oui ? "oui" : "non"}">${d.oui ? "Oui" : "Non"}</mark>`}</li>`;
  const actifs = v.phase === "tour" || v.phase === "reponse" ? v.attendus : [];
  return `<div class="tableau">${v.ordre.map((id) => `<div class="${actifs.includes(id) ? "actif" : ""}"><h3>${nom(id)}${toi(id)}</h3>
    <ul>${v.dits.filter((d) => (lieu ? d.a : d.de) === id).map(ligne).join("")}</ul>${bouton(id)}</div>`).join("")}</div>`;
}

const discussion = () => `<section class="discussion"><h2>Discussion</h2>
  <ul id="fil">${v.messages.map((m) => `<li><b>${h(m.nom)}</b> ${h(m.texte)}</li>`).join("") || `<li class="vide">Aucun message.</li>`}</ul>
  <div class="ligne"><input id="message" maxlength="200" placeholder="Écrire un message" aria-label="Message" autocomplete="off" data-entree="message"><button class="gros" data-a="message">Envoyer</button></div></section>`;

// Qui on attend (sauf si le titre le dit déjà). L'hôte peut passer à la suite sans eux.
function attente(texte = "", citer = true) {
  const l = autresAttendus();
  if (citer && l.length) texte += ` On attend ${quiManque(nom)}.`;
  return `${texte ? `<p class="note" role="status">${texte.trim()}</p>` : ""}${hote() && l.length ? `<button class="lien" data-a="passer">Ne plus attendre</button>` : ""}`;
}
const arret = () => (hote() ? `<button class="lien" data-a="arreter">Arrêter la manche</button>` : "");

function reglagesHote(ouvert) {
  if (!hote()) {
    const animes = v.reglages.animes, duo = connectes() === 2, mode = modeChoisi(), T = TEXTES[mode], sans = versionDe(mode) === "sans";
    return `<section><h2>${T.titre}${sans ? ", sans animé" : ""}</h2><p>${DESCRIPTIONS[mode]}</p>
      ${v.mode === "duel" || duo ? "" : `<p>${REGLES[mode].find(([r]) => r === v.regle)[1].replace(/^Il/, "L'imposteur")}.</p>`}
      ${v.mode === "duel" ? "" : `<p>${v.tours} ${T.dit}${v.tours > 1 ? "s" : ""} par joueur.</p>`}
      ${!animes?.length ? "" : sans && animes.length === groupes(donnees, mode).length ? "<p>Tous les thèmes.</p>" : `<p>${sans ? "Thèmes" : "Animés"} : ${animes.map(h).join(", ")}.</p>`}</section>`;
  }
  const corps = `<section><h2>Version</h2>${choixVersion(versionDe(R.mode))}</section>
    <section><h2>Mode</h2><div class="choix deux">${VERSIONS[versionDe(R.mode)].modes.map((m) => `<label><input type="radio" name="mode" data-c="mode" value="${m}" ${R.mode === m ? "checked" : ""}><span>${TEXTES[m].titre}</span></label>`).join("")}</div>
      <p class="note">${DESCRIPTIONS[R.mode]}</p></section>
    ${choixAnimes(R)}${choixRegle(R, connectes())}
    ${R.mode === "duel" ? "" : `<section><h2>${TEXTES[R.mode].dits} par joueur</h2><div class="choix">${[1, 2, 3, 4].map((n) => `<label><input type="radio" name="tours" data-c="tours" value="${n}" ${R.tours === n ? "checked" : ""}><span>${n}</span></label>`).join("")}</div></section>`}`;
  return ouvert ? corps : `<details id="reglages"><summary>Changer les réglages</summary>${corps}</details>`;
}

function lancement() {
  const n = connectes(), regles = resume(hote() ? R.mode : modeChoisi(), n, true);
  return `${regles ? `<p class="resume" role="status">${regles}</p>` : ""}${!hote() ? `<p class="note" role="status">${nom(v.hote)} lance la ${v.manche ? "manche suivante" : "partie"}.</p>`
    : `<button class="gros" data-a="lancer" ${n < 2 || !compter(R) ? "disabled" : ""}>${v.manche ? "Manche suivante" : "Lancer la partie"}</button>${n < 2 ? `<p class="note" role="status">Il faut au moins deux joueurs connectés.</p>` : ""}`}`;
}

const listeJoueurs = (scores) => `<ol class="scores">${[...v.joueurs].sort((a, b) => (scores ? b.score - a.score : 0)).map((j) => `<li><span>${h(j.nom)}${j.id === v.moi ? " (toi)" : ""}${j.id === v.hote ? " <small>hôte</small>" : ""}${j.la ? "" : " <small>déconnecté</small>"}</span>
  ${scores ? `<b>${j.score}</b>` : ""}${hote() && j.id !== v.moi ? `<button class="lien" data-a="retirer" data-v="${j.id}" aria-label="Retirer ${h(j.nom)}">Retirer</button>` : ""}</li>`).join("")}</ol>`;

const suiteDeManche = () => `<section><h2>Scores</h2>${listeJoueurs(true)}</section>${lancement()}${hote() ? reglagesHote(false) : ""}${discussion()}`;

/* ---------- Écrans ---------- */

function dessiner() {
  if (!v) return;
  if (hote() && !R) {
    R = reglagesDe(v.reglages.animes ? modeChoisi() : VERSIONS[derniereVersion()].modes[0]);
    if (!v.reglages.animes && v.phase === "salon") envoyerReglages().catch(() => {}); // salle neuve : les autres voient tout de suite à quoi on joue
  }
  if (!hote()) R = null;
  const enManche = v.phase !== "salon" && v.phase !== "fin", aMoi = enManche && attendu();
  document.title = aMoi ? "À toi ! L'imposteur" : "L'imposteur";
  // Un nouvel écran remonte en haut de page. Tant qu'on attend les autres, ou pendant un vote, l'écran ne bouge pas.
  const cleEcran = [v.manche, enManche && !aMoi && v.phase !== "vote" ? "attente" : [v.phase, v.rang]].join();
  const garde = cleEcran === ecran;
  if (!garde) { cible = avis = duel.choix = duel.marque = null; if (v.phase === "tour") idees = melanger(questionsDe(modeManche()), Math.random); }
  ecran = cleEcran;

  const g = {
    quitter: () => { if (confirm("Quitter la salle ?")) { const s = S; fermer(); appeler("quitter", { p_code: s.code, p_jeton: s.jeton }).catch(() => {}); } },
    retirer: (id) => { if (confirm(`Retirer ${v.joueurs.find((j) => j.id === +id)?.nom} de la salle ?`)) faire("quitter", { p_qui: +id }); },
    passer: (_, b) => { if (confirm(`Continuer sans attendre ${quiManque(nomBrut)} ?`)) faire("passer", { p_phase: v.phase, p_rang: v.rang }, b); },
    arreter: (_, b) => { if (confirm("Arrêter la manche pour tout le monde ?")) faire("arreter", {}, b); },
    message: async () => {
      const champ = app.querySelector("#message"), t = champ.value.trim();
      if (!t) return;
      champ.value = "";
      if (!(await faire("message", { p_texte: t }))) { const c = document.getElementById("message"); if (c && !c.value) c.value = t; }
    },
  };
  if (hote() && !enManche) Object.assign(g, gestesHote());
  const ecrans = { salon: ecranSalon, tour: ecranTour, reponse: ecranReponse, vote: ecranVote, chance: ecranChance, avis: ecranAvis, duel: ecranDuel, duel_reponse: ecranDuel,
    fin: { imposteur: finImposteurs, duo: finDuo, duel: finDuel }[v.forme] };
  brouillon = app.querySelector("#message")?.value ?? brouillon;
  afficher(entete() + ecrans[v.phase](g), g, garde);
  const message = app.querySelector("#message");
  if (message) message.value = brouillon;
  if (v.phase === "duel" || v.phase === "duel_reponse") duel.marque?.();
  const fil = app.querySelector("#fil");
  if (fil) fil.scrollTop = fil.scrollHeight;
}

function ecranSalon(g) {
  const lien = location.origin + location.pathname + "#" + v.code;
  g.partager = async (_, b) => {
    try { if (navigator.share) await navigator.share({ title: "L'imposteur", text: "Rejoins ma salle", url: lien }); else { await navigator.clipboard.writeText(lien); b.textContent = "Lien copié"; } }
    catch (err) { if (err.name !== "AbortError") b.textContent = lien; }
  };
  return `<h1>Salle <span class="code">${h(v.code)}</span></h1>${v.info ? `<p class="note">${h(v.info)}</p>` : ""}
    <p>Envoie ce code ou le lien à tes amis. De 2 à ${MAX_JOUEURS} joueurs.</p>
    <button class="gros creux" data-a="partager">${navigator.share ? "Envoyer le lien" : "Copier le lien"}</button>
    <section><h2>Joueurs (${v.joueurs.length})</h2>${listeJoueurs(v.manche > 0)}</section>${reglagesHote(true)}${lancement()}${discussion()}`;
}

// Par défaut, chacun questionne le suivant, puis celui d'après au tour d'après : tout le monde est interrogé autant.
function cibleParDefaut() {
  const o = v.ordre, n = o.length, i = o.indexOf(v.moi), tour = Math.floor(v.rang / nbEtapes(n));
  for (let k = 0; k < n - 1; k++) { const c = o[(i + 1 + ((tour + k) % (n - 1))) % n]; if (present(c)) return c; }
}

function ecranTour(g) {
  const lieu = v.mode_manche === "lieu", duo = v.forme === "duo", avec = autresAttendus(), T = TEXTES[modeManche()], dit = `Ton ${T.dit}`;
  if (!attendu()) {
    const envoi = v.mon_envoi;
    return `<h1>${envoi ? "C'est envoyé" : `Au tour de ${noms(avec)}`}</h1>
      ${envoi ? `<p>${lieu ? `Ta question à ${nom(envoi.a)}` : dit} : « ${h(lieu ? envoi.texte : envoi)} ». Tout s'affichera en même temps.</p>` : ""}${maCarte()}${attente("", !!envoi)}${tableau()}${arret()}`;
  }
  const ensemble = avec.length ? `<p class="note">${noms(avec)} ${avec.length > 1 ? "écrivent" : "écrit"} en même temps que toi. Tout s'affichera ensemble.</p>` : "";
  if (!lieu) {
    g.dire = () => faire("dire", { p_texte: app.querySelector("#mot").value, p_cible: null }, app.querySelector("[data-a=dire]"));
    return `<h1>À toi, ${T.dire}</h1>${maCarte()}<div class="ligne"><input id="mot" maxlength="40" placeholder="${dit}" aria-label="${dit}" autocomplete="off" data-entree="dire"><button class="gros" data-a="dire">Envoyer</button></div>
      <p class="note">${duo ? `Assez précis pour comparer, assez vague pour ne pas donner ${T.secret}.` : "Assez précis pour rassurer, assez vague pour ne rien donner à l'imposteur."}</p>${ensemble}${tableau()}${arret()}`;
  }
  const autres = v.ordre.filter((i) => i !== v.moi && present(i));
  if (!autres.includes(cible)) cible = cibleParDefaut();
  g.cible = (x) => { cible = +x; };
  g.idee = () => { idees.push(idees.shift()); app.querySelector("#question").value = idees[0]; };
  g.dire = () => faire("dire", { p_texte: app.querySelector("#question").value, p_cible: cible }, app.querySelector("[data-a=dire]"));
  return `<h1>À toi, pose une question${duo ? ` à ${nom(cible)}` : ""}</h1>${maCarte()}
    ${duo ? "" : `<div class="choix" role="radiogroup" aria-label="À qui ?">${autres.map((i) => `<label><input type="radio" name="cible" data-c="cible" value="${i}" ${i === cible ? "checked" : ""}><span>à ${nom(i)}</span></label>`).join("")}</div>`}
    <div class="saisie"><textarea id="question" rows="2" maxlength="120" aria-label="Question" data-entree="dire">${h(idees[0])}</textarea>
    <button class="lien" data-a="idee">Autre idée de question</button><button class="gros" data-a="dire">Envoyer la question</button></div>${ensemble}${tableau()}${arret()}`;
}

function ecranReponse(g) {
  const miennes = v.questions.filter((q) => q.a === v.moi && !(q.de in v.mes_reponses));
  if (miennes.length) {
    g.rep = (x, b) => { const [de, oui] = x.split(":"); faire("repondre", { p_de: +de, p_oui: oui === "oui" }, b); };
    return `<h1>${miennes.length > 1 ? `${miennes.length} questions pour toi` : `${nom(miennes[0].de)} te demande`}</h1>
      ${miennes.map((q) => `<div class="votes">${miennes.length > 1 ? `<small>${nom(q.de)} te demande</small>` : ""}<p class="question">${h(q.texte)}</p>
        <div class="ouinon"><button class="gros" data-a="rep" data-v="${q.de}:oui">Oui</button><button class="gros" data-a="rep" data-v="${q.de}:non">Non</button></div></div>`).join("")}${maCarte()}${tableau()}${arret()}`;
  }
  const seule = v.questions.length === 1 ? v.questions[0] : null;
  return `<h1>${seule ? `${nom(seule.de)} demande à ${nom(seule.a)}` : "Les réponses arrivent"}</h1>
    ${seule ? `<p class="question">${h(seule.texte)}</p>` : `<ul class="bilan">${v.questions.map((q) => `<li><small>${nom(q.de)} demande à ${nom(q.a)}</small><p>${h(q.texte)}</p></li>`).join("")}</ul>`}
    ${attente()}${maCarte()}${tableau()}${arret()}`;
}

function ecranVote(g) {
  const k = v.nb_imposteurs, choix = v.mon_vote ?? [], plein = choix.length >= k;
  g.vote = (x, b) => faire("voter", { p_pour: +x }, b);
  const bouton = (id) => {
    if (!v.dedans || id === v.moi) return "";
    const choisi = choix.includes(id);
    return `<button class="gros ${choisi ? "" : "creux"}" data-a="vote" data-v="${id}" aria-pressed="${choisi}" aria-label="Désigner ${nom(id)}" ${k > 1 && plein && !choisi ? "disabled" : ""}>${choisi ? "Désigné" : "Désigner"}</button>`;
  };
  const consigne = !v.dedans ? "" : k === 1 ? (plein ? "Vote enregistré, tu peux encore en changer." : "Désigne quelqu'un.")
    : plein ? "Votes enregistrés. Pour changer, retire d'abord un nom." : `Désigne ${k} joueurs (${choix.length} sur ${k}).`;
  return `<h1>${k > 1 ? `Qui sont les ${k} imposteurs ?` : "Qui est l'imposteur ?"}</h1>${attente(consigne)}${tableau(bouton)}${maCarte()}${arret()}${discussion()}`;
}

function ecranChance(g) {
  const T = TEXTES[modeManche()], l = v.demasques;
  if (attendu()) {
    g.deviner = () => faire("deviner", { p_texte: app.querySelector("#essai").value }, app.querySelector("[data-a=deviner]"));
    return `<h1>Le vote te désigne</h1><p>Dernière chance : quel est ${T.le} des autres ?</p><div class="ligne"><input id="essai" maxlength="60" placeholder="Ta réponse" aria-label="Ta réponse" autocomplete="off" data-entree="deviner"><button class="gros" data-a="deviner">Valider</button></div>${maCarte()}${tableau()}${arret()}`;
  }
  return `<h1>Le vote a démasqué ${noms(l)}</h1>${attente(v.mon_essai ? `Ta réponse : « ${h(v.mon_essai)} ».` : `Dernière chance de deviner ${T.le} des autres.`)}${maCarte()}${tableau()}${arret()}`;
}

function ecranAvis(g) {
  const autre = v.ordre.find((i) => i !== v.moi);
  if (!attendu()) return `<h1>${v.dedans ? "Réponse envoyée" : "Même carte, ou pas ?"}</h1>${attente()}${maCarte()}${tableau()}${arret()}`;
  g.avis = (x) => { avis = x === "true"; dessiner(); };
  g.valider = () => faire("avis", { p_meme: avis, p_texte: app.querySelector("#essai")?.value ?? "" }, app.querySelector("[data-a=valider]"));
  return `<h1>${TEXTES[modeManche()].pareil}</h1><p>D'après toi, ${nom(autre)} et toi, vous avez…</p>${formulaireAvis(modeManche(), nom(autre), avis)}${maCarte()}${tableau()}${arret()}`;
}

function finImposteurs(g) {
  const k = v.imposteurs.length, d = v.demasques.length, juge = v.dedans && !v.imposteurs.includes(v.moi);
  g.accepter = (x, b) => faire("accepter", { p_qui: +x }, b);
  const titre = k === 1 ? (!d ? "L'imposteur s'échappe" : v.devines.length ? "L'imposteur a deviné" : "L'imposteur a perdu")
    : !d ? "Les imposteurs s'échappent" : d === k ? `Les ${k} imposteurs sont démasqués` : `${d} imposteur${pluriel(v.demasques)} sur ${k} démasqué${pluriel(v.demasques)}`;
  const ligne = (i) => {
    const essai = v.essais[i], pris = v.demasques.includes(i), malin = v.devines.includes(i);
    return `<li><p>${pris ? "Le vote a" : "Personne n'a"} démasqué <strong>${nom(i)}</strong>${toi(i)}${malin ? `, mais sa réponse est bonne : « ${h(essai)} ».` : `.${essai ? ` Sa réponse : « ${h(essai)} ».` : ""}`}</p>
      ${pris && !malin && essai && juge && present(i) ? `<button class="lien" data-a="accepter" data-v="${i}">Accepter quand même sa réponse</button>` : ""}</li>`;
  };
  const voix = v.ordre.map((i) => [i, v.ordre.filter((x) => (v.votes[x] ?? []).includes(i))]).filter(([, l]) => l.length).sort((a, b) => b[1].length - a[1].length);
  return `<h1>${titre}</h1><ul class="bilan">${v.imposteurs.map(ligne).join("")}</ul>
    ${devoiles([{ titre: "Les autres avaient", mot: v.commun }, { titre: k > 1 ? "Les imposteurs avaient" : `${nom(v.imposteurs[0])} avait`, mot: v.autre, fort: true }])}
    ${v.mode_manche === "personnage" && v.autre ? pointsCommuns(v.points_communs) : ""}
    ${voix.length ? `<section><h2>Votes</h2><ul class="voix">${voix.map(([i, l]) => `<li><b>${nom(i)}</b><span>${l.map(nom).join(", ")}</span></li>`).join("")}</ul></section>` : ""}${suiteDeManche()}`;
}

function finDuo(g) {
  const T = TEXTES[modeManche()];
  g.accepter = (x, b) => faire("accepter", { p_qui: +x }, b);
  return `<h1>${v.meme ? T.meme : T.differents}</h1>
    ${bilanDuo(v.meme, v.ordre.map((i) => { const a = v.avis[i]; return { nom: nom(i) + toi(i), avis: a,
      accepter: !v.meme && a?.essai && !a.trouve && v.dedans && i !== v.moi && present(i) ? `<button class="lien" data-a="accepter" data-v="${i}">Accepter quand même sa réponse</button>` : "" }; }))}
    ${devoiles(v.meme ? [{ titre: "Vous aviez", mot: v.cartes[v.ordre[0]] }] : v.ordre.map((i) => ({ titre: `${nom(i)} avait`, mot: v.cartes[i] })))}
    ${v.mode_manche === "personnage" && !v.meme ? pointsCommuns(v.points_communs) : ""}${suiteDeManche()}`;
}

/* ---------- Plus fort que ---------- */

function ecranDuel(g) {
  const cleManche = v.code + v.manche;
  if (duel.manche !== cleManche) {
    const memo = lire("barres", null);
    duel = { manche: cleManche, choix: null, cible: null, barres: memo?.manche === cleManche ? memo.par ?? {} : {} };
  }
  const deux = v.ordre.length === 2, question = v.question?.nom;
  const caches = v.ordre.filter((i) => !(i in v.trouves)), cibles = caches.filter((i) => i !== v.moi);
  const sur = (id) => v.dits.filter((d) => d.a === id); // ce qui a été dit du personnage de id
  const places = v.dedans ? [v.moi, ...v.ordre.filter((i) => i !== v.moi)] : v.ordre, k = v.ordre.indexOf(v.joueur);
  const suivant = [...v.ordre.slice(k + 1), ...v.ordre.slice(0, k)].find(present);
  const haut = bandeau(places.map(nom), v.attendus.map((i) => places.indexOf(i)), !!question, v.dedans ? 0 : -1, places.indexOf(suivant));
  const trouves = v.ordre.filter((i) => i in v.trouves);
  const dejaTrouves = trouves.length ? `<p>Déjà trouvé${pluriel(trouves)} : ${liste(trouves.map((i) => `${h(v.trouves[i][0])} (${nom(i)})`))}.</p>` : "";
  const ici = decouverte(v.dits.filter((d) => question && d.rang === v.rang && d.rep === "trouve").map((d) => d.a), v.moi, nom);
  // Le bandeau dit déjà qui on attend. À deux, on ne peut passer que quelqu'un qui a perdu la connexion.
  const absent = autresAttendus().find((i) => !v.joueurs.find((j) => j.id === i)?.la);
  const patience = deux && !absent ? "" : attente(absent ? `${nom(absent)} a perdu la connexion.` : "", false);

  if (!v.dedans) return `${haut}<h1>${question ? `${nom(v.question.de)} a choisi ${h(question)}` : `${nom(v.joueur)} choisit un personnage`}</h1>${ici}${patience}${maCarte()}
    ${caches.map((i) => savoir(`Le personnage ${de(nom(i))} est`, sur(i))).join("")}${dejaTrouves}${arret()}${discussion()}`;

  g.abandonner = (_, b) => { if (confirm("Abandonner la manche ? L'autre joueur marque un point.")) faire("duel_abandonner", {}, b); };
  const [monNom, anime, monImage] = v.mien, cache = caches.includes(v.moi), autre = cibles[0];
  const bas = `${dejaTrouves}${cache ? savoir(deux ? `${nom(autre)} sait que le tien est` : "Les autres savent que le tien est", sur(v.moi)) : ""}${deux ? `<button class="lien" data-a="abandonner">Abandonner la manche</button>` : arret()}${discussion()}`;
  if (question && attendu()) {
    g.rep = (p_rep, b) => faire("duel_repondre", { p_rep }, b);
    return `${haut}<h1>${nom(v.question.de)} a choisi ${h(question)}</h1>${ici}
      <div class="face"><div class="macarte">${fiche([monNom, "Ton personnage", monImage])}</div>${proposee(v.persos, question)}</div>${barreReponse(question)}${bas}`;
  }

  if (!cibles.includes(duel.cible)) duel.cible = cibles.find((i) => v.ordre.indexOf(i) > v.ordre.indexOf(v.moi)) ?? cibles[0];
  const barres = () => (duel.barres[duel.cible] ??= []);
  const doffice = () => ecartes(v.dits, duel.cible, v.doubles);
  const ficheCible = () => savoir(`Le personnage ${de(nom(duel.cible))} est`, sur(duel.cible));
  duel.marque = () => marquerGrille(duel.choix, new Set(barres()), doffice(), deux ? "" : nom(duel.cible));
  const proposer = (p_nom, b) => faire("duel_choisir", { p_nom }, b);
  Object.assign(g, {
    cible: (x) => { duel.cible = +x; app.querySelector("#fiche").innerHTML = ficheCible(); duel.marque(); },
    choisir: (x) => { duel.choix = duel.choix === x ? null : x; duel.marque(); montrerChoix(); },
    barrer: (x) => {
      if (doffice().has(x)) return;
      duel.barres[duel.cible] = barres().includes(x) ? barres().filter((y) => y !== x) : [...barres(), x];
      garder("barres", { manche: cleManche, par: duel.barres });
      duel.choix = null; duel.marque();
    },
    proposer: (_, b) => proposer(duel.choix, b),
    proposerAutre: () => proposer(nomSaisi(v.persos), app.querySelector("[data-a=proposerAutre]")),
  });

  const faits = dejaDits(v.dits, cibles), dernier = annonce(deux ? sur(autre) : v.dits, nom, deux);
  const mien = `<div class="macarte neutre petite">${fiche([monNom, `Ton personnage (${anime})`, monImage])}</div>${cache ? "" : `<p class="note">Ton personnage est connu de tous, mais tu peux encore marquer des points.</p>`}`;
  const recherche = `${choixCible(cibles, duel.cible, nom)}<div id="fiche">${ficheCible()}</div>`;
  // Les explications disparaissent une fois qu'on a joué.
  const dejaJoue = v.dits.some((d) => d.de === v.moi), doubles = v.doubles ? " Plusieurs joueurs peuvent avoir le même personnage." : "";
  if (!question && v.joueur === v.moi) return `${haut}<h1>Choisis un personnage</h1>${deux ? "" : dernier}
    ${dejaJoue ? "" : `<p>${deux ? `${nom(autre)} dira si le sien est plus fort ou moins fort. Si c'est justement le sien, tu gagnes.` : `Tous ceux qui sont encore cachés diront si le leur est plus fort ou moins fort. Si c'est justement celui de quelqu'un, tu marques 1 point.${doubles}`}</p>`}
    ${mien}${recherche}${grille(v.persos, "choisir", faits)}${autreNom}${bas}${barreChoix}`;
  return `${haut}${question ? `<h1>${v.question.de === v.moi ? "Tu as" : `${nom(v.question.de)} a`} choisi ${h(question)}</h1>${ici}${deux ? `<p>${nom(autre)} doit dire si le sien est plus fort ou moins fort.</p>` : v.ma_reponse ? `<p>Ta réponse est envoyée. Toutes s'afficheront ensemble.</p>` : ""}`
    : `<h1>${nom(v.joueur)} choisit un personnage</h1>${dernier}${cache && !sur(v.moi).length ? "<p>Ensuite, tu diras si le tien est plus fort ou moins fort.</p>" : ""}`}
    ${patience}${mien}${recherche}<section><h2>En attendant, barre ceux que tu élimines</h2>${grille(v.persos, "barrer", faits)}</section>${bas}`;
}

function finDuel() {
  const deux = v.ordre.length === 2, g = v.gagnant;
  const titre = v.arret === "hote" ? "Manche arrêtée" : deux ? (g === v.moi ? "Tu as gagné" : `${nom(g)} a gagné`) : g == null ? "Tous les personnages sont trouvés" : g === v.moi ? "Personne n'a trouvé ton personnage" : `Personne n'a trouvé ${nom(g)}`;
  const note = (i) => {
    const d = v.dits.find((x) => x.a === i && (x.rep === "trouve" || x.rep === "parti"));
    return d ? (d.rep === "parti" ? "A quitté la partie" : `Trouvé par ${nom(d.de)}`) : "Jamais trouvé";
  };
  const perdant = v.ordre.find((i) => i !== g), sien = perdant === v.moi ? "ton personnage" : `le personnage ${de(nom(perdant))}`;
  const detail = v.arret === "hote" ? "" : v.arret === "abandon" ? `${perdant === v.moi ? "Tu as" : `${nom(perdant)} a`} abandonné.`
    : deux ? `${g === v.moi ? "Tu as" : `${nom(g)} a`} trouvé ${sien}.` : g != null ? "Rester le dernier caché rapporte 1 point." : "";
  return `<h1>${titre}</h1>${detail && `<p class="verdict">${detail}</p>`}
    ${devoiles(v.ordre.map((i) => ({ titre: `${nom(i)} avait`, mot: v.caches[i], fort: i === g, note: deux ? "" : note(i) })))}${suiteDeManche()}`;
}

/* ---------- Réglages et lancement (hôte) ---------- */

const envoyerReglages = () => appeler("regler", { p_code: S.code, p_jeton: S.jeton, p_mode: base(R.mode), p_regle: R.regle, p_tours: R.tours,
  p_reglages: { version: versionDe(R.mode), animes: R.tous.filter((a) => R.choisis.has(a)) } });

function gestesHote() {
  let envoi;
  const envoyer = () => { garderReglages(R); return envoyerReglages(); };
  // Les réglages partent un peu après le dernier clic, pour que les autres les voient.
  const change = () => {
    const b = app.querySelector("[data-a=lancer]");
    if (b) b.disabled = connectes() < 2 || !compter(R);
    clearTimeout(envoi);
    envoi = setTimeout(() => { if (S && R) envoyer().catch(() => {}); }, 500);
  };
  const avecImage = (x) => [...x, image(...x)];
  return {
    ...gestesReglages(R, change),
    mode: (m) => { R = reglagesDe(m); change(); dessiner(); },
    version: (x) => { R = reglagesDe(dansVersion(R.mode, x)); change(); dessiner(); },
    tours: (n) => { R.tours = +n; change(); },
    lancer: async (_, b) => {
      clearTimeout(envoi); b.disabled = true; erreur = "";
      try {
        await envoyer();
        await appeler("lancer", { p_code: S.code, p_jeton: S.jeton, p_paquet: R.mode === "duel"
          ? R.tous.filter((a) => R.choisis.has(a)).map((a) => ({ g: a, p: EQUIPES.get(a).map(avecImage) }))
          : tirables(donnees, R.mode, R.choisis).map((p) => ({ a: avecImage(p.a), b: avecImage(p.b), c: p.c })) });
      } catch (err) { erreur = expliquer(err); dessiner(); scrollTo(0, 0); return; }
      relire();
    },
  };
}
