import api from "../api.js";

const temel = "/calisma-planlari";
const yol = id => `${temel}/${encodeURIComponent(id)}`;
const gorevYolu = (id, gorev) => `${yol(id)}/gorevler/${encodeURIComponent(gorev)}`;
const ayarlar = signal => ({ withCredentials: true, signal });
const veri = istek => istek.then(yanit => yanit.data);

export const calismaPlaniApi = {
    listele: signal => veri(api.get(temel, ayarlar(signal))),
    tumunuSil: () => veri(api.delete(temel, ayarlar())),
    getir: (id, signal) => veri(api.get(yol(id), ayarlar(signal))),
    dersSecenekleri: signal => veri(api.get(`${temel}/ders-secenekleri`, ayarlar(signal))),
    olustur: dersId => veri(api.post(temel, { dersId }, ayarlar())),
    gorevBaslat: (id, gorev) => veri(api.post(`${gorevYolu(id, gorev)}/baslat`, {}, ayarlar())),
    goreviKontrolEt: (id, gorev, onay = false) => veri(api.patch(gorevYolu(id, gorev), { onay }, ayarlar())),
    goreviAtla: (id, gorev) => veri(api.patch(gorevYolu(id, gorev), { atla: true }, ayarlar())),
    yanlislar: (id, gorev, signal) => veri(api.get(`${gorevYolu(id, gorev)}/yanlislar`, ayarlar(signal))),
    testOnerisi: (id, gorev, signal) => veri(api.get(`${gorevYolu(id, gorev)}/test`, ayarlar(signal))),
    testBaslat: (id, gorev, signal, soruIds) => veri(api.post(`${gorevYolu(id, gorev)}/test`, { soruIds }, { ...ayarlar(signal), timeout: 120_000 })),
};
