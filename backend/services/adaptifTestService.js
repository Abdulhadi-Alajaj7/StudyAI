import Ders from "../models/Ders.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import { konuHakimiyetiniGetir } from "./konuHakimiyetService.js";
import { TestSistemiHatasi, testOlustur } from "./testService.js";

const kurallar = {
    yeterli_veri_yok: { zorluk: "orta", soruSayisi: 5, tanilayici: true },
    zayif: { zorluk: "kolay", soruSayisi: 10, tanilayici: false },
    gelistirilmeli: { zorluk: "orta", soruSayisi: 10, tanilayici: false },
    iyi: { zorluk: "zor", soruSayisi: 10, tanilayici: false },
};

export const planTestSoruSayisi = 20;

export const planTestSoruSayisiniHesapla = (altKonuSayisi) => Math.min(altKonuSayisi * 5, planTestSoruSayisi);

export function planTestDagiliminiOlustur(altKonular, analiz) {
    const toplamSoru = planTestSoruSayisiniHesapla(altKonular.length);
    const sonuclar = new Map(analiz.map(konu => [konu.konuId, konu]));
    const adaylar = altKonular.map(konu => ({ konuId: konu.konuId, sonuc: sonuclar.get(konu.konuId) }));
    adaylar.sort((a, b) => (a.sonuc?.gosterimYuzdesi ?? -1) - (b.sonuc?.gosterimYuzdesi ?? -1));
    const secilenler = adaylar.slice(0, toplamSoru);
    return secilenler.map(({ konuId, sonuc }, sira) => ({
        konuId,
        adet: Math.floor(toplamSoru / secilenler.length) + Number(sira < toplamSoru % secilenler.length),
        zorluk: kurallar[sonuc?.durum ?? "yeterli_veri_yok"].zorluk,
    }));
}

const adaptifAltKonular = (harita) => (harita?.anaKonular || []).flatMap(ana => ana.altKonular || [])
    .filter(({ konuId }) => typeof konuId === "string" && konuId.length > 0 &&
        konuId.length <= 200 && konuId === konuId.trim());

export const adaptifTestOnerisiniGetir = async ({ dersId, kullaniciId, konuId }) => {
    if (!await Ders.exists({ _id: dersId, kullaniciId, temizleniyor: { $ne: true } })) {
        throw new TestSistemiHatasi("Ders bulunamadı veya bu ders için yetkiniz yok.", {
            status: 404, kod: "DERS_BULUNAMADI"
        });
    }
    const harita = await KonuHaritasi.findOne({ dersId, kullaniciId, durum: "hazir" })
        .select("anaKonular.altKonular.konuId anaKonular.altKonular.baslik").lean();
    const altKonular = adaptifAltKonular(harita).filter(konu => !konuId || konu.konuId === konuId);
    if (!altKonular.length) return null;

    const analiz = await konuHakimiyetiniGetir(dersId, kullaniciId);
    return altKonulardanOneriGetir(altKonular, analiz);
};

export const analizdenAdaptifTestOnerisiGetir = (harita, analiz) => (
    harita?.durum === "hazir" ? altKonulardanOneriGetir(adaptifAltKonular(harita), analiz) : null
);

const altKonulardanOneriGetir = (altKonular, analiz) => {
    const hakimiyetler = new Map(analiz.map(konu => [konu.konuId, konu]));
    const adaylar = altKonular.map(({ konuId, baslik }) => {
        const hakimiyet = hakimiyetler.get(konuId);
        return hakimiyet && { konuId, konuBasligi: baslik, hakimiyet };
    }).filter(Boolean);
    // Kararlı sıralama, eşitlikte konu haritasının görüntülenme sırasını korur.
    adaylar.sort((a, b) => (a.hakimiyet.yuzde ?? -1) - (b.hakimiyet.yuzde ?? -1) ||
        a.hakimiyet.soruSayisi - b.hakimiyet.soruSayisi);
    const secilen = adaylar[0];
    return secilen ? { ...secilen, ...kurallar[secilen.hakimiyet.durum] } : null;
};

export const adaptifTestOlustur = async ({ dersId, kullaniciId, konuId: hedefKonuId, planGorevId, planTestiniKaydet }) => {
    const oneri = await adaptifTestOnerisiniGetir({ dersId, kullaniciId, konuId: hedefKonuId });
    if (!oneri) {
        throw new TestSistemiHatasi("Adaptif test için hazır konu haritasında uygun bir alt konu bulunamadı.", {
            status: 422, kod: "ADAPTIF_TEST_KONU_YOK"
        });
    }
    const { konuId, zorluk, soruSayisi } = oneri;
    return testOlustur({ dersId, kullaniciId, kapsamTuru: "konu", konuId, zorluk, soruSayisi, kaynak: "adaptif",
        ...(planGorevId ? { planGorevId, planTestiniKaydet } : {}) });
};
