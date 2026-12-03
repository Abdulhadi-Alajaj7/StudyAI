import Ders from "../models/Ders.js";
import DersOzeti from "../models/DersOzeti.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Materyal from "../models/Materyal.js";
import Sinav from "../models/Sinav.js";
import Test from "../models/Test.js";
import { mevcutDersFiltresi } from "../utils/mevcutDersFiltresi.js";
import { sinavTarihiGecerliMi } from "../utils/sinavDogrulama.js";
import { kayitliOzetKaynakKosulu, kaynakSurumleriEslesiyor, konuBilgisiniBul } from "./dersOzetiService.js";

export const ARAMA_KATEGORILERI = ["dersler", "konular", "testler", "ozetler", "sinavlar"];
const limit = 5;
const sorguSuresi = 4000;
const sinavAdlari = { vize: "Vize", final: "Final", butunleme: "Bütünleme", quiz: "Quiz" };
const ozetUzunluklari = { kisa: "Kısa", orta: "Orta", uzun: "Uzun" };
const karsilastir = new Intl.Collator("tr-TR", { numeric: true });
const bosGruplar = () => Object.fromEntries(ARAMA_KATEGORILERI.map(tur => [tur, []]));

function aramaMetni(metin) {
    return metin.normalize("NFC").toLocaleLowerCase("tr-TR").normalize("NFD")
        .replace(/\p{M}/gu, "").replaceAll("ı", "i").trim().replace(/\s+/gu, " ");
}

export function aramaGirdisiniDogrula(q, tur = "tumu") {
    if (typeof q !== "string" || q.length > 400 || (tur !== "tumu" && !ARAMA_KATEGORILERI.includes(tur))) return null;
    const metin = q.trim();
    const uzunluk = [...metin].length;
    if (uzunluk < 2 || uzunluk > 100) return null;
    const sorgu = aramaMetni(metin);
    return [...sorgu].length < 2 ? null : { sorgu, tur };
}

function puanla(sorgu, adlar, iliskili) {
    let puan = Infinity;
    for (const ad of adlar) {
        const adMetni = aramaMetni(ad);
        if (adMetni === sorgu) return 0;
        if (adMetni.startsWith(sorgu)) puan = 1;
        else if (adMetni.includes(sorgu)) puan = Math.min(puan, 2);
    }
    if (puan < Infinity) return puan;
    return iliskili.some(ad => aramaMetni(ad).includes(sorgu)) ? 3 : Infinity;
}

function sonucListesi(sorgu) {
    const sirali = [];
    const sirala = (a, b) => a.puan - b.puan ||
        karsilastir.compare(a.sonuc.baslik, b.sonuc.baslik) ||
        karsilastir.compare(a.sonuc.dersAdi, b.sonuc.dersAdi) ||
        (a.anahtar < b.anahtar ? -1 : a.anahtar > b.anahtar ? 1 : 0);
    return {
        ekle(sonuc, adlar = [sonuc.baslik], iliskili = [], uygunMu = () => true) {
            const puan = puanla(sorgu, adlar, iliskili);
            if (!Number.isFinite(puan)) return;
            const anahtar = JSON.stringify([sonuc.dersId, sonuc.id]);
            const aday = { sonuc, anahtar, puan };
            if (sirali.length === limit && sirala(aday, sirali.at(-1)) >= 0) return;
            const onceki = sirali.findIndex(kayit => kayit.anahtar === anahtar);
            if (onceki !== -1 && sirala(aday, sirali[onceki]) >= 0) return;
            if (!uygunMu()) return;
            if (onceki !== -1) sirali.splice(onceki, 1);
            sirali.push(aday);
            sirali.sort(sirala);
            if (sirali.length > limit) sirali.pop();
        },
        al: () => sirali.map(({ sonuc }) => sonuc),
    };
}

