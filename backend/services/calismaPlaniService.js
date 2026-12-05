import mongoose from "mongoose";
import GunlukPlan from "../models/GunlukPlan.js";
import Ders from "../models/Ders.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Test from "../models/Test.js";
import CalismaKarti from "../models/CalismaKarti.js";
import Kullanici from "../models/Kullanici.js";
import { hakimiyetleriGrupla, haritadanKonuHakimiyetiniGetir, haritalardanKonuHakimiyetleriniGetir } from "./konuHakimiyetService.js";
import { derslerinSinavlariniGetir } from "./sinavService.js";
import { bekleyenTekrarSayisiniHesapla, tekrarVadesiKosulu } from "./aralikliTekrarService.js";
import { dersKartlariGorunurMu } from "./calismaKartiService.js";
import {
    adaptifTestOlustur, adaptifTestOnerisiniGetir, planTestDagiliminiOlustur, planTestSoruSayisi,
    planTestSoruSayisiniHesapla,
} from "./adaptifTestService.js";
import { testOlustur } from "./testService.js";
import { TEKRAR_SORU_SINIRI, tekrarEdilebilirYanlisKimlikleriniGetir, tekrarTestiOlustur, yanlislariGetir } from "./yanlislarService.js";
import { kayitliDersOzetiniGetir } from "./dersOzetiService.js";
import { enYakinSinavlariBul, planAnaKonusunuSec, planDersleriniSirala, planGunu } from "../utils/calismaPlaniOnceligi.js";
import { mevcutDersFiltresi } from "../utils/mevcutDersFiltresi.js";

export class PlanHatasi extends Error {
    constructor(message, status = 422) {
        super(message);
        this.status = status;
    }
}

const sira = { ozet: 0, adaptif: 1, tanilayici: 1, yanlis: 2, kart: 3 };
const testTurleri = new Set(["adaptif", "tanilayici", "yanlis"]);
const altKonular = harita => (harita?.anaKonular ?? []).flatMap(ana => ana.altKonular ?? []);
const ayni = (a, b) => String(a) === String(b);
const hedefler = gorev => (gorev.hedefIds ?? []).map(String);
const gecerliKimlik = id => typeof id === "string" && mongoose.isObjectIdOrHexString(id);
const yok = () => new PlanHatasi("Çalışma planı veya görev bulunamadı.", 404);
const sonDurum = gorev => ["tamamlandi", "atlandi"].includes(gorev.durum);
const anaPlan = plan => plan.kapsam === "ana";
const aktifGun = plan => anaPlan(plan) ? plan.aktifDersGunu : plan.aktifGun;
const konuSirasi = (a, b) => (a.sira ?? 0) - (b.sira ?? 0);
const haritaKonuAlanlari = "anaKonular.konuId anaKonular.sira anaKonular.baslik anaKonular.altKonular.konuId anaKonular.altKonular.sira anaKonular.altKonular.baslik";
const uygunKonuYok = "Konu haritasında çalışma planına uygun ana ve alt konu bulunamadı.";

export function planIlerlemesiniHesapla(gorevler, anaKapsam = false) {
    const gecerli = anaKapsam ? gorevler : gorevler.filter(gorev => !gorev.kullanilamaz);
    const toplam = gecerli.length;
    const tamamlanan = gecerli.filter(gorev => gorev.durum === "tamamlandi").length;
    const atlanan = gecerli.filter(gorev => gorev.durum === "atlandi").length;
    const ilerlenen = tamamlanan + atlanan;
    const durum = toplam && ilerlenen === toplam ? "tamamlandi" :
        gecerli.some(gorev => gorev.durum !== "bekliyor") ? "devam_ediyor" : "bekliyor";
    return { toplam, tamamlanan, atlanan, ilerlenen, durum, yuzde: toplam ? Math.round(100 * ilerlenen / toplam) : 0 };
}

function sun(plan, ders, bugun, kaynakVar = Boolean(ders), ek = {}) {
    const ilerleme = planIlerlemesiniHesapla(plan.gorevler, anaPlan(plan));
    const aktif = Boolean(aktifGun(plan) && plan.gun === bugun && kaynakVar);
    const durum = !aktif && ilerleme.durum !== "tamamlandi" ? "arsivlendi" : ilerleme.durum;
    const veri = plan.toObject();
    for (const gorev of veri.gorevler) {
        delete gorev.testHazirlamaToken;
        delete gorev.testHazirlamaBitisi;
    }
    return { ...veri, ...ilerleme, durum, aktif, kaynakVar,
        ders: { renk: plan.dersRenk ?? ders?.renk, simge: plan.dersSimge ?? ders?.simge }, ...ek };
}

function uygunAnaKonular(harita) {
    const kimlikli = ({ konuId }) => typeof konuId === "string" && konuId.length > 0 &&
        konuId.length <= 200 && konuId === konuId.trim();
    return (harita?.anaKonular ?? []).filter(kimlikli).map(ana => ({
        ...ana, altKonular: (ana.altKonular ?? []).filter(kimlikli).sort(konuSirasi),
    })).filter(ana => ana.altKonular.length).sort(konuSirasi);
}

async function kaynagiGetir(plan) {
    const { kullaniciId, dersId } = plan;
    const [ders, harita] = await Promise.all([
        Ders.findOne({ ...mevcutDersFiltresi(kullaniciId), _id: dersId }).lean(),
        KonuHaritasi.findOne({ kullaniciId, dersId, durum: "hazir" })
            // Eski planların kart görünürlüğü, konu eşleştirme sürümünü kullanır.
            .select(anaPlan(plan) ? haritaKonuAlanlari : `durum parcaAtamaSurumu ${haritaKonuAlanlari}`).lean(),
    ]);
    const uygunKonular = ders ? uygunAnaKonular(harita) : [];
    if (anaPlan(plan)) {
        const ana = harita?.anaKonular?.find(ana => ana.konuId === plan.konuId);
        const konu = uygunKonular.find(ana => ana.konuId === plan.konuId);
        return { ders, harita, konu, ana };
    }
    const konu = uygunKonular.flatMap(ana => ana.altKonular).find(konu => konu.konuId === plan.konuId);
    return { ders, harita, konu };
}

