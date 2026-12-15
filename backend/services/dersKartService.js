import { createHash } from "node:crypto";
import mongoose from "mongoose";
import Ders from "../models/Ders.js";
import Materyal from "../models/Materyal.js";
import MetinParcasi from "../models/MetinParcasi.js";
import CalismaKarti from "../models/CalismaKarti.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import { kartKilidiniAl, kartKilidiniBirak } from "./calismaKartiLock.js";
import { geminiIleDersKartlariUret } from "./geminiService.js";
import {
    dersKartlariniDogrula,
    kartDersKaynakImzasi, konuBaglantiliKartGruplariniOlustur,
} from "./dersKartPlanlama.mjs";

export class DersKartiHatasi extends Error {
    constructor(message, status = 422, kod = "DERS_KART_HATASI") {
        super(message);
        this.status = status; this.kod = kod;
    }
}
const sha = (x) => createHash("sha256").update(String(x)).digest("hex");
const OTOMATIK_BEKLEME_MS = 10_000;
const SAGLAYICI_DURDURMA_DURUMLARI = new Set([400, 401, 403, 404, 429]);
const otomatikIsDurumu = (deneme, { tamamlandi = false, bekle = false, kod = "" } = {}) => ({
    kartDersOtomatikAktif: bekle,
    kartDersDenemeSayisi: tamamlandi ? 0 : deneme,
    kartDersSonrakiDeneme: bekle ? new Date(Date.now() + OTOMATIK_BEKLEME_MS) : null,
    kartDersOtomatikHataKodu: tamamlandi || bekle ? "" : kod || "KART_URETIM_DOGRULANAMADI",
});
const bagimliliklar = (d = {}) => ({
    DersModel: d.DersModel || Ders,
    MateryalModel: d.MateryalModel || Materyal,
    ParcaModel: d.ParcaModel || MetinParcasi,
    KartModel: d.KartModel || CalismaKarti,
    uret: d.uret || geminiIleDersKartlariUret,
    KonuHaritasiModel: d.KonuHaritasiModel || KonuHaritasi,
});

const dersGetir = (x, kullaniciId, dersId) =>
    x.DersModel.findOne({ _id: dersId, kullaniciId,
        temizleniyor: { $ne: true } }).lean();

const kartGetir = (x, kullaniciId, dersId) =>
    x.KartModel.find({ kullaniciId, dersId }).sort({ createdAt: 1, _id: 1 }).lean();

const konuKaynakAnahtari = (konuId, kaynak) => JSON.stringify([
    konuId, String(kaynak.materyalId), String(kaynak.islemeId), kaynak.parcaIndex,
]);

const grupKartlariniSec = (grup, kartlar) => {
    const guncelKaynaklar = new Set(grup.kaynaklar.flatMap(kaynak =>
        kaynak.konuIds.map(konuId => konuKaynakAnahtari(konuId, kaynak))));
    return kartlar.filter(kart => kart.kaynaklar?.some(kaynak =>
        guncelKaynaklar.has(konuKaynakAnahtari(kart.konuId, kaynak))));
};

