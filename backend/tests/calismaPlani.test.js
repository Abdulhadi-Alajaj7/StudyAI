import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import GunlukPlan from "../models/GunlukPlan.js";
import Ders from "../models/Ders.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Materyal from "../models/Materyal.js";
import Test from "../models/Test.js";
import Sinav from "../models/Sinav.js";
import CalismaKarti from "../models/CalismaKarti.js";
import Kullanici from "../models/Kullanici.js";
import calismaPlaniRoutes from "../routes/calismaPlaniRoutes.js";
import { enYakinSinavlariBul, oncelikliKonulariSirala, planGunu } from "../utils/calismaPlaniOnceligi.js";
import { gorevBaslat, gorevTamamlanmasiniKontrolEt, planGetir, planOlustur, planlariListele, planYenile } from "../services/calismaPlaniService.js";

const id = () => new mongoose.Types.ObjectId();
const ayni = (a, b) => String(a) === String(b);
const harita = (dersId, konuId) => ({
    dersId, durum: "hazir", anaKonular: [{ altKonular: [{ konuId, baslik: konuId }] }],
});

test("Plan önceliği en yakın sınavı bir kez sayar ve tanılayıcı adaylara sahte hâkimiyet vermez", () => {
    const bugun = planGunu(new Date("2026-11-29T21:00:00Z"));
    assert.equal(bugun, "2026-11-30");
    const sinavlar = enYakinSinavlariBul([
        { dersId: "b", tarih: "2026-11-29" }, { dersId: "a", tarih: "2026-12-02" },
        { dersId: "a", tarih: "2026-12-06" }, { dersId: "c", tarih: "2026-12-01" },
    ], bugun);
    assert.deepEqual([...sinavlar.entries()].map(([ders, { kalanGun }]) => [ders, kalanGun]), [["a", 2], ["c", 1]]);
    const analiz = new Map([
        ["a", [{ konuId: "hedef", yuzde: 20, dogruSayisi: 1, yanlisSayisi: 4 }]],
        ["b", [{ konuId: "guclu", yuzde: 80, dogruSayisi: 4, yanlisSayisi: 1 }]],
        ["c", [{ konuId: "yeni", yuzde: null, dogruSayisi: 0, yanlisSayisi: 1 }]],
    ]);
    const sonuc = oncelikliKonulariSirala([harita("b", "guclu"), harita("c", "yeni"), harita("a", "hedef")], analiz, sinavlar);
    assert.deepEqual(sonuc.map(({ dersId, oncelik, hakimiyet }) => [dersId, oncelik, hakimiyet]), [["a", 81, 20], ["c", 55, null], ["b", 14, 80]]);
    assert.deepEqual(oncelikliKonulariSirala([harita("z", "x"), harita("a", "y")], new Map(), new Map()).map(konu => konu.dersId), ["a", "z"]);
    assert.deepEqual(oncelikliKonulariSirala([], new Map(), new Map()), []);
});

