const istanbul = new Intl.DateTimeFormat("en", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
const gunMs = 86_400_000;

export function planGunu(simdi = new Date()) {
    const { year, month, day } = Object.fromEntries(istanbul.formatToParts(simdi).map(({ type, value }) => [type, value]));
    return `${year}-${month}-${day}`;
}

export const kalanSinavGunu = (tarih, bugun) => (Date.parse(`${tarih}T00:00:00Z`) - Date.parse(`${bugun}T00:00:00Z`)) / gunMs;

export function enYakinSinavlariBul(sinavlar, bugun) {
    const yakinSinavlar = new Map();
    for (const sinav of sinavlar) {
        if (sinav.tarih < bugun) continue;
        const dersId = String(sinav.dersId);
        const onceki = yakinSinavlar.get(dersId);
        if (!onceki || sinav.tarih < onceki.tarih) {
            const kalanGun = kalanSinavGunu(sinav.tarih, bugun);
            yakinSinavlar.set(dersId, { tarih: sinav.tarih, kalanGun });
        }
    }
    return yakinSinavlar;
}

export function planDersleriniSirala(dersler) {
    return [...dersler].sort((a, b) => {
        return Number(Boolean(b.sinav)) - Number(Boolean(a.sinav)) ||
            (a.sinav && b.sinav ? a.sinav.tarih.localeCompare(b.sinav.tarih) : 0) ||
            (a.hakimiyet.gosterimYuzdesi ?? -1) - (b.hakimiyet.gosterimYuzdesi ?? -1);
    });
}

export function planAnaKonusunuSec(anaKonular) {
    return anaKonular.reduce((hedef, konu) => !hedef ||
        (konu.gosterimYuzdesi ?? -1) < (hedef.gosterimYuzdesi ?? -1) ? konu : hedef, null);
}
