import api from "../api.js";

const temel = "/calisma-planlari";
const yol = id => `${temel}/${encodeURIComponent(id)}`;
const gorevYolu = (id, gorev) => `${yol(id)}/gorevler/${encodeURIComponent(gorev)}`;
const ayarlar = signal => ({ withCredentials: true, signal });
const veri = istek => istek.then(yanit => yanit.data);

export const calismaPlaniApi = {
    listele: signal => veri(api.get(temel, ayarlar(signal))),
    getir: (id, signal) => veri(api.get(yol(id), ayarlar(signal))),
    olustur: () => veri(api.post(temel, {}, ayarlar())),
    yenile: id => veri(api.post(`${yol(id)}/yenile`, {}, ayarlar())),
    gorevBaslat: (id, gorev) => veri(api.post(`${gorevYolu(id, gorev)}/baslat`, {}, ayarlar())),
    goreviKontrolEt: (id, gorev, onay = false) => veri(api.patch(gorevYolu(id, gorev), { onay }, ayarlar())),
    testOnerisi: (id, gorev, signal) => veri(api.get(`${gorevYolu(id, gorev)}/test`, ayarlar(signal))),
    testBaslat: (id, gorev, signal) => veri(api.post(`${gorevYolu(id, gorev)}/test`, {}, { ...ayarlar(signal), timeout: 120_000 })),
};
