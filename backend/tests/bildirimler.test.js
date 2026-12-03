import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Bildirim from "../models/Bildirim.js";
import CalismaKarti from "../models/CalismaKarti.js";
import Ders from "../models/Ders.js";
import GunlukPlan from "../models/GunlukPlan.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Kullanici from "../models/Kullanici.js";
import Sinav from "../models/Sinav.js";
import bildirimRoutes from "../routes/bildirimRoutes.js";
import {
    bildiriminOkunmaDurumunuDegistir, bildirimleriGetir, bildirimleriSenkronizeEt,
} from "../services/bildirimService.js";

const kimlik = n => n.toString(16).padStart(24, "0");
const sahip = kimlik(1), diger = kimlik(2), dersA = kimlik(3), dersB = kimlik(4), yabanciDers = kimlik(5);
const an = gun => new Date(`${gun}T19:00:00Z`);
const gun = "2026-12-03";
const simdi = an(gun);
const sinav = (id, tarih, ek = {}) => ({
    _id: kimlik(id), kullaniciId: sahip, dersId: dersA, tarih, saat: "09:15", tur: "final", ...ek,
});
const gorev = (durum, kullanilamaz = false) => ({ durum, kullanilamaz });
const plan = (id, dersId, gorevler, ek = {}) => ({
    _id: kimlik(id), kullaniciId: sahip, dersId, kapsam: "ana", gun, aktifDersGunu: gun,
    konuId: "ana", konuAdi: "Türev", gorevler, ...ek,
});

function eslesir(kayit, kosullar) {
    return Object.entries(kosullar).every(([alan, kosul]) => {
        if (alan === "$or") return kosul.some(kol => eslesir(kayit, kol));
        const deger = kayit[alan];
        if (!kosul || typeof kosul !== "object" || kosul instanceof mongoose.Types.ObjectId) return String(deger) === String(kosul);
        return Object.entries(kosul).every(([islem, beklenen]) => {
            if (islem === "$in") return beklenen.some(aday => String(aday) === String(deger));
            if (islem === "$nin") return beklenen.every(aday => String(aday) !== String(deger));
            if (islem === "$ne") return beklenen === null ? deger != null : deger !== beklenen;
            if (islem === "$gte") return deger >= beklenen;
            if (islem === "$lte") return deger <= beklenen;
            if (islem === "$lt") return deger < beklenen;
            if (islem === "$gt") return deger > beklenen;
            assert.fail(`Beklenmeyen sorgu operatörü ${islem}`);
        });
    });
}

function sorgu(oku) {
    let secim;
    return {
        select(alanlar) { secim = alanlar; return this; },
        session() { return this; }, sort() { return this; }, lean() { return this; },
        then(resolve, reject) {
            return Promise.resolve().then(() => {
                const sonuc = oku();
                if (!secim || !Array.isArray(sonuc) || secim.startsWith("-")) return sonuc;
                const alanlar = new Set(["_id", ...secim.split(" ").map(alan => alan.split(".")[0])]);
                return sonuc.map(kayit => Object.fromEntries(Object.entries(kayit).filter(([alan]) => alanlar.has(alan))));
            }).then(resolve, reject);
        },
    };
}

