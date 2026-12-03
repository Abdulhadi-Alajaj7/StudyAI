import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    AcademicCapIcon, ArrowRightIcon, CalendarDaysIcon, ClipboardDocumentListIcon, DocumentTextIcon,
    MagnifyingGlassIcon, ShareIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import { globalAramaYap } from "../services/globalAramaApi.mjs";
import { aramaKategorileri, aramaSonucAciklamasi, aramaSonucYolu } from "../utils/globalAramaYardimcilari.mjs";
import "./GlobalArama.css";

const simgeler = {
    dersler: AcademicCapIcon, konular: ShareIcon, testler: ClipboardDocumentListIcon,
    ozetler: DocumentTextIcon, sinavlar: CalendarDaysIcon,
};
const kategoriler = Object.entries(aramaKategorileri);

export default function GlobalArama({ ref, isDark, kullaniciId, onAc, mobilMenuAcik }) {
    const [acik, setAcik] = useState(false);
    const [metin, setMetin] = useState("");
    const [kategori, setKategori] = useState("tumu");
    const [secili, setSecili] = useState(-1);
    const [yanit, setYanit] = useState(null);
    const [deneme, setDeneme] = useState(0);
    const alan = useRef(null);
    const girdi = useRef(null);
    const mobilDugme = useRef(null);
    const istekRef = useRef(null);
    const kimlik = useId();
    const navigate = useNavigate();
    const sorgu = metin.trim();
    const sorguGecerli = [...sorgu].length >= 2;
    const secenekler = kategoriler
        .filter(([tur]) => kategori === "tumu" || kategori === tur)
        .flatMap(([tur]) => (yanit?.sonuclar?.[tur] ?? []).flatMap(kayit => {
            const yol = aramaSonucYolu(tur, kayit);
            return yol ? [{ ...kayit, yol, tur }] : [];
        })).map((kayit, indeks) => ({ ...kayit, indeks }));
    const etkin = secenekler[secili];

    const kapat = useCallback(() => {
        istekRef.current?.abort();
        setAcik(false);
        setYanit(null);
        setKategori("tumu");
        setSecili(-1);
    }, []);

    useImperativeHandle(ref, () => ({ kapat }), [kapat]);

    const ac = useCallback(() => {
        if (!kullaniciId || mobilMenuAcik) return;
        onAc();
        setAcik(true);
    }, [kullaniciId, mobilMenuAcik, onAc]);

    useEffect(() => {
        function kisayol(event) {
            if (event.defaultPrevented || event.repeat || event.isComposing ||
                !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "k" ||
                !kullaniciId || mobilMenuAcik || document.querySelector("dialog[open]")) return;
            event.preventDefault();
            ac();
            if (acik) girdi.current?.focus({ preventScroll: true });
        }
        window.addEventListener("keydown", kisayol);
        return () => window.removeEventListener("keydown", kisayol);
    }, [ac, acik, kullaniciId, mobilMenuAcik]);

    useEffect(() => {
        if (!acik) return undefined;
        girdi.current?.focus({ preventScroll: true });
        const disariTiklandi = event => {
            if (!alan.current?.contains(event.target)) kapat();
        };
        const escape = event => {
            if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
            event.preventDefault();
            if (mobilDugme.current?.getClientRects().length) mobilDugme.current.focus();
            else girdi.current?.focus({ preventScroll: true });
            kapat();
        };
        document.addEventListener("pointerdown", disariTiklandi);
        document.addEventListener("keydown", escape);
        document.addEventListener("visibilitychange", kapat);
        return () => {
            document.removeEventListener("pointerdown", disariTiklandi);
            document.removeEventListener("keydown", escape);
            document.removeEventListener("visibilitychange", kapat);
        };
    }, [acik, kapat]);

    useEffect(() => {
        if (!acik || !sorguGecerli || !kullaniciId) return undefined;
        const controller = new AbortController();
        istekRef.current = controller;
        const zamanlayici = setTimeout(async () => {
            if (controller.signal.aborted) return;
            try {
                const veri = await globalAramaYap(sorgu, controller.signal);
                if (controller.signal.aborted) return;
                if (veri.kullaniciId !== kullaniciId) {
                    setMetin("");
                    kapat();
                    return;
                }
                setYanit(veri);
            } catch {
                if (!controller.signal.aborted) setYanit({ hata: true });
            }
        }, 350);
        return () => {
            clearTimeout(zamanlayici);
            controller.abort();
            if (istekRef.current === controller) istekRef.current = null;
        };
    }, [acik, deneme, kapat, kullaniciId, sorgu, sorguGecerli]);

    useEffect(() => {
        if (secili >= 0) document.getElementById(`${kimlik}-sonuc-${secili}`)?.scrollIntoView({ block: "nearest" });
    }, [kimlik, secili]);

    function metniAyarla(deger) {
        const yeni = deger.trim();
        if (yeni !== sorgu) {
            istekRef.current?.abort();
            setYanit(null);
            setSecili(-1);
        }
        setMetin(deger);
    }

    function klavye(event) {
        if (event.isComposing || event.nativeEvent.isComposing) return;
        if (!acik && event.key === "Enter") {
            event.preventDefault();
            ac();
            return;
        }
        if (!acik || !secenekler.length) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const fark = event.key === "ArrowDown" ? 1 : -1;
            setSecili(onceki => onceki < 0
                ? (fark === 1 ? 0 : secenekler.length - 1)
                : (onceki + fark + secenekler.length) % secenekler.length);
        } else if (event.key === "Enter" && etkin) {
            event.preventDefault();
            kapat();
            navigate(etkin.yol);
        }
    }

    const yukleniyor = sorguGecerli && !yanit;
    return <div ref={alan} className="global-arama" data-tema={isDark ? "koyu" : "acik"} data-acik={acik} lang="tr" dir="ltr">
        <button type="button" ref={mobilDugme} className="arama-mobil-dugme" aria-label="Global aramayı aç"
            aria-haspopup="dialog" aria-expanded={acik} aria-controls={acik ? `${kimlik}-panel` : undefined}
            disabled={!kullaniciId} onClick={acik ? kapat : ac}>
            <MagnifyingGlassIcon aria-hidden="true" />
        </button>
        <div className="arama-cubugu">
            <MagnifyingGlassIcon aria-hidden="true" />
            <input ref={girdi} type="text" role="combobox" aria-label="Global arama" aria-autocomplete="list"
                aria-expanded={acik} aria-controls={acik ? `${kimlik}-liste` : undefined}
                aria-activedescendant={acik && etkin ? `${kimlik}-sonuc-${secili}` : undefined}
                autoComplete="off" maxLength={100} disabled={!kullaniciId}
                placeholder="Ders, konu veya test ara..." value={metin} onClick={ac} onKeyDown={klavye}
                onChange={event => { metniAyarla(event.target.value); if (!acik) ac(); }} />
            {metin && <button type="button" className="arama-temizle" aria-label="Aramayı temizle" onClick={() => {
                metniAyarla("");
                setYanit(null);
                setSecili(-1);
                girdi.current?.focus({ preventScroll: true });
            }}><XMarkIcon aria-hidden="true" /></button>}
            <kbd className="arama-kisayol">Ctrl + K</kbd>
            <button type="button" className="arama-mobil-kapat" aria-label="Aramayı kapat" onClick={() => {
                kapat();
                mobilDugme.current?.focus({ preventScroll: true });
            }}><XMarkIcon aria-hidden="true" /></button>
        </div>
        {acik && <section className="arama-paneli" id={`${kimlik}-panel`} role="dialog" aria-labelledby={`${kimlik}-baslik`}>
            <header className="arama-panel-baslik">
                <MagnifyingGlassIcon aria-hidden="true" />
                <h2 id={`${kimlik}-baslik`}>Arama Sonuçları</h2>
                {yanit?.sonuclar && <span aria-live="polite">{secenekler.length} sonuç</span>}
            </header>
            <div className="arama-kategoriler" role="group" aria-label="Sonuç kategorileri">
                {[["tumu", "Tümü"], ...kategoriler].map(([tur, ad]) => <button key={tur} type="button"
                    aria-pressed={kategori === tur} onClick={() => { setKategori(tur); setSecili(-1); }}>{ad}</button>)}
            </div>
            {!sorgu && <p className="arama-durum" role="status">Derslerini, konularını ve diğer çalışma içeriklerini ara.</p>}
            {sorgu && !sorguGecerli && <p className="arama-durum" role="status">Aramak için en az 2 karakter gir.</p>}
            {yukleniyor && <div className="arama-durum" role="status"><span className="arama-yukleniyor" aria-hidden="true" />Aranıyor…</div>}
            {yanit?.hata && <div className="arama-durum">
                <p role="alert">Arama sırasında bir hata oluştu.</p>
                <button type="button" className="arama-tekrar" onClick={() => {
                    setYanit(null);
                    setDeneme(sayi => sayi + 1);
                    girdi.current?.focus();
                }}>Tekrar Dene</button>
            </div>}
            {yanit?.sonuclar && !secenekler.length && <div className="arama-durum" role="status">
                <strong>Aramana uygun sonuç bulunamadı.</strong>
                <p>Farklı bir kelime veya ders adıyla tekrar aramayı dene.</p>
            </div>}
            <div id={`${kimlik}-liste`} className="arama-liste" role="listbox" aria-label="Arama sonuçları"
                aria-busy={yukleniyor} hidden={!secenekler.length}>
                {kategoriler.map(([tur, ad]) => {
                    const satirlar = secenekler.filter(kayit => kayit.tur === tur);
                    if (!satirlar.length) return null;
                    const Simge = simgeler[tur];
                    const baslikId = `${kimlik}-${tur}`;
                    return <div key={tur} className="arama-grubu" role="group" aria-labelledby={baslikId} data-tur={tur}>
                        <div className="arama-grup-baslik" id={baslikId}><Simge aria-hidden="true" />{ad} ({satirlar.length})</div>
                        {satirlar.map(kayit => <Link key={JSON.stringify([kayit.dersId, kayit.id])} to={kayit.yol}
                            className="arama-sonuc" id={`${kimlik}-sonuc-${kayit.indeks}`} tabIndex={-1} role="option"
                            aria-selected={secili === kayit.indeks} onClick={kapat}>
                            <span className="arama-sonuc-simge"><Simge aria-hidden="true" /></span>
                            <span className="arama-sonuc-metin">
                                <strong>{kayit.baslik}</strong>
                                <span>{aramaSonucAciklamasi(tur, kayit)}</span>
                            </span>
                            <ArrowRightIcon className="arama-sonuc-ok" aria-hidden="true" />
                        </Link>)}
                    </div>;
                })}
            </div>
            <footer className="arama-klavye-ipuclari">
                <span><kbd>↑ ↓</kbd> Gezin</span><span><kbd>Enter</kbd> Aç</span><span><kbd>Esc</kbd> Kapat</span>
            </footer>
        </section>}
    </div>;
}
