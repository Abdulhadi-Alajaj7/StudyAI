import { createElement, lazy, Suspense, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
    AcademicCapIcon, ArrowLongRightIcon, ArrowTrendingDownIcon, ArrowTrendingUpIcon,
    BoltIcon, BookOpenIcon, CalendarDaysIcon, CheckCircleIcon, ChartBarIcon,
    ClockIcon, DocumentTextIcon, ExclamationCircleIcon, MinusCircleIcon, PlayIcon, PlusIcon,
    RectangleStackIcon, SparklesIcon, StopCircleIcon, XCircleIcon,
} from "@heroicons/react/24/outline";
import api from "../api.js";
import DersGorunumSimgesi from "../components/DersGorunumSimgesi.jsx";
import { calismaPlaniYolu } from "../utils/calismaPlaniYollari.mjs";
import { dersDetayYolu } from "../utils/dersDetayYollari.mjs";
import { performansSayisi, performansYuzdesi } from "../utils/dersPerformansSunumu.mjs";
import { istanbulGunu, kalanSinavGunu, sinavTarihiniYaz, sinavTurleri, sinavYakinligi } from "../utils/sinavYardimcilari.mjs";
import { testKapsamEtiketi, testSonucYolu } from "../utils/testlerYardimcilari.mjs";
import { kullaniciHataMesaji } from "../utils/kullaniciHatasi.mjs";
import "./KontrolPaneli.css";

const BasariGelisimGrafigi = lazy(() => import("../components/BasariGelisimGrafigi.jsx"));
const derslerYolu = "/panel/dersler";
const yeniDersYolu = "/panel/dersler/yeni";
const sinavlarYolu = "/panel/sinavlarim";
const ilerlemeYolu = "/panel/ilerleme";
const planOlustur = { planOlustur: true };
const sinavOlustur = { sinavOlustur: true };
const dersAnalizi = { ilerlemeGorunumu: "ders" };
const sayi = deger => performansSayisi.format(deger);
const basariYaz = deger => Number.isFinite(deger) ? performansYuzdesi(deger) : "Henüz Veri Yok";
const haftaGunu = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "Europe/Istanbul" });
const kisaAy = new Intl.DateTimeFormat("tr-TR", { month: "short", timeZone: "Europe/Istanbul" });
const ogle = gun => new Date(`${gun}T12:00:00Z`);

const gorevAdlari = { ozet: "Konu Özeti", kart: "Kart Tekrarı", yanlis: "Yanlışlar", adaptif: "Adaptif Test", tanilayici: "Adaptif Test" };
const gorevSirasi = { ozet: 0, kart: 1, yanlis: 2, adaptif: 3, tanilayici: 3 };
const gorevDurumlari = {
    tamamlandi: ["Tamamlandı", "yesil", CheckCircleIcon],
    devam_ediyor: ["Devam ediyor", "mor", PlayIcon],
    bekliyor: ["Bekliyor", "gri", StopCircleIcon],
    atlandi: ["Atlandı", "sari", MinusCircleIcon],
    kullanilamaz: ["Kullanılamıyor", "gri", XCircleIcon],
};
const etkinlikler = {
    test: ["Tamamlanan Test", CheckCircleIcon, "yesil"],
    ozet: ["Oluşturulan Özet", DocumentTextIcon, "mavi"],
    plan: ["Oluşturulan Çalışma Planı", CalendarDaysIcon, "mor"],
    kart: ["Kart Değerlendirmesi", RectangleStackIcon, "sari"],
};
const hizliIslemler = [
    ["Ders Ekle", yeniDersYolu, PlusIcon, "mor"],
    ["Çalışma Planı Oluştur", calismaPlaniYolu(), CalendarDaysIcon, "mavi", planOlustur],
    ["Sınav Ekle", sinavlarYolu, CalendarDaysIcon, "yesil", sinavOlustur],
    ["Yanlışlarımı İncele", "/panel/yanlislarim", ExclamationCircleIcon, "sari"],
];

function Simge({ ikon, renk = "mor" }) {
    return <span className="kp-simge" data-renk={renk} aria-hidden="true">{createElement(ikon)}</span>;
}

function Bolum({ id, baslik, ikon, renk = "mor", eylem, className = "", children }) {
    return <section className={`kp-kart kp-bolum ${className}`} aria-labelledby={id}>
        <header className="kp-bolum-baslik">
            <h2 id={id} data-renk={renk}>{createElement(ikon, { "aria-hidden": true })}{baslik}</h2>
            {eylem}
        </header>
        {children}
    </section>;
}

