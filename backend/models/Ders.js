
import mongoose from "mongoose";

const dersSchema = new mongoose.Schema(
    {
        kullaniciId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Kullanici",
            required: true,
        },

        dersAdi: {
            type: String,
            required: [true, "Ders adı zorunludur"],
            trim: true,
        },
        dersAdiAnahtari: { type: String, select: false },

        aciklama: {
            type: String,
            trim: true,
            default: "",
        },

        donem: {
            type: String,
            trim: true,
            default: "",
        },

        dersKodu: {
            type: String,
            trim: true,
            default: "",
        },

        renk: {
            type: String,
            default: "indigo",
        },

        simge: {
            type: String,
            default: "desktop",
        },

        materyallerOnaylandi: {
            type: Boolean,
            default: false,
        },

        aktifMateryalIslemSayisi: {
            type: Number,
            default: 0,
            min: 0,
        },
        hazirlamaDurumu: { type: String, enum: ["bekliyor", "isleniyor", "hata", "tamamlandi"], default: "bekliyor" },
        hazirlamaAsamasi: { type: String, default: "metinler" },
        hazirlamaHatasi: { type: String, default: "" },
        hazirlamaHataKodu: { type: String, default: "" },
        hazirlamaTanilama: {
            type: new mongoose.Schema({
                orijinalHttpDurumu: Number, saglayiciHataKodu: String, kotaTuru: String,
                retryAfterMs: Number, agHataKodu: String, asama: String, model: String,
                deneme: Number, sureMs: Number,
            }, { _id: false }),
            default: null,
        },
        hazirlamaToken: { type: mongoose.Schema.Types.ObjectId, default: null, select: false },
        hazirlamaSonYenileme: { type: Date, default: null },
        sohbetSurumu: {
            type: Number,
            default: 0,
            min: 0,
        },
        kartUretimHedefKonuIds: { type: [String], default: [] },
        kartTamamlananKonuIds: { type: [String], default: [] },
        kartAtlananKonuIds: { type: [String], default: [] },
        kartKaynakSurumImzasi: { type: String, default: "" },
        kartHizliUretimSurumImzasi: { type: String, default: "" },
        kartHaritaSurumImzasi: { type: String, default: "" },
        kartKonuEslemeSurumImzasi: { type: String, default: "" },
        kartHaritaToplamGrupSayisi: { type: Number, default: 0 },
        kartHaritaIslenenGrupImzalari: { type: [String], default: [] },
        kartHaritaTamamlandi: { type: Boolean, default: false },
        kartHaritaZenginlestirmeTamamlandi: { type: Boolean, default: false },
        kartHaritaKapsamDenetimSurumu: { type: Number, default: 0 },
        kartHaritaEksikKapsamGruplari: {
            type: [{
                grupImzasi: { type: String, required: true },
                eksikKavramlar: {
                    type: [{
                        konuId: { type: String, required: true },
                        bilgi: { type: String, required: true },
                        kaynakKodlari: { type: [String], default: [] },
                        onem: { type: Number, required: true },
                    }],
                    default: [],
                },
            }],
            default: [],
        },
        kartHaritaKapsamTamamlananGrupImzalari: { type: [String], default: [] },
        // Yeni basit çalışma kartları: doğrudan ders kaynakları ile bağlantı.
        kartDersSurumImzasi: { type: String, default: "" },
        kartDersToplamGrupSayisi: { type: Number, default: 0 },
        kartDersIslenenGrupImzalari: { type: [String], default: [] },
        kartDersTamamlandi: { type: Boolean, default: false },
        // İstemciden bağımsız otomatik kart üretimi için kalıcı iş durumu.
        kartDersOtomatikAktif: { type: Boolean, default: false },
        kartDersSonrakiDeneme: { type: Date, default: null },
        kartDersDenemeSayisi: { type: Number, default: 0 },
        kartDersOtomatikHataKodu: { type: String, default: "" },
        kartUretimToken: { type: mongoose.Schema.Types.ObjectId, default: null },
        kartUretimSonYenileme: { type: Date, default: null },
        temizleniyor: {
            type: Boolean,
            default: false,
        },
        sinavYazimToken: { type: mongoose.Schema.Types.ObjectId, select: false },
        calismaPlaniYazimToken: { type: mongoose.Schema.Types.ObjectId, select: false },
        silmeNiyeti: {
            type: String,
            enum: ["kullanici"],
            default: null,
        },
        temizlikIslemToken: {
            type: mongoose.Schema.Types.ObjectId,
            default: null,
        },
        temizlikKilitSonYenilemeTarihi: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

dersSchema.index({
    materyallerOnaylandi: 1,
    updatedAt: 1
});

dersSchema.index({ kullaniciId: 1, dersAdiAnahtari: 1 }, {
    unique: true,
    partialFilterExpression: { dersAdiAnahtari: { $type: "string" } }
});

const Ders = mongoose.model("Ders", dersSchema);

export default Ders;
