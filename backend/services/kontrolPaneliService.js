import mongoose from "mongoose";
import Ders from "../models/Ders.js";
import Test from "../models/Test.js";
import GunlukPlan from "../models/GunlukPlan.js";
import DersOzeti from "../models/DersOzeti.js";
import CalismaKarti from "../models/CalismaKarti.js";
import { mevcutDersFiltresi } from "../utils/mevcutDersFiltresi.js";
import { planGunu } from "../utils/calismaPlaniOnceligi.js";
import { tekrarVadesiKosulu } from "./aralikliTekrarService.js";
import { aktifPlanOzetiniSec } from "./calismaPlaniService.js";
import { konuAnaliziniGetir, testIstatistikleriniGetir } from "./ilerlemeService.js";
import { derslerinSinavlariniGetir } from "./sinavService.js";

const etkinlikSiniri = 5;
const karsilastir = (a, b) => a < b ? -1 : a > b ? 1 : 0;

async function kartOzetiniGetir(filtre, simdi) {
    // Mongoose aggregation filtrelerini otomatik dönüştürmez.
    const kullaniciId = new mongoose.Types.ObjectId(filtre.kullaniciId);
    const dersIds = filtre.dersId.$in.map(id => new mongoose.Types.ObjectId(id));
    const vade = tekrarVadesiKosulu(simdi);
    const [sonuc] = await CalismaKarti.aggregate([
        { $match: { kullaniciId, dersId: { $in: dersIds } } },
        { $project: { dersId: 1, konuBasligi: 1, sonrakiTekrarTarihi: 1,
            tarih: { $ifNull: ["$sonDegerlendirmeTarihi", "$sonTekrarTarihi"] } } },
        { $facet: {
            tekrarlar: [
                { $match: { sonrakiTekrarTarihi: vade } },
                { $group: { _id: "$dersId", sayi: { $sum: 1 } } },
            ],
            degerlendirmeler: [
                { $match: { tarih: { $type: "date" } } },
                { $sort: { tarih: -1, _id: -1 } },
                { $limit: etkinlikSiniri },
                { $project: { sonrakiTekrarTarihi: 0 } },
            ],
        } },
    ]);
    return sonuc ?? { tekrarlar: [], degerlendirmeler: [] };
}

function sonKayitlar(sorgu, tarihAlani, alanlar) {
    return sorgu.select(alanlar).sort({ [tarihAlani]: -1, _id: -1 }).limit(etkinlikSiniri).lean();
}

async function sonCalismalariGetir(filtre) {
    const kayitliTarih = { $type: "date" };
    const [testler, ozetler, planlar] = await Promise.all([
        sonKayitlar(Test.find({ ...filtre, durum: "tamamlandi", tamamlanmaTarihi: kayitliTarih }),
            "tamamlanmaTarihi", "dersId konuBasligi kapsamTuru kaynak tamamlanmaTarihi sonuc.basariOrani"),
        sonKayitlar(DersOzeti.find({ ...filtre, basarili: true, olusturulmaTarihi: kayitliTarih }),
            "olusturulmaTarihi", "dersId konuBasligi tur konuId materyalId uzunluk olusturulmaTarihi"),
        sonKayitlar(GunlukPlan.find({ ...filtre, createdAt: kayitliTarih }), "createdAt", "dersId konuAdi createdAt"),
    ]);
    return [
        ...testler.map(({ _id, dersId, konuBasligi, tamamlanmaTarihi, sonuc, kapsamTuru, kaynak }) => ({
            _id, dersId, konuBasligi, tarih: tamamlanmaTarihi, tur: "test", kapsamTuru, kaynak, basariOrani: sonuc?.basariOrani,
        })),
        ...ozetler.map(({ _id, dersId, konuBasligi, olusturulmaTarihi, ...secim }) => ({
            _id, dersId, konuBasligi, tarih: olusturulmaTarihi, tur: "ozet",
            secim: { tur: secim.tur, uzunluk: secim.uzunluk, konuId: secim.konuId, materyalId: secim.materyalId },
        })),
        ...planlar.map(({ _id, dersId, konuAdi, createdAt }) => ({
            _id, dersId, konuBasligi: konuAdi, tarih: createdAt, tur: "plan",
        })),
    ];
}

