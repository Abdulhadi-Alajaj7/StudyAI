import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import Ders from "../models/Ders.js";
import GunlukPlan from "../models/GunlukPlan.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Kullanici from "../models/Kullanici.js";
import Test from "../models/Test.js";
import ilerlemeRoutes from "../routes/ilerlemeRoutes.js";
import { ilerlemeyiGetir } from "../services/ilerlemeService.js";
import { hakimiyetleriGrupla, haritadanKonuHakimiyetiniGetir } from "../services/konuHakimiyetService.js";
import { sonucuHesapla } from "../services/testService.js";

const kimlik = sira => sira.toString(16).padStart(24, "0");
const [kullaniciId, yabanciId, dersA, dersB, haritasizDers, silinmisDers, temizlenenDers, yabanciDers, onaysizDers, silmeNiyetliDers] =
    Array.from({ length: 10 }, (_, i) => kimlik(i + 1));
const sec = (alan, kayit) => {
    if (alan === "sorular.konuId") return kayit.sorular.map(soru => soru.konuId);
    if (alan === "gorevler.durum") return kayit.gorevler.map(gorev => gorev.durum);
    return [kayit[alan]];
};
const uyuyor = (kayit, filtre) => Object.entries(filtre).every(([alan, deger]) =>
    sec(alan, kayit).some(degerKaydi => {
        if (deger?.$in) return deger.$in.some(istenen => istenen === degerKaydi || (istenen == null && degerKaydi == null));
        if (deger?.$ne !== undefined) return degerKaydi !== deger.$ne;
        return degerKaydi === deger;
    }));
const alt = (konuId, baslik, sira = 0) => ({ konuId, baslik, sira });
const ana = (konuId, baslik, sira, altKonular) => ({ konuId, baslik, sira, altKonular });
const ozet = (analiz) => [analiz.testSayisi, analiz.soruSayisi, analiz.dogruSayisi, analiz.yanlisSayisi, analiz.bosSayisi];

