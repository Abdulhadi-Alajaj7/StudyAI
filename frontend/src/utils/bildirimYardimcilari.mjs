import { calismaPlaniYolu } from "./calismaPlaniYollari.mjs";
import { dersDetayYolu, gecerliDersKimligiMi } from "./dersDetayYollari.mjs";
import { sinavOdakYolu } from "./sinavYardimcilari.mjs";

export const bildirimGuncellemeOlayi = "studyai:bildirim-guncelle";

export function bildirimGuncellemesiGerekli({ config, data }) {
    const { method, url = "" } = config;
    const yol = url.split("?")[0];
    if (/^\/sinavlar(?:\/[^/]+)?$/.test(yol)) return ["post", "put", "delete"].includes(method);
    if (/^\/calisma-planlari(?:\/[^/]+(?:\/(?:yenile|gorevler\/[^/]+(?:\/(?:baslat|test))?))?)?$/.test(yol)) {
        // Plan detayı eski görev kayıtlarını okuyup plan ilerlemesine yansıtabilir.
        return ["post", "patch", "delete"].includes(method) || (method === "get" && Boolean(data?.plan));
    }
    if (method === "delete") return /^\/dersler\/[^/]+$/.test(yol);
    if (method === "post") return /^\/dersler\/[^/]+\/testler\/[^/]+\/tamamla$/.test(yol) && Boolean(data?.test?.calismaPlaniId);
    if (method !== "patch") return false;
    if (/^\/dersler\/[^/]+\/calisma-kartlari\/[^/]+\/tekrar\/sifirla$/.test(yol)) return true;
    if (!/^\/dersler\/[^/]+\/calisma-kartlari\/[^/]+$/.test(yol)) return false;
    try {
        const girdi = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
        return Boolean(girdi?.zorluk);
    } catch {
        return false;
    }
}

export function bildirimHedefi({ tur, dersId, kaynakId }) {
    if (!gecerliDersKimligiMi(dersId) || !gecerliDersKimligiMi(kaynakId)) return null;
    if (tur === "sinav") return sinavOdakYolu(kaynakId);
    if (tur === "kart_tekrari") return dersDetayYolu(dersId, "tekrarlar");
    if (tur === "calisma_plani") return calismaPlaniYolu(kaynakId);
    return null;
}
