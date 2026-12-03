import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    BellIcon, CalendarDaysIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, ClipboardDocumentListIcon,
    EnvelopeIcon, EnvelopeOpenIcon, FunnelIcon, RectangleStackIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import useBildirimler from "../hooks/useBildirimler.js";
import { bildirimHedefi } from "../utils/bildirimYardimcilari.mjs";
import { sinavTarihiniYaz } from "../utils/sinavYardimcilari.mjs";
import "./Bildirimler.css";

const turler = {
    sinav: { filtre: "Sınavlar", ikon: CalendarDaysIcon, islem: "Sınavı Gör" },
    kart_tekrari: { filtre: "Kart Tekrarları", ikon: RectangleStackIcon, islem: "Tekrara Başla" },
    calisma_plani: { filtre: "Çalışma Planları", ikon: ClipboardDocumentListIcon, islem: "Çalışmaya Devam Et" },
};
const sekmeler = ["tumu", "okunmamis"];

function BildirimKarti({ kayit, mesgul, onIslem }) {
    const { ikon: Ikon, islem } = turler[kayit.tur];
    const DurumIkonu = kayit.okundu ? EnvelopeIcon : EnvelopeOpenIcon;
    const hedef = bildirimHedefi(kayit);
    const durumEtiketi = kayit.okundu ? "Okunmadı işaretle" : "Okundu işaretle";
    return <li className="bildirim-karti" data-tur={kayit.tur} data-okundu={kayit.okundu}>
        <span className="bildirim-karti-simge"><Ikon aria-hidden="true" /></span>
        <div className="bildirim-karti-icerik">
            <h3>{kayit.baslik}<span className="sr-only"> · {kayit.okundu ? "Okundu" : "Okunmadı"}</span></h3>
            <p className="bildirim-ders">{kayit.dersAdi}</p>
            <p>{kayit.mesaj}</p>
            <time dateTime={kayit.tarih}><CalendarDaysIcon aria-hidden="true" />{sinavTarihiniYaz(kayit.tarih)}</time>
        </div>
        <div className="bildirim-karti-islemler">
            <span className="bildirim-okunmamis-nokta" aria-hidden="true" />
            {hedef && <button type="button" className="bildirim-ikon-dugme bildirim-hedef"
                aria-label={`${islem} · ${kayit.dersAdi}`} title={islem} aria-disabled={mesgul}
                onClick={() => onIslem({ id: kayit._id, okundu: true, hedef })}>
                <ChevronRightIcon aria-hidden="true" />
            </button>}
            <button type="button" className="bildirim-ikon-dugme"
                aria-label={`${durumEtiketi} · ${kayit.dersAdi}`} title={durumEtiketi} aria-disabled={mesgul}
                onClick={() => onIslem({ id: kayit._id, okundu: !kayit.okundu })}>
                <DurumIkonu aria-hidden="true" />
            </button>
        </div>
    </li>;
}

