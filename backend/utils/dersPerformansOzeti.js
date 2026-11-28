import { hakimiyetDurumunuGetir } from "../services/konuHakimiyetService.js";

export const normalVeyaAdaptif = kaynak => kaynak == null || kaynak === "normal" || kaynak === "adaptif";
export const gecerliSoruToplami = (sonuc) => {
    const { dogruSayisi, yanlisSayisi, bosSayisi } = sonuc || {};
    return [dogruSayisi, yanlisSayisi, bosSayisi].every(sayi => Number.isSafeInteger(sayi) && sayi >= 0)
        ? dogruSayisi + yanlisSayisi + bosSayisi : 0;
};
export const genelHakimiyetOzetle = analiz => {
    const degerlendirilen = analiz.filter(konu => Number.isFinite(konu.yuzde));
    const yuzde = degerlendirilen.length
        ? degerlendirilen.reduce((toplam, konu) => toplam + konu.yuzde, 0) / degerlendirilen.length : null;
    return { yuzde, durum: hakimiyetDurumunuGetir(yuzde), degerlendirilen: degerlendirilen.length, toplam: analiz.length };
};
