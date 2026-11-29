import { useEffect, useRef, useState } from "react";
import {
    AcademicCapIcon, ArrowPathIcon, BellIcon, CalendarDaysIcon, ClipboardDocumentListIcon, ClockIcon,
    DocumentTextIcon, ExclamationTriangleIcon, InformationCircleIcon, PlusIcon, XMarkIcon,
} from "@heroicons/react/24/outline";
import { formTarihiniOku, formTarihiniYaz, sinavNotSiniri, sinavTurleri } from "../utils/sinavYardimcilari.mjs";
import { SinavDersSecici, SinavHatirlatmaSecici, SinavTarihSecici } from "./SinavFormSecicileri";

const turSimgeleri = { vize: ClipboardDocumentListIcon, final: AcademicCapIcon, butunleme: ArrowPathIcon, quiz: DocumentTextIcon };

function ModalKabugu({ tema, baslik, aciklama, simge, onKapat, tetikleyici, yedekOdak, mesgul, children }) {
    const pencere = useRef(null);
    const Simge = simge;

    useEffect(() => {
        const dialog = pencere.current;
        const oncekiOverflow = document.body.style.overflow;
        const yedekDugme = yedekOdak.current;
        dialog.showModal();
        dialog.querySelector("[data-ilk-odak]")?.focus();
        document.body.style.overflow = "hidden";
        return () => {
            dialog.close();
            document.body.style.overflow = oncekiOverflow;
            (tetikleyici?.isConnected ? tetikleyici : yedekDugme)?.focus({ preventScroll: true });
        };
    }, [tetikleyici, yedekOdak]);

    return (
        <dialog ref={pencere} className="sinavlar sinav-modal" data-tema={tema} dir="ltr" lang="tr"
            aria-labelledby="sinav-modal-baslik" aria-describedby="sinav-modal-aciklama"
            onCancel={(event) => { event.preventDefault(); if (!mesgul) onKapat(); }}
            onClick={(event) => { if (event.currentTarget === event.target && !mesgul) onKapat(); }}>
            <div className="sinav-modal-kabuk">
                <header className="sinav-modal-baslik">
                    <span className="sinav-modal-simge"><Simge aria-hidden="true" /></span>
                    <div>
                        <h2 id="sinav-modal-baslik">{baslik}</h2>
                        <p id="sinav-modal-aciklama">{aciklama}</p>
                    </div>
                    <button type="button" className="sinav-ikon-dugme sinav-kapat" aria-label="Pencereyi kapat" disabled={mesgul} onClick={onKapat}>
                        <XMarkIcon aria-hidden="true" />
                    </button>
                </header>
                {children}
            </div>
        </dialog>
    );
}

const hataKimligi = (alan) => `sinav-hata-${alan}`;

function AlanHatasi({ alan, hatalar }) {
    return hatalar[alan] && <p className="sinav-alan-hatasi" id={hataKimligi(alan)} role="alert">{hatalar[alan]}</p>;
}

