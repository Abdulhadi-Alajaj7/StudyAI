import { SinavHatasi, sinavGuncelle, sinavOlustur, sinavSil, sinavlariGetir, sinaviGetir } from "../services/sinavService.js";
import { sinavHatirlatmaGunu } from "../utils/sinavDogrulama.js";

const sinaviSun = ({ _id, kullaniciId, dersId, tur, tarih, saat, notlar, hatirlaticiGun, createdAt, updatedAt, __v }) => ({
    _id, kullaniciId, dersId, tur, tarih, saat, notlar, hatirlaticiGun: sinavHatirlatmaGunu(hatirlaticiGun), createdAt, updatedAt, __v,
});

// Eski form, hatırlatıcı kapalıyken gün tercihi göndermek yerine null gönderirdi.
const sinavFormVerisiniAl = veri => veri?.hatirlaticiGun === null && Object.hasOwn(veri, "hatirlaticiAktif")
    ? { ...veri, hatirlaticiGun: undefined } : veri;

const sinavIslemi = (durum, islem) => async (req, res) => {
    try {
        const sonuc = await islem(req.user._id, req.params.id, req.body);
        return res.status(durum).json({ basarili: true, ...sonuc });
    } catch (hata) {
        if (hata instanceof SinavHatasi) {
            return res.status(hata.durum).json({ hata: hata.message, alanHatalari: hata.alanHatalari });
        }
        if (hata.name === "ValidationError") return res.status(400).json({ hata: "Sınav bilgilerini kontrol et." });
        console.error("Sınav işlemi tamamlanamadı.", hata.name, hata.code);
        return res.status(500).json({ hata: "Sınav işlemi tamamlanamadı. Lütfen tekrar dene." });
    }
};

export const listele = sinavIslemi(200, async kullaniciId => {
    const { sinavlar, dersler } = await sinavlariGetir(kullaniciId);
    return { sinavlar: sinavlar.map(sinaviSun), dersler };
});
export const getir = sinavIslemi(200, async (kullaniciId, id) => ({ sinav: sinaviSun(await sinaviGetir(kullaniciId, id)) }));
export const olustur = sinavIslemi(201, async (kullaniciId, _id, veri) => ({
    sinav: sinaviSun(await sinavOlustur(kullaniciId, sinavFormVerisiniAl(veri))), mesaj: "Sınav başarıyla oluşturuldu.",
}));
export const guncelle = sinavIslemi(200, async (kullaniciId, id, veri) => ({
    sinav: sinaviSun(await sinavGuncelle(kullaniciId, id, sinavFormVerisiniAl(veri))), mesaj: "Sınav başarıyla güncellendi.",
}));
export const sil = sinavIslemi(200, async (kullaniciId, id) => {
    await sinavSil(kullaniciId, id);
    return { mesaj: "Sınav başarıyla silindi." };
});
