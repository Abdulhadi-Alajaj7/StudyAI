const TANILAMA_ETIKETI = "[TEST_OLUSTURMA_TANILAMA]";

const dogruDegerler = new Set(["1", "true", "yes", "on", "acik"]);
const yanlisDegerler = new Set(["0", "false", "no", "off", "kapali"]);

const guvenliMetin = (deger, azamiUzunluk = 120) => {
    if (typeof deger !== "string" || !deger.trim()) return null;
    return deger.trim().slice(0, azamiUzunluk);
};

const guvenliSayi = (deger) => Number.isFinite(deger) ? deger : null;
const guvenliBoolean = (deger) => typeof deger === "boolean" ? deger : null;
const guvenliTanimlayici = (deger) => (
    typeof deger === "string" && /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(deger)
        ? deger
        : null
);
const guvenliHataKaynagi = (deger) => [
    "saglayici_http",
    "ag",
    "uygulama_timeout",
    "yanit_isleme",
    "bilinmiyor",
    "yerel_sinir",
].includes(deger) ? deger : null;

const KONU_KAYNAGI_NEDENLERI = new Set(["KAYNAK_BOS", "GECERSIZ_REFERANS", "KONU_ESLESMESI_YOK"]);
const DOGRULAMA_ASAMALARI = new Set(["geminiService", "testService"]);

const guvenliKaynakReferansListesi = (liste, { koruBosluk = false, sinir = 100 } = {}) => {
    if (!Array.isArray(liste)) return null;
    return liste.slice(0, sinir).map((deger) => {
        if (typeof deger === "string") {
            const ham = koruBosluk ? deger : deger.trim();
            return ham.length > 32 ? `${ham.slice(0, 32)}...` : ham;
        }
        if (typeof deger === "number" || typeof deger === "boolean") return String(deger);
        return `<${deger === null ? "null" : typeof deger}>`;
    });
};

const guvenliKonuKaynagiTanilamasi = (veri) => {
    if (!veri || typeof veri !== "object") return null;
    return {
        dogrulamaAsamasi: DOGRULAMA_ASAMALARI.has(veri.dogrulamaAsamasi) ? veri.dogrulamaAsamasi : null,
        soruSiraNo: Number.isInteger(veri.soruSiraNo) && veri.soruSiraNo >= 1 ? veri.soruSiraNo : null,
        konuId: guvenliMetin(veri.konuId, 120) ?? "",
        gonderilenReferanslar: guvenliKaynakReferansListesi(veri.gonderilenReferanslar, { koruBosluk: true, sinir: 30 }),
        normalizeEdilmisReferanslar: guvenliKaynakReferansListesi(veri.normalizeEdilmisReferanslar, { sinir: 30 }),
        gecerliKaynakAnahtarlari: guvenliKaynakReferansListesi(veri.gecerliKaynakAnahtarlari, { sinir: 100 }),
        eslesenKaynakAnahtarlari: guvenliKaynakReferansListesi(veri.eslesenKaynakAnahtarlari, { sinir: 100 }),
        konuEslesmeleriZorunlu: guvenliBoolean(veri.konuEslesmeleriZorunlu),
        neden: KONU_KAYNAGI_NEDENLERI.has(veri.neden) ? veri.neden : null,
    };
};

export const testTanilamaEtkinMi = (ortam = process.env) => {
    const ayar = String(ortam.TEST_TANILAMA_LOGU || "").trim().toLowerCase();
    if (dogruDegerler.has(ayar)) return true;
    if (yanlisDegerler.has(ayar)) return false;
    return ortam.NODE_ENV === "development";
};