export default function Bildirimler({ kullaniciId, isDark, acik, setAcik }) {
    const [sekme, setSekme] = useState("tumu");
    const [filtre, setFiltre] = useState("");
    const [basarisizIslem, setBasarisizIslem] = useState(null);
    const { veri, yukleniyor, yuklemeHatasi, kaydediliyor, yenile, okunmayiDegistir } = useBildirimler(kullaniciId);
    const navigate = useNavigate();
    const kimlik = useId();
    const zincir = useRef(null);
    const zil = useRef(null);
    const kapatma = useRef(null);
    const panel = useRef(null);
    const islemKilidi = useRef(false);
    const sayi = veri?.okunmamisSayisi ?? 0;
    const kayitlar = veri?.bildirimler ?? [];
    const liste = kayitlar.filter(kayit => (sekme === "tumu" || !kayit.okundu) && (!filtre || filtre === kayit.tur));
    // Profil ve kenar menüleri paneli dışarıdan da kapatabilir.
    const gorunur = acik && Boolean(kullaniciId);

    useEffect(() => {
        if (!gorunur) return undefined;
        kapatma.current?.focus({ preventScroll: true });
        function escape(event) {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            event.preventDefault();
            setAcik(false);
            zil.current?.focus({ preventScroll: true });
        }
        function disariyaTiklandi(event) {
            if (zincir.current?.contains(event.target)) return;
            setAcik(false);
            if (!event.target.closest?.("a[href], button, input, select, textarea, [tabindex]")) {
                zil.current?.focus({ preventScroll: true });
            }
        }
        document.addEventListener("keydown", escape);
        document.addEventListener("pointerdown", disariyaTiklandi);
        return () => {
            document.removeEventListener("keydown", escape);
            document.removeEventListener("pointerdown", disariyaTiklandi);
        };
    }, [gorunur, setAcik]);

    function kapat() {
        setAcik(false);
        zil.current?.focus({ preventScroll: true });
    }

    async function islemYap(islem) {
        if (islemKilidi.current) return;
        islemKilidi.current = true;
        setBasarisizIslem(null);
        const odak = document.activeElement;
        try {
            if (!await okunmayiDegistir(islem.id, islem.okundu)) {
                setBasarisizIslem(islem);
                return;
            }
            if (islem.hedef) {
                kapat();
                navigate(islem.hedef);
            } else if (sekme === "okunmamis" && islem.okundu && panel.current?.contains(odak)) {
                document.getElementById(`${kimlik}-${sekme}`)?.focus({ preventScroll: true });
            }
        } finally {
            islemKilidi.current = false;
        }
    }

    function sekmeTusu(event) {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const hedef = event.key === "Home" || (event.key !== "End" && sekme === "okunmamis") ? "tumu" : "okunmamis";
        setSekme(hedef);
        document.getElementById(`${kimlik}-${hedef}`)?.focus();
    }

    let bosBaslik = "Şu anda bildirimin yok.";
    if (kayitlar.length && sekme === "okunmamis" && !sayi) bosBaslik = "Okunmamış bildirimin yok.";
    else if (filtre) bosBaslik = "Bu bildirim türünde gösterilecek kayıt yok.";

    return <div className="bildirim-zinciri" ref={zincir} data-tema={isDark ? "koyu" : "acik"} lang="tr" dir="ltr">
        <button type="button" ref={zil} className="bildirim-zil" aria-haspopup="dialog" aria-controls={gorunur ? kimlik : undefined}
            aria-expanded={gorunur} aria-label={sayi ? `Bildirimler · ${sayi} okunmamış` : "Bildirimler"}
            aria-disabled={!kullaniciId} onClick={() => {
                if (!kullaniciId) return;
                if (gorunur) kapat();
                else {
                    setAcik(true);
                    yenile();
                }
            }}>
            <BellIcon aria-hidden="true" />
            {sayi > 0 && <span className="bildirim-rozet" aria-hidden="true">{sayi > 99 ? "99+" : sayi}</span>}
        </button>
        {gorunur && <section className="bildirim-paneli" id={kimlik} ref={panel} role="dialog" aria-labelledby={`${kimlik}-baslik`}>
            <div className="bildirim-baslik">
                <BellIcon aria-hidden="true" />
                <h2 id={`${kimlik}-baslik`}>Bildirimler</h2>
                <button type="button" className="bildirim-ikon-dugme" ref={kapatma} aria-label="Bildirimleri kapat" onClick={kapat}>
                    <XMarkIcon aria-hidden="true" />
                </button>
            </div>
            <div className="bildirim-ozet">
                <p aria-live="polite">{veri ? `${sayi} okunmamış bildirimin var.` : ""}</p>
                <button type="button" className="bildirim-metin-dugme" aria-disabled={!sayi || kaydediliyor}
                    onClick={() => { if (sayi && !kaydediliyor) islemYap({ okundu: true }); }}>
                    <CheckIcon aria-hidden="true" /> Tümünü okundu işaretle
                </button>
            </div>
            <div className="bildirim-sekmeler" role="tablist" aria-label="Okunma durumu" onKeyDown={sekmeTusu}>
                {sekmeler.map(deger => <button key={deger} id={`${kimlik}-${deger}`} type="button" role="tab"
                    aria-selected={sekme === deger} aria-controls={`${kimlik}-liste`} tabIndex={sekme === deger ? 0 : -1}
                    onClick={() => setSekme(deger)}>
                    {deger === "tumu" ? `Tümü (${kayitlar.length})` : `Okunmamış (${sayi})`}
                </button>)}
            </div>
            <div className="bildirim-filtre">
                <FunnelIcon aria-hidden="true" />
                <select aria-label="Bildirim türü" value={filtre} onChange={event => setFiltre(event.target.value)}>
                    <option value="">Tüm Bildirim Türleri</option>
                    {Object.entries(turler).map(([tur, { filtre }]) => <option key={tur} value={tur}>{filtre}</option>)}
                </select>
                <ChevronDownIcon aria-hidden="true" />
            </div>
            {(basarisizIslem || yuklemeHatasi) && <div className="bildirim-hata">
                <p role="alert">{basarisizIslem ? "Okunma durumu güncellenemedi." : "Bildirimler yüklenemedi."}</p>
                <button type="button" className="bildirim-metin-dugme" aria-disabled={kaydediliyor}
                    onClick={() => basarisizIslem ? islemYap(basarisizIslem) : yenile(true)}>Tekrar Dene</button>
            </div>}
            <div className="bildirim-liste" role="tabpanel" id={`${kimlik}-liste`} tabIndex={0}
                aria-labelledby={`${kimlik}-${sekme}`} aria-busy={yukleniyor}>
                {yukleniyor && !veri && <div className="bildirim-yukleniyor" role="status">
                    <span className="sr-only">Bildirimler yükleniyor…</span>
                    {[0, 1, 2].map(sira => <div className="bildirim-iskelet" key={sira} aria-hidden="true" />)}
                </div>}
                {liste.length > 0 && <ul>
                    {liste.map(kayit => <BildirimKarti key={kayit._id} kayit={kayit} mesgul={kaydediliyor} onIslem={islemYap} />)}
                </ul>}
                {veri && !liste.length && <div className="bildirim-bos">
                    <BellIcon aria-hidden="true" />
                    <p>{bosBaslik}</p>
                    {!kayitlar.length && !filtre && <span>Sınav ve çalışma hatırlatmaların burada görünecek.</span>}
                </div>}
            </div>
        </section>}
    </div>;
}
