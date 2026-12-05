import test from "node:test";
import assert from "node:assert/strict";
import { testSorulariniDogrula } from "../services/testDogrulamaService.js";
import { ornekPaket, geminiTaklidi } from "./helpers/testUretimOrnekleri.js";
import { geminiIleTestSorulariUret } from "../services/geminiService.js";
import { zorlukDagiliminiOlustur } from "../services/testService.js";

for (const [alan, boz] of Object.entries({
    metin: (s) => ({ ...s, metin: {} }),
    aciklama: (s) => ({ ...s, aciklama: " " }),
    secenekSayisi: (s) => ({ ...s, secenekler: s.secenekler.slice(0, 3) }),
    secenekAnahtari: (s) => ({ ...s, secenekler: s.secenekler.map((o) => ({ ...o, anahtar: "A" })) }),
    cevap: (s) => ({ ...s, dogruCevap: "A veya B" }),
    zorluk: (s) => ({ ...s, zorluk: "bilinmeyen" }),
})) {
    test(`${alan} biçim hatası kaydı önler`, () => {
        const { girdi, sorular } = ornekPaket([1]);
        assert.throws(() => testSorulariniDogrula({ sorular: [boz(sorular[0])] }, girdi), { kod: "TEST_HEDEFI_KARSILANAMADI" });
    });
}

test("kalite kuralları prompta bırakılır; alıntı, konu dağılımı ve tekrar nedeniyle soru elenmez", () => {
    const { girdi, sorular } = ornekPaket([1, 1]);
    const ham = { ...sorular[0], kaynakKanitlari: undefined, ogrenmeHedefi: undefined, zorluk: "zor" };
    const sonuc = testSorulariniDogrula({ sorular: [ham, ham] }, girdi);
    assert.equal(sonuc.length, 2);
    assert.equal(sonuc[0].metin, sonuc[1].metin);
    assert.equal(sonuc[0].zorluk, "zor");
});

test("bilinmeyen kaynak ve konu kimlikleri kullanıcı verisine bağlanmaz", () => {
    const { girdi, sorular } = ornekPaket([1]);
    const [s] = testSorulariniDogrula({ sorular: [{ ...sorular[0], konuId: "uydurma", kaynakReferanslari: ["K1", "K999"] }] }, girdi);
    assert.equal(s.konuId, "");
    assert.deepEqual(s.kaynakReferanslari, ["K1"]);
    assert.equal(s.kaynaklar.length, 1);
});

test("seçenek sırası cevap anahtarını değiştirmez", () => {
    const { girdi, sorular } = ornekPaket([2]);
    const sonuc = testSorulariniDogrula({ sorular: sorular.map((s) => ({ ...s, secenekler: [...s.secenekler].reverse() })) }, girdi);
    assert.equal(sonuc[0].secenekler[0].anahtar, "A");
    assert.equal(sonuc[0].secenekler[0].metin, sorular[0].secenekler[0].metin);
});

for (const kapsamTuru of ["konu", "materyal", "tum_ders"]) {
    for (const zorluk of ["kolay", "orta", "zor", "karisik"]) {
        test(`${kapsamTuru} / ${zorluk}: kesin sayı ve zorluk dağılımı`, async () => {
            const { girdi, sorular } = ornekPaket();
            const zorlukDagilimi = zorlukDagiliminiOlustur(zorluk, 10);
            const zorluklar = Object.entries(zorlukDagilimi).flatMap(([z, n]) => Array(n).fill(z));
            const yeniSorular = sorular.map((s, i) => ({ ...s, zorluk: zorluklar[i] }));
            const mock = geminiTaklidi([{ sorular: yeniSorular }]);
            const sonuc = await geminiIleTestSorulariUret({ ...girdi, kapsamTuru, zorlukDagilimi }, mock.bagimliliklar);
            assert.equal(sonuc.sorular.length, 10);
            assert.equal(mock.istekler.length, 1);
        });
    }
}

test("boş kaynak ve bütçeye sığmayan konu kaynakları API çağrısından önce reddedilir", async () => {
    const { girdi } = ornekPaket();
    const mock = geminiTaklidi([]);
    await assert.rejects(geminiIleTestSorulariUret({ ...girdi, kaynaklar: [] }, mock.bagimliliklar));
    await assert.rejects(geminiIleTestSorulariUret({ ...girdi, kaynaklar: girdi.kaynaklar.map((k) => ({ ...k, icerik: "a".repeat(120000) })) }, mock.bagimliliklar), (h) => h.tanilama.dogrulamaAltKodu === "KAYNAK_BUTCESI");
    assert.equal(mock.istekler.length, 0);
});

