export const DERS_ADI_CAKISMA_MESAJI = "Bu isimde bir dersiniz zaten mevcut.";
export const dersAdiAnahtariniOlustur = ad =>
    ad.normalize("NFC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("tr-TR").normalize("NFC");

export const dersBilgileriniDogrula = (girdi, mevcut = null) => {
    if ((!mevcut || girdi.dersAdi !== undefined) &&
        (typeof girdi.dersAdi !== "string" || !girdi.dersAdi.trim())) return "Ders adı zorunludur";
    if (girdi.aciklama !== undefined && (typeof girdi.aciklama !== "string" ||
        ((!mevcut || girdi.aciklama.trim() !== (mevcut.aciklama ?? "")) && girdi.aciklama.length > 50))) {
        return "Ders açıklaması en fazla 50 karakter olabilir.";
    }
    if (girdi.donem !== undefined && girdi.donem !== mevcut?.donem &&
        !["", "Güz Dönemi", "Bahar Dönemi"].includes(girdi.donem)) return "Geçersiz ders dönemi.";
    return null;
};