function ortam(t) {
    const dersler = [
        { _id: dersA, kullaniciId: sahip, dersAdi: "Matematik", materyallerOnaylandi: true },
        { _id: dersB, kullaniciId: sahip, dersAdi: "Fizik", materyallerOnaylandi: true },
        { _id: yabanciDers, kullaniciId: diger, dersAdi: "Yabancı Ders", materyallerOnaylandi: true },
    ];
    const sinavlar = [], planlar = [], kartlar = [], bildirimler = [];
    const haritalar = dersler.map(({ _id: dersId, kullaniciId }) => ({
        dersId, kullaniciId, durum: "hazir", anaKonular: [{ konuId: "ana", altKonular: [{ konuId: "alt" }] }],
    }));
    const yazilar = { satir: 0, tekrar: 0 };
    let sayac = 1000;
    const bulun = (model, kayitlar) => t.mock.method(model, "find", filtre => sorgu(() =>
        kayitlar.filter(kayit => eslesir(kayit, filtre)).map(kayit => ({ ...kayit }))));
    bulun(Ders, dersler);
    bulun(Sinav, sinavlar);
    bulun(GunlukPlan, planlar);
    bulun(KonuHaritasi, haritalar);
    bulun(Bildirim, bildirimler);
    t.mock.method(CalismaKarti, "aggregate", ([{ $match }, { $group }]) => sorgu(() => {
        assert.equal($group._id, "$dersId");
        const toplamlar = new Map();
        for (const kart of kartlar.filter(kart => eslesir(kart, $match))) {
            toplamlar.set(kart.dersId, (toplamlar.get(kart.dersId) ?? 0) + 1);
        }
        return Array.from(toplamlar, ([_id, sayi]) => ({ _id, sayi }));
    }));
    for (const model of [CalismaKarti, Ders, GunlukPlan, KonuHaritasi, Sinav]) {
        t.mock.method(model, "updateMany", () => assert.fail("Öğrenme verisi yazıldı."));
        t.mock.method(model.prototype, "save", () => assert.fail("Öğrenme verisi kaydedildi."));
    }
    t.mock.method(Bildirim, "init", async () => Bildirim);
    t.mock.method(mongoose.connection, "transaction", async (fn, ayarlar) => {
        assert.equal(ayarlar.readConcern.level, "snapshot");
        return fn({});
    });
    const guncelle = (filtre, { $set }, tek = false) => {
        const eslesenler = bildirimler.filter(kayit => eslesir(kayit, filtre));
        for (const kayit of tek ? eslesenler.slice(0, 1) : eslesenler) {
            Object.assign(kayit, $set);
            yazilar.satir++;
        }
        return { matchedCount: eslesenler.length };
    };
    t.mock.method(Bildirim, "updateOne", (filtre, veri) => guncelle(filtre, veri, true));
    t.mock.method(Bildirim, "updateMany", (filtre, veri) => guncelle(filtre, veri));
    t.mock.method(Bildirim, "exists", filtre => bildirimler.some(kayit => eslesir(kayit, filtre)));
    t.mock.method(Bildirim, "bulkWrite", async islemler => {
        for (const { updateOne } of islemler) {
            const { filter, update, upsert, timestamps } = updateOne;
            assert.equal(timestamps, false);
            const kayit = bildirimler.find(kayit => eslesir(kayit, filter));
            if (kayit && upsert) {
                yazilar.tekrar++;
                throw Object.assign(new Error("Unique upsert"), { code: 11000 });
            }
            if (kayit) Object.assign(kayit, update.$set);
            else bildirimler.push({ _id: kimlik(sayac++), ...filter, ...update.$set, ...update.$setOnInsert });
            yazilar.satir++;
        }
    });
    return { dersler, sinavlar, planlar, kartlar, haritalar, bildirimler, yazilar };
}

test("Boş hesap ile sahipli sınav aralığını ve deterministik önceliği kullanır", async t => {
    const { sinavlar, bildirimler } = ortam(t);
    assert.deepEqual(await bildirimleriSenkronizeEt(diger, simdi), { bildirimler: [], okunmamisSayisi: 0 });
    sinavlar.push(
        sinav(10, "2026-12-11", { hatirlaticiGun: 7 }), sinav(11, "2026-12-02"),
        sinav(12, "2026-12-10", { hatirlaticiGun: 7 }), sinav(13, "2026-12-06", { hatirlaticiGun: 3 }),
        sinav(14, "2026-12-04"), sinav(15, gun), sinav(16, "2026-12-08"),
        sinav(17, gun, { dersId: yabanciDers }), sinav(18, gun, { kullaniciId: diger }),
        sinav(19, "2026-12-05", { hatirlaticiGun: 3 }), sinav(21, "2026-12-04", { hatirlaticiGun: 0 }),
        sinav(22, "2026-12-04", { hatirlaticiGun: null }), sinav(23, "2026-12-04", { hatirlaticiGun: 8 }),
    );
    const { bildirimler: liste, okunmamisSayisi } = await bildirimleriSenkronizeEt(sahip, simdi);
    assert.equal(okunmamisSayisi, 7);
    assert.deepEqual(liste.map(kayit => kayit.kaynakId), [15, 14, 22, 23, 19, 13, 12].map(kimlik));
    assert.match(liste[0].mesaj, /09:15/);
    assert.equal(liste[0].baslik, "Bugün sınavın var!");
    assert.equal(liste[1].baslik, "Yarın sınavın var!");
    assert.match(liste[4].mesaj, /2 gün/);
    assert.deepEqual(bildirimler.map(kayit => Number(kayit.bildirimAnahtari.split(":").at(-1))), [7, 3, 1, 0, 3, 1, 1]);
});

