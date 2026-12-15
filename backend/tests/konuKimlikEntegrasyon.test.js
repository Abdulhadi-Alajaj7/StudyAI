
import test, { mock } from "node:test";
import assert from "node:assert/strict";

const eskiHarita = {
    durum: "olusturuluyor",
    anaKonular: [
        {
            konuId: "top-123",
            baslik: "Diziler",
            altKonular: [
                {
                    konuId: "sub-123",
                    baslik: "Tek Boyutlu Diziler"
                }
            ]
        },
        {
            konuId: "top-456",
            baslik: "Ağaçlar",
            altKonular: []
        }
    ]
};

const materyal = {
    _id: "materyal-1",
    dosyaAdi: "ders.txt",
    aktifIslemeId: "isleme-1"
};

const kaydedilenler = [];
let birlesikSenaryo = null;
const birlesikCagrilar = [];

mock.module("../models/Materyal.js", {
    namedExports: {},
    defaultExport: {
        find() {
            return {
                select: async () => [materyal]
            };
        }
    }
});

mock.module("../models/MetinParcasi.js", {
    namedExports: {},
    defaultExport: {
        find() {
            const parcalar = [{ materyalId: "materyal-1", islemeId: "isleme-1",
                icerik: "Diziler ve ağaçlar hakkında ders.", parcaIndex: 0 }];
            if (!birlesikSenaryo) return { sort: async () => parcalar };
            return {
                select() { return this; }, sort() { return this; }, lean: async () => parcalar,
                then(resolve, reject) { return Promise.resolve(parcalar).then(resolve, reject); },
            };
        }
    }
});

mock.module("../models/Ders.js", {
    defaultExport: {
        async findOne() {
            return {
                _id: "ders-1",
                kullaniciId: "kullanici-1",
                materyallerOnaylandi: false,
                temizleniyor: false
            };
        }
    }
});

mock.module("../models/KonuHaritasi.js", {
    namedExports: {},
    defaultExport: {
        async findOne() {
            return birlesikSenaryo ? { ...eskiHarita, anaKonular: [] } : eskiHarita;
        },

        async updateOne() {
            return { matchedCount: 1 };
        },

        async findOneAndUpdate(filtre, guncelleme) {
            kaydedilenler.push({ filtre, guncelleme });
            return guncelleme.$set;
        }
    }
});

const geminiMock = {
        VARSAYILAN_GEMINI_MODELI: "test-model",
        yapilandirilmisGeminiCagrisi: async () => { throw new Error("Bu eski harita senaryosunda parça ataması çağrılmamalı"); },

        async geminiIleKonuHaritasiUret() {
            return [
                {
                    baslik: "DİZİLER!",
                    altKonular: [
                        {
                            baslik: "Tek Boyutlu Diziler!"
                        }
                    ]
                },
                {
                    baslik: "Ağaçlar",
                    altKonular: []
                },
                {
                    baslik: "Graf Teorisi",
                    altKonular: []
                }
            ];
        },

        async geminiIleKonulariBirlestir() {
            throw new Error(
                "Tek materyal testinde birleştirme çağrılmamalı."
            );
        }
};
mock.module("../services/geminiService.js", {
    namedExports: {
        ...geminiMock,
        ortakHaritaSinirlayicisi: {
            kontrolEt: () => assert.fail("Bu senaryoda Gemini parça sınıflandırması çağrılmamalı."),
            hataKaydet: () => {},
        },
        // Kaynaklı tam harita ve eski incremental akış aynı test senaryosunu kullanır.
        async geminiIleKaynakliKonuHaritasiUret(metin, dersBilgisi, model, secenekler) {
            if (!birlesikSenaryo) return geminiMock.geminiIleKonuHaritasiUret(metin, dersBilgisi, model);
            assert.match(metin, /\[PARCA P1\]/);
            const birlesik = secenekler?.kartlarlaBirlikte === true;
            birlesikCagrilar.push(birlesik);
            if (birlesik && birlesikSenaryo === "bozuk") {
                throw Object.assign(new Error("Sentetik bozuk JSON"), { kod: "GEMINI_GECERSIZ_JSON" });
            }
            const kartlar = birlesik && birlesikSenaryo === "dolu"
                ? [{ soru: "Dizi nedir?", cevap: "Bir veri yapısıdır.", konuId: "uydurma" }] : [];
            return [{ baslik: "Diziler", parcaKodlari: ["P1"], kartlar }];
        },
        geminiIleKaynakliKonulariBirlestir: (...args) => geminiMock.geminiIleKonulariBirlestir(...args),
    }
});

const { konuHaritasiUretVeKaydet } = await import("../services/konuHaritasiService.js");

for (const senaryo of ["dolu", "boş", "bozuk"]) {
    test(`birleşik Gemini yanıtı ${senaryo} iken harita ve kart adayları doğru işlenir`, async t => {
        birlesikSenaryo = senaryo;
        birlesikCagrilar.length = 0;
        t.after(() => { birlesikSenaryo = null; });
        const sonuc = await konuHaritasiUretVeKaydet({ _id: "ders-1", dersAdi: "Veri Yapıları" },
            "kullanici-1", "token-1", "test-model", {}, { kartlarlaBirlikte: true });
        assert.equal(sonuc.durum, "hazir");
        const konuId = sonuc.anaKonular[0].konuId;
        assert.match(konuId, /^top-/);
        assert.deepEqual(sonuc.parcaKonuAtamalari.map(atama => atama.konuIds), [[konuId]]);
        assert.equal(sonuc.parcaKonuAtamalari[0].parcaIndex, 0);
        assert.deepEqual(birlesikCagrilar, senaryo === "bozuk" ? [true, false] : [true]);
        if (senaryo === "dolu") assert.deepEqual(sonuc.deneyKartAdaylari,
            [{ soru: "Dizi nedir?", cevap: "Bir veri yapısıdır.", konuId }]);
        else assert.deepEqual(sonuc.deneyKartAdaylari ?? [], []);
        assert.doesNotMatch(JSON.stringify(sonuc), /deneyKartAdaylari|Dizi nedir/);
    });
}

test("Konu haritası eski ID'leri korur ve yeni ID üretir", async () => {
    const ders = {
        _id: "ders-1",
        dersAdi: "Veri Yapıları",
        aciklama: "",
        donem: "Güz"
    };

    kaydedilenler.length = 0;
    const sonuc = await konuHaritasiUretVeKaydet(
        ders,
        "kullanici-1",
        "token-1"
    );

    assert.equal(sonuc.durum, "hazir");

    const konular = sonuc.anaKonular;

    assert.equal(konular.length, 3);

    assert.equal(
        konular[0].konuId,
        "top-123",
        "Diziler eski ID'sini korumalı"
    );

    assert.equal(
        konular[0].altKonular[0].konuId,
        "sub-123",
        "Alt konu eski ID'sini korumalı"
    );

    assert.equal(
        konular[1].konuId,
        "top-456",
        "Ağaçlar eski ID'sini korumalı"
    );

    assert.ok(
        konular[2].konuId.startsWith("top-"),
        "Yeni konu yeni bir ID almalı"
    );

    const tumKimlikler = konular.flatMap(konu => [
        konu.konuId,
        ...konu.altKonular.map(alt => alt.konuId)
    ]);

    assert.equal(
        new Set(tumKimlikler).size,
        tumKimlikler.length,
        "Konu ID'leri benzersiz olmalı"
    );

    assert.equal(
        kaydedilenler.length,
        1,
        "Harita bir kez kaydedilmeli"
    );
});
