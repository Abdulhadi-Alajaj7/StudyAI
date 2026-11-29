import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDownIcon, FunnelIcon, MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { aramaMetni } from "../utils/sinavYardimcilari.mjs";
import "./KartKonuFiltresi.css";

export default function KartKonuFiltresi({ secenekler, deger, onSec, isDark, disabled }) {
    const [acik, setAcik] = useState(false);
    const [arama, setArama] = useState("");
    const [aktif, setAktif] = useState(null);
    const dugme = useRef(null), panel = useRef(null), aramaAlani = useRef(null), aktifSatir = useRef(null);
    const secili = secenekler.find(({ id }) => id === deger);
    const sorgu = aramaMetni(arama.trim());
    const sonuclar = secenekler.filter(({ ad, ust }) => aramaMetni([ust, ad].filter(Boolean).join(" ")).includes(sorgu));
    const aktifIndex = sonuclar.findIndex(({ id }) => id === aktif);
    const gorunur = acik && !disabled;

    useLayoutEffect(() => {
        if (!gorunur) return;
        const pencere = window.visualViewport;
        function konumlandir() {
            const kutu = dugme.current.getBoundingClientRect();
            const sol = (pencere?.offsetLeft ?? 0) + 8;
            const ust = (pencere?.offsetTop ?? 0) + 8;
            const sag = sol + (pencere?.width ?? window.innerWidth) - 16;
            const alt = ust + (pencere?.height ?? window.innerHeight) - 16;
            const asagi = alt - kutu.bottom - 6;
            const yukari = kutu.top - ust - 6;
            const yukariAc = asagi < 230 && yukari > asagi;
            const genislik = Math.min(Math.max(kutu.width, 270), sag - sol);
            const kullanilabilir = yukariAc ? yukari : asagi;
            Object.assign(panel.current.style, {
                left: `${Math.max(sol, Math.min(kutu.right - genislik, sag - genislik))}px`,
                width: `${genislik}px`,
                maxHeight: `${Math.min(320, alt - ust, kullanilabilir >= 100 ? kullanilabilir : alt - ust)}px`,
            });
            const yukseklik = panel.current.getBoundingClientRect().height;
            const hedef = yukariAc ? kutu.top - yukseklik - 6 : kutu.bottom + 6;
            panel.current.style.top = `${Math.max(ust, Math.min(hedef, alt - yukseklik))}px`;
        }
        konumlandir();
        aramaAlani.current?.focus({ preventScroll: true });
        window.addEventListener("scroll", konumlandir, true);
        window.addEventListener("resize", konumlandir);
        pencere?.addEventListener("resize", konumlandir);
        pencere?.addEventListener("scroll", konumlandir);
        return () => {
            window.removeEventListener("scroll", konumlandir, true);
            window.removeEventListener("resize", konumlandir);
            pencere?.removeEventListener("resize", konumlandir);
            pencere?.removeEventListener("scroll", konumlandir);
        };
    }, [gorunur]);

    useEffect(() => {
        if (!gorunur) return;
        function disaTikla(event) {
            if (!panel.current?.contains(event.target) && !dugme.current?.contains(event.target)) setAcik(false);
        }
        document.addEventListener("pointerdown", disaTikla);
        return () => document.removeEventListener("pointerdown", disaTikla);
    }, [gorunur]);

    useEffect(() => {
        if (gorunur) aktifSatir.current?.scrollIntoView({ block: "nearest" });
    }, [gorunur, aktif]);

    function kapat(odakla) {
        setAcik(false);
        if (odakla) dugme.current?.focus({ preventScroll: true });
    }

    function ac() {
        setArama("");
        setAktif(deger);
        setAcik(true);
    }

    function sec(id) {
        onSec(id);
        kapat(true);
    }

    function gezin(event) {
        if (event.key === "Escape") {
            event.preventDefault();
            kapat(true);
        } else if (event.key === "Tab") {
            kapat(true);
        } else if (event.key === "Enter") {
            event.preventDefault();
            const secenek = sonuclar[aktifIndex] ?? sonuclar[0];
            if (secenek) sec(secenek.id);
        } else if (["ArrowUp", "ArrowDown"].includes(event.key) && sonuclar.length) {
            event.preventDefault();
            const i = event.key === "ArrowDown" ? Math.min(aktifIndex + 1, sonuclar.length - 1) :
                aktifIndex < 0 ? sonuclar.length - 1 : Math.max(0, aktifIndex - 1);
            setAktif(sonuclar[i].id);
        }
    }

    const tema = isDark ? "koyu" : "acik";
    return <>
        <button type="button" ref={dugme} className="kart-konu-tetikleyici" data-tema={tema} disabled={disabled}
            aria-label={`Konu Filtresi, ${secili?.ad ?? "Tüm Konular"}`} aria-haspopup="listbox" aria-expanded={gorunur}
            aria-controls={gorunur ? "kart-konu-listesi" : undefined} onClick={() => gorunur ? kapat(false) : ac()}
            onKeyDown={event => {
                if (event.key === "ArrowDown" && !gorunur) { event.preventDefault(); ac(); }
            }}>
            <FunnelIcon aria-hidden="true" /><span>{secili?.ad ?? "Tüm Konular"}</span><ChevronDownIcon aria-hidden="true" />
        </button>
        {gorunur && createPortal(<div className="kart-konu-panel" ref={panel} data-tema={tema} dir="ltr">
            <div className="kart-konu-arama">
                <MagnifyingGlassIcon aria-hidden="true" />
                <input ref={aramaAlani} type="search" role="combobox" placeholder="Konu ara..." aria-label="Konu ara" autoComplete="off"
                    aria-expanded="true" aria-controls="kart-konu-listesi" aria-activedescendant={aktifIndex >= 0 ? `kart-konu-secenek-${aktifIndex}` : undefined}
                    value={arama} onChange={event => { setArama(event.target.value); setAktif(null); }} onKeyDown={gezin}
                    onBlur={event => { if (event.relatedTarget && !panel.current?.contains(event.relatedTarget) && event.relatedTarget !== dugme.current) kapat(false); }} />
            </div>
            <ul id="kart-konu-listesi" role="listbox" aria-label="Konular">
                {sonuclar.map(({ id, ad, ust }, i) => <li key={id} role="option" id={`kart-konu-secenek-${i}`} aria-selected={id === deger}
                    data-aktif={i === aktifIndex} ref={i === aktifIndex ? aktifSatir : undefined} onMouseDown={event => event.preventDefault()}
                    onClick={() => sec(id)} title={ust ? `${ust} › ${ad}` : ad}>
                    <span>{ust && <small>{ust}</small>}{ad}</span>
                    {id === deger && <CheckIcon aria-hidden="true" />}
                </li>)}
            </ul>
            {!sonuclar.length && <p role="status">Aramana uygun konu bulunamadı.</p>}
        </div>, document.body)}
    </>;
}
