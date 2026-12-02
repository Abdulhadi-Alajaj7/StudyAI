import {
    gorevBaslat, gorevTamamlanmasiniKontrolEt, gorevYanlislariniGetir, PlanHatasi, planDersleriniGetir, planGetir, planlariListele,
    planOlustur, planTestBaslat, planTestOnerisi, planYenile, tumPlanlariSil,
} from "../services/calismaPlaniService.js";

const islem = fn => async (req, res) => {
    try {
        const { id, gorevId } = req.params;
        const sonuc = await fn(req.user._id, id, gorevId, req.body);
        return res.status(sonuc.yeni ? 201 : 200).json(sonuc);
    } catch (hata) {
        if (hata instanceof PlanHatasi || (Number.isInteger(hata.status) && hata.status >= 400 && hata.status < 500)) {
            return res.status(hata.status).json({ hata: hata.message, ...(hata.kod && { kod: hata.kod }) });
        }
        console.error("[CalismaPlani] İşlem tamamlanamadı.", hata.name, hata.code);
        return res.status(500).json({ hata: "Çalışma planı işlemi tamamlanamadı. Lütfen tekrar dene." });
    }
};

export const listele = islem(async kullaniciId => ({ planlar: await planlariListele(kullaniciId) }));
export const tumunuSil = islem(async kullaniciId => {
    await tumPlanlariSil(kullaniciId);
    return { basarili: true, mesaj: "Tüm çalışma planları silindi." };
});
export const uygunDersler = islem(async kullaniciId => ({ dersler: await planDersleriniGetir(kullaniciId) }));
export const dersSecenekleri = islem(async kullaniciId => ({
    dersler: await planDersleriniGetir(kullaniciId, undefined, { tumDersler: true }),
}));
export const olustur = islem((kullaniciId, _id, _gorevId, girdi) => planOlustur(kullaniciId, girdi?.dersId));
export const detay = islem(async (kullaniciId, id) => ({ plan: await planGetir(kullaniciId, id) }));
export const yenile = islem(async (kullaniciId, id) => ({ plan: await planYenile(kullaniciId, id) }));
export const baslat = islem(async (kullaniciId, id, gorevId) => ({ plan: await gorevBaslat(kullaniciId, id, gorevId) }));
export const tamamlanmayiKontrolEt = islem(async (kullaniciId, id, gorevId, girdi) => ({
    plan: await gorevTamamlanmasiniKontrolEt(kullaniciId, id, gorevId, girdi?.onay === true, girdi?.atla === true),
}));
export const testOnerisi = islem((kullaniciId, id, gorevId) => planTestOnerisi(kullaniciId, id, gorevId));
export const testBaslat = islem((kullaniciId, id, gorevId, girdi) => planTestBaslat(kullaniciId, id, gorevId, girdi?.soruIds));
export const gorevYanlislari = islem(async (kullaniciId, id, gorevId) => ({ sorular: await gorevYanlislariniGetir(kullaniciId, id, gorevId) }));
