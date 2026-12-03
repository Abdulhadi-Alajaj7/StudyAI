import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Ders from "../models/Ders.js";
import DersOzeti from "../models/DersOzeti.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Kullanici from "../models/Kullanici.js";
import Materyal from "../models/Materyal.js";
import Sinav from "../models/Sinav.js";
import Test from "../models/Test.js";
import globalAramaRoutes from "../routes/globalAramaRoutes.js";
import { ARAMA_KATEGORILERI, aramaGirdisiniDogrula } from "../services/globalAramaService.js";

const id = () => new mongoose.Types.ObjectId();
const ayni = (a, b) => String(a) === String(b);

function veriKur() {
    const sahip = id(), yabanci = id();
    const ders = (dersAdi, ek = {}) => ({ _id: id(), kullaniciId: sahip, dersAdi, materyallerOnaylandi: true, ...ek });
    const yazilim = ders("Yazılım");
    const ileri = ders("İleri Yazılım"), muhendislik = ders("Yazılım Mühendisliği");
    const istatistik = ders("İstatistik");
    const haritasiz = ders("Öğrenme");
    const siliniyor = ders("Yazılım siliniyor", { temizleniyor: true });
    const silmeNiyeti = ders("Yazılım silme isteği", { silmeNiyeti: "kullanici" });
    const onaysiz = ders("Yazılım taslak", { materyallerOnaylandi: false });
    const yabanciDers = ders("Yazılım yabancı", { kullaniciId: yabanci });
    const olmayanDers = ders("Yazılım olmayan");
    const dersler = [
        ileri, muhendislik, yazilim, istatistik, haritasiz, siliniyor, silmeNiyeti, onaysiz, yabanciDers, ders("Özel .* İfade"),
        ...Array.from({ length: 8 }, (_, i) => ders(`Deneme ${8 - i}`)),
    ];
    const kapsamdakiler = [yazilim, yabanciDers, siliniyor, silmeNiyeti, onaysiz, olmayanDers];
    const kaynak = d => ({ kullaniciId: d.kullaniciId, dersId: d._id });
    const yanlisSahip = { kullaniciId: yabanci, dersId: istatistik._id };
    const materyaller = [...kapsamdakiler, istatistik].map(d => ({
        ...kaynak(d), _id: id(), aktifIslemeId: id(), durum: "hazir", metin: "Gizli ders materyali",
    }));
    const harita = (d, durum = "hazir") => ({
        ...kaynak(d), _id: id(), durum, anaKonular: [
            { konuId: "ana", baslik: "Şifre Öğrenme", altKonular: [
                { konuId: "alt/1", baslik: "Özet Çalışma" }, { konuId: "alt/1", baslik: "Özet Çalışma" },
            ] },
        ],
    });
    const haritalar = [...kapsamdakiler.map(d => harita(d)), harita(haritasiz, "olusturuluyor"),
        { ...harita(yabanciDers), ...yanlisSahip }];
    const testler = kapsamdakiler.flatMap(d => [
        { ...kaynak(d), _id: id(), durum: "tamamlandi", konuBasligi: "Özet Çalışma", soruSayisi: 12,
            sorular: [{ metin: "Gizli soru", dogruCevap: "Gizli cevap" }] },
        { ...kaynak(d), _id: id(), durum: "devam_ediyor", kaynak: "adaptif", konuBasligi: "Şifre Öğrenme", soruSayisi: 20 },
    ]);
    testler.push({ ...yanlisSahip, _id: id(), durum: "tamamlandi", konuBasligi: "Şifre Öğrenme", soruSayisi: 10 });
    testler.push({ ...kaynak(yazilim), _id: id(), durum: "kullanilamaz", konuBasligi: "Şifre Öğrenme", soruSayisi: 10 });
    const ozetler = kapsamdakiler.map(d => {
        const materyal = materyaller.find(kayit => ayni(kayit.dersId, d._id));
        return { ...kaynak(d), _id: id(), basarili: true, tur: "konu", hedefAnahtari: "alt/1", uzunluk: "orta", konuId: "alt/1",
            konuBasligi: "Özet Çalışma", icerik: { genelBakis: "Gizli özet içeriği" },
            kaynakSurumleri: [{ materyalId: materyal._id, aktifIslemeId: materyal.aktifIslemeId }] };
    });
    const ilkOzet = ozetler[0];
    const ilkHarita = haritalar[0];
    const ilkMateryal = materyaller[0];
    ilkHarita.parcaAtamaSurumu = 1;
    ilkHarita.parcaKonuAtamalari = [{
        materyalId: ilkMateryal._id, islemeId: ilkMateryal.aktifIslemeId, parcaIndex: 1, konuIds: ["alt/1"],
    }];
    ilkOzet.konuKaynakImzasi = createHash("sha256")
        .update(JSON.stringify(["alt/1", [`${ilkMateryal._id}:${ilkMateryal.aktifIslemeId}:1`]])).digest("hex");
    ozetler.push({ ...ilkOzet, _id: id(), uzunluk: "uzun", kaynakSurumleri: [{ ...ilkOzet.kaynakSurumleri[0], aktifIslemeId: id() }] });
    ozetler.push({ ...ilkOzet, _id: id(), uzunluk: "kisa", konuId: "silinmis-konu", hedefAnahtari: "silinmis-konu" });
    ozetler.push({ ...ilkOzet, _id: id(), ...yanlisSahip });
    ozetler.push({ ...ilkOzet, _id: id(), tur: "tum_ders", konuId: "", hedefAnahtari: "ders",
        konuKaynakImzasi: "", kaynakSurumleri: [], kullanilanKaynaklar: ilkOzet.kaynakSurumleri });
    const sinavlar = kapsamdakiler.map(d => ({ ...kaynak(d), _id: id(), tarih: "2026-12-15", tur: "final", notlar: "Gizli sınav notu" }));
    sinavlar.push({ ...yanlisSahip, _id: id(), tarih: "2026-12-15", tur: "final" });
    const kullanicilar = [sahip, yabanci].map(_id => ({ _id, emailDogrulandi: true, email: `${_id}@example.test` }));
    return {
        sahip, yabanci, yazilim, ilkOzet,
        veriler: new Map([[Ders, dersler], [KonuHaritasi, haritalar], [Test, testler], [DersOzeti, ozetler],
            [Sinav, sinavlar], [Materyal, materyaller], [Kullanici, kullanicilar]]),
    };
}

