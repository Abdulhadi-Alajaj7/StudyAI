import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import {
    ArrowLeftIcon, ArrowUturnRightIcon, BookOpenIcon, CalendarDaysIcon, CheckCircleIcon,
    ArrowTrendingDownIcon, ArrowTrendingUpIcon, ChartBarIcon, ChevronRightIcon, ClipboardDocumentListIcon,
    DocumentTextIcon, ExclamationTriangleIcon, InformationCircleIcon, LockClosedIcon, MagnifyingGlassIcon,
    PlayCircleIcon, PlusIcon, RectangleStackIcon, TrashIcon, TrophyIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import DersGorunumSimgesi from "../components/DersGorunumSimgesi.jsx";
import { calismaPlaniApi } from "../services/calismaPlaniApi.mjs";
import dersOzetiApi from "../services/dersOzetiApi.mjs";
import { calismaPlaniYolu, planGorevHedefi, planGorevSorgusu } from "../utils/calismaPlaniYollari.mjs";
import { aramaMetni, kalanSinavGunu, sinavTarihiniYaz } from "../utils/sinavYardimcilari.mjs";
import { dersDetayYolu, gecerliDersKimligiMi } from "../utils/dersDetayYollari.mjs";
import { testCozmeYolu, testSonucYolu } from "../utils/testlerYardimcilari.mjs";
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
const dugmeBoyutu = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50";
const ikincilDugme = `${dugmeBoyutu} border border-slate-500/40 hover:border-violet-500`;
const panel = koyu => koyu ? "border-[#344363] bg-[#121c30]" : "border-[#e2e5ee] bg-white";
const ikincil = koyu => koyu ? "text-[#a7b4cb]" : "text-slate-600";
const yuzdeYaz = deger => deger == null ? "Henüz Veri Yok" : `%${Math.round(deger)}`;
const sinavaKalan = gun => gun === 0 ? "Sınav bugün" : `Sınava ${gun} gün kaldı`;
const hataMesaji = (hata, varsayilan) => hata.response?.data?.hata || hata.kullaniciMesaji || varsayilan;
const renkler = { zayif: "bg-rose-400", gelistirilmeli: "bg-amber-400", iyi: "bg-emerald-400" };
const dialogSinifi = isDark => `m-auto w-[calc(100%-2rem)] rounded-2xl border p-0 shadow-2xl backdrop:bg-slate-950/65 ${panel(isDark)} ${isDark ? "text-slate-100 [color-scheme:dark]" : "text-slate-900"}`;

function usePlanDialog(tetikleyici, yedekTetikleyici) {
    const dialogRef = useRef(null);
    useEffect(() => {
        const dialog = dialogRef.current;
        const yedek = yedekTetikleyici?.current;
        const overflow = document.body.style.overflow;
        dialog.showModal();
        dialog.querySelector("[data-ilk-odak]")?.focus();
        document.body.style.overflow = "hidden";
        return () => {
            dialog.close();
            document.body.style.overflow = overflow;
            const hedef = tetikleyici?.isConnected && !tetikleyici.disabled ? tetikleyici : yedek;
            hedef?.focus({ preventScroll: true });
        };
    }, [tetikleyici, yedekTetikleyici]);
    return dialogRef;
}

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

function DersSecimiModal({ isDark, tetikleyici, yedekTetikleyici, onKapat, onOlustur }) {
    const dialogRef = usePlanDialog(tetikleyici, yedekTetikleyici);
    const islem = useRef(false);
    const baslik = useId();
    const aciklama = useId();
    const [dersler, setDersler] = useState(null);
    const [hata, setHata] = useState("");
    const [deneme, setDeneme] = useState(0);
    const [secim, setSecim] = useState("");
    const [arama, setArama] = useState("");
    const [mesgul, setMesgul] = useState(false);
    const sorgu = aramaMetni(arama.trim());
    const gorunenDersler = dersler?.filter(ders => aramaMetni(ders.dersAdi).includes(sorgu));
    const secilebilir = gorunenDersler?.some(ders => ders._id === secim && ders.uygun);

    useEffect(() => {
        const controller = new AbortController();
        calismaPlaniApi.dersSecenekleri(controller.signal).then(data => {
            if (!controller.signal.aborted) setDersler(data.dersler);
        }).catch(hata => {
            if (!controller.signal.aborted) setHata(hataMesaji(hata, "Dersler yüklenemedi."));
        });
        return () => controller.abort();
    }, [deneme]);

    async function olustur(event) {
        event.preventDefault();
        if (!secilebilir || islem.current) return;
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
        className={`max-w-2xl overflow-visible ${dialogSinifi(isDark)}`}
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
            <div className="relative shrink-0">
                <MagnifyingGlassIcon className={`pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 ${ikincil(isDark)}`} aria-hidden="true" />
                <input type="search" aria-label="Derslerde ara" placeholder="Derslerde ara..." value={arama} disabled={mesgul}
                    onChange={event => setArama(event.target.value)}
                    onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
                    className={`w-full rounded-xl border py-2.5 pr-4 pl-10 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 ${isDark ? "border-slate-600 bg-slate-800/55" : "border-slate-300 bg-white"}`} />
            </div>
            <div className="min-h-0 space-y-2 overflow-y-auto pr-1 [scrollbar-width:thin] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-500/60 [&::-webkit-scrollbar]:w-1.5">
                {!dersler && !hata && <p role="status" className="p-3">Dersler yükleniyor…</p>}
                {gorunenDersler?.length === 0 && <p role="status" className="p-3">
                    {sorgu ? "Aramanla eşleşen ders bulunamadı." : "Henüz ders bulunmuyor."}
                </p>}
                {gorunenDersler?.map(ders => {
                    const deger = ders.hakimiyet.gosterimYuzdesi;
                    const nedenId = `${baslik}-${ders._id}-neden`;
                    return <label key={ders._id}
                        className={`grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 rounded-xl border p-3 focus-within:ring-2 focus-within:ring-violet-400 sm:grid-cols-[auto_auto_minmax(0,1fr)_minmax(9rem,0.9fr)] ${!ders.uygun ? "cursor-not-allowed border-slate-500/20 bg-slate-500/10" : secim === ders._id ? "cursor-pointer border-violet-500 bg-violet-500/15" : "cursor-pointer border-slate-500/25 hover:border-violet-400"}`}>
                        <input type="radio" name="plan-dersi" value={ders._id} checked={secim === ders._id} disabled={mesgul || !ders.uygun}
                            aria-describedby={ders.uygun ? undefined : nedenId}
                            onChange={() => setSecim(ders._id)} className="size-5 accent-violet-600" aria-label={ders.dersAdi} />
                        <DersGorunumSimgesi renk={ders.renk} simge={ders.simge} isDark={isDark} />
                        <span className="min-w-0">
                            <span className="block break-words font-bold">{ders.dersAdi}</span>
                            <span className={`mt-1 flex items-center gap-1.5 text-xs ${ikincil(isDark)}`}>
                                <CalendarDaysIcon className="size-4 shrink-0" aria-hidden="true" />
                                {ders.sinav ? sinavaKalan(ders.sinav.kalanGun) : "Yaklaşan sınav yok"}
                            </span>
                            {!ders.uygun && <span id={nedenId} className={`mt-1 flex items-start gap-1.5 text-xs ${ikincil(isDark)}`}>
                                <LockClosedIcon className="size-4 shrink-0" aria-hidden="true" />{ders.uygunOlmamaNedeni}
                            </span>}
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
                <button type="submit" className={birincil} disabled={!secilebilir || mesgul}>{mesgul ? "Plan hazırlanıyor…" : "Plan Oluştur"}</button>
            </footer>
        </form>
    </dialog>;
}

function PlanSilmeModal({ isDark, tetikleyici, yedekTetikleyici, onKapat, onSilindi }) {
    const dialogRef = usePlanDialog(tetikleyici, yedekTetikleyici);
    const istek = useRef(false);
    const baslik = useId();
    const aciklama = useId();
    const [siliniyor, setSiliniyor] = useState(false);
    const [hata, setHata] = useState("");

    const kapat = () => { if (!istek.current) onKapat(); };
    async function sil(event) {
        event.preventDefault();
        if (istek.current) return;
        istek.current = true;
        setSiliniyor(true);
        setHata("");
        try {
            const { basarili } = await calismaPlaniApi.tumunuSil();
            if (!basarili) throw new Error("Silme yanıtı geçersiz döndü.");
            onSilindi();
        } catch (hata) {
            setHata(hataMesaji(hata, "Çalışma planları silinemedi. Lütfen tekrar dene."));
        } finally {
            istek.current = false;
            setSiliniyor(false);
        }
    }

    return <dialog ref={dialogRef} aria-labelledby={baslik} aria-describedby={aciklama}
        className={`max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto ${dialogSinifi(isDark)}`}
        onCancel={event => { event.preventDefault(); kapat(); }}
        onClick={event => { if (event.target === event.currentTarget) kapat(); }}>
        <form onSubmit={sil} aria-busy={siliniyor} className="space-y-4 p-4 sm:p-6">
            <header className="flex items-start gap-3">
                <span className={`shrink-0 rounded-xl bg-rose-500/15 p-2.5 ${isDark ? "text-rose-300" : "text-rose-700"}`}>
                    <TrashIcon className="size-6" aria-hidden="true" />
                </span>
                <h2 id={baslik} className="self-center text-xl font-bold">Çalışma Planları Silinsin mi?</h2>
            </header>
            <div id={aciklama} className={`space-y-2 text-sm ${ikincil(isDark)}`}>
                <p>Tüm çalışma planlarınız kalıcı olarak silinecektir.</p>
                <p>Oluşturulan özetler, testler, çalışma kartları ve öğrenme ilerlemeniz korunacaktır.</p>
                <p className={`font-semibold ${isDark ? "text-rose-300" : "text-rose-700"}`}>Bu işlem geri alınamaz.</p>
            </div>
            {hata && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm">{hata}</p>}
            <footer className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button type="button" data-ilk-odak className={ikincilDugme} disabled={siliniyor} onClick={kapat}>Vazgeç</button>
                <button type="submit" className={`${dugmeBoyutu} bg-rose-700 text-white hover:bg-rose-800`}
                    disabled={siliniyor}>{siliniyor ? "Siliniyor…" : "Tüm Planları Sil"}</button>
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

function AdimPaneli({ isDark, simge: Simge, baslik, aciklama, olumlu = false, children }) {
    return <div className={`flex min-h-72 flex-col items-center justify-center gap-5 rounded-2xl border px-5 py-8 text-center sm:px-8 sm:py-10 ${panel(isDark)}`}>
        <div className={`grid size-[4.5rem] place-items-center rounded-2xl border ${olumlu
            ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-500"
            : "border-violet-500/30 bg-violet-500/15 text-violet-500"}`}>
            <Simge className="size-10" aria-hidden="true" />
        </div>
        <div className="space-y-2">
            <h3 className="text-xl font-bold sm:text-2xl">{baslik}</h3>
            {aciklama && <p className={`mx-auto max-w-md text-sm leading-6 ${ikincil(isDark)}`}>{aciklama}</p>}
        </div>
        {children}
    </div>;
}

function HakimiyetKarti({ baslik, deger, onDegerlendirme, isDark }) {
    const seviye = deger < 50 ? "zayif" : deger < 80 ? "gelistirilmeli" : "iyi";
    const metinRenkleri = isDark
        ? { zayif: "text-rose-300", gelistirilmeli: "text-amber-300", iyi: "text-emerald-300" }
        : { zayif: "text-rose-700", gelistirilmeli: "text-amber-700", iyi: "text-emerald-700" };
    return <div className={`min-w-0 space-y-2 rounded-xl border p-3 sm:p-4 ${panel(isDark)}`}>
        <h2 className={`text-xs font-semibold sm:text-sm ${ikincil(isDark)}`}>{baslik}</h2>
        <p className={`text-lg font-bold tabular-nums sm:text-2xl ${deger != null ? metinRenkleri[seviye] : ""}`}>{yuzdeYaz(deger)}</p>
        {deger != null && <div role="progressbar" aria-label={baslik} aria-valuenow={deger}
            className={`h-2 overflow-hidden rounded-full ${isDark ? "bg-slate-700" : "bg-slate-200"}`}>
            <div className={`h-full rounded-full ${renkler[seviye]}`} style={{ width: `${deger}%` }} />
        </div>}
        {onDegerlendirme && <p className={`text-xs ${ikincil(isDark)}`}>Ön Değerlendirme</p>}
    </div>;
}

function CalismaTamamlama({ plan, isDark }) {
    const baslik = useRef(null);
    const { hakimiyet: baslangic, bitisHakimiyeti: bitis } = plan;
    const fark = baslangic != null && bitis != null ? bitis - baslangic : null;
    const farkGosterimi = fark?.toLocaleString("tr-TR", { maximumFractionDigits: 2, signDisplay: "always" });
    const FarkSimgesi = fark > 0 ? ArrowTrendingUpIcon : ArrowTrendingDownIcon;

    useEffect(() => {
        baslik.current?.focus();
    }, []);

    return <section aria-labelledby="tamamlama-basligi" className={`mx-auto max-w-2xl space-y-6 rounded-2xl border p-4 text-center sm:p-8 ${panel(isDark)}`}>
        <div className="space-y-2">
            <div className="mx-auto mb-3 grid size-[4.5rem] place-items-center rounded-2xl border border-emerald-500/25 bg-emerald-500/15 text-emerald-500">
                <TrophyIcon className="size-10" aria-hidden="true" />
            </div>
            <h1 id="tamamlama-basligi" ref={baslik} tabIndex={-1} className="text-2xl font-bold sm:text-3xl">Tebrikler!</h1>
            <p className="font-semibold">Çalışma planını tamamladın.</p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-sm">
                <DersGorunumSimgesi {...plan.ders} isDark={isDark} className="size-8" iconClassName="size-4" />
                <span className="min-w-0 break-words">{plan.dersAdi}</span>
                <span className={ikincil(isDark)}>{plan.kapsam === "ana" ? "Hedef Ana Konu" : "Hedef Konu"} · {plan.konuAdi}</span>
            </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:gap-4">
            <HakimiyetKarti baslik="Başlangıç Hâkimiyeti" deger={baslangic} onDegerlendirme={plan.hakimiyetOnDegerlendirme} isDark={isDark} />
            <HakimiyetKarti baslik="Son Hâkimiyet" deger={bitis} onDegerlendirme={plan.bitisHakimiyetOnDegerlendirme} isDark={isDark} />
        </div>
        {baslangic == null && bitis != null && <div className="space-y-1 text-sm">
            <p className="font-semibold">İlk hâkimiyet değerlendirmen tamamlandı.</p>
            <p className={ikincil(isDark)}>Sonraki çalışmalarında gelişimini takip edebilirsin.</p>
        </div>}
        {fark === 0 && <p className={`text-sm ${ikincil(isDark)}`}>Hâkimiyet seviyen değişmedi.</p>}
        {fark !== null && fark !== 0 && <p className={`flex items-center justify-center gap-2 font-bold ${fark > 0
            ? isDark ? "text-emerald-300" : "text-emerald-700"
            : isDark ? "text-rose-300" : "text-rose-700"}`}>
            <FarkSimgesi className="size-5" aria-hidden="true" />
            {farkGosterimi} Puan {fark > 0 ? "Gelişim" : "Düşüş"}
        </p>}
        <div className="border-t border-slate-500/25 pt-4 text-left">
            <h2 className="mb-2 font-bold">Çalışma Özeti</h2>
            <ul className="divide-y divide-slate-500/20">
                {plan.gorevler.map(gorev => {
                    const [ad] = gorevBilgileri[gorev.tur];
                    const Simge = gorev.durum === "tamamlandi" ? CheckCircleIcon : ArrowUturnRightIcon;
                    return <li key={gorev._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                            <Simge className={`size-5 shrink-0 ${gorev.durum === "tamamlandi" ? "text-emerald-500" : "text-slate-500"}`} aria-hidden="true" />
                            {ad}
                        </span>
                        <Durum durum={gorev.durum} kullanilamaz={gorev.kullanilamaz} />
                    </li>;
                })}
            </ul>
        </div>
        <Link to={calismaPlaniYolu()} className={`${ikincilDugme} w-full`}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />Çalışma Planlarıma Dön
        </Link>
    </section>;
}

function PlanAdimi({ plan, gorev, isDark, mesgul, tamamla, atla, testBaslat, testeGit, bitir }) {
    const [sonucuGoster, setSonucuGoster] = useState(gorev.tur === "adaptif");
    const kapsam = useMemo(() => ({
        konuId: plan.konuId, konuAdi: plan.konuAdi, altKonular: plan.altKonular ?? [], baslamaTarihi: gorev.baslamaTarihi,
    }), [plan.konuId, plan.konuAdi, plan.altKonular, gorev.baslamaTarihi]);
    const baglanti = useMemo(() => ({ plan: plan._id, gorev: gorev._id }), [plan._id, gorev._id]);
    const aktif = plan.aktif && gorev.durum === "devam_ediyor";

    if (gorev.tur === "ozet" && plan.kaynakVar) return <PlanOzeti {...{ plan, isDark, aktif, mesgul, tamamla }} />;
    if (gorev.tamamlayanKayitId && ["adaptif", "yanlis"].includes(gorev.tur)) {
        return <div className="space-y-3">
            {gorev.tur === "yanlis" && <button type="button" className={ikincilDugme} aria-expanded={sonucuGoster}
                onClick={() => setSonucuGoster(s => !s)}>{sonucuGoster ? "Tekrar Testi Sonucunu Gizle" : "Tekrar Testi Sonucunu İncele"}</button>}
            {sonucuGoster && <TestSonucuIcerigi isDark={isDark} ders={{ dersAdi: plan.dersAdi }} dersId={plan.dersId}
                testId={gorev.tamamlayanKayitId} beklenenBaglanti={baglanti} gomulu
                altEylem={gorev.tur === "adaptif" && plan.durum === "tamamlandi" ? bitir : null} />}
        </div>;
    }
    if (!aktif) return <div className={`rounded-2xl border p-5 ${panel(isDark)}`}>
        <Durum durum={gorev.durum === "devam_ediyor" ? "arsivlendi" : gorev.durum} />
    </div>;
    if (gorev.tur === "kart") return <CalismaKartlariIcerigi isDark={isDark} dersId={plan.dersId} planKapsami={kapsam}
        planBosDurumu={({ dersteKartVar }) => <AdimPaneli isDark={isDark} simge={RectangleStackIcon}
            baslik={dersteKartVar ? "Bu konuya ait çalışma kartı bulunmuyor." : "Henüz Çalışma Kartın Yok"}
            aciklama={dersteKartVar ? undefined : "Bu derse ait çalışma kartı bulunmuyor. Kart oluşturarak bilgilerini pekiştirebilirsin."}>
            <div className="flex flex-col items-center gap-2">
                {!dersteKartVar && <Link to={dersDetayYolu(plan.dersId, "calisma-kartlari")} className={birincil}>
                    <PlusIcon className="size-5" aria-hidden="true" />Kart Oluşturmaya Git
                </Link>}
                <button type="button" className={ikincilDugme} disabled={mesgul} onClick={atla}>Bu Adımı Geç</button>
            </div>
        </AdimPaneli>}
        planEylemleri={({ degerlendirildi, kaydediliyor, filtredeKartVar }) => <div className="flex flex-wrap items-center gap-2">
            {(filtredeKartVar || degerlendirildi) && <button type="button" className={birincil} disabled={mesgul || kaydediliyor || !degerlendirildi}
                onClick={tamamla}>Kart Tekrarını Tamamla</button>}
            {!degerlendirildi && <button type="button" className={ikincilDugme} disabled={mesgul || kaydediliyor} onClick={atla}>Bu Adımı Geç</button>}
        </div>} />;
    if (gorev.tur === "yanlis" && !plan.devamEdenTestId) return <YanlislarIcerigi planGorevi={{ plan, gorev }}
        planEylemleri={() => <AdimPaneli isDark={isDark} simge={CheckCircleIcon} olumlu baslik="Tekrar Edilecek Yanlış Soru Yok"
            aciklama="Bu konuya ait tekrar edilmesi gereken yanlış sorun bulunmuyor. Adaptif teste geçebilirsin.">
            <button type="button" className={`${birincil} w-full max-w-64`} disabled={mesgul} onClick={atla}>Sonraki Adıma Geç</button>
        </AdimPaneli>} />;
    if (gorev.tur === "adaptif") return <AdimPaneli isDark={isDark} simge={ClipboardDocumentListIcon} baslik="Bilgini Test Et" aciklama={plan.konuAdi}>
        <dl className="grid w-full max-w-md grid-cols-2 gap-2 sm:gap-4">
            {[[DocumentTextIcon, "Soru", "20"], [ChartBarIcon, "Zorluk Seviyesi", "Adaptif"]].map(([Simge, etiket, deger]) =>
                <div key={etiket} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 rounded-xl border border-slate-500/25 bg-violet-500/5 p-2.5 text-left sm:p-4">
                    <Simge className="row-span-2 size-5 text-violet-500 sm:size-6" aria-hidden="true" />
                    <dt className={`col-start-2 row-start-2 text-xs ${ikincil(isDark)}`}>{etiket}</dt>
                    <dd className="col-start-2 row-start-1 font-bold sm:text-lg">{deger}</dd>
                </div>)}
        </dl>
        <p className={`text-sm ${ikincil(isDark)}`}>Performansına göre hazırlanan sorularla konu hâkimiyetini değerlendir.</p>
        <button type="button" className={`${birincil} w-full max-w-64`} disabled={mesgul}
            onClick={plan.devamEdenTestId ? () => testeGit(plan.devamEdenTestId) : testBaslat}>
            <PlayCircleIcon className="size-5" aria-hidden="true" />
            {plan.devamEdenTestId ? "Teste Devam Et" : mesgul ? "Test hazırlanıyor…" : "Testi Oluştur"}
        </button>
    </AdimPaneli>;
    return <div className={`space-y-4 rounded-2xl border p-5 ${panel(isDark)}`}>
        <div>
            <h3 className="text-lg font-bold">{plan.konuAdi}</h3>
            <p className={`mt-1 text-sm ${ikincil(isDark)}`}>Yanlışlardan tekrar testine kaldığın yerden devam edebilirsin.</p>
        </div>
        <button type="button" className={birincil} disabled={mesgul} onClick={() => testeGit(plan.devamEdenTestId)}>
            Teste Devam Et
        </button>
    </div>;
}

function PlanIcerigi({ planId, isDark }) {
    const navigate = useNavigate();
    const { state } = useLocation();
    const { dersId: donusDersi, testId: donusTesti } = state?.testSonucunaDonus ?? {};
    const sonucYolu = gecerliDersKimligiMi(donusDersi) && gecerliDersKimligiMi(donusTesti)
        ? testSonucYolu(donusDersi, donusTesti) : null;
    const [sorgu, setSorgu] = useSearchParams();
    const donusAdimi = sorgu.get("adim");
    const [veri, setVeri] = useState(null);
    const [hata, setHata] = useState("");
    const [deneme, setDeneme] = useState(0);
    const [bekleyen, setBekleyen] = useState(false);
    const [modal, setModal] = useState(() => !planId && state?.planOlustur === true ? {} : null);
    const [silmeModal, setSilmeModal] = useState(null);
    const [silmeMesaji, setSilmeMesaji] = useState("");
    const [adim, setAdim] = useState(null);
    const islem = useRef(false);
    const hataRef = useRef(null);
    const olusturRef = useRef(null);
    const adimBasligi = useRef(null);
    const adimDegisti = useRef(false);
    const kart = panel(isDark);
    const soluk = ikincil(isDark);

    useEffect(() => {
        const controller = new AbortController();
        const istek = planId ? calismaPlaniApi.getir(planId, controller.signal) : calismaPlaniApi.listele(controller.signal);
        istek.then(data => { if (!controller.signal.aborted) setVeri(data); })
            .catch(err => {
                if (controller.signal.aborted) return;
                if (sonucYolu && err.response?.status === 404) {
                    navigate(sonucYolu, { replace: true });
                    return;
                }
                setHata(hataMesaji(err, "Çalışma planı yüklenemedi."));
            });
        return () => controller.abort();
    }, [planId, deneme, navigate, sonucYolu]);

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
    const sinav = ana && plan.aktif ? plan.sinav?.kalanGun
        : plan?.sinavTarihi ? kalanSinavGunu(plan.sinavTarihi, plan.gun) : null;
    const sayfaSinifi = `mx-auto max-w-6xl space-y-5 ${isDark ? "text-slate-100" : "text-slate-900"}`;
    const bitir = plan?.durum === "tamamlandi" && <div className="flex justify-center py-3">
        <button type="button" className={`${birincil} w-full max-w-xs`}
            onClick={() => setSorgu(onceki => {
                const sonraki = new URLSearchParams(onceki);
                sonraki.set("gorunum", "tamamlandi");
                return sonraki;
            })}>
            <CheckCircleIcon className="size-5" aria-hidden="true" />Çalışmayı Bitir
        </button>
    </div>;

    if (plan?.durum === "tamamlandi" && sorgu.get("gorunum") === "tamamlandi") return <main dir="ltr" className={sayfaSinifi}>
        <CalismaTamamlama plan={plan} isDark={isDark} />
    </main>;

    return <main dir="ltr" className={sayfaSinifi}>
        {planId && <Link to={calismaPlaniYolu()} className={`inline-flex items-center gap-2 text-sm font-semibold hover:underline ${soluk}`}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" /> Çalışma Planlarıma Dön
        </Link>}
        <header className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
                <span className="rounded-xl bg-violet-500/15 p-3 text-violet-500"><CalendarDaysIcon className="size-6" aria-hidden="true" /></span>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{planId ? "Çalışma Planı" : "Çalışma Planım"}</h1>
            </div>
            {!planId && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                <button type="button" disabled={!veri?.planlar?.length} onClick={event => setSilmeModal(event.currentTarget)}
                    className={`${dugmeBoyutu} grow border border-rose-500/40 hover:border-rose-500 hover:bg-rose-500/10 sm:grow-0 ${isDark ? "text-rose-300" : "text-rose-700"}`}>
                    <TrashIcon className="size-4" aria-hidden="true" /> Planları Sil
                </button>
                <button type="button" ref={olusturRef} className={`${birincil} grow sm:grow-0`} onClick={event => setModal({ tetikleyici: event.currentTarget })}>
                    <PlusIcon className="size-4" aria-hidden="true" /> Çalışma Planı Oluştur
                </button>
            </div>}
            {plan && <div className="flex flex-wrap items-center gap-3">
                <time dateTime={plan.gun} className={`text-sm ${soluk}`}>{sinavTarihiniYaz(plan.gun)}</time>
                <Durum durum={plan.durum} />
            </div>}
        </header>
        {!planId && <div role="status" className={silmeMesaji ? undefined : "sr-only"}>{silmeMesaji && <p className={`flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-sm ${isDark ? "text-emerald-300" : "text-emerald-800"}`}>
            <CheckCircleIcon className="size-5" aria-hidden="true" />{silmeMesaji}
        </p>}</div>}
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
                    <PlanAdimi key={seciliId} plan={plan} gorev={seciliGorev} isDark={isDark} mesgul={bekleyen} bitir={bitir}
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
                        {!plan.aktif && plan.kaynakVar && gorev.durum === "tamamlandi" && gorev.tamamlayanKayitId &&
                            ["adaptif", "tanilayici", "yanlis"].includes(gorev.tur) && <Link
                                to={testSonucYolu(plan.dersId, gorev.tamamlayanKayitId)} className={ikincilDugme}>Test Sonucunu İncele</Link>}
                        {plan.aktif && !gorev.kullanilamaz && gorev.durum !== "tamamlandi" && <button type="button" className={ikincilDugme}
                            disabled={bekleyen} onClick={() => calistir(async () => {
                                await calismaPlaniApi.gorevBaslat(planId, gorev._id);
                                navigate(planGorevHedefi(plan, gorev));
                            })}>{eylem}<ChevronRightIcon className="size-4" aria-hidden="true" /></button>}
                    </article>;
                })}
            </section>}
            {(!ana || (seciliGorev?.tur === "adaptif" && !seciliGorev.tamamlayanKayitId)) && bitir}
        </>}
        {modal && <DersSecimiModal isDark={isDark} tetikleyici={modal.tetikleyici} yedekTetikleyici={olusturRef} onKapat={() => setModal(null)} onOlustur={plan => {
            setModal(null);
            navigate(calismaPlaniYolu(plan._id));
        }} />}
        {silmeModal && <PlanSilmeModal isDark={isDark} tetikleyici={silmeModal} yedekTetikleyici={olusturRef}
            onKapat={() => setSilmeModal(null)} onSilindi={() => {
                setVeri({ planlar: [] });
                setSilmeMesaji("Tüm çalışma planları silindi.");
                setSilmeModal(null);
            }} />}
    </main>;
}

export default function CalismaPlani() {
    const { isDark } = useOutletContext();
    const { planId } = useParams();
    return <PlanIcerigi key={planId || "liste"} isDark={isDark} planId={planId} />;
}
