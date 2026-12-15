import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon, CheckIcon, DocumentTextIcon, InformationCircleIcon, RectangleStackIcon } from "@heroicons/react/24/outline";
import "./DersKonuHaritasi.css";

const hakimiyetEtiketleri = {
    zayif: "Zayıf",
    gelistirilmeli: "Geliştirilmeli",
    iyi: "İyi",
    yeterli_veri_yok: "Henüz Veri Yok"
};
const yuzdeBicimi = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 0 });

function KartSayisi({ sayi }) {
    return <span className="konu-kart-sayisi" aria-label={`${sayi} çalışma kartı`}>
        <RectangleStackIcon aria-hidden="true" />
        <span>{sayi} kart</span>
    </span>;
}

function HakimiyetDurumu({ analiz, ana = false }) {
    if (!analiz) return null;
    const yuzde = analiz.gosterimYuzdesi ?? analiz.yuzde ?? null;
    const durum = analiz.gosterimDurumu ?? analiz.durum;
    return <span className={`konu-hakimiyet ${ana ? "konu-ana-hakimiyet" : ""}`} data-durum={durum}>
        <span className="konu-hakimiyet-baslik">{ana ? "Ana Konu Hâkimiyeti" : "Konu Hâkimiyeti"}</span>
        <span className="konu-hakimiyet-satir">
            {yuzde !== null && <>
                <span className="konu-hakimiyet-cubuk" aria-hidden="true"><span style={{ width: `${yuzde}%` }} /></span>
                <span>{yuzdeBicimi.format(yuzde / 100)}</span>
            </>}
            <span className="konu-hakimiyet-seviye">{hakimiyetEtiketleri[durum]}</span>
            {analiz.onDegerlendirme && <span className="konu-hakimiyet-seviye">Ön Değerlendirme</span>}
        </span>
        {ana && analiz.degerlendirilen > 0 && <span className="konu-hakimiyet-kapsam">
            {analiz.toplam} alt konunun {analiz.degerlendirilen} tanesi değerlendirildi.
        </span>}
        {!ana && analiz.onDegerlendirme && <span className="konu-hakimiyet-bilgi"><InformationCircleIcon aria-hidden="true" />
            Hâkimiyet seviyeni daha iyi belirlemek için en az 5 soru çözmelisin.
        </span>}
    </span>;
}

function KonuDali({ ana, index, secili, onSec, kartSayilari, konuHakimiyeti, anaKonuHakimiyeti, konuHedefi, hedefRef }) {
    const [acik, setAcik] = useState(true);
    const id = useId();
    const altKonular = ana.altKonular || [];
    return <li className={`konu-dali konu-vurgu-${index % 4}`}>
        <div className={`konu-ana ${secili === ana.konuId ? "konu-secili" : ""}`}>
            <button type="button" className="konu-ana-sec" aria-pressed={secili === ana.konuId} onClick={() => onSec(ana.konuId)}
                ref={konuHedefi === ana.konuId ? hedefRef : undefined}>
                <span className="konu-sira" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <span className="konu-yazi"><span className="konu-ana-baslik">{ana.baslik}</span>{ana.aciklama && <span className="konu-aciklama">{ana.aciklama}</span>}
                    <HakimiyetDurumu analiz={anaKonuHakimiyeti?.get(ana.konuId)} ana />
                </span>

                {kartSayilari !== null && <KartSayisi sayi={kartSayilari[ana.konuId] || 0} />}
                {secili === ana.konuId && <CheckIcon className="konu-secim-simgesi" aria-hidden="true" />}
            </button>
            {!!altKonular.length && <button type="button" className="konu-dal-ac" aria-expanded={acik} aria-controls={id}
                aria-label={`${ana.baslik}: alt konuları ${acik ? "gizle" : "göster"}`} onClick={() => setAcik(v => !v)}>
                <ChevronDownIcon className={`h-4 w-4 transition-transform ${acik ? "" : "-rotate-90"}`} />
            </button>}
        </div>
        {!!altKonular.length && <ol id={id} hidden={!acik} className="konu-altlar">
            {altKonular.map((alt, i) => {
                const analiz = konuHakimiyeti?.get(alt.konuId);
                return <li key={alt.konuId || alt._id || i} className="konu-alt-dali">
                    <button type="button" className={`konu-alt ${secili === alt.konuId ? "konu-secili" : ""}`}
                        aria-pressed={secili === alt.konuId} onClick={() => onSec(alt.konuId)}
                        ref={konuHedefi === alt.konuId ? hedefRef : undefined}>
                        <span className="konu-nokta" aria-hidden="true" /><span className="konu-yazi"><span className="konu-alt-baslik">{alt.baslik}</span>
                            {alt.aciklama && <span className="konu-aciklama">{alt.aciklama}</span>}
                            <HakimiyetDurumu analiz={analiz} />
                        </span>

                        {(kartSayilari !== null || analiz) && <span className="konu-alt-sayilari">
                            {kartSayilari !== null && <KartSayisi sayi={kartSayilari[alt.konuId] || 0} />}
                            {analiz && <span className="konu-soru-sayisi">
                                <DocumentTextIcon aria-hidden="true" />
                                <span>{analiz.soruSayisi} soru</span>
                            </span>}
                        </span>}
                        {secili === alt.konuId && <CheckIcon className="konu-secim-simgesi" aria-hidden="true" />}
                    </button>
                </li>;
            })}
        </ol>}
    </li>;
}

export default function KonuHaritasiListesi({ anaKonular, kartSayilari = null, konuHakimiyeti = null, anaKonuHakimiyeti = null, konuHedefi = null }) {
    const [secili, setSecili] = useState(konuHedefi);
    const hedefRef = useRef(null);
    useEffect(() => {
        if (!konuHedefi) return;
        hedefRef.current?.scrollIntoView({ block: "center" });
        hedefRef.current?.focus({ preventScroll: true });
    }, [konuHedefi]);

    return <ol className="konu-dallar" aria-label="Ders konuları">{anaKonular.map((ana, i) =>
        <KonuDali key={ana.konuId || ana._id || i} ana={ana} index={i} secili={secili} onSec={setSecili} kartSayilari={kartSayilari}
            konuHakimiyeti={konuHakimiyeti} anaKonuHakimiyeti={anaKonuHakimiyeti} konuHedefi={konuHedefi} hedefRef={hedefRef} />)}</ol>;
}
