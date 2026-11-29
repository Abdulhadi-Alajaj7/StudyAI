const istanbul = new Intl.DateTimeFormat("en", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
const gunMs = 86_400_000;

export function planGunu(simdi = new Date()) {
    const { year, month, day } = Object.fromEntries(istanbul.formatToParts(simdi).map(({ type, value }) => [type, value]));
    return `${year}-${month}-${day}`;
}

export function enYakinSinavlariBul(sinavlar, bugun) {
    const yakinSinavlar = new Map();
    for (const sinav of sinavlar) {
        if (sinav.tarih < bugun) continue;
        const dersId = String(sinav.dersId);
        const onceki = yakinSinavlar.get(dersId);
        if (!onceki || sinav.tarih < onceki.tarih) {
            const kalanGun = (Date.parse(`${sinav.tarih}T00:00:00Z`) - Date.parse(`${bugun}T00:00:00Z`)) / gunMs;
            yakinSinavlar.set(dersId, { tarih: sinav.tarih, kalanGun });
        }
    }
    return yakinSinavlar;
}

const sinavEsikleri = [[1, 30], [3, 25], [7, 20], [14, 10], [30, 5]];
const kimlikSirasi = (a, b) => a === b ? 0 : a < b ? -1 : 1;

export function oncelikliKonulariSirala(haritalar, hakimiyetler, sinavlar) {
    return haritalar.flatMap(harita => {
        const dersId = String(harita.dersId);
        const analiz = new Map((hakimiyetler.get(dersId) ?? []).map(konu => [konu.konuId, konu]));
        const sinav = sinavlar.get(dersId);
        return harita.anaKonular.flatMap(ana => ana.altKonular).map(konu => {
            const sonuc = analiz.get(konu.konuId);
            const hakimiyet = sonuc?.yuzde ?? null;
            const cevaplar = (sonuc?.dogruSayisi ?? 0) + (sonuc?.yanlisSayisi ?? 0);
            const yanlisOrani = cevaplar > 0 ? sonuc.yanlisSayisi / cevaplar : null;
            const sinavPuani = sinavEsikleri.find(([gun]) => sinav?.kalanGun <= gun)?.[1] ?? 0;
            const oncelik = (hakimiyet === null ? 25 : (100 - hakimiyet) * 0.5 + (yanlisOrani ?? 0) * 20) + sinavPuani;
            const nedenler = [hakimiyet === null ? "bu konuda seviyeni belirlemeye ihtiyaç var" :
                hakimiyet < 50 ? "bu konudaki hâkimiyetin düşük" : "bu konudaki cevapların tekrar ihtiyacı gösteriyor"];
            if (hakimiyet !== null && hakimiyet >= 50 && !yanlisOrani) nedenler[0] = "bu konu mevcut çalışma adayların arasında öncelikli";
            if (sinavPuani) nedenler.push("dersin sınavı yaklaşıyor");
            return { dersId, konuId: konu.konuId, konuAdi: konu.baslik, hakimiyet, yanlisOrani, sinav, oncelik,
                gerekce: `Bu konu önerildi çünkü ${nedenler.join(" ve ")}.` };
        });
    }).sort((a, b) => b.oncelik - a.oncelik ||
        (a.sinav?.kalanGun ?? Infinity) - (b.sinav?.kalanGun ?? Infinity) ||
        (a.hakimiyet ?? Infinity) - (b.hakimiyet ?? Infinity) ||
        (b.yanlisOrani ?? -1) - (a.yanlisOrani ?? -1) ||
        kimlikSirasi(a.dersId, b.dersId) || kimlikSirasi(a.konuId, b.konuId));
}