const sec = (model, filtre, alanlar) => model.find(filtre).select(alanlar).maxTimeMS(sorguSuresi).lean();
const metaAkisi = (model, filtre, alanlar) => sec(model, filtre, alanlar).cursor({ batchSize: 40 });
const sonuc = (ders, id, baslik, ek = {}) => ({ id: String(id), dersId: String(ders._id), dersAdi: ders.dersAdi, baslik, ...ek });

async function testleriAra(filtre, dersler, liste) {
    for await (const test of metaAkisi(Test, {
        ...filtre, durum: { $in: ["hazirlandi", "devam_ediyor", "tamamlandi"] }, soruSayisi: { $gte: 1 },
    }, "dersId konuBasligi soruSayisi kaynak durum")) {
        const ders = dersler.get(String(test.dersId));
        if (!ders) continue;
        const testTuru = test.kaynak === "adaptif" ? "Adaptif Test" : test.kaynak === "tekrar" ? "Tekrar Testi" : "Normal Test";
        const konuAdi = test.konuBasligi || "";
        const ad = konuAdi || ders.dersAdi;
        const baslik = `${ad} · ${testTuru}`;
        liste.ekle(sonuc(ders, test._id, baslik, { konuAdi, soruSayisi: test.soruSayisi, durum: test.durum }),
            [ad, baslik, `${ad} ${testTuru}`], [ders.dersAdi, testTuru, `${ders.dersAdi} ${testTuru}`]);
    }
}

async function sinavlariAra(filtre, dersler, liste) {
    for await (const sinav of metaAkisi(Sinav, filtre, "dersId tarih tur")) {
        const ders = dersler.get(String(sinav.dersId));
        if (!ders || !Object.hasOwn(sinavAdlari, sinav.tur) || !sinavTarihiGecerliMi(sinav.tarih)) continue;
        const sinavTuru = sinavAdlari[sinav.tur];
        const baslik = `${ders.dersAdi} · ${sinavTuru}`;
        liste.ekle(sonuc(ders, sinav._id, baslik, { sinavTuru, tarih: sinav.tarih }),
            [baslik, `${ders.dersAdi} ${sinavTuru}`], [ders.dersAdi, `${sinavTuru} sınavı`]);
    }
}

async function ozetleriAra(filtre, dersler, haritaMap, liste) {
    const materyaller = new Map();
    for await (const materyal of metaAkisi(Materyal, { ...filtre, durum: "hazir", aktifIslemeId: { $ne: null } }, "dersId aktifIslemeId")) {
        const dersId = String(materyal.dersId);
        if (!materyaller.has(dersId)) materyaller.set(dersId, new Map());
        materyaller.get(dersId).set(String(materyal._id), materyal);
    }
    for await (const ozet of metaAkisi(DersOzeti, {
        ...filtre, basarili: true, tur: { $in: ["tum_ders", "konu"] },
    }, "dersId tur hedefAnahtari konuId konuBasligi uzunluk konuKaynakImzasi kaynakSurumleri.materyalId kaynakSurumleri.aktifIslemeId kullanilanKaynaklar.materyalId kullanilanKaynaklar.aktifIslemeId")) {
        const dersId = String(ozet.dersId);
        const ders = dersler.get(dersId);
        if (!ders || !Object.hasOwn(ozetUzunluklari, ozet.uzunluk)) continue;
        const harita = ozet.tur === "konu" ? haritaMap.get(dersId) : undefined;
        const konu = harita && konuBilgisiniBul(harita, ozet.konuId);
        if (ozet.tur === "konu" && !konu) continue;
        if (ozet.hedefAnahtari !== (konu?.konuId ?? "ders")) continue;
        const ad = konu?.baslik || ders.dersAdi;
        const ozetTuru = konu ? "Konu Özeti" : "Ders Özeti";
        const baslik = `${ad} · ${ozetTuru}`;
        const aciklama = `${ders.dersAdi} · ${ozetUzunluklari[ozet.uzunluk]}`;
        const secim = { tur: ozet.tur, uzunluk: ozet.uzunluk, ...(konu && { konuId: konu.konuId }) };
        liste.ekle(sonuc(ders, ozet._id, baslik, { aciklama, secim }), [ad, baslik],
            [ders.dersAdi, ozet.konuBasligi || "", ozetTuru, `${ad} ${ozetTuru}`], () => {
                const kosul = kayitliOzetKaynakKosulu(ozet.tur, { harita, konu }, ozet);
                const dersteki = materyaller.get(dersId);
                if (!kosul || !dersteki) return false;
                const guncel = kosul.materyalIds
                    ? [...new Set(kosul.materyalIds.map(String))].map(id => dersteki.get(id)).filter(Boolean)
                    : [...dersteki.values()];
                return kaynakSurumleriEslesiyor(kosul.kaydedilmisSurumler, guncel);
            });
    }
}

