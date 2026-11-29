export const TUM_KONULAR = "";
export const KONU_ESLESMESI_YOK = "eslesmesiz";

export function kartKonuSecenekleri(harita) {
    if (harita?.durum !== "hazir") return [];
    const secenekler = [];
    const ids = new Set();
    function ekle(konu, ust = "", altlar = []) {
        if (typeof konu.konuId !== "string" || !konu.konuId || ids.has(konu.konuId)) return;
        ids.add(konu.konuId);
        secenekler.push({ id: `konu:${konu.konuId}`, ad: konu.baslik, ust,
            konuIds: new Set([konu.konuId, ...altlar.map(alt => alt.konuId).filter(Boolean)]) });
    }
    for (const ana of harita.anaKonular ?? []) {
        ekle(ana, "", ana.altKonular ?? []);
        for (const alt of ana.altKonular ?? []) ekle(alt, ana.baslik);
    }
    return secenekler;
}

export function kartKonuFiltresiHazirla(konular, kartlar, eslesmelerHazir) {
    const eslesen = new Set(konular.map(({ id }) => id.slice(5)));
    const secenekler = [{ id: TUM_KONULAR, ad: "Tüm Konular" }, ...konular];
    if (eslesmelerHazir && kartlar.some(kart => !eslesen.has(kart.konuId))) {
        secenekler.push({ id: KONU_ESLESMESI_YOK, ad: "Konu Eşleşmesi Yok" });
    }
    return secenekler;
}

export function kartKonuyaUyuyor(kart, secim, konular) {
    if (!secim) return true;
    if (secim === KONU_ESLESMESI_YOK) return !konular.some(({ id }) => id === `konu:${kart.konuId}`);
    return konular.find(({ id }) => id === secim)?.konuIds.has(kart.konuId) ?? false;
}