test("Plan yaşam döngüsü gerçek test ve kart kayıtlarını doğrular, sahipliği ve tek aktif planı korur", async t => {
    const kullaniciId = id(), yabanci = id(), dersId = id(), materyalId = id(), kartId = id(), yanlisId = id();
    const ders = { _id: dersId, dersAdi: "Veri Yapıları", materyallerOnaylandi: true, renk: "violet" };
    const konu = harita(dersId, "hedef");
    konu.anaKonular[0].altKonular[0].kaynakMateryalIds = [materyalId];
    let kaynakVar = true;
    const planlar = [], testler = [];
    const kart = { _id: kartId, dersId, konuId: "hedef", sonrakiTekrarTarihi: new Date(0) };
    const normalTest = { dersId, tamamlanmaTarihi: new Date(), sorular: [
        { _id: yanlisId, konuId: "hedef", dogruCevap: "A", ogrenciCevabi: "B" },
    ] };
    const komut = sonuc => ({ select() { return this; }, sort() { return this; }, lean() { return this; },
        then(resolve, reject) { return Promise.resolve(sonuc).then(resolve, reject); },
        cursor() { return { async *[Symbol.asyncIterator]() { yield* sonuc; }, async close() {} }; },
    });
    t.mock.method(Ders, "find", filtre => komut(kaynakVar && ayni(filtre.kullaniciId, kullaniciId) ? [ders] : []));
    t.mock.method(Ders, "findOne", filtre => komut(kaynakVar && ayni(filtre.kullaniciId, kullaniciId) && ayni(filtre._id, dersId) ? ders : null));
    t.mock.method(KonuHaritasi, "find", filtre => komut(kaynakVar && filtre.dersId.$in.some(id => ayni(id, dersId)) ? [konu] : []));
    t.mock.method(KonuHaritasi, "findOne", filtre => komut(kaynakVar && ayni(filtre.dersId, dersId) ? konu : null));
    t.mock.method(Materyal, "find", () => komut(kaynakVar ? [{ _id: materyalId, dersId }] : []));
    t.mock.method(Materyal, "exists", async () => kaynakVar);
    t.mock.method(Sinav, "find", () => komut([]));
    t.mock.method(CalismaKarti, "find", filtre => komut(
        filtre.konuId === kart.konuId || (filtre.konuId.$in?.includes(kart.konuId) && kart.sonrakiTekrarTarihi) ? [kart] : []
    ));
    t.mock.method(Test, "find", filtre => komut(filtre.planGorevId ?
        testler.filter(test => filtre.planGorevId.$in.some(id => ayni(id, test.planGorevId))) : [normalTest]));
    t.mock.method(GunlukPlan, "init", async () => {});
    const bul = filtre => planlar.filter(plan =>
        ayni(plan.kullaniciId, filtre.kullaniciId) && (!filtre._id || ayni(plan._id, filtre._id)) &&
        (!filtre.gun || plan.gun === filtre.gun) && (!filtre.aktifGun || plan.aktifGun === filtre.aktifGun));
    t.mock.method(GunlukPlan, "find", filtre => komut(bul(filtre).map(plan => GunlukPlan.hydrate(plan))));
    t.mock.method(GunlukPlan, "findOne", filtre => {
        const [plan] = bul(filtre);
        return komut(plan ? GunlukPlan.hydrate(plan) : null);
    });
    t.mock.method(GunlukPlan, "create", async veri => {
        if (bul(veri).length) throw Object.assign(new Error("Tekil indeks"), { code: 11000 });
        const plan = new GunlukPlan(veri);
        planlas(plan);
        return plan;
    });
    function planlas(plan) {
        const i = planlar.findIndex(g => ayni(g._id, plan._id));
        if (i < 0) planlar.push(plan.toObject());
        else planlar[i] = plan.toObject();
    }
    t.mock.method(GunlukPlan.prototype, "save", async function () {
        await this.validate();
        planlas(this);
        return this;
    });

    const oncekiSecret = process.env.JWT_SECRET;
    const secret = process.env.JWT_SECRET = "calisma-plani-yalniz-test";
    t.mock.method(Kullanici, "findById", id => komut({ _id: id, emailDogrulandi: true }));
    const app = express();
    app.use(express.json());
    app.use("/calisma-planlari", calismaPlaniRoutes);
    const sunucu = app.listen(0, "127.0.0.1");
    t.after(() => {
        sunucu.close();
        if (oncekiSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = oncekiSecret;
    });
    await once(sunucu, "listening");
    const adres = `http://127.0.0.1:${sunucu.address().port}/calisma-planlari`;
    const api = (yol = "", kisi) => fetch(adres + yol, { headers: kisi ? {
        authorization: `Bearer ${jwt.sign({ id: String(kisi) }, secret)}`,
    } : {} });
    assert.equal((await api()).status, 401);
    assert.deepEqual(await (await api("", kullaniciId)).json(), { planlar: [] });
    assert.deepEqual(await planlariListele(kullaniciId), []);
    const sonuclar = await Promise.all([planOlustur(kullaniciId), planOlustur(kullaniciId)]);
    assert.deepEqual(sonuclar.map(({ yeni }) => yeni).sort(), [false, true]);
    const plan = sonuclar[0].plan;
    assert.equal(planlar.length, 1);
    const planId = String(plan._id);
    assert.equal(plan.gun, planGunu());
    assert.deepEqual(plan.gorevler.map(gorev => gorev.tur), ["ozet", "tanilayici", "yanlis", "kart"]);
    const [ozet, testGorevi, yanlisGorevi, kartGorevi] = plan.gorevler.map(gorev => String(gorev._id));
    assert.equal((await api(`/${planId}`, yabanci)).status, 404);
    await assert.rejects(() => planGetir(yabanci, planId), { status: 404 });
    await assert.rejects(() => gorevBaslat(kullaniciId, planId, String(id())), { status: 404 });
    assert.equal((await planlariListele(kullaniciId))[0].durum, "bekliyor");

    await gorevBaslat(kullaniciId, planId, testGorevi);
    await gorevBaslat(kullaniciId, planId, yanlisGorevi);
    await gorevBaslat(kullaniciId, planId, kartGorevi);
    await assert.rejects(() => gorevTamamlanmasiniKontrolEt(kullaniciId, planId, testGorevi, true), { status: 409 });
    testler.push({ _id: id(), planGorevId: testGorevi, konuId: "ilgisisiz", kaynak: "adaptif", tamamlanmaTarihi: new Date() });
    assert.equal((await planGetir(kullaniciId, planId)).tamamlanan, 0);
    testler.push({ _id: id(), planGorevId: testGorevi, konuId: "hedef", kaynak: "adaptif", tamamlanmaTarihi: new Date() });
    const testTamam = await planGetir(kullaniciId, planId);
    assert.equal(testTamam.tamamlanan, 1);
    assert.ok(ayni(testTamam.gorevler[1].tamamlayanKayitId, testler[1]._id));
    testler.push({ _id: id(), planGorevId: yanlisGorevi, kaynak: "tekrar", tamamlanmaTarihi: new Date(),
        sorular: [{ tekrarSoruId: id(), konuId: "hedef" }] });
    assert.equal((await planGetir(kullaniciId, planId)).tamamlanan, 1);
    testler.push({ _id: id(), planGorevId: yanlisGorevi, kaynak: "tekrar", tamamlanmaTarihi: new Date(),
        sorular: [{ tekrarSoruId: yanlisId, konuId: "hedef" }] });
    kart.sonDegerlendirmeTarihi = new Date();
    kart.sonrakiTekrarTarihi = null; // İkinci kolay değerlendirme de bir gerçek değerlendirmedir.
    const kartTamam = await planGetir(kullaniciId, planId);
    assert.equal(kartTamam.tamamlanan, 3);
    assert.equal((await planGetir(kullaniciId, planId)).tamamlanan, 3);
    const yenilenen = await planYenile(kullaniciId, planId);
    assert.equal(yenilenen.konuId, "hedef");
    assert.deepEqual(yenilenen.gorevler.map(gorev => String(gorev._id)), [ozet, testGorevi, yanlisGorevi, kartGorevi]);
    kaynakVar = false;
    const tarihsel = await planGetir(kullaniciId, planId);
    assert.equal(tarihsel.dersAdi, ders.dersAdi);
    assert.equal(tarihsel.kaynakVar, false);
    assert.equal(tarihsel.aktif, false);
    assert.equal(tarihsel.tamamlanan, 3);
    await assert.rejects(() => planOlustur(kullaniciId), /hazır bir ders/);
});
