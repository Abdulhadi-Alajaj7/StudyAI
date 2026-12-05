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
import DersOzeti from "../models/DersOzeti.js";
import Kullanici from "../models/Kullanici.js";
import calismaPlaniRoutes from "../routes/calismaPlaniRoutes.js";
import testRoutes from "../routes/testRoutes.js";
import kimlikDogrula from "../middleware/auth.js";
import { dersleriGetir } from "../controllers/dersController.js";
import { haritadanKonuHakimiyetiniGetir } from "../services/konuHakimiyetService.js";
import { yanlislariGetir } from "../services/yanlislarService.js";
import { kayitliDersOzetiniGetir } from "../services/dersOzetiService.js";
import { enYakinSinavlariBul, planAnaKonusunuSec, planDersleriniSirala, planGunu } from "../utils/calismaPlaniOnceligi.js";
import {
    gorevBaslat, gorevTamamlanmasiniKontrolEt, planGetir, planOlustur, planlariListele,
    planTestBaslat, planTestOnerisi, planYenile,
} from "../services/calismaPlaniService.js";

const id = () => new mongoose.Types.ObjectId();
const ayni = (a, b) => String(a) === String(b);
const harita = (dersId, konuId) => ({
    dersId, durum: "hazir", anaKonular: [{ konuId: "ana", baslik: "Ana hedef", altKonular: [{ konuId, baslik: konuId }] }],
});

test("Dersler sınava ve hâkimiyete göre sıralanır, ana konularda harita sırası korunur", () => {
    const bugun = planGunu(new Date("2026-11-29T21:00:00Z"));
    assert.equal(bugun, "2026-11-30");
    const sinavlar = enYakinSinavlariBul([
        { dersId: "b", tarih: "2026-11-29" }, { dersId: "a", tarih: "2026-12-02" },
        { dersId: "a", tarih: "2026-12-06" }, { dersId: "c", tarih: "2026-12-01" },
    ], bugun);
    assert.deepEqual([...sinavlar.entries()].map(([ders, { kalanGun }]) => [ders, kalanGun]), [["a", 2], ["c", 1]]);
    const dersler = [["b", 0], ["a", 20], ["c", 70], ["d", null], ["e", 0], ["f", null], ["g", null]]
        .map(([id, gosterimYuzdesi]) => ({ id, hakimiyet: { gosterimYuzdesi }, sinav: sinavlar.get(id === "g" ? "a" : id) }));
    assert.deepEqual(planDersleriniSirala(dersler).map(ders => ders.id), ["c", "g", "a", "d", "f", "b", "e"]);
    const konular = [["z", 30], ["a", 30], ["c", null], ["b", null]].map(([konuId, gosterimYuzdesi]) => ({ konuId, gosterimYuzdesi }));
    assert.equal(planAnaKonusunuSec(konular).konuId, "c");
    konular[2].gosterimYuzdesi = 60;
    konular[3].gosterimYuzdesi = 80;
    assert.equal(planAnaKonusunuSec(konular).konuId, "z");
});

