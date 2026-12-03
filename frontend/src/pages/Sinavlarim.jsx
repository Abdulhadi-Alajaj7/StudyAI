import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router-dom";
import {
    ArrowRightIcon, CalendarDaysIcon, CalendarIcon, CheckCircleIcon, ClipboardDocumentListIcon,
    ClockIcon, EllipsisVerticalIcon, InformationCircleIcon, MagnifyingGlassIcon, PencilSquareIcon, PlusIcon, TrashIcon,
} from "@heroicons/react/24/outline";
import DersGorunumSimgesi from "../components/DersGorunumSimgesi";
import { SinavFormModal, SinavSilModal } from "../components/SinavModal";
import SinavTakvimi from "../components/SinavTakvimi";
import { sinavKaydet, sinavSil, sinavlariGetir } from "../services/sinavApi.mjs";
import { dersDetayYolu } from "../utils/dersDetayYollari.mjs";
import {
    istanbulGunu, kalanSinavGunu, sinavGorunumunuHesapla, sinavOzeti, sinavTurleri, sinavYakinligi,
    sinavlariFiltrele, sinavlariGunlereAyir,
} from "../utils/sinavYardimcilari.mjs";
import "./Sinavlarim.css";

const bosVeri = { sinavlar: [], dersler: [] };
const bosFiltre = { arama: "", dersId: "", tur: "" };

function DersBaglantisi({ dersId, dugme = false }) {
    return <Link className={dugme ? "sinav-dugme birincil" : "sinav-ders-linki"} to={dersDetayYolu(dersId)}>
        Derse Git <ArrowRightIcon aria-hidden="true" />
    </Link>;
}

function Istatistikler({ toplam, yaklasan, buHafta, gecmis }) {
    const kartlar = [
        ["Toplam Sınav", toplam, ClipboardDocumentListIcon, "mor"],
        ["Yaklaşan", yaklasan, CalendarDaysIcon, "mavi"],
        ["Bu Hafta", buHafta, ClockIcon, "yakin"],
        ["Geçmiş", gecmis, CalendarIcon, "ileri"],
    ];
    return <dl className="sinav-istatistikler" aria-label="Sınav istatistikleri">
        {kartlar.map((kart) => {
            const [etiket, sayi, Simge, ton] = kart;
            return <div key={etiket} className="sinav-istatistik">
                <Simge aria-hidden="true" data-ton={ton} />
                <dt>{etiket}</dt><dd>{sayi}</dd>
            </div>;
        })}
    </dl>;
}

function EnYakinSinav({ sinav, ders, bugun }) {
    const kalan = sinav ? kalanSinavGunu(sinav.tarih, bugun) : null;
    const yakinlik = sinav ? sinavYakinligi(kalan) : null;
    return <section className="sinav-en-yakin" aria-labelledby="sinav-en-yakin-baslik">
        <div>
            <h2 id="sinav-en-yakin-baslik"><InformationCircleIcon aria-hidden="true" /> En yakın sınavın</h2>
            {sinav ? <>
                <h3>{ders?.dersAdi}</h3>
                <p>{sinavOzeti(sinav)}</p>
                <DersBaglantisi dersId={sinav.dersId} dugme />
            </> : <p>Yaklaşan bir sınavın yok.</p>}
        </div>
        {sinav && <div className="sinav-geri-sayim" data-ton={yakinlik.ton}>
            <span className="sr-only">{yakinlik.metin}</span>
            {kalan > 0 && <strong aria-hidden="true">{String(kalan).padStart(2, "0")}</strong>}
            <span aria-hidden="true">{kalan === 0 ? "Bugün" : "Gün kaldı"}</span>
        </div>}
    </section>;
}