function verileriKur(t) {
    const dersler = [
        { _id: dersA, dersAdi: "İstatistik", createdAt: 3 },
        { _id: dersB, dersAdi: "Mantık", createdAt: 2 },
        { _id: haritasizDers, dersAdi: "Fizik", createdAt: 1 },
        { _id: temizlenenDers, temizleniyor: true },
        { _id: yabanciDers, kullaniciId: yabanciId },
        { _id: onaysizDers, materyallerOnaylandi: false },
        { _id: silmeNiyetliDers, silmeNiyeti: "kullanici" },
    ].map(ders => ({ kullaniciId, materyallerOnaylandi: true, ...ders }));
    const haritalar = [
        { dersId: dersA, anaKonular: [
            ana("ikinci", "Çıkarım", 2, [alt("iyi", "Örneklem")]),
            ana("birinci", "Temeller", 1, [alt("yok", "Kesikli Değişken", 3), alt("sifir", "Dağılım", 1), alt("on", "Frekans", 2)]),
        ] },
        { dersId: dersB, anaKonular: [ana("mantik", "Önermeler", 1, [alt("sifir", "Doğruluk Tablosu")])] },
        { dersId: haritasizDers, durum: "olusturuluyor", anaKonular: [ana("eskimis", "Görünmemeli", 1, [alt("eski", "Eski")])] },
        { dersId: dersA, kullaniciId: yabanciId, anaKonular: [ana("yabanci", "Görünmemeli", 1, [])] },
    ].map(harita => ({ kullaniciId, durum: "hazir", ...harita }));

    let soruId = 0;
    const soru = (konuId, ogrenciCevabi, zorluk) => ({ _id: ++soruId, konuId, dogruCevap: "A", ogrenciCevabi, zorluk });
    const normal = [soru("on", "A", "kolay"), soru("eski-konu-id", null, "orta")];
    const besSoru = (konuId, zorluk) => Array.from({ length: 5 }, () => soru(konuId, "A", zorluk));
    const adaptif = [
        ...["kolay", "orta", "zor", "orta", "zor"].map(zorluk => soru("sifir", "B", zorluk)),
        soru("on", "A", "kolay"), soru("on", "A", "kolay"), ...besSoru("iyi", "orta"),
    ];
    let testId = 0;
    const testBelgesi = (tarih, sorular, alanlar = {}) => ({
        _id: ++testId, dersId: dersA, kullaniciId, durum: "tamamlandi", zorluk: "karisik",
        tamamlanmaTarihi: new Date(tarih), sorular, sonuc: sonucuHesapla(sorular), ...alanlar,
    });
    const korunacakTest = testBelgesi("2026-12-01T21:00:00Z", adaptif, {
        kaynak: "adaptif", calismaPlaniId: kimlik(25), planGorevId: kimlik(26),
    });
    const testler = [
        testBelgesi("2026-12-04T18:30:00Z", besSoru("sifir", "zor"), { kaynak: "tekrar" }),
        testBelgesi("2026-12-02T10:00:00Z", besSoru("sifir", "kolay"), { dersId: dersB, kaynak: "normal" }),
        korunacakTest,
        testBelgesi("2026-12-01T20:59:00Z", normal),
        ...["hazirlandi", "devam_ediyor"].map(durum => testBelgesi("2026-12-03T09:00:00Z", besSoru("sifir", "zor"), { durum })),
        ...[silinmisDers, yabanciDers, temizlenenDers].map(dersId => testBelgesi("2026-12-02T09:00:00Z", besSoru("sifir", "zor"), { dersId })),
        testBelgesi("2026-12-02T09:00:00Z", besSoru("sifir", "zor"), { kullaniciId: yabanciId }),
    ];
    const plan = (dersId, gorevler, alanlar = {}) => ({ dersId, kullaniciId, gorevler, ...alanlar });
    const tamamlanan = { durum: "tamamlandi" };
    const planlar = [
        plan(dersA, [tamamlanan, { durum: "atlandi" }], { kapsam: "ana" }),
        plan(dersB, [tamamlanan, { durum: "bekliyor", kullanilamaz: true }]),
        plan(dersA, [tamamlanan, { durum: "bekliyor" }]),
        plan(dersA, [], { kapsam: "ana" }),
        plan(silinmisDers, [tamamlanan]),
        plan(temizlenenDers, [tamamlanan]),
        plan(dersA, [tamamlanan], { kullaniciId: yabanciId }),
    ];
    let acilan = 0, kapanan = 0;
    function sorgu(kayitlar) {
        return {
            select() { return this; },
            sort(sira) {
                const [alan, yon] = Object.entries(sira)[0];
                kayitlar.sort((a, b) => yon * (a[alan] - b[alan]));
                return this;
            },
            lean() { return this; },
            then(sonuc, hata) { return Promise.resolve(kayitlar).then(sonuc, hata); },
            cursor() {
                acilan++;
                return {
                    async *[Symbol.asyncIterator]() { yield* kayitlar; },
                    async close() { kapanan++; },
                };
            },
        };
    }
    t.mock.method(Ders, "find", filtre => {
        assert.ok(filtre.kullaniciId);
        return sorgu(dersler.filter(kayit => uyuyor(kayit, filtre)));
    });
    t.mock.method(KonuHaritasi, "find", filtre => {
        assert.equal(filtre.kullaniciId, kullaniciId);
        return sorgu(haritalar.filter(kayit => uyuyor(kayit, filtre)));
    });
    t.mock.method(GunlukPlan, "find", filtre => {
        assert.equal(filtre.kullaniciId, kullaniciId);
        return sorgu(planlar.filter(kayit => uyuyor(kayit, filtre)));
    });
    t.mock.method(Test, "find", filtre => {
        assert.ok(filtre.kullaniciId);
        assert.equal(filtre.durum, "tamamlandi");
        const sorguSonucu = sorgu(testler.filter(kayit => uyuyor(kayit, filtre)));
        sorguSonucu.select = alanlar => {
            assert.doesNotMatch(alanlar, /metin|secenekler|aciklama|planGorevId|calismaPlaniId/);
            if (filtre.kaynak?.$in?.includes("tekrar")) assert.match(alanlar, /sorular\.zorluk/);
            if (filtre.kaynak?.$in && !filtre.kaynak.$in.includes("tekrar")) assert.doesNotMatch(alanlar, /sorular\./);
            return sorguSonucu;
        };
        return sorguSonucu;
    });
    return { haritalar, testler, planlar, korunacakTest, cursorlariKontrolEt: () => assert.equal(acilan, kapanan) };
}