function zayifKonulariSec(haritayaGore, altKonular) {
    const konular = [];
    for (const [dersId, harita] of haritayaGore) {
        const hakimiyet = new Map((altKonular.get(dersId) ?? []).map(konu => [konu.konuId, konu]));
        const altlar = new Map((harita.anaKonular ?? []).flatMap(ana => ana.altKonular ?? []).map(alt => [alt.konuId, alt]));
        for (const [konuId, { baslik }] of altlar) {
            const sonuc = hakimiyet.get(konuId);
            if (sonuc?.durum === "zayif" && Number.isFinite(sonuc.yuzde)) konular.push({ dersId, konuId, baslik, yuzde: sonuc.yuzde });
        }
    }
    return konular.sort((a, b) => a.yuzde - b.yuzde || karsilastir(a.dersId, b.dersId) || karsilastir(a.konuId, b.konuId)).slice(0, 3);
}

export async function kontrolPaneliniGetir(kullaniciId, simdi = new Date()) {
    const bugun = planGunu(simdi);
    const dersler = await Ders.find(mevcutDersFiltresi(kullaniciId)).select("dersAdi renk simge").sort({ createdAt: -1, _id: -1 }).lean();
    const dersIds = dersler.map(ders => ders._id);
    const filtre = { kullaniciId, dersId: { $in: dersIds } };
    const [basari, sinavlar, konuAnalizi, aktifPlanlar, kayitlar, kartlar] = await Promise.all([
        testIstatistikleriniGetir(kullaniciId, dersIds),
        derslerinSinavlariniGetir(kullaniciId, dersIds, bugun, { alanlar: "dersId tarih saat tur" }),
        konuAnaliziniGetir(kullaniciId, dersIds),
        dersIds.length ? GunlukPlan.find({ ...filtre, gun: bugun, $or: [{ aktifDersGunu: bugun }, { aktifGun: bugun }] })
            .select("dersId konuId konuAdi gun aktifDersGunu aktifGun kapsam gorevler._id gorevler.tur gorevler.durum gorevler.kullanilamaz")
            .sort({ updatedAt: -1, _id: -1 }).lean() : [],
        dersIds.length ? sonCalismalariGetir(filtre) : [],
        dersIds.length ? kartOzetiniGetir(filtre, simdi) : { tekrarlar: [], degerlendirmeler: [] },
    ]);
    const siraliSinavlar = sinavlar.sort((a, b) => karsilastir(a.tarih, b.tarih) ||
        karsilastir(a.saat || "24:00", b.saat || "24:00") || karsilastir(String(a._id), String(b._id)));
    const tekrarlar = kartlar.tekrarlar.map(({ _id: dersId, sayi }) => ({ dersId, sayi }))
        .sort((a, b) => b.sayi - a.sayi || karsilastir(String(a.dersId), String(b.dersId)));
    const sonCalismalar = [...kayitlar, ...kartlar.degerlendirmeler.map(kart => ({ ...kart, tur: "kart" }))]
        .sort((a, b) => new Date(b.tarih) - new Date(a.tarih) || karsilastir(String(b._id), String(a._id))).slice(0, etkinlikSiniri);
    return {
        bugun, dersler, basari: { oran: basari.basariOrani, degisim: basari.degisim,
            gelisim: basari.gelisim.map(({ gun, basariOrani, dogruSayisi, soruSayisi }) => ({ gun, basariOrani, dogruSayisi, soruSayisi })) },
        aktifPlan: aktifPlanOzetiniSec(aktifPlanlar, konuAnalizi.haritayaGore, bugun),
        yaklasanSinavSayisi: sinavlar.length, yaklasanSinavlar: siraliSinavlar.slice(0, 3),
        tekrarlar, tekrarSayisi: tekrarlar.reduce((toplam, kayit) => toplam + kayit.sayi, 0),
        sonCalismalar, zayifKonular: zayifKonulariSec(konuAnalizi.haritayaGore, konuAnalizi.altKonular),
    };
}