export async function globalAramaYap(kullaniciId, { sorgu, tur }) {
    const gruplar = bosGruplar();
    const kategoriler = tur === "tumu" ? ARAMA_KATEGORILERI : [tur];
    const listeler = Object.fromEntries(kategoriler.map(kategori => [kategori, sonucListesi(sorgu)]));
    const kayitliDersler = await sec(Ders, mevcutDersFiltresi(kullaniciId), "dersAdi");
    const dersler = new Map(kayitliDersler.map(ders => [String(ders._id), ders]));
    if (!dersler.size) return { sonuclar: gruplar, gosterilen: 0 };

    const filtre = { kullaniciId, dersId: { $in: kayitliDersler.map(ders => ders._id) } };
    async function konulariVeOzetleriAra() {
        const haritalar = new Map();
        const konuAlanlari = "dersId anaKonular.konuId anaKonular.baslik anaKonular.altKonular.konuId anaKonular.altKonular.baslik";
        const ozetAlanlari = "anaKonular.kaynakMateryalIds anaKonular.altKonular.kaynakMateryalIds parcaAtamaSurumu " +
            "parcaKonuAtamalari.materyalId parcaKonuAtamalari.islemeId parcaKonuAtamalari.parcaIndex parcaKonuAtamalari.konuIds";
        const alanlar = listeler.ozetler ? `${konuAlanlari} ${ozetAlanlari}` : konuAlanlari;
        for await (const harita of metaAkisi(KonuHaritasi, { ...filtre, durum: "hazir" }, alanlar)) {
            const dersId = String(harita.dersId);
            if (listeler.ozetler) haritalar.set(dersId, harita);
            const ders = dersler.get(dersId);
            if (!listeler.konular || !ders) continue;
            const ekle = (konu, seviye, iliskili) => {
                if (typeof konu.konuId !== "string" || !konu.konuId.trim() || konu.konuId.length > 200 || !konu.baslik?.trim()) return;
                listeler.konular.ekle(sonuc(ders, konu.konuId, konu.baslik, { seviye }), [konu.baslik], iliskili);
            };
            for (const ana of harita.anaKonular ?? []) {
                ekle(ana, "Ana Konu", [ders.dersAdi]);
                for (const alt of ana.altKonular ?? []) ekle(alt, "Alt Konu", [ders.dersAdi, ana.baslik || ""]);
            }
        }
        if (listeler.ozetler) await ozetleriAra(filtre, dersler, haritalar, listeler.ozetler);
    }

    if (listeler.dersler) {
        for (const ders of dersler.values()) {
            listeler.dersler.ekle(sonuc(ders, ders._id, ders.dersAdi, { aciklama: "Ders detayları ve konu haritası" }));
        }
    }
    await Promise.all([
        (listeler.konular || listeler.ozetler) && konulariVeOzetleriAra(),
        listeler.testler && testleriAra(filtre, dersler, listeler.testler),
        listeler.sinavlar && sinavlariAra(filtre, dersler, listeler.sinavlar),
    ]);
    for (const kategori of kategoriler) gruplar[kategori] = listeler[kategori].al();
    return { sonuclar: gruplar, gosterilen: Object.values(gruplar).reduce((toplam, kayitlar) => toplam + kayitlar.length, 0) };
}
