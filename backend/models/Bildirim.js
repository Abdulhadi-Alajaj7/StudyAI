import mongoose from "mongoose";

export const BILDIRIM_TURLERI = ["sinav", "kart_tekrari", "calisma_plani"];

const bildirimSchema = new mongoose.Schema({
    kullaniciId: { type: mongoose.Schema.Types.ObjectId, ref: "Kullanici", required: true },
    dersId: { type: mongoose.Schema.Types.ObjectId, ref: "Ders", required: true },
    kaynakId: { type: mongoose.Schema.Types.ObjectId, required: true },
    tur: { type: String, enum: BILDIRIM_TURLERI, required: true },
    bildirimAnahtari: { type: String, required: true },
    baslik: { type: String, required: true },
    mesaj: { type: String, required: true },
    tarih: { type: String, required: true },
    saat: { type: String, default: "" },
    okundu: { type: Boolean, default: false, required: true },
    okunmaTarihi: { type: Date, default: null },
    aktif: { type: Boolean, default: true, required: true },
    gecerlilikTarihi: { type: Date, required: true },
    temizlemeTarihi: { type: Date, required: true },
}, { timestamps: true });

bildirimSchema.index({ kullaniciId: 1, bildirimAnahtari: 1 }, { unique: true });
bildirimSchema.index({ kullaniciId: 1, tur: 1, kaynakId: 1 }, {
    unique: true, partialFilterExpression: { aktif: true },
});
bildirimSchema.index({ kullaniciId: 1, aktif: 1, gecerlilikTarihi: 1 });
bildirimSchema.index({ temizlemeTarihi: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("Bildirim", bildirimSchema);
