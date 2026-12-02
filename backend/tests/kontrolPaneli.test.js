import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import CalismaKarti from "../models/CalismaKarti.js";
import Ders from "../models/Ders.js";
import DersOzeti from "../models/DersOzeti.js";
import GunlukPlan from "../models/GunlukPlan.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Kullanici from "../models/Kullanici.js";
import Materyal from "../models/Materyal.js";
import Sinav from "../models/Sinav.js";
import Test from "../models/Test.js";
import { dersleriGetir } from "../controllers/dersController.js";
import kimlikDogrula from "../middleware/auth.js";
import kontrolPaneliRoutes from "../routes/kontrolPaneliRoutes.js";
import { tekrarVadesiKosulu } from "../services/aralikliTekrarService.js";
import { calismaKartiTekrarlariniGetir } from "../services/calismaKartiService.js";
import { ilerlemeyiGetir } from "../services/ilerlemeService.js";
import { kontrolPaneliniGetir } from "../services/kontrolPaneliService.js";
import { sonucuHesapla } from "../services/testService.js";

const kimlik = deger => deger.toString(16).padStart(24, "0");
const kullaniciId = kimlik(1), yabanci = kimlik(2), dersA = kimlik(3), dersB = kimlik(4);
const silinenDers = kimlik(5), silinmekte = kimlik(6), onaysiz = kimlik(7), yabanciDers = kimlik(8);
const bugun = "2026-12-02", simdi = new Date("2026-12-02T18:30:00Z");
const tamam = { durum: "tamamlandi", tur: "ozet" };
const atlandi = { durum: "atlandi", tur: "kart" };
const suruyor = { durum: "devam_ediyor", tur: "yanlis" };
const bekliyor = { durum: "bekliyor", tur: "adaptif" };

function eslesir(kayit, filtre) {
    return Object.entries(filtre).every(([alan, kosul]) => {
        if (alan === "$or") return kosul.some(diger => eslesir(kayit, diger));
        const deger = kayit[alan];
        if (alan === "sorular.konuId") return kayit.sorular.some(soru => kosul.$in.includes(soru.konuId));
        if (alan === "gorevler.durum") return kayit.gorevler.some(gorev => kosul.$in.includes(gorev.durum));
        if (kosul?.$in) return kosul.$in.some(id => id == null ? deger == null : String(id) === String(deger));
        if ("$ne" in Object(kosul) && (kosul.$ne == null ? deger == null : deger === kosul.$ne)) return false;
        if (kosul?.$type) return deger instanceof Date && Number.isFinite(deger.getTime());
        if (kosul?.$gte !== undefined && !(deger >= kosul.$gte)) return false;
        if (kosul?.$lt !== undefined && !(deger < kosul.$lt)) return false;
        if (kosul && typeof kosul === "object" && !kosul.toHexString) return true;
        return String(deger) === String(kosul);
    });
}

function sorgu(kayitlar, alanKontrolu = () => {}) {
    const komut = {
        select(alanlar) { alanKontrolu(alanlar); return this; },
        sort(sira) {
            kayitlar.sort((a, b) => {
                for (const [alan, yon] of Object.entries(sira)) {
                    if (a[alan] < b[alan]) return -yon;
                    if (a[alan] > b[alan]) return yon;
                }
                return 0;
            });
            return this;
        },
        limit(adet) { kayitlar = kayitlar.slice(0, adet); return this; },
        lean() { return this; },
        then(coz, reddet) { return Promise.resolve(kayitlar).then(coz, reddet); },
        cursor() { return { async *[Symbol.asyncIterator]() { yield* kayitlar; }, async close() {} }; },
    };
    return komut;
}

