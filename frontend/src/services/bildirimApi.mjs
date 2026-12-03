import api from "../api.js";

const ayarlar = (kullaniciId, signal) => ({
    withCredentials: true, signal, timeout: 15_000, headers: { "X-Bildirim-Oturumu": kullaniciId },
});
const veri = istek => istek.then(yanit => yanit.data);

export const bildirimApi = {
    senkronizeEt: (kullaniciId, signal) => veri(api.post("/bildirimler/senkronize", {}, ayarlar(kullaniciId, signal))),
    okunmayiDegistir: (kullaniciId, id, okundu, signal) =>
        veri(api.patch(`/bildirimler/${encodeURIComponent(id)}/okundu`, { okundu }, ayarlar(kullaniciId, signal))),
    tumunuOku: (kullaniciId, signal) => veri(api.patch("/bildirimler/tumu-okundu", {}, ayarlar(kullaniciId, signal))),
};