function KisaBaglanti({ to, state, children }) {
    return <Link className="kp-kisa-baglanti" to={to} state={state}>{children}<ArrowLongRightIcon aria-hidden="true" /></Link>;
}

function Dugme({ to, state, ikon, children }) {
    return <Link to={to} state={state} className="kp-dugme">
        {ikon && createElement(ikon, { "aria-hidden": true })}{children}<ArrowLongRightIcon aria-hidden="true" />
    </Link>;
}

function BosDurum({ children, eylem }) {
    return <div className="kp-bos"><p>{children}</p>{eylem}</div>;
}

function Karsilama({ kullaniciAdi, bugun, dersYok }) {
    return <>
        <header className="kp-sayfa-baslik">
            <div><h1>Hoş geldin, {kullaniciAdi}! <span aria-hidden="true">👋</span></h1>
                <p>Öğrenme yolculuğuna kaldığın yerden devam et.</p></div>
            <Dugme to={derslerYolu} ikon={AcademicCapIcon}>Derslerime Git</Dugme>
        </header>
        <div className="kp-satir kp-satir-karsilama">
            <section className="kp-kart kp-karsilama" aria-labelledby="kp-karsilama-baslik">
                <div className="kp-karsilama-metin">
                    <span className="kp-rehber"><SparklesIcon aria-hidden="true" /> Kişisel Öğrenme Rehberin</span>
                    <h2 id="kp-karsilama-baslik">{dersYok ? "Öğrenme yolculuğun burada başlıyor." : "Bugün gelişmek için yeni bir fırsat."}</h2>
                    <p>{dersYok ? "İlk dersini oluştur, materyallerini yükle ve öğrenmeye başla."
                        : "Çalışma planınla öğrenmeye devam et, hedeflerine bir adım daha yaklaş."}</p>
                    {dersYok ? <Dugme to={yeniDersYolu} ikon={PlusIcon}>İlk Dersini Oluştur</Dugme>
                        : <Dugme to={calismaPlaniYolu()} ikon={PlayIcon}>Çalışma Planıma Git</Dugme>}
                </div>
                <img src="/images/kontrol-paneli-akademik.svg" alt="" width="440" height="238" className="kp-akademik-gorsel" />
            </section>
            <section className="kp-kart kp-tarih" aria-labelledby="kp-bugun">
                <div className="kp-tarih-ust">
                    <Simge ikon={CalendarDaysIcon} />
                    <div><h2 id="kp-bugun">Bugün</h2><time dateTime={bugun}>{sinavTarihiniYaz(bugun)}</time>
                        <p>{haftaGunu.format(ogle(bugun))}</p></div>
                </div>
                <p className="kp-motivasyon"><span aria-hidden="true">“</span>Düzenli çalışmak, büyük hedeflerin en kısa yoludur.</p>
            </section>
        </div>
    </>;
}

function Degisim({ deger, kisa = false }) {
    if (!Number.isFinite(deger)) return null;
    const yuvarlanmis = Number(Math.abs(deger).toFixed(2));
    const ikon = deger < 0 ? ArrowTrendingDownIcon : ArrowTrendingUpIcon;
    return <span className="kp-rozet kp-degisim" data-renk={yuvarlanmis ? (deger < 0 ? "kirmizi" : "yesil") : "gri"}
        title="Veri bulunan son iki test günü arasındaki fark">
        {yuvarlanmis > 0 && createElement(ikon, { "aria-hidden": true })}
        {yuvarlanmis ? `${deger < 0 ? "−" : "+"}${sayi(yuvarlanmis)} ${kisa ? "puan" : "yüzde puan"}` : "Değişim yok"}
    </span>;
}

function Istatistikler({ veri }) {
    const istatistikler = [
        ["Genel Başarı", basariYaz(veri.basari.oran), ChartBarIcon, "yesil", ilerlemeYolu],
        ["Toplam Ders", sayi(veri.dersler.length), BookOpenIcon, "mor", derslerYolu],
        ["Bugünkü Tekrarlar", sayi(veri.tekrarSayisi), RectangleStackIcon, "sari", "#bugunku-tekrarlar"],
        ["Yaklaşan Sınav", sayi(veri.yaklasanSinavSayisi), CalendarDaysIcon, "mavi", sinavlarYolu],
    ];
    return <div className="kp-satir kp-satir-olcum" aria-label="Genel istatistikler">
        {istatistikler.map(([ad, deger, ikon, renk, yol], sira) => {
            const sayfaIci = yol.startsWith("#");
            const Baglanti = sayfaIci ? "a" : Link;
            return <Baglanti key={yol} {...(sayfaIci ? { href: yol } : { to: yol })} className="kp-kart kp-olcum" data-renk={renk}>
                <Simge ikon={ikon} renk={renk} />
                <span className="kp-olcum-metin"><span>{ad}</span><strong className={sira === 0 && veri.basari.oran == null ? "kp-veri-yok" : ""}>{deger}</strong></span>
                {sira === 0 && <Degisim deger={veri.basari.degisim} kisa />}
            </Baglanti>;
        })}
    </div>;
}