function gorevTamamla(gorev, tarih, kayitId) {
    gorev.durum = "tamamlandi";
    gorev.tamamlanmaTarihi = tarih;
    if (kayitId) gorev.tamamlayanKayitId = kayitId;
}

function gorevAtla(gorev, tarih) {
    gorev.durum = "atlandi";
    gorev.atlanmaTarihi = tarih;
}

function aktifligiGuncelle(plan) {
    if (!plan.gorevler.every(gorev => gorev.kullanilamaz || sonDurum(gorev))) return;
    if (anaPlan(plan)) plan.aktifDersGunu = undefined;
    else plan.aktifGun = undefined;
}

function sonrakiAdimiBaslat(plan, simdi) {
    const sonraki = plan.gorevler.find(gorev => !sonDurum(gorev));
    if (sonraki?.durum === "bekliyor") {
        sonraki.durum = "devam_ediyor";
        sonraki.baslamaTarihi = simdi;
    }
    aktifligiGuncelle(plan);
}

function testGoreveUyuyor(test, gorev) {
    if (gorev.tur !== "yanlis") return test.kaynak === "adaptif" && test.konuId === gorev.konuId;
    const ids = new Set(hedefler(gorev));
    return test.kaynak === "tekrar" && test.sorular.length === ids.size &&
        test.sorular.every(soru => soru.konuId === gorev.konuId && ids.delete(String(soru.tekrarSoruId)));
}

async function kayitlariEsitle(plan, kaynak, simdi) {
    if (!aktifGun(plan)) return;
    if (anaPlan(plan)) {
        if (!kaynak.konu) {
            plan.aktifDersGunu = undefined;
            return;
        }
        const gorev = plan.gorevler.find(gorev => gorev.durum === "devam_ediyor" && testTurleri.has(gorev.tur));
        if (!gorev) return;
        const test = await Test.findOne({
            _id: gorev._id, planGorevId: gorev._id, calismaPlaniId: plan._id,
            kullaniciId: plan.kullaniciId, dersId: plan.dersId, durum: "tamamlandi",
        }).select("kaynak konuId soruSayisi tamamlanmaTarihi sorular.konuId sorular.tekrarSoruId").lean();
        if (!test?.tamamlanmaTarihi || test.tamamlanmaTarihi < gorev.baslamaTarihi) return;
        const altIds = new Set(kaynak.ana.altKonular.map(alt => alt.konuId));
        if (!test.sorular.every(soru => altIds.has(soru.konuId))) return;
        if (gorev.tur === "yanlis") {
            const ids = new Set(hedefler(gorev));
            if (test.kaynak !== "tekrar" || test.sorular.length !== ids.size ||
                !test.sorular.every(soru => ids.delete(String(soru.tekrarSoruId)))) return;
        } else {
            if (test.kaynak !== "adaptif" || test.konuId !== plan.konuId ||
                !test.sorular.length || test.sorular.length > planTestSoruSayisi ||
                (test.soruSayisi != null && test.sorular.length !== test.soruSayisi)) return;
            const hakimiyet = await planHakimiyetiniGetir(plan, kaynak);
            plan.bitisHakimiyeti = hakimiyet.gosterimYuzdesi;
            plan.bitisHakimiyetOnDegerlendirme = hakimiyet.onDegerlendirme;
        }
        gorevTamamla(gorev, test.tamamlanmaTarihi, test._id);
        sonrakiAdimiBaslat(plan, test.tamamlanmaTarihi);
        return;
    }
    if (!kaynak.ders || !kaynak.konu) {
        for (const gorev of plan.gorevler) if (gorev.durum !== "tamamlandi") gorev.kullanilamaz = true;
        aktifligiGuncelle(plan);
        return;
    }
    const devamEdenler = plan.gorevler.filter(gorev => gorev.durum === "devam_ediyor" && !gorev.kullanilamaz);
    const testGorevleri = devamEdenler.filter(gorev => testTurleri.has(gorev.tur));
    const kartGorevi = devamEdenler.find(gorev => gorev.tur === "kart");
    const filtre = { kullaniciId: plan.kullaniciId, dersId: plan.dersId };
    const [testler, kartlar] = await Promise.all([
        testGorevleri.length ? Test.find({ ...filtre, planGorevId: { $in: testGorevleri.map(gorev => gorev._id) }, durum: "tamamlandi" })
            .select("planGorevId kaynak konuId tamamlanmaTarihi sorular.konuId sorular.tekrarSoruId")
            .sort({ tamamlanmaTarihi: 1, _id: 1 }).lean() : [],
        kartGorevi ? CalismaKarti.find({ ...filtre, konuId: plan.konuId, _id: { $in: kartGorevi.hedefIds } })
            .select("sonDegerlendirmeTarihi sonrakiTekrarTarihi").lean() : [],
    ]);
    for (const gorev of testGorevleri) {
        const tamamlanan = testler.find(test => ayni(test.planGorevId, gorev._id) &&
            test.tamamlanmaTarihi >= gorev.baslamaTarihi && planGunu(test.tamamlanmaTarihi) === plan.gun && testGoreveUyuyor(test, gorev));
        if (tamamlanan) gorevTamamla(gorev, tamamlanan.tamamlanmaTarihi, tamamlanan._id);
    }
    if (kartGorevi) {
        const degerlendirilen = new Set((kartGorevi.degerlendirilenIds ?? []).map(String));
        for (const kart of kartlar) {
            if (kart.sonDegerlendirmeTarihi && kart.sonDegerlendirmeTarihi >= kartGorevi.baslamaTarihi &&
                planGunu(kart.sonDegerlendirmeTarihi) === plan.gun) {
                degerlendirilen.add(String(kart._id));
                if (!kartGorevi.sonDegerlendirmeTarihi || kart.sonDegerlendirmeTarihi > kartGorevi.sonDegerlendirmeTarihi) {
                    kartGorevi.sonDegerlendirmeTarihi = kart.sonDegerlendirmeTarihi;
                }
            }
        }
        if (degerlendirilen.size !== (kartGorevi.degerlendirilenIds?.length ?? 0)) kartGorevi.degerlendirilenIds = [...degerlendirilen];
        if (plan.gun === planGunu(simdi)) {
            const bekleyen = dersKartlariGorunurMu(kaynak.ders, kaynak.harita) &&
                bekleyenTekrarSayisiniHesapla(kartlar.filter(kart => !degerlendirilen.has(String(kart._id))), simdi);
            if (!bekleyen) {
                if (degerlendirilen.size) gorevTamamla(kartGorevi, kartGorevi.sonDegerlendirmeTarihi);
                else kartGorevi.kullanilamaz = true;
            }
        } else if (degerlendirilen.size === hedefler(kartGorevi).length) {
            gorevTamamla(kartGorevi, kartGorevi.sonDegerlendirmeTarihi);
        }
    }
    aktifligiGuncelle(plan);
}

