import { createElement, useEffect, useState } from "react";
import { useLocation, useOutletContext } from "react-router-dom";
import {
    ArrowPathIcon, ArrowTrendingDownIcon, ArrowTrendingUpIcon, Bars3BottomLeftIcon, BookOpenIcon,
    CalendarDaysIcon, ChartBarIcon, CheckIcon, ChevronDownIcon, ClipboardDocumentListIcon,
    MinusIcon, RectangleStackIcon, TrophyIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import { Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import api from "../api.js";
import BasariGelisimGrafigi from "../components/BasariGelisimGrafigi.jsx";
import DersGorunumSimgesi from "../components/DersGorunumSimgesi.jsx";
import { gecerliDersKimligiMi } from "../utils/dersDetayYollari.mjs";
import { performansSayisi, performansYuzdesi } from "../utils/dersPerformansSunumu.mjs";
import { kullaniciHataMesaji } from "../utils/kullaniciHatasi.mjs";
import "./Ilerleme.css";

const sekmeler = [
    { id: "genel", ad: "Genel Bakış", ikon: ArrowTrendingUpIcon },
    { id: "ders", ad: "Ders Analizi", ikon: BookOpenIcon },
    { id: "test", ad: "Test Analizi", ikon: ClipboardDocumentListIcon },
];
const durumlar = {
    iyi: { ad: "İyi", renk: "yesil" },
    gelistirilmeli: { ad: "Geliştirilmeli", renk: "sari" },
    zayif: { ad: "Zayıf", renk: "kirmizi" },
    yeterli_veri_yok: { ad: "Henüz Veri Yok", renk: "gri" },
};
const cevaplar = {
    dogruSayisi: { ad: "Doğru", renk: "yesil", ikon: CheckIcon },
    yanlisSayisi: { ad: "Yanlış", renk: "kirmizi", ikon: XMarkIcon },
    bosSayisi: { ad: "Boş", renk: "gri", ikon: MinusIcon },
};
const zorluklar = {
    kolay: { ad: "Kolay", renk: "yesil" },
    orta: { ad: "Orta", renk: "sari" },
    zor: { ad: "Zor", renk: "kirmizi" },
};
const testTurleri = {
    normal: { ad: "Normal Test", renk: "mor", ikon: ClipboardDocumentListIcon },
    adaptif: { ad: "Adaptif Test", renk: "mavi", ikon: RectangleStackIcon },
    tekrar: { ad: "Tekrar Testi", renk: "yesil", ikon: ArrowPathIcon },
};
const sayi = deger => performansSayisi.format(deger);
const yuzde = deger => Number.isFinite(deger) ? performansYuzdesi(deger) : "Henüz Veri Yok";
const sayimRengi = renk => `var(--il-${renk})`;
const hakimiyetDurumu = veri => durumlar[veri.gosterimDurumu] ?? durumlar.yeterli_veri_yok;

function Ikon({ ikon, renk = "mor" }) {
    return <span className="il-ikon" data-renk={renk} aria-hidden="true">{createElement(ikon)}</span>;
}

function BosDurum({ children, buyuk = false }) {
    return <div className={`il-bos${buyuk ? " il-bos-buyuk" : ""}`}>{buyuk && <ChartBarIcon aria-hidden="true" />}{children}</div>;
}

function OlcumKarti({ ad, deger, ikon, renk, aciklama }) {
    return <div className="il-panel il-olcum">
        <Ikon ikon={ikon} renk={renk} />
        <div>
            <dt>{ad}</dt>
            <dd>{sayi(deger)}</dd>
            {aciklama && <p>{aciklama}</p>}
        </div>
    </div>;
}

function Cubuk({ deger, renk }) {
    return <div className="il-cubuk" data-renk={renk} aria-hidden="true">
        <span style={{ width: Number.isFinite(deger) ? `${deger}%` : 0 }} />
    </div>;
}

function HalkaGrafik({ ogeListesi, toplam, merkezEtiketi, bosMesaj }) {
    if (!toplam) return <BosDurum>{bosMesaj}</BosDurum>;
    const veri = ogeListesi.map(oge => ({ ...oge, fill: sayimRengi(oge.renk) }));
    return <div className="il-dagilim">
        <div className="il-donut">
            <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                    <Pie data={veri} dataKey="adet" nameKey="ad" innerRadius="72%" outerRadius="95%"
                        startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false} />
                    <Tooltip content={({ active, payload }) => {
                        const oge = active && payload?.[0]?.payload;
                        return oge ? <div className="il-grafik-ipucu"><strong>{oge.ad}</strong>
                            <span>{sayi(oge.adet)}{oge.oran != null && ` · ${yuzde(oge.oran)}`}</span>
                        </div> : null;
                    }} />
                </PieChart>
            </ResponsiveContainer>
            <div className="il-donut-merkez"><strong>{sayi(toplam)}</strong><span>{merkezEtiketi}</span></div>
        </div>
        <dl className="il-dagilim-satirlar">
            {veri.map(oge => <div key={oge.ad}>
                <dt><span className="il-isaret" style={{ background: oge.fill }} aria-hidden="true" />{oge.ad}</dt>
                <dd><strong>{sayi(oge.adet)}</strong>{oge.oran != null && <span>{yuzde(oge.oran)}</span>}</dd>
            </div>)}
        </dl>
    </div>;
}

function BasariKarti({ test, genel = false }) {
    const degisim = test.degisim;
    const karsilastirma = Number.isFinite(degisim);
    const degisimDegeri = karsilastirma ? Number(Math.abs(degisim).toFixed(2)) : null;
    const degisimVar = degisimDegeri > 0;
    const baslik = genel ? "Genel Başarı Oranı" : "Başarı Oranı";
    return <section className={`il-panel il-basari${genel ? "" : " il-basari-test"}`} aria-label={baslik}>
        <div className="il-basari-bilgi">
            <Ikon ikon={genel ? TrophyIcon : ArrowTrendingUpIcon} />
            <div>
                <h2>{baslik}</h2>
                <strong className={Number.isFinite(test.basariOrani) ? "il-basari-sayi" : "il-basari-bos"}>
                    {yuzde(test.basariOrani)}
                </strong>
                <p>{genel ? "Tamamlanan normal ve adaptif testler" : "Tamamlanan normal, adaptif ve tekrar testleri"}</p>
                {karsilastirma && <div className="il-degisim">
                    <span className="il-rozet" data-renk={degisimVar ? (degisim < 0 ? "kirmizi" : "yesil") : "gri"}>
                        {createElement(degisimVar ? (degisim < 0 ? ArrowTrendingDownIcon : ArrowTrendingUpIcon) : MinusIcon, { "aria-hidden": true })}
                        {degisimVar ? `${degisim < 0 ? "−" : "+"}${sayi(degisimDegeri)} yüzde puan` : "Değişim yok"}
                    </span>
                    <small>Son iki test günü</small>
                </div>}
            </div>
        </div>
        {test.gelisim.length > 0 && <div className="il-basari-grafik">
            <BasariGelisimGrafigi noktalar={test.gelisim} kucuk />
        </div>}
    </section>;
}

function GenelBakis({ analiz, dersler, isDark }) {
    const { test, tamamlananPlanSayisi, dagilim, altKonuSayisi, onDegerlendirmeSayisi } = analiz;
    const dersHakimiyeti = new Map(analiz.dersHakimiyetleri.map(ders => [ders.dersId, ders]));
    const ogeler = Object.entries(durumlar).map(([durum, bilgi]) => ({ ...bilgi, adet: dagilim[durum] }));
    return <>
        <BasariKarti test={test} genel />
        <dl className="il-olcumler il-olcumler-uc">
            <OlcumKarti ad="Tamamlanan Test" deger={test.testSayisi} ikon={ClipboardDocumentListIcon} />
            <OlcumKarti ad="Cevaplanan Soru" deger={test.cevaplananSoruSayisi} ikon={Bars3BottomLeftIcon} renk="mavi" />
            <OlcumKarti ad="Tamamlanan Plan" deger={tamamlananPlanSayisi} ikon={CalendarDaysIcon} renk="yesil"
                aciklama={!tamamlananPlanSayisi ? "Henüz tamamlanan plan yok." : undefined} />
        </dl>
        <section className="il-panel il-bolum" aria-labelledby="il-basari-gelisimi">
            <h2 id="il-basari-gelisimi">Başarı Gelişimi</h2>
            <p className="il-aciklama">Normal ve adaptif testlerin günlük başarı oranı</p>
            {test.gelisim.length ? <BasariGelisimGrafigi noktalar={test.gelisim} />
                : <BosDurum>İlk normal veya adaptif test tamamlandığında gelişimin burada görünecek.</BosDurum>}
        </section>
        <div className="il-genel-alt">
            <section className="il-panel il-bolum" aria-labelledby="il-konu-dagilimi">
                <h2 id="il-konu-dagilimi">Konu Hâkimiyeti Dağılımı</h2>
                <HalkaGrafik ogeListesi={ogeler} toplam={altKonuSayisi} merkezEtiketi="Alt konu"
                    bosMesaj="Dağılım için hazır bir konu haritası bulunmuyor." />
                {onDegerlendirmeSayisi > 0 && <p className="il-aciklama">
                    Ön değerlendirmedeki {sayi(onDegerlendirmeSayisi)} alt konu, Henüz Veri Yok kategorisinde gösteriliyor.
                </p>}
            </section>
            <section className="il-panel il-bolum" aria-labelledby="il-ders-hakimiyeti">
                <h2 id="il-ders-hakimiyeti">Ders Bazlı Hâkimiyet</h2>
                {dersler.length ? <ul className="il-ders-listesi">
                    {dersler.map(ders => {
                        const veri = dersHakimiyeti.get(ders._id);
                        const durum = hakimiyetDurumu(veri);
                        return <li key={ders._id} data-renk={durum.renk}>
                            <div className="il-ders-adi">
                                <DersGorunumSimgesi simge={ders.simge} renk={ders.renk} isDark={isDark} className="size-9" iconClassName="size-5" />
                                <span>{ders.dersAdi}</span>
                            </div>
                            <Cubuk deger={veri.gosterimYuzdesi} renk={durum.renk} />
                            <span className="il-ton-metin">
                                <strong>{yuzde(veri.gosterimYuzdesi)}</strong>
                                {veri.onDegerlendirme && <small>Ön Değerlendirme</small>}
                            </span>
                        </li>;
                    })}
                </ul> : <BosDurum>Henüz analiz edilecek dersin bulunmuyor.</BosDurum>}
            </section>
        </div>
    </>;
}

function DersSecimi({ gorunum, deger, dersler, onChange }) {
    const tumDersler = gorunum === "test";
    const etiket = tumDersler ? "Ders Filtresi" : "Ders Seçimi";
    return <div className="il-panel il-ders-secimi">
        <label htmlFor="il-ders-secimi"><BookOpenIcon aria-hidden="true" />{etiket}</label>
        <div className="il-select">
            <select id="il-ders-secimi" value={deger} disabled={!dersler.length} onChange={event => onChange(event.target.value)}>
                {tumDersler && <option value="">Tüm Dersler</option>}
                {!tumDersler && !dersler.length && <option value="">Ders bulunamadı</option>}
                {dersler.map(ders => <option key={ders._id} value={ders._id}>{ders.dersAdi}</option>)}
            </select>
            <ChevronDownIcon aria-hidden="true" />
        </div>
    </div>;
}

function DersAnalizi({ analiz, ders }) {
    if (!analiz || !ders) return <div className="il-panel il-bolum"><BosDurum buyuk>Ders analizi için henüz bir dersin bulunmuyor.</BosDurum></div>;
    const { hakimiyet, anaKonular, haritaHazir, degerlendirilenAltKonu, toplamAltKonu, soruSayisi } = analiz;
    const durum = hakimiyetDurumu(hakimiyet);
    const kartlar = [...new Map(anaKonular.flatMap(ana => ana.altKonular).map(alt => [alt.konuId, alt])).values()];
    const derece = Number.isFinite(hakimiyet.gosterimYuzdesi) ? hakimiyet.gosterimYuzdesi : 0;
    return <>
        <section className="il-panel il-ders-ozeti" aria-labelledby="il-ders-ozeti-baslik">
            <div className="il-ders-halka" data-renk={durum.renk} style={{ "--il-derece": `${derece}%` }}>
                <strong>{Number.isFinite(hakimiyet.gosterimYuzdesi) ? yuzde(hakimiyet.gosterimYuzdesi) : "—"}</strong>
            </div>
            <div className="il-ders-ozeti-bilgi">
                <h2 id="il-ders-ozeti-baslik">Ders Hâkimiyeti</h2>
                <p>{ders.dersAdi}</p>
                <span className="il-rozet" data-renk={durum.renk}>{durum.ad}</span>
                {hakimiyet.onDegerlendirme && <span className="il-on-degerlendirme">Ön Değerlendirme</span>}
            </div>
            <dl className="il-ders-ozeti-olcum">
                <div><CheckIcon aria-hidden="true" /><dt>Değerlendirilen Alt Konu</dt><dd>{sayi(degerlendirilenAltKonu)} / {sayi(toplamAltKonu)}</dd></div>
                <div><Bars3BottomLeftIcon aria-hidden="true" /><dt>Hâkimiyete Dahil Soru</dt><dd>{sayi(soruSayisi)}</dd></div>
            </dl>
        </section>
        <section className="il-panel il-bolum" aria-labelledby="il-konu-hakimiyeti">
            <h2 id="il-konu-hakimiyeti">Konu Hâkimiyeti</h2>
            {!haritaHazir && <BosDurum>Bu dersin konu haritası henüz hazır değil.</BosDurum>}
            {haritaHazir && !kartlar.length && <BosDurum>Konu haritasında değerlendirilebilecek alt konu bulunmuyor.</BosDurum>}
            {kartlar.length > 0 && <div className="il-konu-gruplari">
                {anaKonular.map(ana => <details key={ana.konuId} className="il-konu-grubu" open>
                    <summary data-renk={hakimiyetDurumu(ana).renk}>
                        <BookOpenIcon aria-hidden="true" /><span>{ana.baslik}</span>
                        <span className="il-ton-metin">{yuzde(ana.gosterimYuzdesi)}{ana.onDegerlendirme && <small>Ön Değerlendirme</small>}</span>
                        <ChevronDownIcon aria-hidden="true" />
                    </summary>
                    {ana.altKonular.length ? <ul>
                        {ana.altKonular.map(alt => <li key={alt.konuId} data-renk={hakimiyetDurumu(alt).renk}>
                            <span>{alt.baslik}{alt.onDegerlendirme && <small>Ön Değerlendirme</small>}</span>
                            <Cubuk deger={alt.gosterimYuzdesi} renk={hakimiyetDurumu(alt).renk} />
                            <strong className="il-ton-metin">{yuzde(alt.gosterimYuzdesi)}</strong>
                            <span className="il-konu-soru">{sayi(alt.soruSayisi)} soru</span>
                        </li>)}
                    </ul> : <p className="il-aciklama">Bu ana konuda kayıtlı alt konu bulunmuyor.</p>}
                </details>)}
            </div>}
        </section>
        {kartlar.length > 0 && <section className="il-panel il-bolum" aria-labelledby="il-hakimiyet-haritasi">
            <div className="il-bolum-baslik">
                <h2 id="il-hakimiyet-haritasi">Konu Hâkimiyeti Haritası</h2>
                <ul className="il-lejant">{Object.values(durumlar).map(({ ad, renk }) => <li key={ad} data-renk={renk}>
                    <span className="il-isaret" aria-hidden="true" />{ad}
                </li>)}</ul>
            </div>
            <ul className="il-konu-haritasi">
                {kartlar.map(alt => {
                    const durum = hakimiyetDurumu(alt);
                    return <li key={alt.konuId} data-renk={durum.renk}>
                        <span>{alt.baslik}</span>
                        <strong>{yuzde(alt.gosterimYuzdesi)}</strong>
                        {alt.onDegerlendirme && <small>Ön Değerlendirme</small>}
                    </li>;
                })}
            </ul>
        </section>}
    </>;
}

function TestAnalizi({ analiz }) {
    const dagilim = analiz.dagilim.map(({ alan, ...oge }) => ({ ...oge, ...cevaplar[alan] }));
    return <>
        <dl className="il-olcumler il-olcumler-dort">
            <OlcumKarti ad="Toplam Soru" deger={analiz.soruSayisi} ikon={ClipboardDocumentListIcon} />
            {dagilim.map(({ ad, adet, renk, ikon }) => <OlcumKarti key={ad} ad={ad} deger={adet} renk={renk} ikon={ikon} />)}
        </dl>
        <BasariKarti test={analiz} />
        {!analiz.testSayisi ? <div className="il-panel il-bolum"><BosDurum buyuk>Bu seçim için henüz tamamlanmış test bulunmuyor.</BosDurum></div> : <>
            <div className="il-test-alt">
                <section className="il-panel il-bolum" aria-labelledby="il-cevap-dagilimi">
                    <h2 id="il-cevap-dagilimi">Cevap Dağılımı</h2>
                    <HalkaGrafik ogeListesi={dagilim} toplam={analiz.soruSayisi} merkezEtiketi="Toplam soru"
                        bosMesaj="Cevap dağılımı için kayıtlı soru bulunmuyor." />
                </section>
                <section className="il-panel il-bolum" aria-labelledby="il-zorluk">
                    <h2 id="il-zorluk">Zorluk Bazlı Başarı</h2>
                    <ul className="il-zorluklar">
                        {analiz.zorluklar.map(oge => {
                            const { ad, renk } = zorluklar[oge.zorluk];
                            return <li key={oge.zorluk} data-renk={renk}>
                                <div><strong>{ad}</strong><strong className="il-ton-metin">{yuzde(oge.basariOrani)}</strong></div>
                                <Cubuk deger={oge.basariOrani} renk={renk} />
                                <p>{sayi(oge.soruSayisi)} soru · {sayi(oge.dogruSayisi)} doğru · {sayi(oge.yanlisSayisi)} yanlış · {sayi(oge.bosSayisi)} boş</p>
                            </li>;
                        })}
                    </ul>
                </section>
            </div>
            <section className="il-panel il-bolum" aria-labelledby="il-test-turu">
                <h2 id="il-test-turu">Test Türüne Göre Başarı</h2>
                <ul className="il-test-turleri">
                    {analiz.testTurleri.map(oge => {
                        const { ad, renk, ikon } = testTurleri[oge.tur];
                        return <li key={oge.tur}>
                            <div><Ikon renk={renk} ikon={ikon} /><div><h3>{ad}</h3>
                                <strong>{yuzde(oge.basariOrani)}</strong>
                            </div></div>
                            <Cubuk deger={oge.basariOrani} renk={renk} />
                            <p>{sayi(oge.testSayisi)} tamamlanan test · {sayi(oge.soruSayisi)} soru</p>
                        </li>;
                    })}
                </ul>
            </section>
        </>}
    </>;
}

export default function Ilerleme() {
    const { isDark } = useOutletContext();
    const { state } = useLocation();
    const [gorunum, setGorunum] = useState(() => state?.ilerlemeGorunumu === "ders" ? "ders" : "genel");
    const [secimler, setSecimler] = useState(() => ({
        ders: state?.ilerlemeGorunumu === "ders" && gecerliDersKimligiMi(state.dersId) ? state.dersId : "",
        test: "",
    }));
    const [dersler, setDersler] = useState([]);
    const [sonuc, setSonuc] = useState(null);
    const [deneme, setDeneme] = useState(0);
    const dersId = secimler[gorunum] ?? "";
    const anahtar = `${gorunum}:${dersId}:${deneme}`;
    const aktif = sonuc?.anahtar === anahtar ? sonuc : null;
    const seciliDersId = gorunum === "ders" ? (aktif?.veri?.analiz?.dersId ?? (dersId || dersler[0]?._id || "")) : dersId;

    useEffect(() => {
        const kontrol = new AbortController();
        api.get("/ilerleme", {
            withCredentials: true, signal: kontrol.signal, params: { gorunum, ...(dersId && { dersId }) },
        }).then(({ data }) => {
            if (kontrol.signal.aborted) return;
            setDersler(data.dersler);
            setSonuc({ anahtar, veri: data });
        }).catch(hata => {
            if (kontrol.signal.aborted) return;
            if (dersId && hata.response?.status === 404) {
                setSecimler(secimler => ({ ...secimler, [gorunum]: "" }));
                setDersler(dersler => dersler.filter(ders => ders._id !== dersId));
                return;
            }
            setSonuc({ anahtar, hata: kullaniciHataMesaji(hata, "İlerleme verileri yüklenemedi.") });
        });
        return () => kontrol.abort();
    }, [anahtar, dersId, gorunum]);

    function sekmeTusu(event, sira) {
        const hedef = { ArrowLeft: (sira + 2) % 3, ArrowRight: (sira + 1) % 3, Home: 0, End: 2 }[event.key];
        if (hedef === undefined) return;
        event.preventDefault();
        const id = sekmeler[hedef].id;
        setGorunum(id);
        event.currentTarget.parentElement.children[hedef].focus();
    }

    const analiz = aktif?.veri?.analiz;
    return <main className="ilerleme" dir="ltr" lang="tr" data-tema={isDark ? "koyu" : "acik"} aria-labelledby="ilerleme-baslik">
        <header className="il-baslik">
            <Ikon ikon={ChartBarIcon} />
            <div><h1 id="ilerleme-baslik">İlerleme</h1><p>Öğrenme performansını keşfet, gelişimini takip et.</p></div>
        </header>
        <div className="il-sekmeler" role="tablist" aria-label="İlerleme analizleri">
            {sekmeler.map(({ id, ad, ikon }, sira) => <button key={id} id={`il-sekme-${id}`}
                type="button" role="tab" aria-selected={gorunum === id} aria-controls={`il-icerik-${id}`}
                tabIndex={gorunum === id ? 0 : -1} onClick={() => setGorunum(id)} onKeyDown={event => sekmeTusu(event, sira)}>
                {createElement(ikon, { "aria-hidden": true })}{ad}
            </button>)}
        </div>
        {sekmeler.map(({ id }) => <div key={id} id={`il-icerik-${id}`} role="tabpanel" tabIndex={0}
            aria-labelledby={`il-sekme-${id}`} hidden={id !== gorunum} className="il-icerik">
            {id === gorunum && <>
                {gorunum !== "genel" && <DersSecimi gorunum={gorunum} deger={seciliDersId} dersler={dersler}
                    onChange={deger => setSecimler(secimler => ({ ...secimler, [gorunum]: deger }))} />}
                {!aktif && <div className="il-panel il-bolum il-yukleme" role="status">İlerleme verileri yükleniyor…</div>}
                {aktif?.hata && <div className="il-panel il-bolum il-hata">
                    <p role="alert">{aktif.hata}</p>
                    <button type="button" onClick={() => setDeneme(deneme => deneme + 1)}>Tekrar Dene</button>
                </div>}
                {aktif?.veri && (gorunum === "genel" ? <GenelBakis analiz={analiz} dersler={dersler} isDark={isDark} />
                    : gorunum === "ders" ? <DersAnalizi key={analiz?.dersId} analiz={analiz} ders={dersler.find(ders => ders._id === analiz?.dersId)} />
                        : <TestAnalizi analiz={analiz} />)}
            </>}
        </div>)}
    </main>;
}