function Cubuk({ yuzde }) {
    return <div className="kp-cubuk" aria-hidden="true"><span style={{ width: `${yuzde}%` }} /></div>;
}

function AktifPlan({ plan, ders, isDark }) {
    return <Bolum id="kp-plan" baslik="Aktif Çalışma Planım" ikon={CalendarDaysIcon} renk="mavi"
        eylem={<KisaBaglanti to={calismaPlaniYolu()}>Tüm Planlar</KisaBaglanti>}>
        {plan ? <>
            <div className="kp-plan-konu">
                <DersGorunumSimgesi renk={ders.renk} simge={ders.simge} isDark={isDark} className="size-10" iconClassName="size-5" />
                <div><strong>{ders.dersAdi}</strong><p>{plan.konuAdi}</p></div>
                <strong className="kp-plan-yuzde" aria-label={`Plan ilerlemesi ${basariYaz(plan.yuzde)}`}>{basariYaz(plan.yuzde)}</strong>
            </div>
            <Cubuk yuzde={plan.yuzde} />
            <ul className="kp-plan-gorevler">
                {[...plan.gorevler].sort((a, b) => gorevSirasi[a.tur] - gorevSirasi[b.tur]).map(gorev => {
                    const [durum, renk, ikon] = gorevDurumlari[gorev.kullanilamaz && gorev.durum !== "tamamlandi" ? "kullanilamaz" : gorev.durum];
                    return <li key={gorev._id} data-renk={renk}>
                        {createElement(ikon, { "aria-hidden": true })}<div><span>{gorevAdlari[gorev.tur]}</span><small>{durum}</small></div>
                    </li>;
                })}
            </ul>
            <Dugme to={calismaPlaniYolu(plan._id)} ikon={PlayIcon}>Çalışmaya Devam Et</Dugme>
        </> : <BosDurum eylem={<KisaBaglanti to={calismaPlaniYolu()} state={planOlustur}>Çalışma Planı Oluştur</KisaBaglanti>}>
            Bugün devam edebileceğin bir çalışma planın yok.
        </BosDurum>}
    </Bolum>;
}

function BasariGelisimi({ basari }) {
    return <Bolum id="kp-basari" baslik="Başarı Gelişimim" ikon={ChartBarIcon} className="kp-basari"
        eylem={<KisaBaglanti to={ilerlemeYolu}>Detaylı Analiz</KisaBaglanti>}>
        <div className="kp-basari-olcum"><strong className={basari.oran == null ? "kp-veri-yok" : ""}>{basariYaz(basari.oran)}</strong>
            <Degisim deger={basari.degisim} />
        </div>
        {basari.gelisim.length ? <Suspense fallback={<div className="kp-skeleton kp-grafik-bekleme" role="status"><span className="sr-only">Grafik yükleniyor…</span></div>}>
            <BasariGelisimGrafigi noktalar={basari.gelisim} />
        </Suspense> : <BosDurum>{basari.oran == null ? "Başarı verisi, normal veya adaptif bir test tamamladığında burada görünecek."
            : "Grafik için tarih bilgisi olan tamamlanmış test bulunmuyor."}</BosDurum>}
    </Bolum>;
}