async function planlaCalis(kullaniciId, planId, isle = () => {}, simdi = new Date()) {
    if (!gecerliKimlik(planId)) throw yok();
    for (let deneme = 0; deneme < 3; deneme++) {
        const plan = await GunlukPlan.findOne({ _id: planId, kullaniciId });
        if (!plan) throw yok();
        const kaynak = await kaynagiGetir(plan);
        await kayitlariEsitle(plan, kaynak, simdi);
        const sonuc = await isle(plan, kaynak, simdi);
        try {
            if (plan.isModified()) await plan.save();
            return { plan, kaynak, sonuc };
        } catch (hata) {
            if (hata.name === "DocumentNotFoundError") throw yok();
            if (hata.name !== "VersionError") throw hata;
        }
    }
    throw new PlanHatasi("Çalışma planı güncellendi. Lütfen tekrar dene.", 409);
}

const aktifMi = (plan, kaynak, simdi) => Boolean(aktifGun(plan) && kaynak.ders && kaynak.konu && plan.gun === planGunu(simdi));

const hedefAnahtari = ({ dersId, konuId }) => `${dersId}:${konuId}`;
const testTuru = hakimiyet => hakimiyet === null ? "tanilayici" : "adaptif";

function tamamlananlariGrupla(gecmis) {
    const gruplar = new Map();
    for (const plan of gecmis) {
        const anahtar = hedefAnahtari(plan);
        if (!gruplar.has(anahtar)) gruplar.set(anahtar, []);
        gruplar.get(anahtar).push(...plan.gorevler.filter(gorev => gorev.durum === "tamamlandi"));
    }
    return gruplar;
}

async function gorevKaynaklariniGetir(kullaniciId, adaylar, dersler, haritalar, simdi) {
    const adayDersIds = new Set(adaylar.map(aday => String(aday.dersId)));
    const dersAdaylari = dersler.filter(ders => adayDersIds.has(String(ders._id)));
    const kartDersleri = dersAdaylari.filter(ders => dersKartlariGorunurMu(ders, haritalar.get(String(ders._id))));
    const [yanlislar, kartlar] = await Promise.all([
        tekrarEdilebilirYanlisKimlikleriniGetir(kullaniciId, dersAdaylari),
        kartDersleri.length ? CalismaKarti.find({
            kullaniciId, dersId: { $in: kartDersleri.map(ders => ders._id) },
            konuId: { $in: [...new Set(adaylar.map(aday => aday.konuId))] },
            sonrakiTekrarTarihi: tekrarVadesiKosulu(simdi),
        }).select("dersId konuId").sort({ sonrakiTekrarTarihi: 1, _id: 1 }).lean() : [],
    ]);
    const gruplar = new Map(adaylar.map(aday => [hedefAnahtari(aday), { yanlislar: [], kartlar: [] }]));
    for (const kayit of yanlislar) gruplar.get(hedefAnahtari(kayit))?.yanlislar.push(kayit.soruId);
    for (const kart of kartlar) gruplar.get(hedefAnahtari(kart))?.kartlar.push(String(kart._id));
    return gruplar;
}

function uygunGorevleriGetir(hedef, kaynaklar, tamamlananlar) {
    const anahtar = hedefAnahtari(hedef);
    const { dersId, konuId, hakimiyet } = hedef;
    const { yanlislar, kartlar } = kaynaklar.get(anahtar);
    const eski = tamamlananlar.get(anahtar) ?? [];
    const turler = new Set(eski.map(gorev => gorev.tur));
    const tekrarEdilen = tur => new Set(eski.filter(gorev => gorev.tur === tur).flatMap(hedefler));
    const eskiYanlislar = tekrarEdilen("yanlis");
    const eskiKartlar = tekrarEdilen("kart");
    const yanlisIds = [...new Set(yanlislar)].filter(id => !eskiYanlislar.has(id)).slice(0, TEKRAR_SORU_SINIRI);
    const kartIds = kartlar.filter(id => !eskiKartlar.has(id));
    const test = testTuru(hakimiyet);
    return [
        !turler.has("ozet") && { tur: "ozet" },
        !turler.has(test) && { tur: test },
        yanlisIds.length && { tur: "yanlis", hedefIds: yanlisIds },
        kartIds.length && { tur: "kart", hedefIds: kartIds },
    ].filter(Boolean).map(gorev => ({ ...gorev, dersId, konuId }));
}