test("genel başarı tamamlanmış normal ve adaptif testlere göre ağırlıklı hesaplanır ve İstanbul günleri sıralanır", async t => {
    const { planlar, korunacakTest, cursorlariKontrolEt } = verileriKur(t);
    const sonuc = await ilerlemeyiGetir(kullaniciId, { gorunum: "genel" });
    assert.deepEqual(sonuc.dersler.map(ders => ders._id), [dersA, dersB, haritasizDers]);
    const { test: genel, altKonuSayisi, onDegerlendirmeSayisi, dagilim } = sonuc.analiz;
    assert.deepEqual(ozet(genel), [3, 19, 13, 5, 1]);
    assert.equal(genel.basariOrani, 13 / 19 * 100);
    assert.equal(genel.cevaplananSoruSayisi, 18);
    assert.deepEqual(genel.gelisim.map(gun => [gun.gun, gun.dogruSayisi, gun.soruSayisi, gun.basariOrani]), [
        ["2026-12-01", 1, 2, 50], ["2026-12-02", 12, 17, 12 / 17 * 100],
    ]);
    assert.equal(genel.degisim, 12 / 17 * 100 - 50);
    assert.equal(altKonuSayisi, 5);
    assert.equal(onDegerlendirmeSayisi, 1);
    assert.deepEqual(dagilim, { iyi: 2, gelistirilmeli: 0, zayif: 1, yeterli_veri_yok: 2 });
    assert.deepEqual(sonuc.analiz.dersHakimiyetleri.map(ders => ders.gosterimYuzdesi), [75, 100, null]);
    assert.equal(sonuc.analiz.tamamlananPlanSayisi, 2);
    planlar.shift();
    delete korunacakTest.calismaPlaniId;
    delete korunacakTest.planGorevId;
    const silmeSonrasi = (await ilerlemeyiGetir(kullaniciId, { gorunum: "genel" })).analiz;
    assert.equal(silmeSonrasi.tamamlananPlanSayisi, 1);
    assert.deepEqual(silmeSonrasi.test, genel);
    const { analiz: testAnalizi } = await ilerlemeyiGetir(kullaniciId, { gorunum: "test" });
    assert.equal(testAnalizi.testTurleri.find(tur => tur.tur === "adaptif").testSayisi, 1);
    cursorlariKontrolEt();
});

test("test türleri ve her sorunun zorluğu kendi doğru, yanlış ve boş sayılarına ayrılır", async t => {
    const { cursorlariKontrolEt } = verileriKur(t);
    const { analiz } = await ilerlemeyiGetir(kullaniciId, { gorunum: "test" });
    assert.deepEqual(ozet(analiz), [4, 24, 18, 5, 1]);
    assert.equal(analiz.basariOrani, 75);
    assert.deepEqual(analiz.dagilim.map(oge => [oge.adet, oge.oran]), [[18, 75], [5, 5 / 24 * 100], [1, 1 / 24 * 100]]);
    assert.deepEqual(analiz.testTurleri.map(tur => [tur.tur, ...ozet(tur)]), [
        ["normal", 2, 7, 6, 0, 1], ["adaptif", 1, 12, 7, 5, 0], ["tekrar", 1, 5, 5, 0, 0],
    ]);
    assert.deepEqual(analiz.zorluklar.map(satir => [satir.zorluk, ...ozet(satir).slice(1)]), [
        ["kolay", 9, 8, 1, 0], ["orta", 8, 5, 2, 1], ["zor", 7, 5, 2, 0],
    ]);
    const tekDers = (await ilerlemeyiGetir(kullaniciId, { gorunum: "test", dersId: dersB })).analiz;
    assert.deepEqual(ozet(tekDers), [1, 5, 5, 0, 0]);
    assert.equal(tekDers.gelisim.length, 1);
    assert.equal(tekDers.zorluklar[1].basariOrani, null);
    const bos = (await ilerlemeyiGetir(kullaniciId, { gorunum: "test", dersId: haritasizDers })).analiz;
    assert.deepEqual(ozet(bos), [0, 0, 0, 0, 0]);
    assert.equal(bos.basariOrani, null);
    assert.ok(bos.dagilim.every(oge => oge.oran === null));
    cursorlariKontrolEt();
});

