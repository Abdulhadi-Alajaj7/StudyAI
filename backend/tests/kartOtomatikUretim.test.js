import test from "node:test";
import assert from "node:assert/strict";
import {
    kartOtomatikUretiminiBaslat, kartOtomatikUretiminiCalistir,
    kartOtomatikUretimleriniTara,
} from "../services/kartOtomatikUretimService.js";
import { calismaKartlariDurumunuGetir } from "../services/calismaKartiService.js";
import { geminiIleDersKartlariUret } from "../services/geminiService.js";
import { kartUretimOrtami } from "./helpers/kartUretimOrtami.js";

const kart = { soru: "Veri nedir?", cevap: "İşlenebilir bilgidir.", konuId: "sub-1" };
const geminiYaniti = kartlar => ({ text: JSON.stringify({ kartlar }) });
const httpHatasi = status => Object.assign(new Error("Sentetik sağlayıcı hatası"), { status });

const kur = (generateContent, secenekler = {}) => {
    const sdkCagrilari = [];
    const istekYonetimi = { yerAyir: () => () => {} };
    const x = kartUretimOrtami({
        ...secenekler,
        uret: generateContent && (girdi => geminiIleDersKartlariUret(girdi, {
            istemci: { models: { generateContent(istek) {
                sdkCagrilari.push(girdi.grup.sira);
                return generateContent(istek, girdi.grup);
            } } },
            istekYonetimi, yedekModel: "", bekle: async () => {}, logger: { info() {} },
        })),
    });
    const d = { ...x.deps, uret: undefined, uretBagimliliklari: x.deps, devreDisiBirak: true };
    return {
        ...x, d, istekYonetimi, sdkCagrilari,
        baslat: () => kartOtomatikUretiminiBaslat(x.args, d),
        calistir: () => kartOtomatikUretiminiCalistir(x.args, d),
        durum: () => calismaKartlariDurumunuGetir(x.args, x.deps),
    };
};

test("Tek tık kalıcı işi başlatır; tekrar tıklama aynı işi sıfırlamaz", async () => {
    const x = kur();
    assert.equal((await x.baslat()).uretimSuruyor, true);
    assert.equal(x.ders.kartDersOtomatikAktif, true);
    assert.equal(x.getUpdates(), 1);
    assert.equal((await x.baslat()).uretimSuruyor, true);
    assert.equal(x.getUpdates(), 1);
});

test("Sağlayıcı 429 hatasında iş durur ve manuel tekrar tamamlayabilir", async () => {
    let hata = true;
    const x = kur(() => {
        if (hata) throw httpHatasi(429);
        return geminiYaniti([kart]);
    });
    await x.baslat();
    await x.calistir();
    assert.equal(x.ders.kartDersOtomatikAktif, false);
    assert.equal(x.ders.kartDersSonrakiDeneme, null);
    assert.equal((await x.durum()).uretimHatasi, "GEMINI_429");
    assert.deepEqual((await x.durum()).kartlar, []);
    await x.calistir();
    assert.deepEqual(x.sdkCagrilari, [1]);
    hata = false;
    await x.baslat();
    await x.calistir();
    assert.deepEqual(x.sdkCagrilari, [1, 1]);
    const durum = await x.durum();
    assert.equal(durum.tamamlandi, true);
    assert.equal(durum.kartlar.length, 1);
});

test("503 çağrı bütçesi tükenince dış zamanlayıcı yeni deneme başlatmaz", async () => {
    const x = kur(() => { throw httpHatasi(503); });
    await x.baslat();
    await x.calistir();
    await x.calistir();
    assert.deepEqual(x.sdkCagrilari, [1, 1, 1]);
    assert.equal(x.ders.kartDersOtomatikAktif, false);
    assert.equal(x.ders.kartDersSonrakiDeneme, null);
    assert.equal((await x.durum()).uretimHatasi, "GEMINI_503");
});

test("Geçersiz konuya ait kartlar kayda alınmaz ve hata kullanıcıya gösterilir", async () => {
    const x = kur(() => geminiYaniti([{ ...kart, konuId: "gecersiz" }]));
    await x.baslat();
    await x.calistir();
    await x.calistir();
    const durum = await x.durum();
    assert.deepEqual(x.sdkCagrilari, [1]);
    assert.deepEqual(durum.kartlar, []);
    assert.equal(durum.uretimHatasi, "KART_KAYNAK_GECERSIZ");
    assert.equal(x.getYazmaSayisi(), 0);
});