async function adayKaynaklariGetir(kullaniciId, dersIds, tumDersler = false) {
    const dersler = await Ders.find({
        ...mevcutDersFiltresi(kullaniciId, { onaysizDahil: tumDersler }),
        ...(dersIds && { _id: { $in: dersIds } }),
    }).select("dersAdi renk simge materyallerOnaylandi").sort({ createdAt: 1, _id: 1 }).lean();
    const mevcutIds = dersler.map(ders => ders._id);
    if (!mevcutIds.length) return { dersler, haritalar: [], uygunHaritalar: [] };
    const filtre = { kullaniciId, dersId: { $in: mevcutIds }, durum: "hazir" };
    const haritalar = await KonuHaritasi.find(filtre).select(`dersId ${haritaKonuAlanlari}`).lean();
    const uygunHaritalar = haritalar.map(harita => ({
        ...harita, anaKonular: uygunAnaKonular(harita),
    })).filter(harita => harita.anaKonular.length);
    return { dersler, haritalar, uygunHaritalar };
}

export async function planDersleriniGetir(kullaniciId, simdi = new Date(), { tumDersler = false } = {}) {
    const bugun = planGunu(simdi);
    const { dersler, haritalar, uygunHaritalar } = await adayKaynaklariGetir(kullaniciId, undefined, tumDersler);
    const uygunIds = new Set(uygunHaritalar.map(harita => String(harita.dersId)));
    const listelenenDersler = tumDersler ? dersler : dersler.filter(ders => uygunIds.has(String(ders._id)));
    const kapsam = tumDersler ? haritalar : haritalar.filter(harita => uygunIds.has(String(harita.dersId)));
    const [analiz, sinavlar] = await Promise.all([
        haritalardanKonuHakimiyetleriniGetir(kullaniciId, kapsam),
        derslerinSinavlariniGetir(kullaniciId, listelenenDersler.map(ders => ders._id), bugun),
    ]);
    const sinavMap = enYakinSinavlariBul(sinavlar, bugun);
    const dersHakimiyetleri = new Map(kapsam.map(harita => {
        const id = String(harita.dersId);
        return [id, hakimiyetleriGrupla(harita, analiz.get(id)).dersHakimiyeti];
    }));
    const verisiz = hakimiyetleriGrupla(null, []).dersHakimiyeti;
    return planDersleriniSirala(listelenenDersler.map(({ materyallerOnaylandi, ...ders }) => {
        const id = String(ders._id);
        const hakimiyet = dersHakimiyetleri.get(id) ?? verisiz;
        const secenek = { ...ders, sinav: sinavMap.get(id) ?? null, hakimiyet };
        if (!tumDersler) return secenek;

        let uygunOlmamaNedeni = null;
        if (!materyallerOnaylandi) uygunOlmamaNedeni = "Ders materyalleri henüz onaylanmadı.";
        else if (!dersHakimiyetleri.has(id)) uygunOlmamaNedeni = "Konu haritası henüz hazır değil.";
        else if (!uygunIds.has(id)) uygunOlmamaNedeni = uygunKonuYok;

        return { ...secenek, uygun: uygunOlmamaNedeni === null, uygunOlmamaNedeni };
    }));
}

export async function planOlustur(kullaniciId, dersId, simdi = new Date()) {
    if (!gecerliKimlik(dersId)) throw new PlanHatasi("Çalışmak istediğin dersi seç.", 400);
    const bugun = planGunu(simdi);
    const kullanici = await Kullanici.findById(kullaniciId).select("_id +calismaPlaniSilmeToken").lean();
    if (!kullanici) throw new PlanHatasi("Oturum bulunamadı.", 401);
    await GunlukPlan.init();
    const filtre = { kullaniciId, dersId, aktifDersGunu: bugun };
    const mevcut = await GunlukPlan.findOne(filtre).select("_id").lean();
    if (mevcut) {
        const guncel = await planGetir(kullaniciId, String(mevcut._id), simdi);
        if (guncel.aktif) return { plan: guncel, yeni: false };
    }
    const { dersler: [ders], haritalar: [tamHarita], uygunHaritalar: [harita] } = await adayKaynaklariGetir(kullaniciId, [dersId]);
    if (!ders) throw new PlanHatasi("Plan oluşturulabilecek ders bulunamadı.", 404);
    if (!tamHarita) throw new PlanHatasi("Konu haritası henüz hazır değil.");
    if (!harita) throw new PlanHatasi(uygunKonuYok);
    const [altlar, sinavlar] = await Promise.all([
        haritadanKonuHakimiyetiniGetir({ kullaniciId, dersId }, tamHarita),
        derslerinSinavlariniGetir(kullaniciId, [ders._id], bugun),
    ]);
    const kapsamAnalizi = hakimiyetleriGrupla(harita, altlar).anaKonular;
    const hakimiyetler = new Map(hakimiyetleriGrupla(tamHarita, altlar).anaKonular.map(ana => [ana.konuId, ana]));
    const verisiz = kapsamAnalizi.find(ana => ana.gosterimYuzdesi === null);
    const secim = verisiz ? hakimiyetler.get(verisiz.konuId)
        : planAnaKonusunuSec(kapsamAnalizi.map(ana => hakimiyetler.get(ana.konuId)));
    const hedef = harita.anaKonular.find(ana => ana.konuId === secim.konuId);
    const sinav = enYakinSinavlariBul(sinavlar, bugun).get(dersId);
    const gorevler = ["ozet", "kart", "yanlis", "adaptif"].map((tur, i) => ({
        tur, dersId, konuId: hedef.konuId, ...(i === 0 && { durum: "devam_ediyor", baslamaTarihi: simdi }),
    }));
    try {
        const veri = {
            ...filtre, gun: bugun, kapsam: "ana", dersAdi: ders.dersAdi, dersRenk: ders.renk, dersSimge: ders.simge,
            konuId: hedef.konuId, konuAdi: hedef.baslik,
            gerekce: !verisiz ? "Bu konu, dersindeki çalışma planına uygun konular içinde en düşük hâkimiyet oranına sahip olduğu için önerildi."
                : secim.gosterimYuzdesi === null ? "Bu konuya ait henüz performans verin bulunmadığı için önerildi."
                    : "Bu konunun çalışılabilir alt konularında henüz performans verin bulunmadığı için önerildi.",
            hakimiyet: secim.gosterimYuzdesi, hakimiyetOnDegerlendirme: secim.onDegerlendirme, sinavTarihi: sinav?.tarih,
            gorevler,
        };
        const plan = await mongoose.connection.transaction(async session => {
            // Bir silme işleminden önce başlayan istek, transaction tekrarında da
            // aynı silme token'ını kullanır. Ders yazımı da ders silme kilidiyle sıralanır.
            const durum = await Kullanici.updateOne(
                { _id: kullaniciId, calismaPlaniSilmeToken: kullanici.calismaPlaniSilmeToken ?? null },
                { $set: { calismaPlaniYazimToken: new mongoose.Types.ObjectId() } },
                { session, timestamps: false },
            );
            if (!durum.matchedCount) throw new PlanHatasi("Çalışma planları değişti. Lütfen tekrar dene.", 409);
            if (!await dersiPlanYaziminaAl(kullaniciId, dersId, session)) {
                throw new PlanHatasi("Plan oluşturulabilecek ders bulunamadı.", 404);
            }
            const [kayit] = await GunlukPlan.create([veri], { session });
            return kayit;
        });
        return { plan: sun(plan, ders, bugun), yeni: true };
    } catch (hata) {
        if (hata.code !== 11000) throw hata;
        const aktif = await GunlukPlan.findOne(filtre).select("_id").lean();
        if (aktif) return { plan: await planGetir(kullaniciId, String(aktif._id), simdi), yeni: false };
        throw new PlanHatasi("Çalışma planı değişti. Lütfen tekrar dene.", 409);
    }
}

