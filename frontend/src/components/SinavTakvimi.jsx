import { Link } from "react-router-dom";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { dersDetayYolu } from "../utils/dersDetayYollari.mjs";
import { sinavTurleri, takvimAyiniYaz, takvimAyiKaydir, takvimGununuYaz, takvimHucreleri } from "../utils/sinavYardimcilari.mjs";

const haftaGunleri = [
    ["Pt", "Pazartesi"], ["Sa", "Salı"], ["Ça", "Çarşamba"], ["Pe", "Perşembe"],
    ["Cu", "Cuma"], ["Ct", "Cumartesi"], ["Pz", "Pazar"],
];

export default function SinavTakvimi({ bugun, secili, onSec, sinavGunleri, dersler }) {
    const seciliSinavlar = sinavGunleri.get(secili) ?? [];

    function ayDegistir(fark) {
        const yeniAy = takvimAyiKaydir(secili, fark);
        onSec(yeniAy.slice(0, 7) === bugun.slice(0, 7) ? bugun : yeniAy);
    }

    return (
        <section className="sinav-panel" aria-labelledby="sinav-takvimi-baslik">
            <h2 id="sinav-takvimi-baslik">Sınav Takvimi</h2>
            <div className="sinav-takvim-baslik">
                <button type="button" className="sinav-ikon-dugme" aria-label="Önceki ay" onClick={() => ayDegistir(-1)}>
                    <ChevronLeftIcon aria-hidden="true" />
                </button>
                <h3 aria-live="polite">{takvimAyiniYaz(secili)}</h3>
                <button type="button" className="sinav-ikon-dugme" aria-label="Sonraki ay" onClick={() => ayDegistir(1)}>
                    <ChevronRightIcon aria-hidden="true" />
                </button>
            </div>
            <div className="sinav-takvim-grid">
                {haftaGunleri.map(([kisa, gun]) => <abbr key={gun} title={gun}>{kisa}</abbr>)}
                {takvimHucreleri(secili).map((tarih, indeks) => {
                    if (!tarih) return <span key={`bos-${indeks}`} aria-hidden="true" />;
                    const adet = sinavGunleri.get(tarih)?.length ?? 0;
                    return (
                        <button key={tarih} type="button" aria-pressed={tarih === secili} aria-current={tarih === bugun ? "date" : undefined}
                            aria-label={`${takvimGununuYaz(tarih)}${adet ? `, ${adet} sınav` : ""}`} className={`sinav-takvim-gun${adet ? " sinavli" : ""}`}
                            onClick={() => onSec(tarih)}>
                            {Number(tarih.slice(-2))}
                            {adet > 0 && <span className="sinav-takvim-nokta" aria-hidden="true" />}
                        </button>
                    );
                })}
            </div>
            <div className="sinav-takvim-gundem" aria-live="polite">
                <h3>{takvimGununuYaz(secili)}</h3>
                {seciliSinavlar.length ? <ul>
                    {seciliSinavlar.map((sinav) => (
                        <li key={sinav._id}>
                            <Link to={dersDetayYolu(sinav.dersId)}>{dersler.get(sinav.dersId)?.dersAdi}</Link>
                            <span>{[sinavTurleri[sinav.tur], sinav.saat].filter(Boolean).join(" · ")}</span>
                        </li>
                    ))}
                </ul> : <p>Bu gün için sınav kaydı yok.</p>}
            </div>
        </section>
    );
}