export const dersKartKaynaklariniGetir = async (x, kullaniciId, dersId, ders) => {
    const materyaller = await x.MateryalModel.find({
        kullaniciId, dersId, durum: "hazir", aktifIslemeId: { $ne: null },
    }).select("_id aktifIslemeId orijinalDosyaAdi dosyaAdi").lean();
    if (!materyaller.length) throw new DersKartiHatasi(
        "Ders için işlenmiş materyal bulunamadı.", 422, "KART_MATERYAL_YOK"
    );
    const parcalar = await x.ParcaModel.find({
        kullaniciId, dersId,
        $or: materyaller.map((m) =>
            ({ materyalId: m._id, islemeId: m.aktifIslemeId })),
    }).select("materyalId islemeId parcaIndex icerik")
        .sort({ materyalId: 1, parcaIndex: 1 }).lean();
    if (!parcalar.length) throw new DersKartiHatasi(
        "Ders materyallerinde işlenmiş metin bulunamadı.", 422, "KART_METIN_YOK"
    );
    const harita = await x.KonuHaritasiModel.findOne({kullaniciId,dersId,durum:"hazir"})
        .select("anaKonular parcaAtamaSurumu parcaKonuAtamalari").lean();
    if (harita?.parcaAtamaSurumu !== 1) throw new DersKartiHatasi(
        "Dersin konu haritası ve metin bağlantıları hazır değil.",422,"KART_KONU_KAYNAGI_EKSIK");
    const gruplar = konuBaglantiliKartGruplariniOlustur(parcalar,materyaller,harita);
    if (!gruplar.length) throw new DersKartiHatasi(
        "Ders materyallerinde çalışma kartına uygun metin bulunamadı.",
        422, "KART_METIN_BOS"
    );
    const kaynakImzasi = kartDersKaynakImzasi(materyaller, parcalar);
    const surumGetir = (plan) => "konu-v2:" + sha(kaynakImzasi + plan.map(g => g.imza).join(":"));
    const surum = surumGetir(gruplar);
    if (ders?.kartDersSurumImzasi && ders.kartDersSurumImzasi !== surum &&
        (ders.kartDersTamamlandi || ders.kartDersIslenenGrupImzalari?.length)) {
        const eskiGruplar = konuBaglantiliKartGruplariniOlustur(parcalar, materyaller, harita, {
            grupKarakterLimiti: 12_000, eskiGrupHesabi: true,
        });
        const eskiSurum = surumGetir(eskiGruplar);
        if (ders.kartDersSurumImzasi === eskiSurum)
            return { materyaller, parcalar, gruplar: eskiGruplar, surum: eskiSurum };
    }
    return { materyaller, parcalar, gruplar, surum };
};

const kartKayitIslemleri = (kartlar, kullaniciId, dersId) => kartlar.map(kart => {
    const soruKimligi = sha(kart.soru.trim().toLocaleLowerCase("tr-TR"));
    return { updateOne: {
        filter: { kullaniciId, dersId, soruKimligi, konuId: kart.konuId },
        update: { $setOnInsert: { kullaniciId, dersId, ...kart, soruKimligi } },
        upsert: true,
    } };
});

const yeniKartlariKaydet = async (x, { kullaniciId, dersId, token, kartlar }) => {
    const sahip = await x.DersModel.findOne({
        _id: dersId, kullaniciId, kartUretimToken: token,
        temizleniyor: { $ne: true },
    }).select("_id").lean();
    if (!sahip) throw new DersKartiHatasi(
        "Kart üretim kilidi kaybedildi.", 409, "KART_KILIDI_KAYBEDILDI"
    );
    if (!kartlar.length) return;
    await x.KartModel.bulkWrite(kartKayitIslemleri(kartlar, kullaniciId, dersId), { ordered: false });
};

// Deney: ders onaylandıktan sonra birleşik yanıttaki kartları ayrı bir Gemini çağrısı olmadan kaydet.
// Onaydan bağımsız transaction: kartlar veya tamamlanma durumu birlikte yazılır, hata olursa ikisi de geri alınır.
export const deneyKartlariniKaydet = async ({ kullaniciId, dersId, haritaId, sonOlusturmaTarihi, adaylar }) => {
    if (!adaylar?.length || !haritaId || !sonOlusturmaTarihi) return false;
    const x = bagimliliklar();
    const kaynak = await dersKartKaynaklariniGetir(x, kullaniciId, dersId);
    // Harita ve kart gruplarının başlık/etiket yükü farklı olabilir. Birden çok grupta eski akışa bırak.
    if (kaynak.gruplar.length !== 1) return false;
    const grup = kaynak.gruplar[0];
    const kontrol = dersKartlariniDogrula({ hamKartlar: adaylar, kaynaklar: grup.kaynaklar, konular: grup.konular });
    if (!kontrol.kartlar.length) return false;
    const session = await mongoose.startSession();
    try {
        return await session.withTransaction(async () => {
            const harita = await x.KonuHaritasiModel.findOne({
                _id: haritaId, dersId, kullaniciId, durum: "hazir", parcaAtamaSurumu: 1,
                degisikliklereKilitli: true, aktifIslemToken: null, sonOlusturmaTarihi,
            }).session(session).lean();
            if (!harita || await x.KartModel.exists({ kullaniciId, dersId }).session(session)) return false;
            // Ders belgesini yazmak, eşzamanlı bağımsız üretim/temizleme ile transaction çakışmasını sağlar.
            const sonuc = await x.DersModel.updateOne({
                _id: dersId, kullaniciId, materyallerOnaylandi: true, hazirlamaDurumu: "tamamlandi",
                temizleniyor: { $ne: true }, kartUretimToken: null, kartDersOtomatikAktif: { $ne: true },
                kartDersTamamlandi: { $ne: true }, kartDersSurumImzasi: { $in: ["", null] },
            }, { $set: {
                kartDersSurumImzasi: kaynak.surum,
                kartDersIslenenGrupImzalari: [grup.imza], kartDersToplamGrupSayisi: 1,
                kartDersTamamlandi: true, ...otomatikIsDurumu(0, { tamamlandi: true }),
            } }, { session });
            if ((sonuc.matchedCount ?? sonuc.n) !== 1) return false;
            await x.KartModel.bulkWrite(kartKayitIslemleri(kontrol.kartlar, kullaniciId, dersId), { ordered: false, session });
            return true;
        });
    } finally {
        await session.endSession();
    }
};