function SinavKarti({ sinav, ders, bugun, isDark, onIslem }) {
    const [islemlerAcik, setIslemlerAcik] = useState(false);
    const islemDugmesi = useRef(null);
    const yakinlik = sinavYakinligi(kalanSinavGunu(sinav.tarih, bugun));

    function islemSec(tur) {
        setIslemlerAcik(false);
        onIslem({ tur, sinav, tetikleyici: islemDugmesi.current });
    }

    return <article className="sinav-karti scroll-mt-24 focus-visible:outline-2 focus-visible:outline-indigo-500"
        id={`sinav-${sinav._id}`} tabIndex={-1} aria-label={`${ders?.dersAdi} ${sinavTurleri[sinav.tur]} sınavı`}>
        <DersGorunumSimgesi renk={ders?.renk} simge={ders?.simge} isDark={isDark} className="sinav-ders-simge" />
        <div className="sinav-karti-icerik">
            <div className="sinav-karti-baslik">
                <div><h3>{ders?.dersAdi}</h3><p>{sinavOzeti(sinav)}</p></div>
                <div className="sinav-islemler" onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setIslemlerAcik(false);
                }} onKeyDown={(event) => {
                    if (event.key === "Escape" && islemlerAcik) {
                        setIslemlerAcik(false);
                        islemDugmesi.current.focus();
                    }
                }}>
                    <button type="button" ref={islemDugmesi} className="sinav-ikon-dugme" aria-label={`${ders?.dersAdi} ${sinavTurleri[sinav.tur]} sınavı işlemleri`}
                        aria-expanded={islemlerAcik} onClick={() => setIslemlerAcik(!islemlerAcik)}>
                        <EllipsisVerticalIcon aria-hidden="true" />
                    </button>
                    {islemlerAcik && <div className="sinav-islem-menu">
                        <button type="button" onClick={() => islemSec("duzenle")}><PencilSquareIcon aria-hidden="true" /> Düzenle</button>
                        <button type="button" data-ton="acil" onClick={() => islemSec("sil")}><TrashIcon aria-hidden="true" /> Sil</button>
                    </div>}
                </div>
            </div>
            <div className="sinav-karti-alt">
                <span data-ton={yakinlik.ton}><ClockIcon aria-hidden="true" />{yakinlik.metin}</span>
                <DersBaglantisi dersId={sinav.dersId} />
            </div>
            {sinav.notlar && <details className="sinav-karti-not"><summary>Sınav notlarını göster</summary><p>{sinav.notlar}</p></details>}
        </div>
    </article>;
}

export default function Sinavlarim() {
    const { hash, key } = useLocation();
    const hedef = /^#sinav-([a-f\d]{24})$/i.exec(hash)?.[1];
    return <SinavlarimIcerigi key={hedef ? key : "sinav-listesi"} hedef={hedef} />;
}

