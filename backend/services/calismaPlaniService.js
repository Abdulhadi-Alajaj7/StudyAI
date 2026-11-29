import mongoose from "mongoose";
import GunlukPlan from "../models/GunlukPlan.js";
import Ders from "../models/Ders.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Materyal from "../models/Materyal.js";
import Test from "../models/Test.js";
import CalismaKarti from "../models/CalismaKarti.js";
import { haritalardanKonuHakimiyetleriniGetir } from "./konuHakimiyetService.js";
import { derslerinSinavlariniGetir } from "./sinavService.js";
import { bekleyenTekrarSayisiniHesapla, tekrarVadesiKosulu } from "./aralikliTekrarService.js";
import { dersKartlariGorunurMu } from "./calismaKartiService.js";
import { adaptifTestOlustur, adaptifTestOnerisiniGetir } from "./adaptifTestService.js";
import { TEKRAR_SORU_SINIRI, tekrarEdilebilirYanlisKimlikleriniGetir, tekrarTestiOlustur } from "./yanlislarService.js";
import { kayitliDersOzetiniGetir } from "./dersOzetiService.js";
import { enYakinSinavlariBul, oncelikliKonulariSirala, planGunu } from "../utils/calismaPlaniOnceligi.js";

export class PlanHatasi extends Error {
    constructor(message, status = 422) {
        super(message);
        this.status = status;
    }
}

const sira = { ozet: 0, adaptif: 1, tanilayici: 1, yanlis: 2, kart: 3 };
const testTurleri = new Set(["adaptif", "tanilayici", "yanlis"]);
const dersFiltresi = kullaniciId => ({ kullaniciId, materyallerOnaylandi: true, temizleniyor: { $ne: true } });
const altKonular = harita => (harita?.anaKonular ?? []).flatMap(ana => ana.altKonular ?? []);
const ayni = (a, b) => String(a) === String(b);
const hedefler = gorev => (gorev.hedefIds ?? []).map(String);
const gecerliKimlik = id => typeof id === "string" && mongoose.isObjectIdOrHexString(id);
const yok = () => new PlanHatasi("Çalışma planı veya görev bulunamadı.", 404);

export function planIlerlemesiniHesapla(gorevler) {
    const gecerli = gorevler.filter(gorev => !gorev.kullanilamaz);
    const toplam = gecerli.length;
    const tamamlanan = gecerli.filter(gorev => gorev.durum === "tamamlandi").length;
    const durum = toplam && tamamlanan === toplam ? "tamamlandi" :
        gecerli.some(gorev => gorev.durum !== "bekliyor") ? "devam_ediyor" : "bekliyor";
    return { toplam, tamamlanan, durum, yuzde: toplam ? Math.round(100 * tamamlanan / toplam) : 0 };
}

function sun(plan, ders, bugun, kaynakVar = Boolean(ders)) {
    return { ...plan.toObject(), ...planIlerlemesiniHesapla(plan.gorevler),
        ders: ders && { renk: ders.renk, simge: ders.simge }, kaynakVar,
        aktif: Boolean(plan.aktifGun && plan.gun === bugun && kaynakVar) };
}

async function kaynagiGetir(plan) {
    const { kullaniciId, dersId } = plan;
    const [ders, harita] = await Promise.all([
        Ders.findOne({ ...dersFiltresi(kullaniciId), _id: dersId }).lean(),
        KonuHaritasi.findOne({ kullaniciId, dersId, durum: "hazir" }).select("durum parcaAtamaSurumu anaKonular.altKonular").lean(),
    ]);
    const konu = altKonular(harita).find(konu => konu.konuId === plan.konuId);
    const hazir = ders && konu?.kaynakMateryalIds?.length && await Materyal.exists({
        _id: { $in: konu.kaynakMateryalIds }, kullaniciId, dersId, durum: "hazir", aktifIslemeId: { $ne: null },
    });
    return { ders, harita, konu: hazir ? konu : null };
}

function gorevTamamla(gorev, tarih, kayitId) {
    gorev.durum = "tamamlandi";
    gorev.tamamlanmaTarihi = tarih;
    if (kayitId) gorev.tamamlayanKayitId = kayitId;
}

function aktifligiGuncelle(plan) {
    if (plan.gorevler.every(gorev => gorev.kullanilamaz || gorev.durum === "tamamlandi")) plan.aktifGun = undefined;
}

function testGoreveUyuyor(test, gorev) {
    if (gorev.tur !== "yanlis") return test.kaynak === "adaptif" && test.konuId === gorev.konuId;
    const ids = new Set(hedefler(gorev));
    return test.kaynak === "tekrar" && test.sorular.length === ids.size &&
        test.sorular.every(soru => soru.konuId === gorev.konuId && ids.delete(String(soru.tekrarSoruId)));
}