async function dersiPlanYaziminaAl(kullaniciId, dersId, session, onaysizDahil = false) {
    const sonuc = await Ders.updateOne(
        { ...mevcutDersFiltresi(kullaniciId, { onaysizDahil }), _id: dersId },
        { $set: { calismaPlaniYazimToken: new mongoose.Types.ObjectId() } },
        { session, timestamps: false },
    );
    return sonuc.matchedCount === 1;
}

export async function tumPlanlariSil(kullaniciId) {
    return mongoose.connection.transaction(async session => {
        const durum = await Kullanici.updateOne(
            { _id: kullaniciId },
            { $set: { calismaPlaniSilmeToken: new mongoose.Types.ObjectId() } },
            { session, timestamps: false },
        );
        if (!durum.matchedCount) throw new PlanHatasi("Oturum bulunamadı.", 401);

        const filtre = { kullaniciId };
        const planlar = await GunlukPlan.find(filtre).select("gorevler._id").session(session).lean();
        if (!planlar.length) return;
        await GunlukPlan.deleteMany(filtre, { session });
        await Test.updateMany({
            ...filtre,
            $or: [
                { calismaPlaniId: { $in: planlar.map(plan => plan._id) } },
                { calismaPlaniId: null, planGorevId: { $in: planlar.flatMap(plan => (plan.gorevler ?? []).map(gorev => gorev._id)) } },
            ],
        }, { $unset: { calismaPlaniId: "", planGorevId: "" } }, {
            session, overwriteImmutable: true, timestamps: false,
        });
    });
}

async function planHakimiyetiniGetir(plan, kaynak) {
    const harita = { anaKonular: [kaynak.ana] };
    const altlar = await haritadanKonuHakimiyetiniGetir({ kullaniciId: plan.kullaniciId, dersId: plan.dersId }, harita);
    return hakimiyetleriGrupla(harita, altlar).anaKonular[0];
}

async function planDetayiniSun(plan, kaynak, simdi) {
    const bugun = planGunu(simdi);
    const gecerli = Boolean(kaynak.ders && kaynak.konu);
    if (!anaPlan(plan) || !gecerli) return sun(plan, kaynak.ders, bugun, gecerli);
    const guncel = aktifMi(plan, kaynak, simdi);
    const [guncelHakimiyet, sinavlar, devamEdenTest] = await Promise.all([
        guncel ? planHakimiyetiniGetir(plan, kaynak) : null,
        guncel ? derslerinSinavlariniGetir(plan.kullaniciId, [plan.dersId], bugun) : [],
        guncel ? devamEdenTestiBul(plan, plan.gorevler.find(gorev => gorev.durum === "devam_ediyor")) : null,
    ]);
    return sun(plan, kaynak.ders, bugun, gecerli, {
        guncelHakimiyet, sinav: enYakinSinavlariBul(sinavlar, bugun).get(String(plan.dersId)) ?? null,
        altKonular: [...kaynak.ana.altKonular].sort(konuSirasi).map(({ konuId, baslik }) => ({ konuId, baslik })),
        devamEdenTestId: devamEdenTest?._id,
    });
}

export async function planGetir(kullaniciId, planId, simdi = new Date()) {
    const { plan, kaynak } = await planlaCalis(kullaniciId, planId, undefined, simdi);
    return planDetayiniSun(plan, kaynak, simdi);
}

const hedefHaritadaVarMi = (plan, harita) => anaPlan(plan)
    ? harita?.anaKonular.some(ana => ana.konuId === plan.konuId)
    : altKonular(harita).some(alt => alt.konuId === plan.konuId);

export function* devamEdilebilirPlanlariSec(planlar, hazirHaritalar, bugun) {
    const uygunHaritalar = new Map();
    for (const plan of planlar) {
        if (plan.gun !== bugun || aktifGun(plan) !== bugun) continue;
        const dersId = String(plan.dersId);
        if (!uygunHaritalar.has(dersId)) {
            uygunHaritalar.set(dersId, { anaKonular: uygunAnaKonular(hazirHaritalar.get(dersId)) });
        }
        const gorevler = plan.gorevler ?? [];
        const ilerleme = planIlerlemesiniHesapla(gorevler, anaPlan(plan));
        const bekleyenAdim = gorevler.filter(gorev => !gorev.kullanilamaz && !sonDurum(gorev)).length;
        if (ilerleme.durum === "tamamlandi" || !bekleyenAdim ||
            !hedefHaritadaVarMi(plan, uygunHaritalar.get(dersId))) continue;
        yield { plan, ilerleme, bekleyenAdim };
    }
}

