import Test from "../models/Test.js";
import KonuHaritasi from "../models/KonuHaritasi.js";

const SON_SORU_SINIRI = 20;
const EN_AZ_SORU = 5;
const CEVAP_SECENEKLERI = new Set(["A", "B", "C", "D"]);

export const hakimiyetDurumunuGetir = yuzde => yuzde === null ? "yeterli_veri_yok"
    : yuzde < 50 ? "zayif"
        : yuzde < 80 ? "gelistirilmeli" : "iyi";

// Tekrar testleri eklendiğinde kaynak bilgisi burada kontrol edilerek
// tekrar denemeleri pencereyi ve sayımları etkilemeden dışlanabilir.
const hakimiyetSorusuMu = (soru) => (
    CEVAP_SECENEKLERI.has(soru.dogruCevap) &&
    (soru.ogrenciCevabi == null || CEVAP_SECENEKLERI.has(soru.ogrenciCevabi))
);

export const konuHakimiyetiniGetir = async (dersId, kullaniciId) => {
    const filtre = { dersId, kullaniciId };
    const harita = await KonuHaritasi.findOne(filtre).select("anaKonular.altKonular.konuId").lean();
    return haritadanKonuHakimiyetiniGetir(filtre, harita);
};

export const dersHakimiyetiniGetir = async (dersId, kullaniciId) => {
    const filtre = { dersId, kullaniciId };
    const harita = await KonuHaritasi.findOne(filtre).select("anaKonular.konuId anaKonular.altKonular.konuId").lean();
    const altKonular = await haritadanKonuHakimiyetiniGetir(filtre, harita);
    return { altKonular, ...hakimiyetleriGrupla(harita, altKonular) };
};

export function hakimiyetleriGrupla(harita, altKonular) {
    const analiz = new Map(altKonular.map(alt => [alt.konuId, alt]));
    function ortalama(konular) {
        const degerler = konular.filter(konu => konu?.gosterimYuzdesi != null);
        const yuzde = degerler.length
            ? degerler.reduce((toplam, konu) => toplam + konu.gosterimYuzdesi, 0) / degerler.length
            : null;
        return {
            gosterimYuzdesi: yuzde, gosterimDurumu: hakimiyetDurumunuGetir(yuzde),
            onDegerlendirme: degerler.some(konu => konu.onDegerlendirme),
            degerlendirilen: degerler.length, toplam: konular.length,
        };
    }
    const anaKonular = (harita?.anaKonular ?? []).map(ana => ({
        konuId: ana.konuId, ...ortalama((ana.altKonular ?? []).map(alt => analiz.get(alt.konuId))),
    }));
    return { anaKonular, dersHakimiyeti: ortalama(anaKonular) };
}

const sayimlariBaslat = (harita) => {
    const sayimlar = new Map();
    for (const ana of harita?.anaKonular || []) {
        for (const { konuId } of ana.altKonular || []) {
            if (typeof konuId === "string" && konuId.trim() && !sayimlar.has(konuId)) {
                sayimlar.set(konuId, { konuId, soruSayisi: 0, dogruSayisi: 0, yanlisSayisi: 0, bosSayisi: 0 });
            }
        }
    }
    return { sayimlar, sayilanSorular: new Set(), bekleyen: sayimlar.size };
};

const testSorulariniSay = (durum, test) => {
    const { sayimlar, sayilanSorular } = durum;
    // Aynı testteki sorular kayıtlı sıra ile değerlendirilir.
    for (const soru of test.sorular || []) {
        const sayim = sayimlar.get(soru?.konuId);
        if (!sayim || sayim.soruSayisi === SON_SORU_SINIRI || !hakimiyetSorusuMu(soru)) continue;
        const soruId = soru._id == null ? null : String(soru._id);
        if (soruId != null) {
            if (sayilanSorular.has(soruId)) continue;
            sayilanSorular.add(soruId);
        }

        if (soru.ogrenciCevabi == null) sayim.bosSayisi++;
        else if (soru.ogrenciCevabi === soru.dogruCevap) sayim.dogruSayisi++;
        else sayim.yanlisSayisi++;
        if (++sayim.soruSayisi === SON_SORU_SINIRI) durum.bekleyen--;
    }
};

const hakimiyetSonucu = ({ sayimlar }) => [...sayimlar.values()].map((sayim) => {
    const { soruSayisi, dogruSayisi } = sayim;
    const gosterimYuzdesi = soruSayisi ? dogruSayisi * 100 / soruSayisi : null;
    const onDegerlendirme = soruSayisi > 0 && soruSayisi < EN_AZ_SORU;
    const yuzde = onDegerlendirme ? null : gosterimYuzdesi;
    return { ...sayim, yuzde, durum: hakimiyetDurumunuGetir(yuzde),
        gosterimYuzdesi, gosterimDurumu: hakimiyetDurumunuGetir(gosterimYuzdesi), onDegerlendirme };
});

const testAkisiniAc = (filtre, konuIds, toplu = false) => Test.find({
    ...filtre, durum: "tamamlandi", kaynak: { $ne: "tekrar" },
    "sorular.konuId": { $in: konuIds }
}).select(`${toplu ? "dersId " : ""}sorular._id sorular.konuId sorular.dogruCevap sorular.ogrenciCevabi`)
    .sort({ tamamlanmaTarihi: -1, _id: -1 }).lean().cursor();

export const haritadanKonuHakimiyetiniGetir = async (filtre, harita) => {
    const durum = sayimlariBaslat(harita);
    if (!durum.bekleyen) return [];
    const testler = testAkisiniAc(filtre, [...durum.sayimlar.keys()]);
    try {
        for await (const test of testler) {
            testSorulariniSay(durum, test);
            if (!durum.bekleyen) break;
        }
    } finally {
        await testler.close();
    }
    return hakimiyetSonucu(durum);
};

export const haritalardanKonuHakimiyetleriniGetir = async (kullaniciId, haritalar) => {
    const durumlar = new Map(haritalar.map(harita => [String(harita.dersId), sayimlariBaslat(harita)]));
    const aktifHaritalar = haritalar.filter(harita => durumlar.get(String(harita.dersId)).bekleyen);
    if (aktifHaritalar.length) {
        const konuIds = [...new Set(aktifHaritalar.flatMap(harita => [...durumlar.get(String(harita.dersId)).sayimlar.keys()]))];
        const testler = testAkisiniAc({ kullaniciId, dersId: { $in: aktifHaritalar.map(harita => harita.dersId) } }, konuIds, true);
        let bekleyenDers = aktifHaritalar.length;
        try {
            for await (const test of testler) {
                const durum = durumlar.get(String(test.dersId));
                if (!durum?.bekleyen) continue;
                testSorulariniSay(durum, test);
                if (!durum.bekleyen && --bekleyenDers === 0) break;
            }
        } finally {
            await testler.close();
        }
    }
    return new Map([...durumlar].map(([dersId, durum]) => [dersId, hakimiyetSonucu(durum)]));
};
