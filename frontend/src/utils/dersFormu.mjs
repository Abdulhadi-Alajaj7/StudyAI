export const DERS_ACIKLAMA_SINIRI = 50;
export const DERS_DONEMLERI = ["Güz Dönemi", "Bahar Dönemi"];
export const dersDoneminiGoster = donem => (donem || "").trim().replace(/^\d{4}\s*[-–]\s*\d{4}\s+(?=(?:Güz|Bahar) Dönemi$)/u, "");
export const dersAdiCakismaMesaji = hata => hata.response?.status === 409 && hata.response.data?.kod === "DERS_ADI_CAKISMASI"
    ? hata.response.data.hata : "";