export function aktifPlanOzetiniSec(planlar, hazirHaritalar, bugun) {
    const ilk = devamEdilebilirPlanlariSec(planlar, hazirHaritalar, bugun).next().value;
    if (!ilk) return null;
    const { plan, ilerleme } = ilk;
    return {
        _id: plan._id, dersId: plan.dersId, konuAdi: plan.konuAdi, yuzde: ilerleme.yuzde, durum: ilerleme.durum,
        gorevler: plan.gorevler.map(({ _id, tur, durum, kullanilamaz }) => ({ _id, tur, durum, kullanilamaz })),
    };
}

export async function planlariListele(kullaniciId) {
    const bugun = planGunu();
    const planlar = await GunlukPlan.find({ kullaniciId }).sort({ gun: -1, _id: -1 });
    if (!planlar.length) return [];
    const dersIds = [...new Set(planlar.map(plan => String(plan.dersId)))];
    const acikIds = [...new Set(planlar.filter(plan => aktifGun(plan) === bugun).map(plan => String(plan.dersId)))];
    const [dersler, { uygunHaritalar }] = await Promise.all([
        Ders.find({ ...mevcutDersFiltresi(kullaniciId, { onaysizDahil: true }), _id: { $in: dersIds } })
            .select("renk simge materyallerOnaylandi").lean(),
        adayKaynaklariGetir(kullaniciId, acikIds),
    ]);
    const dersMap = new Map(dersler.map(ders => [String(ders._id), ders]));
    const haritaMap = new Map(uygunHaritalar.map(harita => [String(harita.dersId), harita]));
    return planlar.filter(plan => dersMap.has(String(plan.dersId))).map(plan => {
        const ders = dersMap.get(String(plan.dersId));
        const harita = haritaMap.get(String(plan.dersId));
        const konuVar = aktifGun(plan) !== bugun || hedefHaritadaVarMi(plan, harita);
        return sun(plan, ders, bugun, Boolean(ders.materyallerOnaylandi && konuVar));
    });
}

export async function planYenile(kullaniciId, planId) {
    const { plan, kaynak } = await planlaCalis(kullaniciId, planId, async (plan, kaynak, simdi) => {
        if (anaPlan(plan)) throw new PlanHatasi("Çalışma planının hedefi oluşturulduktan sonra değiştirilemez.", 409);
        if (!aktifMi(plan, kaynak, simdi)) throw new PlanHatasi("Yalnızca bugünün aktif planı yenilenebilir.", 409);
        const { ders, harita } = kaynak;
        const [analiz, gecmis] = await Promise.all([
            haritalardanKonuHakimiyetleriniGetir(kullaniciId, [harita]),
            GunlukPlan.find({ kullaniciId, gun: plan.gun, dersId: plan.dersId, konuId: plan.konuId }).select("dersId konuId gorevler").lean(),
        ]);
        const hakimiyet = analiz.get(String(plan.dersId))?.find(konu => konu.konuId === plan.konuId)?.yuzde ?? null;
        const hedef = { dersId: plan.dersId, konuId: plan.konuId, hakimiyet };
        const kaynaklar = await gorevKaynaklariniGetir(kullaniciId, [hedef], [ders], new Map([[String(ders._id), harita]]), simdi);
        const yeni = uygunGorevleriGetir(hedef, kaynaklar, tamamlananlariGrupla(gecmis));
        const korunan = plan.gorevler.filter(gorev => gorev.durum !== "bekliyor" && !gorev.kullanilamaz);
        const bekleyen = yeni.filter(gorev => !korunan.some(eski => sira[eski.tur] === sira[gorev.tur]))
            .map(gorev => ({ ...gorev, _id: plan.gorevler.find(eski => eski.tur === gorev.tur && eski.durum === "bekliyor")?._id }));
        plan.gorevler = [...korunan, ...bekleyen].sort((a, b) => sira[a.tur] - sira[b.tur]);
        aktifligiGuncelle(plan);
    });
    return sun(plan, kaynak.ders, planGunu());
}

async function gorevleCalis(kullaniciId, planId, gorevId, isle) {
    if (!gecerliKimlik(gorevId)) throw yok();
    return planlaCalis(kullaniciId, planId, async (plan, kaynak, simdi) => {
        const gorev = plan.gorevler.id(gorevId);
        if (!gorev || !ayni(gorev.dersId, plan.dersId) || gorev.konuId !== plan.konuId) throw yok();
        return isle({ plan, kaynak, simdi, gorev });
    });
}

export async function gorevBaslat(kullaniciId, planId, gorevId) {
    const { plan, kaynak } = await gorevleCalis(kullaniciId, planId, gorevId, ({ plan, kaynak, simdi, gorev }) => {
        if (!aktifMi(plan, kaynak, simdi) || gorev.kullanilamaz || sonDurum(gorev)) throw new PlanHatasi("Bu görev artık başlatılamıyor.", 409);
        if (anaPlan(plan) && gorev.durum !== "devam_ediyor") throw new PlanHatasi("Önce bir önceki adımı bitirmelisin.", 409);
        gorev.durum = "devam_ediyor";
        gorev.baslamaTarihi ??= simdi;
    });
    return sun(plan, kaynak.ders, planGunu());
}

