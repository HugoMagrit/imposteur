import test from "node:test";
import assert from "node:assert/strict";
import donnees from "../docs/donnees.js";
import { groupes, tirables, distribuer, points } from "../docs/regles.js";

for (const mode of ["personnage", "lieu"]) for (const regle of ["ignore", "sait", "sans"]) for (const nb of [3, 5, 8])
  test(`${mode} ${regle} ${nb} joueurs : un seul imposteur, cartes cohérentes`, () => {
    const paquet = tirables(donnees, mode, new Set(groupes(donnees, mode)));
    const vus = Array(nb).fill(0);
    const sortis = new Set();
    for (let manche = 1; manche <= paquet.length; manche++) {
      const d = distribuer({ paquet, graine: "g" + nb, manche, nb, mode, regle });
      const autres = d.cartes.filter((_, i) => i !== d.imposteur);
      assert.ok(autres.every((c) => c.mot === d.commun && !c.averti));
      const moi = d.cartes[d.imposteur];
      assert.equal(moi.mot === null, regle === "sans");
      assert.notDeepEqual(moi.mot, d.commun);
      assert.equal(moi.averti, regle !== "ignore");
      if (regle === "sans") assert.notEqual(d.ordre[0], d.imposteur);
      assert.equal(new Set(d.ordre).size, nb);
      vus[d.imposteur]++; sortis.add(d.paire);
    }
    assert.equal(sortis.size, paquet.length, "aucune paire répétée avant la fin de la pioche");
    if (nb === 3) assert.ok(vus.every((v) => v > paquet.length / 6), "imposteur réparti : " + vus);
  });

test("un animé décoché ne sort jamais, même dans les paires entre animés", () => {
  const choisis = new Set(groupes(donnees, "personnage").filter((a) => a !== "Naruto"));
  const l = tirables(donnees, "personnage", choisis);
  assert.ok(l.some((p) => p.g === "Entre animés"));
  assert.ok(l.every((p) => p.a[1] !== "Naruto" && p.b[1] !== "Naruto"));
});

test("points", () => {
  assert.deepEqual(points({ nb: 3, imposteur: 1, demasque: true, devine: false }), [1, 0, 1]);
  assert.deepEqual(points({ nb: 3, imposteur: 1, demasque: true, devine: true }), [0, 1, 0]);
  assert.deepEqual(points({ nb: 3, imposteur: 1, demasque: false, devine: false }), [0, 2, 0]);
});

test("chaque image pointe vers une source autorisée par la page", () => {
  for (const [nom, url] of Object.entries(donnees.images)) assert.match(url, /^https:\/\/(s4\.anilist\.co|raw\.githubusercontent\.com\/PokeAPI)\//, nom);
});