async function testApi(t, sahip) {
    const onceki = process.env.JWT_SECRET;
    const secret = process.env.JWT_SECRET = "izole-global-arama-test-anahtari";
    const app = express();
    app.use("/arama", globalAramaRoutes);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
        if (onceki === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = onceki;
        await new Promise(resolve => server.close(resolve));
    });
    const url = `http://127.0.0.1:${server.address().port}/arama`;
    return async (parametreler, beklenen = 200, kimlik = sahip) => {
        const yanit = await fetch(`${url}?${parametreler}`, {
            headers: kimlik ? { Authorization: `Bearer ${jwt.sign({ id: String(kimlik) }, secret)}` } : {},
        });
        const veri = await yanit.json();
        assert.equal(yanit.status, beklenen, JSON.stringify(veri));
        if (beklenen === 200) assert.equal(yanit.headers.get("cache-control"), "no-store");
        return veri;
    };
}

async function sonucKontrolleri(istek, { sahip, yabanci, yazilim, ilkOzet }) {
    await istek("q=yazilim", 401, null);
    const buscar = (q, tur) => istek(new URLSearchParams({ q, ...(tur && { tur }) }));
    const sonuc = await buscar("  YAZILIM  ");
    assert.deepEqual(Object.keys(sonuc.sonuclar), ARAMA_KATEGORILERI);
    assert.equal(sonuc.kullaniciId, String(sahip));
    assert.deepEqual(sonuc.sonuclar.dersler.map(x => x.baslik), ["Yazılım", "Yazılım Mühendisliği", "İleri Yazılım"]);
    const digerKayitlar = Object.entries(sonuc.sonuclar).filter(([tur]) => tur !== "dersler").flatMap(([, grup]) => grup);
    assert.ok(digerKayitlar.every(x => ayni(x.dersId, yazilim._id)));
    assert.equal(sonuc.gosterilen, Object.values(sonuc.sonuclar).flat().length);
    assert.equal(sonuc.sonuclar.konular.length, 2);
    assert.equal(sonuc.sonuclar.testler.length, 2);
    assert.deepEqual(sonuc.sonuclar.ozetler.map(x => x.secim.tur).sort(), ["konu", "tum_ders"]);
    assert.equal(sonuc.sonuclar.sinavlar.length, 1);
    assert.doesNotMatch(JSON.stringify(sonuc), /Gizli/);
    assert.deepEqual((await buscar("istatistik", "dersler")).sonuclar.dersler.map(x => x.baslik), ["İstatistik"]);
    for (const sorgu of ["SIFRE", "şifre", "ogrenme", "ÖĞRENME"]) {
        assert.equal((await buscar(sorgu, "konular")).sonuclar.konular.find(x => x.id === "ana").seviye, "Ana Konu");
    }
    for (const sorgu of ["CALISMA", "Çalışma", "OZET", "Özet"]) {
        assert.equal((await buscar(sorgu, "konular")).sonuclar.konular.find(x => x.id === "alt/1").seviye, "Alt Konu");
    }
    assert.equal((await buscar("calisma", "ozetler")).sonuclar.ozetler[0].id, String(ilkOzet._id));
    assert.equal((await buscar("adaptif", "testler")).sonuclar.testler[0].durum, "devam_ediyor");
    assert.equal((await buscar("normal", "testler")).sonuclar.testler[0].durum, "tamamlandi");
    assert.equal((await buscar("ozet calisma", "testler")).sonuclar.testler[0].durum, "tamamlandi");
    assert.equal((await buscar("yazilim final", "sinavlar")).sonuclar.sinavlar[0].tarih, "2026-12-15");
    const yabanciVerisi = await istek("q=yazilim", 200, yabanci);
    assert.equal(yabanciVerisi.sonuclar.dersler[0].baslik, "Yazılım yabancı");
    assert.ok(Object.values(yabanciVerisi.sonuclar).flat().every(x => x.dersAdi === "Yazılım yabancı"));
    const limitli = await buscar("deneme", "dersler");
    assert.equal(limitli.gosterilen, 5);
    assert.deepEqual(limitli.sonuclar.dersler.map(x => x.baslik), ["Deneme 1", "Deneme 2", "Deneme 3", "Deneme 4", "Deneme 5"]);
    assert.equal((await buscar(".*")).gosterilen, 1);
    assert.equal((await buscar("benzersiz-bos-sorgu")).gosterilen, 0);
    assert.equal((await buscar("x".repeat(100))).gosterilen, 0);
    for (const q of ["q=x", "q=%20", "q[]=yazilim", "q%5B%24ne%5D=yazilim", "q=yazilim&tur=bilinmiyor",
        "q=yazilim&tur[]=testler", `q=${"x".repeat(101)}`]) await istek(q, 400);
}

