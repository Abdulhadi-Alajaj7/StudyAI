import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import {
    ArrowLeftIcon, ArrowUturnRightIcon, BookOpenIcon, CalendarDaysIcon, CheckCircleIcon,
    ChevronRightIcon, ClipboardDocumentListIcon, ExclamationTriangleIcon, InformationCircleIcon,
    PlusIcon, RectangleStackIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import DersGorunumSimgesi from "../components/DersGorunumSimgesi.jsx";
import { calismaPlaniApi } from "../services/calismaPlaniApi.mjs";
import dersOzetiApi from "../services/dersOzetiApi.mjs";
import { calismaPlaniYolu, planGorevHedefi, planGorevSorgusu } from "../utils/calismaPlaniYollari.mjs";
import { kalanSinavGunu, sinavTarihiniYaz } from "../utils/sinavYardimcilari.mjs";
import { testCozmeYolu } from "../utils/testlerYardimcilari.mjs";
import { OzetIcerigi } from "./DersOzet.jsx";
import { CalismaKartlariIcerigi } from "./DersCalismaKartlari.jsx";
import { YanlislarIcerigi } from "./Yanlislarim.jsx";
import { TestSonucuIcerigi } from "./TestSonucu.jsx";

const gorevBilgileri = {
    ozet: ["Konu Tekrarı", "Özete Git", BookOpenIcon],
    kart: ["Kart Tekrarı", "Kartları Tekrar Et", RectangleStackIcon],
    yanlis: ["Yanlışlardan Tekrar", "Yanlışları Tekrar Et", ExclamationTriangleIcon],
    adaptif: ["Adaptif Test", "Teste Başla", ClipboardDocumentListIcon],
    tanilayici: ["Tanılayıcı Test", "Teste Başla", ClipboardDocumentListIcon],
};
const birincil = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#5943df] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4933c9] disabled:opacity-50";
const ikincilDugme = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-500/40 px-4 py-2 text-sm font-semibold hover:border-violet-500 disabled:opacity-50";
const panel = koyu => koyu ? "border-[#344363] bg-[#121c30]" : "border-[#e2e5ee] bg-white";
const ikincil = koyu => koyu ? "text-[#a7b4cb]" : "text-slate-600";
const yuzdeYaz = deger => deger == null ? "Henüz Veri Yok" : `%${Math.round(deger)}`;
const sinavaKalan = gun => gun === 0 ? "Sınav bugün" : `Sınava ${gun} gün kaldı`;
const hataMesaji = (hata, varsayilan) => hata.response?.data?.hata || hata.kullaniciMesaji || varsayilan;
const renkler = { zayif: "bg-rose-400", gelistirilmeli: "bg-amber-400", iyi: "bg-emerald-400" };

function Durum({ durum, kullanilamaz }) {
    const [ad, renk] = kullanilamaz ? ["Kaynak Kullanılamıyor", "bg-slate-500/15"] : {
        bekliyor: ["Bekliyor", "bg-slate-500/15"],
        devam_ediyor: ["Devam Ediyor", "bg-violet-500/15"],
        tamamlandi: ["Tamamlandı", "bg-emerald-500/15"],
        atlandi: ["Atlandı", "bg-amber-500/15"],
        arsivlendi: ["Arşivlendi", "bg-slate-500/15"],
    }[durum];
    return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${renk}`}>
        {durum === "tamamlandi" && <CheckCircleIcon className="size-4 text-emerald-500" aria-hidden="true" />}{ad}
    </span>;
}

function Ilerleme({ plan, isDark, detay = false }) {
    const ilerlenen = plan.ilerlenen ?? plan.tamamlanan;
    return <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
            {detay && <h2 className="text-lg">Plan İlerlemesi</h2>}
            <span className="tabular-nums">{ilerlenen}/{plan.toplam} {plan.kapsam === "ana" ? "Adım" : "Görev"}</span>
        </div>
        <div className={`h-2.5 overflow-hidden rounded-full ${isDark ? "bg-[#2c3955]" : "bg-slate-200"}`} role="progressbar"
            aria-label="Plan ilerlemesi" aria-valuenow={plan.yuzde}>
            <div className={`h-full rounded-full ${plan.durum === "tamamlandi" ? "bg-emerald-500" : "bg-violet-500"}`}
                style={{ width: `${plan.yuzde}%` }} />
        </div>
        {detay && plan.atlanan > 0 && <p className={`mt-2 text-xs ${ikincil(isDark)}`}>
            {plan.tamamlanan} tamamlanan · {plan.atlanan} atlanan
        </p>}
    </div>;
}

function DersSecimiModal({ isDark, tetikleyici, onKapat, onOlustur }) {
    const dialogRef = useRef(null);
    const islem = useRef(false);
    const baslik = useId();
    const aciklama = useId();
    const [dersler, setDersler] = useState(null);
    const [hata, setHata] = useState("");
    const [deneme, setDeneme] = useState(0);
    const [secim, setSecim] = useState("");
    const [mesgul, setMesgul] = useState(false);

    useEffect(() => {
        const dialog = dialogRef.current;
        const overflow = document.body.style.overflow;
        dialog.showModal();
        dialog.querySelector("[data-ilk-odak]")?.focus();
        document.body.style.overflow = "hidden";
        return () => {
            dialog.close();
            document.body.style.overflow = overflow;
            if (tetikleyici?.isConnected) tetikleyici.focus({ preventScroll: true });
        };
    }, [tetikleyici]);

    useEffect(() => {
        const controller = new AbortController();
        calismaPlaniApi.uygunDersler(controller.signal).then(data => {
            if (!controller.signal.aborted) setDersler(data.dersler);
        }).catch(hata => {
            if (!controller.signal.aborted) setHata(hataMesaji(hata, "Dersler yüklenemedi."));
        });
        return () => controller.abort();
    }, [deneme]);

    async function olustur(event) {
        event.preventDefault();
        if (!secim || islem.current) return;
        islem.current = true;
        setMesgul(true);
        setHata("");
        try {
            const { plan } = await calismaPlaniApi.olustur(secim);
            onOlustur(plan);
        } catch (hata) {
            setHata(hataMesaji(hata, "Çalışma planı oluşturulamadı."));
        } finally {
            islem.current = false;
            setMesgul(false);
        }
    }

    return <dialog ref={dialogRef} aria-labelledby={baslik} aria-describedby={aciklama}
        className={`m-auto w-[calc(100%-2rem)] max-w-2xl overflow-visible rounded-2xl border p-0 shadow-2xl backdrop:bg-slate-950/65 ${panel(isDark)} ${isDark ? "text-slate-100 [color-scheme:dark]" : "text-slate-900"}`}
        onCancel={event => { event.preventDefault(); if (!mesgul) onKapat(); }}
        onClick={event => { if (event.target === event.currentTarget && !mesgul) onKapat(); }}>
        <form onSubmit={olustur} className="flex max-h-[min(88dvh,46rem)] flex-col gap-4 p-4 sm:gap-5 sm:p-6">
            <header className="flex shrink-0 items-start gap-3">
                <span className="rounded-xl bg-violet-500/15 p-2.5 text-violet-500"><CalendarDaysIcon className="size-6" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                    <h2 id={baslik} className="text-xl font-bold sm:text-2xl">Çalışma Planı Oluştur</h2>
                    <p id={aciklama} className={`text-sm ${ikincil(isDark)}`}>Çalışmak istediğin dersi seç.</p>
                </div>
                <button type="button" data-ilk-odak aria-label="Pencereyi kapat" disabled={mesgul} onClick={onKapat}
                    className="rounded-lg p-1.5 hover:bg-slate-500/15"><XMarkIcon className="size-5" aria-hidden="true" /></button>
            </header>
            <div className="min-h-0 space-y-2 overflow-y-auto pr-1 [scrollbar-width:thin] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-500/60 [&::-webkit-scrollbar]:w-1.5">
                {!dersler && !hata && <p role="status" className="p-3">Dersler yükleniyor…</p>}
                {dersler?.length === 0 && <p className="p-3">Çalışma planı oluşturabileceğin hazır bir ders bulunmuyor.</p>}
                {dersler?.map(ders => {
                    const deger = ders.hakimiyet.gosterimYuzdesi;
                    return <label key={ders._id}
                        className={`grid cursor-pointer grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-xl border p-3 focus-within:ring-2 focus-within:ring-violet-400 sm:grid-cols-[auto_auto_minmax(0,1fr)_minmax(9rem,0.9fr)] ${secim === ders._id ? "border-violet-500 bg-violet-500/15" : "border-slate-500/25 hover:border-violet-400"}`}>
                        <input type="radio" name="plan-dersi" value={ders._id} checked={secim === ders._id} disabled={mesgul}
                            onChange={() => setSecim(ders._id)} className="size-5 accent-violet-600" aria-label={ders.dersAdi} />
                        <DersGorunumSimgesi renk={ders.renk} simge={ders.simge} isDark={isDark} />
                        <span className="min-w-0">
                            <span className="block break-words font-bold">{ders.dersAdi}</span>
                            <span className={`mt-1 flex items-center gap-1.5 text-xs ${ikincil(isDark)}`}>
                                <CalendarDaysIcon className="size-4 shrink-0" aria-hidden="true" />
                                {ders.sinav ? sinavaKalan(ders.sinav.kalanGun) : "Yaklaşan sınav yok"}
                            </span>
                        </span>
                        <span className="col-span-3 min-w-0 sm:col-span-1">
                            <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                                <span className={ikincil(isDark)}>Ders Hâkimiyeti</span><strong>{yuzdeYaz(deger)}</strong>
                            </span>
                            <span className={`mt-1.5 block h-2 overflow-hidden rounded-full ${isDark ? "bg-slate-700" : "bg-slate-200"}`} aria-hidden="true">
                                {deger != null && <span className={`block h-full rounded-full ${renkler[ders.hakimiyet.gosterimDurumu]}`}
                                    style={{ width: `${deger}%` }} />}
                            </span>
                            {ders.hakimiyet.onDegerlendirme && <span className={`text-[11px] ${ikincil(isDark)}`}>Ön Değerlendirme</span>}
                        </span>
                    </label>;
                })}
            </div>
            {hata && <div role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm">
                {hata}
                {!dersler && <button type="button" className="ml-2 font-semibold underline" onClick={() => { setHata(""); setDeneme(s => s + 1); }}>Tekrar Dene</button>}
            </div>}
            <footer className="flex shrink-0 flex-wrap justify-end gap-2">
                <button type="button" className={ikincilDugme} disabled={mesgul} onClick={onKapat}>Vazgeç</button>
                <button type="submit" className={birincil} disabled={!secim || mesgul}>{mesgul ? "Plan hazırlanıyor…" : "Plan Oluştur"}</button>
            </footer>
        </form>
    </dialog>;
}

const ozetIstekleri = new Map();

function planOzetiniGetir(planId, dersId, konuId, olusturulabilir) {
    const anahtar = `${planId}:${olusturulabilir}`;
    if (ozetIstekleri.has(anahtar)) return ozetIstekleri.get(anahtar);
    const girdi = { tur: "konu", konuId, uzunluk: "orta" };
    const getir = () => dersOzetiApi.kayitliOzetiGetir(dersId, girdi);
    const istek = (async () => {
        try {
            return await getir();
        } catch (hata) {
            if (hata.response?.data?.kod !== "OZET_BULUNAMADI" || !olusturulabilir) throw hata;
        }
        try {
            return await dersOzetiApi.ozetOlustur(dersId, girdi);
        } catch (hata) {
            if (hata.response?.data?.kod !== "OZET_OLUSTURULUYOR") throw hata;
            for (let i = 0; i < 30; i++) {
                await new Promise(resolve => setTimeout(resolve, 3000));
                try {
                    return await getir();
                } catch (getirmeHatasi) {
                    if (getirmeHatasi.response?.data?.kod !== "OZET_BULUNAMADI") throw getirmeHatasi;
                }
            }
            throw hata;
        }
    })().finally(() => ozetIstekleri.delete(anahtar));
    ozetIstekleri.set(anahtar, istek);
    return istek;
}

function PlanOzeti({ plan, isDark, aktif, mesgul, tamamla }) {
    const [durum, setDurum] = useState(null);
    const [deneme, setDeneme] = useState(0);
    const { _id, dersId, konuId } = plan;
    useEffect(() => {
        let guncel = true;
        planOzetiniGetir(_id, dersId, konuId, aktif).then(({ data }) => {
            if (guncel) setDurum({ ozet: data.ozet });
        }).catch(hata => {
            if (guncel) setDurum({ hata: hataMesaji(hata, "Konu özeti yüklenemedi.") });
        });
        return () => { guncel = false; };
    }, [_id, dersId, konuId, aktif, deneme]);

    return <div className={`rounded-2xl border ${panel(isDark)}`}>
        {!durum && <p role="status" className="p-5">Konu özeti hazırlanıyor…</p>}
        {durum?.hata && <div className="space-y-3 p-5" role="alert">
            <p>{durum.hata}</p>
            <button type="button" className={ikincilDugme} onClick={() => { setDurum(null); setDeneme(s => s + 1); }}>Tekrar Dene</button>
        </div>}
        {durum?.ozet && <>
            <OzetIcerigi ozet={durum.ozet} baslik={plan.konuAdi} isDark={isDark} uzunluguGizle />
            {aktif && <div className="border-t border-slate-500/20 p-4 sm:px-6">
                <button type="button" className={birincil} disabled={mesgul} onClick={tamamla}>Konu Tekrarını Tamamla</button>
            </div>}
        </>}
    </div>;
}

function PlanAdimi({ plan, gorev, isDark, mesgul, tamamla, atla, testBaslat, testeGit }) {
    const [sonucuGoster, setSonucuGoster] = useState(gorev.tur === "adaptif");
    const kapsam = useMemo(() => ({
        konuId: plan.konuId, konuAdi: plan.konuAdi, altKonular: plan.altKonular ?? [], baslamaTarihi: gorev.baslamaTarihi,
    }), [plan.konuId, plan.konuAdi, plan.altKonular, gorev.baslamaTarihi]);
    const baglanti = useMemo(() => ({ plan: plan._id, gorev: gorev._id }), [plan._id, gorev._id]);
    const aktif = plan.aktif && gorev.durum === "devam_ediyor";

    if (gorev.tur === "ozet" && plan.kaynakVar) return <PlanOzeti {...{ plan, isDark, aktif, mesgul, tamamla }} />;
    if (gorev.tamamlayanKayitId && ["adaptif", "yanlis"].includes(gorev.tur) && plan.kaynakVar) {
        return <div className="space-y-3">
            {gorev.tur === "yanlis" && <button type="button" className={ikincilDugme} aria-expanded={sonucuGoster}
                onClick={() => setSonucuGoster(s => !s)}>{sonucuGoster ? "Tekrar Testi Sonucunu Gizle" : "Tekrar Testi Sonucunu İncele"}</button>}
            {sonucuGoster && <TestSonucuIcerigi isDark={isDark} ders={{ dersAdi: plan.dersAdi }} dersId={plan.dersId}
                testId={gorev.tamamlayanKayitId} beklenenBaglanti={baglanti} gomulu />}
        </div>;
    }
    if (!aktif) return <div className={`rounded-2xl border p-5 ${panel(isDark)}`}>
        <Durum durum={gorev.durum === "devam_ediyor" ? "arsivlendi" : gorev.durum} />
    </div>;
    if (gorev.tur === "kart") return <CalismaKartlariIcerigi isDark={isDark} dersId={plan.dersId} planKapsami={kapsam}
        planEylemleri={({ degerlendirildi, kaydediliyor }) => <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={birincil} disabled={mesgul || kaydediliyor || !degerlendirildi} onClick={tamamla}>Kart Tekrarını Tamamla</button>
            {!degerlendirildi && <button type="button" className={ikincilDugme} disabled={mesgul || kaydediliyor} onClick={atla}>Bu Adımı Geç</button>}
        </div>} />;
    if (gorev.tur === "yanlis" && !plan.devamEdenTestId) return <YanlislarIcerigi planGorevi={{ plan, gorev }}
        planEylemleri={() => <button type="button" className={birincil} disabled={mesgul} onClick={atla}>Sonraki Adıma Geç</button>} />;
    return <div className={`space-y-4 rounded-2xl border p-5 ${panel(isDark)}`}>
        <div>
            <h3 className="text-lg font-bold">{plan.konuAdi}</h3>
            <p className={`mt-1 text-sm ${ikincil(isDark)}`}>{gorev.tur === "yanlis"
                ? "Yanlışlardan tekrar testine kaldığın yerden devam edebilirsin."
                : "20 soru · Alt konulardaki performansına göre hazırlanan testle konu hâkimiyetini değerlendir."}</p>
        </div>
        <button type="button" className={birincil} disabled={mesgul}
            onClick={plan.devamEdenTestId ? () => testeGit(plan.devamEdenTestId) : testBaslat}>
            {plan.devamEdenTestId ? "Teste Devam Et" : mesgul ? "Test hazırlanıyor…" : "Testi Oluştur"}
        </button>
    </div>;
}

function PlanIcerigi({ planId, isDark }) {
    const navigate = useNavigate();
    const [sorgu] = useSearchParams();
    const donusAdimi = sorgu.get("adim");
    const [veri, setVeri] = useState(null);
    const [hata, setHata] = useState("");
    const [deneme, setDeneme] = useState(0);
    const [bekleyen, setBekleyen] = useState(false);
    const [modal, setModal] = useState(null);
    const [adim, setAdim] = useState(null);
    const islem = useRef(false);
    const hataRef = useRef(null);
    const adimBasligi = useRef(null);
    const adimDegisti = useRef(false);
    const kart = panel(isDark);
    const soluk = ikincil(isDark);

    useEffect(() => {
        const controller = new AbortController();
        const istek = planId ? calismaPlaniApi.getir(planId, controller.signal) : calismaPlaniApi.listele(controller.signal);
        istek.then(data => { if (!controller.signal.aborted) setVeri(data); })
            .catch(err => { if (!controller.signal.aborted) setHata(hataMesaji(err, "Çalışma planı yüklenemedi.")); });
        return () => controller.abort();
    }, [planId, deneme]);

    useEffect(() => {
        if (hata) hataRef.current?.focus({ preventScroll: true });
    }, [hata]);

    async function calistir(fn) {
        if (islem.current) return;
        islem.current = true;
        setHata("");
        setBekleyen(true);
        try {
            await fn();
        } catch (err) {
            setHata(hataMesaji(err, "İşlem tamamlanamadı. Lütfen tekrar dene."));
        } finally {
            setBekleyen(false);
            islem.current = false;
        }
    }

    const plan = veri?.plan;
    const ana = plan?.kapsam === "ana";
    const aktifGorev = plan?.gorevler.find(gorev => gorev.durum === "devam_ediyor");
    const seciliGorev = plan?.gorevler.find(gorev => gorev._id === (adim ?? donusAdimi) && gorev.durum !== "bekliyor")
        ?? aktifGorev ?? plan?.gorevler.at(-1);
    const seciliId = seciliGorev?._id;

    useEffect(() => {
        if (adimDegisti.current) adimBasligi.current?.focus({ preventScroll: true });
    }, [seciliId]);

    async function ilerlet(atla) {
        const istek = atla ? calismaPlaniApi.goreviAtla(planId, seciliId) : calismaPlaniApi.goreviKontrolEt(planId, seciliId, true);
        const data = await istek;
        adimDegisti.current = true;
        setAdim(data.plan.gorevler.find(gorev => gorev.durum === "devam_ediyor")?._id ?? seciliId);
        setVeri(data);
    }

    const testeGit = testId => navigate(testCozmeYolu(plan.dersId, testId) + planGorevSorgusu(planId, seciliId));
    const baslangic = plan?.hakimiyet;
    const bitis = plan?.bitisHakimiyeti;
    const fark = baslangic != null && bitis != null ? Math.round((bitis - baslangic) * 10) / 10 : null;
    const sinav = ana && plan.aktif ? plan.sinav?.kalanGun
        : plan?.sinavTarihi ? kalanSinavGunu(plan.sinavTarihi, plan.gun) : null;
    return <main dir="ltr" className={`mx-auto max-w-6xl space-y-5 ${isDark ? "text-slate-100" : "text-slate-900"}`}>
        {planId && <Link to={calismaPlaniYolu()} className={`inline-flex items-center gap-2 text-sm font-semibold hover:underline ${soluk}`}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" /> Çalışma Planlarıma Dön
        </Link>}
        <header className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
                <span className="rounded-xl bg-violet-500/15 p-3 text-violet-500"><CalendarDaysIcon className="size-6" aria-hidden="true" /></span>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{planId ? "Çalışma Planı" : "Çalışma Planım"}</h1>
            </div>
            {!planId && <button type="button" className={birincil} onClick={event => setModal(event.currentTarget)}>
                <PlusIcon className="size-4" aria-hidden="true" /> Çalışma Planı Oluştur
            </button>}
            {plan && <div className="flex flex-wrap items-center gap-3">
                <time dateTime={plan.gun} className={`text-sm ${soluk}`}>{sinavTarihiniYaz(plan.gun)}</time>
                <Durum durum={plan.durum} />
            </div>}
        </header>
        {hata && <div ref={hataRef} tabIndex={-1} className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm" role="alert">
            {hata}
            {!veri && <button type="button" className="ml-3 font-semibold underline" onClick={() => { setHata(""); setDeneme(s => s + 1); }}>Tekrar Dene</button>}
        </div>}
        {!veri && !hata && <p className={`rounded-xl border p-5 text-sm ${kart}`} role="status">Çalışma planları yükleniyor…</p>}
        {veri?.planlar && <section className="space-y-3" aria-labelledby="planlar-baslik">
            <h2 id="planlar-baslik" className="text-xl font-bold">Çalışma Planlarım</h2>
            {!veri.planlar.length && <div className={`space-y-3 rounded-2xl border p-8 text-center ${kart}`}>
                <CalendarDaysIcon className="mx-auto size-9 text-violet-500" aria-hidden="true" />
                <h3 className="font-bold">Henüz çalışma planın yok.</h3>
            </div>}
            {veri.planlar.map(kayit => <Link key={kayit._id} to={calismaPlaniYolu(kayit._id)}
                className={`grid items-center gap-4 rounded-2xl border p-4 hover:border-violet-500 sm:grid-cols-[minmax(0,1fr)_minmax(165px,0.8fr)_auto] ${kart} ${kayit.aktif ? "ring-1 ring-violet-500/35" : ""}`}>
                <div className="flex min-w-0 items-center gap-3">
                    <DersGorunumSimgesi {...kayit.ders} isDark={isDark} />
                    <div className="min-w-0">
                        <h3 className="break-words font-bold">{kayit.dersAdi}</h3>
                        <p className={`break-words text-sm ${soluk}`}>{kayit.konuAdi}</p>
                        <time dateTime={kayit.gun} className={`text-xs ${soluk}`}>{sinavTarihiniYaz(kayit.gun)}</time>
                    </div>
                </div>
                <div className="grid gap-2">
                    <div><Durum durum={kayit.durum} /></div>
                    <Ilerleme plan={kayit} isDark={isDark} />
                </div>
                <ChevronRightIcon className="hidden size-5 sm:block" aria-hidden="true" />
            </Link>)}
        </section>}
        {plan && <>
            <section className={`space-y-4 rounded-2xl border p-4 sm:p-5 ${kart}`} aria-label="Çalışma planı hedefi">
                <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="flex min-w-0 items-start gap-3">
                        <DersGorunumSimgesi {...plan.ders} isDark={isDark} />
                        <div className="min-w-0">
                            <h2 className="break-words text-xl font-bold">{plan.dersAdi}</h2>
                            <p className={`break-words text-sm ${soluk}`}>{ana ? "Hedef ana konu" : "Hedef konu"} · {plan.konuAdi}</p>
                        </div>
                    </div>
                    <dl className="flex flex-wrap items-start gap-x-5 gap-y-3 text-sm">
                        <div className="sm:border-l sm:border-slate-500/30 sm:pl-5"><dt className={soluk}>{ana ? "Başlangıç Ana Konu Hâkimiyeti" : "Konu Hâkimiyeti"}</dt>
                            <dd className="font-bold">{yuzdeYaz(baslangic)}</dd>
                            {plan.hakimiyetOnDegerlendirme && <dd className={`text-xs ${soluk}`}>Ön Değerlendirme</dd>}
                        </div>
                        {plan.guncelHakimiyet && <div><dt className={soluk}>Güncel Hâkimiyet</dt><dd className="font-bold">{yuzdeYaz(plan.guncelHakimiyet.gosterimYuzdesi)}</dd>
                            {plan.guncelHakimiyet.onDegerlendirme && <dd className={`text-xs ${soluk}`}>Ön Değerlendirme</dd>}
                        </div>}
                        {sinav != null && <div><dt className={soluk}>{plan.aktif ? "Yaklaşan Sınav" : "Plan Günündeki Sınav"}</dt>
                            <dd className="font-bold text-violet-500">{sinavaKalan(sinav)}</dd></div>}
                    </dl>
                </div>
                <p className="flex items-start gap-2 rounded-xl bg-violet-500/10 px-3 py-2 text-sm">
                    <InformationCircleIcon className="size-5 shrink-0 text-violet-500" aria-hidden="true" />
                    <span><strong>Seçilme Nedeni</strong> · {plan.gerekce}</span>
                </p>
            </section>
            {!plan.kaynakVar && <p className={`text-sm ${soluk}`}>Bu planın dersi veya hedef konusu artık kullanılamıyor.</p>}
            <Ilerleme plan={plan} isDark={isDark} detay />
            {ana ? <>
                <nav aria-label="Çalışma adımları" className="grid grid-cols-2 gap-2 xl:grid-cols-4">
                    {plan.gorevler.map((gorev, i) => {
                        const [baslik, , Simge] = gorevBilgileri[gorev.tur];
                        const secili = gorev._id === seciliId;
                        const DurumSimgesi = gorev.durum === "tamamlandi" ? CheckCircleIcon : gorev.durum === "atlandi" ? ArrowUturnRightIcon : Simge;
                        return <button type="button" key={gorev._id} disabled={gorev.durum === "bekliyor"}
                            aria-current={secili ? "step" : undefined} onClick={() => { adimDegisti.current = true; setAdim(gorev._id); setHata(""); }}
                            className={`flex min-w-0 items-center gap-2 rounded-xl border p-2.5 text-left text-xs font-semibold disabled:opacity-60 sm:p-3 sm:text-sm ${secili ? "border-violet-400 bg-[#5943df] text-white" : kart}`}>
                            <DurumSimgesi className={`size-5 shrink-0 ${!secili && gorev.durum === "tamamlandi" ? "text-emerald-500" : !secili && gorev.durum === "atlandi" ? "text-amber-500" : ""}`} aria-hidden="true" />
                            <span className="min-w-0 break-words">{i + 1}. {baslik}
                                {gorev.durum === "atlandi" && <small className="block">Atlandı</small>}
                                {gorev.durum === "tamamlandi" && <span className="sr-only"> Tamamlandı</span>}
                            </span>
                        </button>;
                    })}
                </nav>
                {seciliGorev && <section aria-labelledby="plan-adim-basligi" className="space-y-3">
                    <h2 id="plan-adim-basligi" ref={adimBasligi} tabIndex={-1} className="text-lg font-bold">{gorevBilgileri[seciliGorev.tur][0]}</h2>
                    <PlanAdimi key={seciliId} plan={plan} gorev={seciliGorev} isDark={isDark} mesgul={bekleyen}
                        tamamla={() => calistir(() => ilerlet(false))} atla={() => calistir(() => ilerlet(true))} testeGit={testeGit}
                        testBaslat={() => calistir(async () => {
                            const { testId } = await calismaPlaniApi.testBaslat(planId, seciliId);
                            testeGit(testId);
                        })} />
                </section>}
            </> : <section aria-label="Plan görevleri" className="space-y-3">
                {plan.gorevler.map((gorev, i) => {
                    const [baslik, eylem, Simge] = gorevBilgileri[gorev.tur];
                    return <article key={gorev._id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${kart}`}>
                        <Simge className="size-5 text-violet-500" aria-hidden="true" />
                        <h3 className="min-w-0 flex-1 font-bold">{i + 1}. {baslik}</h3>
                        <Durum durum={!plan.aktif && gorev.durum === "devam_ediyor" ? "arsivlendi" : gorev.durum} kullanilamaz={gorev.kullanilamaz} />
                        {plan.aktif && !gorev.kullanilamaz && gorev.durum !== "tamamlandi" && <button type="button" className={ikincilDugme}
                            disabled={bekleyen} onClick={() => calistir(async () => {
                                await calismaPlaniApi.gorevBaslat(planId, gorev._id);
                                navigate(planGorevHedefi(plan, gorev));
                            })}>{eylem}<ChevronRightIcon className="size-4" aria-hidden="true" /></button>}
                    </article>;
                })}
            </section>}
            {plan.durum === "tamamlandi" && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                <div>
                    <p className="font-bold">Tebrikler! Çalışma planını tamamladın.</p>
                    {ana && <p className={`mt-1 text-sm ${soluk}`}>
                        Başlangıç {yuzdeYaz(baslangic)} · Tamamlandığında {yuzdeYaz(bitis)}
                        {plan.bitisHakimiyetOnDegerlendirme && " (ön değerlendirme)"}
                        {fark !== null && ` · Değişim ${fark > 0 ? "+" : ""}${fark.toLocaleString("tr-TR")} yüzde puan`}
                    </p>}
                </div>
                <button type="button" className={birincil} onClick={event => setModal(event.currentTarget)}>Yeni Çalışma Planı Oluştur</button>
            </div>}
        </>}
        {modal && <DersSecimiModal isDark={isDark} tetikleyici={modal} onKapat={() => setModal(null)} onOlustur={plan => {
            setModal(null);
            navigate(calismaPlaniYolu(plan._id));
        }} />}
    </main>;
}

export default function CalismaPlani() {
    const { isDark } = useOutletContext();
    const { planId } = useParams();
    return <PlanIcerigi key={planId || "liste"} isDark={isDark} planId={planId} />;
}