export const dersGeneliKartlariOlustur = async ({
    kullaniciId, dersId, otomatik = false,
}, d = {}) => {
    const bas = Date.now(), x = bagimliliklar(d);
    const ders = await dersGetir(x, kullaniciId, dersId);
    if (!ders) throw new DersKartiHatasi("Ders bulunamadı.", 404, "DERS_BULUNAMADI");
    const token = new mongoose.Types.ObjectId();
    const kilit = await kartKilidiniAl(x.DersModel, kullaniciId, dersId, token);
    if (!kilit) throw new DersKartiHatasi(
        "Bu ders için kart üretimi devam ediyor.", 409, "KART_URETIM_DEVAM_EDIYOR"
    );

    const kilitFiltresi = { _id: dersId, kullaniciId, kartUretimToken: token,
        temizleniyor: { $ne: true } };
    // Sunucu birden çok bölüm işlerken iki dakikalık kilidin yanlışlıkla
    // bayatlamasını önle; her 30 saniyede token eşleşirse lease yenilenir.
    const kalpAtisi = setInterval(() => {
        void x.DersModel.updateOne({
            _id: dersId, kullaniciId, kartUretimToken: token,
            temizleniyor: { $ne: true },
        }, { $currentDate: { kartUretimSonYenileme: true } }).catch(() => {});
    }, 30_000);
    kalpAtisi.unref?.();

    let otomatikDeneme = 0;
    try {
        const guncel = await dersGetir(x, kullaniciId, dersId);
        if (!guncel) throw new DersKartiHatasi("Ders bulunamadı.", 404);
        if (otomatik && (!guncel.kartDersOtomatikAktif ||
            new Date(guncel.kartDersSonrakiDeneme).getTime() > Date.now())) return;
        otomatikDeneme = guncel.kartDersDenemeSayisi || 0;
        if (!guncel.materyallerOnaylandi) throw new DersKartiHatasi("Önce ders materyallerini onaylayın.");
        const mevcut = await kartGetir(x, kullaniciId, dersId);
        const bosIlerleme = !mevcut.length && (guncel.kartDersTamamlandi || guncel.kartDersIslenenGrupImzalari?.length);
        const kaynak = await dersKartKaynaklariniGetir(x, kullaniciId, dersId, bosIlerleme ? null : guncel);
        if (bosIlerleme || guncel.kartDersSurumImzasi !== kaynak.surum) {
            const korunan = bosIlerleme ? [] : (guncel.kartDersIslenenGrupImzalari || [])
                .filter(imza => kaynak.gruplar.some(g => g.imza === imza));
            // Önceki kartlar ve çalışma durumları tutulur; yeni materyalin
            // bütün grupları yeniden taranır. Eski konu eşleştirmesi kullanılmaz.
            const r = await x.DersModel.updateOne({
                _id: dersId, kullaniciId, kartUretimToken: token,
                temizleniyor: { $ne: true },
            }, { $set: {
                kartDersSurumImzasi: kaynak.surum,
                kartDersIslenenGrupImzalari: korunan,
                kartDersToplamGrupSayisi: kaynak.gruplar.length,
                kartDersTamamlandi: false,
            } });
            if ((r.matchedCount ?? r.n) !== 1)
                throw new DersKartiHatasi("Ders kart üretimi başlatılamadı.", 409);
            guncel.kartDersIslenenGrupImzalari = korunan;
            guncel.kartDersTamamlandi = false;
        }
        const islenen = new Set(guncel.kartDersIslenenGrupImzalari || []);
        const kalan = kaynak.gruplar.filter((g) => !islenen.has(g.imza));
        const turBaslat = kalan.length > 0 && (!otomatik || otomatikDeneme === 0);
        if (otomatik && turBaslat) {
            // Gemini kendi denemelerini yönetir. Süreç kesilirse zamanlayıcı aynı çağrıları tekrarlamaz.
            const r = await x.DersModel.updateOne(kilitFiltresi, {
                $inc: { kartDersDenemeSayisi: 1 },
            });
            if ((r.matchedCount ?? r.n) !== 1)
                throw new DersKartiHatasi("Kart üretim kilidi kaybedildi.", 409, "KART_KILIDI_KAYBEDILDI");
            otomatikDeneme++;
        }
        let yeniKart = 0, gecersiz = 0, tekrar = 0, basarisiz = 0, kota = false;
        let yerelSinir = false, saglayiciDurdu = false, kaliciHataKodu = "";
        let sira = 0;
        // İki Gemini isteği aynı anda olabilir; kayıtlar sıralı yazılır.
        // Bu şekilde farklı gruplardaki soru tekrarları da ayıklanır.
        let kayitSirasi = Promise.resolve();
        const siraliKaydet = (fn) => {
            const islem = kayitSirasi.then(fn);
            kayitSirasi = islem.catch(() => {});
            return islem;
        };
        const isci = async () => {
            while (sira < kalan.length && !saglayiciDurdu && !yerelSinir) {
                const grup = kalan[sira++];
                const t0 = Date.now();
                let yanitAlindi = false;
                try {
                    const ilgiliKartlar = new Set(grupKartlariniSec(grup, mevcut));
                    const bosSonucaIzinVer = ilgiliKartlar.size > 0;
                    const cevap = await x.uret({
                        dersAdi: guncel.dersAdi, grup,
                        // İlgili kartların soruları, promptun aldığı son 120 kayıt içinde önceliklidir.
                        oncekiSorular: [...mevcut.filter(kart => !ilgiliKartlar.has(kart)), ...ilgiliKartlar],
                        bosSonucaIzinVer, saglayiciDurduMu: () => saglayiciDurdu,
                    });
                    if (!Array.isArray(cevap?.kartlar))
                        throw new DersKartiHatasi(
                            "Kart üretimi geçerli yanıt dönmedi.", 502, "KART_GECERSIZ_YANIT"
                        );
                    if (!cevap.kartlar.length && !bosSonucaIzinVer)
                        throw new DersKartiHatasi("Çalışma kartı üretilemedi.", 502, "KART_BOS_URETIM");
                    yanitAlindi = true;
                    await siraliKaydet(async () => {
                        const kontrol = dersKartlariniDogrula({
                            hamKartlar: cevap.kartlar,
                            kaynaklar: grup.kaynaklar,
                            mevcutKartlar: mevcut,
                            konular: grup.konular,
                        });
                        if (cevap.kartlar.length && !kontrol.kartlar.length &&
                            kontrol.gecersiz > 0 && !kontrol.tekrar)
                            throw new DersKartiHatasi(
                                "Kart kaynakları doğrulanamadı.", 502, "KART_KAYNAK_GECERSIZ"
                            );
                        await yeniKartlariKaydet(x, {
                            kullaniciId, dersId, token,
                            kartlar: kontrol.kartlar,
                        });
                        const r = await x.DersModel.updateOne({
                            _id: dersId, kullaniciId, kartUretimToken: token,
                            temizleniyor: { $ne: true },
                        }, {
                            $addToSet: { kartDersIslenenGrupImzalari: grup.imza },
                            $currentDate: { kartUretimSonYenileme: true },
                        });
                        if ((r.matchedCount ?? r.n) !== 1)
                            throw new DersKartiHatasi("Kart üretimi kaydedilemedi.", 409);
                        islenen.add(grup.imza);
                        mevcut.push(...kontrol.kartlar);
                        yeniKart += kontrol.kartlar.length;
                        gecersiz += kontrol.gecersiz;
                        tekrar += kontrol.tekrar;
                        console.info("[CalismaKartlari][ders] Metin bölümü incelendi", {
                            grup: grup.sira, toplamGrup: kaynak.gruplar.length,
                            adayKart: cevap.kartlar.length,
                            yeniKart: kontrol.kartlar.length,
                            gecersiz: kontrol.gecersiz, tekrar: kontrol.tekrar,
                            sureMs: Date.now() - t0,
                        });
                    });
                } catch (hata) {
                    const status = Number(hata?.tanilama?.orijinalHttpDurumu ?? hata?.status);
                    if (!yanitAlindi && (hata?.yerelSinir || hata?.kod === "GEMINI_ISTEK_YOGUNLUGU") &&
                        !hata?.tanilama?.gercekDenemeSayisi) {
                        yerelSinir = true;
                    } else if (!yanitAlindi && !hata?.yerelSinir && SAGLAYICI_DURDURMA_DURUMLARI.has(status)) {
                        kota ||= status === 429;
                        saglayiciDurdu = true;
                        kaliciHataKodu = hata?.kod || `GEMINI_HTTP_${status}`;
                    } else {
                        kaliciHataKodu ||= hata?.kod || "KART_URETIM_DOGRULANAMADI";
                    }
                    basarisiz++;
                    console.warn("[CalismaKartlari][ders] Metin bölümü işlenemedi", {
                        grup: grup.sira, toplamGrup: kaynak.gruplar.length,
                        status: Number(hata?.status) || 0,
                        kod: String(hata?.kod || "BILINMIYOR").slice(0, 64),
                        sureMs: Date.now() - t0,
                    });
                }
            }
        };
        if (turBaslat) {
            const isciler = await Promise.allSettled(Array.from({ length: Math.min(2, kalan.length) }, () => isci()));
            const basarisizIsci = isciler.find(sonuc => sonuc.status === "rejected");
            if (basarisizIsci) throw basarisizIsci.reason;
        }
        const tamamlandi = mevcut.length > 0 && kaynak.gruplar.every((g) => islenen.has(g.imza));
        // Yerel limit SDK'yi çağırmaz. Turda kalan grupların hiçbiri sağlayıcıya
        // ulaşmadıysa bunlar için ayrılan hakkı geri ver.
        const bekle = otomatik && !tamamlandi && yerelSinir && !kaliciHataKodu;
        if (bekle) otomatikDeneme--;
        const r = await x.DersModel.updateOne(kilitFiltresi, {
            $set: {
                kartDersTamamlandi: tamamlandi,
                kartDersToplamGrupSayisi: kaynak.gruplar.length,
                ...(otomatik ? otomatikIsDurumu(otomatikDeneme, { tamamlandi, bekle, kod: kaliciHataKodu }) : {}),
            },
        });
        if ((r.matchedCount ?? r.n) !== 1)
            throw new DersKartiHatasi("Kart üretim sonucu kaydedilemedi.", 409);
        const kartlar = await kartGetir(x, kullaniciId, dersId);
        return {
            kartlar, tamamlandi,
            dersKartTamamlandi: tamamlandi,
            kotaEngeli: kota,
            toplamGrupSayisi: kaynak.gruplar.length,
            islenenGrupSayisi: islenen.size,
            yeniKartSayisi: yeniKart,
            gecersizKartSayisi: gecersiz,
            tekrarSayisi: tekrar,
            basarisizGrupSayisi: basarisiz,
            sureMs: Date.now() - bas,
        };
    } catch (hata) {
        if (otomatik) await x.DersModel.updateOne(kilitFiltresi, { $set: otomatikIsDurumu(
            otomatikDeneme, { kod: hata?.kod }
        ) });
        throw hata;
    } finally {
        clearInterval(kalpAtisi);
        await kartKilidiniBirak(x.DersModel, kullaniciId, dersId, token);
    }
};
