import assert from "node:assert/strict";
import { test } from "node:test";
import { kartKonuFiltresiHazirla, kartKonuSecenekleri, kartKonuyaUyuyor } from "../src/utils/kartKonuFiltresi.mjs";
import { planGorevBaglantisiniOku, planGorevHedefi } from "../src/utils/calismaPlaniYollari.mjs";

test("Kartlar ad benzerliğiyle eşleşmez ve ana konu filtresi alt konuları kapsar", () => {
    const konular = kartKonuSecenekleri({ durum: "hazir", anaKonular: [
        { konuId: "a", baslik: "Ana konu", altKonular: [{ konuId: "b", baslik: "Düzenli ifadeler" }] },
        { konuId: "c", baslik: "Başka konu", altKonular: [] },
    ] });
    const kartlar = [{ konuId: "a" }, { konuId: "b" }, { konuBasligi: "Düzenli ifadeler" }, { konuId: "eski" }, { konuId: "c" }];
    const sec = secim => kartlar.filter(kart => kartKonuyaUyuyor(kart, secim, konular));
    assert.deepEqual(sec("konu:a"), kartlar.slice(0, 2));
    assert.deepEqual(sec("konu:b"), [kartlar[1]]);
    assert.deepEqual(sec("eslesmesiz"), kartlar.slice(2, 4));
    assert.deepEqual(sec(""), kartlar);
    assert.ok(kartKonuFiltresiHazirla(konular, kartlar, true).some(({ id }) => id === "eslesmesiz"));
    assert.ok(!kartKonuFiltresiHazirla(konular, kartlar, false).some(({ id }) => id === "eslesmesiz"));
});

test("Kart görevi mevcut Bugünkü Tekrarlar rotasını ve plan ilişkisini korur", () => {
    const plan = { _id: "1".repeat(24), dersId: "2".repeat(24) };
    const gorev = { _id: "3".repeat(24), tur: "kart" };
    const yol = new URL(planGorevHedefi(plan, gorev), "https://studyai.test");
    assert.equal(yol.pathname, `/dersler/${plan.dersId}/tekrarlar`);
    assert.deepEqual(planGorevBaglantisiniOku(yol.search), { plan: plan._id, gorev: gorev._id });
    assert.equal(planGorevBaglantisiniOku("?plan=geçersiz&gorev=00000"), null);
});
