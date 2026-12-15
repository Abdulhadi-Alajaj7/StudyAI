import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import TestModel from "../models/Test.js";
import { testOlustur } from "../services/testService.js";
import { planTestDagiliminiOlustur } from "../services/adaptifTestService.js";
import { geminiIleTestSorulariUret } from "../services/geminiService.js";
import { testTanilamaKaydiOlustur } from "../services/testTanilamaService.js";
import { testOlusturmaGirdisiniDogrula, testiSunumaHazirla } from "../controllers/testController.js";
import { ornekPaket, geminiTaklidi } from "./helpers/testUretimOrnekleri.js";

const zincir = (deger) => ({ select() { return this; }, sort() { return this; }, async lean() { return deger; } });
const ayniKimlik = (a, b) => String(a) === String(b);
const planGirdisiniGetir = (istek, analiz = []) => ({
    ...istek, kaynak: "adaptif", planGorevId: new mongoose.Types.ObjectId(), calismaPlaniId: new mongoose.Types.ObjectId(),
    planDagiliminiGetir: uygunlar => planTestDagiliminiOlustur(uygunlar, analiz),
});
const ortamOlustur = (dagilim, yanitOlustur) => {
    const paket = ornekPaket(dagilim);
    const kullaniciId = new mongoose.Types.ObjectId();
    const dersId = new mongoose.Types.ObjectId();
    const materyaller = paket.girdi.kaynaklar.map((k) => ({ _id: new mongoose.Types.ObjectId(),
        aktifIslemeId: new mongoose.Types.ObjectId(), dosyaAdi: k.dosyaAdi, durum: "hazir", kullaniciId, dersId }));
    const harita = { parcaAtamaSurumu: 1, anaKonular: [{ konuId: "top-veri", baslik: "Veri Yapıları",
        kaynakMateryalIds: materyaller.map((m) => m._id),
        altKonular: paket.girdi.izinliKonuIds.map((konu, index) => ({ ...konu, kaynakMateryalIds: [materyaller[index]._id] })) }],
        parcaKonuAtamalari: materyaller.map((m, i) => ({ materyalId: m._id, islemeId: m.aktifIslemeId, parcaIndex: 0, konuIds: [`sub-${i}`] })),
    };
    const parcalar = paket.girdi.kaynaklar.map((k, i) => ({ ...k,
        materyalId: materyaller[i]._id, islemeId: materyaller[i].aktifIslemeId, kullaniciId, dersId }));
    const mock = geminiTaklidi(yanitOlustur ? yanitOlustur(paket) : [{ sorular: paket.sorular }]);
    let kayit;
    const bagimliliklar = {
        DersModel: { findOne: () => zincir({ _id: dersId, dersAdi: "Veri Yapıları" }) },
        KonuHaritasiModel: { findOne: () => zincir(harita) },
        MateryalModel: { find: (filtre) => zincir(materyaller.filter(m =>
            ayniKimlik(m.kullaniciId, filtre.kullaniciId) && ayniKimlik(m.dersId, filtre.dersId) &&
            m.durum === filtre.durum && m.aktifIslemeId != null &&
            (!filtre._id?.$in || filtre._id.$in.some(id => ayniKimlik(id, m._id))))) },
        MetinParcasiModel: { find: (filtre) => zincir(parcalar.filter(p =>
            ayniKimlik(p.kullaniciId, filtre.kullaniciId) && ayniKimlik(p.dersId, filtre.dersId) &&
            filtre.$or.some(k => ayniKimlik(k.materyalId, p.materyalId) && ayniKimlik(k.islemeId, p.islemeId)))) },
        TestModel: { async create(veri) {
            const belge = new TestModel(veri);
            assert.equal(belge.validateSync(), undefined);
            kayit = belge.toObject();
            return belge;
        } },
        geminiTestUret: (girdi, deps) => geminiIleTestSorulariUret(girdi, { ...deps, ...mock.bagimliliklar }),
        testTanilamaYaz: () => {},
    };
    return { paket, harita, parcalar, materyaller, mock, bagimliliklar, kaydiGetir: () => kayit,
        istek: { kullaniciId, dersId, kapsamTuru: "konu", konuId: dagilim.length === 1 ? "sub-0" : "top-veri",
            soruSayisi: paket.girdi.soruSayisi, zorluk: "orta" } };
};

