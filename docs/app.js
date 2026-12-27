import donnees from "./donnees.js";
import { hasard, melanger, groupes, tirables, cle, distribuer, points, versLien, depuisLien } from "./regles.js";

const app = document.getElementById("app");
const h = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const lire = (k, defaut) => { try { return JSON.parse(localStorage.getItem("imposteur." + k)) ?? defaut; } catch { return defaut; } };
const garder = (k, v) => { try { localStorage.setItem("imposteur." + k, JSON.stringify(v)); } catch { /* navigation privée */ } };
const graineNeuve = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (o) => o.toString(36)).join("");

const TEXTES = {
  personnage: { titre: "Personnage", le: "le personnage", ton: "Ton personnage", rien: "Tu n'as aucun personnage." },
  lieu: { titre: "Lieu", le: "le lieu", ton: "Ton lieu", rien: "Tu n'as aucun lieu." },
};
const REGLES = {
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
};

let reglages = null; // écran de préparation
let partie = null;   // partie en cours
let e = null;        // état de la manche
let actions = {};

function afficher(html, gestes = {}, mode = partie?.mode ?? reglages?.mode ?? "") {
  document.body.dataset.mode = mode;
  app.innerHTML = html;
  actions = gestes;
  scrollTo(0, 0);
  const titre = app.querySelector("h1");
  if (titre) { titre.tabIndex = -1; titre.focus({ preventScroll: true }); }
}

app.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-a]");
  if (b && !b.disabled) actions[b.dataset.a]?.(b.dataset.v, b);
});
app.addEventListener("change", (ev) => { const c = ev.target; if (c.dataset.c) actions[c.dataset.c]?.(c.value, c); });
app.addEventListener("input", (ev) => { const c = ev.target; if (c.dataset.i) actions[c.dataset.i]?.(c.value, c); });
app.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && ev.target.dataset.entree) { ev.preventDefault(); actions[ev.target.dataset.entree]?.(); }
});

/* ---------- Accueil ---------- */

const tete = (x, yeux) => `<g transform="translate(${x} 0)"><path d="M50 8c26 0 40 16 40 42S72 104 50 104 10 76 10 50 24 8 50 8z"/>${yeux}</g>`;
const YEUX = `<path class="blanc" d="M24 50h20v12H24zM56 50h20v12H56z"/>`;
const YEUX_IMPOSTEUR = `<path class="blanc" d="M22 44l24 9c-2 13-20 11-24-9zM78 44l-24 9c2 13 20 11 24-9z"/>`;
const DESSINS = {
  personnage: `<svg viewBox="0 0 320 108" aria-hidden="true">${tete(0, YEUX)}${tete(108, YEUX_IMPOSTEUR)}${tete(216, YEUX)}</svg>`,
  lieu: `<svg viewBox="0 0 320 108" aria-hidden="true">${[0, 216].map((x) => `<path transform="translate(${x} 0)" d="M2 12c30 8 66 8 96 0l-4 18H86v12h8v10h-8v52H72V52H28v52H14V52H6V42h8V30H6zM28 30v12h44V30z"/>`).join("")}<g transform="translate(108 0)"><path d="M20 26h60v78H20z"/><text class="blanc" x="50" y="86" text-anchor="middle" font-size="58">?</text></g></svg>`,
};

function accueil() {
  partie = e = reglages = null;
  if (location.hash) history.replaceState(null, "", location.pathname);
  afficher(`
    <h1 class="logo">L'imposteur</h1>
    <div class="planche">
      <button class="case rose" data-a="mode" data-v="personnage">${DESSINS.personnage}
        <strong>Personnage</strong><span>Tout le monde a le même, sauf un. Dites un mot chacun, trouvez l'intrus.</span></button>
      <button class="case bleu" data-a="mode" data-v="lieu">${DESSINS.lieu}
        <strong>Lieu</strong><span>L'imposteur ne sait pas où vous êtes. Posez-vous des questions pour le coincer.</span></button>
    </div>`, { mode: preparer }, "");
}

/* ---------- Préparation ---------- */

function preparer(mode) {
  const tous = groupes(donnees, mode);
  const memo = lire("reglages." + mode, {});
  const exclus = new Set(memo.exclus ?? (mode === "lieu" ? ["Vie réelle"] : []));
  reglages = {
    mode, tous,
    noms: lire("noms", ["", "", ""]),
    regle: REGLES[mode].some(([r]) => r === memo.regle) ? memo.regle : REGLES[mode][0][0],
    choisis: new Set(tous.filter((a) => !exclus.has(a))),
  };
  ecranPreparation();
}

