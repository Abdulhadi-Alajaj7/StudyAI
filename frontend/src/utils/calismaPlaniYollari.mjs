import { dersDetayYolu, gecerliDersKimligiMi } from "./dersDetayYollari.mjs";

export const calismaPlaniYolu = (id = "") => `/panel/calisma-plani${id ? `/${encodeURIComponent(id)}` : ""}`;

export function planGorevBaglantisiniOku(search) {
    const params = new URLSearchParams(search);
    const plan = params.get("plan");
    const gorev = params.get("gorev");
    return gecerliDersKimligiMi(plan) && gecerliDersKimligiMi(gorev) ? { plan, gorev } : null;
}

export const planGorevSorgusu = (plan, gorev) => `?${new URLSearchParams({ plan, gorev })}`;

export function testPlanSorgusu(test, baglanti) {
    if (!baglanti || !test?.planGorevId || test.planGorevId !== baglanti.gorev ||
        (test.calismaPlaniId && test.calismaPlaniId !== baglanti.plan)) return "";
    return planGorevSorgusu(baglanti.plan, baglanti.gorev);
}

export function bagliPlanYolu(test, sonuc = false) {
    if (!gecerliDersKimligiMi(test?.calismaPlaniId) || !gecerliDersKimligiMi(test?.planGorevId)) return null;
    const sorgu = sonuc ? `?${new URLSearchParams({ adim: test.planGorevId })}` : "";
    return calismaPlaniYolu(test.calismaPlaniId) + sorgu;
}

export function planGorevHedefi(plan, gorev) {
    const sorgu = planGorevSorgusu(plan._id, gorev._id);
    if (gorev.tur === "yanlis") return `/panel/yanlislarim${sorgu}`;
    const sekme = gorev.tur === "ozet" ? "ozet" : gorev.tur === "kart" ? "tekrarlar" : "testler";
    return `${dersDetayYolu(plan.dersId, sekme)}${sorgu}${sekme === "testler" ? "#adaptif-test" : ""}`;
}