export async function gorevTamamlanmasiniKontrolEt(kullaniciId, planId, gorevId, manuel, atla = false) {
    const { plan, kaynak } = await gorevleCalis(kullaniciId, planId, gorevId, async ({ plan, kaynak, simdi, gorev }) => {
        if (anaPlan(plan)) {
            if ((!manuel && !atla) || sonDurum(gorev)) return;
            if (!aktifMi(plan, kaynak, simdi) || gorev.durum !== "devam_ediyor") throw new PlanHatasi("Bu adım şu anda kullanılamıyor.", 409);
            if (atla) {
                if (gorev.tur !== "kart" && (gorev.tur !== "yanlis" || gorev.testHazirlamaBitisi > simdi ||
                    await devamEdenTestiBul(plan, gorev) || (await planYanlislariniGetir(plan, kaynak)).length)) {
                    throw new PlanHatasi("Bu adım şu anda atlanamaz.", 409);
                }
                gorevAtla(gorev, simdi);
            } else if (gorev.tur === "kart") {
                const kartlar = await CalismaKarti.find({
                    kullaniciId, dersId: plan.dersId,
                    konuId: { $in: [plan.konuId, ...kaynak.ana.altKonular.map(alt => alt.konuId)] },
                    sonDegerlendirmeTarihi: { $gte: gorev.baslamaTarihi },
                }).select("_id").lean();
                if (kartlar.length) {
                    gorev.degerlendirilenIds = kartlar.map(kart => String(kart._id));
                    gorevTamamla(gorev, simdi);
                } else {
                    gorevAtla(gorev, simdi);
                }
            } else if (gorev.tur === "ozet") {
                const ozet = await kayitliDersOzetiniGetir({
                    kullaniciId, dersId: plan.dersId, konuId: plan.konuId, tur: "konu", uzunluk: "orta",
                });
                gorevTamamla(gorev, simdi, ozet._id);
            } else {
                throw new PlanHatasi("Bu adım test sonucu kaydedildiğinde tamamlanır.", 409);
            }
            sonrakiAdimiBaslat(plan, simdi);
            return;
        }
        if (!manuel || gorev.durum === "tamamlandi") return;
        if (!aktifMi(plan, kaynak, simdi) || gorev.tur !== "ozet" || gorev.durum !== "devam_ediyor") {
            throw new PlanHatasi("Bu görev manuel olarak tamamlanamaz.", 409);
        }
        const ozet = await kayitliDersOzetiniGetir({ kullaniciId, dersId: plan.dersId, konuId: plan.konuId, tur: "konu", uzunluk: "kisa" });
        gorevTamamla(gorev, simdi, ozet._id);
        aktifligiGuncelle(plan);
    });
    const simdi = new Date();
    return anaPlan(plan) && (manuel || atla) ? planDetayiniSun(plan, kaynak, simdi)
        : sun(plan, kaynak.ders, planGunu(simdi), Boolean(kaynak.ders && kaynak.konu));
}

const planYanlislariniGetir = (plan, kaynak) => yanlislariGetir(plan.kullaniciId, {
    dersId: plan.dersId, konuIds: kaynak.ana.altKonular.map(alt => alt.konuId), durum: "yanlis",
});

function devamEdenTestiBul(plan, gorev) {
    if (!gorev || !testTurleri.has(gorev.tur)) return null;
    return Test.findOne({
        ...(anaPlan(plan) && { _id: gorev._id, calismaPlaniId: plan._id }), kullaniciId: plan.kullaniciId, dersId: plan.dersId,
        planGorevId: gorev._id, durum: { $in: ["hazirlandi", "devam_ediyor"] },
    }).select("_id").lean();
}

export async function gorevYanlislariniGetir(kullaniciId, planId, gorevId) {
    const { sonuc } = await gorevleCalis(kullaniciId, planId, gorevId, async ({ plan, kaynak, gorev, simdi }) => {
        if (!anaPlan(plan) || gorev.tur !== "yanlis" || gorev.durum !== "devam_ediyor" || !aktifMi(plan, kaynak, simdi)) throw yok();
        return planYanlislariniGetir(plan, kaynak);
    });
    return sonuc;
}

async function testGoreviniGetir(kullaniciId, planId, gorevId) {
    const { sonuc } = await gorevleCalis(kullaniciId, planId, gorevId, ({ plan, kaynak, simdi, gorev }) => {
        if (!aktifMi(plan, kaynak, simdi) || gorev.kullanilamaz || gorev.durum !== "devam_ediyor" || !testTurleri.has(gorev.tur)) {
            throw new PlanHatasi("Bu test görevi artık kullanılabilir değil.", 409);
        }
        return { dersId: plan.dersId, konuId: plan.konuId, gorev, plan, kaynak };
    });
    return sonuc;
}

export async function planTestOnerisi(kullaniciId, planId, gorevId) {
    const { dersId, konuId, gorev, plan, kaynak } = await testGoreviniGetir(kullaniciId, planId, gorevId);
    if (gorev.tur === "yanlis") throw yok();
    if (anaPlan(plan)) {
        return {
            dersId,
            oneri: {
                konuId,
                konuBasligi: plan.konuAdi,
                soruSayisi: planTestSoruSayisiniHesapla(kaynak.konu.altKonular.length),
            },
        };
    }
    return { dersId, oneri: await adaptifTestOnerisiniGetir({ kullaniciId, dersId, konuId }) };
}

export async function testinPlaniniBul(kullaniciId, test) {
    if (!test.planGorevId) return null;
    const plan = await GunlukPlan.findOne({ kullaniciId, dersId: test.dersId, "gorevler._id": test.planGorevId,
        ...(test.calismaPlaniId && { _id: test.calismaPlaniId }) }).select("_id").lean();
    return plan && await Ders.exists({
        ...mevcutDersFiltresi(kullaniciId, { onaysizDahil: true }), _id: test.dersId,
    }) ? plan : null;
}

export async function testSonucunuPlanaYansit(kullaniciId, test, plan) {
    try {
        await gorevTamamlanmasiniKontrolEt(kullaniciId, String(plan._id), String(test.planGorevId), false);
    } catch (hata) {
        if (!(hata instanceof PlanHatasi && hata.status === 404)) throw hata;
    }
}

