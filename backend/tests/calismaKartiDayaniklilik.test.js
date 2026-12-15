import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { dersGeneliKartlariOlustur } from "../services/dersKartService.js";
import { calismaKartlariDurumunuGetir, calismaKartiDurumuGuncelle } from "../services/calismaKartiService.js";

import { kartUretimOrtami as kur } from "./helpers/kartUretimOrtami.js";

test("bütün ders tek üretimle kaydedilir; ikinci çağrı tekrar Gemini isteği göndermez", async () => {
    const x = kur();
    const ilk = await dersGeneliKartlariOlustur(x.args, x.deps);
    assert.equal(ilk.tamamlandi, true);
    assert.equal(ilk.kartlar.length, 2);
    assert.equal(ilk.toplamGrupSayisi, 1);
    assert.equal(x.cagrilar.length, 1);
    assert.equal(x.getYazmaSayisi(), 1);
    assert.equal(x.cagrilar[0].dersAdi, "Uygulamalı Veri Bilimi");
    assert.deepEqual(ilk.kartlar.map((k) => k.konuId), ["sub-1", "sub-2"]);
    assert.deepEqual(ilk.kartlar.map((k) => k.kaynaklar[0].kod), ["K1", "K2"]);
    for (const sorgu of x.sorgular) {
        assert.equal(sorgu.kullaniciId, x.args.kullaniciId);
        assert.equal(sorgu.dersId, x.args.dersId);
    }
    assert.deepEqual(x.sorgular[1].$or, [{ materyalId: x.parcalar[0].materyalId, islemeId: x.parcalar[0].islemeId }]);
    const ikinci = await dersGeneliKartlariOlustur(x.args, x.deps);
    assert.equal(ikinci.yeniKartSayisi, 0);
    assert.equal(x.cagrilar.length, 1);
    assert.equal((await calismaKartlariDurumunuGetir(x.args, x.deps)).kartlar.length, 2);
});

test("büyük derste her grup bir kez üretilir; üretim sürerken hiçbir kart gösterilmez", async () => {
    let x;
    x = kur({ buyuk: true, uret: async ({ grup }) => {
        const durum = await calismaKartlariDurumunuGetir(x.args, x.deps);
        assert.deepEqual(durum.kartlar, []);
        assert.equal(durum.uretimSuruyor, true);
        assert.equal(durum.tamamlandi, false);
        return { kartlar: [{ soru: "Grup " + grup.sira, cevap: "Yanıt",
            konuId: grup.kaynaklar[0].konuIds[0],  }] };
    } });
    const sonuc = await dersGeneliKartlariOlustur(x.args, x.deps);
    assert.equal(sonuc.toplamGrupSayisi, 2);
    assert.equal(x.cagrilar.length, 2);
    assert.equal((await calismaKartlariDurumunuGetir(x.args, x.deps)).kartlar.length, 2);
});

test("başarısız büyük derste ara kayıtlar gizlidir; yeniden başlatılınca yalnız eksik grup üretilir", async () => {
    let hataVer = true;
    const x = kur({ buyuk: true, uret: async ({ grup }) => {
        if (grup.sira === 2 && hataVer) throw Object.assign(new Error("Geçici hata"), { status: 503 });
        return { kartlar: [{ soru: "Grup " + grup.sira, cevap: "Yanıt",
            konuId: grup.kaynaklar[0].konuIds[0],  }] };
    } });
    assert.equal((await dersGeneliKartlariOlustur(x.args, x.deps)).tamamlandi,false);
    assert.equal(x.kartlar.length, 1);
    assert.equal(x.ders.kartUretimToken, null);
    assert.deepEqual((await calismaKartlariDurumunuGetir(x.args, x.deps)).kartlar, []);
    hataVer = false;
    const sonuc = await dersGeneliKartlariOlustur(x.args, x.deps);
    assert.equal(sonuc.tamamlandi, true);
    assert.equal(sonuc.kartlar.length, 2);
    assert.deepEqual(x.cagrilar.map((c) => c.grup.sira).sort(), [1, 2, 2]);
});

