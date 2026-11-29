import mongoose from "mongoose";
import {
    HATIRLATMA_GUNLERI, SINAV_NOT_SINIRI, SINAV_TURLERI, sinavSaatiGecerliMi, sinavTarihiGecerliMi,
} from "../utils/sinavDogrulama.js";

const sinavSchema = new mongoose.Schema({
    kullaniciId: { type: mongoose.Schema.Types.ObjectId, ref: "Kullanici", required: true },
    dersId: { type: mongoose.Schema.Types.ObjectId, ref: "Ders", required: true },
    tur: { type: String, required: true, enum: SINAV_TURLERI },
    // İstanbul takvim günü. Saatten ve UTC saat dilimi dönüşümünden bağımsız tutulur.
    tarih: { type: String, required: true, validate: sinavTarihiGecerliMi },
    saat: { type: String, default: "", validate: sinavSaatiGecerliMi },
    notlar: { type: String, default: "", trim: true, maxlength: SINAV_NOT_SINIRI },
    hatirlaticiAktif: { type: Boolean, default: false },
    hatirlaticiGun: { type: Number, default: null, enum: [...HATIRLATMA_GUNLERI, null] },
}, { timestamps: true });

sinavSchema.index({ kullaniciId: 1, tarih: 1, _id: 1 });
sinavSchema.index({ dersId: 1, kullaniciId: 1 });

export default mongoose.model("Sinav", sinavSchema);
