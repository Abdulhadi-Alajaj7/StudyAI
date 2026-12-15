import mongoose from "mongoose";
import assert from "node:assert/strict";

const q = (value) => ({
    sort() { return this; }, select() { return this; }, limit() { return this; },
    lean() { return Promise.resolve(typeof value === "function" ? value() : value); },
});
export const kartUretimOrtami = ({ uret, kayitli = [], buyuk = false } = {}) => {
    const kullaniciId = new mongoose.Types.ObjectId(), dersId = new mongoose.Types.ObjectId();
    const materyalId = new mongoose.Types.ObjectId(), islemeId = new mongoose.Types.ObjectId();
    const ders = { _id: dersId, kullaniciId, dersAdi: "Uygulamalı Veri Bilimi", aciklama: "Ders açıklaması",
        materyallerOnaylandi: true, kartUretimToken: null, kartDersSurumImzasi: "",
        kartDersIslenenGrupImzalari: [], kartDersTamamlandi: false };
    const materyaller = [{ _id: materyalId, aktifIslemeId: islemeId, dosyaAdi: "Hafta.pdf" }];
    const parcalar = [0, 1].map((i) => ({
        materyalId, islemeId, parcaIndex: i,
        icerik: ("Dersin " + i + ". kavramı. ").repeat(buyuk ? 2800 : 100),
    }));
    const harita = { parcaAtamaSurumu: 1,
        anaKonular: [{ konuId: "top-1", baslik: "Ana", altKonular: [
            { konuId: "sub-1", baslik: "Veri" }, { konuId: "sub-2", baslik: "Model" },
        ] }],
        parcaKonuAtamalari: parcalar.map((p, i) => ({ ...p, konuIds: ["sub-" + (i + 1)] })),
    };
    const kartlar = [...kayitli], cagrilar = [], sorgular = [];
    let yazmaSayisi = 0, kartOkumaSayisi = 0, guncellemeSayisi = 0;
    const deps = {
        DersModel: {
            findOne(f) {
                if (f.kartDersOtomatikAktif === true && !ders.kartDersOtomatikAktif) return q(null);
                if (f.kartUretimToken != null && String(f.kartUretimToken) !== String(ders.kartUretimToken)) return q(null);
                return q(ders);
            },
            find() { return q(ders.kartDersOtomatikAktif ? [ders] : []); },
            async findOneAndUpdate(_f, g) {
                if (ders.kartUretimToken != null) return null;
                Object.assign(ders, g.$set || {});
                return ders;
            },
            async updateOne(f, g) {
                if (Object.hasOwn(f, "kartUretimToken") && String(f.kartUretimToken) !== String(ders.kartUretimToken)) return { matchedCount: 0 };
                guncellemeSayisi++;
                Object.assign(ders, g.$set || {});
                for (const [key, value] of Object.entries(g.$inc || {})) ders[key] = (ders[key] || 0) + value;
                for (const [key, value] of Object.entries(g.$addToSet || {}))
                    ders[key] = [...new Set([...(ders[key] || []), value])];
                return { matchedCount: 1 };
            },
        },
        MateryalModel: { find(f) { sorgular.push(f); return q(materyaller); } },
        ParcaModel: { find(f) { sorgular.push(f); return q(parcalar); } },
        KonuHaritasiModel: { findOne(f) { sorgular.push(f); return q(harita); } },
        KartModel: {
            find() { kartOkumaSayisi++; return q(() => [...kartlar]); },
            async exists() { return kartlar[0] || null; },
            findOne(f) { return q(kartlar.find(k => String(k._id) === String(f._id))); },
            async bulkWrite(ops) {
                yazmaSayisi++;
                let upsertedCount = 0;
                for (const op of ops) {
                    assert.deepEqual(Object.keys(op.updateOne.update), ["$setOnInsert"]);
                    const k = op.updateOne.update.$setOnInsert;
                    if (!kartlar.some((old) => old.soruKimligi === k.soruKimligi && old.konuId === k.konuId)) {
                        kartlar.push({ _id: new mongoose.Types.ObjectId(), ...k });
                        upsertedCount++;
                    }
                }
                return { upsertedCount };
            },
            findOneAndUpdate(f, g) {
                const kart = kartlar.find((k) => String(k._id) === String(f._id));
                if (kart) {
                    Object.assign(kart, g.$set);
                    if (g.$inc?.__v) kart.__v = (kart.__v ?? 0) + g.$inc.__v;
                }
                return q(kart);
            },
        },
        async uret(args) {
            cagrilar.push(args);
            return uret ? uret(args) : { kartlar: args.grup.kaynaklar.map((k) => ({
                soru: "Kaynak " + k.kod + " nedir?", cevap: "Metinde açıklanan gerçek bilgi.",
                konuId: k.konuIds[0],
            })) };
        },
    };
    return { args: { kullaniciId, dersId }, deps, ders, kartlar, parcalar, harita, sorgular,
        cagrilar, getYazmaSayisi: () => yazmaSayisi, getKartOkuma: () => kartOkumaSayisi,
        getUpdates: () => guncellemeSayisi };
};
