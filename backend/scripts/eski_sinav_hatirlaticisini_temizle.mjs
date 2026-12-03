import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import Sinav from "../models/Sinav.js";

const filtre = { hatirlaticiAktif: { $exists: true } };

export async function eskiSinavHatirlaticisiniTemizle(koleksiyon, { uygula = false } = {}) {
    const etkilenecek = await koleksiyon.countDocuments(filtre);
    if (!uygula) return { etkilenecek, degistirilen: 0 };
    const sonuc = await koleksiyon.updateMany(filtre, { $unset: { hatirlaticiAktif: "" } });
    return { etkilenecek, degistirilen: sonuc.modifiedCount };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const uri = process.env.SINAV_TEMIZLIK_URI?.trim();
    const secenekler = process.argv.slice(2);
    if (!uri || secenekler.some(secenek => secenek !== "--uygula")) {
        console.error("SINAV_TEMIZLIK_URI tanımla. Yazma işlemi için --uygula seçeneğini kullan.");
        process.exitCode = 1;
    } else {
        let istemci;
        try {
            istemci = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
            const db = istemci.db();
            if (["admin", "local", "config", "test"].includes(db.databaseName)) {
                throw new Error("URI içinde açık bir uygulama veritabanı adı gerekli.");
            }
            await istemci.connect();
            const sonuc = await eskiSinavHatirlaticisiniTemizle(db.collection(Sinav.collection.name), {
                uygula: secenekler.includes("--uygula"),
            });
            console.log(sonuc);
        } catch (hata) {
            console.error("Sınav alanı temizliği tamamlanamadı.", hata.name, hata.code);
            process.exitCode = 1;
        } finally {
            await istemci?.close();
        }
    }
}