function Sinavlar({ sinavlar, dersler, bugun }) {
    return <Bolum id="kp-sinavlar" baslik="Yaklaşan Sınavlar" ikon={CalendarDaysIcon} renk="mavi"
        eylem={<KisaBaglanti to={sinavlarYolu}>Tümünü Gör</KisaBaglanti>}>
        {sinavlar.length ? <ul className="kp-sinavlar">
            {sinavlar.map(sinav => {
                const { ton, metin } = sinavYakinligi(kalanSinavGunu(sinav.tarih, bugun));
                return <li key={sinav._id}>
                    <time className="kp-sinav-gun" dateTime={sinav.tarih} title={sinavTarihiniYaz(sinav.tarih)}>
                        <span>{Number(sinav.tarih.slice(-2))}</span><small>{kisaAy.format(ogle(sinav.tarih))}</small></time>
                    <div><strong>{dersler.get(sinav.dersId)?.dersAdi}</strong><p>{sinavTurleri[sinav.tur]}{sinav.saat && ` · ${sinav.saat}`}</p></div>
                    <span className="kp-rozet" data-renk={{ acil: "kirmizi", yakin: "sari", ileri: "mavi" }[ton]}>{metin}</span>
                </li>;
            })}
        </ul> : <BosDurum eylem={<KisaBaglanti to={sinavlarYolu} state={sinavOlustur}>Sınav Ekle</KisaBaglanti>}>
            Yaklaşan sınavın bulunmuyor.
        </BosDurum>}
    </Bolum>;
}

function Tekrarlar({ tekrarlar, tekrarSayisi, dersler, isDark }) {
    return <div id="bugunku-tekrarlar" tabIndex={-1}>
        <Bolum id="kp-tekrarlar" baslik="Bugünkü Tekrarlar" ikon={RectangleStackIcon}
            eylem={<span className="kp-rozet" data-renk="mor">Toplam {sayi(tekrarSayisi)} tekrar</span>}>
            {tekrarlar.length ? <ul className="kp-tekrarlar">
                {tekrarlar.map(({ dersId, sayi: adet }) => {
                    const ders = dersler.get(dersId);
                    return <li key={dersId}>
                        <DersGorunumSimgesi renk={ders.renk} simge={ders.simge} isDark={isDark} className="size-9" iconClassName="size-5" />
                        <strong>{ders.dersAdi}</strong>
                        <span className="kp-rozet" data-renk="mor">{sayi(adet)} tekrar</span>
                        <Link className="kp-dugme" to={dersDetayYolu(dersId, "tekrarlar")} aria-label={`${ders.dersAdi} · Tekrara Başla`}>
                            <PlayIcon aria-hidden="true" />Tekrara Başla
                        </Link>
                    </li>;
                })}
            </ul> : <BosDurum>Bugün tekrar etmen gereken kart bulunmuyor.</BosDurum>}
        </Bolum>
    </div>;
}

function etkinlikYolu(kayit) {
    if (kayit.tur === "test") return testSonucYolu(kayit.dersId, kayit._id);
    if (kayit.tur === "plan") return calismaPlaniYolu(kayit._id);
    return dersDetayYolu(kayit.dersId, kayit.tur === "ozet" ? "ozet" : "calisma-kartlari");
}

function SonCalismalar({ kayitlar, dersler }) {
    return <Bolum id="kp-gecmis" baslik="Son Çalışmalarım" ikon={ClockIcon}>
        {kayitlar.length ? <ul className="kp-son-calismalar">
            {kayitlar.map(kayit => {
                const [tur, ikon, renk] = etkinlikler[kayit.tur];
                const testAdi = kayit.tur === "test" && (kayit.kaynak === "adaptif" ? "Adaptif Test"
                    : kayit.kaynak === "tekrar" ? "Tekrar Testi" : testKapsamEtiketi(kayit.kapsamTuru));
                const konu = kayit.konuBasligi || testAdi;
                return <li key={`${kayit.tur}:${kayit._id}`}>
                    <Link to={etkinlikYolu(kayit)} state={kayit.secim && { ozetSecimi: kayit.secim }}>
                        <Simge ikon={ikon} renk={renk} />
                        <div><strong>{tur}</strong><p>{dersler.get(kayit.dersId)?.dersAdi}{konu && ` · ${konu}`}</p></div>
                        <div className="kp-etkinlik-sag">
                            <time dateTime={kayit.tarih}>{sinavTarihiniYaz(istanbulGunu(new Date(kayit.tarih)))}</time>
                            {kayit.tur === "test" && Number.isFinite(kayit.basariOrani) &&
                                <span className="kp-rozet" data-renk="yesil">{basariYaz(kayit.basariOrani)}</span>}
                        </div>
                    </Link>
                </li>;
            })}
        </ul> : <BosDurum>Henüz çalışma geçmişin bulunmuyor.</BosDurum>}
    </Bolum>;
}