test("Aynı sınav aşaması okunma durumunu korur, yeni aşama ile tarih değişikliği eski kaydı kapatır", async t => {
    const { sinavlar, bildirimler, yazilar } = ortam(t);
    sinavlar.push(sinav(20, "2026-12-10", { hatirlaticiGun: 7 }));
    const [{ _id, tarih }] = (await bildirimleriSenkronizeEt(sahip, simdi)).bildirimler;
    assert.equal(tarih, "2026-12-10");
    assert.equal((await bildiriminOkunmaDurumunuDegistir(sahip, _id, true, simdi)).okunmamisSayisi, 0);
    const satir = yazilar.satir;
    await bildirimleriSenkronizeEt(sahip, simdi);
    assert.equal(yazilar.satir, satir);
    const [sonraki] = (await bildirimleriSenkronizeEt(sahip, an("2026-12-06"))).bildirimler;
    assert.equal(sonraki._id, _id);
    assert.match(sonraki.mesaj, /4 gün/);
    assert.deepEqual(sonraki.okunmaTarihi, simdi);
    assert.deepEqual(bildirimler[0].createdAt, simdi);
    assert.equal((await bildirimleriGetir(sahip, new Date("2026-12-09T20:59:59Z"))).bildirimler[0]._id, _id);
    assert.equal((await bildirimleriGetir(sahip, new Date("2026-12-09T21:00:00Z"))).bildirimler.length, 0);
    const asamaAni = an("2026-12-10");
    const [asama] = (await bildirimleriSenkronizeEt(sahip, asamaAni)).bildirimler;
    assert.notEqual(asama._id, _id);
    assert.equal(asama.okundu, false);
    assert.equal(bildirimler[0].aktif, false);
    assert.equal(bildirimler[0].temizlemeTarihi - asamaAni, 30 * 86_400_000);
    sinavlar[0].tarih = "2026-12-11";
    const [tasinan] = (await bildirimleriSenkronizeEt(sahip, asamaAni)).bildirimler;
    assert.equal(tasinan.tarih, "2026-12-11");
    assert.equal(bildirimler.find(kayit => kayit._id === asama._id).aktif, false);
    sinavlar[0].hatirlaticiGun = 0;
    assert.equal((await bildirimleriSenkronizeEt(sahip, asamaAni)).bildirimler.length, 0);
    sinavlar.length = 0;
    assert.deepEqual((await bildirimleriSenkronizeEt(sahip, asamaAni)).bildirimler, []);
    assert.ok(bildirimler.every(kayit => !kayit.aktif));
});

test("Tekrarı ders başına toplar, sıfırlandığında kaldırır, aynı gün geri dönerse kaydı kullanır", async t => {
    const { kartlar, bildirimler } = ortam(t);
    const yarin = new Date("2026-12-03T21:00:00Z");
    const kart = (dersId, sonrakiTekrarTarihi, kullaniciId = sahip) => ({ dersId, sonrakiTekrarTarihi, kullaniciId });
    kartlar.push(kart(dersA, an("2026-12-01")), kart(dersA, simdi), kart(dersA, yarin), kart(dersA, null),
        kart(dersB, simdi), kart(dersA, simdi, diger), kart(yabanciDers, simdi));
    const ilkListe = await bildirimleriSenkronizeEt(sahip, simdi);
    assert.equal(ilkListe.bildirimler.length, 2);
    const tekrar = ilkListe.bildirimler[0];
    assert.equal(tekrar.dersId, dersA);
    assert.match(tekrar.mesaj, /^2 kart/);
    await bildiriminOkunmaDurumunuDegistir(sahip, tekrar._id, true, simdi);
    kartlar[0].sonrakiTekrarTarihi = yarin;
    const kaydiBul = sonuc => sonuc.bildirimler.find(kayit => kayit.dersId === dersA);
    const azalan = kaydiBul(await bildirimleriSenkronizeEt(sahip, simdi));
    assert.equal(azalan.okundu, true);
    assert.match(azalan.mesaj, /^1 kart/);
    kartlar[1].sonrakiTekrarTarihi = yarin;
    assert.equal(kaydiBul(await bildirimleriSenkronizeEt(sahip, simdi)), undefined);
    kartlar[1].sonrakiTekrarTarihi = simdi;
    const yeniden = kaydiBul(await bildirimleriSenkronizeEt(sahip, simdi));
    assert.equal(yeniden._id, tekrar._id);
    assert.equal(yeniden.okundu, false);
    const yeniGun = kaydiBul(await bildirimleriSenkronizeEt(sahip, yarin));
    assert.equal(yeniGun.tarih, "2026-12-04");
    assert.notEqual(yeniGun._id, tekrar._id);
    assert.match(yeniGun.mesaj, /^3 kart/);
    assert.equal(bildirimler.filter(kayit => kayit.aktif && kayit.dersId === dersA).length, 1);
    assert.ok(bildirimler.every(kayit => kayit.temizlemeTarihi > kayit.gecerlilikTarihi));
});

