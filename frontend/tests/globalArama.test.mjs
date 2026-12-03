import assert from "node:assert/strict";
import { test } from "node:test";
import { aramaSonucAciklamasi, aramaSonucYolu } from "../src/utils/globalAramaYardimcilari.mjs";

const dersId = "1".repeat(24), id = "2".repeat(24);

test("Global arama bağlantıları gerçek ekranlara güvenilir kayıt kimlikleriyle açılır", () => {
    const kayit = { dersId, id };
    assert.equal(aramaSonucYolu("dersler", kayit), `/dersler/${dersId}`);
    assert.equal(aramaSonucYolu("konular", { dersId, id: "alt/ü#1" }), `/dersler/${dersId}/konular?konu=alt%2F%C3%BC%231`);
    assert.equal(aramaSonucYolu("testler", { ...kayit, durum: "tamamlandi" }), `/dersler/${dersId}/testler/${id}/sonuc`);
    assert.equal(aramaSonucYolu("testler", { ...kayit, durum: "devam_ediyor" }), `/dersler/${dersId}/testler/${id}/coz`);
    assert.equal(aramaSonucYolu("testler", { ...kayit, durum: "hazirlandi" }), `/dersler/${dersId}/testler/${id}/coz`);
    assert.equal(aramaSonucYolu("ozetler", { ...kayit, secim: { tur: "konu", uzunluk: "orta", konuId: "alt/1" } }),
        `/dersler/${dersId}/ozet?tur=konu&uzunluk=orta&konuId=alt%2F1`);
    assert.equal(aramaSonucYolu("sinavlar", kayit), `/panel/sinavlarim#sinav-${id}`);
    assert.equal(aramaSonucYolu("sinavlar", { dersId, id: "../dersler" }), null);
    assert.equal(aramaSonucYolu("testler", { ...kayit, durum: "siliniyor" }), null);
    assert.equal(aramaSonucYolu("ozetler", { ...kayit, secim: { tur: "konu", uzunluk: "belirsiz" } }), null);
    assert.equal(aramaSonucYolu("dersler", { ...kayit, dersId: "https://example.test" }), null);
});

test("Arama kartı özeti test durumu ve İstanbul takvim tarihini açıkça gösterir", () => {
    assert.equal(aramaSonucAciklamasi("sinavlar", { sinavTuru: "Final", tarih: "2026-12-15" }), "Final Sınavı · 15 Aralık 2026");
    assert.equal(aramaSonucAciklamasi("testler", { dersAdi: "Otomata", soruSayisi: 20, durum: "tamamlandi" }),
        "Otomata · 20 soru · Tamamlandı");
});
