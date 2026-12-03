import { dersDetayYolu, gecerliDersKimligiMi } from "./dersDetayYollari.mjs";
import { ozetGirdisiOlustur } from "./dersOzetiYardimcilari.mjs";
import { sinavOdakYolu, sinavTarihiniYaz } from "./sinavYardimcilari.mjs";
import { testCozmeYolu, testSonucYolu } from "./testlerYardimcilari.mjs";

export const aramaKategorileri = {
    dersler: "Dersler", konular: "Konular", testler: "Testler", ozetler: "Özetler", sinavlar: "Sınavlar",
};

export function aramaSonucYolu(tur, sonuc) {
    const { dersId, id, durum, secim } = sonuc;
    if (!gecerliDersKimligiMi(dersId)) return null;
    if (tur === "dersler") return dersDetayYolu(dersId);
    if (tur === "konular") return typeof id === "string" && id.trim() && id.length <= 200
        ? `${dersDetayYolu(dersId, "konular")}?${new URLSearchParams({ konu: id })}` : null;
    if (!gecerliDersKimligiMi(id)) return null;
    if (tur === "testler") {
        if (durum === "tamamlandi") return testSonucYolu(dersId, id);
        if (["hazirlandi", "devam_ediyor"].includes(durum)) return testCozmeYolu(dersId, id);
        return null;
    }
    if (tur === "ozetler") {
        const girdi = ozetGirdisiOlustur(secim ?? {});
        return girdi ? `${dersDetayYolu(dersId, "ozet")}?${new URLSearchParams(girdi)}` : null;
    }
    if (tur === "sinavlar") return sinavOdakYolu(id);
    return null;
}

export function aramaSonucAciklamasi(tur, kayit) {
    if (tur === "konular") return `${kayit.dersAdi} · ${kayit.seviye}`;
    if (tur === "sinavlar") return `${kayit.sinavTuru} Sınavı · ${sinavTarihiniYaz(kayit.tarih)}`;
    if (tur === "testler") {
        const durum = { tamamlandi: "Tamamlandı", devam_ediyor: "Devam ediyor", hazirlandi: "Hazır" }[kayit.durum];
        return `${kayit.dersAdi} · ${kayit.soruSayisi} soru · ${durum}`;
    }
    return kayit.aciklama;
}
