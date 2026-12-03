
import "dotenv/config";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import compression from "compression";

import veritabaninaBaglan from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import dersRoutes from "./routes/dersRoutes.js";
import materyalRoutes from "./routes/materyalRoutes.js";
import sohbetRoutes from "./routes/sohbetRoutes.js";
import dersOzetiRoutes from "./routes/dersOzetiRoutes.js";
import testRoutes from "./routes/testRoutes.js";
import calismaKartiRoutes from "./routes/calismaKartiRoutes.js";
import yanlislarRoutes from "./routes/yanlislarRoutes.js";
import sinavRoutes from "./routes/sinavRoutes.js";
import calismaPlaniRoutes from "./routes/calismaPlaniRoutes.js";
import ilerlemeRoutes from "./routes/ilerlemeRoutes.js";
import kontrolPaneliRoutes from "./routes/kontrolPaneliRoutes.js";
import bildirimRoutes from "./routes/bildirimRoutes.js";
import globalAramaRoutes from "./routes/globalAramaRoutes.js";

import { zamanlanmisTemizlikleriCalistir } from "./services/geciciDersTemizlemeService.js";
import { baslangicIslemleriniKurtar } from "./services/baslangicKurtarmaService.js";
import { kullanilmayanMetinParcalariniTemizle } from "./services/metinParcasiTemizlemeService.js";
import { yarimKalanBaslikUretimleriniKapat } from "./services/dersAsistaniService.js";
import { kartOtomatikUretimZamanlayicisiniBaslat } from "./services/kartOtomatikUretimService.js";

const app = express();

// Middleware
app.use(compression());

app.use(
    cors({
        origin: process.env.FRONTEND_URL || "http://localhost:5173",
        credentials: true,
    })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Routes
app.use("/auth", authRoutes);
app.use("/dersler", dersRoutes);
app.use("/dersler", sohbetRoutes);
app.use("/dersler", dersOzetiRoutes);
app.use("/dersler", testRoutes);
app.use("/dersler", calismaKartiRoutes);
app.use("/materyaller", materyalRoutes);
app.use("/yanlislarim", yanlislarRoutes);
app.use("/ilerleme", ilerlemeRoutes);
app.use("/kontrol-paneli", kontrolPaneliRoutes);
app.use("/arama", globalAramaRoutes);
app.use("/bildirimler", bildirimRoutes, (hata, _req, res, next) => {
    if (!hata.status || hata.status >= 500 || res.headersSent) return next(hata);
    return res.status(hata.status).json({ hata: "Bildirim isteği geçersiz." });
});
app.use("/calisma-planlari", calismaPlaniRoutes, (hata, _req, res, next) => {
    if (!hata.status || hata.status >= 500 || res.headersSent) return next(hata);
    return res.status(hata.status).json({ hata: "Çalışma planı isteği geçersiz." });
});
app.use("/sinavlar", sinavRoutes, (hata, _req, res, next) => {
    if (!hata.status || hata.status >= 500 || res.headersSent) return next(hata);
    return res.status(hata.status).json({ hata: "Sınav isteği geçersiz." });
});

// Ana route
app.get("/", (req, res) => {
    res.json({
        mesaj: "StudyAI API çalışıyor",
    });
});

const PORT = process.env.PORT || 5000;

const sunucuyuBaslat = async () => {
    await veritabaninaBaglan();

    try {
        await baslangicIslemleriniKurtar();
        await yarimKalanBaslikUretimleriniKapat();
        await kullanilmayanMetinParcalariniTemizle();
    } catch (hata) {
        console.error("Başlangıç kurtarma veya metin parçası temizleme hatası:", hata.message);
        process.exitCode = 1;
        return;
    }

    await zamanlanmisTemizlikleriCalistir();
    kartOtomatikUretimZamanlayicisiniBaslat();

    setInterval(() => {
        void zamanlanmisTemizlikleriCalistir();
    }, 10 * 60 * 1000);

    app.listen(PORT, () => {
        console.log(`StudyAI sunucusu ${PORT} portunda çalışıyor`);
    });
};

void sunucuyuBaslat();
