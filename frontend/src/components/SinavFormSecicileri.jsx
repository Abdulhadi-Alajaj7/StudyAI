import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
    AcademicCapIcon, ArrowUturnLeftIcon, CalendarDaysIcon, CheckIcon, ChevronDownIcon,
    ChevronLeftIcon, ChevronRightIcon, ClockIcon, MagnifyingGlassIcon,
} from "@heroicons/react/24/outline";
import DersGorunumSimgesi from "./DersGorunumSimgesi";
import {
    aramaMetni, formTarihiniOku, formTarihiniYaz, haftaGunleri, hatirlatmaGunleri, sinavTarihiniYaz,
    takvimAyiKaydir, takvimGunuKaydir, takvimHucreleri,
} from "../utils/sinavYardimcilari.mjs";

function useAcilirAlan(acik, setAcik) {
    const alan = useRef(null);
    const dugme = useRef(null);

    useEffect(() => {
        if (!acik) return;
        function disariyaTikla(event) {
            if (!alan.current?.contains(event.target)) setAcik(false);
        }
        document.addEventListener("pointerdown", disariyaTikla);
        return () => document.removeEventListener("pointerdown", disariyaTikla);
    }, [acik, setAcik]);

    function kapat() {
        setAcik(false);
        dugme.current?.focus({ preventScroll: true });
    }

    return { dugme, kapat, kapsayici: {
        ref: alan,
        onBlur(event) {
            if (acik && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setAcik(false);
        },
        onKeyDown(event) {
            if (!acik || event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            kapat();
        },
    } };
}

function odagiPaneldeGoster(panel) {
    const odak = document.activeElement;
    if (!panel.contains(odak)) return;
    const kutu = panel.getBoundingClientRect();
    const hedef = odak.getBoundingClientRect();
    if (hedef.top < kutu.top) panel.scrollTop += hedef.top - kutu.top;
    if (hedef.bottom > kutu.bottom) panel.scrollTop += hedef.bottom - kutu.bottom;
}

function useSabitPanel(acik, alan, panelRef) {
    useLayoutEffect(() => {
        if (!acik) return;
        const baglanti = alan.current;
        const panel = panelRef.current;
        const modal = baglanti.closest("dialog");
        const ekran = window.visualViewport;
        const bosluk = 8;

        function konumlandir() {
            const modalKutusu = modal.getBoundingClientRect();
            const baglantiKutusu = baglanti.getBoundingClientRect();
            const sol = Math.max(modalKutusu.left, ekran?.offsetLeft ?? 0) + bosluk;
            const sag = Math.min(modalKutusu.right, ekran ? ekran.offsetLeft + ekran.width : window.innerWidth) - bosluk;
            const ust = Math.max(modalKutusu.top, ekran?.offsetTop ?? 0) + bosluk;
            const alt = Math.min(modalKutusu.bottom, ekran ? ekran.offsetTop + ekran.height : window.innerHeight) - bosluk;
            const genislik = Math.min(baglantiKutusu.width, Math.max(0, sag - sol));
            panel.style.width = `${genislik}px`;
            panel.style.maxHeight = `${Math.max(0, alt - ust)}px`;
            const yukseklik = panel.getBoundingClientRect().height;
            const asagi = baglantiKutusu.bottom + bosluk;
            const yukari = baglantiKutusu.top - bosluk - yukseklik;
            const tercih = asagi + yukseklik <= alt || yukari < ust ? asagi : yukari;
            panel.style.top = `${Math.max(ust, Math.min(tercih, alt - yukseklik))}px`;
            panel.style.left = `${Math.max(sol, Math.min(baglantiKutusu.left, sag - genislik))}px`;
        }

        konumlandir();
        odagiPaneldeGoster(panel);
        const olcum = new ResizeObserver(konumlandir);
        olcum.observe(modal);
        olcum.observe(baglanti);
        olcum.observe(panel);
        modal.querySelector(".sinav-modal-govde")?.addEventListener("scroll", konumlandir);
        ekran?.addEventListener("resize", konumlandir);
        ekran?.addEventListener("scroll", konumlandir);
        window.addEventListener("resize", konumlandir);
        return () => {
            olcum.disconnect();
            modal.querySelector(".sinav-modal-govde")?.removeEventListener("scroll", konumlandir);
            ekran?.removeEventListener("resize", konumlandir);
            ekran?.removeEventListener("scroll", konumlandir);
            window.removeEventListener("resize", konumlandir);
        };
    }, [acik, alan, panelRef]);
}

export function SinavDersSecici({ dersler, deger, onSec, isDark, alanDurumu }) {
    const [acik, setAcik] = useState(false);
    const { dugme, kapat, kapsayici } = useAcilirAlan(acik, setAcik);
    const [arama, setArama] = useState("");
    const [aktifId, setAktifId] = useState(null);
    const aramaAlani = useRef(null);
    const secili = dersler.find(ders => ders._id === deger);
    const sorgu = aramaMetni(arama.trim());
    const sonuclar = dersler.filter(ders => aramaMetni(ders.dersAdi).includes(sorgu));
    const aktif = sonuclar.find(ders => ders._id === aktifId);
    const secenekId = (id) => `sinav-ders-secenek-${id}`;

    useLayoutEffect(() => {
        if (acik) aramaAlani.current?.focus();
    }, [acik]);
    useEffect(() => {
        if (acik && aktifId) document.getElementById(secenekId(aktifId))?.scrollIntoView({ block: "nearest" });
    }, [acik, aktifId]);

    function ac() {
        setArama("");
        setAktifId(deger || null);
        setAcik(true);
    }

    function sec(id) {
        onSec(id);
        kapat();
    }

    function gezin(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            if (aktif ?? sonuclar[0]) sec((aktif ?? sonuclar[0])._id);
        } else if (["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            if (!sonuclar.length) return;
            const indeks = sonuclar.indexOf(aktif);
            const sonraki = event.key === "ArrowDown" ? Math.min(indeks + 1, sonuclar.length - 1) :
                indeks < 0 ? sonuclar.length - 1 : Math.max(0, indeks - 1);
            setAktifId(sonuclar[sonraki]._id);
        }
    }

    return <div {...kapsayici}>
        <button ref={dugme} id="sinav-ders" name="dersId" type="button" className="sinav-ders-tetikleyici" data-ilk-odak
            aria-labelledby="sinav-ders-etiket sinav-ders-deger" aria-haspopup="listbox" aria-expanded={acik}
            aria-controls={acik ? "sinav-ders-listesi" : undefined} {...alanDurumu}
            onClick={acik ? kapat : ac} onKeyDown={(event) => {
                if (!acik && ["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); ac(); }
            }}>
            {secili ? <DersGorunumSimgesi renk={secili.renk} simge={secili.simge} isDark={isDark} className="sinav-ders-secim-simge" iconClassName="size-5" /> :
                <AcademicCapIcon aria-hidden="true" className="size-5" />}
            <span id="sinav-ders-deger" title={secili?.dersAdi}>{secili?.dersAdi ?? "Ders seç"}</span>
            <ChevronDownIcon aria-hidden="true" className="size-4" />
        </button>
        {acik && <div className="sinav-secici-panel">
            <div className="sinav-ikonlu-alan">
                <MagnifyingGlassIcon aria-hidden="true" />
                <input ref={aramaAlani} type="search" role="combobox" autoComplete="off" aria-label="Ders ara"
                    aria-expanded="true" aria-controls="sinav-ders-listesi" aria-activedescendant={aktif ? secenekId(aktif._id) : undefined}
                    placeholder="Ders ara..." value={arama} onChange={(event) => { setArama(event.target.value); setAktifId(null); }} onKeyDown={gezin} />
            </div>
            <ul id="sinav-ders-listesi" role="listbox" aria-labelledby="sinav-ders-etiket" className="sinav-ders-secenekleri">
                {sonuclar.map(ders => <li key={ders._id} id={secenekId(ders._id)} role="option" aria-selected={ders._id === deger}
                    data-aktif={ders === aktif} title={ders.dersAdi} onMouseDown={event => event.preventDefault()} onClick={() => sec(ders._id)}>
                    <DersGorunumSimgesi renk={ders.renk} simge={ders.simge} isDark={isDark} className="sinav-ders-secim-simge" iconClassName="size-5" />
                    <span>{ders.dersAdi}</span>
                    {ders._id === deger && <CheckIcon aria-hidden="true" className="size-5" />}
                </li>)}
            </ul>
            {!sonuclar.length && <p className="sinav-ders-sonucsuz" role="status">Aramana uygun ders bulunamadı.</p>}
        </div>}
    </div>;
}

const ayAdlari = Array.from({ length: 12 }, (_, i) =>
    new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", month: "long" }).format(Date.UTC(2024, i)));
const gunTuslari = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function TarihTakvimi({ secili, bugun, sinavGunleri, onSec, panel }) {
    const [odak, setOdak] = useState(secili || bugun);
    const [yilTaslagi, setYilTaslagi] = useState(null);
    const odaklanacakGun = useRef(null);
    const gunOdakla = useRef(true);
    const [yil, ay] = odak.split("-");

    useLayoutEffect(() => {
        if (!gunOdakla.current) return;
        gunOdakla.current = false;
        odaklanacakGun.current?.focus({ preventScroll: true });
        odagiPaneldeGoster(panel.current);
    }, [odak, panel]);

    function yilDegistir() {
        if (yilTaslagi === null) return;
        if (/^[1-9]\d{3}$/.test(yilTaslagi)) setOdak(`${yilTaslagi}-${ay}-01`);
        setYilTaslagi(null);
    }

    function gezin(event) {
        const fark = gunTuslari[event.key];
        if (!fark && !["PageUp", "PageDown"].includes(event.key)) return;
        event.preventDefault();
        const sonraki = fark ? takvimGunuKaydir(odak, fark) : takvimAyiKaydir(odak, event.key === "PageUp" ? -1 : 1);
        if (sonraki !== odak) {
            gunOdakla.current = true;
            setOdak(sonraki);
        }
    }

    return <div ref={panel} id="sinav-tarih-takvim" role="dialog" aria-label="Sınav tarihi takvimi" className="sinav-secici-panel sinav-sabit-panel sinav-tarih-takvim">
        <div className="sinav-tarih-navigasyon">
            <button type="button" className="sinav-ikon-dugme" aria-label="Önceki ay"
                disabled={yil === "1000" && ay === "01"} onClick={() => setOdak(takvimAyiKaydir(odak, -1))}><ChevronLeftIcon aria-hidden="true" /></button>
            <select aria-label="Ay" value={ay} onChange={(event) => setOdak(`${yil}-${event.target.value}-01`)}>
                {ayAdlari.map((ad, i) => <option key={ad} value={String(i + 1).padStart(2, "0")}>{ad}</option>)}
            </select>
            <input aria-label="Yıl" inputMode="numeric" maxLength={4} value={yilTaslagi ?? yil}
                onChange={event => setYilTaslagi(event.target.value)} onBlur={yilDegistir}
                onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); yilDegistir(); } }} />
            <button type="button" className="sinav-ikon-dugme" aria-label="Sonraki ay"
                disabled={yil === "9999" && ay === "12"} onClick={() => setOdak(takvimAyiKaydir(odak, 1))}><ChevronRightIcon aria-hidden="true" /></button>
        </div>
        <div className="sinav-takvim-grid">
            {haftaGunleri.map(([kisa, gun]) => <abbr key={gun} title={gun}>{kisa}</abbr>)}
            {takvimHucreleri(odak).map((tarih, indeks) => {
                if (!tarih) return <span key={`bos-${indeks}`} aria-hidden="true" />;
                const sinavAdedi = sinavGunleri.get(tarih)?.length ?? 0;
                return <button key={tarih} type="button" ref={tarih === odak ? odaklanacakGun : undefined}
                    tabIndex={tarih === odak ? 0 : -1} data-tarih={tarih} aria-label={`${sinavTarihiniYaz(tarih)}${sinavAdedi ? `, ${sinavAdedi} sınav` : ""}`}
                    aria-current={tarih === bugun ? "date" : undefined} aria-pressed={tarih === secili}
                    className={`sinav-takvim-gun${sinavAdedi ? " sinavli" : ""}`} onKeyDown={gezin} onClick={() => onSec(tarih)}>
                    {Number(tarih.slice(-2))}
                    {sinavAdedi > 0 && <span className="sinav-takvim-nokta" aria-hidden="true" />}
                </button>;
            })}
        </div>
        <div className="sinav-tarih-kisayollar">
            <button type="button" onClick={() => onSec(bugun)}><CalendarDaysIcon aria-hidden="true" />Bugün</button>
            <button type="button" onClick={() => onSec("")}><ArrowUturnLeftIcon aria-hidden="true" />Temizle</button>
        </div>
    </div>;
}

export function SinavTarihSecici({ deger, bugun, sinavGunleri, onDegistir, alanDurumu }) {
    const [acik, setAcik] = useState(false);
    const { dugme, kapat, kapsayici } = useAcilirAlan(acik, setAcik);
    const panel = useRef(null);
    useSabitPanel(acik, kapsayici.ref, panel);
    return <div {...kapsayici}>
        <div className="sinav-tarih-alani sinav-ikonlu-alan">
            <CalendarDaysIcon aria-hidden="true" />
            <input id="sinav-tarih" name="tarih" placeholder="GG.AA.YYYY" maxLength={10} required
                value={deger} onChange={(event) => onDegistir(event.target.value)} {...alanDurumu} />
            <button ref={dugme} type="button" className="sinav-ikon-dugme" aria-label="Takvimden tarih seç" aria-haspopup="dialog"
                aria-expanded={acik} aria-controls={acik ? "sinav-tarih-takvim" : undefined} onClick={acik ? kapat : () => setAcik(true)}>
                <CalendarDaysIcon aria-hidden="true" />
            </button>
        </div>
        {acik && <TarihTakvimi panel={panel} secili={formTarihiniOku(deger)} bugun={bugun} sinavGunleri={sinavGunleri} onSec={(tarih) => {
            onDegistir(formTarihiniYaz(tarih));
            kapat();
        }} />}
    </div>;
}

export function SinavHatirlatmaSecici({ deger, onSec, alanDurumu, disabled }) {
    const [acik, setAcik] = useState(false);
    const [aktif, setAktif] = useState(0);
    const gorunur = acik && !disabled;
    const { dugme, kapat, kapsayici } = useAcilirAlan(gorunur, setAcik);
    const panel = useRef(null);
    const aktifSecenek = useRef(null);
    const secili = hatirlatmaGunleri.findIndex(([gun]) => gun === deger);
    useSabitPanel(gorunur, kapsayici.ref, panel);

    useLayoutEffect(() => {
        if (!gorunur) return;
        aktifSecenek.current?.focus({ preventScroll: true });
        odagiPaneldeGoster(panel.current);
    }, [aktif, gorunur]);

    function ac() {
        setAktif(Math.max(0, secili));
        setAcik(true);
    }

    function sec(gun) {
        onSec(gun);
        kapat();
    }

    function gezin(event) {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            sec(hatirlatmaGunleri[aktif][0]);
            return;
        }
        const son = hatirlatmaGunleri.length - 1;
        const hedefler = { ArrowDown: Math.min(aktif + 1, son), ArrowUp: Math.max(aktif - 1, 0), Home: 0, End: son };
        if (Object.hasOwn(hedefler, event.key)) {
            event.preventDefault();
            setAktif(hedefler[event.key]);
        }
    }

    return <div {...kapsayici}>
        <button ref={dugme} id="sinav-hatirlatma-gunu" type="button" name="hatirlaticiGun" value={deger} className="sinav-hatirlatma-secim"
            aria-label={`Hatırlatma zamanı, ${hatirlatmaGunleri[secili]?.[1] ?? "Zaman seç"}`}
            aria-haspopup="listbox" aria-expanded={gorunur} aria-controls={gorunur ? "sinav-hatirlatma-secenekleri" : undefined}
            disabled={disabled} {...alanDurumu} onClick={gorunur ? kapat : ac} onKeyDown={(event) => {
                if (!gorunur && ["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); ac(); }
            }}>
            <ClockIcon aria-hidden="true" />
            <span>{hatirlatmaGunleri[secili]?.[1] ?? "Zaman seç"}</span>
            <ChevronDownIcon aria-hidden="true" />
        </button>
        {gorunur && <div ref={panel} id="sinav-hatirlatma-secenekleri" role="listbox" aria-label="Hatırlatma zamanı"
            className="sinav-secici-panel sinav-sabit-panel sinav-hatirlatma-secenekleri" onKeyDown={gezin}>
            {hatirlatmaGunleri.map(([gun, etiket], indeks) => (
                <button key={gun} type="button" role="option" ref={aktif === indeks ? aktifSecenek : undefined}
                    tabIndex={aktif === indeks ? 0 : -1} aria-selected={gun === deger} onClick={() => sec(gun)}>
                    {etiket}
                    {gun === deger && <CheckIcon aria-hidden="true" />}
                </button>
            ))}
        </div>}
    </div>;
}
