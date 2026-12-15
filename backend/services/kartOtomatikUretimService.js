/**
 * Ders kartı üretimi HTTP isteğinden bağımsız çalışan, MongoDB'de durumunu
 * tutan bir iştir. Tek tıklama yeterlidir: parçalar kaydedilerek ilerlenir,
 * Gemini denemeleri üretim servisinde yürütülür, sunucu açılışında
 * bekleyen işler sürdürülür. Kartlar tamamlanana kadar öğrenciye sunulmaz.
 */
import Ders from "../models/Ders.js";
import CalismaKarti from "../models/CalismaKarti.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import { konuKartSurumuGerekliMi } from "./dersKartPlanlama.mjs";
import { dersGeneliKartlariOlustur } from "./dersKartService.js";

const calisanlar = new Set();
const TARAMA_MS = 15_000;
let taramaZamani = null;
let taramaSuruyor = false;

const id = (v) => String(v);
const hataKodu = (v) => String(v || "KART_URETIM_HATASI").slice(0, 90);

export class KartOtomatikHatasi extends Error {
    constructor(mesaj, status = 422, kod = "KART_OTOMATIK_HATA") {
        super(mesaj); this.status = status; this.kod = kod;
    }
}

/** Tek GET/POST çağrısı MongoDB'de kalıcı kuyruğu başlatır. */
export const kartOtomatikUretiminiBaslat = async ({
    kullaniciId, dersId,
}, d = {}) => {
    const DersModel = d.DersModel || Ders;
    const ders = await DersModel.findOne({
        _id: dersId, kullaniciId, temizleniyor: { $ne: true },
    }).lean();
    if (!ders) throw new KartOtomatikHatasi("Ders bulunamadı.", 404, "DERS_BULUNAMADI");
    if (!ders.materyallerOnaylandi) throw new KartOtomatikHatasi(
        "Önce ders materyallerini onaylayın.");
    const HaritaModel=d.KonuHaritasiModel || (d.DersModel?null:KonuHaritasi);
    const harita=ders.kartDersTamamlandi&&!String(ders.kartDersSurumImzasi||"").startsWith("konu-v2:")
        ? await HaritaModel?.findOne({kullaniciId,dersId,durum:"hazir"}).select("parcaAtamaSurumu").lean():null;
    const yeniKonuKartlariGerekli=konuKartSurumuGerekliMi(ders,harita);
    const KartModel = d.KartModel || d.uretBagimliliklari?.KartModel || CalismaKarti;
    const bosTamamlanma = ders.kartDersTamamlandi && !await KartModel.exists({ kullaniciId, dersId });
    if (ders.kartDersTamamlandi && !yeniKonuKartlariGerekli && !bosTamamlanma)
        return { tamamlandi: true, uretimSuruyor: false };
    const tamamlanmaFiltresi = ders.kartDersTamamlandi
        ? { kartDersTamamlandi: true, kartDersSurumImzasi: ders.kartDersSurumImzasi }
        : { kartDersTamamlandi: { $ne: true } };
    if (!ders.kartDersOtomatikAktif) {
        await DersModel.updateOne({
            _id: dersId, kullaniciId, kartDersOtomatikAktif: { $ne: true },
            temizleniyor: { $ne: true }, ...tamamlanmaFiltresi,
        }, { $set: {
            kartDersOtomatikAktif: true,
            kartDersTamamlandi: false,
            ...(bosTamamlanma ? { kartDersIslenenGrupImzalari: [], kartDersToplamGrupSayisi: 0 } : {}),
            kartDersSonrakiDeneme: new Date(),
            kartDersDenemeSayisi: 0,
            kartDersOtomatikHataKodu: "",
        } });
    }
    // Yanıtı Gemini'ye bağlama. İstek bitse/bilgisayar tarayıcısı kapansa
    // bile sunucudaki iş devam eder.
    if (!d.devreDisiBirak) kartOtomatikUretiminiTetikle({ kullaniciId, dersId }, d);
    return { tamamlandi: false, uretimSuruyor: true };
};

export const kartOtomatikUretiminiCalistir = async ({
    kullaniciId, dersId,
}, d = {}) => {
    const DersModel = d.DersModel || Ders;
    const anahtar = id(dersId);
    if (calisanlar.has(anahtar)) return;
    calisanlar.add(anahtar);
    try {
        const ders = await DersModel.findOne({
            _id: dersId, kullaniciId, kartDersOtomatikAktif: true,
            temizleniyor: { $ne: true },
        }).lean();
        if (!ders) return;
        if (ders.kartDersSonrakiDeneme &&
            new Date(ders.kartDersSonrakiDeneme).getTime() > Date.now()) return;
        try {
            // Üretim servisi tur hakkını ve sonucu aynı MongoDB kilidiyle yazar.
            await (d.uret || dersGeneliKartlariOlustur)({
                kullaniciId, dersId, otomatik: true,
            }, d.uretBagimliliklari || {});
        } catch (hata) {
            if (hata?.kod === "KART_URETIM_DEVAM_EDIYOR") return;
            console.warn("[CalismaKartlari][otomatik] İşlem sürdürme durumu", {
                dersId: anahtar, status: Number(hata?.status) || 0, kod: hataKodu(hata?.kod),
            });
        }
    } finally {
        calisanlar.delete(anahtar);
    }
};

export const kartOtomatikUretiminiTetikle = (girdi, d = {}) => {
    // İstemci yanıtının tamamlanmasını beklemeden iş başlatılır.
    void kartOtomatikUretiminiCalistir(girdi, d).catch((hata) => {
        console.error("[CalismaKartlari][otomatik] İş zamanlayıcı hatası", {
            kod: hataKodu(hata?.kod),
        });
    });
};

/** Sunucu yeniden başladıktan sonra bekleyen işlerin otomatik kurtarılması. */
export const kartOtomatikUretimleriniTara = async (d = {}) => {
    if (taramaSuruyor) return;
    taramaSuruyor = true;
    try {
        const DersModel = d.DersModel || Ders;
        const dersler = await DersModel.find({
            kartDersOtomatikAktif: true,
            temizleniyor: { $ne: true },
            $or: [
                { kartDersSonrakiDeneme: null },
                { kartDersSonrakiDeneme: { $lte: new Date() } },
            ],
        }).select("_id kullaniciId").limit(30).lean();
        for (const ders of dersler) {
            kartOtomatikUretiminiTetikle({
                dersId: ders._id, kullaniciId: ders.kullaniciId,
            }, d);
        }
    } finally {
        taramaSuruyor = false;
    }
};

export const kartOtomatikUretimZamanlayicisiniBaslat = () => {
    if (taramaZamani) return;
    void kartOtomatikUretimleriniTara().catch((h) =>
        console.error("[CalismaKartlari][otomatik] Başlangıç taraması", { kod: hataKodu(h?.kod) }));
    taramaZamani = setInterval(() => {
        void kartOtomatikUretimleriniTara().catch((h) =>
            console.error("[CalismaKartlari][otomatik] İş taraması", { kod: hataKodu(h?.kod) }));
    }, TARAMA_MS);
    taramaZamani.unref?.();
};