function planTestiKaydedicisi(plan, gorev, token) {
    const { kullaniciId, dersId } = plan;
    const filtre = { _id: plan._id, kullaniciId, dersId };
    return async veri => {
        try {
            return await mongoose.connection.transaction(async session => {
                if (!await dersiPlanYaziminaAl(kullaniciId, dersId, session, true)) {
                    throw new PlanHatasi("Testin dersi artık kullanılamıyor.", 404);
                }
                const sonuc = await GunlukPlan.updateOne({
                    ...filtre, gorevler: { $elemMatch: { _id: gorev._id, ...(token && { testHazirlamaToken: token }) } },
                }, { $inc: { __v: 1 } }, { session, timestamps: false });
                const kayit = { ...veri, _id: gorev._id };
                if (!sonuc.matchedCount) {
                    if (await GunlukPlan.exists(filtre).session(session)) {
                        throw new PlanHatasi("Test görevi değişti. Lütfen tekrar dene.", 409);
                    }
                    // Üretim sırasında plan silindiyse test bağımsız içerik olarak kaydedilir.
                    delete kayit.calismaPlaniId;
                    delete kayit.planGorevId;
                }
                const [test] = await Test.create([kayit], { session });
                return test;
            });
        } catch (hata) {
            if (hata.code === 11000) {
                const mevcut = await Test.findOne({ _id: gorev._id, kullaniciId, dersId }).lean();
                if (mevcut) return mevcut;
            }
            throw hata;
        }
    };
}

const testIstekleri = new Map();

export async function planTestBaslat(kullaniciId, planId, gorevId, soruIds) {
    const anahtar = `${kullaniciId}:${planId}:${gorevId}`;
    if (testIstekleri.has(anahtar)) return testIstekleri.get(anahtar);
    const istek = planTestiniHazirla(kullaniciId, planId, gorevId, soruIds);
    testIstekleri.set(anahtar, istek);
    try {
        return await istek;
    } finally {
        testIstekleri.delete(anahtar);
    }
}

async function planTestiniHazirla(kullaniciId, planId, gorevId, soruIds) {
    const { dersId, konuId, gorev, plan, kaynak } = await testGoreviniGetir(kullaniciId, planId, gorevId);
    const mevcut = await devamEdenTestiBul(plan, gorev);
    if (mevcut) return { dersId, testId: mevcut._id };
    if (anaPlan(plan)) {
        if (gorev.tur === "yanlis" && (!Array.isArray(soruIds) || !soruIds.length || soruIds.length > TEKRAR_SORU_SINIRI ||
            new Set(soruIds).size !== soruIds.length || !soruIds.every(gecerliKimlik))) {
            throw new PlanHatasi("Tekrar etmek için 1–20 soru seç.", 400);
        }
        const token = new mongoose.Types.ObjectId();
        const { sonuc: eldekiTest } = await gorevleCalis(kullaniciId, planId, gorevId, async ({ plan, kaynak, gorev, simdi }) => {
            if (!aktifMi(plan, kaynak, simdi) || gorev.durum !== "devam_ediyor") throw yok();
            const test = await devamEdenTestiBul(plan, gorev);
            if (test) return test;
            if (gorev.testHazirlamaBitisi > simdi) throw new PlanHatasi("Bu adımın testi hazırlanıyor. Biraz sonra tekrar dene.", 409);
            if (gorev.tur === "yanlis") {
                const izinli = new Set((await planYanlislariniGetir(plan, kaynak)).map(soru => soru.soruId));
                if (!soruIds.every(id => izinli.has(id))) throw new PlanHatasi("Soru listesi değişti. Güncel soruları tekrar seç.", 409);
                gorev.hedefIds = soruIds;
            }
            gorev.testHazirlamaToken = token;
            gorev.testHazirlamaBitisi = new Date(simdi.getTime() + 180_000);
        });
        if (eldekiTest) return { dersId, testId: eldekiTest._id };
        const planTestiniKaydet = planTestiKaydedicisi(plan, gorev, token);
        try {
            if (gorev.tur === "yanlis") {
                const test = await tekrarTestiOlustur(kullaniciId, dersId, soruIds, gorev, {
                    planId: plan._id, altKonuIds: kaynak.ana.altKonular.map(alt => alt.konuId),
                }, planTestiniKaydet);
                if (!test) throw new PlanHatasi("Bu göreve ait sorular artık kullanılamıyor.", 409);
                return test;
            }
            const analiz = await haritadanKonuHakimiyetiniGetir({ kullaniciId, dersId }, { anaKonular: [kaynak.konu] });
            const test = await testOlustur({
                kullaniciId, dersId, konuId, kapsamTuru: "konu", kaynak: "adaptif",
                planGorevId: gorev._id, calismaPlaniId: plan._id,
                soruSayisi: planTestSoruSayisiniHesapla(kaynak.konu.altKonular.length),
                planTestiniKaydet,
                planDagiliminiGetir: uygunlar => planTestDagiliminiOlustur(uygunlar, analiz),
            });
            return { dersId, testId: test._id };
        } catch (hata) {
            if (hata.code === 11000) {
                const mevcut = await devamEdenTestiBul(plan, gorev);
                if (mevcut) return { dersId, testId: mevcut._id };
            }
            throw hata;
        } finally {
            await GunlukPlan.updateOne({
                _id: planId, kullaniciId, gorevler: { $elemMatch: { _id: gorevId, testHazirlamaToken: token } },
            }, {
                $unset: { "gorevler.$.testHazirlamaToken": "", "gorevler.$.testHazirlamaBitisi": "" },
                $inc: { __v: 1 },
            }).catch(() => {});
        }
    }
    const planTestiniKaydet = planTestiKaydedicisi(plan, gorev);
    if (gorev.tur === "yanlis") {
        const test = await tekrarTestiOlustur(kullaniciId, dersId, hedefler(gorev), gorev, undefined, planTestiniKaydet);
        if (!test) throw new PlanHatasi("Bu göreve ait sorular artık kullanılamıyor.", 409);
        return test;
    }
    const test = await adaptifTestOlustur({ kullaniciId, dersId, konuId, planGorevId: gorev._id, planTestiniKaydet });
    return { dersId, testId: test._id };
}
