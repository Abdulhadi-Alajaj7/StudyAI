import express from "express";
import kimlikDogrula from "../middleware/auth.js";
import { listele, olustur, tumunuSil, uygunDersler, dersSecenekleri, detay, yenile, baslat, tamamlanmayiKontrolEt, testOnerisi, testBaslat, gorevYanlislari } from "../controllers/calismaPlaniController.js";

const router = express.Router();
router.use(kimlikDogrula);
router.route("/").get(listele).post(olustur).delete(tumunuSil);
router.get("/uygun-dersler", uygunDersler);
router.get("/ders-secenekleri", dersSecenekleri);
router.get("/:id", detay);
router.post("/:id/yenile", yenile);
router.post("/:id/gorevler/:gorevId/baslat", baslat);
router.patch("/:id/gorevler/:gorevId", tamamlanmayiKontrolEt);
router.route("/:id/gorevler/:gorevId/test").get(testOnerisi).post(testBaslat);
router.get("/:id/gorevler/:gorevId/yanlislar", gorevYanlislari);
router.use((_req, res) => res.status(404).json({ hata: "Çalışma planı işlemi bulunamadı." }));
export default router;