test("Arama girdisi Türkçe adları normalize eder ve yalnız basit metin kabul eder", () => {
    assert.deepEqual(aramaGirdisiniDogrula("  İSTATİSTİK "), { sorgu: "istatistik", tur: "tumu" });
    assert.deepEqual(aramaGirdisiniDogrula("ÖĞRENME   ÇALIŞMA", "konular"), { sorgu: "ogrenme calisma", tur: "konular" });
    assert.equal(aramaGirdisiniDogrula({ $ne: "" }), null);
    assert.equal(aramaGirdisiniDogrula("ab", ["testler"]), null);
});

test("Global arama API'si kategorileri, sahipliği, sıralamayı ve projection alanlarını korur", async t => {
    const ortam = veriKur();
    const once = JSON.stringify([...ortam.veriler.values()]);
    const fetchGercek = fetch;
    t.mock.method(globalThis, "fetch", (adres, ayarlar) => {
        assert.equal(new URL(adres).hostname, "127.0.0.1", "Arama dış servise istek göndermemeli.");
        return fetchGercek(adres, ayarlar);
    });
    function uyar(kayit, filtre) {
        return Object.entries(filtre).every(([alan, kosul]) => {
            const deger = kayit[alan];
            if (kosul?.$in) return kosul.$in.some(aday => ayni(aday, deger));
            if (Object.hasOwn(Object(kosul), "$ne")) return deger !== kosul.$ne;
            if (kosul?.$gte) return deger >= kosul.$gte;
            return ayni(kosul, deger);
        });
    }
    for (const [model, kayitlar] of ortam.veriler) {
        if (model === Kullanici) {
            t.mock.method(model, "findById", id => ({ select: async () => kayitlar.find(kayit => ayni(kayit._id, id)) }));
            continue;
        }
        t.mock.method(model, "find", filtre => {
            assert.ok(filtre.kullaniciId);
            if (model !== Ders) assert.ok(filtre.dersId.$in.length);
            const sonuc = kayitlar.filter(kayit => uyar(kayit, filtre));
            return {
                select(alanlar) { assert.doesNotMatch(alanlar, /(?:^| )(?:sorular|icerik|notlar)(?: |$)/); return this; },
                maxTimeMS(ms) { assert.ok(ms <= 5000); return this; },
                lean() { return this; },
                cursor() { return (async function* () { yield* sonuc; })(); },
                then(resolve, reject) { return Promise.resolve(sonuc).then(resolve, reject); },
            };
        });
        t.mock.method(model, "updateOne", () => assert.fail("Arama salt okunur olmalı."));
    }
    await sonucKontrolleri(await testApi(t, ortam.sahip), ortam);
    assert.equal(JSON.stringify([...ortam.veriler.values()]), once);
});

const mongoUri = process.env.MONGODB_ARAMA_TEST_URI?.trim();
test("Gerçek MongoDB'de Global Arama Türkçe eşleşme, erişim ve salt okunurluk", {
    skip: !mongoUri && "İzole MongoDB için MONGODB_ARAMA_TEST_URI gerekli.", timeout: 25_000,
}, async t => {
    assert.notEqual(mongoUri, process.env.MONGODB_URI?.trim(), "Uygulama bağlantısı yerine ayrı bir test bağlantısı kullanılmalı.");
    const dbName = `studyai_global_arama_test_${id()}`;
    try {
        await mongoose.connect(mongoUri, { dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 5000 });
    } catch {
        assert.fail("İzole MongoDB bağlantısı kurulamadı.");
    }
    t.after(async () => {
        try {
            assert.equal(mongoose.connection.name, dbName);
            await mongoose.connection.dropDatabase();
        } finally {
            await mongoose.disconnect();
        }
    });
    const ortam = veriKur();
    for (const [model, kayitlar] of ortam.veriler) {
        await model.createCollection();
        await model.createIndexes();
        await model.collection.insertMany(kayitlar);
    }
    const goruntu = () => Promise.all([...ortam.veriler.keys()].map(model => model.collection.find({}).sort({ _id: 1 }).toArray()));
    const once = await goruntu();
    await sonucKontrolleri(await testApi(t, ortam.sahip), ortam);
    assert.deepEqual(await goruntu(), once);
});