function veriKur(t) {
    const dersler = [
        { _id: dersA, dersAdi: "İstatistik" }, { _id: dersB, dersAdi: "Mantık" },
        { _id: silinmekte, temizleniyor: true }, { _id: onaysiz, materyallerOnaylandi: false },
        { _id: yabanciDers, kullaniciId: yabanci },
    ].map((ders, i) => ({ kullaniciId, materyallerOnaylandi: true, createdAt: 10 - i, ...ders }));
    const konu = (konuId, baslik) => ({ konuId, baslik });
    const haritalar = [
        { dersId: dersA, anaKonular: [{ konuId: "ana-a", altKonular: [
            konu("a1", "Dağılım"), konu("a2", "Varyans"), konu("on", "Ön değerlendirme"), konu("yok", "Ölçülmemiş"),
        ] }] },
        { dersId: dersB, anaKonular: [{ konuId: "ana-b", altKonular: [konu("b1", "Önermeler"), konu("b2", "İspat")] }] },
        { dersId: silinenDers, anaKonular: [{ konuId: "ana", altKonular: [konu("a1", "Silinmiş")] }] },
    ].map(harita => ({ kullaniciId, durum: "hazir", ...harita }));
    let sayac = 20;
    const sorular = (konuId, dogru, toplam) => Array.from({ length: toplam }, (_, i) => ({
        _id: kimlik(++sayac), konuId, dogruCevap: "A", ogrenciCevabi: i < dogru ? "A" : "B", metin: "GİZLİ SORU METNİ",
    }));
    const sinama = (dersId, tarih, sorular, ek) => ({ _id: kimlik(++sayac), dersId, kullaniciId,
        durum: "tamamlandi", tamamlanmaTarihi: new Date(tarih), sorular, sonuc: sonucuHesapla(sorular), ...ek });
    const testler = [
        sinama(dersA, "2026-12-01T20:55:00Z", [...sorular("a1", 0, 5), ...sorular("a2", 1, 5), ...sorular("on", 0, 2)]),
        sinama(dersB, "2026-12-01T21:05:00Z", [...sorular("b1", 2, 5), ...sorular("b2", 0, 5)], { kaynak: "adaptif" }),
        sinama(dersA, "2026-12-02T16:00:00Z", sorular("a1", 5, 5), { kaynak: "tekrar" }),
        sinama(dersA, "2026-12-02T18:10:00Z", sorular("a2", 5, 5), { durum: "devam_ediyor" }),
        sinama(silinenDers, "2026-12-02T18:10:00Z", sorular("a1", 5, 5)),
        sinama(dersA, "2026-12-02T18:10:00Z", sorular("a1", 5, 5), { kullaniciId: yabanci }),
    ];
    const plan = (dersId, konuId, gorevler, saat, ek) => ({
        _id: kimlik(++sayac), dersId, kullaniciId, gun: bugun, aktifDersGunu: bugun, kapsam: "ana",
        konuId, konuAdi: konuId, gorevler: gorevler.map(gorev => ({ _id: kimlik(++sayac), ...gorev })),
        updatedAt: new Date(`2026-12-02T${saat}:00:00Z`), ...ek,
    });
    const planA = plan(dersA, "ana-a", [tamam, atlandi, suruyor, bekliyor], "14", { createdAt: new Date("2026-12-02T12:00:00Z") });
    const planB = plan(dersB, "ana-b", [tamam, bekliyor], "13", { createdAt: new Date("2026-12-01T10:00:00Z") });
    const planlar = [
        planB, planA, plan(dersA, "eski-konu", [suruyor], "17"),
        plan(dersB, "ana-b", [tamam, atlandi], "16"),
        plan(silinenDers, "ana", [suruyor], "18"),
        plan(dersA, "ana-a", [suruyor], "18", { kullaniciId: yabanci }),
        plan(dersA, "ana-a", [suruyor], "15", { gun: "2026-12-01", aktifDersGunu: "2026-12-01" }),
    ];
    const sinav = (dersId, tarih, saat, ek) => ({ _id: kimlik(++sayac), dersId, kullaniciId, tarih, saat, tur: "final", ...ek });
    const sinavlar = [
        sinav(dersA, bugun, ""), sinav(dersA, bugun, "15:00"), sinav(dersB, bugun, "08:00"),
        sinav(dersB, "2026-12-03", ""), sinav(dersA, "2026-11-30", "08:00"),
        sinav(silinmekte, bugun, "07:00"), sinav(dersA, bugun, "07:00", { kullaniciId: yabanci }),
    ];
    const kart = (dersId, vade, ek) => ({ _id: kimlik(++sayac), kullaniciId, dersId,
        sonrakiTekrarTarihi: vade ? new Date(vade) : null, cevap: "GİZLİ KART CEVABI", ...ek });
    const degerlendirme = new Date("2026-12-02T17:00:00Z");
    const kartlar = [
        kart(dersA, "2026-12-01T21:00:00Z"), kart(dersA, "2026-11-30T21:00:00Z"),
        kart(dersB, "2026-12-02T20:59:59Z"), kart(dersB, "2026-12-02T21:00:00Z"),
        kart(dersA, null, { sonDegerlendirmeTarihi: degerlendirme, sonTekrarTarihi: null, konuBasligi: "Deneme" }),
        kart(dersA, "2026-12-01T21:00:00Z", { kullaniciId: yabanci }), kart(silinenDers, "2026-12-01T21:00:00Z"),
    ];
    const ozetTarihi = new Date("2026-12-02T18:00:00Z");
    const ozet = { _id: kimlik(++sayac), dersId: dersA, kullaniciId, basarili: true, olusturulmaTarihi: ozetTarihi,
        tur: "konu", konuId: "a1", konuBasligi: "Dağılım", uzunluk: "uzun", icerik: "GİZLİ ÖZET METNİ" };
    const ozetler = [ozet, { ...ozet, basarili: false }, { ...ozet, olusturulmaTarihi: null }, { ...ozet, kullaniciId: yabanci }];
    const kaynaklar = [[Ders, dersler], [Test, testler], [GunlukPlan, planlar], [DersOzeti, ozetler], [Sinav, sinavlar], [KonuHaritasi, haritalar]];
    for (const [Model, kayitlar] of kaynaklar) {
        t.mock.method(Model, "find", filtre => {
            assert.ok(filtre.kullaniciId, Model.modelName);
            return sorgu(kayitlar.filter(kayit => eslesir(kayit, filtre)), alanlar => {
                assert.doesNotMatch(alanlar, /metin|secenekler|icerik|notlar|kaynaklar/);
            });
        });
        for (const yazma of ["create", "updateOne", "deleteMany"]) {
            t.mock.method(Model, yazma, () => assert.fail("Panel açılırken veri yazıldı."));
        }
    }
    t.mock.method(Materyal, "aggregate", async () => []);
    for (const yazma of ["create", "updateOne", "deleteMany"]) {
        t.mock.method(CalismaKarti, yazma, () => assert.fail("Panel açılırken kart yazıldı."));
    }
    t.mock.method(CalismaKarti, "aggregate", async ([{ $match }, { $project }, { $facet }]) => {
        assert.equal(String($match.kullaniciId), kullaniciId);
        assert.deepEqual($match.dersId.$in.map(String), [dersA, dersB]);
        assert.deepEqual($project.tarih, { $ifNull: ["$sonDegerlendirmeTarihi", "$sonTekrarTarihi"] });
        assert.ok(!$project.cevap);
        const vade = $facet.tekrarlar[0].$match.sonrakiTekrarTarihi;
        const gorunenler = kartlar.filter(kart => eslesir(kart, $match));
        const tekrarlar = [...new Set(gorunenler.map(kart => kart.dersId))].map(dersId => ({
            _id: dersId, sayi: gorunenler.filter(kart => eslesir(kart, { dersId, sonrakiTekrarTarihi: vade })).length,
        })).filter(({ sayi }) => sayi);
        const degerlendirmeler = gorunenler
            .map(({ _id, dersId, konuBasligi, sonDegerlendirmeTarihi, sonTekrarTarihi }) => ({
                _id, dersId, konuBasligi, tarih: sonDegerlendirmeTarihi ?? sonTekrarTarihi,
            })).filter(kart => kart.tarih instanceof Date);
        return [{ tekrarlar, degerlendirmeler }];
    });
    return { dersler, kartlar, planlar, planA, planB, testler, ozet, degerlendirme };
}

