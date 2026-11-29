import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import {
    ArrowLeftIcon, ArrowPathIcon, BookOpenIcon, CalendarDaysIcon, CheckCircleIcon, ChevronRightIcon,
    ClipboardDocumentListIcon, ExclamationTriangleIcon, PlusIcon, RectangleStackIcon,
} from "@heroicons/react/24/outline";
import DersGorunumSimgesi from "../components/DersGorunumSimgesi.jsx";
import { calismaPlaniApi } from "../services/calismaPlaniApi.mjs";
import { calismaPlaniYolu, planGorevHedefi } from "../utils/calismaPlaniYollari.mjs";
import { kalanSinavGunu, sinavTarihiniYaz } from "../utils/sinavYardimcilari.mjs";

const gorevBilgileri = {
    ozet: ["Konu Tekrarı", "Özete Git", BookOpenIcon, "bg-violet-500/15 text-violet-500"],
    adaptif: ["Adaptif Test", "Teste Başla", ClipboardDocumentListIcon, "bg-blue-500/15 text-blue-500"],
    tanilayici: ["Tanılayıcı Test", "Teste Başla", ClipboardDocumentListIcon, "bg-blue-500/15 text-blue-500"],
    yanlis: ["Yanlışlardan Tekrar", "Yanlışları Tekrar Et", ExclamationTriangleIcon, "bg-amber-500/15 text-amber-500"],
    kart: ["Kart Tekrarı", "Kartları Tekrar Et", RectangleStackIcon, "bg-emerald-500/15 text-emerald-500"],
};
const birincil = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#5943df] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4933c9] disabled:opacity-55";

