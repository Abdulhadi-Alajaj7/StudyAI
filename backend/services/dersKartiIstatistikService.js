import KonuHaritasi from "../models/KonuHaritasi.js";
import Test from "../models/Test.js";
import CalismaKarti from "../models/CalismaKarti.js";
import { haritalardanKonuHakimiyetleriniGetir } from "./konuHakimiyetService.js";
import { gecerliSoruToplami, genelHakimiyetOzetle, normalVeyaAdaptif } from "../utils/dersPerformansOzeti.js";
import { dersKartlariGorunurMu } from "./calismaKartiService.js";

const tamamlananTestleriSay = async filtre => {
    const sayilar = new Map();
    const testler = Test.find({ ...filtre, durum: "tamamlandi", kaynak: { $ne: "tekrar" } })
        .select("dersId kaynak sonuc.dogruSayisi sonuc.yanlisSayisi sonuc.bosSayisi -_id").lean().cursor();
    try {
        for await (const { dersId, kaynak, sonuc } of testler) {
            if (!normalVeyaAdaptif(kaynak) || !gecerliSoruToplami(sonuc)) continue;
            const id = String(dersId);
            sayilar.set(id, (sayilar.get(id) || 0) + 1);
        }
    } finally {
        await testler.close();
    }
    return sayilar;
};

export const dersKartiIstatistikleriniGetir = async (kullaniciId, dersler) => {
    if (!dersler.length) return new Map();
    const filtre = { kullaniciId, dersId: { $in: dersler.map(ders => ders._id) } };
    const haritalar = await KonuHaritasi.find(filtre)
        .select("dersId durum parcaAtamaSurumu anaKonular.altKonular.konuId").lean();
    const haritayaGore = new Map(haritalar.map(harita => [String(harita.dersId), harita]));
    const gorunurDersIds = dersler.filter(ders => dersKartlariGorunurMu(ders, haritayaGore.get(String(ders._id))))
        .map(ders => ders._id);
    const [hakimiyet, testSayilari, kartlar] = await Promise.all([
        haritalardanKonuHakimiyetleriniGetir(kullaniciId, haritalar),
        tamamlananTestleriSay(filtre),
        gorunurDersIds.length ? CalismaKarti.aggregate([
            { $match: { kullaniciId, dersId: { $in: gorunurDersIds } } },
            { $group: { _id: "$dersId", sayi: { $sum: 1 } } }
        ]) : []
    ]);
    const kartSayilari = new Map(kartlar.map(kart => [String(kart._id), kart.sayi]));
    return new Map(dersler.map(ders => {
        const id = String(ders._id);
        const genelHakimiyet = genelHakimiyetOzetle(hakimiyet.get(id) || []);
        const konuSayisi = (haritayaGore.get(id)?.anaKonular || []).reduce((sayi, konu) => sayi + (konu.altKonular?.length || 0), 0);
        return [id, {
            genelHakimiyet, konuSayisi, kartSayisi: kartSayilari.get(id) || 0,
            testSayisi: testSayilari.get(id) || 0
        }];
    }));
};
