import assert from "node:assert/strict";
import { test } from "node:test";
import Ders from "../models/Ders.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Test from "../models/Test.js";
import CalismaKarti from "../models/CalismaKarti.js";
import { dersOlustur, dersGuncelle } from "../controllers/dersController.js";
import { dersAdiAnahtariniOlustur } from "../utils/dersDogrulama.js";
import { dersKartiIstatistikleriniGetir } from "../services/dersKartiIstatistikService.js";
import { dersGenelBakisiniGetir } from "../services/dersGenelBakisService.js";

const id = n => String(n).padStart(24, "0");
const kullaniciId = id(1), digerKullanici = id(2);
const yanit = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(veri) { this.body = veri; return this; }
});
const eslesir = (kayit, filtre) => Object.entries(filtre).every(([alan, deger]) => {
    if (alan === "sorular.konuId") return kayit.sorular.some(soru => deger.$in.includes(soru.konuId));
    if (deger?.$exists !== undefined) return Object.hasOwn(kayit, alan) === deger.$exists;
    if (deger?.$ne !== undefined) return kayit[alan] !== deger.$ne;
    if (deger?.$in) return deger.$in.includes(kayit[alan]);
    return kayit[alan] === deger;
});
const zincir = (sonuc) => ({
    select() { return this; }, lean() { return this; },
    sort() {
        sonuc.sort((a, b) => b.tamamlanmaTarihi - a.tamamlanmaTarihi || b._id.localeCompare(a._id));
        return this;
    },
    then(resolve, reject) { return Promise.resolve(sonuc).then(resolve, reject); },
    cursor() { return { async *[Symbol.asyncIterator]() { yield* sonuc; }, async close() {} }; }
});

test("Türkçe ders adı anahtarı, boşluklar ve Unicode", () => {
    assert.equal(dersAdiAnahtariniOlustur("  MATEMATİK\t  I   "), "matematik ı");
    assert.equal(dersAdiAnahtariniOlustur(" I\u0307statistik "), dersAdiAnahtariniOlustur("istatistik"));
    assert.equal(dersAdiAnahtariniOlustur("IŞIK"), "ışık");
    assert.notEqual(dersAdiAnahtariniOlustur("ISIK"), dersAdiAnahtariniOlustur("İSİK"));
    assert.notEqual(dersAdiAnahtariniOlustur("Matematik"), dersAdiAnahtariniOlustur("Matematik 2"));
    const indeks = Ders.schema.indexes().find(([alanlar]) => alanlar.dersAdiAnahtari);
    assert.deepEqual(indeks[0], { kullaniciId: 1, dersAdiAnahtari: 1 });
    assert.equal(indeks[1].unique, true);
    assert.deepEqual(indeks[1].partialFilterExpression, { dersAdiAnahtari: { $type: "string" } });
});

test("oluşturma ve düzenleme aynı benzersizlik kurallarını uygular; eski veriler yerinde kalır", async t => {
    const eski = { _id: id(7), kullaniciId, dersAdi: "Matematik", aciklama: "a".repeat(70), donem: "2026-2027 Güz Dönemi" };
    // Önceden çakışan kayıtlarda anahtar otomatik doldurulmaz.
    const digerEski = { ...eski, _id: id(8), dersAdi: "matematik" };
    const kayitlar = [eski, digerEski];
    let hazir = false;
    const benzersiz = anahtarli => {
        assert.equal(hazir, true);
        if (kayitlar.some(k => k._id !== anahtarli._id && k.kullaniciId === anahtarli.kullaniciId &&
            k.dersAdiAnahtari === anahtarli.dersAdiAnahtari)) {
            throw Object.assign(new Error("duplicate key"), { code: 11000 });
        }
    };
    t.mock.method(Ders, "init", async () => { hazir = true; });
    t.mock.method(Ders, "find", filtre => zincir(kayitlar.filter(k => eslesir(k, filtre))));
    t.mock.method(Ders, "findOne", filtre => zincir(kayitlar.find(k => eslesir(k, filtre))));
    t.mock.method(Ders, "create", async veri => {
        await Promise.resolve();
        const belge = new Ders({ ...veri, _id: id(100 + kayitlar.length) });
        const kayit = belge.toObject();
        kayit._id = String(kayit._id);
        kayit.kullaniciId = String(kayit.kullaniciId);
        benzersiz(kayit);
        kayitlar.push(kayit);
        return belge;
    });
    t.mock.method(Ders, "findOneAndUpdate", async (filtre, { $set }) => {
        const kayit = kayitlar.find(k => eslesir(k, filtre));
        if (!kayit) return null;
        if ($set.dersAdiAnahtari) benzersiz({ ...kayit, ...$set });
        Object.assign(kayit, $set);
        return kayit;
    });
    const ekle = (body, sahip = kullaniciId) => dersOlustur({ body, user: { _id: sahip } }, yanit());
    const guncelle = (kimlik, body) => dersGuncelle({ body, params: { id: kimlik }, user: { _id: kullaniciId } }, yanit());

    const eskiCakisma = await ekle({ dersAdi: "  MATEMATİK " });
    assert.equal(eskiCakisma.statusCode, 409);
    assert.equal(eskiCakisma.body.hata, "Bu isimde bir dersiniz zaten mevcut.");
    assert.equal((await ekle({ dersAdi: "Matematik" }, digerKullanici)).statusCode, 201);
    assert.equal((await ekle({ dersAdi: "Matematik 2", aciklama: "x".repeat(49), donem: "Bahar Dönemi" })).statusCode, 201);
    const a = await Promise.all([
        ekle({ dersAdi: "İşletim   Sistemleri", aciklama: "x".repeat(50), donem: "Güz Dönemi" }),
        ekle({ dersAdi: " I\u0307ŞLETİM SİSTEMLERİ ", donem: "Bahar Dönemi" })
    ]);
    assert.deepEqual(a.map(x => x.statusCode).sort(), [201, 409]);
    assert.equal(a[0].body.ders.dersAdi, "İşletim   Sistemleri");
    assert.equal(a[0].body.ders.dersAdiAnahtari, undefined);
    assert.equal(a[0].body.ders.donem, "Güz Dönemi");
    assert.equal((await ekle({ dersAdi: "Uzun", aciklama: "x".repeat(51) })).body.hata, "Ders açıklaması en fazla 50 karakter olabilir.");
    assert.equal((await ekle({ dersAdi: "Geçersiz", donem: "2026-2027 Bahar Dönemi" })).statusCode, 400);
    assert.equal((await guncelle(eski._id, { dersAdi: eski.dersAdi, donem: eski.donem, aciklama: eski.aciklama, renk: "mor" })).statusCode, 200);
    assert.equal(eski.aciklama.length, 70);
    assert.equal(eski.donem, "2026-2027 Güz Dönemi");
    assert.equal(eski.dersAdiAnahtari, undefined);
    assert.equal(digerEski.dersAdi, "matematik");
    assert.equal((await guncelle(eski._id, { dersAdi: "matematik   2" })).statusCode, 409);
    assert.equal((await guncelle(eski._id, { aciklama: "y".repeat(51) })).statusCode, 400);
    assert.equal((await guncelle(eski._id, { donem: "Yaz Dönemi" })).statusCode, 400);
    assert.equal((await guncelle(eski._id, { aciklama: "y".repeat(50), donem: "Bahar Dönemi" })).statusCode, 200);
    assert.equal(eski.aciklama.length, 50);
    assert.equal(eski.donem, "Bahar Dönemi");
});