async function kayitlariEsitle(plan, kaynak, simdi) {
    if (!plan.aktifGun) return;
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
            if (hata.name !== "VersionError") throw hata;
        }
    }
    throw new PlanHatasi("Çalışma planı güncellendi. Lütfen tekrar dene.", 409);
}

const aktifMi = (plan, kaynak, simdi) => Boolean(plan.aktifGun && kaynak.ders && kaynak.konu && plan.gun === planGunu(simdi));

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

async function adayKaynaklariGetir(kullaniciId, bugun) {
    const dersler = await Ders.find(dersFiltresi(kullaniciId)).lean();
    const dersIds = dersler.map(ders => ders._id);
    const [haritalar, materyaller, sinavlar] = await Promise.all([
        KonuHaritasi.find({ kullaniciId, dersId: { $in: dersIds }, durum: "hazir" })
            .select("dersId durum parcaAtamaSurumu anaKonular.altKonular").lean(),
        Materyal.find({ kullaniciId, dersId: { $in: dersIds }, durum: "hazir", aktifIslemeId: { $ne: null } })
            .select("dersId _id").lean(),
        derslerinSinavlariniGetir(kullaniciId, dersIds, bugun),
    ]);
    const hazirlar = new Map();
    for (const materyal of materyaller) {
        const dersId = String(materyal.dersId);
        if (!hazirlar.has(dersId)) hazirlar.set(dersId, new Set());
        hazirlar.get(dersId).add(String(materyal._id));
    }
    const uygunHaritalar = haritalar.map(harita => {
        const hazir = hazirlar.get(String(harita.dersId));
        const altlar = altKonular(harita).filter(konu => konu.konuId && konu.kaynakMateryalIds?.some(id => hazir?.has(String(id))));
        return { ...harita, anaKonular: [{ altKonular: altlar }] };
    }).filter(harita => harita.anaKonular[0].altKonular.length);
    return { dersler, sinavlar, uygunHaritalar };
}

export async function planOlustur(kullaniciId, simdi = new Date()) {
    const bugun = planGunu(simdi);
    await GunlukPlan.init();
    const mevcut = await GunlukPlan.findOne({ kullaniciId, aktifGun: bugun });
    if (mevcut) {
        const guncel = await planGetir(kullaniciId, String(mevcut._id), simdi);
        if (guncel.aktif) return { plan: guncel, yeni: false };
    }
    const { dersler, sinavlar, uygunHaritalar } = await adayKaynaklariGetir(kullaniciId, bugun);
    if (!uygunHaritalar.length) throw new PlanHatasi("Plan oluşturmak için hazır bir ders ve kaynaklı alt konu gerekiyor.");
    const [hakimiyetler, gecmis] = await Promise.all([
        haritalardanKonuHakimiyetleriniGetir(kullaniciId, uygunHaritalar),
        GunlukPlan.find({ kullaniciId, gun: bugun }).select("dersId konuId gorevler").lean(),
    ]);
    const tamamlananlar = tamamlananlariGrupla(gecmis);
    const adaylar = oncelikliKonulariSirala(uygunHaritalar, hakimiyetler, enYakinSinavlariBul(sinavlar, bugun));
    const ilkKesinAday = adaylar.findIndex(aday => {
        const onceki = tamamlananlar.get(hedefAnahtari(aday)) ?? [];
        return !onceki.some(gorev => gorev.tur === "ozet") || !onceki.some(gorev => gorev.tur === testTuru(aday.hakimiyet));
    });
    const incelenecek = ilkKesinAday < 0 ? adaylar : adaylar.slice(0, ilkKesinAday + 1);
    const haritaMap = new Map(uygunHaritalar.map(harita => [String(harita.dersId), harita]));
    const kaynaklar = await gorevKaynaklariniGetir(kullaniciId, incelenecek, dersler, haritaMap, simdi);
    for (const hedef of incelenecek) {
        const ders = dersler.find(kayit => ayni(kayit._id, hedef.dersId));
        const gorevler = uygunGorevleriGetir(hedef, kaynaklar, tamamlananlar);
        if (!gorevler.length) continue;
        try {
            const plan = await GunlukPlan.create({
                kullaniciId, gun: bugun, aktifGun: bugun, dersId: ders._id, dersAdi: ders.dersAdi,
                konuId: hedef.konuId, konuAdi: hedef.konuAdi, gerekce: hedef.gerekce, oncelik: hedef.oncelik,
                hakimiyet: hedef.hakimiyet, sinavTarihi: hedef.sinav?.tarih, gorevler,
            });
            return { plan: sun(plan, ders, bugun), yeni: true };
        } catch (hata) {
            if (hata.code !== 11000) throw hata;
            const aktif = await GunlukPlan.findOne({ kullaniciId, aktifGun: bugun });
            if (aktif) return { plan: await planGetir(kullaniciId, String(aktif._id), simdi), yeni: false };
            throw new PlanHatasi("Çalışma planı değişti. Lütfen tekrar dene.", 409);
        }
    }
    throw new PlanHatasi("Bugün yeni bir görev önerilebilecek konu bulunamadı.");
}

