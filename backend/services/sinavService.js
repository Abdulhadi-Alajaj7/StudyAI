import mongoose from "mongoose";
import Ders from "../models/Ders.js";
import Sinav from "../models/Sinav.js";
import { sinavHatirlatmaGunu, sinavVerisiniDogrula } from "../utils/sinavDogrulama.js";

export class SinavHatasi extends Error {
    constructor(durum, mesaj, alanHatalari) {
        super(mesaj);
        this.durum = durum;
        this.alanHatalari = alanHatalari;
    }
}

const dersFiltresi = (kullaniciId) => ({ kullaniciId, materyallerOnaylandi: true, temizleniyor: { $ne: true } });
const dersAlanlari = "dersAdi dersKodu renk simge";
const bulunamadi = () => new SinavHatasi(404, "Sınav bulunamadı.");

const sinavFiltresi = (kullaniciId, sinavId) => {
    if (!mongoose.isObjectIdOrHexString(sinavId)) throw new SinavHatasi(400, "Sınav kimliği geçersiz.");
    return { kullaniciId, _id: sinavId };
};

const dogrulanmisVeri = (girdi) => {
    const { veri, alanHatalari } = sinavVerisiniDogrula(girdi);
    if (alanHatalari) throw new SinavHatasi(400, "Sınav bilgilerini kontrol et.", alanHatalari);
    return veri;
};

async function dersiSinavYaziminaAl(kullaniciId, dersId, session) {
    // Ders silme işlemleri aynı belgeyi kilitler. Bu yazım, sınav değişikliğini
    // silme kilidinden önce tamamlar veya transaction'ın yeniden denenmesini sağlar.
    const sonuc = await Ders.updateOne(
        { ...dersFiltresi(kullaniciId), _id: dersId },
        { $set: { sinavYazimToken: new mongoose.Types.ObjectId() } },
        { session, timestamps: false },
    );
    return sonuc.matchedCount === 1;
}

async function hedefDersiDogrula(kullaniciId, dersId, session) {
    if (!await dersiSinavYaziminaAl(kullaniciId, dersId, session)) {
        const mesaj = "Ders bulunamadı. Derslerinden birini seç.";
        throw new SinavHatasi(404, mesaj, { dersId: mesaj });
    }
}

// Ders kimlikleri, çağıran servisin sahiplik kontrollü ders sorgusundan gelir.
export async function derslerinSinavlariniGetir(kullaniciId, dersIds, tarihten, { alanlar, tariheKadar, session } = {}) {
    if (!dersIds.length) return [];
    const sorgu = Sinav.find({
        kullaniciId,
        dersId: { $in: dersIds },
        ...((tarihten || tariheKadar) && { tarih: {
            ...(tarihten && { $gte: tarihten }), ...(tariheKadar && { $lte: tariheKadar }),
        } }),
    }).sort({ tarih: 1, _id: 1 });
    if (session) sorgu.session(session);
    return (alanlar ? sorgu.select(alanlar) : sorgu).lean();
}

export async function sinavlariGetir(kullaniciId, { tarihten } = {}) {
    const dersler = await Ders.find(dersFiltresi(kullaniciId)).select(dersAlanlari).sort({ dersAdi: 1, _id: 1 }).lean();
    const sinavlar = await derslerinSinavlariniGetir(kullaniciId, dersler.map(({ _id }) => _id), tarihten);
    return { sinavlar, dersler };
}

export async function sinaviGetir(kullaniciId, sinavId) {
    const sinav = await Sinav.findOne(sinavFiltresi(kullaniciId, sinavId)).lean();
    if (!sinav || !await Ders.exists({ ...dersFiltresi(kullaniciId), _id: sinav.dersId })) throw bulunamadi();
    return sinav;
}

export async function sinavOlustur(kullaniciId, girdi) {
    const veri = dogrulanmisVeri(girdi);
    return mongoose.connection.transaction(async (session) => {
        await hedefDersiDogrula(kullaniciId, veri.dersId, session);
        const sinav = new Sinav({ ...veri, kullaniciId });
        await sinav.save({ session });
        return sinav;
    });
}

export async function sinavGuncelle(kullaniciId, sinavId, girdi) {
    const filtre = sinavFiltresi(kullaniciId, sinavId);
    const veri = dogrulanmisVeri(girdi);
    return mongoose.connection.transaction(async (session) => {
        const sinav = await Sinav.findOne(filtre).session(session);
        if (!sinav) throw bulunamadi();
        if (!sinav.dersId.equals(veri.dersId) && !await dersiSinavYaziminaAl(kullaniciId, sinav.dersId, session)) throw bulunamadi();
        await hedefDersiDogrula(kullaniciId, veri.dersId, session);
        sinav.set({
            ...veri, hatirlaticiGun: girdi?.hatirlaticiGun ?? sinavHatirlatmaGunu(sinav.hatirlaticiGun),
        });
        await sinav.save({ session });
        return sinav;
    });
}

export async function sinavSil(kullaniciId, sinavId) {
    const filtre = sinavFiltresi(kullaniciId, sinavId);
    return mongoose.connection.transaction(async (session) => {
        const sinav = await Sinav.findOne(filtre).session(session);
        if (!sinav || !await dersiSinavYaziminaAl(kullaniciId, sinav.dersId, session)) throw bulunamadi();
        await Sinav.deleteOne(filtre, { session });
    });
}
