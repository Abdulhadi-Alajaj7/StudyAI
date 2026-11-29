import mongoose from "mongoose";

export const SINAV_TURLERI = ["vize", "final", "butunleme", "quiz"];
export const HATIRLATMA_GUNLERI = [0, 1, 3, 7];
export const SINAV_NOT_SINIRI = 1000;

export const sinavTarihiGecerliMi = (tarih) => {
    if (typeof tarih !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(tarih)) return false;
    const zaman = new Date(`${tarih}T00:00:00Z`);
    return Number.isFinite(zaman.getTime()) && zaman.toISOString().slice(0, 10) === tarih;
};

export const sinavSaatiGecerliMi = (saat) =>
    typeof saat === "string" && (saat === "" || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(saat));

export function sinavVerisiniDogrula(girdi = {}) {
    const {
        dersId, tur, tarih, saat = "", notlar = "",
        hatirlaticiAktif = false, hatirlaticiGun = hatirlaticiAktif ? 1 : null,
    } = girdi ?? {};
    const alanHatalari = {};

    if (typeof dersId !== "string" || !mongoose.isObjectIdOrHexString(dersId)) alanHatalari.dersId = "Geçerli bir ders seç.";
    if (!SINAV_TURLERI.includes(tur)) alanHatalari.tur = "Geçerli bir sınav türü seç.";
    if (!sinavTarihiGecerliMi(tarih)) alanHatalari.tarih = "Geçerli bir sınav tarihi gir.";
    if (!sinavSaatiGecerliMi(saat)) alanHatalari.saat = "Saati 24 saatlik biçimde gir (örn. 09:00).";
    if (typeof notlar !== "string" || notlar.length > SINAV_NOT_SINIRI) alanHatalari.notlar = `Sınav notları en fazla ${SINAV_NOT_SINIRI} karakter olabilir.`;
    if (typeof hatirlaticiAktif !== "boolean" || (hatirlaticiAktif && !HATIRLATMA_GUNLERI.includes(hatirlaticiGun))) {
        alanHatalari.hatirlaticiGun = "Geçerli bir hatırlatma tercihi seç.";
    }

    if (Object.keys(alanHatalari).length) return { alanHatalari };
    return { veri: { dersId, tur, tarih, saat, notlar: notlar.trim(), hatirlaticiAktif, hatirlaticiGun: hatirlaticiAktif ? hatirlaticiGun : null } };
}