export async function planGetir(kullaniciId, planId, simdi = new Date()) {
    const { plan, kaynak } = await planlaCalis(kullaniciId, planId, undefined, simdi);
    return sun(plan, kaynak.ders, planGunu(simdi), Boolean(kaynak.ders && kaynak.konu));
}

export async function planlariListele(kullaniciId) {
    const bugun = planGunu();
    const planlar = await GunlukPlan.find({ kullaniciId }).sort({ gun: -1, _id: -1 });
    if (!planlar.length) return [];
    const dersler = await Ders.find({ ...dersFiltresi(kullaniciId), _id: { $in: planlar.map(plan => plan.dersId) } }).select("renk simge").lean();
    const dersMap = new Map(dersler.map(ders => [String(ders._id), ders]));
    const aktif = planlar.find(plan => plan.aktifGun === bugun);
    const guncel = aktif && await planGetir(kullaniciId, String(aktif._id));
    return planlar.map(plan => guncel && ayni(guncel._id, plan._id) ? guncel : sun(plan, dersMap.get(String(plan.dersId)), bugun));
}

export async function planYenile(kullaniciId, planId) {
    const { plan, kaynak } = await planlaCalis(kullaniciId, planId, async (plan, kaynak, simdi) => {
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
        if (!aktifMi(plan, kaynak, simdi) || gorev.kullanilamaz || gorev.durum === "tamamlandi") throw new PlanHatasi("Bu görev artık başlatılamıyor.", 409);
        gorev.durum = "devam_ediyor";
        gorev.baslamaTarihi ??= simdi;
    });
    return sun(plan, kaynak.ders, planGunu());
}

export async function gorevTamamlanmasiniKontrolEt(kullaniciId, planId, gorevId, manuel) {
    const { plan, kaynak } = await gorevleCalis(kullaniciId, planId, gorevId, async ({ plan, kaynak, simdi, gorev }) => {
        if (!manuel || gorev.durum === "tamamlandi") return;
        if (!aktifMi(plan, kaynak, simdi) || gorev.tur !== "ozet" || gorev.durum !== "devam_ediyor") {
            throw new PlanHatasi("Bu görev manuel olarak tamamlanamaz.", 409);
        }
        const ozet = await kayitliDersOzetiniGetir({ kullaniciId, dersId: plan.dersId, konuId: plan.konuId, tur: "konu", uzunluk: "kisa" });
        gorevTamamla(gorev, simdi, ozet._id);
        aktifligiGuncelle(plan);
    });
    return sun(plan, kaynak.ders, planGunu(), Boolean(kaynak.ders && kaynak.konu));
}

async function testGoreviniGetir(kullaniciId, planId, gorevId) {
    const { sonuc } = await gorevleCalis(kullaniciId, planId, gorevId, ({ plan, kaynak, simdi, gorev }) => {
        if (!aktifMi(plan, kaynak, simdi) || gorev.kullanilamaz || gorev.durum !== "devam_ediyor" || !testTurleri.has(gorev.tur)) {
            throw new PlanHatasi("Bu test görevi artık kullanılabilir değil.", 409);
        }
        return { dersId: plan.dersId, konuId: plan.konuId, gorev };
    });
    return sonuc;
}

export async function planTestOnerisi(kullaniciId, planId, gorevId) {
    const { dersId, konuId, gorev } = await testGoreviniGetir(kullaniciId, planId, gorevId);
    if (gorev.tur === "yanlis") throw yok();
    return { dersId, oneri: await adaptifTestOnerisiniGetir({ kullaniciId, dersId, konuId }) };
}

export async function testSonucunuPlanaYansit(kullaniciId, test) {
    const plan = await GunlukPlan.findOne({ kullaniciId, dersId: test.dersId, "gorevler._id": test.planGorevId }).select("_id").lean();
    if (plan) await gorevTamamlanmasiniKontrolEt(kullaniciId, String(plan._id), String(test.planGorevId), false);
}

export async function planTestBaslat(kullaniciId, planId, gorevId) {
    const { dersId, konuId, gorev } = await testGoreviniGetir(kullaniciId, planId, gorevId);
    const mevcut = await Test.findOne({ kullaniciId, dersId, planGorevId: gorev._id, durum: { $in: ["hazirlandi", "devam_ediyor"] } }).select("_id").lean();
    if (mevcut) return { dersId, testId: mevcut._id };
    if (gorev.tur === "yanlis") {
        const test = await tekrarTestiOlustur(kullaniciId, dersId, hedefler(gorev), gorev);
        if (!test) throw new PlanHatasi("Bu göreve ait sorular artık kullanılamıyor.", 409);
        return test;
    }
    const test = await adaptifTestOlustur({ kullaniciId, dersId, konuId, planGorevId: gorev._id });
    return { dersId, testId: test._id };
}
