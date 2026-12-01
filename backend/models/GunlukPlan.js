import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;
const gorevSchema = new mongoose.Schema({
    tur: { type: String, enum: ["ozet", "adaptif", "tanilayici", "yanlis", "kart"], required: true },
    dersId: { type: ObjectId, required: true },
    konuId: { type: String, required: true },
    hedefIds: { type: [ObjectId], default: undefined },
    degerlendirilenIds: { type: [ObjectId], default: undefined },
    sonDegerlendirmeTarihi: Date,
    durum: { type: String, enum: ["bekliyor", "devam_ediyor", "tamamlandi", "atlandi"], default: "bekliyor" },
    baslamaTarihi: Date,
    tamamlanmaTarihi: Date,
    atlanmaTarihi: Date,
    tamamlayanKayitId: ObjectId,
    testHazirlamaToken: ObjectId,
    testHazirlamaBitisi: Date,
    kullanilamaz: { type: Boolean, default: false },
});

const planSchema = new mongoose.Schema({
    kullaniciId: { type: ObjectId, ref: "Kullanici", required: true, immutable: true },
    gun: { type: String, required: true, immutable: true },
    aktifGun: String,
    aktifDersGunu: String,
    dersId: { type: ObjectId, ref: "Ders", required: true, immutable: true },
    dersAdi: { type: String, required: true },
    konuId: { type: String, required: true, immutable: true },
    kapsam: { type: String, enum: ["ana"], immutable: true },
    dersRenk: String,
    dersSimge: String,
    konuAdi: { type: String, required: true },
    gerekce: { type: String, required: true },
    oncelik: { type: Number, min: 0, max: 100 },
    hakimiyet: { type: Number, min: 0, max: 100, default: null },
    hakimiyetOnDegerlendirme: Boolean,
    bitisHakimiyeti: { type: Number, min: 0, max: 100 },
    bitisHakimiyetOnDegerlendirme: Boolean,
    sinavTarihi: String,
    gorevler: { type: [gorevSchema], validate: v => v.length <= 4 },
}, { timestamps: true, optimisticConcurrency: true });

planSchema.index({ kullaniciId: 1, gun: -1, _id: -1 });
planSchema.index({ kullaniciId: 1, aktifGun: 1 }, { unique: true, partialFilterExpression: { aktifGun: { $type: "string" } } });
planSchema.index({ kullaniciId: 1, dersId: 1, aktifDersGunu: 1 }, {
    unique: true, partialFilterExpression: { aktifDersGunu: { $type: "string" } },
});
export default mongoose.model("GunlukPlan", planSchema);
