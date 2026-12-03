import mongoose from "mongoose";
import Bildirim from "../models/Bildirim.js";
import CalismaKarti from "../models/CalismaKarti.js";
import Ders from "../models/Ders.js";
import GunlukPlan from "../models/GunlukPlan.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import { kalanSinavGunu, planGunu } from "../utils/calismaPlaniOnceligi.js";
import { mevcutDersFiltresi } from "../utils/mevcutDersFiltresi.js";
import { HATIRLATMA_GUNLERI, sinavHatirlatmaGunu, sinavSaatiGecerliMi, sinavTarihiGecerliMi } from "../utils/sinavDogrulama.js";
import { dersTekrariSayimAsamalari, istanbulGunBaslangici } from "./aralikliTekrarService.js";
import { devamEdilebilirPlanlariSec } from "./calismaPlaniService.js";
import { derslerinSinavlariniGetir } from "./sinavService.js";

const saklamaSuresi = 30 * 86_400_000;
const temizlemeAni = tarih => new Date(tarih.getTime() + saklamaSuresi);
const sinavAdlari = { vize: "Vize", final: "Final", butunleme: "Bütünleme", quiz: "Quiz" };
const enUzunHatirlatma = Math.max(...HATIRLATMA_GUNLERI);
const listeAlanlari = "dersId kaynakId tur baslik mesaj tarih saat okundu okunmaTarihi";
const karsilastir = (a, b) => a < b ? -1 : a > b ? 1 : 0;

export class BildirimHatasi extends Error {
    constructor(durum, mesaj) {
        super(mesaj);
        this.durum = durum;
    }
}

function sinavBildiriminiHazirla(sinav, bugun, simdi) {
    const { _id: kaynakId, dersId, tarih, tur } = sinav;
    if (!sinavTarihiGecerliMi(tarih) || !Object.hasOwn(sinavAdlari, tur)) return null;
    const kalan = kalanSinavGunu(tarih, bugun);
    const hatirlatmaGunu = sinavHatirlatmaGunu(sinav.hatirlaticiGun);
    if (kalan < 0 || kalan > hatirlatmaGunu) return null;
    const saat = sinavSaatiGecerliMi(sinav.saat) ? sinav.saat : "";
    const asama = kalan === 0 ? 0 : hatirlatmaGunu;
    const ad = sinavAdlari[tur];
    let baslik = "Sınavın yaklaşıyor!";
    let mesaj = `${ad} sınavına ${kalan} gün kaldı.`;
    if (kalan === 1) {
        baslik = "Yarın sınavın var!";
        mesaj = `${ad} sınavını unutma.`;
    } else if (kalan === 0) {
        baslik = "Bugün sınavın var!";
        mesaj = saat ? `${ad} sınav saati ${saat}.` : `${ad} sınavın bugün.`;
    }
    return {
        tur: "sinav", dersId, kaynakId, tarih, saat, baslik, mesaj,
        bildirimAnahtari: `sinav:${kaynakId}:${tarih}:${asama}`,
        gecerlilikTarihi: istanbulGunBaslangici(simdi, kalan || 1),
    };
}

function sahipliDersler(kullaniciId, session) {
    const sorgu = Ders.find(mevcutDersFiltresi(kullaniciId)).select("dersAdi").lean();
    return session ? sorgu.session(session) : sorgu;
}