test("Bugünün bütün devam edilebilir planlarını kapsar ve değişen adım sayısını yansıtır", async t => {
    const { planlar, dersler, bildirimler } = ortam(t);
    const bekleyen = gorev("bekliyor"), suruyor = gorev("devam_ediyor"), gecersiz = gorev("bekliyor", true), atlanan = gorev("atlandi");
    planlar.push(plan(30, dersA, [suruyor, bekleyen, gecersiz, atlanan]),
        plan(31, dersB, [suruyor]), plan(32, dersB, [bekleyen], { kapsam: "alt", konuId: "alt", aktifDersGunu: undefined, aktifGun: gun }),
        plan(33, dersA, [gecersiz, atlanan]), plan(34, dersB, [suruyor], { konuId: "silinmis" }),
        plan(35, dersA, [suruyor], { gun: "2026-12-02" }), plan(36, yabanciDers, [suruyor]));
    const ilk = await bildirimleriSenkronizeEt(sahip, simdi);
    assert.deepEqual(ilk.bildirimler.map(kayit => kayit.kaynakId), [30, 31, 32].map(kimlik));
    const [{ _id, mesaj }] = ilk.bildirimler;
    assert.match(mesaj, /2 adım/);
    await bildiriminOkunmaDurumunuDegistir(sahip, _id, true, simdi);
    planlar[0].gorevler[0] = gorev("tamamlandi");
    const degisen = (await bildirimleriSenkronizeEt(sahip, simdi)).bildirimler.find(kayit => kayit._id === _id);
    assert.equal(degisen.okundu, true);
    assert.match(degisen.mesaj, /1 adım/);
    planlar[0].gorevler[1] = gorev("tamamlandi");
    planlar.splice(1, 1);
    assert.equal((await bildirimleriSenkronizeEt(sahip, simdi)).bildirimler.length, 1);
    dersler[1].silmeNiyeti = "kullanici";
    assert.equal((await bildirimleriGetir(sahip, simdi)).bildirimler.length, 0);
    await bildirimleriSenkronizeEt(sahip, simdi);
    assert.equal(bildirimler.some(kayit => kayit.aktif), false);
});

test("Bileşik indeksler ve eşzamanlı upsert tekrar denemesi tek kaydı korur", async t => {
    const { sinavlar, bildirimler, yazilar } = ortam(t);
    const indeksler = Bildirim.schema.indexes();
    assert.ok(indeksler.some(([alanlar, ayar]) => alanlar.kullaniciId && alanlar.bildirimAnahtari && ayar.unique));
    assert.ok(indeksler.some(([alanlar, ayar]) => alanlar.kullaniciId && alanlar.kaynakId && ayar.unique && ayar.partialFilterExpression.aktif));
    assert.ok(indeksler.some(([alanlar, ayar]) => alanlar.temizlemeTarihi && ayar.expireAfterSeconds === 0));
    sinavlar.push(sinav(40, gun));
    const [ilk, ikinci] = await Promise.all([
        bildirimleriSenkronizeEt(sahip, simdi), bildirimleriSenkronizeEt(sahip, simdi),
    ]);
    assert.equal(yazilar.tekrar, 1);
    assert.equal(bildirimler.length, 1);
    assert.deepEqual(ilk, ikinci);
});