function SinavlarimIcerigi({ hedef }) {
    const { isDark } = useOutletContext();
    const { state } = useLocation();
    const [veri, setVeri] = useState(bosVeri);
    const [yukleme, setYukleme] = useState({ durum: "yukleniyor", deneme: 0 });
    const [bugun, setBugun] = useState(istanbulGunu);
    const [takvimSecimi, setTakvimSecimi] = useState(null);
    const [sekme, setSekme] = useState("yaklasan");
    const [filtre, setFiltre] = useState(bosFiltre);
    const [modal, setModal] = useState(() => state?.sinavOlustur === true ? { tur: "yeni" } : null);
    const [bildirim, setBildirim] = useState("");
    const yeniDugmesi = useRef(null);
    const tema = isDark ? "koyu" : "acik";

    useEffect(() => {
        const istek = new AbortController();
        sinavlariGetir(istek.signal).then((sonuc) => {
            if (istek.signal.aborted) return;
            setVeri(sonuc);
            const hedefSinav = hedef && sonuc.sinavlar.find(sinav => sinav._id === hedef);
            if (hedefSinav) {
                setSekme(kalanSinavGunu(hedefSinav.tarih, istanbulGunu()) < 0 ? "gecmis" : "yaklasan");
                setTakvimSecimi(hedefSinav.tarih);
            }
            setYukleme((onceki) => ({ ...onceki, durum: "hazir" }));
        }).catch((hata) => {
            if (!istek.signal.aborted) setYukleme((onceki) => ({ ...onceki, durum: "hata", mesaj: hata.kullaniciMesaji }));
        });
        return () => istek.abort();
    }, [hedef, yukleme.deneme]);

    useEffect(() => {
        if (!hedef || yukleme.durum !== "hazir") return;
        const kart = document.getElementById(`sinav-${hedef}`);
        kart?.scrollIntoView({ block: "nearest" });
        kart?.focus({ preventScroll: true });
    }, [hedef, yukleme.durum]);

    useEffect(() => {
        let zamanlayici;
        function gunuYenile() {
            clearTimeout(zamanlayici);
            setBugun(istanbulGunu());
            zamanlayici = setTimeout(gunuYenile, 60_000 - Date.now() % 60_000);
        }
        gunuYenile();
        window.addEventListener("focus", gunuYenile);
        document.addEventListener("visibilitychange", gunuYenile);
        return () => {
            clearTimeout(zamanlayici);
            window.removeEventListener("focus", gunuYenile);
            document.removeEventListener("visibilitychange", gunuYenile);
        };
    }, []);

    const dersler = useMemo(() => new Map(veri.dersler.map((ders) => [ders._id, ders])), [veri.dersler]);
    const gorunum = useMemo(() => sinavGorunumunuHesapla(veri.sinavlar, bugun), [veri.sinavlar, bugun]);
    const sinavGunleri = useMemo(() => sinavlariGunlereAyir([...gorunum.yaklasan, ...gorunum.gecmis]), [gorunum]);
    const liste = useMemo(() => sinavlariFiltrele(gorunum[sekme], dersler, filtre), [gorunum, sekme, dersler, filtre]);
    const dersVar = veri.dersler.length > 0;
    const hazir = yukleme.durum === "hazir";

    function filtreDegistir(alan, deger) {
        setFiltre((onceki) => ({ ...onceki, [alan]: deger }));
    }

    function modalAc(islem) {
        setBildirim("");
        setModal(islem);
    }

    async function kaydet(form) {
        const id = modal.sinav?._id;
        const { sinav, mesaj } = await sinavKaydet(form, id);
        setVeri((onceki) => ({ ...onceki, sinavlar: id ? onceki.sinavlar.map((kayit) => kayit._id === id ? sinav : kayit) : [...onceki.sinavlar, sinav] }));
        setTakvimSecimi(sinav.tarih);
        setSekme(kalanSinavGunu(sinav.tarih, istanbulGunu()) < 0 ? "gecmis" : "yaklasan");
        setBildirim(mesaj);
        setModal(null);
    }

    async function sil() {
        const id = modal.sinav._id;
        const { mesaj } = await sinavSil(id);
        setVeri((onceki) => ({ ...onceki, sinavlar: onceki.sinavlar.filter((sinav) => sinav._id !== id) }));
        setBildirim(mesaj);
        setModal(null);
    }

    return <section className="sinavlar sinavlar-sayfa" dir="ltr" lang="tr" data-tema={tema} aria-labelledby="sinavlarim-baslik">
        <header className="sinav-sayfa-basligi">
            <div><h1 id="sinavlarim-baslik">Sınavlarım</h1><p>Sınavlarını planla, yaklaşan sınavlarını takip et.</p></div>
            <button type="button" className="sinav-dugme birincil" ref={yeniDugmesi} disabled={!hazir || !dersVar}
                onClick={(event) => modalAc({ tur: "yeni", tetikleyici: event.currentTarget })}>
                <PlusIcon aria-hidden="true" /> Yeni Sınav Ekle
            </button>
        </header>
        <div role="status">{bildirim && <p className="sinav-basari"><CheckCircleIcon aria-hidden="true" />{bildirim}</p>}</div>

        {yukleme.durum === "yukleniyor" && <p className="sinav-panel sinav-bos" role="status">Sınavlar yükleniyor…</p>}
        {yukleme.durum === "hata" && <div className="sinav-panel sinav-bos">
            <p role="alert">{yukleme.mesaj || "Sınavlar yüklenemedi."}</p>
            <button type="button" className="sinav-dugme ikincil" onClick={() => setYukleme({ durum: "yukleniyor", deneme: yukleme.deneme + 1 })}>Tekrar Dene</button>
        </div>}
        {hazir && <>
            <Istatistikler toplam={veri.sinavlar.length} yaklasan={gorunum.yaklasan.length} buHafta={gorunum.buHafta} gecmis={gorunum.gecmis.length} />
            <EnYakinSinav sinav={gorunum.enYakin} ders={dersler.get(gorunum.enYakin?.dersId)} bugun={bugun} />

            <div className="sinav-iki-sutun">
                <section className="sinav-panel" aria-labelledby="sinav-listesi-baslik">
                    <h2 id="sinav-listesi-baslik">Sınav Listesi</h2>
                    <div className="sinav-filtreler">
                        <div className="sinav-ikonlu-alan">
                            <MagnifyingGlassIcon aria-hidden="true" />
                            <input type="search" aria-label="Sınav ara" placeholder="Sınav ara..." value={filtre.arama}
                                onChange={(event) => filtreDegistir("arama", event.target.value)} />
                        </div>
                        <div className="sinav-filtre-secimleri">
                            <select aria-label="Derse göre filtrele" value={filtre.dersId} onChange={(event) => filtreDegistir("dersId", event.target.value)}>
                                <option value="">Tüm dersler</option>
                                {veri.dersler.map((ders) => <option key={ders._id} value={ders._id}>{ders.dersAdi}</option>)}
                            </select>
                            <select aria-label="Sınav türüne göre filtrele" value={filtre.tur} onChange={(event) => filtreDegistir("tur", event.target.value)}>
                                <option value="">Tüm sınav türleri</option>
                                {Object.entries(sinavTurleri).map(([deger, ad]) => <option key={deger} value={deger}>{ad}</option>)}
                            </select>
                        </div>
                    </div>
                    <div className="sinav-sekmeler" role="group" aria-label="Sınav dönemi">
                        {[["yaklasan", "Yaklaşan"], ["gecmis", "Geçmiş"]].map(([deger, ad]) => <button key={deger} type="button"
                            aria-pressed={sekme === deger} aria-controls="sinav-liste" onClick={() => setSekme(deger)}>{ad} ({gorunum[deger].length})</button>)}
                    </div>
                    <div className="sinav-listesi" id="sinav-liste">
                        {liste.map((sinav) => <SinavKarti key={sinav._id} sinav={sinav} ders={dersler.get(sinav.dersId)} bugun={bugun} isDark={isDark} onIslem={modalAc} />)}
                        {!liste.length && <div className="sinav-bos">
                            <CalendarDaysIcon aria-hidden="true" />
                            {!veri.sinavlar.length ? <>
                                <h3>Henüz sınavın yok.</h3>
                                <p>{dersVar ? "Sınavlarını ekleyerek yaklaşan sınavlarını takip edebilir ve çalışma sürecini daha iyi planlayabilirsin." : "Sınav eklemek için önce bir ders oluştur ve ders hazırlığını tamamla."}</p>
                                {dersVar ? <button type="button" className="sinav-dugme birincil" onClick={(event) => modalAc({ tur: "yeni", tetikleyici: event.currentTarget })}>
                                    <PlusIcon aria-hidden="true" /> İlk Sınavını Ekle
                                </button> : <Link className="sinav-dugme birincil" to="/panel/dersler/yeni"><PlusIcon aria-hidden="true" /> Yeni Ders Oluştur</Link>}
                            </> : <p>{Object.values(filtre).some(Boolean) ? "Aramana ve filtrelerine uyan sınav bulunamadı." : sekme === "yaklasan" ? "Yaklaşan bir sınavın yok." : "Geçmiş bir sınavın yok."}</p>}
                        </div>}
                    </div>
                </section>
                <SinavTakvimi bugun={bugun} secili={takvimSecimi ?? bugun} onSec={setTakvimSecimi} sinavGunleri={sinavGunleri} dersler={dersler} />
            </div>
        </>}

        {hazir && dersVar && modal && (modal.tur === "sil" ? <SinavSilModal tema={tema} dersAdi={dersler.get(modal.sinav.dersId)?.dersAdi}
            onKapat={() => setModal(null)} onSil={sil} tetikleyici={modal.tetikleyici} yedekOdak={yeniDugmesi} /> :
            <SinavFormModal tema={tema} sinav={modal.sinav} dersler={veri.dersler} bugun={bugun} sinavGunleri={sinavGunleri}
                onKapat={() => setModal(null)} onKaydet={kaydet} tetikleyici={modal.tetikleyici} yedekOdak={yeniDugmesi} />)}
    </section>;
}
