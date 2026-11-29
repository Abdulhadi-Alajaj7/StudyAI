import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { calismaPlaniApi } from "../services/calismaPlaniApi.mjs";
import { planGorevBaglantisiniOku } from "../utils/calismaPlaniYollari.mjs";

export default function usePlanGorevi(tur, dersId) {
    const { search } = useLocation();
    const { plan, gorev } = planGorevBaglantisiniOku(search) ?? {};
    const anahtar = plan && `${plan}/${gorev}/${tur}/${dersId ?? ""}`;
    const [veri, setVeri] = useState(null);

    useEffect(() => {
        if (!anahtar) return;
        const controller = new AbortController();
        const hata = "Bu çalışma planı görevi artık kullanılamıyor.";
        calismaPlaniApi.getir(plan, controller.signal).then(({ plan: kayit }) => {
            if (controller.signal.aborted) return;
            const hedef = kayit.gorevler.find(g => g._id === gorev && g.tur === tur && g.dersId === kayit.dersId && g.konuId === kayit.konuId);
            if (!hedef || (dersId && kayit.dersId !== dersId) || !kayit.kaynakVar || hedef.kullanilamaz ||
                (!kayit.aktif && hedef.durum !== "tamamlandi") || hedef.durum === "bekliyor") {
                setVeri({ anahtar, hata });
            } else {
                setVeri({ anahtar, plan: kayit, gorev: hedef });
            }
        }).catch(istekHatasi => {
            if (!controller.signal.aborted) setVeri({ anahtar, hata: istekHatasi.kullaniciMesaji || hata });
        });
        return () => controller.abort();
    }, [anahtar, plan, gorev, tur, dersId]);

    return !anahtar ? null : veri?.anahtar === anahtar ? veri : { yukleniyor: true };
}