test("kart listesi ders başına sorgu açmadan Genel Bakış ile aynı kapsamı ve hâkimiyet yüzdesini kullanır", async t => {
    const dersler = [ { _id: id(7), kullaniciId }, { _id: id(8), kullaniciId, kartDersOtomatikAktif: true } ];
    const haritalar = dersler.map(d => ({ dersId: d._id, kullaniciId, durum: "hazir",
        anaKonular: [{ altKonular: [{ konuId: "alt" }] }] }));
    const test = (n, dersId, dogru, alanlar = {}) => ({
        _id: id(n), dersId, kullaniciId, durum: "tamamlandi", tamamlanmaTarihi: new Date(n),
        sonuc: { dogruSayisi: dogru, yanlisSayisi: 5 - dogru, bosSayisi: 0 },
        sorular: Array.from({ length: 5 }, (_, i) => ({
            _id: id(n * 10 + i), konuId: "alt", dogruCevap: "A", ogrenciCevabi: i < dogru ? "A" : "B"
        })), ...alanlar
    });
    const testler = [test(1, id(7), 3), test(2, id(8), 0, { kaynak: "adaptif" }),
        test(3, id(7), 5, { kaynak: "tekrar" }), test(4, id(8), 5, { durum: "devam_ediyor" }),
        test(5, id(7), 5, { kullaniciId: digerKullanici })];
    const kartlar = [{ dersId: id(7), kullaniciId }, { dersId: id(7), kullaniciId: digerKullanici }, { dersId: id(8), kullaniciId }];
    t.mock.method(Ders, "findOne", f => zincir(dersler.find(k => eslesir(k, f))));
    const haritaTaramasi = t.mock.method(KonuHaritasi, "find", f => zincir(haritalar.filter(k => eslesir(k, f))));
    t.mock.method(KonuHaritasi, "findOne", f => zincir(haritalar.find(k => eslesir(k, f))));
    const testTaramasi = t.mock.method(Test, "find", f => zincir(testler.filter(k => eslesir(k, f))));
    const kartTaramasi = t.mock.method(CalismaKarti, "aggregate", async ([{ $match }]) =>
        $match.dersId.$in.map(_id => ({ _id, sayi: kartlar.filter(k => k.dersId === _id && eslesir(k, $match)).length })));
    t.mock.method(CalismaKarti, "find", f => zincir(kartlar.filter(k => eslesir(k, f))));
    const istatistikler = await dersKartiIstatistikleriniGetir(kullaniciId, dersler);
    assert.deepEqual([haritaTaramasi.mock.callCount(), testTaramasi.mock.callCount(), kartTaramasi.mock.callCount()], [1, 2, 1]);
    for (const ders of dersler) {
        const kart = istatistikler.get(ders._id);
        const genel = await dersGenelBakisiniGetir({ kullaniciId, dersId: ders._id });
        assert.deepEqual(kart.genelHakimiyet, genel.genelHakimiyet);
        assert.equal(kart.testSayisi, 1);
        assert.equal(kart.testSayisi, genel.tamamlananTestSayisi);
        assert.equal(kart.kartSayisi, genel.kartlar.toplam);
        assert.equal(kart.konuSayisi, 1);
    }
    assert.equal(istatistikler.get(id(7)).genelHakimiyet.yuzde, 60);
    assert.equal(istatistikler.get(id(8)).genelHakimiyet.yuzde, 0);
});
