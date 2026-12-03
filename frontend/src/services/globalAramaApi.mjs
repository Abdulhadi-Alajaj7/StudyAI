import api from "../api.js";

export const globalAramaYap = (q, signal) => api.get("/arama", {
    params: { q }, signal, withCredentials: true, timeout: 8000,
}).then(({ data }) => data);