async function kaynakBildirimleriniHazirla(kullaniciId, dersIds, simdi, session) {
    if (!dersIds.length) return [];
    const bugun = planGunu(simdi);
    const yarin = istanbulGunBaslangici(simdi, 1);
    const filtre = { kullaniciId, dersId: { $in: dersIds } };
    // MongoDB aynı transaction oturumunda paralel komut yürütmez.
    const sinavlar = await derslerinSinavlariniGetir(kullaniciId, dersIds, bugun, {
        tariheKadar: planGunu(istanbulGunBaslangici(simdi, enUzunHatirlatma)),
        alanlar: "dersId tarih saat tur hatirlaticiGun", session,
    });
    const [vade, gruplama] = dersTekrariSayimAsamalari(simdi);
    const tekrarlar = await CalismaKarti.aggregate([
        { $match: { ...filtre, ...vade.$match } }, gruplama,
    ]).session(session);
    const planlar = await GunlukPlan.find({ ...filtre, gun: bugun, $or: [{ aktifDersGunu: bugun }, { aktifGun: bugun }] })
        .select("dersId konuId konuAdi gun aktifDersGunu aktifGun kapsam gorevler.durum gorevler.kullanilamaz")
        .session(session).lean();
    const planDersleri = [...new Set(planlar.map(plan => String(plan.dersId)))];
    const haritalar = planDersleri.length ? await KonuHaritasi.find({
        kullaniciId, dersId: { $in: planDersleri }, durum: "hazir",
    }).select("dersId anaKonular.konuId anaKonular.altKonular.konuId").session(session).lean() : [];
    const haritayaGore = new Map(haritalar.map(harita => [String(harita.dersId), harita]));
    return [
        ...sinavlar.map(sinav => sinavBildiriminiHazirla(sinav, bugun, simdi)).filter(Boolean),
        ...tekrarlar.map(({ _id: dersId, sayi }) => ({
            tur: "kart_tekrari", dersId, kaynakId: dersId, tarih: bugun, saat: "",
            bildirimAnahtari: `kart_tekrari:${dersId}:${bugun}`,
            baslik: "Bugünkü tekrarların hazır", mesaj: `${sayi} kart tekrar edilmeyi bekliyor.`, gecerlilikTarihi: yarin,
        })),
        ...Array.from(devamEdilebilirPlanlariSec(planlar, haritayaGore, bugun), ({ plan, bekleyenAdim }) => ({
            tur: "calisma_plani", dersId: plan.dersId, kaynakId: plan._id, tarih: bugun, saat: "",
            bildirimAnahtari: `calisma_plani:${plan._id}`,
            baslik: "Çalışma planın seni bekliyor", mesaj: `${plan.konuAdi} · ${bekleyenAdim} adım kaldı.`, gecerlilikTarihi: yarin,
        })),
    ];
}

const aktifFiltre = (kullaniciId, simdi) => ({ kullaniciId, aktif: true, gecerlilikTarihi: { $gt: simdi } });

function oncelik(bildirim, bugun) {
    if (bildirim.tur === "sinav") return Math.min(2, kalanSinavGunu(bildirim.tarih, bugun));
    return bildirim.tur === "kart_tekrari" ? 3 : 4;
}

function listeyiSun(kayitlar, dersler, simdi) {
    const dersAdlari = new Map(dersler.map(ders => [String(ders._id), ders.dersAdi]));
    const bugun = planGunu(simdi);
    const bildirimler = kayitlar.filter(kayit => dersAdlari.has(String(kayit.dersId))).sort((a, b) =>
        oncelik(a, bugun) - oncelik(b, bugun) || Number(a.okundu) - Number(b.okundu) ||
        karsilastir(a.tarih, b.tarih) || karsilastir(a.saat || "24:00", b.saat || "24:00") ||
        karsilastir(String(a.kaynakId), String(b.kaynakId))).map(kayit => ({
        ...kayit, dersAdi: dersAdlari.get(String(kayit.dersId)),
    }));
    return { bildirimler, okunmamisSayisi: bildirimler.filter(kayit => !kayit.okundu).length };
}

function aktifBildirimSorgusu(kullaniciId, simdi) {
    return Bildirim.find(aktifFiltre(kullaniciId, simdi)).select(listeAlanlari).lean();
}

export async function bildirimleriGetir(kullaniciId, simdi = new Date()) {
    const [dersler, kayitlar] = await Promise.all([
        sahipliDersler(kullaniciId), aktifBildirimSorgusu(kullaniciId, simdi),
    ]);
    return listeyiSun(kayitlar, dersler, simdi);
}

function alanEsitMi(onceki, yeni) {
    if (yeni instanceof Date) return onceki?.getTime() === yeni.getTime();
    if (yeni instanceof mongoose.Types.ObjectId) return yeni.equals(onceki);
    return onceki === yeni;
}