function Durum({ durum, kullanilamaz }) {
    const [ad, renk] = kullanilamaz ? ["Kaynak Kullanılamıyor", "bg-slate-500/15"] : {
        bekliyor: ["Bekliyor", "bg-slate-500/15"],
        devam_ediyor: ["Devam Ediyor", "bg-violet-500/15"],
        tamamlandi: ["Tamamlandı", "bg-emerald-500/15"],
    }[durum];
    return <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${renk}`}>
        {durum === "tamamlandi" && <CheckCircleIcon className="size-4 text-emerald-500" aria-hidden="true" />}{ad}
    </span>;
}

function Ilerleme({ plan, isDark }) {
    return <div>
        <p className="mb-2 text-sm font-semibold tabular-nums">{plan.tamamlanan} / {plan.toplam} görev · %{plan.yuzde}</p>
        <div className={`h-2 overflow-hidden rounded-full ${isDark ? "bg-[#2c3955]" : "bg-slate-200"}`} role="progressbar"
            aria-label="Plan ilerlemesi" aria-valuenow={plan.yuzde}>
            <div className={`h-full rounded-full ${plan.durum === "tamamlandi" ? "bg-emerald-500" : "bg-violet-500"}`} style={{ width: `${plan.yuzde}%` }} />
        </div>
    </div>;
}

function PlanIcerigi({ planId, isDark }) {
    const navigate = useNavigate();
    const [veri, setVeri] = useState(null);
    const [hata, setHata] = useState("");
    const [deneme, setDeneme] = useState(0);
    const [bekleyen, setBekleyen] = useState("");
    const islem = useRef(false);
    const kart = isDark ? "border-[#253552] bg-[#101b2f]" : "border-[#e2e5ee] bg-white";
    const ikincil = isDark ? "text-[#a7b4cb]" : "text-slate-600";
    const ikincilDugme = `inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:border-violet-500 disabled:opacity-55 ${kart}`;

    useEffect(() => {
        const controller = new AbortController();
        const istek = planId ? calismaPlaniApi.getir(planId, controller.signal) : calismaPlaniApi.listele(controller.signal);
        istek.then(data => { if (!controller.signal.aborted) setVeri(data); })
            .catch(err => { if (!controller.signal.aborted) setHata(err.kullaniciMesaji || "Çalışma planı yüklenemedi."); });
        return () => controller.abort();
    }, [planId, deneme]);

    async function calistir(anahtar, fn) {
        if (islem.current) return;
        islem.current = true;
        setHata("");
        setBekleyen(anahtar);
        try {
            await fn();
        } catch (err) {
            setHata(err.kullaniciMesaji || "İşlem tamamlanamadı. Lütfen tekrar dene.");
        } finally {
            setBekleyen("");
            islem.current = false;
        }
    }

    const olustur = () => calistir("olustur", async () => {
        const { plan } = await calismaPlaniApi.olustur();
        navigate(calismaPlaniYolu(plan._id));
    });

    const plan = veri?.plan;
    return <main dir="ltr" className={`mx-auto max-w-6xl space-y-5 ${isDark ? "text-slate-100" : "text-slate-900"}`}>
        {planId && <Link to={calismaPlaniYolu()} className={`inline-flex items-center gap-2 text-sm font-semibold hover:underline ${ikincil}`}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" /> Çalışma Planlarıma Dön
        </Link>}
        <header className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
                <span className="rounded-xl bg-violet-500/15 p-3 text-violet-500"><CalendarDaysIcon className="size-6" aria-hidden="true" /></span>
                <div>
                    <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{planId ? "Çalışma Planı" : "Çalışma Planım"}</h1>
                    {!planId && <p className={`mt-1 text-sm ${ikincil}`}>Sana özel çalışma planlarını oluştur ve öğrenme sürecini takip et.</p>}
                </div>
            </div>
            {!planId && <button type="button" className={birincil} disabled={Boolean(bekleyen)} onClick={olustur}>
                <PlusIcon className="size-4" aria-hidden="true" /> {bekleyen ? "Plan hazırlanıyor…" : "Çalışma Planı Oluştur"}
            </button>}
            {plan && <div className="flex flex-wrap items-center gap-3">
                <time dateTime={plan.gun} className={`text-sm ${ikincil}`}>{sinavTarihiniYaz(plan.gun)}</time>
                <Durum durum={plan.durum} kullanilamaz={!plan.kaynakVar && plan.durum !== "tamamlandi"} />
                {plan.aktif && <button type="button" className={ikincilDugme} disabled={Boolean(bekleyen)}
                    onClick={() => calistir("yenile", async () => setVeri(await calismaPlaniApi.yenile(planId)))}>
                    <ArrowPathIcon className="size-4" aria-hidden="true" />{bekleyen === "yenile" ? "Güncelleniyor…" : "Planı Yenile"}
                </button>}
            </div>}
        </header>
        {hata && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm" role="alert">
            {hata}
            {!veri && <button type="button" className="ml-3 font-semibold underline" onClick={() => { setHata(""); setDeneme(s => s + 1); }}>Tekrar Dene</button>}
            {hata.includes("hazır bir ders") && <Link to="/panel/dersler" className="ml-3 font-semibold underline">Derslerime Git</Link>}
        </div>}
        {!veri && !hata && <p className={`rounded-xl border p-5 text-sm ${kart}`} role="status">Çalışma planları yükleniyor…</p>}
        {veri?.planlar && <section className="space-y-3" aria-labelledby="planlar-baslik">
            <h2 id="planlar-baslik" className="text-xl font-bold">Çalışma Planlarım</h2>
            {!veri.planlar.length && <div className={`space-y-3 rounded-2xl border p-8 text-center ${kart}`}>
                <CalendarDaysIcon className="mx-auto size-9 text-violet-500" aria-hidden="true" />
                <h3 className="font-bold">Henüz çalışma planın yok.</h3>
                <p className={`text-sm ${ikincil}`}>Öğrenme performansına göre sana özel bir çalışma planı oluştur.</p>
                <button type="button" className={birincil} disabled={Boolean(bekleyen)} onClick={olustur}>İlk Çalışma Planını Oluştur</button>
            </div>}
            {veri.planlar.map(kayit => <Link key={kayit._id} to={calismaPlaniYolu(kayit._id)}
                className={`grid items-center gap-4 rounded-2xl border p-4 hover:border-violet-500 sm:grid-cols-[minmax(0,1fr)_minmax(180px,1fr)_auto] ${kart} ${kayit.aktif ? "ring-1 ring-violet-500/35" : ""}`}>
                <div className="flex min-w-0 items-center gap-3">
                    <DersGorunumSimgesi {...kayit.ders} isDark={isDark} />
                    <div className="min-w-0">
                        <h3 className="break-words font-bold">{kayit.dersAdi}</h3>
                        <p className={`break-words text-sm ${ikincil}`}>{kayit.konuAdi}</p>
                        <time dateTime={kayit.gun} className={`text-xs ${ikincil}`}>{sinavTarihiniYaz(kayit.gun)}</time>
                    </div>
                </div>
                <div className="grid gap-2">
                    <div><Durum durum={kayit.durum} kullanilamaz={!kayit.kaynakVar && kayit.durum !== "tamamlandi"} /></div>
                    <Ilerleme plan={kayit} isDark={isDark} />
                </div>
                <ChevronRightIcon className="hidden size-5 sm:block" aria-hidden="true" />
            </Link>)}
        </section>}
        {plan && <>
            <section className={`grid gap-4 rounded-2xl border p-5 sm:grid-cols-[minmax(0,1fr)_auto] ${kart}`} aria-label="Öncelikli ders">
                <div className="flex min-w-0 items-start gap-3">
                    <DersGorunumSimgesi {...plan.ders} isDark={isDark} />
                    <div className="min-w-0">
                        <h2 className="break-words text-xl font-bold">{plan.dersAdi}</h2>
                        <p className="break-words text-sm font-semibold">{plan.konuAdi}</p>
                        <p className={`mt-2 text-sm ${ikincil}`}>{plan.gerekce}</p>
                    </div>
                </div>
                <dl className="flex flex-wrap items-start gap-5 text-sm">
                    <div><dt className={ikincil}>Konu Hâkimiyeti</dt><dd className="font-bold">{plan.hakimiyet === null ? "Yetersiz Veri" : `%${Math.round(plan.hakimiyet)}`}</dd></div>
                    {plan.sinavTarihi && <div><dt className={ikincil}>{plan.aktif ? "Sınava Kalan" : "Plan Gününde Sınava Kalan"}</dt>
                        <dd className="font-bold text-amber-500">{plan.sinavTarihi === plan.gun ? "Bugün" : `${kalanSinavGunu(plan.sinavTarihi, plan.gun)} gün`}</dd></div>}
                    <div><dt className={ikincil}>Öncelik</dt><dd className="font-bold">{Math.round(plan.oncelik)} / 100</dd></div>
                </dl>
            </section>
            {!plan.kaynakVar && <p className={`text-sm ${ikincil}`}>Bu planın dersi veya hedef konusu artık kullanılamıyor.</p>}
            <section className="space-y-3" aria-labelledby="plan-ilerleme">
                <h2 id="plan-ilerleme" className="text-lg font-bold">Plan İlerlemesi</h2>
                <Ilerleme plan={plan} isDark={isDark} />
                {plan.gorevler.map((gorev, i) => {
                    const [baslik, eylem, Simge, renk] = gorevBilgileri[gorev.tur];
                    const acilabilir = plan.aktif && !gorev.kullanilamaz && gorev.durum !== "tamamlandi";
                    return <article key={gorev._id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${kart}`}>
                        <span className={`rounded-xl p-2.5 ${renk}`}><Simge className="size-5" aria-hidden="true" /></span>
                        <div className="min-w-0 flex-1"><h3 className="font-bold">{i + 1}. {baslik}</h3><p className={`break-words text-sm ${ikincil}`}>{plan.konuAdi}</p></div>
                        <Durum durum={gorev.durum} kullanilamaz={gorev.kullanilamaz} />
                        {acilabilir && <button type="button" className={ikincilDugme} disabled={Boolean(bekleyen)}
                            onClick={() => calistir(gorev._id, async () => {
                                await calismaPlaniApi.gorevBaslat(planId, gorev._id);
                                navigate(planGorevHedefi(plan, gorev));
                            })}>
                            {bekleyen === gorev._id ? "Açılıyor…" : eylem}<ChevronRightIcon className="size-4" aria-hidden="true" />
                        </button>}
                    </article>;
                })}
            </section>
            {plan.durum === "tamamlandi" && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                <p className="font-semibold">Tebrikler! Çalışma planını tamamladın.</p>
                <button type="button" className={birincil} disabled={Boolean(bekleyen)} onClick={olustur}>Çalışma Planı Oluştur</button>
            </div>}
        </>}
    </main>;
}

export default function CalismaPlani() {
    const { isDark } = useOutletContext();
    const { planId } = useParams();
    return <PlanIcerigi key={planId || "liste"} isDark={isDark} planId={planId} />;
}
