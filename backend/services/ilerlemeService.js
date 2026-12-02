import Ders from "../models/Ders.js";
import Test from "../models/Test.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import GunlukPlan from "../models/GunlukPlan.js";
import { mevcutDersFiltresi } from "../utils/mevcutDersFiltresi.js";
import { gecerliSoruToplami, normalVeyaAdaptif } from "../utils/dersPerformansOzeti.js";
import { planGunu } from "../utils/calismaPlaniOnceligi.js";
import { planIlerlemesiniHesapla } from "./calismaPlaniService.js";
import { hakimiyetleriGrupla, haritalardanKonuHakimiyetleriniGetir } from "./konuHakimiyetService.js";
import { sonucuHesapla } from "./testService.js";

const cevapAlanlari = ["dogruSayisi", "yanlisSayisi", "bosSayisi"];
const zorluklar = ["kolay", "orta", "zor"];
const testTurleri = ["normal", "adaptif", "tekrar"];
const bosSayim = () => ({ dogruSayisi: 0, yanlisSayisi: 0, bosSayisi: 0 });
const testSayimi = () => ({ ...bosSayim(), testSayisi: 0 });
const yuzde = (pay, toplam) => toplam ? pay / toplam * 100 : null;
const haritaAlanlari = "dersId anaKonular.konuId anaKonular.sira anaKonular.baslik anaKonular.altKonular.konuId anaKonular.altKonular.sira anaKonular.altKonular.baslik";
const siraliKonular = konular => [...(konular ?? [])].sort((a, b) => (a.sira ?? 0) - (b.sira ?? 0));

function topla(sayim, sonuc) {
    for (const alan of cevapAlanlari) sayim[alan] += sonuc[alan];
}

function testOzetle(sayim) {
    const soruSayisi = gecerliSoruToplami(sayim);
    return { ...sayim, soruSayisi, basariOrani: yuzde(sayim.dogruSayisi, soruSayisi) };
}

function gunuSay(gunler, tarih, sonuc) {
    if (!tarih || !Number.isFinite(new Date(tarih).getTime())) return;
    const gun = planGunu(new Date(tarih));
    if (!gunler.has(gun)) gunler.set(gun, bosSayim());
    topla(gunler.get(gun), sonuc);
}

export async function testIstatistikleriniGetir(kullaniciId, dersIds, { ayrintili = false } = {}) {
    const toplam = testSayimi();
    const gunler = new Map();
    const zorlugaGore = Object.fromEntries(zorluklar.map(zorluk => [zorluk, bosSayim()]));
    const tureGore = Object.fromEntries(testTurleri.map(tur => [tur, testSayimi()]));

    if (dersIds.length) {
        const testler = Test.find({
            kullaniciId, dersId: { $in: dersIds }, durum: "tamamlandi",
            kaynak: { $in: ayrintili ? [null, ...testTurleri] : [null, "normal", "adaptif"] },
        }).select("kaynak tamamlanmaTarihi sonuc.dogruSayisi sonuc.yanlisSayisi sonuc.bosSayisi -_id" +
            (ayrintili ? " sorular.zorluk sorular.dogruCevap sorular.ogrenciCevabi" : "")).lean().cursor();
        try {
            for await (const test of testler) {
                const temelKapsam = normalVeyaAdaptif(test.kaynak);
                if (!temelKapsam && (!ayrintili || test.kaynak !== "tekrar")) continue;
                const tur = tureGore[test.kaynak ?? "normal"];
                toplam.testSayisi++;
                tur.testSayisi++;
                const sorular = test.sorular ?? [];
                const sonuc = gecerliSoruToplami(test.sonuc) ? test.sonuc
                    : ayrintili && sorular.length ? sonucuHesapla(sorular) : null;
                if (sonuc) {
                    topla(toplam, sonuc);
                    topla(tur, sonuc);
                    gunuSay(gunler, test.tamamlanmaTarihi, sonuc);
                }
                if (ayrintili) {
                    const gruplar = Object.groupBy(sorular, soru => soru.zorluk);
                    for (const zorluk of zorluklar) {
                        if (gruplar[zorluk]) topla(zorlugaGore[zorluk], sonucuHesapla(gruplar[zorluk]));
                    }
                }
            }
        } finally {
            await testler.close();
        }
    }

    const ozet = testOzetle(toplam);
    const gelisim = [...gunler.keys()].sort().map(gun => ({ gun, ...testOzetle(gunler.get(gun)) }));
    const [sondanOnceki, son] = gelisim.slice(-2);
    return {
        ...ozet, gelisim, cevaplananSoruSayisi: ozet.dogruSayisi + ozet.yanlisSayisi,
        ...(ayrintili ? {
            dagilim: cevapAlanlari.map(alan => ({ alan, adet: ozet[alan], oran: yuzde(ozet[alan], ozet.soruSayisi) })),
            zorluklar: zorluklar.map(zorluk => ({ zorluk, ...testOzetle(zorlugaGore[zorluk]) })),
            testTurleri: testTurleri.map(tur => ({ tur, ...testOzetle(tureGore[tur]) })),
        } : {
            degisim: son && sondanOnceki ? son.basariOrani - sondanOnceki.basariOrani : null,
        }),
    };
}