function ecranPreparation() {
  const R = reglages;
  const compte = () => tirables(donnees, R.mode, R.choisis).length;
  const maj = () => {
    const n = compte();
    app.querySelector("#compte").textContent = n
      ? `${n} ${R.mode === "lieu" ? "lieux" : "paires"} dans la pioche.` : "Coche au moins un animé pour jouer.";
    app.querySelectorAll(".lancer").forEach((b) => (b.disabled = !n));
  };
  const cocher = (tout) => {
    R.choisis = new Set(tout ? R.tous : []);
    app.querySelectorAll("[data-c=anime]").forEach((c) => (c.checked = tout));
    maj();
  };
  const redessiner = () => { const y = scrollY; ecranPreparation(); scrollTo(0, y); };
  afficher(`
    <button class="lien" data-a="retour">Retour</button>
    <h1>${TEXTES[R.mode].titre}</h1>
    <section><h2>Joueurs</h2>
      <ol class="joueurs">${R.noms.map((n, i) => `<li><input data-i="nom" data-v="${i}" value="${h(n)}" maxlength="16" placeholder="Joueur ${i + 1}" aria-label="Nom du joueur ${i + 1}" autocomplete="off">
        ${R.noms.length > 3 ? `<button class="lien" data-a="retirer" data-v="${i}" aria-label="Retirer le joueur ${i + 1}">Retirer</button>` : ""}</li>`).join("")}</ol>
      ${R.noms.length < 8 ? `<button class="lien" data-a="ajouter">Ajouter un joueur</button>` : ""}
    </section>
    <section><h2>Animés</h2>
      <p class="outils"><button class="lien" data-a="tout">Tout cocher</button><button class="lien" data-a="rien">Tout décocher</button></p>
      <div class="animes">${R.tous.map((a) => `<label><input type="checkbox" data-c="anime" value="${h(a)}" ${R.choisis.has(a) ? "checked" : ""}><span>${h(a)}</span></label>`).join("")}</div>
      <p id="compte" role="status"></p>
    </section>
    <section><h2>L'imposteur</h2>
      <div class="regles">${REGLES[R.mode].map(([v, t]) => `<label><input type="radio" name="regle" data-c="regle" value="${v}" ${R.regle === v ? "checked" : ""}><span>${t}</span></label>`).join("")}</div>
    </section>
    <div class="actions">
      <button class="gros lancer" data-a="local">Jouer sur ce téléphone</button>
      <button class="gros creux lancer" data-a="lien">Chacun sur son téléphone</button>
    </div>`, {
    retour: accueil,
    nom: (v, c) => { R.noms[c.dataset.v] = v; },
    ajouter: () => { R.noms.push(""); redessiner(); app.querySelectorAll(".joueurs input")[R.noms.length - 1].focus(); },
    retirer: (i) => { R.noms.splice(i, 1); redessiner(); },
    anime: (v, c) => { c.checked ? R.choisis.add(v) : R.choisis.delete(v); maj(); },
    tout: () => cocher(true), rien: () => cocher(false),
    regle: (v) => { R.regle = v; },
    local: () => lancer(true), lien: () => lancer(false),
  });
  maj();
}

function lancer(local) {
  const R = reglages;
  garder("noms", R.noms);
  garder("reglages." + R.mode, { regle: R.regle, exclus: R.tous.filter((a) => !R.choisis.has(a)) });
  const pris = new Set();
  const noms = R.noms.map((n, i) => {
    const base = n.trim() || `Joueur ${i + 1}`;
    let nom = base;
    for (let k = 2; pris.has(nom.toLowerCase()); k++) nom = `${base} ${k}`;
    pris.add(nom.toLowerCase());
    return nom;
  });
  partie = { mode: R.mode, regle: R.regle, graine: graineNeuve(), noms, animes: R.tous.filter((a) => R.choisis.has(a)), local };
  if (local) {
    partie.scores = noms.map(() => 0);
    commencer(1);
  } else {
    history.replaceState(null, "", "#" + versLien(donnees, partie));
    partie.createur = true;
    partage();
  }
}

