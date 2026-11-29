import api from "../api.js";

const yol = "/sinavlar";
const kayitYolu = (id) => `${yol}/${encodeURIComponent(id)}`;
const ayarlar = { withCredentials: true };

export const sinavlariGetir = (signal) => api.get(yol, { ...ayarlar, signal }).then(({ data }) => data);
export const sinavKaydet = (veri, id) => (id ? api.put(kayitYolu(id), veri, ayarlar) : api.post(yol, veri, ayarlar)).then(({ data }) => data);
export const sinavSil = (id) => api.delete(kayitYolu(id), ayarlar).then(({ data }) => data);
