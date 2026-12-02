import express from "express";
import mongoose from "mongoose";
import kimlikDogrula from "../middleware/auth.js";
import { ilerlemeyiGetir } from "../services/ilerlemeService.js";

const router = express.Router();

router.get("/", kimlikDogrula, async (req, res) => {
    const { gorunum = "genel", dersId } = req.query;
    if (!["genel", "ders", "test"].includes(gorunum) ||
        (dersId !== undefined && (gorunum === "genel" || typeof dersId !== "string" || !mongoose.isObjectIdOrHexString(dersId)))) {
        return res.status(400).json({ hata: "İlerleme filtresi geçersiz." });
    }
    try {
        const sonuc = await ilerlemeyiGetir(req.user._id, { gorunum, dersId: dersId?.toLowerCase() });
        if (!sonuc) return res.status(404).json({ hata: "Ders bulunamadı veya artık kullanılabilir değil." });
        return res.json(sonuc);
    } catch (hata) {
        console.error("[İlerleme] Analiz yüklenemedi.", hata.name, hata.code);
        return res.status(500).json({ hata: "İlerleme verileri yüklenemedi. Lütfen tekrar deneyin." });
    }
});

export default router;