// Sur un seul téléphone, on évite les paires déjà sorties lors des parties précédentes.
function paquet() {
  const tout = tirables(donnees, partie.mode, new Set(partie.animes));
  if (!partie.local) return tout;
  if (!partie.paquet) {
    const vues = new Set(lire("vues", []));
    const neuves = tout.filter((p) => !vues.has(cle(p)));
    partie.paquet = neuves.length ? neuves : tout;
  }
  return partie.paquet;
}

function commencer(manche) {
  partie.manche = manche;
  e = { ...distribuer({ paquet: paquet(), graine: partie.graine, manche, nb: partie.noms.length, mode: partie.mode, regle: partie.regle }),
    tour: 0, dits: partie.noms.map(() => []), idees: melanger(donnees.questions, hasard(partie.graine + "q" + manche)), idee: 0 };
  if (partie.local) {
    garder("vues", [...lire("vues", []).filter((k) => k !== cle(e.paire)), cle(e.paire)].slice(-150));
    passer(0);
  } else maCarte();
}

/* ---------- Carte secrète ---------- */

function carte(i) {
  const { mot, averti } = e.cartes[i];
  const T = TEXTES[partie.mode];
  const dessous = averti
    ? `<em>Tu es l'imposteur</em>${mot ? `<b>${h(mot[0])}</b><i>${h(mot[1])}</i>` : `<i>${T.rien} Bluffe, écoute, et devine celui des autres.</i>`}`
    : `<b>${h(mot[0])}</b><i>${h(mot[1])}</i>`;
  return `<button class="carte" id="carte" aria-label="Carte secrète : maintiens appuyé pour la voir">
    <span class="dessus">Maintiens appuyé pour voir</span><span class="dessous" hidden>${dessous}</span></button>`;
}