function ZayifKonular({ konular, dersler }) {
    return <Bolum id="kp-konular" baslik="Geliştirilmesi Gereken Konular" ikon={ArrowTrendingDownIcon} renk="kirmizi"
        eylem={<KisaBaglanti to={ilerlemeYolu} state={dersAnalizi}>Ders Analizini İncele</KisaBaglanti>}>
        {konular.length ? <ul className="kp-zayif-konular">
            {konular.map(konu => <li key={`${konu.dersId}:${konu.konuId}`}>
                <Link to={ilerlemeYolu} state={{ ...dersAnalizi, dersId: konu.dersId }}>
                    <span><strong>{konu.baslik}</strong><small>{dersler.get(konu.dersId)?.dersAdi}</small></span>
                    <Cubuk yuzde={konu.yuzde} /><b>{basariYaz(konu.yuzde)}</b>
                </Link>
            </li>)}
        </ul> : <BosDurum>Değerlendirilen konular arasında zayıf konu bulunmuyor.</BosDurum>}
    </Bolum>;
}

function HizliIslemler() {
    return <Bolum id="kp-islemler" baslik="Hızlı İşlemler" ikon={BoltIcon} renk="sari">
        <div className="kp-hizli">
            {hizliIslemler.map(([ad, yol, ikon, renk, state]) => <Link key={yol} to={yol} state={state} data-renk={renk}>
                <Simge ikon={ikon} renk={renk} /><span>{ad}</span>
            </Link>)}
        </div>
    </Bolum>;
}

export default function KontrolPaneli() {
    const { isDark, kullanici } = useOutletContext();
    const [sonuc, setSonuc] = useState(null);
    const [deneme, setDeneme] = useState(0);
    const aktif = sonuc?.deneme === deneme ? sonuc : null;
    const veri = aktif?.veri;
    const dersler = new Map((veri?.dersler ?? []).map(ders => [ders._id, ders]));

    useEffect(() => {
        const kontrol = new AbortController();
        api.get("/kontrol-paneli", { withCredentials: true, signal: kontrol.signal })
            .then(({ data }) => { if (!kontrol.signal.aborted) setSonuc({ deneme, veri: data }); })
            .catch(hata => {
                if (!kontrol.signal.aborted) setSonuc({ deneme, hata: kullaniciHataMesaji(hata, "Kontrol paneli yüklenemedi.") });
            });
        return () => kontrol.abort();
    }, [deneme]);

    return <main className="kontrol-paneli" dir="ltr" lang="tr" data-tema={isDark ? "koyu" : "acik"}>
        <Karsilama kullaniciAdi={kullanici?.kullaniciAdi?.trim() || "Kullanıcı"} bugun={veri?.bugun ?? istanbulGunu()}
            dersYok={veri?.dersler.length === 0} />
        {!aktif && <div className="kp-yukleniyor" role="status">
            <span className="sr-only">Kontrol paneli yükleniyor…</span>
            <div className="kp-satir kp-satir-olcum" aria-hidden="true">
                {Array.from({ length: 4 }, (_, sira) => <div key={sira} className="kp-skeleton" />)}
            </div>
            <div className="kp-satir kp-satir-ozet" aria-hidden="true">
                {Array.from({ length: 3 }, (_, sira) => <div key={sira} className="kp-skeleton kp-skeleton-bolum" />)}
            </div>
        </div>}
        {aktif?.hata && <section className="kp-kart kp-hata">
            <p role="alert">{aktif.hata}</p>
            <button type="button" className="kp-dugme" onClick={() => setDeneme(n => n + 1)}>Tekrar Dene</button>
        </section>}
        {veri && <>
            <Istatistikler veri={veri} />
            <div className="kp-satir kp-satir-ozet">
                <AktifPlan plan={veri.aktifPlan} ders={dersler.get(veri.aktifPlan?.dersId)} isDark={isDark} />
                <BasariGelisimi basari={veri.basari} />
                <Sinavlar sinavlar={veri.yaklasanSinavlar} dersler={dersler} bugun={veri.bugun} />
            </div>
            <div className="kp-satir kp-satir-calisma">
                <Tekrarlar tekrarlar={veri.tekrarlar} tekrarSayisi={veri.tekrarSayisi} dersler={dersler} isDark={isDark} />
                <SonCalismalar kayitlar={veri.sonCalismalar} dersler={dersler} />
            </div>
        </>}
        <div className={`kp-satir ${veri ? "kp-satir-alt" : ""}`}>
            {veri && <ZayifKonular konular={veri.zayifKonular} dersler={dersler} />}
            <HizliIslemler />
        </div>
    </main>;
}