export const testTanilamaKaydiOlustur = (girdi = {}, simdi = () => new Date()) => ({
    olay: "test_olusturma_hatasi",
    zaman: simdi().toISOString(),
    korelasyonId: guvenliMetin(girdi.korelasyonId, 64),
    kapsamTuru: guvenliMetin(girdi.kapsamTuru, 30),
    istenenSoruSayisi: guvenliSayi(girdi.istenenSoruSayisi),
    istenenZorluk: guvenliMetin(girdi.istenenZorluk, 30),
    model: guvenliMetin(girdi.model, 120),
    kaynakMateryalSayisi: guvenliSayi(girdi.kaynakMateryalSayisi),
    kaynakMetinParcasiSayisi: guvenliSayi(girdi.kaynakMetinParcasiSayisi),
    konuSayisi: guvenliSayi(girdi.konuSayisi),
    toplamKaynakKarakterSayisi: guvenliSayi(girdi.toplamKaynakKarakterSayisi),
    geminiYanitiBos: guvenliBoolean(girdi.geminiYanitiBos),
    jsonAyristirmaSonucu: guvenliMetin(girdi.jsonAyristirmaSonucu, 30) || "bilinmiyor",
    uretilenSoruSayisi: guvenliSayi(girdi.uretilenSoruSayisi),
    finishReason: guvenliMetin(girdi.finishReason, 80),
    tokenKullanimi: {
        girdi: guvenliSayi(girdi.tokenKullanimi?.girdi),
        cikti: guvenliSayi(girdi.tokenKullanimi?.cikti),
        toplam: guvenliSayi(girdi.tokenKullanimi?.toplam),
    },
    asama: guvenliMetin(girdi.asama, 80),
    httpDurumu: guvenliSayi(girdi.httpDurumu),
    uygulamaHataKodu: guvenliMetin(girdi.uygulamaHataKodu, 100),
    orijinalSdkHataSinifi: guvenliTanimlayici(girdi.orijinalSdkHataSinifi),
    orijinalHttpDurumu: guvenliSayi(girdi.orijinalHttpDurumu),
    saglayiciHataKodu: guvenliTanimlayici(girdi.saglayiciHataKodu),
    agHataKodu: guvenliTanimlayici(girdi.agHataKodu),
    hataKaynagi: guvenliHataKaynagi(girdi.hataKaynagi),
    retryUygunMu: guvenliBoolean(girdi.retryUygunMu),
    retryEdildiMi: guvenliBoolean(girdi.retryEdildiMi),
    gercekDenemeSayisi: guvenliSayi(girdi.gercekDenemeSayisi),
    maksimumDenemeSayisi: guvenliSayi(girdi.maksimumDenemeSayisi),
    kotaTuru: ["gunluk", "rpm", "tpm", "bilinmiyor"].includes(girdi.kotaTuru) ? girdi.kotaTuru : null,
    retryAfterMs: guvenliSayi(girdi.retryAfterMs),
    toplamIslemSureMs: guvenliSayi(girdi.toplamIslemSureMs),
    istekMaxOutputTokens: guvenliSayi(girdi.istekMaxOutputTokens),
    istekTimeoutMs: guvenliSayi(girdi.istekTimeoutMs),
    apiCagriSayisi: guvenliSayi(girdi.apiCagriSayisi),
    reddedilenSoruSayisi: guvenliSayi(girdi.reddedilenSoruSayisi),
    sdkCagriAsamasi: girdi.sdkCagriAsamasi === "models.generateContent" ? girdi.sdkCagriAsamasi : null,
    dogrulamaAltKodu: guvenliMetin(girdi.dogrulamaAltKodu, 100),
    kaynakHazirlamaAltKodu: [
        "HAZIR_MATERYAL_YOK", "AKTIF_METIN_PARCASI_YOK", "ALT_KONU_KAYNAK_ESLESMESI_YOK", "KULLANILABILIR_KAYNAK_YOK",
    ].includes(girdi.kaynakHazirlamaAltKodu) ? girdi.kaynakHazirlamaAltKodu : null,
    konuKaynagiTanilama: guvenliKonuKaynagiTanilamasi(girdi.konuKaynagiTanilama),
});

export const testTanilamaKaydiYaz = (
    girdi,
    {
        logger = console.error,
        etkin = testTanilamaEtkinMi(),
        simdi,
    } = {}
) => {
    if (!etkin) return false;
    const kayit = testTanilamaKaydiOlustur(girdi, simdi);
    logger(`${TANILAMA_ETIKETI} ${JSON.stringify(kayit)}`);
    return true;
};

export { TANILAMA_ETIKETI };