test("mevcut kartın yıldızı, görülme durumu ve zorluk geçmişi yeniden kayıtta korunur", async () => {
    const eski = { _id: new mongoose.Types.ObjectId(), konuId: "sub-1", konuBasligi: "Veri",
        soru: "Kaynak K1 nedir?", cevap: "Önceden kaydedilmiş yanıt", goruldu: true, yildizli: true, zorluk: "zor",
        soruKimligi: createHash("sha256").update("Kaynak K1 nedir?".toLocaleLowerCase("tr-TR")).digest("hex") };
    const x = kur({ kayitli: [eski] });
    const sonuc = await dersGeneliKartlariOlustur(x.args, x.deps);
    assert.equal(sonuc.kartlar.length, 2);
    assert.equal(sonuc.yeniKartSayisi, 1);
    assert.strictEqual(sonuc.kartlar[0], eski);
    assert.equal(eski.goruldu, true);
    assert.equal(eski.yildizli, true);
    assert.equal(eski.zorluk, "zor");
    assert.equal(eski.cevap, "Önceden kaydedilmiş yanıt");
});

test("yeni materyal metniyle üretimde eski kartlar silinmez", async () => {
    const x = kur();
    await dersGeneliKartlariOlustur(x.args, x.deps);
    x.parcalar[0].icerik += " Yeni kavram.";
    const sonuc = await dersGeneliKartlariOlustur(x.args, x.deps);
    assert.equal(sonuc.tamamlandi, true);
    assert.equal(x.cagrilar.length, 2);
    assert.equal(x.kartlar.length, 2);
});

test("geçersiz konu kimliği geçerli kartları engellemez; ek AI çağrısı yoktur",async()=>{
    const x=kur({uret:async()=>({kartlar:[
        {soru:"Geçerli?",cevap:"Yanıt",konuId:"sub-1"},
        {soru:"Geçersiz?",cevap:"Yanıt",konuId:"uydurma"},
    ]})});
    const sonuc=await dersGeneliKartlariOlustur(x.args,x.deps);
    assert.equal(sonuc.tamamlandi,true);
    assert.equal(sonuc.kartlar.length,1);
    assert.equal(sonuc.gecersizKartSayisi,1);
    assert.equal(x.cagrilar.length,1);
});

test("konu haritası eksikse AI çağrısı, sınıflandırma ve kayıt yapılmaz", async () => {
    const x = kur();
    x.harita.parcaAtamaSurumu = 0;
    await assert.rejects(dersGeneliKartlariOlustur(x.args, x.deps), { kod: "KART_KONU_KAYNAGI_EKSIK" });
    assert.equal(x.cagrilar.length, 0);
    assert.equal(x.getYazmaSayisi(), 0);
    assert.equal(x.ders.kartUretimToken, null);
});

test("kayıt hatasında tamamlandı işareti açılmaz ve kartlar sunulmaz", async () => {
    const x = kur();
    x.deps.KartModel.bulkWrite = async () => { throw new Error("DB yazılamadı"); };
    assert.equal((await dersGeneliKartlariOlustur(x.args, x.deps)).tamamlandi,false);
    assert.equal(x.ders.kartDersTamamlandi, false);
    assert.equal(x.ders.kartDersIslenenGrupImzalari.length, 0);
    assert.deepEqual((await calismaKartlariDurumunuGetir(x.args, x.deps)).kartlar, []);
});

test("kilit kaybedilince kartlar kaydedilmez", async () => {
    let x;
    x = kur({ uret: async () => {
        x.ders.kartUretimToken = new mongoose.Types.ObjectId();
        return { kartlar: [{ soru: "Soru", cevap: "Yanıt", konuId: "sub-1", kaynakKodlari: ["P1"] }] };
    } });
    await assert.rejects(dersGeneliKartlariOlustur(x.args, x.deps), { status:409 });
    assert.equal(x.getYazmaSayisi(), 0);
});

test("öğrenci kart durumunu güncelleyebilir", async () => {
    const x = kur();
    const sonuc = await dersGeneliKartlariOlustur(x.args, x.deps);
    const kartId = sonuc.kartlar[0]._id;
    const yeni = await calismaKartiDurumuGuncelle({ ...x.args, kartId, goruldu: true, zorluk: "zor", surum: 0 }, x.deps);
    assert.equal(yeni.goruldu, true);
    assert.equal(yeni.zorluk, "zor");
    await assert.rejects(calismaKartiDurumuGuncelle({ ...x.args, kartId, zorluk: "gecersiz" }, x.deps), { status: 400 });
});
