import express from "express";
import kimlikDogrula from "../middleware/auth.js";
import { kontrolPaneliniGetir } from "../services/kontrolPaneliService.js";

const router = express.Router();

router.get("/", kimlikDogrula, async (req, res) => {
    try {
        return res.json(await kontrolPaneliniGetir(req.user._id));
    } catch (hata) {
        console.error("[Kontrol Paneli] Veriler yüklenemedi.", hata.name, hata.code);
        return res.status(500).json({ hata: "Kontrol paneli yüklenemedi. Lütfen tekrar deneyin." });
    }
});

export default router;