test("Bildirim route'ları kimlik, kaynak, yetki ve okunma durumu doğrulaması yapar", async t => {
    const { sinavlar, bildirimler, yazilar } = ortam(t);
    t.mock.method(Kullanici, "findById", _id => sorgu(() => ({ _id, emailDogrulandi: true })));
    const onceki = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "bildirim-testine-ozel-anahtar";
    t.after(() => {
        if (onceki === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = onceki;
    });
    const app = express();
    app.use(express.json());
    app.use("/bildirimler", bildirimRoutes);
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await once(server, "listening");
    const url = `http://127.0.0.1:${server.address().port}/bildirimler`;
    const istek = (yol = "", kim = sahip, method = "GET", girdi, origin, beklenen) => fetch(url + yol, {
        method, headers: {
            ...(kim && { Authorization: `Bearer ${jwt.sign({ id: kim }, process.env.JWT_SECRET)}` }),
            ...(girdi && { "Content-Type": "application/json" }), ...(origin && { Origin: origin }),
            ...(beklenen && { "X-Bildirim-Oturumu": beklenen }),
        }, body: girdi && JSON.stringify(girdi),
    });
    const bugun = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", dateStyle: "short" }).format();
    sinavlar.push(sinav(41, bugun), sinav(42, bugun), sinav(43, bugun, { kullaniciId: diger, dersId: yabanciDers }));
    assert.equal((await istek("/senkronize", null, "POST")).status, 401);
    assert.equal((await istek("/senkronize", sahip, "POST", {}, "https://example.test")).status, 403);
    assert.equal((await (await istek()).json()).bildirimler.length, 0);
    assert.equal(yazilar.satir, 0);
    const { bildirimler: liste } = await (await istek("/senkronize", sahip, "POST", { kullaniciId: diger })).json();
    const durumYolu = `/${liste[0]._id}/okundu`;
    await istek("/senkronize", diger, "POST");
    assert.equal((await istek("/tumu-okundu", diger, "PATCH", {}, undefined, sahip)).status, 409);
    assert.equal((await istek(durumYolu, diger, "PATCH", { okundu: true })).status, 404);
    assert.equal((await istek("/tumu-okundu", null, "PATCH")).status, 401);
    assert.equal((await istek("/gecersiz/okundu", sahip, "PATCH", { okundu: true })).status, 400);
    assert.equal((await istek(durumYolu, sahip, "PATCH", { okundu: "false" })).status, 400);
    const tek = await (await istek(durumYolu, sahip, "PATCH", { okundu: true })).json();
    assert.equal(tek.okunmamisSayisi, 1);
    const ilkOkunmaAni = tek.bildirimler.find(kayit => kayit._id === liste[0]._id).okunmaTarihi;
    assert.ok(ilkOkunmaAni);
    await istek(durumYolu, sahip, "PATCH", { okundu: true });
    const satir = yazilar.satir;
    const saltOkuma = await istek();
    assert.equal(saltOkuma.headers.get("cache-control"), "no-store");
    const okunanlar = await saltOkuma.json();
    assert.equal(okunanlar.bildirimler.find(kayit => kayit._id === liste[0]._id).okunmaTarihi, ilkOkunmaAni);
    assert.equal(yazilar.satir, satir);
    const tumu = await (await istek("/tumu-okundu", sahip, "PATCH")).json();
    assert.equal(tumu.okunmamisSayisi, 0);
    assert.equal(tumu.kullaniciId, sahip);
    const tekrarAc = await (await istek(durumYolu, sahip, "PATCH", { okundu: false })).json();
    assert.equal(tekrarAc.okunmamisSayisi, 1);
    assert.equal(tekrarAc.bildirimler[0].okunmaTarihi, null);
    assert.equal((await (await istek("", diger)).json()).okunmamisSayisi, 1);
    bildirimler.find(kayit => kayit._id === liste[0]._id).aktif = false;
    assert.equal((await (await istek()).json()).okunmamisSayisi, 0);
});
