import express from "express";
import kimlikDogrula from "../middleware/auth.js";
import { authOriginKontrolu } from "../utils/authGuvenligi.js";
import {
    BildirimHatasi, bildiriminOkunmaDurumunuDegistir, bildirimleriGetir, bildirimleriSenkronizeEt, tumBildirimleriOkunduYap,
} from "../services/bildirimService.js";

const router = express.Router();
const islem = fn => async (req, res) => {
    try {
        const sonuc = await fn(req.user._id, req);
        return res.json({ ...sonuc, kullaniciId: String(req.user._id) });
    } catch (hata) {
        if (hata instanceof BildirimHatasi) return res.status(hata.durum).json({ hata: hata.message });
        console.error("[Bildirim] İşlem tamamlanamadı.", hata.name, hata.code);
        return res.status(500).json({ hata: "Bildirim işlemi tamamlanamadı. Lütfen tekrar dene." });
    }
};

router.use(kimlikDogrula, (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const beklenenOturum = req.get("X-Bildirim-Oturumu");
    // Başka bir sekmede oturum değişirse eski paneldeki işlemler yeni hesaba uygulanmaz.
    if (beklenenOturum && beklenenOturum !== String(req.user._id)) {
        return res.status(409).json({ kod: "BILDIRIM_OTURUM_DEGISTI", hata: "Bildirim oturumu değişti." });
    }
    next();
});
router.get("/", islem(kullaniciId => bildirimleriGetir(kullaniciId)));
router.post("/senkronize", authOriginKontrolu, islem(kullaniciId => bildirimleriSenkronizeEt(kullaniciId)));
router.patch("/tumu-okundu", authOriginKontrolu, islem(kullaniciId => tumBildirimleriOkunduYap(kullaniciId)));
router.patch("/:id/okundu", authOriginKontrolu, islem((kullaniciId, req) =>
    bildiriminOkunmaDurumunuDegistir(kullaniciId, req.params.id, req.body?.okundu)));

export default router;