test("panel başarıyı İlerleme ile paylaşır ve kapsamlı hazır veriyi salt okunur toplar", async t => {
    const { kartlar, planlar, planA, planB, testler, ozet, degerlendirme } = veriKur(t);
    const veri = await kontrolPaneliniGetir(kullaniciId, simdi);
    const { analiz: { test: ilerleme } } = await ilerlemeyiGetir(kullaniciId, { gorunum: "genel" });
    assert.equal(veri.bugun, bugun);
    assert.equal(veri.basari.oran, 3 / 22 * 100);
    assert.equal(veri.basari.oran, ilerleme.basariOrani);
    assert.equal(veri.basari.degisim, ilerleme.degisim);
    assert.deepEqual(veri.basari.gelisim.map(gun => [gun.gun, gun.dogruSayisi, gun.soruSayisi]),
        [["2026-12-01", 1, 12], ["2026-12-02", 2, 10]]);
    assert.deepEqual(veri.dersler.map(ders => ders._id), [dersA, dersB]);
    assert.equal(veri.yaklasanSinavSayisi, 4);
    assert.deepEqual(veri.yaklasanSinavlar.map(sinav => [sinav.tarih, sinav.saat]), [[bugun, "08:00"], [bugun, "15:00"], [bugun, ""]]);
    assert.equal(veri.aktifPlan._id, planA._id);
    assert.equal(veri.aktifPlan.yuzde, 50);
    assert.deepEqual(veri.aktifPlan.gorevler.map(gorev => gorev.durum), ["tamamlandi", "atlandi", "devam_ediyor", "bekliyor"]);
    const tekrarlar = await Promise.all([dersA, dersB].map(async dersId => {
        const gunluk = await calismaKartiTekrarlariniGetir({ dersId, kullaniciId }, {
            simdi: () => simdi,
            DersModel: { findOne: () => ({ lean: async () => ({ _id: dersId }) }) },
            KartModel: { find: filtre => sorgu(kartlar.filter(kart => eslesir(kart, filtre))) },
        });
        assert.ok(gunluk.kartlar.every(kart => kart.dersId === dersId));
        return { dersId, sayi: gunluk.bekleyen };
    }));
    assert.deepEqual(veri.tekrarlar, tekrarlar);
    assert.equal(veri.tekrarSayisi, 3);
    assert.deepEqual(CalismaKarti.aggregate.mock.calls[0].arguments[0][2].$facet.tekrarlar[0].$match.sonrakiTekrarTarihi,
        tekrarVadesiKosulu(simdi));
    assert.deepEqual(veri.sonCalismalar.map(({ tur, tarih }) => [tur, tarih]), [
        ["ozet", ozet.olusturulmaTarihi], ["kart", degerlendirme], ["test", testler[2].tamamlanmaTarihi],
        ["plan", planA.createdAt], ["test", testler[1].tamamlanmaTarihi],
    ]);
    assert.deepEqual(veri.sonCalismalar[0].secim, { tur: "konu", uzunluk: "uzun", konuId: "a1", materyalId: undefined });
    assert.deepEqual(veri.zayifKonular.map(konu => [konu.konuId, konu.yuzde]), [["a1", 0], ["b2", 0], ["a2", 20]]);
    assert.doesNotMatch(JSON.stringify(veri), /GİZLİ/);
    planlar.splice(planlar.indexOf(planA), 1);
    const ilkSilme = await kontrolPaneliniGetir(kullaniciId, simdi);
    assert.equal(ilkSilme.aktifPlan._id, planB._id);
    assert.ok(!ilkSilme.sonCalismalar.some(kayit => kayit._id === planA._id));
    planlar.splice(planlar.indexOf(planB), 1);
    assert.equal((await kontrolPaneliniGetir(kullaniciId, simdi)).aktifPlan, null);
});

