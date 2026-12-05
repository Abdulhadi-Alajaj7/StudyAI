const SECENEKLER = ["A", "B", "C", "D"];
const ZORLUKLAR = ["kolay", "orta", "zor"];

export class TestDogrulamaHatasi extends Error {
    constructor(altKod, mesaj = "Yapay zekâ geçerli test biçiminde yanıt vermedi. Lütfen yeniden deneyin.", ekTanilama = null) {
        super(mesaj);
        this.name = "TestDogrulamaHatasi";
        this.status = 422;
        this.kod = "TEST_HEDEFI_KARSILANAMADI";
        this.tanilama = {
            asama: "TEST_DOGRULAMA",
            dogrulamaAltKodu: altKod,
            ...(ekTanilama || {}),
        };
    }
}

export const kaynakKonuKimlikleriniGetir = (kaynak) => [...new Set(
    (Array.isArray(kaynak?.konuIds) ? kaynak.konuIds : [kaynak?.konuId]).filter(Boolean).map(String)
)];

export const testDagilimKurallariniOlustur = ({ soruSayisi, konuDagilimi = [], zorlukDagilimi = {} }) => {
    if (!Number.isInteger(soruSayisi) || soruSayisi < 1 || soruSayisi > 20) {
        throw new TestDogrulamaHatasi("SORU_SAYISI", "Soru sayısı 1 ile 20 arasında bir tam sayı olmalıdır.");
    }
    const konuIds = [...new Set(konuDagilimi.map((konu) => konu.konuId))];
    if (konuIds.length > soruSayisi) {
        const hata = new TestDogrulamaHatasi("KONU_KAPSAMI", `Bu kapsamda ${konuIds.length} konu var. Her konu için en az bir soru gerektiğinden en az ${konuIds.length} soru seçin.`);
        hata.kod = "ALT_KONU_SORU_SAYISI_YETERSIZ";
        throw hata;
    }
    if (Object.entries(zorlukDagilimi).some(([zorluk, adet]) => !ZORLUKLAR.includes(zorluk) || !Number.isInteger(adet) || adet < 0) ||
        Object.values(zorlukDagilimi).reduce((a, b) => a + b, 0) !== soruSayisi) {
        throw new TestDogrulamaHatasi("ZORLUK_DAGILIMI");
    }
    const esit = konuIds.length > 0 && soruSayisi % konuIds.length === 0;
    return { soruSayisi, konuIds, esit, konuAdedi: esit ? soruSayisi / konuIds.length : 1, zorlukDagilimi };
};

// Yalnızca uygulamanın okuyabileceği veri biçimi. Akademik kalite, tekrar,
 // alıntı, konu ve zorluk dağılımı Gemini'nin prompt talimatlarıdır.
const metin = (deger, sinir, kod = "EKSIK_ALAN") => {
    if (typeof deger !== "string" || !deger.trim() || deger.trim().length > sinir) {
        throw new TestDogrulamaHatasi(kod);
    }
    return deger.trim();
};

const kaynakReferansiniNormalizeEt = (ref) => (
    typeof ref === "string" ? ref.trim().toUpperCase() : ""
);

