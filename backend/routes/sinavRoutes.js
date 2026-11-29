import express from "express";
import kimlikDogrula from "../middleware/auth.js";
import { getir, guncelle, listele, olustur, sil } from "../controllers/sinavController.js";

const router = express.Router();

router.use(kimlikDogrula);
router.route("/").get(listele).post(olustur);
router.route("/:id").get(getir).put(guncelle).delete(sil);

export default router;
