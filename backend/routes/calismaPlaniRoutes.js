import express from "express";
import kimlikDogrula from "../middleware/auth.js";
import { listele, olustur, detay, yenile, baslat, tamamlanmayiKontrolEt, testOnerisi, testBaslat } from "../controllers/calismaPlaniController.js";

const router = express.Router();
router.use(kimlikDogrula);
router.route("/").get(listele).post(olustur);
router.get("/:id", detay);
router.post("/:id/yenile", yenile);
router.post("/:id/gorevler/:gorevId/baslat", baslat);
router.patch("/:id/gorevler/:gorevId", tamamlanmayiKontrolEt);
router.route("/:id/gorevler/:gorevId/test").get(testOnerisi).post(testBaslat);
router.use((_req, res) => res.status(404).json({ hata: "Çalışma planı işlemi bulunamadı." }));
export default router;
