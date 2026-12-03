import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Ders from "../models/Ders.js";
import Sinav from "../models/Sinav.js";
import Kullanici from "../models/Kullanici.js";
import sinavRoutes from "../routes/sinavRoutes.js";
import { sinavlariGetir } from "../services/sinavService.js";

const objectId = () => new mongoose.Types.ObjectId();
const ayni = (a, b) => String(a) === String(b);
const istekVerisi = (ders, degisiklik = {}) => ({
    dersId: String(ders._id), tur: "vize", tarih: "2028-02-29", ...degisiklik,
});

test("Sınav API'si sahiplik, tarih doğrulaması, CRUD ve hatırlatma tercihlerini uygular", async (t) => {
    const ogrenci = objectId(), digerOgrenci = objectId();
    const dersOlustur = (kullaniciId, dersAdi, secenek = {}) => ({
        _id: objectId(), kullaniciId, dersAdi, materyallerOnaylandi: true, ...secenek,
    });
    const birinci = dersOlustur(ogrenci, "Algoritmalar");
    const ikinci = dersOlustur(ogrenci, "İstatistik");
    const digerDers = dersOlustur(digerOgrenci, "Fizik");
    const taslak = dersOlustur(ogrenci, "Taslak", { materyallerOnaylandi: false });
    const dersler = [birinci, ikinci, digerDers, taslak];
    const sinavlar = new Map();
    const transaction = {};
    const dersUyar = (ders, filtre) => ayni(ders.kullaniciId, filtre.kullaniciId) &&
        (!filtre._id || ayni(ders._id, filtre._id)) && ders.materyallerOnaylandi === filtre.materyallerOnaylandi &&
        ders.temizleniyor !== filtre.temizleniyor.$ne;
    const sinavUyar = (sinav, filtre) => ayni(sinav.kullaniciId, filtre.kullaniciId) &&
        (!filtre._id || ayni(sinav._id, filtre._id)) &&
        (!filtre.dersId || filtre.dersId.$in.some(id => ayni(id, sinav.dersId))) &&
        (!filtre.tarih || sinav.tarih >= filtre.tarih.$gte);

    t.mock.method(mongoose.connection, "transaction", async islem => islem(transaction));
    t.mock.method(Kullanici, "findById", id => ({ select: async () => ({ _id: id, emailDogrulandi: true }) }));
    t.mock.method(Ders, "find", filtre => ({ select: () => ({ sort: () => ({ lean: async () =>
        dersler.filter(ders => dersUyar(ders, filtre)).map(({ _id, dersAdi }) => ({ _id, dersAdi })),
    }) }) }));
    t.mock.method(Ders, "exists", async filtre => dersler.some(ders => dersUyar(ders, filtre)));
    const dersKilidi = t.mock.method(Ders, "updateOne", async (filtre, guncelleme, ayarlar) => {
        assert.equal(ayarlar.session, transaction);
        assert.equal(ayarlar.timestamps, false);
        assert.ok(guncelleme.$set.sinavYazimToken instanceof mongoose.Types.ObjectId);
        return { matchedCount: Number(dersler.some(ders => dersUyar(ders, filtre))) };
    });
    t.mock.method(Sinav, "find", filtre => ({ sort: () => ({ lean: async () =>
        [...sinavlar.values()].filter(sinav => sinavUyar(sinav, filtre)),
    }) }));
    t.mock.method(Sinav, "findOne", filtre => {
        const sinav = [...sinavlar.values()].find(sinav => sinavUyar(sinav, filtre));
        return { lean: async () => sinav, session: async (session) => {
            assert.equal(session, transaction);
            return sinav && Sinav.hydrate(sinav);
        } };
    });
    t.mock.method(Sinav.prototype, "save", async function ({ session }) {
        assert.equal(session, transaction);
        await this.validate();
        this.initializeTimestamps();
        sinavlar.set(String(this._id), this.toObject());
    });
    t.mock.method(Sinav, "deleteOne", async (filtre, { session }) => {
        assert.equal(session, transaction);
        const sinav = sinavlar.get(filtre._id);
        if (sinav && sinavUyar(sinav, filtre)) sinavlar.delete(filtre._id);
    });

    const oncekiSecret = process.env.JWT_SECRET;
    const secret = process.env.JWT_SECRET = "sinav-api-test-anahtari";
    const app = express();
    app.use(express.json());
    app.use("/sinavlar", sinavRoutes);
    const sunucu = app.listen(0, "127.0.0.1");
    t.after(() => {
        if (oncekiSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = oncekiSecret;
        sunucu.close();
    });
    await once(sunucu, "listening");
    const adres = `http://127.0.0.1:${sunucu.address().port}/sinavlar`;
    const istek = async (method, durum, { id, veri, kisi = ogrenci } = {}) => {
        const headers = { "Content-Type": "application/json" };
        if (kisi) headers.Authorization = `Bearer ${jwt.sign({ id: String(kisi) }, secret)}`;
        const yanit = await fetch(id ? `${adres}/${id}` : adres, { method, headers, body: JSON.stringify(veri) });
        const data = await yanit.json();
        assert.equal(yanit.status, durum, JSON.stringify(data));
        return data;
    };

    await istek("GET", 401, { kisi: null });
    const bos = await istek("GET", 200);
    assert.deepEqual(bos.sinavlar, []);
    assert.deepEqual(bos.dersler.map(ders => ders.dersAdi), ["Algoritmalar", "İstatistik"]);
    const gecersiz = await istek("POST", 400, { veri: { dersId: "geçersiz", tur: "test", tarih: "2027-02-29",
        saat: "24:01", notlar: "x".repeat(1001), hatirlaticiAktif: true, hatirlaticiGun: 4 } });
    assert.deepEqual(Object.keys(gecersiz.alanHatalari), ["dersId", "tur", "tarih", "saat", "notlar", "hatirlaticiGun"]);
    assert.equal(dersKilidi.mock.callCount(), 0);
    await istek("POST", 404, { veri: istekVerisi(digerDers) });
    await istek("POST", 404, { veri: istekVerisi(taslak) });
    await istek("GET", 400, { id: "geçersiz" });

    const { sinav: ilk } = await istek("POST", 201, { veri: istekVerisi(birinci, {
        notlar: " Derslik 42 ", hatirlaticiAktif: true, hatirlaticiGun: 0, kullaniciId: String(digerOgrenci),
    }) });
    const { sinav: final } = await istek("POST", 201, { veri: istekVerisi(birinci, { tur: "final", saat: "09:30" }) });
    await istek("POST", 201, { veri: istekVerisi(digerDers), kisi: digerOgrenci });
    assert.notEqual(ilk._id, final._id);
    assert.equal(ilk.dersId, final.dersId);
    assert.equal(ilk.tarih, final.tarih);
    assert.equal(ilk.saat, "");
    assert.equal(ilk.notlar, "Derslik 42");
    assert.equal(ilk.hatirlaticiGun, 0);
    assert.equal(final.hatirlaticiGun, 1);
    assert.equal(Object.hasOwn(ilk, "hatirlaticiAktif"), false);
    assert.equal(Object.hasOwn(sinavlar.get(ilk._id), "hatirlaticiAktif"), false);
    assert.equal(ilk.kullaniciId, String(ogrenci));
    assert.ok(ilk.createdAt && ilk.updatedAt);
    assert.equal((await istek("GET", 200)).sinavlar.length, 2);
    assert.equal((await istek("GET", 200, { kisi: digerOgrenci })).sinavlar.length, 1);
    await istek("GET", 404, { id: ilk._id, kisi: digerOgrenci });
    await istek("PUT", 404, { id: ilk._id, kisi: digerOgrenci, veri: istekVerisi(digerDers) });
    await istek("DELETE", 404, { id: ilk._id, kisi: digerOgrenci });
    await istek("PUT", 404, { id: ilk._id, veri: istekVerisi(digerDers) });

    const guncel = await istek("PUT", 200, { id: ilk._id, veri: istekVerisi(ikinci, {
        tur: "quiz", tarih: "2028-03-01", saat: "23:59", hatirlaticiAktif: false, hatirlaticiGun: 7,
    }) });
    assert.equal(guncel.sinav.hatirlaticiGun, 7);
    assert.equal(Object.hasOwn(guncel.sinav, "hatirlaticiAktif"), false);
    assert.equal(guncel.sinav.saat, "23:59");
    assert.equal(guncel.sinav.dersId, String(ikinci._id));
    assert.deepEqual((await istek("GET", 200, { id: ilk._id })).sinav, guncel.sinav);
    assert.equal((await sinavlariGetir(ogrenci, { tarihten: "2028-03-01" })).sinavlar.length, 1);
    await istek("PUT", 400, { id: ilk._id, veri: istekVerisi(ikinci, { hatirlaticiGun: "7" }) });
    await istek("POST", 400, { veri: istekVerisi(ikinci, { hatirlaticiGun: null }) });
    const eskiIstemci = await istek("PUT", 200, { id: ilk._id, veri: istekVerisi(ikinci, { hatirlaticiAktif: false, hatirlaticiGun: null }) });
    assert.equal(eskiIstemci.sinav.hatirlaticiGun, 7);
    Object.assign(sinavlar.get(final._id), { hatirlaticiGun: null, hatirlaticiAktif: false });
    const eskiSinav = (await istek("GET", 200)).sinavlar.find(sinav => sinav._id === final._id);
    assert.equal(eskiSinav.hatirlaticiGun, 1);
    assert.equal(Object.hasOwn(eskiSinav, "hatirlaticiAktif"), false);

    birinci.temizleniyor = true;
    assert.equal((await istek("GET", 200)).sinavlar.length, 1);
    await istek("GET", 404, { id: final._id });
    await istek("POST", 404, { veri: istekVerisi(birinci) });
    await istek("PUT", 404, { id: final._id, veri: istekVerisi(ikinci) });
    await istek("DELETE", 404, { id: final._id });
    await istek("DELETE", 200, { id: ilk._id });
    await istek("GET", 404, { id: ilk._id });
    assert.deepEqual((await istek("GET", 200)).sinavlar, []);
});
