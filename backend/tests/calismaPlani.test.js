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
import { enYakinSinavlariBul, planAnaKonusunuSec, planDersleriniSirala, planGunu } from "../utils/calismaPlaniOnceligi.js";
import { gorevBaslat, gorevTamamlanmasiniKontrolEt, planGetir, planOlustur, planlariListele, planTestBaslat, planYenile } from "../services/calismaPlaniService.js";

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
    const ders = { _id: dersId, dersAdi: "Veri Yapıları", materyallerOnaylandi: true, renk: "violet" };
    const konu = harita(dersId, "hedef");
    konu.anaKonular[0].altKonular[0].kaynakMateryalIds = [materyalId];
    const digerDersId = id(), surumId = id();
    const digerDers = { ...ders, _id: digerDersId, dersAdi: "İkinci ders" };
    const onaysizDers = { ...ders, _id: id(), dersAdi: "Onaysız ders", materyallerOnaylandi: false };
    const haritasizDers = { ...ders, _id: id(), dersAdi: "Haritası hazırlanan ders" };
    const gecersizKonuluDers = { ...ders, _id: id(), dersAdi: "Geçerli konusu olmayan ders" };
    const silinenDers = { ...ders, _id: id(), dersAdi: "Silinen ders", temizleniyor: true };
    const dersler = [ders, digerDers, onaysizDers, haritasizDers, gecersizKonuluDers, silinenDers];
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
    let kayitliOzet = null;
    const planlar = [], testler = [];
    const kart = { _id: kartId, dersId, konuId: "hedef", sonrakiTekrarTarihi: new Date(0) };
    const normalTest = { dersId, tamamlanmaTarihi: new Date(), sorular: [
        { _id: yanlisId, konuId: "hedef", dogruCevap: "A", ogrenciCevabi: "B" },
        { _id: id(), konuId: "baska", dogruCevap: "A", ogrenciCevabi: "B" },
    ] };
    const komut = sonuc => ({ select() { return this; }, sort() { return this; }, lean() { return this; },
        then(resolve, reject) { return Promise.resolve(sonuc).then(resolve, reject); },
        cursor() { return { async *[Symbol.asyncIterator]() { yield* sonuc; }, async close() {} }; },
    });
    t.mock.method(Ders, "find", filtre => komut(kaynakVar && ayni(filtre.kullaniciId, kullaniciId)
        ? dersler.filter(d => (!filtre.temizleniyor || d.temizleniyor !== filtre.temizleniyor.$ne) &&
            (filtre.materyallerOnaylandi === undefined || d.materyallerOnaylandi === filtre.materyallerOnaylandi) &&
            (!filtre._id || filtre._id.$in?.some(id => ayni(id, d._id)) || ayni(filtre._id, d._id))) : []));
    t.mock.method(Ders, "findOne", filtre => komut(kaynakVar && ayni(filtre.kullaniciId, kullaniciId)
        ? [ders, digerDers].find(d => ayni(filtre._id, d._id)) : null));
    t.mock.method(Ders, "exists", async filtre => kaynakVar && ayni(filtre.kullaniciId, kullaniciId) && ayni(filtre._id, dersId));
    t.mock.method(KonuHaritasi, "find", filtre => komut(kaynakVar
        ? haritalar.filter(h => h.durum === filtre.durum && filtre.dersId.$in.some(id => ayni(id, h.dersId))) : []));
    t.mock.method(KonuHaritasi, "findOne", filtre => komut(kaynakVar
        ? haritalar.find(h => ayni(filtre.dersId, h.dersId) && (!filtre.durum || filtre.durum === h.durum)) : null));
    t.mock.method(Materyal, "find", filtre => komut(kaynakVar
        ? [dersId, digerDersId].filter(id => filtre.dersId.$in?.some(d => ayni(d, id)) || ayni(filtre.dersId, id))
            .map(dersId => ({ _id: materyalId, dersId, aktifIslemeId: surumId })) : []));
    t.mock.method(Materyal, "exists", async () => assert.fail("Plan uygunluğu materyal sorgulamamalı."));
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
    t.mock.method(Test, "find", filtre => komut(filtre.planGorevId ?
        testler.filter(test => filtre.planGorevId.$in.some(id => ayni(id, test.planGorevId))) :
        [...testler.filter(test => ayni(test.kullaniciId, kullaniciId) && test.durum === "tamamlandi" &&
            (!filtre.kaynak?.$ne || test.kaynak !== filtre.kaynak.$ne)), normalTest]));
    t.mock.method(Test, "findOne", filtre => komut(testler.find(test =>
        ["_id", "kullaniciId", "dersId", "calismaPlaniId", "planGorevId"].every(k => ayni(test[k], filtre[k])) &&
        (filtre.durum.$in?.includes(test.durum) || filtre.durum === test.durum))));
    t.mock.method(Test, "create", async test => {
        const yeni = { durum: "hazirlandi", ...test };
        testler.push(yeni);
        return yeni;
    });
    t.mock.method(GunlukPlan, "init", async () => {});
    const bul = filtre => planlar.filter(plan =>
        ayni(plan.kullaniciId, filtre.kullaniciId) && (!filtre._id || ayni(plan._id, filtre._id)) &&
        (!filtre.gun || plan.gun === filtre.gun) && (!filtre.aktifGun || plan.aktifGun === filtre.aktifGun) &&
        (!filtre.dersId || ayni(plan.dersId, filtre.dersId)) && (!filtre.aktifDersGunu || plan.aktifDersGunu === filtre.aktifDersGunu) &&
        (!filtre.konuId || plan.konuId === filtre.konuId));
    t.mock.method(GunlukPlan, "find", filtre => komut(bul(filtre).map(plan => GunlukPlan.hydrate(plan))));
    t.mock.method(GunlukPlan, "findOne", filtre => {
        const [plan] = bul(filtre);
        return komut(plan ? GunlukPlan.hydrate(plan) : null);
    });
    t.mock.method(GunlukPlan, "create", async veri => {
        if (bul({ kullaniciId: veri.kullaniciId, dersId: veri.dersId, aktifDersGunu: veri.aktifDersGunu }).length) {
            throw Object.assign(new Error("Tekil indeks"), { code: 11000 });
        }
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
    t.mock.method(GunlukPlan, "updateOne", async () => ({}));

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
    assert.equal(secenekMap.get(String(dersId)).uygun, true);
    assert.equal(secenekMap.get(String(digerDersId)).uygun, true);
    assert.equal(secenekMap.has(String(silinenDers._id)), false);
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
    await assert.rejects(() => gorevTamamlanmasiniKontrolEt(kullaniciId, yeniId, yeniKart, true), { status: 409 });
    const yanlisAdimi = await gorevTamamlanmasiniKontrolEt(kullaniciId, yeniId, yeniKart, false, true);
    assert.equal(yanlisAdimi.gorevler[1].durum, "atlandi");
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
    await assert.rejects(() => planOlustur(kullaniciId, String(dersId)), { status: 404 });
});