export const testSorulariniDogrula = (veri, {
    soruSayisi, kaynaklar = [], izinliKonuIds = [], kesinKonuDagilimi, konuEslesmeleriZorunlu = true,
    dogrulamaAsamasi = null,
}) => {
    if (!Array.isArray(veri?.sorular) || veri.sorular.length !== soruSayisi) {
        throw new TestDogrulamaHatasi("SORU_SAYISI", `Yapay zekâ istenen ${soruSayisi} soruyu döndürmedi. Lütfen yeniden deneyin.`);
    }
    const kaynakHaritasi = new Map(
        kaynaklar
            .map((k) => [kaynakReferansiniNormalizeEt(k?.anahtar), k])
            .filter(([anahtar]) => Boolean(anahtar))
    );
    const gecerliKaynakAnahtarlari = [...kaynakHaritasi.keys()];
    const konular = new Map(izinliKonuIds.map((k) => [k.konuId, k]));
    const kotalar = new Map(kesinKonuDagilimi?.map(kota => [kota.konuId, { ...kota }]));
    const soruMetinleri = new Set();
    const sorular = veri.sorular.map((ham, index) => {
        const dogruCevap = metin(ham?.dogruCevap, 1, "DOGRU_CEVAP").toUpperCase();
        if (!SECENEKLER.includes(dogruCevap)) throw new TestDogrulamaHatasi("DOGRU_CEVAP");
        if (!Array.isArray(ham.secenekler) || ham.secenekler.length !== 4) throw new TestDogrulamaHatasi("SECENEK_FORMATI");
        const secenekler = ham.secenekler.map((s) => ({
            anahtar: metin(s?.anahtar, 1, "SECENEK_FORMATI").toUpperCase(),
            metin: metin(s?.metin, 2000, "SECENEK_FORMATI"),
        }));
        if (!SECENEKLER.every((a) => secenekler.some((s) => s.anahtar === a))) throw new TestDogrulamaHatasi("SECENEK_FORMATI");
        secenekler.sort((a, b) => a.anahtar.localeCompare(b.anahtar));
        if (!ZORLUKLAR.includes(ham.zorluk)) throw new TestDogrulamaHatasi("ZORLUK_FORMATI");
        const konu = konular.get(typeof ham.konuId === "string" ? ham.konuId.trim() : "");
        const hamReferanslar = Array.isArray(ham.kaynakReferanslari) ? ham.kaynakReferanslari : [];
        const normalizeEdilmisReferanslar = [...new Set(hamReferanslar.map(kaynakReferansiniNormalizeEt))];
        const referanslar = normalizeEdilmisReferanslar.filter((ref) => ref && kaynakHaritasi.has(ref));
        const soruMetni = metin(ham.metin, 4000);
        if (kesinKonuDagilimi) {
            const kota = kotalar.get(konu?.konuId);
            if (!kota || kota.zorluk !== ham.zorluk || kota.adet < 1) throw new TestDogrulamaHatasi("KESIN_KONU_ZORLUK_KOTASI");
            if (!referanslar.length || referanslar.length !== normalizeEdilmisReferanslar.length) {
                const eslesenKaynakAnahtarlari = gecerliKaynakAnahtarlari.filter((anahtar) =>
                    kaynakKonuKimlikleriniGetir(kaynakHaritasi.get(anahtar)).includes(konu.konuId));
                const neden = !hamReferanslar.length ? "KAYNAK_BOS" : "GECERSIZ_REFERANS";
                throw new TestDogrulamaHatasi("KONU_KAYNAGI", undefined, {
                    konuKaynagiTanilama: {
                        dogrulamaAsamasi,
                        soruSiraNo: index + 1,
                        konuId: konu.konuId,
                        gonderilenReferanslar: hamReferanslar,
                        normalizeEdilmisReferanslar,
                        gecerliKaynakAnahtarlari,
                        eslesenKaynakAnahtarlari,
                        konuEslesmeleriZorunlu: Boolean(konuEslesmeleriZorunlu),
                        neden,
                    },
                });
            }
            const anahtar = soruMetni.replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
            if (soruMetinleri.has(anahtar)) throw new TestDogrulamaHatasi("TEKRAR_EDEN_SORU");
            soruMetinleri.add(anahtar);
            kota.adet--;
        }
        const materyaller = new Map();
        for (const ref of referanslar) {
            const k = kaynakHaritasi.get(ref);
            const id = String(k.materyalId);
            if (!materyaller.has(id)) materyaller.set(id, {
                materyalId: k.materyalId, dosyaAdi: k.dosyaAdi || "Materyal", parcaIndeksleri: [],
            });
            materyaller.get(id).parcaIndeksleri.push(k.parcaIndex);
        }
        return {
            metin: soruMetni, aciklama: metin(ham.aciklama, 6000),
            secenekler, dogruCevap, zorluk: ham.zorluk,
            konuId: konu?.konuId || "", konuBasligi: konu?.baslik || "",
            kaynakReferanslari: referanslar,
            kaynaklar: [...materyaller.values()].map((k) => ({ ...k, parcaIndeksleri: [...new Set(k.parcaIndeksleri)] })),
            ogrenciCevabi: null, isaretli: false,
        };
    });
    if ([...kotalar.values()].some(kota => kota.adet !== 0)) throw new TestDogrulamaHatasi("KESIN_KONU_ZORLUK_KOTASI");
    return sorular;
};