test("Kısmi ilerleme korunur, yeni iş yalnız eksik grubu yeniden gönderir", async () => {
    let hata = true;
    const x = kur((_istek, grup) => {
        if (grup.sira === 2 && hata) throw httpHatasi(503);
        return geminiYaniti([{ ...kart, konuId: grup.kaynaklar[0].konuIds[0] }]);
    }, { buyuk: true });
    await x.baslat();
    await x.calistir();
    const kismi = await x.durum();
    assert.equal(kismi.islenenGrupSayisi, 1);
    assert.equal(kismi.tamamlandi, false);
    assert.deepEqual(kismi.kartlar, []);
    assert.deepEqual(x.sdkCagrilari, [1, 2, 2, 2]);
    hata = false;
    await x.baslat();
    await x.calistir();
    assert.deepEqual(x.sdkCagrilari, [1, 2, 2, 2, 2]);
    assert.equal((await x.durum()).kartlar.length, 2);
});

test("Sunucu açılışında kuyruktaki iş taranır ve tamamlanır", async () => {
    const x = kur(() => geminiYaniti([kart]));
    await x.baslat();
    await kartOtomatikUretimleriniTara(x.d);
    for (let i = 0; i < 10 && x.ders.kartDersOtomatikAktif; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    assert.deepEqual(x.sdkCagrilari, [1]);
    assert.equal(x.ders.kartDersOtomatikAktif, false);
    assert.equal(x.ders.kartDersTamamlandi, true);
});

test("Konu bağlantılı kartlar bütün gruplar bitmeden listelenmez", async () => {
    const x = kur(undefined, { kayitli: [kart] });
    x.ders.kartDersSurumImzasi = "konu-v2:surum";
    x.ders.kartDersIslenenGrupImzalari = ["1"];
    x.ders.kartDersOtomatikAktif = true;
    const kismi = await x.durum();
    assert.deepEqual(kismi.kartlar, []);
    assert.equal(kismi.islenenGrupSayisi, 1);
    assert.equal(x.getKartOkuma(), 0);
    x.ders.kartDersOtomatikAktif = false;
    x.ders.kartDersOtomatikHataKodu = "KART_URETIM_DOGRULANAMADI";
    assert.deepEqual((await x.durum()).kartlar, []);
    x.ders.kartDersOtomatikHataKodu = "";
    x.ders.kartDersTamamlandi = true;
    x.ders.kartDersIslenenGrupImzalari = ["1", "2", "3"];
    const tam = await x.durum();
    assert.equal(tam.dersKartTamamlandi, true);
    assert.equal(tam.kartlar.length, 1);
    assert.equal(x.getKartOkuma(), 1);
});

test("Yerel eşzamanlılık sınırı SDK çağrısı yapmadan işi erteler", async () => {
    const x = kur(() => geminiYaniti([kart]));
    x.istekYonetimi.yerAyir = () => { throw Object.assign(httpHatasi(429), { yerelSinir: true }); };
    await x.baslat();
    await x.calistir();
    assert.deepEqual(x.sdkCagrilari, []);
    assert.equal(x.ders.kartDersOtomatikAktif, true);
    assert.equal(x.ders.kartDersOtomatikHataKodu, "");
    assert.equal(x.ders.kartDersDenemeSayisi, 0);
    assert.ok(x.ders.kartDersSonrakiDeneme > Date.now());
    x.istekYonetimi.yerAyir = () => () => {};
    x.ders.kartDersSonrakiDeneme = new Date(0);
    await x.calistir();
    assert.deepEqual(x.sdkCagrilari, [1]);
    assert.equal((await x.durum()).tamamlandi, true);
});

test("İki 503 ardından boş kart yanıtı veya eski boş tamamlanma manuel tekrarı engellemez", async () => {
    let sayi = 0;
    const x = kur(() => {
        if (++sayi <= 2) throw httpHatasi(503);
        return geminiYaniti(sayi === 3 ? [] : [kart]);
    });
    Object.assign(x.ders, { kartDersTamamlandi: true, kartDersSurumImzasi: "konu-v2:eski",
        kartDersIslenenGrupImzalari: ["eski-grup"] });
    assert.equal((await x.durum()).uretimHatasi, "KART_BOS_URETIM");
    await x.baslat();
    assert.deepEqual(x.ders.kartDersIslenenGrupImzalari, []);
    await x.calistir();
    assert.deepEqual(x.ders.kartDersIslenenGrupImzalari, []);
    assert.equal((await x.durum()).tamamlandi, false);
    assert.equal((await x.durum()).uretimHatasi, "KART_BOS_URETIM");
    await x.baslat();
    await x.calistir();
    assert.deepEqual(x.sdkCagrilari, [1, 1, 1, 1]);
    assert.equal((await x.durum()).tamamlandi, true);
});