export function SinavFormModal({ sinav, dersler, bugun, sinavGunleri, onKaydet, ...kabuk }) {
    const [form, setForm] = useState(() => ({
        dersId: sinav?.dersId ?? (dersler.length === 1 ? dersler[0]._id : ""),
        tur: sinav?.tur ?? "vize",
        tarih: formTarihiniYaz(sinav?.tarih ?? bugun),
        saat: sinav?.saat ?? "",
        notlar: sinav?.notlar ?? "",
        hatirlaticiAktif: sinav?.hatirlaticiAktif ?? true,
        hatirlaticiGun: sinav?.hatirlaticiGun ?? 1,
    }));
    const [hatalar, setHatalar] = useState({});
    const [hata, setHata] = useState("");
    const [mesgul, setMesgul] = useState(false);
    const islemVar = useRef(false);

    function degistir(alan, deger) {
        setForm((onceki) => ({ ...onceki, [alan]: deger }));
        setHatalar((onceki) => ({ ...onceki, [alan]: undefined }));
    }

    function alanDurumu(alan, yardim) {
        return {
            "aria-invalid": hatalar[alan] ? true : undefined,
            "aria-describedby": [yardim, hatalar[alan] && hataKimligi(alan)].filter(Boolean).join(" ") || undefined,
        };
    }

    async function gonder(event) {
        event.preventDefault();
        if (islemVar.current) return;
        const formOgesi = event.currentTarget;
        const alanHatalari = {};
        const tarih = formTarihiniOku(form.tarih);
        const saat = form.saat.trim();
        if (!form.dersId) alanHatalari.dersId = "Sınavın ait olduğu dersi seç.";
        if (!tarih) alanHatalari.tarih = "Geçerli bir tarih gir (GG.AA.YYYY).";
        if (saat && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(saat)) alanHatalari.saat = "Saati 24 saatlik biçimde gir (örn. 09:00).";
        if (form.notlar.length > sinavNotSiniri) alanHatalari.notlar = `En fazla ${sinavNotSiniri} karakter girebilirsin.`;
        const ilkHata = Object.keys(alanHatalari)[0];
        setHatalar(alanHatalari);
        setHata("");
        if (ilkHata) {
            formOgesi.elements.namedItem(ilkHata)?.focus();
            return;
        }

        islemVar.current = true;
        setMesgul(true);
        try {
            await onKaydet({ ...form, tarih, saat, hatirlaticiGun: form.hatirlaticiAktif ? form.hatirlaticiGun : null });
        } catch (istekHatasi) {
            const alanHatalari = istekHatasi.response?.data?.alanHatalari ?? {};
            setHatalar(alanHatalari);
            if (!Object.keys(alanHatalari).length) setHata(istekHatasi.kullaniciMesaji || "Sınav kaydedilemedi. Lütfen tekrar dene.");
        } finally {
            islemVar.current = false;
            setMesgul(false);
        }
    }

    return (
        <ModalKabugu {...kabuk} mesgul={mesgul} simge={CalendarDaysIcon}
            baslik={sinav ? "Sınavı Düzenle" : "Yeni Sınav Oluştur"}
            aciklama={sinav ? "Sınav bilgilerini ve hatırlatma tercihini güncelle." : "Sınav bilgilerini gir ve çalışma planını destekle."}>
            <form className="sinav-modal-form" noValidate onSubmit={gonder} aria-busy={mesgul}>
                <div className="sinav-modal-govde">
                    <fieldset className="sinav-form-alanlari" disabled={mesgul}>
                        <div>
                            <label id="sinav-ders-etiket" htmlFor="sinav-ders">Ders Seçimi <span className="sinav-zorunlu" aria-hidden="true">*</span></label>
                            <SinavDersSecici dersler={dersler} deger={form.dersId} isDark={kabuk.tema === "koyu"}
                                alanDurumu={alanDurumu("dersId", "sinav-ders-yardim")} onSec={(id) => degistir("dersId", id)} />
                            <p className="sinav-yardim" id="sinav-ders-yardim">Sınavın ait olduğu dersi seç.</p>
                            <AlanHatasi alan="dersId" hatalar={hatalar} />
                        </div>

                        <fieldset {...alanDurumu("tur")}>
                            <legend>Sınav Türü <span className="sinav-zorunlu" aria-hidden="true">*</span></legend>
                            <div className="sinav-turleri">
                                {Object.entries(sinavTurleri).map(([deger, etiket]) => {
                                    const Simge = turSimgeleri[deger];
                                    return <label key={deger} className="sinav-tur-secimi">
                                        <input type="radio" name="tur" value={deger} checked={form.tur === deger} required onChange={() => degistir("tur", deger)} />
                                        <span><Simge aria-hidden="true" />{etiket}</span>
                                    </label>;
                                })}
                            </div>
                            <AlanHatasi alan="tur" hatalar={hatalar} />
                        </fieldset>

                        <div className="sinav-tarih-saat">
                            <div>
                                <label htmlFor="sinav-tarih">Sınav Tarihi <span className="sinav-zorunlu" aria-hidden="true">*</span></label>
                                <SinavTarihSecici deger={form.tarih} bugun={bugun} sinavGunleri={sinavGunleri}
                                    alanDurumu={alanDurumu("tarih")} onDegistir={(tarih) => degistir("tarih", tarih)} />
                                <AlanHatasi alan="tarih" hatalar={hatalar} />
                            </div>
                            <div>
                                <label htmlFor="sinav-saat">Sınav Saati</label>
                                <div className="sinav-ikonlu-alan">
                                    <ClockIcon aria-hidden="true" />
                                    <input id="sinav-saat" name="saat" placeholder="09:00" maxLength={5} value={form.saat}
                                        onChange={(event) => degistir("saat", event.target.value)} {...alanDurumu("saat")} />
                                </div>
                                <AlanHatasi alan="saat" hatalar={hatalar} />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="sinav-notlar" className="sinav-not-etiketi">Sınav Notları <span>İsteğe bağlı</span></label>
                            <textarea id="sinav-notlar" name="notlar" rows={2} maxLength={sinavNotSiniri} placeholder="Derslik veya önemli notlar..."
                                value={form.notlar} onChange={(event) => degistir("notlar", event.target.value)} {...alanDurumu("notlar", "sinav-not-sayaci")} />
                            <p className="sinav-yardim sinav-not-sayaci" id="sinav-not-sayaci">{form.notlar.length} / {sinavNotSiniri} karakter</p>
                            <AlanHatasi alan="notlar" hatalar={hatalar} />
                        </div>

                        <div className="sinav-hatirlatici">
                            <div className="sinav-hatirlatici-baslik">
                                <BellIcon aria-hidden="true" />
                                <div>
                                    <label htmlFor="sinav-hatirlatici">Sınav Hatırlatıcısı</label>
                                    <p className="sinav-yardim" id="sinav-hatirlatici-yardim">Şimdilik yalnızca hatırlatma tercihin kaydedilir.</p>
                                </div>
                                <input id="sinav-hatirlatici" className="sinav-anahtar" type="checkbox" role="switch"
                                    aria-describedby="sinav-hatirlatici-yardim" checked={form.hatirlaticiAktif}
                                    onChange={(event) => degistir("hatirlaticiAktif", event.target.checked)} />
                            </div>
                            {form.hatirlaticiAktif && <SinavHatirlatmaSecici deger={form.hatirlaticiGun} disabled={mesgul}
                                alanDurumu={alanDurumu("hatirlaticiGun")} onSec={(gun) => degistir("hatirlaticiGun", gun)} />}
                            <AlanHatasi alan="hatirlaticiGun" hatalar={hatalar} />
                        </div>
                    </fieldset>
                    {hata && <p className="sinav-hata" role="alert">{hata}</p>}
                </div>

                <footer className="sinav-modal-alt">
                    <p><InformationCircleIcon aria-hidden="true" />Sınav otomatik olarak takvime eklenir.</p>
                    <div className="sinav-modal-eylemleri">
                        <button type="button" className="sinav-dugme ikincil" disabled={mesgul} onClick={kabuk.onKapat}>Vazgeç</button>
                        <button type="submit" className="sinav-dugme birincil" disabled={mesgul}>
                            {!sinav && !mesgul && <PlusIcon aria-hidden="true" />}
                            {mesgul ? "Kaydediliyor…" : sinav ? "Değişiklikleri Kaydet" : "Sınav Oluştur"}
                        </button>
                    </div>
                </footer>
            </form>
        </ModalKabugu>
    );
}