for (const eskiHarita of [false, true]) {
    test(`ana konu kaynakları normal ve plan testinde 20 soruyu destekler (${eskiHarita ? "eski" : "eşleştirmeli"} harita)`, async () => {
        const ortam = ortamOlustur([4, 4, 4, 4, 4], ({ sorular }) => [{ sorular }, { sorular }]);
        const { harita, istek, bagimliliklar, mock } = ortam;
        for (const alt of harita.anaKonular[0].altKonular) delete alt.kaynakMateryalIds;
        if (eskiHarita) {
            delete harita.parcaAtamaSurumu;
            delete harita.parcaKonuAtamalari;
        }
        const normal = await testOlustur(istek, bagimliliklar);
        const plan = await testOlustur(planGirdisiniGetir(istek), bagimliliklar);
        assert.equal(mock.istekler.length, 2);
        assert.equal(normal.sorular.length, 20);
        assert.deepEqual(plan.sorular.map(soru => [soru.konuId, soru.zorluk, soru.kaynaklar]),
            normal.sorular.map(soru => [soru.konuId, soru.zorluk, soru.kaynaklar]));
        if (eskiHarita) {
            const prompt = JSON.stringify(mock.istekler[1].contents);
            assert.match(prompt, /eski harita; içeriğe göre izinli konuyu seç/);
            assert.doesNotMatch(prompt, /\[KONULAR: sub-/);
        }
    });
}

test("plan kaynak hazırlama hataları üretim öncesinde dört ayrı kodla tanılanır", async () => {
    const durumlar = {
        HAZIR_MATERYAL_YOK: ({ materyaller }) => { materyaller.length = 0; },
        AKTIF_METIN_PARCASI_YOK: ({ parcalar }) => { parcalar.length = 0; },
        ALT_KONU_KAYNAK_ESLESMESI_YOK: ({ harita }) => {
            for (const atama of harita.parcaKonuAtamalari) {
                atama.islemeId = new mongoose.Types.ObjectId();
            }
        },
        KULLANILABILIR_KAYNAK_YOK: ({ parcalar }) => {
            const eslesmemis = { ...parcalar[0], parcaIndex: 99 };
            for (const parca of parcalar) parca.icerik = "  ";
            parcalar.push(eslesmemis);
        },
    };
    for (const [kod, degistir] of Object.entries(durumlar)) {
        const ortam = ortamOlustur([4, 4, 4, 4, 4]);
        degistir(ortam);
        const tanilar = [];
        ortam.bagimliliklar.testTanilamaYaz = girdi => tanilar.push(testTanilamaKaydiOlustur(girdi));
        await assert.rejects(testOlustur(planGirdisiniGetir(ortam.istek), ortam.bagimliliklar), {
            status: 422, kod: "YETERSIZ_TEST_ICERIGI",
        });
        assert.equal(ortam.mock.istekler.length, 0);
        assert.equal(ortam.kaydiGetir(), undefined);
        assert.equal(tanilar.length, 1);
        assert.equal(tanilar[0].asama, "KAYNAK_HAZIRLAMA");
        assert.equal(tanilar[0].kaynakHazirlamaAltKodu, kod);
        assert.equal(tanilar[0].apiCagriSayisi, 0);
    }
});

test("eski haritada plan testi başka kullanıcının kaynağını veya eski işleme sürümünü kullanmaz", async () => {
    const ortam = ortamOlustur([4, 4, 4, 4, 4]);
    const { harita, materyaller, parcalar, mock } = ortam;
    delete harita.parcaAtamaSurumu;
    delete harita.parcaKonuAtamalari;
    const yabanci = { ...materyaller[0], _id: new mongoose.Types.ObjectId(), kullaniciId: new mongoose.Types.ObjectId() };
    materyaller.push(yabanci);
    harita.anaKonular[0].kaynakMateryalIds.push(yabanci._id);
    parcalar.push({ ...parcalar[0], materyalId: yabanci._id, kullaniciId: yabanci.kullaniciId, icerik: "YABANCI_KAYNAK" });
    parcalar.push({ ...parcalar[0], parcaIndex: 1, islemeId: new mongoose.Types.ObjectId(), icerik: "ESKI_ISLEME" });
    const plan = await testOlustur(planGirdisiniGetir(ortam.istek), ortam.bagimliliklar);
    assert.equal(mock.istekler.length, 1);
    assert.doesNotMatch(JSON.stringify(mock.istekler[0].contents), /YABANCI_KAYNAK|ESKI_ISLEME/);
    assert.ok(plan.kaynakSurumleri.every(kaynak => !ayniKimlik(kaynak.materyalId, yabanci._id)));
});

test("eski haritada plan testi boş veya pakette bulunmayan kaynak referansını reddeder", async () => {
    for (const kaynakReferanslari of [[], ["K1", "K999"]]) {
        const ortam = ortamOlustur([4, 4, 4, 4, 4], ({ sorular }) => [
            { sorular: [{ ...sorular[0], kaynakReferanslari }, ...sorular.slice(1)] },
        ]);
        delete ortam.harita.parcaAtamaSurumu;
        delete ortam.harita.parcaKonuAtamalari;
        await assert.rejects(testOlustur(planGirdisiniGetir(ortam.istek), ortam.bagimliliklar),
            hata => hata.kod === "TEST_HEDEFI_KARSILANAMADI" && hata.tanilama?.dogrulamaAltKodu === "KONU_KAYNAGI");
        assert.equal(ortam.kaydiGetir(), undefined);
    }
});

test("plan testinde kaynaklı alt konular tam 20 soru ve kendi zorluk kotalarıyla tek test olarak kaydedilir", async () => {
    const zorluklar = ["orta", "kolay", "orta", "zor", "orta"];
    const ortam = ortamOlustur([4, 4, 4, 4, 4], ({ sorular }) => [
        { sorular: sorular.map((soru, i) => ({ ...soru, zorluk: zorluklar[Math.floor(i / 4)] })) },
    ]);
    const analiz = [
        { konuId: "sub-1", gosterimYuzdesi: 40, durum: "zayif" },
        { konuId: "sub-2", gosterimYuzdesi: 60, durum: "gelistirilmeli" },
        { konuId: "sub-3", gosterimYuzdesi: 80, durum: "iyi" },
        { konuId: "sub-4", gosterimYuzdesi: 0, durum: "yeterli_veri_yok" },
    ];
    ortam.harita.anaKonular[0].altKonular.push({ konuId: "kaynaksiz", baslik: "Kaynaksız alt konu", kaynakMateryalIds: [] });
    const planGorevId = new mongoose.Types.ObjectId();
    const calismaPlaniId = new mongoose.Types.ObjectId();
    const test = await testOlustur({
        ...ortam.istek, kaynak: "adaptif", zorluk: "karisik", planGorevId, calismaPlaniId,
        planDagiliminiGetir: uygunlar => planTestDagiliminiOlustur(uygunlar, analiz),
    }, ortam.bagimliliklar);
    assert.equal(String(test.calismaPlaniId), String(calismaPlaniId));
    assert.equal(String(test._id), String(planGorevId));
    assert.equal(test.konuId, "top-veri");
    assert.equal(test.sorular.length, 20);
    assert.equal(ortam.mock.istekler.length, 1);
    assert.deepEqual(test.sorular.map(soru => [soru.konuId, soru.zorluk]), zorluklar.flatMap(
        (zorluk, i) => Array.from({ length: 4 }, () => [`sub-${i}`, zorluk])));
});

test("plan dağılımında fazla alt konu elenir ve kalan sorular düşük hâkimiyete eklenir", () => {
    const altlar = Array.from({ length: 23 }, (_, i) => ({ konuId: String(i) }));
    const analiz = altlar.slice(0, -1).map(alt => ({ konuId: alt.konuId, gosterimYuzdesi: 40, durum: "zayif" }));
    const secilen = planTestDagiliminiOlustur(altlar, analiz);
    assert.deepEqual(secilen.map(konu => konu.konuId), ["22", ...altlar.slice(0, 19).map(alt => alt.konuId)]);
    assert.equal(secilen.every(konu => konu.adet === 1), true);
    assert.deepEqual(planTestDagiliminiOlustur(altlar.slice(0, 1), analiz).map(konu => konu.adet), [5]);
    assert.deepEqual(planTestDagiliminiOlustur(altlar.slice(0, 2), analiz).map(konu => konu.adet), [5, 5]);
    assert.deepEqual(planTestDagiliminiOlustur(altlar.slice(0, 3), analiz).map(konu => konu.adet), [5, 5, 5]);
    assert.deepEqual(planTestDagiliminiOlustur(altlar.slice(0, 4), analiz).map(konu => konu.adet), [5, 5, 5, 5]);
    assert.deepEqual(planTestDagiliminiOlustur(altlar.slice(0, 5), analiz).map(konu => konu.adet), [4, 4, 4, 4, 4]);
    assert.deepEqual(planTestDagiliminiOlustur(altlar.slice(0, 6), analiz).map(konu => konu.adet), [4, 4, 3, 3, 3, 3]);
});

for (const [uygunSayisi, dagilim] of [
    [1, [5]],
    [2, [5, 5]],
    [3, [5, 5, 5]],
    [4, [5, 5, 5, 5]],
    [5, [4, 4, 4, 4, 4]],
]) {
    test(`plan testi uygun ${uygunSayisi} alt konu için ${uygunSayisi * 5 > 20 ? 20 : uygunSayisi * 5} soruyu kaynak uygunluk kontrolüne göre üretir`, async () => {
        const ortam = ortamOlustur(dagilim);
        // Haritada ek kaynaksız alt konular olsa bile yalnızca uygun alt konular sayılmalıdır.
        ortam.harita.anaKonular[0].altKonular.push(
            { konuId: "kaynaksiz-a", baslik: "Kaynaksız A", kaynakMateryalIds: [] },
            { konuId: "kaynaksiz-b", baslik: "Kaynaksız B", kaynakMateryalIds: [] },
        );
        const beklenenToplam = Math.min(uygunSayisi * 5, 20);
        const kayit = await testOlustur(planGirdisiniGetir({
            ...ortam.istek,
            konuId: "top-veri",
            soruSayisi: 20,
        }), ortam.bagimliliklar);
        assert.equal(kayit.soruSayisi, beklenenToplam);
        assert.equal(kayit.istenenSoruSayisi, beklenenToplam);
        assert.equal(kayit.sorular.length, beklenenToplam);
        assert.deepEqual(dagilim.map((_, i) => kayit.sorular.filter(s => s.konuId === `sub-${i}`).length), dagilim);
        assert.match(JSON.stringify(ortam.mock.istekler[0].contents), new RegExp(`Tam ${beklenenToplam} soru üret\\.`));
    });
}

test("plan testi eksik kaynak veya yanlış zorlukla kaydedilmez", async () => {
    for (const degisiklik of [{ kaynakReferanslari: [] }, { kaynakReferanslari: ["K99"] }, { zorluk: "kolay" }]) {
        const ortam = ortamOlustur([4, 4, 4, 4, 4], ({ sorular }) => [
            { sorular: [{ ...sorular[0], ...degisiklik }, ...sorular.slice(1)] },
        ]);
        await assert.rejects(testOlustur({
            ...ortam.istek, kaynak: "adaptif", planGorevId: new mongoose.Types.ObjectId(), calismaPlaniId: new mongoose.Types.ObjectId(),
            planDagiliminiGetir: uygunlar => planTestDagiliminiOlustur(uygunlar, []),
        }, ortam.bagimliliklar), { kod: "TEST_HEDEFI_KARSILANAMADI" });
        assert.equal(ortam.kaydiGetir(), undefined);
        assert.equal(ortam.mock.istekler.length, 1);
    }
});

test("iki doğrulama aşaması tutarlıdır: paketteki diğer konu kaynağı ile normalize edilen referanslar kaydedilir, geçersiz veya gönderilmeyen reddedilir", async () => {
    for (const [referanslar, beklenen, materyalSayisi] of [
        [[" k1 ", "K2", "K1"], ["K1", "K2"], 2],
        [[" k2 "], ["K2"], 1],
    ]) {
        const ortam = ortamOlustur([4, 4, 4, 4, 4], ({ sorular }) => [
            { sorular: [{ ...sorular[0], kaynakReferanslari: referanslar }, ...sorular.slice(1)] },
        ]);
        const kayit = await testOlustur(planGirdisiniGetir(ortam.istek), ortam.bagimliliklar);
        assert.equal(kayit.sorular[0].konuId, "sub-0");
        assert.deepEqual(kayit.sorular[0].kaynakReferanslari, beklenen);
        assert.equal(kayit.sorular[0].kaynaklar.length, materyalSayisi);
    }

    for (const gecersiz of [["K1", "K99"], ["K1", "   "], ["K99"], []]) {
        const redOrtam = ortamOlustur([4, 4, 4, 4, 4], ({ sorular }) => [
            { sorular: [{ ...sorular[0], kaynakReferanslari: gecersiz }, ...sorular.slice(1)] },
        ]);
        await assert.rejects(
            testOlustur(planGirdisiniGetir(redOrtam.istek), redOrtam.bagimliliklar),
            hata => hata.kod === "TEST_HEDEFI_KARSILANAMADI" && hata.tanilama?.dogrulamaAltKodu === "KONU_KAYNAGI"
        );
        assert.equal(redOrtam.kaydiGetir(), undefined);
    }

    const oncekiButce = process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI;
    process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI = "30000";
    try {
        const butceOrtam = ortamOlustur([4, 4, 4, 4, 4], ({ sorular }) => [
            { sorular: [{ ...sorular[0], kaynakReferanslari: ["K1", "K2"] }, ...sorular.slice(1)] },
        ]);
        for (const parca of butceOrtam.parcalar) parca.icerik = "X".repeat(5_500);
        butceOrtam.parcalar.push({ ...butceOrtam.parcalar[0], parcaIndex: 1, icerik: "Y".repeat(5_500) });
        butceOrtam.harita.parcaKonuAtamalari.push({
            materyalId: butceOrtam.materyaller[0]._id,
            islemeId: butceOrtam.materyaller[0].aktifIslemeId,
            parcaIndex: 1,
            konuIds: ["sub-0"],
        });
        await assert.rejects(
            testOlustur(planGirdisiniGetir(butceOrtam.istek), butceOrtam.bagimliliklar),
            hata => hata.kod === "TEST_HEDEFI_KARSILANAMADI" && hata.tanilama?.dogrulamaAltKodu === "KONU_KAYNAGI"
        );
        assert.equal(butceOrtam.kaydiGetir(), undefined);
        assert.doesNotMatch(JSON.stringify(butceOrtam.mock.istekler[0].contents), /\[KAYNAK K2\]/);
    } finally {
        if (oncekiButce === undefined) delete process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI;
        else process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI = oncekiButce;
    }
});

for (const dagilim of [[2, 2, 2, 2, 2], [4, 4, 4, 4, 4], [3, 3, 3, 3], [2, 2, 1, 1, 1], [3, 1, 1, 1, 1], [5]]) {
    test(`servis → Gemini taklidi → MongoDB şeması: ${dagilim} dağılımı eksiksiz kaydedilir`, async () => {
        const ortam = ortamOlustur(dagilim);
        const belge = await testOlustur(ortam.istek, ortam.bagimliliklar);
        assert.equal(belge.soruSayisi, ortam.istek.soruSayisi);
        assert.equal(belge.istenenSoruSayisi, belge.sorular.length);
        assert.equal(belge.eksikSoruNedeni, "");
        assert.deepEqual(dagilim.map((_, i) => belge.sorular.filter((s) => s.konuId === `sub-${i}`).length), dagilim);
        assert.equal(ortam.mock.istekler.length, 1);
        const sunum = testiSunumaHazirla(belge);
        for (const soru of sunum.sorular) {
            for (const alan of ["dogruCevap", "aciklama", "ogrenmeHedefi", "kaynakKanitlari", "kaynakReferanslari"]) assert.equal(soru[alan], undefined);
        }
    });
}

test("eksik sayı için yeni üretim yapılmaz ve MongoDB create çağrılmaz", async () => {
    const ortam = ortamOlustur([2, 2, 2, 2, 2], ({ sorular }) => [{ sorular: sorular.slice(0, 8) }]);
    await assert.rejects(testOlustur(ortam.istek, ortam.bagimliliklar), { kod: "TEST_HEDEFI_KARSILANAMADI" });
    assert.equal(ortam.mock.istekler.length, 1);
    assert.equal(ortam.kaydiGetir(), undefined);
});

test("dağılım prompta bırakılır ve biçimi geçerli yanıt kaydedilir", async () => {
    const ortam = ortamOlustur([2, 2, 2, 2, 2]);
    ortam.bagimliliklar.geminiTestUret = async () => ({ sorular: [...ortam.paket.sorular.slice(0, 8), ortam.paket.soru(0, 2), ortam.paket.soru(0, 3)] });
    await testOlustur(ortam.istek, ortam.bagimliliklar);
    assert.equal(ortam.kaydiGetir().soruSayisi, 10);
});

test("üretim sırasında kaynak sürümü değişirse geçerli test de kaydedilmez", async () => {
    const ortam = ortamOlustur([2, 2, 2, 2, 2]);
    const uret = ortam.bagimliliklar.geminiTestUret;
    ortam.bagimliliklar.geminiTestUret = async (...args) => {
        const sonuc = await uret(...args);
        ortam.materyaller[0].aktifIslemeId = new mongoose.Types.ObjectId();
        return sonuc;
    };
    await assert.rejects(testOlustur(ortam.istek, ortam.bagimliliklar), { kod: "KAYNAK_SURUMU_DEGISTI" });
    assert.equal(ortam.kaydiGetir(), undefined);
});

test("beş alt konuya dört soru isteği API çağrısı ve kayıt olmadan uyarılır", async () => {
    const ortam = ortamOlustur([1, 1, 1, 1, 1]);
    await assert.rejects(testOlustur({ ...ortam.istek, soruSayisi: 4 }, ortam.bagimliliklar), { kod: "ALT_KONU_SORU_SAYISI_YETERSIZ" });
    assert.equal(ortam.mock.istekler.length, 0);
    assert.equal(ortam.kaydiGetir(), undefined);
});

test("API ana ve alt konular için 1–20 arasında tam sayı kabul eder", () => {
    const dersId = String(new mongoose.Types.ObjectId());
    for (const konuId of ["sub-ornek", "top-veri"]) {
        const dogrula = soruSayisi => testOlusturmaGirdisiniDogrula(dersId, { kapsamTuru: "konu", konuId, soruSayisi });
        for (let soruSayisi = 1; soruSayisi <= 20; soruSayisi++) {
            assert.equal(dogrula(soruSayisi).soruSayisi, soruSayisi);
        }
        assert.equal(dogrula("7").soruSayisi, 7);
        for (const soruSayisi of [0, 21, 1.5, true, "yanlış"]) assert.equal(dogrula(soruSayisi).kod, "GECERSIZ_SORU_SAYISI");
    }
});

test("geçici JSON denetim alanları sunumdan kaldırılır, soru ve konu ilişkisi korunur", () => {
    const soru = { konuId: "sub-ornek", konuBasligi: "Alt konu", metin: "Soru", dogruCevap: "A", aciklama: "Açıklama",
        konuDogrulama: { hedefSkor: 1 }, kaliteDogrulama: { guven: 1 },
        kaynaklar: [{ dosyaAdi: "ders.pdf", parcaIndeksleri: [3], parcaSkorlari: [{ parcaIndex: 3, skor: 1 }] }] };
    const sunum = testiSunumaHazirla({ sorular: [soru] });
    assert.equal(sunum.sorular[0].konuId, "sub-ornek");
    assert.deepEqual(sunum.sorular[0].kaynaklar, [{ dosyaAdi: "ders.pdf", parcaIndeksleri: [3] }]);
    assert.equal(sunum.sorular[0].konuDogrulama, undefined);
    assert.equal(sunum.sorular[0].kaliteDogrulama, undefined);
    assert.equal(sunum.sorular[0].dogruCevap, undefined);
    const inceleme = testiSunumaHazirla({ sorular: [soru] }, { inceleme: true }).sorular[0];
    assert.equal(inceleme.dogruCevap, "A");
    assert.deepEqual(inceleme.kaynaklar, sunum.sorular[0].kaynaklar);
    assert.equal(inceleme.konuDogrulama, undefined);
    assert.equal(inceleme.kaliteDogrulama, undefined);
    assert.equal(soru.kaynaklar[0].parcaSkorlari[0].skor, 1);
});
