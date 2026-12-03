import { useEffect, useRef, useState } from "react";
import { bildirimApi } from "../services/bildirimApi.mjs";
import { bildirimGuncellemeOlayi } from "../utils/bildirimYardimcilari.mjs";
import { istanbulGunu } from "../utils/sinavYardimcilari.mjs";

const guncellikSuresi = 60_000;
const birlestirmeSuresi = 650;

export default function useBildirimler(kullaniciId) {
    const [veri, setVeri] = useState(null);
    const [yukleniyor, setYukleniyor] = useState(true);
    const [yuklemeHatasi, setYuklemeHatasi] = useState(false);
    const [kaydediliyor, setKaydediliyor] = useState(false);
    const islemler = useRef(null);

    useEffect(() => {
        if (!kullaniciId) return undefined;
        const controller = new AbortController();
        const { signal } = controller;
        let zamanlayici, devamEden, istekGunu, sonSenkron, sonGun;
        let degisiklikVar = false;
        let yaziliyor = false;

        function uygulamayaAl(sonuc) {
            if (signal.aborted) return false;
            if (sonuc.kullaniciId !== kullaniciId) {
                setVeri(null);
                setYuklemeHatasi(true);
                return false;
            }
            setVeri(sonuc);
            return true;
        }

        function hataYakala(hata) {
            const { status, data } = hata.response ?? {};
            if (status === 401 || ["EMAIL_DOGRULAMA_GEREKLI", "BILDIRIM_OTURUM_DEGISTI"].includes(data?.kod)) setVeri(null);
        }

        function planla(gecikme = birlestirmeSuresi) {
            clearTimeout(zamanlayici);
            zamanlayici = setTimeout(() => senkronizeEt(), gecikme);
        }

        function senkronizeEt(zorla = false) {
            if (signal.aborted) return;
            const gun = istanbulGunu();
            if (devamEden) {
                if (istekGunu !== gun) degisiklikVar = true;
                return devamEden;
            }
            if (!zorla && !degisiklikVar && sonGun === gun && Date.now() - sonSenkron < guncellikSuresi) return;
            if (yaziliyor) {
                degisiklikVar = true;
                return;
            }
            clearTimeout(zamanlayici);
            degisiklikVar = false;
            istekGunu = gun;
            setYukleniyor(true);
            setYuklemeHatasi(false);
            devamEden = bildirimApi.senkronizeEt(kullaniciId, signal).then(sonuc => {
                if (uygulamayaAl(sonuc)) {
                    sonGun = gun;
                    sonSenkron = Date.now();
                }
            }).catch(hata => {
                if (!signal.aborted) {
                    hataYakala(hata);
                    setYuklemeHatasi(true);
                }
            }).finally(() => {
                devamEden = null;
                if (!signal.aborted) {
                    setYukleniyor(false);
                    if (degisiklikVar) planla();
                }
            });
            return devamEden;
        }

        async function okunmayiDegistir(id, okundu) {
            if (signal.aborted || yaziliyor) return false;
            yaziliyor = true;
            setKaydediliyor(true);
            try {
                await devamEden;
                if (signal.aborted) return false;
                const sonuc = id ? await bildirimApi.okunmayiDegistir(kullaniciId, id, okundu, signal)
                    : await bildirimApi.tumunuOku(kullaniciId, signal);
                return uygulamayaAl(sonuc);
            } catch (hata) {
                if (!signal.aborted) {
                    hataYakala(hata);
                    if (hata.response?.status === 404) degisiklikVar = true;
                }
                return false;
            } finally {
                yaziliyor = false;
                if (!signal.aborted) {
                    setKaydediliyor(false);
                    if (degisiklikVar) planla();
                }
            }
        }

        function degisikligiIsaretle() {
            degisiklikVar = true;
            planla();
        }

        function odaktaYenile() {
            if (document.visibilityState === "visible") senkronizeEt();
        }

        islemler.current = { senkronizeEt, okunmayiDegistir };
        planla(0);
        window.addEventListener(bildirimGuncellemeOlayi, degisikligiIsaretle);
        window.addEventListener("focus", odaktaYenile);
        document.addEventListener("visibilitychange", odaktaYenile);
        return () => {
            // StrictMode yeniden kurulumunda önceki oturumun cevabı kullanılamaz.
            controller.abort();
            islemler.current = null;
            clearTimeout(zamanlayici);
            window.removeEventListener(bildirimGuncellemeOlayi, degisikligiIsaretle);
            window.removeEventListener("focus", odaktaYenile);
            document.removeEventListener("visibilitychange", odaktaYenile);
        };
    }, [kullaniciId]);

    return {
        veri, yukleniyor, yuklemeHatasi, kaydediliyor,
        yenile: zorla => islemler.current?.senkronizeEt(zorla),
        okunmayiDegistir: (id, okundu) => islemler.current?.okunmayiDegistir(id, okundu),
    };
}