test("aynı fiziksel kaynak konu etiketleri birleştirilerek bir kez gönderilir", async () => {
    const { girdi, sorular } = ornekPaket([1, 1]);
    const icerik = girdi.kaynaklar.map((k) => k.icerik).join(" ");
    const kaynaklar = girdi.kaynaklar.map((k) => ({ ...k, materyalId: "m1", parcaIndex: 0, icerik }));
    const mock = geminiTaklidi([{ sorular: sorular.map((s) => ({ ...s, kaynakReferanslari: ["K1"], kaynakKanitlari: s.kaynakKanitlari.map((k) => ({ ...k, kaynakReferansi: "K1" })) })) }]);
    await geminiIleTestSorulariUret({ ...girdi, kaynaklar }, mock.bagimliliklar);
    assert.equal((mock.istekler[0].contents.match(/\[KAYNAK /g) || []).length, 1);
});

const kesinDagilimGirdisi = () => {
    const izinliKonuIds = [
        { konuId: "X", baslik: "X Konusu", konuTuru: "alt" },
        { konuId: "Y", baslik: "Y Konusu", konuTuru: "alt" },
    ];
    const kaynaklar = [
        { anahtar: "K1", materyalId: "m1", dosyaAdi: "X1.txt", parcaIndex: 0, konuIds: ["X"], icerik: "X konusu kaynak 1." },
        { anahtar: "K2", materyalId: "m2", dosyaAdi: "X2.txt", parcaIndex: 0, konuIds: ["X"], icerik: "X konusu kaynak 2." },
        { anahtar: "K3", materyalId: "m3", dosyaAdi: "X3.txt", parcaIndex: 0, konuIds: ["X"], icerik: "X konusu kaynak 3." },
        { anahtar: "K4", materyalId: "m4", dosyaAdi: "Y1.txt", parcaIndex: 0, konuIds: ["Y"], icerik: "Y konusu kaynak 1." },
        { anahtar: "K5", materyalId: "m5", dosyaAdi: "Y2.txt", parcaIndex: 0, konuIds: ["Y"], icerik: "Y konusu kaynak 2." },
    ];
    const kesinKonuDagilimi = [
        { konuId: "X", zorluk: "orta", adet: 1 },
        { konuId: "Y", zorluk: "orta", adet: 1 },
    ];
    const sorular = [
        {
            metin: "X konusuyla ilgili soru nedir?",
            aciklama: "Verilen kaynak metnine göre açıklanır.",
            secenekler: ["Doğru", "Yanlış 1", "Yanlış 2", "Yanlış 3"].map((m, i) => ({ anahtar: "ABCD"[i], metin: m })),
            dogruCevap: "A", zorluk: "orta", konuId: "X", kaynakReferanslari: ["K1"],
        },
        {
            metin: "Y konusuyla ilgili soru nedir?",
            aciklama: "Verilen kaynak metnine göre açıklanır.",
            secenekler: ["Doğru", "Yanlış 1", "Yanlış 2", "Yanlış 3"].map((m, i) => ({ anahtar: "ABCD"[i], metin: m })),
            dogruCevap: "A", zorluk: "orta", konuId: "Y", kaynakReferanslari: ["K4"],
        },
    ];
    return {
        sorular,
        girdi: {
            soruSayisi: 2,
            kaynaklar,
            izinliKonuIds,
            kesinKonuDagilimi,
            konuEslesmeleriZorunlu: true,
        },
    };
};

test("kesin dağılımlı testte gönderilen paketteki herhangi bir geçerli kaynak ve normalizasyon kabul edilir", () => {
    for (const [referanslar, beklenen] of [
        [["K1"], ["K1"]],
        [["K1", "K4"], ["K1", "K4"]],
        [["K4"], ["K4"]],
        [["K4", "K5"], ["K4", "K5"]],
        [[" k1 "], ["K1"]],
        [["k4", " K4 ", "K4"], ["K4"]],
        [[" k1 ", " k4 "], ["K1", "K4"]],
    ]) {
        const { girdi, sorular } = kesinDagilimGirdisi();
        const sonuc = testSorulariniDogrula({
            sorular: [{ ...sorular[0], kaynakReferanslari: referanslar }, sorular[1]],
        }, girdi);
        assert.equal(sonuc[0].konuId, "X");
        assert.deepEqual(sonuc[0].kaynakReferanslari, beklenen);
    }
});

test("kesin dağılımlı testte boş veya geçersiz kaynak referansları sessizce atılmaz ve KONU_KAYNAGI ile reddedilir", () => {
    for (const referanslar of [["K99"], ["K1", "K99"], [], ["K1", "   "], ["K1", 123], ["   "]]) {
        const { girdi, sorular } = kesinDagilimGirdisi();
        assert.throws(
            () => testSorulariniDogrula({
                sorular: [{ ...sorular[0], kaynakReferanslari: referanslar }, sorular[1]],
            }, girdi),
            (hata) => hata.kod === "TEST_HEDEFI_KARSILANAMADI" && hata.tanilama?.dogrulamaAltKodu === "KONU_KAYNAGI"
        );
    }
});

test("konu eşleşmesinin zorunlu olmadığı kesin dağılımlı ve normal test sözleşmeleri korunur", () => {
    const { girdi, sorular } = kesinDagilimGirdisi();
    const eskiHaritaSonucu = testSorulariniDogrula({
        sorular: [{ ...sorular[0], kaynakReferanslari: [" k4 "] }, sorular[1]],
    }, { ...girdi, konuEslesmeleriZorunlu: false });
    assert.deepEqual(eskiHaritaSonucu[0].kaynakReferanslari, ["K4"]);

    const normal = ornekPaket([1]);
    const [normalSoru] = testSorulariniDogrula({
        sorular: [{ ...normal.sorular[0], konuId: "uydurma", kaynakReferanslari: [" k1 ", "K1", "K999"] }],
    }, normal.girdi);
    assert.equal(normalSoru.konuId, "");
    assert.deepEqual(normalSoru.kaynakReferanslari, ["K1"]);
});

test("Gemini test promptu tek konuId ve esnek kaynak kullanımını içerir; pakette gönderilmeyen kaynak reddedilir", async () => {
    const oncekiButce = process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI;
    process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI = "30000";
    try {
        const { girdi, sorular } = kesinDagilimGirdisi();
        girdi.kaynaklar = [
            { ...girdi.kaynaklar[0], icerik: "D".repeat(12_000) },
            { ...girdi.kaynaklar[3], icerik: "N".repeat(12_000) },
            { ...girdi.kaynaklar[1], icerik: "E".repeat(10_000) },
        ];
        girdi.konuDagilimi = [
            { konuId: "X", baslik: "X Konusu", adet: 1 },
            { konuId: "Y", baslik: "Y Konusu", adet: 1 },
        ];
        girdi.zorlukDagilimi = { orta: 2 };
        girdi.modelAdi = "mock-model";

        const kabulMock = geminiTaklidi([{
            sorular: [{ ...sorular[0], kaynakReferanslari: [" k4 ", "K1", "K4"] }, sorular[1]],
        }]);
        const kabulSonucu = await geminiIleTestSorulariUret(girdi, kabulMock.bagimliliklar);
        assert.deepEqual(kabulSonucu.sorular[0].kaynakReferanslari, ["K4", "K1"]);
        assert.match(kabulMock.istekler[0].config.systemInstruction, /tek bir tanesine bağlanmalıdır/);
        assert.match(kabulMock.istekler[0].config.systemInstruction, /konu etiketi, kaynak kullanımını sınırlandırmaz/);
        assert.match(kabulMock.istekler[0].contents, /konu etiketi kaynak kullanımını sınırlandırmaz/);
        assert.doesNotMatch(kabulMock.istekler[0].contents, /\[KAYNAK K2\]/);

        const redMock = geminiTaklidi([{
            sorular: [{ ...sorular[0], kaynakReferanslari: ["K1", "K2"] }, sorular[1]],
        }]);
        await assert.rejects(
            geminiIleTestSorulariUret(girdi, redMock.bagimliliklar),
            (hata) => hata.kod === "TEST_HEDEFI_KARSILANAMADI" && hata.tanilama?.dogrulamaAltKodu === "KONU_KAYNAGI"
        );
    } finally {
        if (oncekiButce === undefined) delete process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI;
        else process.env.TEST_TEK_ISTEK_KAYNAK_KARAKTER_BUTCESI = oncekiButce;
    }
});