test("HTTP paneli oturumla sınırlar, Derslerim ile eşleşir ve yeni kullanıcıda sahte oran üretmez", async t => {
    veriKur(t);
    const onceki = process.env.JWT_SECRET;
    const secret = process.env.JWT_SECRET = "kontrol-paneli-yalniz-test";
    t.mock.method(Kullanici, "findById", _id => ({ select: async () => ({ _id, emailDogrulandi: true }) }));
    const app = express();
    app.use("/kontrol-paneli", kontrolPaneliRoutes);
    app.get("/dersler", kimlikDogrula, dersleriGetir);
    const sunucu = app.listen(0, "127.0.0.1");
    t.after(() => {
        sunucu.close();
        if (onceki === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = onceki;
    });
    await once(sunucu, "listening");
    const adres = `http://127.0.0.1:${sunucu.address().port}`;
    const getir = (yol, id) => fetch(adres + yol, { headers: id ? { authorization: `Bearer ${jwt.sign({ id }, secret)}` } : {} });
    assert.equal((await getir("/kontrol-paneli")).status, 401);
    const panel = await (await getir(`/kontrol-paneli?kullaniciId=${yabanci}`, kullaniciId)).json();
    const derslerim = await (await getir("/dersler", kullaniciId)).json();
    assert.deepEqual(panel.dersler.map(ders => ders._id), derslerim.dersler.map(ders => ders._id));
    assert.doesNotMatch(JSON.stringify(panel), /GİZLİ/);
    const yeni = await (await getir("/kontrol-paneli", kimlik(950))).json();
    assert.deepEqual(yeni.basari, { oran: null, degisim: null, gelisim: [] });
    assert.equal(yeni.aktifPlan, null);
    assert.deepEqual([yeni.dersler, yeni.yaklasanSinavlar, yeni.sonCalismalar, yeni.zayifKonular],
        [[], [], [], []]);
    assert.equal(yeni.yaklasanSinavSayisi, 0);
    assert.equal(yeni.tekrarSayisi, 0);
});