test("ders analizi mevcut gruplamayı, konu kimliklerini, gerçek sıfırı ve ön değerlendirmeyi korur", async t => {
    const { haritalar, cursorlariKontrolEt } = verileriKur(t);
    const { analiz: varsayilan } = await ilerlemeyiGetir(kullaniciId, { gorunum: "ders" });
    assert.equal(varsayilan.dersId, dersA);
    assert.equal(varsayilan.haritaHazir, true);
    assert.equal(varsayilan.degerlendirilenAltKonu, 2);
    assert.equal(varsayilan.toplamAltKonu, 4);
    assert.equal(varsayilan.soruSayisi, 13);
    const harita = haritalar[0];
    const mevcut = hakimiyetleriGrupla(harita, await haritadanKonuHakimiyetiniGetir({ dersId: dersA, kullaniciId }, harita));
    assert.deepEqual(varsayilan.hakimiyet, mevcut.dersHakimiyeti);
    assert.deepEqual(varsayilan.anaKonular.map(grup => grup.konuId), ["birinci", "ikinci"]);
    const [sifir, on, yok] = varsayilan.anaKonular[0].altKonular;
    assert.deepEqual([sifir.konuId, sifir.yuzde, sifir.soruSayisi], ["sifir", 0, 5]);
    assert.deepEqual([on.konuId, on.onDegerlendirme, on.yuzde, on.gosterimYuzdesi], ["on", true, null, 100]);
    assert.deepEqual([yok.konuId, yok.yuzde, yok.soruSayisi], ["yok", null, 0]);
    const diger = (await ilerlemeyiGetir(kullaniciId, { gorunum: "ders", dersId: dersB })).analiz;
    assert.deepEqual(diger.anaKonular.map(grup => grup.baslik), ["Önermeler"]);
    assert.equal(diger.anaKonular[0].altKonular[0].yuzde, 100);
    const haritasiz = (await ilerlemeyiGetir(kullaniciId, { gorunum: "ders", dersId: haritasizDers })).analiz;
    assert.equal(haritasiz.haritaHazir, false);
    assert.deepEqual(haritasiz.anaKonular, []);
    cursorlariKontrolEt();
});

test("HTTP isteği kimlik doğrulaması ve ders sahipliği ister, geçersiz filtreleri reddeder", async t => {
    verileriKur(t);
    const oncekiSecret = process.env.JWT_SECRET;
    const secret = process.env.JWT_SECRET = "yalniz-ilerleme-testi";
    const app = express();
    app.use("/ilerleme", ilerlemeRoutes);
    const sunucu = app.listen(0, "127.0.0.1");
    t.after(() => {
        sunucu.close();
        if (oncekiSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = oncekiSecret;
    });
    t.mock.method(Kullanici, "findById", id => ({ select: async () => ({ _id: id }) }));
    await once(sunucu, "listening");
    const adres = `http://127.0.0.1:${sunucu.address().port}/ilerleme`;
    const getir = (sorgu = "", id = kullaniciId) => fetch(adres + sorgu, {
        headers: id ? { authorization: `Bearer ${jwt.sign({ id }, secret)}` } : {},
    });
    assert.equal((await getir("", null)).status, 401);
    assert.equal((await getir("?gorunum=ders&dersId=gecersiz")).status, 400);
    assert.equal((await getir("?gorunum=ders&gorunum=test")).status, 400);
    for (const id of [temizlenenDers, silinmisDers, yabanciDers, onaysizDers, silmeNiyetliDers]) {
        assert.equal((await getir(`?gorunum=ders&dersId=${id}`)).status, 404);
        assert.equal((await getir(`?gorunum=test&dersId=${id}`)).status, 404);
    }
    assert.deepEqual(await (await getir("?gorunum=ders", kimlik(55))).json(), { dersler: [], analiz: null });
    const veri = await (await getir(`?gorunum=test&dersId=${dersB}&kullaniciId=${yabanciId}`)).json();
    assert.deepEqual(ozet(veri.analiz), [1, 5, 5, 0, 0]);
    assert.doesNotMatch(JSON.stringify(veri), /"sorular"|"dogruCevap"|"ogrenciCevabi"/);
    assert.equal((await (await getir()).json()).analiz.tamamlananPlanSayisi, 2);
});
