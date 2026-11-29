import assert from "node:assert/strict";
import { test } from "node:test";
import {
    formTarihiniOku, istanbulGunu, kalanSinavGunu, sinavGorunumunuHesapla, sinavYakinligi,
    sinavlariFiltrele, sinavlariGunlereAyir, takvimAyiKaydir, takvimGunuKaydir, takvimHucreleri,
} from "../src/utils/sinavYardimcilari.mjs";

const kayit = (_id, tarih, saat = "", dersId = "1", tur = "vize") => ({ _id, tarih, saat, dersId, tur });

test("Takvimde gün navigasyonu ay ve yıl sınırlarını doğru izler", () => {
    assert.equal(takvimGunuKaydir("2026-12-31", 1), "2027-01-01");
    assert.equal(takvimGunuKaydir("2028-03-01", -1), "2028-02-29");
    assert.equal(takvimGunuKaydir("1000-01-01", -1), "1000-01-01");
    assert.equal(takvimGunuKaydir("9999-12-31", 1), "9999-12-31");
});

test("İstanbul gece yarısı sınav saatinden bağımsız takvim günü değiştirir", () => {
    const once = istanbulGunu(new Date("2026-11-29T20:59:59.999Z"));
    const sonra = istanbulGunu(new Date("2026-11-29T21:00:00.000Z"));
    assert.equal(once, "2026-11-29");
    assert.equal(sonra, "2026-11-30");
    const sinavlar = [kayit("1", once, "06:00"), kayit("2", sonra)];
    assert.equal(sinavGorunumunuHesapla(sinavlar, once).enYakin._id, "1");
    assert.equal(sinavGorunumunuHesapla(sinavlar, sonra).gecmis[0]._id, "1");
    assert.equal(kalanSinavGunu(sonra, once), 1);
    assert.deepEqual([-1, 0, 1, 3, 4, 7, 8].map(gun => sinavYakinligi(gun).ton),
        ["gecmis", "acil", "acil", "acil", "yakin", "yakin", "ileri"]);
    assert.deepEqual([-1, 0, 1, 20].map(gun => sinavYakinligi(gun).metin),
        ["Geçmiş Sınav", "Bugün", "1 gün kaldı", "20 gün kaldı"]);
});

test("Hafta Pazartesi başlar, geçmiş tarihler sayılmaz ve aynı gün sırası kararlıdır", () => {
    const sinavlar = [kayit("8", "2026-12-07"), kayit("5", "2026-12-06"), kayit("3", "2026-12-02", "09:00"),
        kayit("2", "2026-12-02", "09:00"), kayit("1", "2026-12-02"), kayit("7", "2026-11-30"), kayit("6", "2026-11-28")];
    const { yaklasan, gecmis, buHafta, enYakin } = sinavGorunumunuHesapla(sinavlar, "2026-12-02");
    assert.deepEqual(yaklasan.map(sinav => sinav._id), ["2", "3", "1", "5", "8"]);
    assert.deepEqual(gecmis.map(sinav => sinav._id), ["7", "6"]);
    assert.equal(buHafta, 4);
    assert.equal(enYakin._id, "2");
    assert.equal(sinavGorunumunuHesapla(sinavlar, "2026-12-06").buHafta, 1);
    assert.equal(sinavGorunumunuHesapla(sinavlar, "2026-12-07").buHafta, 1);
    assert.deepEqual(sinavlariGunlereAyir(yaklasan).get("2026-12-02").map(sinav => sinav._id), ["2", "3", "1"]);
    assert.equal(sinavGorunumunuHesapla([], "2026-12-02").enYakin, undefined);
});

test("Takvim yıl geçişlerini, ilk hafta boşluklarını ve artık yılları gösterir", () => {
    assert.equal(takvimAyiKaydir("2026-12-31", 1), "2027-01-01");
    assert.equal(takvimAyiKaydir("2027-01-31", -1), "2026-12-01");
    const subat = takvimHucreleri("2028-02-22");
    assert.deepEqual(subat.slice(0, 2), [null, "2028-02-01"]);
    assert.equal(subat.at(-1), "2028-02-29");
    assert.equal(takvimHucreleri("2027-02-01").length, 28);
    assert.equal(formTarihiniOku("29.02.2028"), "2028-02-29");
    assert.equal(formTarihiniOku("29.02.2027"), "");
    assert.equal(formTarihiniOku("31.04.2027"), "");
});

test("Türkçe arama ve ders ile tür filtreleri birlikte uygulanır", () => {
    const dersler = new Map([["1", { dersAdi: "Işık ve Ölçüm", dersKodu: "FİZ-101" }], ["2", { dersAdi: "İstatistik" }]]);
    const sinavlar = [kayit("1", "2026-12-31"), kayit("2", "2026-12-30", "", "1", "butunleme"),
        kayit("3", "2027-01-01", "", "2", "final")];
    const filtrele = (arama, dersId = "", tur = "") => sinavlariFiltrele(sinavlar, dersler, { arama, dersId, tur }).map(sinav => sinav._id);
    assert.deepEqual(filtrele("  ISIK VE ÖLÇÜM "), ["1", "2"]);
    assert.deepEqual(filtrele("FİZ-101", "1", "butunleme"), ["2"]);
    assert.deepEqual(filtrele("BÜTÜNLEME"), ["2"]);
    assert.deepEqual(filtrele("istatistik", "1"), []);
    assert.deepEqual(filtrele("1 OCAK"), ["3"]);
});