async function tamamlananPlanlariSay(kullaniciId, dersIds) {
    if (!dersIds.length) return 0;
    const planlar = GunlukPlan.find({
        kullaniciId, dersId: { $in: dersIds }, "gorevler.durum": { $in: ["tamamlandi", "atlandi"] },
    }).select("kapsam gorevler.durum gorevler.kullanilamaz -_id").lean().cursor();
    let sayi = 0;
    try {
        for await (const plan of planlar) {
            if (planIlerlemesiniHesapla(plan.gorevler ?? [], plan.kapsam === "ana").durum === "tamamlandi") sayi++;
        }
    } finally {
        await planlar.close();
    }
    return sayi;
}

export async function konuAnaliziniGetir(kullaniciId, dersIds) {
    const haritalar = dersIds.length ? await KonuHaritasi.find({ kullaniciId, dersId: { $in: dersIds }, durum: "hazir" })
        .select(haritaAlanlari).lean() : [];
    const altKonular = await haritalardanKonuHakimiyetleriniGetir(kullaniciId, haritalar);
    const haritayaGore = new Map(haritalar.map(harita => [String(harita.dersId), harita]));
    return { haritayaGore, altKonular };
}

export async function genelIlerlemeyiGetir(kullaniciId, dersler) {
    const dersIds = dersler.map(ders => ders._id);
    const [test, tamamlananPlanSayisi, { haritayaGore, altKonular }] = await Promise.all([
        testIstatistikleriniGetir(kullaniciId, dersIds),
        tamamlananPlanlariSay(kullaniciId, dersIds),
        konuAnaliziniGetir(kullaniciId, dersIds),
    ]);
    const dagilim = { iyi: 0, gelistirilmeli: 0, zayif: 0, yeterli_veri_yok: 0 };
    let altKonuSayisi = 0;
    let onDegerlendirmeSayisi = 0;
    const dersHakimiyetleri = dersler.map(({ _id: dersId }) => {
        const id = String(dersId);
        const altlar = altKonular.get(id) ?? [];
        for (const konu of altlar) {
            dagilim[konu.durum]++;
            if (konu.onDegerlendirme) onDegerlendirmeSayisi++;
        }
        altKonuSayisi += altlar.length;
        return { dersId, ...hakimiyetleriGrupla(haritayaGore.get(id), altlar).dersHakimiyeti };
    });
    return { test, tamamlananPlanSayisi, dagilim, altKonuSayisi, onDegerlendirmeSayisi, dersHakimiyetleri };
}

async function dersAnaliziniGetir(kullaniciId, ders) {
    if (!ders) return null;
    const dersId = String(ders._id);
    const { haritayaGore, altKonular } = await konuAnaliziniGetir(kullaniciId, [ders._id]);
    const harita = haritayaGore.get(dersId);
    const altlar = altKonular.get(dersId) ?? [];
    const analiz = hakimiyetleriGrupla(harita, altlar);
    const anaAnaliz = new Map(analiz.anaKonular.map(konu => [konu.konuId, konu]));
    const altAnaliz = new Map(altlar.map(konu => [konu.konuId, konu]));
    const anaKonular = siraliKonular(harita?.anaKonular).map(ana => ({
        ...anaAnaliz.get(ana.konuId), baslik: ana.baslik,
        altKonular: siraliKonular(ana.altKonular).filter(alt => altAnaliz.has(alt.konuId))
            .map(alt => ({ ...altAnaliz.get(alt.konuId), baslik: alt.baslik })),
    }));
    return {
        dersId, haritaHazir: Boolean(harita), anaKonular, hakimiyet: analiz.dersHakimiyeti,
        toplamAltKonu: altlar.length,
        degerlendirilenAltKonu: altlar.filter(konu => konu.yuzde !== null).length,
        soruSayisi: altlar.reduce((toplam, konu) => toplam + konu.soruSayisi, 0),
    };
}

export async function ilerlemeyiGetir(kullaniciId, { gorunum, dersId }) {
    const dersler = await Ders.find(mevcutDersFiltresi(kullaniciId)).select("dersAdi simge renk")
        .sort({ createdAt: -1, _id: -1 }).lean();
    const secilen = dersId ? dersler.find(ders => String(ders._id) === dersId) : null;
    if (dersId && !secilen) return null;
    if (gorunum === "ders") return { dersler, analiz: await dersAnaliziniGetir(kullaniciId, secilen ?? dersler[0]) };
    if (gorunum === "test") {
        const dersIds = secilen ? [secilen._id] : dersler.map(ders => ders._id);
        return { dersler, analiz: await testIstatistikleriniGetir(kullaniciId, dersIds, { ayrintili: true }) };
    }
    return { dersler, analiz: await genelIlerlemeyiGetir(kullaniciId, dersler) };
}
