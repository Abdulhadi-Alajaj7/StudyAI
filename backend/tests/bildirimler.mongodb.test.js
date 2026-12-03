import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as bekle } from "node:timers/promises";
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
import { eskiSinavHatirlaticisiniTemizle } from "../scripts/eski_sinav_hatirlaticisini_temizle.mjs";
import { istanbulGunBaslangici } from "../services/aralikliTekrarService.js";
import {
    bildiriminOkunmaDurumunuDegistir, bildirimleriGetir, bildirimleriSenkronizeEt,
} from "../services/bildirimService.js";
import { calismaKartiDurumuGuncelle } from "../services/calismaKartiService.js";
import { gorevTamamlanmasiniKontrolEt, planGetir } from "../services/calismaPlaniService.js";
import { sinavGuncelle, sinavOlustur, sinavSil } from "../services/sinavService.js";
import { planGunu } from "../utils/calismaPlaniOnceligi.js";

const uri = process.env.MONGODB_TEST_URI?.trim();
const id = () => new mongoose.Types.ObjectId();
const ayni = (a, b) => String(a) === String(b);
const simdi = new Date();
const bugun = planGunu(simdi);
const gunAni = fark => new Date(istanbulGunBaslangici(simdi, fark).getTime() + 12 * 60 * 60_000);
const tarih = fark => planGunu(gunAni(fark));
const gunMs = 86_400_000;

async function hesapOlustur() {
    const kullaniciId = id();
    await Kullanici.collection.insertOne({
        _id: kullaniciId, kullaniciAdi: "İzole Öğrenci", email: `${kullaniciId}@example.test`, emailDogrulandi: true,
    });
    return kullaniciId;
}

const dersOlustur = (kullaniciId, dersAdi = "İzole Ders") => Ders.create({ kullaniciId, dersAdi, materyallerOnaylandi: true });
const sinavVerisi = (ders, veri = {}) => ({ dersId: String(ders._id), tur: "final", tarih: bugun, saat: "09:15", ...veri });

async function haritaOlustur(ders) {
    return KonuHaritasi.create({
        dersId: ders._id, kullaniciId: ders.kullaniciId, durum: "hazir",
        anaKonular: [{ konuId: "ana", baslik: "Ana konu", altKonular: [{ konuId: "alt", baslik: "Alt konu" }] }],
    });
}

const gorev = (ders, tur, durum, ek = {}) => ({ dersId: ders._id, konuId: "ana", tur, durum, ...ek });

const planOlustur = (ders, gorevler) => GunlukPlan.create({
    kullaniciId: ders.kullaniciId, dersId: ders._id, dersAdi: ders.dersAdi, konuId: "ana",
    konuAdi: "Ana konu", gerekce: "İzole test", kapsam: "ana", gun: bugun, aktifDersGunu: bugun, gorevler,
});

const kartOlustur = (ders, sonrakiTekrarTarihi = gunAni(-1)) => CalismaKarti.create({
    kullaniciId: ders.kullaniciId, dersId: ders._id, konuId: "alt",
    soru: "İzole soru", cevap: "İzole yanıt", uretimYontemi: "genel", kaynaklar: [], sonrakiTekrarTarihi,
});