async function bildirimleriUzlastir(kullaniciId, adaylar, simdi, session) {
    const anahtarlar = adaylar.map(aday => aday.bildirimAnahtari);
    const mevcut = anahtarlar.length ? await Bildirim.find({ kullaniciId, bildirimAnahtari: { $in: anahtarlar } })
        .select("-kullaniciId -okundu -okunmaTarihi -createdAt -updatedAt -__v").session(session).lean() : [];
    const anahtarHaritasi = new Map(mevcut.map(kayit => [kayit.bildirimAnahtari, kayit]));
    // Eski aşama, aynı kaynak için yeni aktif kayıt yazılmadan önce bırakılır.
    await Bildirim.updateMany({ kullaniciId, aktif: true, bildirimAnahtari: { $nin: anahtarlar } }, {
        $set: { aktif: false, temizlemeTarihi: temizlemeAni(simdi), updatedAt: simdi },
    }, { session, timestamps: false });
    const yazilar = [];
    for (const { bildirimAnahtari, ...aday } of adaylar) {
        const kayit = anahtarHaritasi.get(bildirimAnahtari);
        // Oturuma dönülmese de doğal geçerliliği biten kayıt 30 gün sonra temizlenebilir.
        const alanlar = { ...aday, aktif: true, temizlemeTarihi: temizlemeAni(aday.gecerlilikTarihi) };
        if (kayit && Object.entries(alanlar).every(([alan, deger]) => alanEsitMi(kayit[alan], deger))) continue;
        const yenidenBekleyenTekrar = kayit?.aktif === false && aday.tur === "kart_tekrari";
        yazilar.push({ updateOne: {
            filter: { kullaniciId, bildirimAnahtari },
            update: {
                $set: { ...alanlar, updatedAt: simdi, ...(yenidenBekleyenTekrar && { okundu: false, okunmaTarihi: null }) },
                ...(!kayit && { $setOnInsert: { createdAt: simdi, okundu: false, okunmaTarihi: null } }),
            },
            upsert: !kayit, timestamps: false, setDefaultsOnInsert: false,
        } });
    }
    if (yazilar.length) await Bildirim.bulkWrite(yazilar, { session, timestamps: false });
}

export async function bildirimleriSenkronizeEt(kullaniciId, zaman) {
    const sahip = new mongoose.Types.ObjectId(kullaniciId);
    await Bildirim.init();
    for (let deneme = 0; ; deneme++) {
        try {
            return await mongoose.connection.transaction(async session => {
                const simdi = zaman ?? new Date();
                const dersler = await sahipliDersler(sahip, session);
                const adaylar = await kaynakBildirimleriniHazirla(sahip, dersler.map(ders => ders._id), simdi, session);
                await bildirimleriUzlastir(sahip, adaylar, simdi, session);
                const kayitlar = await aktifBildirimSorgusu(sahip, simdi).session(session);
                return listeyiSun(kayitlar, dersler, simdi);
            }, { readConcern: { level: "snapshot" } });
        } catch (hata) {
            // Eşzamanlı ilk upsert veya aşama geçişi unique index'e takılabilir.
            if (hata.code !== 11000 || deneme >= 2) throw hata;
        }
    }
}

const okunmaAlanlari = (okundu, simdi) => ({ okundu, okunmaTarihi: okundu ? simdi : null, updatedAt: simdi });

async function sahipliAktifFiltre(kullaniciId, simdi) {
    const dersler = await sahipliDersler(kullaniciId);
    return { ...aktifFiltre(kullaniciId, simdi), dersId: { $in: dersler.map(ders => ders._id) } };
}

export async function bildiriminOkunmaDurumunuDegistir(kullaniciId, id, okundu, simdi = new Date()) {
    if (!mongoose.isObjectIdOrHexString(id)) throw new BildirimHatasi(400, "Bildirim kimliği geçersiz.");
    if (typeof okundu !== "boolean") throw new BildirimHatasi(400, "Geçerli bir okunma durumu seç.");
    const filtre = { ...await sahipliAktifFiltre(kullaniciId, simdi), _id: id };
    const sonuc = await Bildirim.updateOne({ ...filtre, okundu: { $ne: okundu } }, {
        $set: okunmaAlanlari(okundu, simdi),
    }, { timestamps: false });
    if (!sonuc.matchedCount && !await Bildirim.exists(filtre)) throw new BildirimHatasi(404, "Bildirim bulunamadı.");
    return bildirimleriGetir(kullaniciId, simdi);
}

export async function tumBildirimleriOkunduYap(kullaniciId, simdi = new Date()) {
    const filtre = await sahipliAktifFiltre(kullaniciId, simdi);
    await Bildirim.updateMany({ ...filtre, okundu: false }, { $set: okunmaAlanlari(true, simdi) }, { timestamps: false });
    return bildirimleriGetir(kullaniciId, simdi);
}