export function SinavSilModal({ dersAdi, onSil, ...kabuk }) {
    const [hata, setHata] = useState("");
    const [mesgul, setMesgul] = useState(false);
    const islemVar = useRef(false);

    async function sil() {
        if (islemVar.current) return;
        islemVar.current = true;
        setMesgul(true);
        setHata("");
        try {
            await onSil();
        } catch (istekHatasi) {
            setHata(istekHatasi.kullaniciMesaji || "Sınav silinemedi. Lütfen tekrar dene.");
        } finally {
            islemVar.current = false;
            setMesgul(false);
        }
    }

    return (
        <ModalKabugu {...kabuk} mesgul={mesgul} simge={ExclamationTriangleIcon} baslik="Sınavı Sil"
            aciklama={`“${dersAdi}” sınavı listeden ve takvimden kaldırılacak.`}>
            {hata && <p className="sinav-hata sinav-silme-hatasi" role="alert">{hata}</p>}
            <footer className="sinav-modal-alt">
                <div className="sinav-modal-eylemleri">
                    <button type="button" className="sinav-dugme ikincil" data-ilk-odak disabled={mesgul} onClick={kabuk.onKapat}>Vazgeç</button>
                    <button type="button" className="sinav-dugme tehlike" disabled={mesgul} onClick={sil}>{mesgul ? "Siliniyor…" : "Sınavı Sil"}</button>
                </div>
            </footer>
        </ModalKabugu>
    );
}
