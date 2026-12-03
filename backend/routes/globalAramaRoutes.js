import express from "express";
import kimlikDogrula from "../middleware/auth.js";
import { aramaGirdisiniDogrula, globalAramaYap } from "../services/globalAramaService.js";

const router = express.Router();

router.get("/", kimlikDogrula, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const girdi = aramaGirdisiniDogrula(req.query.q, req.query.tur);
    if (!girdi) return res.status(400).json({ hata: "2–100 karakterlik bir arama metni ve geçerli bir kategori gir." });
    try {
        const veri = await globalAramaYap(req.user._id, girdi);
        return res.json({ ...veri, kullaniciId: String(req.user._id) });
    } catch (hata) {
        console.error("[Global arama] Arama tamamlanamadı.", hata.name, hata.code);
        return res.status(500).json({ hata: "Arama sırasında bir hata oluştu." });
    }
});

export default router;