test("Yeni plan yaşam döngüsü ve eski alt konu kayıtları sahiplik ve gerçek çalışma koşullarını korur", async t => {
    const kullaniciId = id(), yabanci = id(), dersId = id(), materyalId = id(), kartId = id(), yanlisId = id();
    const ders = { _id: dersId, kullaniciId, dersAdi: "Veri Yapıları", materyallerOnaylandi: true, renk: "violet" };
    const konu = harita(dersId, "hedef");
    konu.anaKonular[0].altKonular[0].kaynakMateryalIds = [materyalId];
    const digerDersId = id(), surumId = id();
    const digerDers = { ...ders, _id: digerDersId, dersAdi: "İkinci ders" };
    const onaysizDers = { ...ders, _id: id(), dersAdi: "Onaysız ders", materyallerOnaylandi: false };
    const haritasizDers = { ...ders, _id: id(), dersAdi: "Haritası hazırlanan ders" };
    const gecersizKonuluDers = { ...ders, _id: id(), dersAdi: "Geçerli konusu olmayan ders" };
    const silinenDers = { ...ders, _id: id(), dersAdi: "Silinen ders", temizleniyor: true };
    const yarimSilinenDers = { ...ders, _id: id(), silmeNiyeti: "kullanici" };
    const yabanciDers = { ...ders, _id: id(), kullaniciId: yabanci };
    const dersler = [ders, digerDers, onaysizDers, haritasizDers, gecersizKonuluDers, silinenDers, yarimSilinenDers, yabanciDers];
    const digerHarita = harita(digerDersId, "ikinci-alt");
    digerHarita.anaKonular[0].altKonular[0].kaynakMateryalIds = [materyalId];
    digerHarita.anaKonular[0].sira = 2;
    digerHarita.parcaAtamaSurumu = 1;
    digerHarita.parcaKonuAtamalari = [{ materyalId, islemeId: id(), konuIds: ["ikinci-alt"] }];
    digerHarita.anaKonular.push({ konuId: "z-once", baslik: "Önce gelen ana konu", sira: 1,
        altKonular: [{ konuId: "z-alt", baslik: "İlk alt konu" }],
    });
    const gecersizHarita = harita(gecersizKonuluDers._id, " ");
    gecersizHarita.anaKonular.push({ konuId: "", altKonular: [{ konuId: "alt" }] });
    const haritalar = [konu, digerHarita, gecersizHarita, { ...harita(haritasizDers._id, "alt"), durum: "olusturuluyor" }];
    let kaynakVar = true;
    let tekrarDersiBekle, haritayiBekle, silmeTokeni;
    let kayitliOzet = null;
    const planlar = [], testler = [];
    const kart = { _id: kartId, dersId, konuId: "hedef", sonrakiTekrarTarihi: new Date(0) };
    const normalTest = { dersId, tamamlanmaTarihi: new Date(), sorular: [
        { _id: yanlisId, konuId: "hedef", dogruCevap: "A", ogrenciCevabi: "B" },
        { _id: id(), konuId: "baska", dogruCevap: "A", ogrenciCevabi: "B" },
    ] };
    const komut = sonuc => ({ select() { return this; }, sort() { return this; }, lean() { return this; }, session() { return this; },
        then(resolve, reject) { return Promise.resolve(sonuc).then(resolve, reject); },
        cursor() { return { async *[Symbol.asyncIterator]() { yield* sonuc; }, async close() {} }; },
    });
    const dersleriBul = filtre => kaynakVar ? dersler.filter(d =>
        ayni(d.kullaniciId, filtre.kullaniciId) &&
        (!filtre.temizleniyor || d.temizleniyor !== filtre.temizleniyor.$ne) &&
        (!filtre.silmeNiyeti || d.silmeNiyeti !== filtre.silmeNiyeti.$ne) &&
        (filtre.materyallerOnaylandi === undefined || d.materyallerOnaylandi === filtre.materyallerOnaylandi) &&
        (!filtre._id || filtre._id.$in?.some(id => ayni(id, d._id)) || ayni(filtre._id, d._id))) : [];
    t.mock.method(Ders, "find", filtre => komut(dersleriBul(filtre)));
    t.mock.method(Ders, "findOne", filtre => {
        const [ders] = dersleriBul(filtre);
        return komut(tekrarDersiBekle && filtre.materyallerOnaylandi === undefined ? tekrarDersiBekle(ders) : ders);
    });
    t.mock.method(Ders, "exists", async filtre => Boolean(dersleriBul(filtre).length));
    t.mock.method(Ders, "updateOne", async filtre => ({ matchedCount: dersleriBul(filtre).length }));
    t.mock.method(KonuHaritasi, "find", filtre => {
        const sonuc = kaynakVar ? haritalar.filter(h => h.durum === filtre.durum &&
            filtre.dersId.$in.some(id => ayni(id, h.dersId))) : [];
        return komut(haritayiBekle ? haritayiBekle(filtre, sonuc) : sonuc);
    });
    t.mock.method(KonuHaritasi, "findOne", filtre => komut(kaynakVar
        ? haritalar.find(h => ayni(filtre.dersId, h.dersId) && (!filtre.durum || filtre.durum === h.durum)) : null));
    t.mock.method(Materyal, "find", filtre => komut(kaynakVar
        ? [dersId, digerDersId].filter(id => filtre.dersId.$in?.some(d => ayni(d, id)) || ayni(filtre.dersId, id))
            .map(dersId => ({ _id: materyalId, dersId, aktifIslemeId: surumId })) : []));
    t.mock.method(Materyal, "exists", async () => assert.fail("Plan uygunluğu materyal sorgulamamalı."));
    t.mock.method(Materyal, "aggregate", async () => []);
    for (const model of [Ders, DersOzeti, Materyal, KonuHaritasi, CalismaKarti, Sinav, Test]) {
        t.mock.method(model, "deleteMany", async () => assert.fail(`${model.modelName} kayıtları korunmalı.`));
    }
    const simdi = Date.now();
    const sinavlar = [
        { dersId: onaysizDers._id, tarih: planGunu(new Date(simdi - 86_400_000)) },
        { dersId: onaysizDers._id, tarih: planGunu(new Date(simdi + 2 * 86_400_000)) },
        { dersId: onaysizDers._id, tarih: planGunu(new Date(simdi + 5 * 86_400_000)) },
    ];
    t.mock.method(Sinav, "find", filtre => komut(ayni(filtre.kullaniciId, kullaniciId)
        ? sinavlar.filter(sinav => filtre.dersId.$in.some(id => ayni(id, sinav.dersId)) && sinav.tarih >= filtre.tarih.$gte) : []));
    t.mock.method(DersOzeti, "findOne", filtre => {
        assert.equal(filtre.uzunluk, "orta");
        assert.equal(filtre.hedefAnahtari, "ana");
        return komut(kayitliOzet);
    });
    t.mock.method(CalismaKarti, "find", filtre => komut(
        filtre.konuId === kart.konuId || (filtre.konuId.$in?.includes(kart.konuId) &&
            kart.sonDegerlendirmeTarihi >= filtre.sonDegerlendirmeTarihi?.$gte) ? [kart] : []
    ));
    t.mock.method(Test, "find", filtre => komut(filtre.planGorevId
        ? testler.filter(test => filtre.planGorevId.$in.some(id => ayni(id, test.planGorevId)))
        : [...testler.filter(test => ayni(test.kullaniciId, filtre.kullaniciId) &&
            (filtre.dersId.$in?.some(id => ayni(id, test.dersId)) || ayni(filtre.dersId, test.dersId)) &&
            (filtre.durum?.$in?.includes(test.durum) || filtre.durum === test.durum) &&
            (!filtre.kaynak?.$ne || test.kaynak !== filtre.kaynak.$ne)),
            ...(filtre.dersId?.$in || filtre.kaynak?.$ne ? [normalTest] : [])]));
    const testiBul = filtre => testler.find(test =>
        ["_id", "kullaniciId", "dersId", "calismaPlaniId", "planGorevId"].every(k => !(k in filtre) || ayni(test[k], filtre[k])) &&
        (!filtre.durum || filtre.durum.$in?.includes(test.durum) || filtre.durum === test.durum));
    t.mock.method(Test, "findOne", filtre => komut(testiBul(filtre)));
    t.mock.method(Test, "findOneAndUpdate", (filtre, belge) => {
        const test = testiBul(filtre);
        return komut(test && Object.assign(test, belge.$set));
    });
    const session = Symbol("transaction");
    t.mock.method(mongoose.connection, "transaction", async islem => islem(session));
    t.mock.method(Test, "create", async ([test], ayarlar) => {
        assert.equal(ayarlar.session, session);
        if (testler.some(kayit => ayni(kayit._id, test._id))) throw Object.assign(new Error("Tekil indeks"), { code: 11000 });
        const yeni = { durum: "hazirlandi", ...test };
        testler.push(yeni);
        return [yeni];
    });
    t.mock.method(Test, "updateMany", async (filtre, guncelleme, ayarlar) => {
        assert.equal(ayarlar.session, session);
        assert.equal(ayarlar.overwriteImmutable, true);
        assert.equal(ayarlar.timestamps, false);
        assert.deepEqual(guncelleme, { $unset: { calismaPlaniId: "", planGorevId: "" } });
        const [ana, eski] = filtre.$or;
        for (const test of testler) {
            if (ayni(filtre.kullaniciId, test.kullaniciId) &&
                (ana.calismaPlaniId.$in.some(id => ayni(id, test.calismaPlaniId)) ||
                    (test.calismaPlaniId == null && eski.planGorevId.$in.some(id => ayni(id, test.planGorevId))))) {
                delete test.calismaPlaniId;
                delete test.planGorevId;
            }
        }
    });
    t.mock.method(GunlukPlan, "init", async () => {});
    const bul = filtre => planlar.filter(plan =>
        ayni(plan.kullaniciId, filtre.kullaniciId) && (!filtre._id || ayni(plan._id, filtre._id)) &&
        (!filtre.gun || plan.gun === filtre.gun) && (!filtre.aktifGun || plan.aktifGun === filtre.aktifGun) &&
        (!filtre.dersId || ayni(plan.dersId, filtre.dersId)) && (!filtre.aktifDersGunu || plan.aktifDersGunu === filtre.aktifDersGunu) &&
        (!filtre["gorevler._id"] || plan.gorevler.some(gorev => ayni(gorev._id, filtre["gorevler._id"]))) &&
        (!filtre.konuId || plan.konuId === filtre.konuId));
    t.mock.method(GunlukPlan, "find", filtre => komut(bul(filtre).map(plan => GunlukPlan.hydrate(plan))));
    t.mock.method(GunlukPlan, "findOne", filtre => {
        const [plan] = bul(filtre);
        return komut(plan ? GunlukPlan.hydrate(plan) : null);
    });
    t.mock.method(GunlukPlan, "create", async ([veri], ayarlar) => {
        assert.equal(ayarlar.session, session);
        if (bul({ kullaniciId: veri.kullaniciId, dersId: veri.dersId, aktifDersGunu: veri.aktifDersGunu }).length) {
            throw Object.assign(new Error("Tekil indeks"), { code: 11000 });
        }
        const plan = new GunlukPlan(veri);
        planlas(plan);
        return [plan];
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
    t.mock.method(GunlukPlan, "exists", filtre => komut(bul(filtre).length));
    t.mock.method(GunlukPlan, "updateOne", async filtre => {
        const hedef = filtre.gorevler.$elemMatch;
        const plan = bul(filtre).find(plan => plan.gorevler.some(gorev => ayni(gorev._id, hedef._id) &&
            (!hedef.testHazirlamaToken || ayni(gorev.testHazirlamaToken, hedef.testHazirlamaToken))));
        return { matchedCount: Number(Boolean(plan)) };
    });
    t.mock.method(GunlukPlan, "deleteMany", async (filtre, ayarlar) => {
        assert.equal(ayarlar.session, session);
        assert.deepEqual(Object.keys(filtre), ["kullaniciId"]);
        assert.ok(ayni(filtre.kullaniciId, kullaniciId));
        for (const plan of bul(filtre)) planlar.splice(planlar.indexOf(plan), 1);
    });

    const oncekiSecret = process.env.JWT_SECRET;
    const secret = process.env.JWT_SECRET = "calisma-plani-yalniz-test";
    t.mock.method(Kullanici, "findById", id => komut({
        _id: id, emailDogrulandi: true, calismaPlaniSilmeToken: ayni(id, kullaniciId) ? silmeTokeni : undefined,
    }));
    t.mock.method(Kullanici, "updateOne", async (filtre, guncelleme, ayarlar) => {
        assert.equal(ayarlar.session, session);
        if ("calismaPlaniSilmeToken" in filtre) {
            return { matchedCount: Number(ayni(filtre.calismaPlaniSilmeToken, silmeTokeni ?? null)) };
        }
        assert.ok(ayni(filtre._id, kullaniciId));
        silmeTokeni = guncelleme.$set.calismaPlaniSilmeToken;
        return { matchedCount: 1 };
    });
    const app = express();
    app.use(express.json());
    app.use("/calisma-planlari", calismaPlaniRoutes);
    app.get("/dersler", kimlikDogrula, dersleriGetir);
    app.use("/dersler", testRoutes);
    const sunucu = app.listen(0, "127.0.0.1");
    t.after(() => {
        sunucu.close();
        if (oncekiSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = oncekiSecret;
    });
    await once(sunucu, "listening");
    const adres = `http://127.0.0.1:${sunucu.address().port}`;
    const istek = (yol, kisi, method = "GET", body) => fetch(adres + yol, { method, body, headers: kisi ? {
        authorization: `Bearer ${jwt.sign({ id: String(kisi) }, secret)}`, "Content-Type": "application/json",
    } : {} });
    const api = (yol = "", kisi, method, body) => istek("/calisma-planlari" + yol, kisi, method, body);
    assert.equal((await api()).status, 401);
    assert.deepEqual(await (await api("", kullaniciId)).json(), { planlar: [] });
    assert.deepEqual(await planlariListele(kullaniciId), []);
    const secenekler = await (await api("/uygun-dersler", kullaniciId)).json();
    assert.equal(secenekler.dersler.length, 2);
    assert.ok(secenekler.dersler.every(ders => !Object.hasOwn(ders, "uygun")));
    assert.equal((await api("/ders-secenekleri")).status, 401);
    const tumSecenekler = (await (await api("/ders-secenekleri", kullaniciId)).json()).dersler;
    assert.equal(tumSecenekler.length, 5);
    assert.equal(tumSecenekler[0]._id, String(onaysizDers._id));
    assert.equal(tumSecenekler[0].sinav.kalanGun, 2);
    assert.equal(tumSecenekler[0].uygun, false);
    assert.equal(tumSecenekler[0].uygunOlmamaNedeni, "Ders materyalleri henüz onaylanmadı.");
    const secenekMap = new Map(tumSecenekler.map(ders => [ders._id, ders]));
    const derslerim = await (await istek("/dersler", kullaniciId)).json();
    assert.deepEqual(new Set(derslerim.dersler.map(ders => ders._id)),
        new Set(tumSecenekler.filter(ders => ders._id !== String(onaysizDers._id)).map(ders => ders._id)));
    assert.equal(secenekMap.get(String(dersId)).uygun, true);
    assert.equal(secenekMap.get(String(digerDersId)).uygun, true);
    assert.equal(secenekMap.has(String(silinenDers._id)), false);
    assert.equal(secenekMap.has(String(yarimSilinenDers._id)), false);
    assert.equal(secenekMap.has(String(yabanciDers._id)), false);
    assert.equal(secenekMap.get(String(haritasizDers._id)).uygunOlmamaNedeni, "Konu haritası henüz hazır değil.");
    assert.equal(secenekMap.get(String(gecersizKonuluDers._id)).uygunOlmamaNedeni, "Konu haritasında çalışma planına uygun ana ve alt konu bulunamadı.");
    for (const secilemez of [onaysizDers, haritasizDers, gecersizKonuluDers, silinenDers]) {
        await assert.rejects(() => planOlustur(kullaniciId, String(secilemez._id)), { status: secilemez === haritasizDers ||
            secilemez === gecersizKonuluDers ? 422 : 404 });
    }
    assert.deepEqual(await planlariListele(kullaniciId), []);
    await assert.rejects(() => planOlustur(kullaniciId), { status: 400 });
    const sonuclar = await Promise.all([planOlustur(kullaniciId, String(dersId)), planOlustur(kullaniciId, String(dersId))]);
    assert.deepEqual(sonuclar.map(({ yeni }) => yeni).sort(), [false, true]);
    const yeniPlan = sonuclar[0].plan;
    assert.equal(planlar.length, 1);
    const yeniId = String(yeniPlan._id);
    assert.equal(yeniPlan.konuId, "ana");
    assert.equal(yeniPlan.kapsam, "ana");
    assert.equal(yeniPlan.hakimiyet, 0);
    assert.deepEqual(yeniPlan.gorevler.map(gorev => gorev.tur), ["ozet", "kart", "yanlis", "adaptif"]);
    const [yeniOzet, yeniKart, yeniYanlis, yeniTest] = yeniPlan.gorevler.map(g => String(g._id));
    const digerPlan = await planOlustur(kullaniciId, String(digerDersId));
    assert.equal(digerPlan.yeni, true);
    assert.equal(digerPlan.plan.konuId, "z-once");
    assert.equal((await planGetir(kullaniciId, String(digerPlan.plan._id))).aktif, true);
    assert.equal((await planOlustur(kullaniciId, String(digerDersId))).yeni, false);
    assert.equal(Materyal.find.mock.callCount(), 0);
    await assert.rejects(() => planOlustur(yabanci, String(dersId)), { status: 404 });
    assert.equal((await api(`/${yeniId}`, yabanci)).status, 404);
    await assert.rejects(() => gorevBaslat(kullaniciId, yeniId, yeniTest), { status: 409 });
    await assert.rejects(() => gorevTamamlanmasiniKontrolEt(kullaniciId, yeniId, yeniOzet, true), { status: 404 });
    kayitliOzet = { _id: id(), kaynakSurumleri: [{ materyalId, aktifIslemeId: surumId }] };
    const kartAdimi = await gorevTamamlanmasiniKontrolEt(kullaniciId, yeniId, yeniOzet, true);
    assert.equal(kartAdimi.gorevler[1].durum, "devam_ediyor");
    const ilkTekrarTarihi = kart.sonrakiTekrarTarihi;
    const yanlisAdimi = await gorevTamamlanmasiniKontrolEt(kullaniciId, yeniId, yeniKart, true);
    assert.equal(yanlisAdimi.gorevler[1].durum, "atlandi");
    assert.equal(yanlisAdimi.gorevler[1].tamamlanmaTarihi, undefined);
    assert.equal(yanlisAdimi.gorevler[1].degerlendirilenIds, undefined);
    assert.equal(yanlisAdimi.gorevler[2].durum, "devam_ediyor");
    assert.equal((await planGetir(kullaniciId, yeniId)).gorevler[2].durum, "devam_ediyor");
    assert.equal(kart.sonrakiTekrarTarihi, ilkTekrarTarihi);
    assert.equal(kart.sonDegerlendirmeTarihi, undefined);
    assert.equal(yanlisAdimi.tamamlanan, 1);
    assert.equal(yanlisAdimi.atlanan, 1);
    assert.equal(yanlisAdimi.yuzde, 50);
    await assert.rejects(() => gorevTamamlanmasiniKontrolEt(kullaniciId, yeniId, yeniYanlis, false, true), { status: 409 });
    await assert.rejects(() => planYenile(kullaniciId, yeniId), { status: 409 });
    assert.equal((await planGetir(kullaniciId, yeniId, new Date(Date.now() + 86_400_000))).durum, "arsivlendi");
    const yanlislar = await (await api(`/${yeniId}/gorevler/${yeniYanlis}/yanlislar`, kullaniciId)).json();
    assert.deepEqual(yanlislar.sorular.map(soru => soru.soruId), [String(yanlisId)]);
    await assert.rejects(() => planTestBaslat(kullaniciId, yeniId, yeniYanlis, [String(normalTest.sorular[1]._id)]), { status: 409 });
    const tekrar = await planTestBaslat(kullaniciId, yeniId, yeniYanlis, [String(yanlisId)]);
    assert.ok(ayni(tekrar.testId, yeniYanlis));
    assert.ok(ayni((await planGetir(kullaniciId, yeniId)).devamEdenTestId, yeniYanlis));
    assert.equal((await planGetir(kullaniciId, yeniId)).tamamlanan, 1);
    const tekrarKaydi = testler.find(test => ayni(test._id, yeniYanlis));
    tekrarKaydi.durum = "tamamlandi";
    tekrarKaydi.tamamlanmaTarihi = new Date();
    tekrarKaydi.sorular[0].ogrenciCevabi = "A";
    const adaptifAdimi = await planGetir(kullaniciId, yeniId);
    assert.equal(adaptifAdimi.tamamlanan, 2);
    assert.equal(adaptifAdimi.guncelHakimiyet.gosterimYuzdesi, 0);
    assert.equal(adaptifAdimi.gorevler[3].durum, "devam_ediyor");
    const olcum = { _id: yeniTest, planGorevId: yeniTest, calismaPlaniId: yeniId, kullaniciId: yabanci, dersId,
        durum: "tamamlandi", konuId: "ana", kaynak: "adaptif", tamamlanmaTarihi: new Date(),
        sorular: Array.from({ length: 20 }, () => ({ _id: id(), konuId: "hedef", dogruCevap: "A", ogrenciCevabi: "A" })),
    };
    testler.unshift(olcum);
    assert.equal((await planGetir(kullaniciId, yeniId)).tamamlanan, 2);
    olcum.kullaniciId = kullaniciId;
    const tamPlan = await planGetir(kullaniciId, yeniId);
    assert.equal(tamPlan.tamamlanan, 3);
    assert.equal(tamPlan.atlanan, 1);
    assert.equal(tamPlan.durum, "tamamlandi");
    assert.equal(tamPlan.bitisHakimiyeti, 100);
    const yeniOlcum = await planOlustur(kullaniciId, String(dersId));
    assert.equal(yeniOlcum.plan.hakimiyet, 100);
    assert.notEqual(String(yeniOlcum.plan._id), yeniId);

    const gun = planGunu();
    const plan = new GunlukPlan({ kullaniciId, dersId, dersAdi: ders.dersAdi, gun, aktifGun: gun, konuId: "hedef",
        konuAdi: "Alt hedef", gerekce: "Eski gerekçe", oncelik: 45,
        gorevler: [["ozet"], ["tanilayici"], ["yanlis", [yanlisId]], ["kart", [kartId]]]
            .map(([tur, hedefIds]) => ({ tur, dersId, konuId: "hedef", hedefIds })),
    });
    planlas(plan);
    const planId = String(plan._id);
    const [ozet, testGorevi, yanlisGorevi, kartGorevi] = plan.gorevler.map(gorev => String(gorev._id));
    assert.equal((await api(`/${planId}`, yabanci)).status, 404);
    await assert.rejects(() => planGetir(yabanci, planId), { status: 404 });
    await assert.rejects(() => gorevBaslat(kullaniciId, planId, String(id())), { status: 404 });
    assert.equal((await planlariListele(kullaniciId)).find(p => ayni(p._id, planId)).durum, "bekliyor");

    await gorevBaslat(kullaniciId, planId, testGorevi);
    await gorevBaslat(kullaniciId, planId, yanlisGorevi);
    await gorevBaslat(kullaniciId, planId, kartGorevi);
    await assert.rejects(() => gorevTamamlanmasiniKontrolEt(kullaniciId, planId, testGorevi, true), { status: 409 });
    testler.push({ _id: id(), planGorevId: testGorevi, konuId: "ilgisisiz", kaynak: "adaptif", tamamlanmaTarihi: new Date() });
    assert.equal((await planGetir(kullaniciId, planId)).tamamlanan, 0);
    const eskiTestId = id();
    testler.push({ _id: eskiTestId, planGorevId: testGorevi, konuId: "hedef", kaynak: "adaptif", tamamlanmaTarihi: new Date() });
    const testTamam = await planGetir(kullaniciId, planId);
    assert.equal(testTamam.tamamlanan, 1);
    assert.ok(ayni(testTamam.gorevler[1].tamamlayanKayitId, eskiTestId));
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
    assert.deepEqual(await planlariListele(kullaniciId), []);
    await assert.rejects(() => planOlustur(kullaniciId, String(id())), { status: 404 });

    kaynakVar = true;
    const gecersizPlanlar = [silinenDers._id, yarimSilinenDers._id, yabanciDers._id, id()]
        .map(dersId => new GunlukPlan({ ...tarihsel, _id: id(), dersId, aktifGun: undefined }));
    const yabanciPlan = new GunlukPlan({ ...tarihsel, _id: id(), kullaniciId: yabanci });
    for (const plan of [...gecersizPlanlar, yabanciPlan]) planlas(plan);
    const listelenenler = await planlariListele(kullaniciId);
    assert.ok(listelenenler.some(plan => ayni(plan._id, yeniId)));
    assert.ok(gecersizPlanlar.every(gecersiz => !listelenenler.some(plan => ayni(plan._id, gecersiz._id))));
    assert.ok(!listelenenler.some(plan => ayni(plan._id, yabanciPlan._id)));

    const yabanciTest = { ...olcum, _id: id(), kullaniciId: yabanci };
    const eskiKayit = testler.find(test => ayni(test._id, eskiTestId));
    Object.assign(eskiKayit, { dersId, kullaniciId, durum: "tamamlandi", sorular: [] });
    const eskiSahipsiz = { ...olcum, _id: id(), calismaPlaniId: id() };
    const devamEden = {
        _id: id(), kullaniciId, dersId, calismaPlaniId: yeniOlcum.plan._id,
        planGorevId: yeniOlcum.plan.gorevler[3]._id, durum: "hazirlandi", kaynak: "adaptif", soruSayisi: 1,
        sorular: [{ _id: id(), konuId: "hedef", dogruCevap: "A", ogrenciCevabi: "B" }],
    };
    testler.push(yabanciTest, eskiSahipsiz, devamEden);
    const testYolu = `/dersler/${dersId}/testler`;
    assert.equal((await (await istek(`${testYolu}/${devamEden._id}`, kullaniciId)).json()).test.calismaPlaniId,
        String(yeniOlcum.plan._id));
    assert.ok(!(await (await istek(`${testYolu}/${eskiSahipsiz._id}`, kullaniciId)).json()).test.calismaPlaniId);

    const aktifPlanId = String(yeniOlcum.plan._id);
    const [ozetAdimi, kartAdimiId, yanlisAdimiId] = yeniOlcum.plan.gorevler.map(gorev => String(gorev._id));
    await gorevTamamlanmasiniKontrolEt(kullaniciId, aktifPlanId, ozetAdimi, true);
    await gorevTamamlanmasiniKontrolEt(kullaniciId, aktifPlanId, kartAdimiId, false, true);
    const yeniYanlisId = id();
    normalTest.sorular.push({ _id: yeniYanlisId, konuId: "hedef", dogruCevap: "A", ogrenciCevabi: "B" });
    const hakimiyetOnce = await haritadanKonuHakimiyetiniGetir({ kullaniciId, dersId }, konu);
    const gecmisOnce = await yanlislariGetir(kullaniciId, { dersId });
    const kartOnce = { ...kart };

    let tekrarBasladi, tekrarDevam;
    const tekrarBaslangici = new Promise(resolve => { tekrarBasladi = resolve; });
    const tekrarKilit = new Promise(resolve => { tekrarDevam = resolve; });
    tekrarDersiBekle = async ders => {
        tekrarDersiBekle = null;
        tekrarBasladi();
        await tekrarKilit;
        return ders;
    };
    const surenTest = planTestBaslat(kullaniciId, aktifPlanId, yanlisAdimiId, [String(yeniYanlisId)]);
    await tekrarBaslangici;

    const yarisanDers = { ...ders, _id: id() };
    dersler.push(yarisanDers);
    haritalar.push(harita(yarisanDers._id, "yaris"));
    let olusturmaBasladi, olusturmaDevam;
    const olusturmaBaslangici = new Promise(resolve => { olusturmaBasladi = resolve; });
    const olusturmaKilit = new Promise(resolve => { olusturmaDevam = resolve; });
    haritayiBekle = async (filtre, sonuc) => {
        if (filtre.dersId.$in.some(id => ayni(id, yarisanDers._id))) {
            haritayiBekle = null;
            olusturmaBasladi();
            await olusturmaKilit;
        }
        return sonuc;
    };
    const surenPlan = assert.rejects(planOlustur(kullaniciId, String(yarisanDers._id)), { status: 409 });
    await olusturmaBaslangici;

    try {
        assert.equal((await api("", null, "DELETE")).status, 401);
        const silme = await api("", kullaniciId, "DELETE", JSON.stringify({ kullaniciId: yabanci }));
        assert.equal(silme.status, 200);
        assert.deepEqual(await silme.json(), { basarili: true, mesaj: "Tüm çalışma planları silindi." });
        assert.deepEqual(planlar.map(plan => String(plan._id)), [String(yabanciPlan._id)]);
    } finally {
        tekrarDevam();
        olusturmaDevam();
    }
    const bagimsiz = await surenTest;
    await surenPlan;
    assert.deepEqual(planlar.map(plan => String(plan._id)), [String(yabanciPlan._id)]);
    const yeniTekrar = testler.filter(test => ayni(test._id, bagimsiz.testId));
    assert.equal(yeniTekrar.length, 1);
    assert.equal(yeniTekrar[0].kaynak, "tekrar");
    assert.ok(!yeniTekrar[0].calismaPlaniId && !yeniTekrar[0].planGorevId);
    assert.ok(!devamEden.calismaPlaniId && !devamEden.planGorevId);
    assert.ok(!eskiKayit.planGorevId);
    assert.ok(yabanciTest.calismaPlaniId && yabanciTest.planGorevId);
    assert.ok(eskiSahipsiz.calismaPlaniId && eskiSahipsiz.planGorevId);
    assert.equal(devamEden.kaynak, "adaptif");
    assert.equal(await kayitliDersOzetiniGetir({ kullaniciId, dersId, konuId: "ana", tur: "konu", uzunluk: "orta" }), kayitliOzet);
    assert.deepEqual(await haritadanKonuHakimiyetiniGetir({ kullaniciId, dersId }, konu), hakimiyetOnce);
    assert.deepEqual(await yanlislariGetir(kullaniciId, { dersId }), gecmisOnce);
    assert.deepEqual(kart, kartOnce);

    const { testler: devamListesi } = await (await istek(`${testYolu}/devam-eden`, kullaniciId)).json();
    assert.ok(devamListesi.some(test => ayni(test._id, devamEden._id)));
    const devamYolu = `${testYolu}/${devamEden._id}`;
    const { test: detay } = await (await istek(devamYolu, kullaniciId)).json();
    assert.equal(detay.durum, "hazirlandi");
    assert.ok(!detay.calismaPlaniId && !detay.planGorevId);
    const { test: baslatilan } = await (await istek(`${devamYolu}/baslat`, kullaniciId, "POST")).json();
    assert.equal(baslatilan.durum, "devam_ediyor");
    const { test: tamamlanan } = await (await istek(`${devamYolu}/tamamla`, kullaniciId, "POST")).json();
    assert.equal(tamamlanan.sonuc.yanlisSayisi, 1);
    assert.equal(tamamlanan.sorular[0].ogrenciCevabi, "B");
    assert.ok(!tamamlanan.calismaPlaniId && !tamamlanan.planGorevId);
    const { test: sonuc } = await (await istek(`${devamYolu}/sonuc`, kullaniciId)).json();
    assert.deepEqual(sonuc.sonuc, tamamlanan.sonuc);
    assert.equal((await api(`/${aktifPlanId}`, kullaniciId)).status, 404);
    assert.equal((await planOlustur(kullaniciId, String(yarisanDers._id))).yeni, true);
});

test("Çalışma planı adaptif testi 1-6 alt konu için 5, 10, 15 ve 20 soruyu önerir ve tamamlanmasını eşitler", async t => {
    const komut = sonuc => ({
        select() { return this; }, sort() { return this; }, lean() { return this; }, session() { return this; },
        then(resolve, reject) { return Promise.resolve(sonuc).then(resolve, reject); },
        cursor() { return { async *[Symbol.asyncIterator]() {}, async close() {} }; },
    });
    const kullaniciId = id(), dersId = id(), planId = id(), gorevId = id();
    const gun = planGunu();
    let altKonular = [], tamamlananTest = null;
    let planBelgesi;

    t.mock.method(Ders, "findOne", () => komut({ _id: dersId, kullaniciId, dersAdi: "Algoritmalar", materyallerOnaylandi: true }));
    t.mock.method(KonuHaritasi, "findOne", () => komut({
        dersId, kullaniciId, durum: "hazir",
        anaKonular: [{ konuId: "ana", baslik: "Ana Konu", altKonular }],
    }));
    t.mock.method(GunlukPlan, "findOne", () => komut(GunlukPlan.hydrate(planBelgesi)));
    t.mock.method(GunlukPlan.prototype, "save", async function () {
        planBelgesi = this.toObject();
        return this;
    });
    t.mock.method(Test, "findOne", () => komut(tamamlananTest));
    t.mock.method(Test, "find", () => komut([]));
    t.mock.method(Sinav, "find", () => komut([]));

    for (const [altKonuSayisi, beklenenSoru] of [[1, 5], [2, 10], [3, 15], [4, 20], [5, 20], [6, 20]]) {
        altKonular = Array.from({ length: altKonuSayisi }, (_, i) => ({
            konuId: `alt-${i}`, baslik: `Alt ${i}`, sira: i + 1,
        }));
        planBelgesi = new GunlukPlan({
            _id: planId, kullaniciId, dersId, dersAdi: "Algoritmalar", gun, aktifDersGunu: gun,
            konuId: "ana", konuAdi: "Ana Konu", kapsam: "ana", gerekce: "Test",
            gorevler: [{ _id: gorevId, tur: "adaptif", dersId, konuId: "ana", durum: "devam_ediyor", baslamaTarihi: new Date(0) }],
        }).toObject();
        tamamlananTest = null;

        const oneri = await planTestOnerisi(kullaniciId, String(planId), String(gorevId));
        assert.equal(oneri.oneri.soruSayisi, beklenenSoru);

        tamamlananTest = {
            _id: gorevId, planGorevId: gorevId, calismaPlaniId: planId, kullaniciId, dersId,
            durum: "tamamlandi", konuId: "ana", kaynak: "adaptif", soruSayisi: beklenenSoru,
            tamamlanmaTarihi: new Date(),
            sorular: Array.from({ length: beklenenSoru }, (_, i) => ({
                _id: id(), konuId: `alt-${i % altKonuSayisi}`, dogruCevap: "A", ogrenciCevabi: "A",
            })),
        };
        const guncel = await planGetir(kullaniciId, String(planId));
        assert.equal(guncel.durum, "tamamlandi");
        assert.equal(guncel.gorevler[0].durum, "tamamlandi");
        assert.equal(String(guncel.gorevler[0].tamamlayanKayitId), String(gorevId));
    }
});