test("Bildirimler gerçek MongoDB replica set entegrasyonu", {
    skip: !uri && "İzole replica set için MONGODB_TEST_URI gerekli.", timeout: 210_000,
}, async t => {
    assert.notEqual(uri, process.env.MONGODB_URI?.trim(), "Uygulama bağlantısı yerine ayrı bir test bağlantısı kullanılmalı.");
    const dbName = `studyai_bildirim_test_${id()}`;
    const modeller = [Bildirim, CalismaKarti, Ders, GunlukPlan, KonuHaritasi, Kullanici, Sinav];
    try {
        await mongoose.connect(uri, { dbName, autoCreate: false, autoIndex: false, maxPoolSize: 30, serverSelectionTimeoutMS: 5000 });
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
    const topoloji = await mongoose.connection.db.admin().command({ hello: 1 });
    assert.ok(topoloji.setName || topoloji.msg === "isdbgrid", "Transaction testi replica set veya kümelenmiş MongoDB gerektirir.");
    for (const model of modeller) {
        await model.createCollection();
        await model.createIndexes();
    }

    const jwtOnceki = process.env.JWT_SECRET;
    const jwtAnahtari = process.env.JWT_SECRET = String(id());
    const app = express();
    app.use(express.json());
    app.use("/bildirimler", bildirimRoutes);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
        if (jwtOnceki === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = jwtOnceki;
        await new Promise(resolve => server.close(resolve));
    });
    const adres = `http://127.0.0.1:${server.address().port}/bildirimler`;
    async function istek(kullaniciId, method = "GET", yol = "", body, beklenen = 200) {
        const cevap = await fetch(adres + yol, {
            method, headers: {
                Authorization: `Bearer ${jwt.sign({ id: String(kullaniciId) }, jwtAnahtari)}`,
                "Content-Type": "application/json",
            }, body: JSON.stringify(body),
        });
        const veri = await cevap.json();
        assert.equal(cevap.status, beklenen, veri.hata);
        return veri;
    }

    await t.test("Dört bildirim indeksi ve MongoDB unique kısıtları", async () => {
        const indeksler = await Bildirim.collection.indexes();
        const indeks = alanlar => indeksler.find(({ key }) => JSON.stringify(key) === JSON.stringify(alanlar));
        assert.equal(indeks({ kullaniciId: 1, bildirimAnahtari: 1 }).unique, true);
        const kaynakIndeksi = indeks({ kullaniciId: 1, tur: 1, kaynakId: 1 });
        assert.equal(kaynakIndeksi.unique, true);
        assert.deepEqual(kaynakIndeksi.partialFilterExpression, { aktif: true });
        assert.ok(indeks({ kullaniciId: 1, aktif: 1, gecerlilikTarihi: 1 }));
        assert.equal(indeks({ temizlemeTarihi: 1 }).expireAfterSeconds, 0);
        const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
        await sinavOlustur(kullaniciId, sinavVerisi(ders));
        await bildirimleriSenkronizeEt(kullaniciId, simdi);
        const { _id, ...kayit } = await Bildirim.collection.findOne({ kullaniciId });
        assert.ok(_id);
        await assert.rejects(Bildirim.collection.insertOne({ ...kayit, kaynakId: id() }), { code: 11000 });
        await assert.rejects(Bildirim.collection.insertOne({ ...kayit, bildirimAnahtari: "ayni-aktif-kaynak" }), { code: 11000 });
        await Bildirim.collection.insertOne({ ...kayit, bildirimAnahtari: "pasif-kaynak", aktif: false });
        assert.equal(await Bildirim.countDocuments({ kullaniciId, aktif: true }), 1);
    });

    await t.test("Seçilen sınav aralığı, kaçırılan gün, eski aşama ve atomik sınav günü geçişi", async () => {
        const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
        const veri = sinavVerisi(ders, { tarih: tarih(5), hatirlaticiGun: 3, hatirlaticiAktif: false });
        const sinav = await sinavOlustur(kullaniciId, veri);
        const hamSinav = await Sinav.collection.findOne({ _id: sinav._id });
        assert.equal(hamSinav.hatirlaticiGun, 3);
        assert.equal(Object.hasOwn(hamSinav, "hatirlaticiAktif"), false);
        await assert.rejects(sinavGuncelle(kullaniciId, String(sinav._id), { ...veri, hatirlaticiGun: 4 }), { durum: 400 });
        const filtre = { kullaniciId, kaynakId: sinav._id };
        const eski = await Bildirim.create({
            ...filtre, dersId: ders._id, tur: "sinav", tarih: veri.tarih, baslik: "Eski aşama", mesaj: "Eski zamanlama",
            bildirimAnahtari: `sinav:${sinav._id}:${veri.tarih}:7`,
            gecerlilikTarihi: gunAni(2), temizlemeTarihi: gunAni(32),
        });
        assert.deepEqual((await bildirimleriSenkronizeEt(kullaniciId, gunAni(1))).bildirimler, []);
        assert.equal((await Bildirim.findById(eski._id)).aktif, false);
        const [tamGun] = (await bildirimleriSenkronizeEt(kullaniciId, gunAni(2))).bildirimler;
        assert.match(tamGun.mesaj, /3 gün kaldı/);
        await bildiriminOkunmaDurumunuDegistir(kullaniciId, tamGun._id, true, gunAni(2));
        const [ertesi] = (await bildirimleriSenkronizeEt(kullaniciId, gunAni(3))).bildirimler;
        assert.ok(ayni(tamGun._id, ertesi._id));
        assert.match(ertesi.mesaj, /2 gün kaldı/);
        assert.deepEqual(ertesi.okunmaTarihi, gunAni(2));
        const [bugunku] = (await bildirimleriSenkronizeEt(kullaniciId, gunAni(5))).bildirimler;
        assert.equal(bugunku.baslik, "Bugün sınavın var!");
        assert.match(bugunku.mesaj, /09:15/);
        assert.equal(bugunku.okundu, false);
        assert.ok(!ayni(tamGun._id, bugunku._id));
        assert.equal((await Bildirim.findById(tamGun._id)).aktif, false);
        assert.equal(await Bildirim.countDocuments({ ...filtre, aktif: true }), 1);
        const yeniTarih = tarih(7);
        await sinavGuncelle(kullaniciId, String(sinav._id), { ...veri, tarih: yeniTarih, hatirlaticiGun: 1 });
        assert.equal((await bildirimleriSenkronizeEt(kullaniciId, gunAni(5))).bildirimler.length, 0);
        await sinavGuncelle(kullaniciId, String(sinav._id), { ...veri, tarih: yeniTarih, hatirlaticiGun: 3 });
        assert.match((await bildirimleriSenkronizeEt(kullaniciId, gunAni(5))).bildirimler[0].mesaj, /2 gün/);
        await sinavSil(kullaniciId, String(sinav._id));
        assert.equal((await bildirimleriSenkronizeEt(kullaniciId, gunAni(5))).bildirimler.length, 0);
        assert.equal(await Bildirim.countDocuments({ ...filtre, aktif: true }), 0);
        const eskiSinavId = id();
        await Sinav.collection.insertOne({ _id: eskiSinavId, kullaniciId, ...sinavVerisi(ders), dersId: ders._id,
            tarih: tarih(7), hatirlaticiGun: null, hatirlaticiAktif: false });
        assert.equal((await bildirimleriSenkronizeEt(kullaniciId, gunAni(5))).bildirimler.length, 0);
        assert.equal((await bildirimleriSenkronizeEt(kullaniciId, gunAni(6))).bildirimler[0].baslik, "Yarın sınavın var!");
    });

    await t.test("On eşzamanlı HTTP senkronizasyonu, okunma yarışı ve hesap izolasyonu", async () => {
        const kullaniciId = await hesapOlustur(), diger = await hesapOlustur();
        const ders = await dersOlustur(kullaniciId), yabanciDers = await dersOlustur(diger);
        const sinav = await sinavOlustur(kullaniciId, sinavVerisi(ders));
        await sinavOlustur(diger, sinavVerisi(yabanciDers));
        const yanitlar = await Promise.all(Array.from({ length: 10 }, () => istek(kullaniciId, "POST", "/senkronize")));
        const kayitId = yanitlar[0].bildirimler[0]._id;
        assert.ok(yanitlar.every(({ bildirimler, okunmamisSayisi }) =>
            okunmamisSayisi === 1 && bildirimler.length === 1 && bildirimler[0]._id === kayitId));
        assert.equal(await Bildirim.countDocuments({ kullaniciId, kaynakId: sinav._id }), 1);
        assert.equal(await Bildirim.countDocuments({ kullaniciId, kaynakId: sinav._id, aktif: true }), 1);
        await sinavGuncelle(kullaniciId, String(sinav._id), sinavVerisi(ders, { saat: "14:00" }));
        const [okunma] = await Promise.all([
            istek(kullaniciId, "PATCH", `/${kayitId}/okundu`, { okundu: true }),
            istek(kullaniciId, "POST", "/senkronize"),
        ]);
        const okunmaAni = okunma.bildirimler[0].okunmaTarihi;
        assert.ok(okunmaAni);
        const kalici = await istek(kullaniciId, "POST", "/senkronize");
        assert.equal(kalici.okunmamisSayisi, 0);
        assert.equal(kalici.bildirimler[0].okunmaTarihi, okunmaAni);
        assert.match(kalici.bildirimler[0].mesaj, /14:00/);
        assert.equal((await istek(diger)).bildirimler.length, 0);
        await istek(diger, "PATCH", `/${kayitId}/okundu`, { okundu: false }, 404);
        assert.equal((await istek(diger, "POST", "/senkronize")).okunmamisSayisi, 1);
        assert.equal((await istek(kullaniciId, "PATCH", `/${kayitId}/okundu`, { okundu: false })).okunmamisSayisi, 1);
        await Bildirim.collection.insertOne({
            ...(await Bildirim.collection.findOne({ _id: new mongoose.Types.ObjectId(kayitId) }, { projection: { _id: 0 } })),
            bildirimAnahtari: "pasif-okunmamis", aktif: false,
        });
        assert.equal((await istek(kullaniciId, "PATCH", "/tumu-okundu")).okunmamisSayisi, 0);
        assert.equal((await istek(diger)).okunmamisSayisi, 1);
        assert.equal((await Bildirim.findOne({ kullaniciId, bildirimAnahtari: "pasif-okunmamis" })).okundu, false);
    });

    await t.test("Kart tekrarlarının ders bazlı sayısı, kapanması, yeniden açılması ve İstanbul gün değişimi", async () => {
        const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
        const ikinci = await dersOlustur(kullaniciId, "İkinci ders");
        const [kart1, kart2] = await Promise.all([kartOlustur(ders), kartOlustur(ders, gunAni(0)), kartOlustur(ikinci)]);
        const bul = sonuc => sonuc.bildirimler.find(kayit => ayni(kayit.dersId, ders._id));
        const ilk = await bildirimleriSenkronizeEt(kullaniciId, gunAni(0));
        assert.equal(ilk.bildirimler.length, 2);
        assert.match(bul(ilk).mesaj, /^2 kart/);
        assert.ok(ayni(bul(await bildirimleriSenkronizeEt(kullaniciId, gunAni(0)))._id, bul(ilk)._id));
        await bildiriminOkunmaDurumunuDegistir(kullaniciId, bul(ilk)._id, true, gunAni(0));
        await CalismaKarti.updateOne({ _id: kart1._id }, { sonrakiTekrarTarihi: gunAni(1) });
        const azalan = bul(await bildirimleriSenkronizeEt(kullaniciId, gunAni(0)));
        assert.match(azalan.mesaj, /^1 kart/);
        assert.equal(azalan.okundu, true);
        await CalismaKarti.updateOne({ _id: kart2._id }, { sonrakiTekrarTarihi: gunAni(1) });
        assert.equal(bul(await bildirimleriSenkronizeEt(kullaniciId, gunAni(0))), undefined);
        await CalismaKarti.updateOne({ _id: kart2._id }, { sonrakiTekrarTarihi: gunAni(0) });
        const yeniden = bul(await bildirimleriSenkronizeEt(kullaniciId, gunAni(0)));
        assert.ok(ayni(yeniden._id, azalan._id));
        assert.equal(yeniden.okundu, false);
        const yeniGun = bul(await bildirimleriSenkronizeEt(kullaniciId, istanbulGunBaslangici(simdi, 1)));
        assert.ok(!ayni(yeniGun._id, yeniden._id));
        assert.equal(yeniGun.tarih, tarih(1));
        assert.match(yeniGun.mesaj, /^2 kart/);
    });

    await t.test("Birden fazla plan, uygun adım sayısı ve tamamlanan veya silinen plan bildirimi", async () => {
        const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
        const ikinci = await dersOlustur(kullaniciId, "İkinci ders");
        await Promise.all([haritaOlustur(ders), haritaOlustur(ikinci)]);
        const plan = await planOlustur(ders, [
            gorev(ders, "ozet", "atlandi"), gorev(ders, "kart", "devam_ediyor"),
            gorev(ders, "yanlis", "bekliyor", { kullanilamaz: true }), gorev(ders, "adaptif", "bekliyor"),
        ]);
        const diger = await planOlustur(ikinci, [gorev(ikinci, "kart", "devam_ediyor")]);
        const sonuc = await bildirimleriSenkronizeEt(kullaniciId, simdi);
        assert.equal(sonuc.bildirimler.length, 2);
        assert.match(sonuc.bildirimler.find(kayit => ayni(kayit.kaynakId, plan._id)).mesaj, /2 adım/);
        await GunlukPlan.deleteOne({ _id: diger._id });
        await GunlukPlan.updateOne({ _id: plan._id }, { $set: { "gorevler.1.durum": "tamamlandi", "gorevler.3.durum": "tamamlandi" } });
        assert.deepEqual((await bildirimleriSenkronizeEt(kullaniciId, simdi)).bildirimler, []);
        assert.equal(await Bildirim.countDocuments({ kullaniciId, aktif: false }), 2);
    });

    await t.test("Plan kart geçişi sıfır, bir, kısmi ve tam değerlendirmede kart geçmişini korur", async t => {
        for (const sayi of [0, 1, 2, 3]) await t.test(`${sayi}/3 gerçek değerlendirme`, async () => {
            const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
            await haritaOlustur(ders);
            const kartlar = await Promise.all(Array.from({ length: 3 }, () => kartOlustur(ders)));
            const baslamaTarihi = istanbulGunBaslangici(simdi);
            const plan = await planOlustur(ders, [
                gorev(ders, "ozet", "tamamlandi"), gorev(ders, "kart", "devam_ediyor", { baslamaTarihi }),
                gorev(ders, "yanlis", "bekliyor"),
            ]);
            for (const kart of kartlar.slice(0, sayi)) {
                await calismaKartiDurumuGuncelle({ kullaniciId, dersId: ders._id, kartId: kart._id,
                    zorluk: "zor", surum: kart.__v });
            }
            const kartFiltre = { kullaniciId };
            const tekrarlarOnce = await CalismaKarti.find(kartFiltre).sort({ _id: 1 }).lean();
            assert.equal(tekrarlarOnce.filter(kart => kart.sonDegerlendirmeTarihi).length, sayi);
            const planBildirimi = sonuc => sonuc.bildirimler.find(kayit => kayit.tur === "calisma_plani");
            assert.match(planBildirimi(await bildirimleriSenkronizeEt(kullaniciId)).mesaj, /2 adım/);
            const [planId, kartGorevId] = [plan._id, plan.gorevler[1]._id].map(String);
            const sonuc = await gorevTamamlanmasiniKontrolEt(kullaniciId, planId, kartGorevId, true);
            assert.equal(sonuc.gorevler[1].durum, sayi ? "tamamlandi" : "atlandi");
            assert.equal(sonuc.gorevler[2].durum, "devam_ediyor");
            assert.equal(sonuc.ilerlenen, 2);
            assert.equal(sonuc.yuzde, 67);
            assert.deepEqual((sonuc.gorevler[1].degerlendirilenIds ?? []).map(String).sort(),
                kartlar.slice(0, sayi).map(kart => String(kart._id)).sort());
            assert.deepEqual(await CalismaKarti.find(kartFiltre).sort({ _id: 1 }).lean(), tekrarlarOnce);
            const yeniden = await planGetir(kullaniciId, planId);
            assert.equal(yeniden.ilerlenen, 2);
            assert.equal(yeniden.gorevler[1].durum, sonuc.gorevler[1].durum);
            assert.equal(yeniden.gorevler[2].durum, "devam_ediyor");
            assert.match(planBildirimi(await bildirimleriSenkronizeEt(kullaniciId)).mesaj, /1 adım/);
        });
    });

    await t.test("Yazma sonrasında enjekte edilen hata transaction'ı bütünüyle geri alır", async alt => {
        const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
        const veri = sinavVerisi(ders, { tarih: tarih(1) });
        const sinav = await sinavOlustur(kullaniciId, veri);
        const [ilk] = (await bildirimleriSenkronizeEt(kullaniciId, gunAni(0))).bildirimler;
        await sinavGuncelle(kullaniciId, String(sinav._id), { ...veri, hatirlaticiGun: 3 });
        const gercekBulk = Bildirim.bulkWrite.bind(Bildirim);
        const hata = new Error("Rollback testi");
        const taklit = alt.mock.method(Bildirim, "bulkWrite", async (islemler, ayarlar) => {
            await gercekBulk(islemler, ayarlar);
            assert.equal(await Bildirim.countDocuments({ kullaniciId }).session(ayarlar.session), 2);
            assert.equal((await Bildirim.findById(ilk._id).session(ayarlar.session)).aktif, false);
            throw hata;
        });
        await assert.rejects(bildirimleriSenkronizeEt(kullaniciId, gunAni(0)), hata);
        taklit.mock.restore();
        assert.equal(await Bildirim.countDocuments({ kullaniciId }), 1);
        assert.equal((await Bildirim.findById(ilk._id)).aktif, true);
        const kalan = await bildirimleriGetir(kullaniciId, gunAni(0));
        assert.equal(kalan.okunmamisSayisi, 1);
        assert.ok(ayni(kalan.bildirimler[0]._id, ilk._id));
        const [yeni] = (await bildirimleriSenkronizeEt(kullaniciId, gunAni(0))).bildirimler;
        assert.ok(!ayni(yeni._id, ilk._id));
        assert.equal(await Bildirim.countDocuments({ kullaniciId, aktif: true }), 1);
    });

    await t.test("TTL süresi dolan kayıtları fiziksel olarak siler, geçerli kayıtları korur", { timeout: 145_000 }, async () => {
        const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
        const eski = new Date(Date.now() - 31 * gunMs), doldu = new Date(Date.now() - gunMs);
        const saklanacak = new Date(Date.now() + gunMs);
        const tarihli = (bildirimAnahtari, aktif, gecerlilikTarihi, temizlemeTarihi) => ({
            kullaniciId, dersId: ders._id, kaynakId: id(), tur: "sinav", tarih: bugun, aktif,
            bildirimAnahtari, gecerlilikTarihi, temizlemeTarihi, baslik: "TTL örneği", mesaj: "İzole kayıt",
        });
        await Bildirim.create([
            tarihli("pasif-suresi-dolmus", false, eski, doldu),
            tarihli("pasif-suresi-devam-eden", false, doldu, saklanacak),
            tarihli("gecerli-aktif", true, saklanacak, new Date(Date.now() + 31 * gunMs)),
            tarihli("dogal-suresi-dolmus", true, eski, doldu),
        ]);
        const son = Date.now() + 135_000;
        const fizikselSuresiDolanlar = { kullaniciId, temizlemeTarihi: { $lt: new Date() } };
        while (Date.now() < son && await Bildirim.countDocuments(fizikselSuresiDolanlar)) await bekle(500);
        const kalan = await Bildirim.find({ kullaniciId }).sort({ bildirimAnahtari: 1 }).distinct("bildirimAnahtari");
        assert.deepEqual(kalan.sort(), ["gecerli-aktif", "pasif-suresi-devam-eden"]);
    });

    await t.test("Eski alan sayımı salt okunur, uygulama yalnızca o alanı siler ve tekrar çalıştırılabilir", async () => {
        const kullaniciId = await hesapOlustur(), ders = await dersOlustur(kullaniciId);
        const filtre = { kullaniciId };
        const temel = { kullaniciId, dersId: ders._id, tarih: bugun, tur: "vize", notlar: "Korunacak not", updatedAt: simdi };
        await Sinav.collection.insertMany([
            { ...temel, hatirlaticiGun: 7, hatirlaticiAktif: true },
            { ...temel, hatirlaticiGun: null, hatirlaticiAktif: false },
            { ...temel, hatirlaticiGun: 1 },
        ]);
        const once = await Sinav.collection.find(filtre).sort({ _id: 1 }).toArray();
        const sayim = await eskiSinavHatirlaticisiniTemizle(Sinav.collection);
        assert.ok(sayim.etkilenecek >= 2);
        assert.equal(sayim.degistirilen, 0);
        assert.deepEqual(await Sinav.collection.find(filtre).sort({ _id: 1 }).toArray(), once);
        assert.deepEqual(await eskiSinavHatirlaticisiniTemizle(Sinav.collection, { uygula: true }),
            { etkilenecek: sayim.etkilenecek, degistirilen: sayim.etkilenecek });
        const beklenen = once.map(({ hatirlaticiAktif, ...kayit }) => kayit);
        assert.deepEqual(await Sinav.collection.find(filtre).sort({ _id: 1 }).toArray(), beklenen);
        assert.deepEqual(await eskiSinavHatirlaticisiniTemizle(Sinav.collection, { uygula: true }),
            { etkilenecek: 0, degistirilen: 0 });
    });
});
