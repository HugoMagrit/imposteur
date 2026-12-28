import test from "node:test";
import assert from "node:assert/strict";
import donnees from "../docs/donnees.js";
import { base, groupes, tirables, distribuer, points, pointsDuo, pareil, nbImposteurs, simple, equipes, distribuerDuel, MAX_JOUEURS } from "../docs/regles.js";

const paquetDe = (mode) => tirables(donnees, mode, new Set(groupes(donnees, mode)));

test("nombre d'imposteurs : toujours largement minoritaires", () => {
  assert.deepEqual([3, 4, 5, 6, 7, 11, 12, 16, 17, 20].map(nbImposteurs), [1, 1, 1, 1, 2, 2, 3, 3, 4, 4]);
  for (let n = 3; n <= MAX_JOUEURS; n++) assert.ok(nbImposteurs(n) <= n / 3, "trop d'imposteurs à " + n);
});

for (const mode of ["personnage", "lieu", "mot", "endroit"]) for (const regle of ["ignore", "sait", "sans"])
  test(`${mode}, imposteur « ${regle} », de 3 à ${MAX_JOUEURS} joueurs : cartes cohérentes`, () => {
    const paquet = paquetDe(mode);
    if (base(mode) === "lieu") assert.ok(paquet.every((p) => distribuer({ paquet: [p], graine: "z", manche: 1, nb: 5, mode, regle }).commun === p.a), "le lieu tiré est toujours celui de gauche");
    for (let nb = 3; nb <= MAX_JOUEURS; nb++) {
      const vus = Array(nb).fill(0), sortis = new Set();
      for (let manche = 1; manche <= paquet.length; manche++) {
        const d = distribuer({ paquet, graine: "g" + nb, manche, nb, mode, regle });
        assert.equal(new Set(d.imposteurs).size, nbImposteurs(nb));
        d.cartes.forEach((c, i) => {
          const imposteur = d.imposteurs.includes(i);
          assert.deepEqual(c.mot, imposteur ? d.autre : d.commun);
          assert.equal(c.averti, imposteur && regle !== "ignore");
        });
        assert.equal(d.autre === null, regle === "sans");
        assert.notDeepEqual(d.autre, d.commun);
        if (regle === "sans") assert.ok(!d.imposteurs.includes(d.ordre[0]));
        assert.equal(new Set(d.ordre).size, nb);
        d.imposteurs.forEach((i) => vus[i]++); sortis.add(d.paire);
      }
      assert.equal(sortis.size, paquet.length, "aucune paire répétée avant la fin de la pioche");
      if (nb < 8) assert.ok(vus.every((v) => v > (paquet.length * nbImposteurs(nb)) / nb / 2.5), `imposteurs mal répartis à ${nb} : ${vus}`);
    }
  });

test("à 2 : même carte ou deux cartes proches, une fois sur deux", () => {
  for (const mode of ["personnage", "lieu", "mot", "endroit"]) {
    const paquet = paquetDe(mode);
    let memes = 0;
    for (let manche = 1; manche <= 400; manche++) {
      const d = distribuer({ paquet, graine: "duo", manche, nb: 2, mode, regle: "sans" });
      const [a, b] = d.cartes.map((c) => c.mot);
      assert.equal(d.forme, "duo");
      assert.equal(d.meme, a === b);
      if (!d.meme) assert.deepEqual(new Set([a, b]), new Set([d.paire.a, d.paire.b]));
      assert.ok(d.cartes.every((c) => c.mot && !c.averti));
      memes += d.meme;
    }
    assert.ok(memes > 150 && memes < 250, `${memes} fois sur 400`);
  }
});

test("un animé décoché ne sort jamais, même dans les paires entre animés", () => {
  const choisis = new Set(groupes(donnees, "personnage").filter((a) => a !== "Naruto"));
  const l = tirables(donnees, "personnage", choisis);
  assert.ok(l.some((p) => p.g === "Entre animés"));
  assert.ok(l.every((p) => p.a[1] !== "Naruto" && p.b[1] !== "Naruto"));
});