function brancherCarte(vue) {
  const c = app.querySelector("#carte");
  const dessous = c.querySelector(".dessous");
  const montrer = (oui) => {
    c.classList.toggle("ouverte", oui);
    dessous.hidden = !oui;
    if (oui) {
      const b = dessous.querySelector("b");
      if (b) b.classList.toggle("long", Math.max(...b.textContent.split(/[\s-]/).map((m) => m.length)) > 8 || b.textContent.length > 20);
      vue?.();
    }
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
  afficher(`${entete()}<h1>Carte de ${h(partie.noms[i])}</h1><p>Seulement ${h(partie.noms[i])} regarde l'écran.</p>${carte(i)}
    <button class="gros" data-a="retour">Reprendre la manche</button>`, { retour: table, quitter });
  brancherCarte();
}

/* ---------- Manche sur un seul téléphone ---------- */

function tableau() {
  return `<div class="tableau">${e.ordre.map((i) => `<div><h3>${h(partie.noms[i])}</h3>
    <ul>${e.dits[i].map((d) => d.rep === undefined ? `<li>${h(d.mot)}</li>` : `<li>${h(d.mot)} <mark class="${d.rep ? "oui" : "non"}">${d.rep ? "Oui" : "Non"}</mark></li>`).join("")}</ul>
    <button class="lien" data-a="revoir" data-v="${i}">Revoir sa carte</button></div>`).join("")}</div>`;
}

function table() {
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
    <div class="cibles" role="radiogroup" aria-label="À qui ?">${autres.map((i) => `<label><input type="radio" name="cible" data-c="cible" value="${i}" ${i === e.cible ? "checked" : ""}><span>à ${h(partie.noms[i])}</span></label>`).join("")}</div>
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

const reponse = () => `<dl class="reponse"><div><dt>Les autres avaient</dt><dd><b>${h(e.commun[0])}</b><i>${h(e.commun[1])}</i></dd></div>
  <div class="impo"><dt>${h(partie.noms[e.imposteur])} avait</dt><dd>${e.autre ? `<b>${h(e.autre[0])}</b><i>${h(e.autre[1])}</i>` : "<b>Rien</b>"}</dd></div></dl>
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

/* ---------- Chacun sur son téléphone ---------- */

function partage() {
  afficher(`<button class="lien" data-a="retour">Retour</button><h1>Envoie le lien</h1>
    <p>Chaque joueur l'ouvre sur son téléphone et choisit son nom. Parlez-vous en vrai ou en vocal.</p>
    <p class="adresse" id="adresse">${h(location.href)}</p>
    <div class="actions"><button class="gros" data-a="envoyer">${navigator.share ? "Envoyer le lien" : "Copier le lien"}</button>
    <button class="gros creux" data-a="suite">Choisir mon nom</button></div>`, {
    retour: () => { const m = partie.mode; accueil(); preparer(m); },
    suite: choisirNom,
    envoyer: async (_, b) => {
      try {
        if (navigator.share) await navigator.share({ title: "L'imposteur", url: location.href });
        else { await navigator.clipboard.writeText(location.href); b.textContent = "Lien copié"; }
      } catch (err) {
        if (err.name === "AbortError") return;
        getSelection().selectAllChildren(app.querySelector("#adresse"));
        b.textContent = "Copie le lien affiché";
      }
    },
  });
}

function choisirNom() {
  afficher(`<h1>Qui es-tu ?</h1><p>Mode ${TEXTES[partie.mode].titre}. Choisis bien ton nom : celui d'un autre te montrerait sa carte.</p>
    <div class="actions">${partie.noms.map((n, i) => `<button class="gros" data-a="moi" data-v="${i}">${h(n)}</button>`).join("")}</div>
    ${partie.createur ? `<button class="lien" data-a="lien">Revoir le lien</button>` : ""}`, {
    moi: (v) => { partie.moi = +v; garder("place", { graine: partie.graine, moi: +v, manche: 1 }); commencer(1); },
    lien: partage,
  });
}

function maCarte() {
  garder("place", { graine: partie.graine, moi: partie.moi, manche: partie.manche });
  const T = TEXTES[partie.mode];
  const ordre = e.ordre.map((i) => h(partie.noms[i])).join(", ");
  afficher(`${entete()}<h1>${T.ton}</h1>${carte(partie.moi)}
    <p><strong>${h(partie.noms[e.ordre[0]])}</strong> commence. Ordre : ${ordre}.</p>
    <p>${partie.mode === "lieu" ? "À ton tour, pose une question sur le lieu au joueur de ton choix. Il répond par oui ou non." : "À ton tour, dis un seul mot sur ton personnage."} Après deux ou trois tours, votez.</p>
    ${partie.mode === "lieu" ? `<p class="idee"><span id="idee">${h(e.idees[0])}</span> <button class="lien" data-a="idee">Autre idée de question</button></p>` : ""}
    <div id="fin"><button class="gros" data-a="fini">On a voté</button></div>
    <p class="caler">Tout le monde doit être à la manche ${partie.manche}.
      ${partie.manche > 1 ? `<button class="lien" data-a="manche" data-v="-1">Manche précédente</button>` : ""}
      <button class="lien" data-a="manche" data-v="1">Manche suivante</button></p>`, {
    quitter,
    idee: () => { e.idee++; app.querySelector("#idee").textContent = e.idees[e.idee % e.idees.length]; },
    fini: () => { app.querySelector("#fin").innerHTML = `<p>L'imposteur démasqué peut encore deviner ${T.le} des autres. Tout le monde est prêt ?</p><button class="gros" data-a="voir">Voir la réponse</button>`; },
    voir: reponseLien,
    manche: (v) => commencer(Math.max(1, partie.manche + +v)),
  });
  brancherCarte();
}

function reponseLien() {
  afficher(`${entete()}<h1>C'était ${h(partie.noms[e.imposteur])}</h1>${reponse()}
    <button class="gros" data-a="suivante">Manche ${partie.manche + 1}</button>`, { quitter, suivante: () => commencer(partie.manche + 1) });
}

function demarrer() {
  const code = location.hash.slice(1);
  if (!code) return accueil();
  const p = depuisLien(donnees, code);
  if (!p || p === "version") {
    partie = null;
    return afficher(`<h1>Lien périmé</h1><p>${p ? "Les personnages ou les lieux ont été mis à jour depuis la création de cette partie. Rechargez la page, puis créez une nouvelle partie." : "Ce lien est incomplet. Demande à celui qui a créé la partie de te le renvoyer."}</p>
      <button class="gros" data-a="accueil">Créer une partie</button>`, { accueil }, "");
  }
  partie = { ...p, local: false };
  const place = lire("place", null);
  if (place?.graine === partie.graine && partie.noms[place.moi]) { partie.moi = place.moi; return commencer(place.manche); }
  choisirNom();
}

addEventListener("hashchange", () => { if (location.hash) demarrer(); });
demarrer();
