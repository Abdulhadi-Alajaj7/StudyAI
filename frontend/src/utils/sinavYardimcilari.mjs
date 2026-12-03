const gunMs = 86_400_000;
const istanbul = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
});
const tarihBicimi = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
const ayBicimi = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", month: "long", year: "numeric" });
const gunBicimi = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", day: "numeric", month: "long", weekday: "long" });

export const sinavTurleri = { vize: "Vize", final: "Final", butunleme: "Bütünleme", quiz: "Quiz" };
export const sinavOdakYolu = sinavId => `/panel/sinavlarim#sinav-${encodeURIComponent(sinavId)}`;
export const hatirlatmaGunleri = [[0, "Sınav günü"], [1, "1 gün önce"], [3, "3 gün önce"], [7, "1 hafta önce"]];
export const sinavNotSiniri = 1000;
export const haftaGunleri = [
    ["Pt", "Pazartesi"], ["Sa", "Salı"], ["Ça", "Çarşamba"], ["Pe", "Perşembe"],
    ["Cu", "Cuma"], ["Ct", "Cumartesi"], ["Pz", "Pazar"],
];

export function istanbulGunu(simdi = new Date()) {
    const { year, month, day } = Object.fromEntries(istanbul.formatToParts(simdi).map(({ type, value }) => [type, value]));
    return `${year}-${month}-${day}`;
}

// UTC burada yalnızca takvim günlerini saymak ve biçimlendirmek için kullanılır.
const gunDegeri = (tarih) => Date.parse(`${tarih}T00:00:00Z`);
const isoGun = (tarih) => tarih.toISOString().slice(0, 10);

export const kalanSinavGunu = (tarih, bugun) => (gunDegeri(tarih) - gunDegeri(bugun)) / gunMs;
export const sinavTarihiniYaz = (tarih) => tarihBicimi.format(gunDegeri(tarih));
export const takvimAyiniYaz = (tarih) => ayBicimi.format(gunDegeri(tarih));
export const takvimGununuYaz = (tarih) => gunBicimi.format(gunDegeri(tarih));

export const formTarihiniYaz = (tarih) => tarih.split("-").reverse().join(".");
export function formTarihiniOku(metin) {
    if (!/^\d{2}\.\d{2}\.[1-9]\d{3}$/.test(metin)) return "";
    const tarih = metin.split(".").reverse().join("-");
    const deger = gunDegeri(tarih);
    return Number.isFinite(deger) && isoGun(new Date(deger)) === tarih ? tarih : "";
}

export const sinavOzeti = (sinav) => [sinavTurleri[sinav.tur], sinavTarihiniYaz(sinav.tarih), sinav.saat].filter(Boolean).join(" · ");

export function sinavYakinligi(gun) {
    if (gun < 0) return { metin: "Geçmiş Sınav", ton: "gecmis" };
    if (gun === 0) return { metin: "Bugün", ton: "acil" };
    return { metin: `${gun} gün kaldı`, ton: gun <= 3 ? "acil" : gun <= 7 ? "yakin" : "ileri" };
}

const karsilastir = (ilk, son) => ilk < son ? -1 : ilk > son ? 1 : 0;
const ayniGunSirasi = (ilk, son) => karsilastir(ilk.saat || "24:00", son.saat || "24:00") || karsilastir(ilk._id, son._id);

export function sinavGorunumunuHesapla(sinavlar, bugun) {
    const haftaninSonu = 6 - (new Date(gunDegeri(bugun)).getUTCDay() + 6) % 7;
    const yaklasan = [];
    const gecmis = [];
    let buHafta = 0;
    for (const sinav of sinavlar) {
        const kalan = kalanSinavGunu(sinav.tarih, bugun);
        if (kalan < 0) gecmis.push(sinav);
        else {
            yaklasan.push(sinav);
            if (kalan <= haftaninSonu) buHafta++;
        }
    }
    yaklasan.sort((ilk, son) => karsilastir(ilk.tarih, son.tarih) || ayniGunSirasi(ilk, son));
    gecmis.sort((ilk, son) => karsilastir(son.tarih, ilk.tarih) || ayniGunSirasi(ilk, son));
    return { yaklasan, gecmis, buHafta, enYakin: yaklasan[0] };
}

export function sinavlariGunlereAyir(sinavlar) {
    const gunler = new Map();
    for (const sinav of sinavlar) {
        if (!gunler.has(sinav.tarih)) gunler.set(sinav.tarih, []);
        gunler.get(sinav.tarih).push(sinav);
    }
    return gunler;
}

export const aramaMetni = (metin) => metin.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

export function sinavlariFiltrele(sinavlar, dersler, { arama, dersId, tur }) {
    const sorgu = aramaMetni(arama.trim());
    return sinavlar.filter((sinav) => {
        if ((dersId && sinav.dersId !== dersId) || (tur && sinav.tur !== tur)) return false;
        if (!sorgu) return true;
        const ders = dersler.get(sinav.dersId);
        return aramaMetni([ders?.dersAdi, ders?.dersKodu, sinavTurleri[sinav.tur], sinavTarihiniYaz(sinav.tarih)].join(" ")).includes(sorgu);
    });
}

export function takvimAyiKaydir(tarih, fark) {
    const ay = new Date(gunDegeri(`${tarih.slice(0, 7)}-01`));
    ay.setUTCMonth(ay.getUTCMonth() + fark);
    return ay.getUTCFullYear() >= 1000 && ay.getUTCFullYear() <= 9999 ? isoGun(ay) : tarih;
}

export function takvimGunuKaydir(tarih, fark) {
    const gun = new Date(gunDegeri(tarih) + fark * gunMs);
    return gun.getUTCFullYear() >= 1000 && gun.getUTCFullYear() <= 9999 ? isoGun(gun) : tarih;
}

export function takvimHucreleri(tarih) {
    const baslangic = gunDegeri(`${tarih.slice(0, 7)}-01`);
    const ilkGun = (new Date(baslangic).getUTCDay() + 6) % 7;
    const sonGun = new Date(baslangic);
    sonGun.setUTCMonth(sonGun.getUTCMonth() + 1, 0);
    return Array.from({ length: ilkGun + sonGun.getUTCDate() }, (_, i) =>
        i < ilkGun ? null : isoGun(new Date(baslangic + (i - ilkGun) * gunMs))
    );
}