test("sans animé : deux mots d'une paire ne se confondent jamais, et rien ne vient des animés", () => {
  const animes = new Set([...groupes(donnees, "personnage"), ...groupes(donnees, "lieu")]);
  const persos = new Set([...equipes(donnees).values()].flat().map((x) => simple(x[0])));
  const permis = new Set(["crocodile", "panda", "dragon", "queen"]); // mots courants qui sont aussi des noms de personnages
  for (const mode of ["mot", "endroit"]) {
    assert.ok(groupes(donnees, mode).length >= 8 && donnees[mode].length >= 200, mode);
    const uniques = new Set();
    for (const p of donnees[mode]) {
      assert.ok(!animes.has(p.g), p.g);
      assert.ok(p.a[1] === p.g && p.b[1] === p.g);
      assert.ok(!pareil(p.a[0], p.b[0]), `${p.a[0]} / ${p.b[0]}`);
      for (const [mot] of [p.a, p.b]) {
        assert.ok(mot.length <= 40 && !/[œæ]/i.test(mot), mot); // le serveur ne sait pas comparer « œ » et « oe »
        if (mode === "mot") { assert.ok(!uniques.has(simple(mot)), `${mot} est dans deux paires`); uniques.add(simple(mot)); }
        assert.ok(!persos.has(simple(mot)) || permis.has(simple(mot)), `${mot} est un personnage d'animé`);
      }
    }
  }
  assert.equal(new Set(donnees.endroit.map((p) => simple(p.a[0]))).size, donnees.endroit.length, "chaque lieu ne sort qu'une fois");
  assert.ok(donnees.questions.length >= 30 && donnees.questionsAnime.length >= 1);
  assert.ok(!donnees.questions.some((q) => /luffy|combat|animé/i.test(q)));
});

test("points", () => {
  assert.deepEqual(points({ nb: 3, imposteurs: [1], demasques: [1], devines: [] }), [1, 0, 1]);
  assert.deepEqual(points({ nb: 3, imposteurs: [1], demasques: [1], devines: [1] }), [0, 1, 0]);
  assert.deepEqual(points({ nb: 3, imposteurs: [1], demasques: [], devines: [] }), [0, 2, 0]);
  assert.deepEqual(points({ nb: 7, imposteurs: [0, 3], demasques: [3], devines: [] }), [2, 1, 1, 0, 1, 1, 1]);
  assert.deepEqual(points({ nb: 7, imposteurs: [0, 3], demasques: [0, 3], devines: [0] }), [1, 1, 1, 0, 1, 1, 1]);
  assert.deepEqual(pointsDuo({ meme: true, avis: [{ meme: true }, { meme: false, trouve: false }] }), [1, 0]);
  assert.deepEqual(pointsDuo({ meme: false, avis: [{ meme: false, trouve: true }, { meme: false, trouve: false }] }), [2, 1]);
});

test("une réponse un peu différente est acceptée", () => {
  for (const [a, b] of [["kakashi hatake", "Kakashi"], ["Todoroki", "Shoto Todoroki"], ["LIVAI", "Livaï"], ["l", "L"]]) assert.ok(pareil(a, b), a);
  for (const [a, b] of [["", "Kakashi"], ["Gon", "Gojo"], ["Lig", "Light"], ["Light", "L"]]) assert.ok(!pareil(a, b), a);
});

test("chaque image pointe vers une source autorisée par la page", () => {
  for (const [nom, url] of Object.entries(donnees.images)) assert.match(url, /^https:\/\/(s4\.anilist\.co|raw\.githubusercontent\.com\/PokeAPI)\//, nom);
});

test(`plus fort que, de 2 à ${MAX_JOUEURS} joueurs : un personnage différent chacun, tous du même animé`, () => {
  const eq = equipes(donnees), animes = [...eq.keys()];
  assert.ok(!eq.has("Entre animés"));
  for (const [g, noms] of Object.entries(donnees.duel)) assert.ok(noms.every((n) => eq.get(g).some((x) => x[0] === n)), g);
  // Deux noms qui se simplifieraient pareil feraient trouver quelqu'un à tort.
  assert.equal(simple("Évoli"), simple("evoli "));
  for (const [g, l] of eq) { assert.ok(l.length >= 4, g); assert.equal(new Set(l.map((x) => simple(x[0])).filter(Boolean)).size, l.length, g); }
  for (let nb = 2; nb <= MAX_JOUEURS; nb++) {
    const vus = new Set();
    for (let manche = 1; manche <= 60; manche++) {
      const d = distribuerDuel({ equipes: eq, animes, graine: "x", manche, nb });
      assert.equal(d.doubles, false);
      assert.equal(d.caches.length, nb);
      assert.equal(new Set(d.caches.map((c) => c[0])).size, nb);
      assert.ok(d.persos.length >= nb + 2);
      assert.ok(d.caches.every((c) => c[1] === d.anime && d.persos.includes(c)));
      assert.equal(d.premier, (manche - 1) % nb);
      vus.add(d.anime);
    }
    assert.equal(vus.size, animes.filter((a) => eq.get(a).length >= nb + 2).length);
  }
  // Un petit animé avec trop de joueurs : plusieurs peuvent recevoir le même personnage.
  const petit = new Map([["Petit", eq.get("One Piece").slice(0, 6)]]);
  const serre = distribuerDuel({ equipes: petit, animes: ["Petit"], graine: "x", manche: 1, nb: 15 });
  assert.equal(serre.doubles, true);
  assert.equal(serre.caches.length, 15);
});
