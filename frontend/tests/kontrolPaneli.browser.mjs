import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { setTimeout as bekle } from "node:timers/promises";
import { createServer } from "vite";

const kok = resolve(process.cwd());
const profil = await mkdtemp(join(kok, ".kontrol-paneli-browser-"));
const ilk = "111111111111111111111111";
const ikinci = "222222222222222222222222";
const planId = "333333333333333333333333";
const testId = "444444444444444444444444";
const bugun = "2026-12-02";
const dersler = [
    { _id: ilk, dersAdi: "İstatistik", renk: "indigo", simge: "desktop", materyallerOnaylandi: true },
    { _id: ikinci, dersAdi: "Mantık", renk: "emerald", simge: "book", materyallerOnaylandi: true },
];
const etkinlik = (tur, _id, tarih, alanlar = {}) => ({ _id, tur, tarih, dersId: ilk, ...alanlar });
const gelisim = [
    { gun: "2026-11-01", basariOrani: 45, dogruSayisi: 9, soruSayisi: 20 },
    { gun: "2026-11-06", basariOrani: 65, dogruSayisi: 13, soruSayisi: 20 },
    { gun: "2026-11-12", basariOrani: 70, dogruSayisi: 14, soruSayisi: 20 },
    { gun: "2026-11-19", basariOrani: 65, dogruSayisi: 13, soruSayisi: 20 },
    { gun: "2026-11-24", basariOrani: 85, dogruSayisi: 17, soruSayisi: 20 },
    { gun: "2026-12-02", basariOrani: 95, dogruSayisi: 19, soruSayisi: 20 },
];
const gorevler = [
    ["ozet", "tamamlandi"], ["kart", "atlandi"], ["yanlis", "devam_ediyor"], ["adaptif", "bekliyor"],
].map(([tur, durum], i) => ({ _id: String(i + 5).repeat(24), tur, durum, dersId: ilk, konuId: "ana" }));
const aktifPlan = { _id: planId, dersId: ilk, konuAdi: "Olasılık Dağılımları", yuzde: 50, durum: "devam_ediyor", gorevler };
const ornek = {
    bugun, dersler, basari: { oran: 70.83, degisim: 10, gelisim }, aktifPlan, yaklasanSinavSayisi: 4,
    yaklasanSinavlar: [
        { _id: "sinav-1", dersId: ilk, tarih: bugun, saat: "10:30", tur: "vize" },
        { _id: "sinav-2", dersId: ikinci, tarih: "2026-12-05", tur: "final" },
        { _id: "sinav-3", dersId: ilk, tarih: "2026-12-12", tur: "quiz" },
    ],
    tekrarlar: [{ dersId: ilk, sayi: 2 }, { dersId: ikinci, sayi: 1 }], tekrarSayisi: 3,
    sonCalismalar: [
        etkinlik("test", testId, "2026-12-02T08:00:00Z", { konuBasligi: "Olasılık", basariOrani: 95, kaynak: "adaptif" }),
        etkinlik("ozet", "ozet-1", "2026-12-01T21:00:00Z", { konuBasligi: "Frekans", secim: { tur: "konu", konuId: "frekans", uzunluk: "uzun" } }),
        etkinlik("plan", planId, "2026-12-01T20:00:00Z", { konuBasligi: "Olasılık Dağılımları" }),
        etkinlik("kart", "kart-1", "2026-11-30T11:40:00Z", { dersId: ikinci, konuBasligi: "Önermeler" }),
    ],
    zayifKonular: [
        { dersId: ikinci, konuId: "ispat", baslik: "İspat Yöntemleri", yuzde: 0 },
        { dersId: ilk, konuId: "varyans", baslik: "Varyans", yuzde: 35 },
    ],
};
const bos = {
    bugun, dersler: [], basari: { oran: null, degisim: null, gelisim: [] }, aktifPlan: null,
    yaklasanSinavSayisi: 0, yaklasanSinavlar: [], tekrarlar: [], tekrarSayisi: 0, sonCalismalar: [], zayifKonular: [],
};
let vite, chromium, ws, bosHesap = false, hataVer = false, ilkIstek = true;
const konsolHatalari = [], istekler = [];
const apiTaklidi = {
    name: "kontrol-paneli-test-api",
    transformIndexHtml() {
        return [{ tag: "script", injectTo: "head-prepend",
            children: "localStorage.setItem('studyai-theme', new URLSearchParams(location.search).get('theme') || 'dark');" }];
    },
    configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
            const url = new URL(req.url, "http://127.0.0.1");
            const { pathname } = url;
            if (!pathname.startsWith("/api/")) return next();
            const yanit = (veri, kod = 200) => {
                res.writeHead(kod, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(veri));
            };
            istekler.push([req.method, pathname, Object.fromEntries(url.searchParams)]);
            if (pathname === "/api/auth/profil") return yanit({ kullanici: { id: ilk, kullaniciAdi: "Deneme Öğrencisi", email: "test@example.test" } });
            if (pathname === "/api/bildirimler/senkronize") return yanit({ kullaniciId: ilk, bildirimler: [], okunmamisSayisi: 0 });
            if (pathname === "/api/kontrol-paneli") {
                if (ilkIstek) { await bekle(550); ilkIstek = false; }
                if (hataVer) return yanit({ hata: "Geçici hata." }, 503);
                return yanit(bosHesap ? bos : ornek);
            }
            if (pathname === "/api/dersler") return yanit({ dersler: bosHesap ? [] : dersler });
            if (pathname === "/api/ilerleme") {
                const analiz = url.searchParams.get("gorunum") === "ders"
                    ? { dersId: url.searchParams.get("dersId") || ilk, haritaHazir: false, hakimiyet: {},
                        anaKonular: [], toplamAltKonu: 0, degerlendirilenAltKonu: 0, soruSayisi: 0 }
                    : { test: { basariOrani: 70.83, testSayisi: 6, cevaplananSoruSayisi: 120, gelisim, degisim: 10 },
                        tamamlananPlanSayisi: 0, dagilim: {}, altKonuSayisi: 0, onDegerlendirmeSayisi: 0,
                        dersHakimiyetleri: dersler.map(ders => ({ dersId: ders._id })) };
                return yanit({ dersler, analiz });
            }
            if (pathname === "/api/sinavlar") return yanit({ dersler, sinavlar: ornek.yaklasanSinavlar });
            if (pathname === "/api/calisma-planlari") return yanit({ planlar: [] });
            if (pathname === "/api/calisma-planlari/ders-secenekleri") {
                return yanit({ dersler: dersler.map(ders => ({ ...ders, uygun: true, hakimiyet: { gosterimYuzdesi: null } })) });
            }
            if (pathname === `/api/calisma-planlari/${planId}`) {
                return yanit({ plan: { ...aktifPlan, ders: dersler[0], dersAdi: dersler[0].dersAdi, gun: bugun,
                    kapsam: "ana", aktif: true, kaynakVar: true, tamamlanan: 1, atlanan: 1, ilerlenen: 2, toplam: 4 } });
            }
            if (pathname.endsWith("/yanlislar") || pathname === "/api/yanlislarim") return yanit({ sorular: [], dersler });
            if (pathname.startsWith("/api/materyaller/ders/")) return yanit({ materyaller: [] });
            const ders = dersler.find(d => pathname.startsWith(`/api/dersler/${d._id}`));
            if (ders && pathname === `/api/dersler/${ders._id}`) return yanit({ ders });
            if (ders && pathname.endsWith("/genel-bakis")) return yanit({ genelHakimiyet: { yuzde: null } });
            if (ders && pathname.endsWith("/konu-haritasi")) return yanit({ harita: {
                durum: "hazir", anaKonular: [{ konuId: "ana", baslik: "Olasılık", altKonular: [{ konuId: "frekans", baslik: "Frekans" }] }],
            } });
            if (ders && pathname.endsWith("/ozetler")) return yanit({ ozet: {
                uzunluk: url.searchParams.get("uzunluk"), icerik: { baslik: "Kayıtlı çalışma özeti", genelBakis: "Kayıtlı içerik" },
            } });
            if (ders && pathname.endsWith("/calisma-kartlari/tekrarlar")) {
                const adet = ders._id === ilk ? 2 : 1;
                const kartlar = Array.from({ length: adet }, (_, i) => ({
                    _id: `${ders._id}-${i}`, dersId: ders._id, soru: `${ders.dersAdi} özel tekrar kartı`, cevap: "Yanıt", kaynaklar: [],
                }));
                return yanit({ kartlar, bekleyen: adet, tamamlanan: 0, toplam: adet });
            }
            return yanit({ hata: "Kayıt bulunamadı." }, 404);
        });
    },
};

const oncekiApi = process.env.VITE_API_BASE_URL;
try {
    let tarayici;
    for (const aday of [process.env.STUDYAI_TEST_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].filter(Boolean)) {
        if (await access(aday).then(() => true, () => false)) { tarayici = aday; break; }
    }
    assert.ok(tarayici, "Kurulu Chromium bulunamadı.");
    process.env.VITE_API_BASE_URL = "/api";
    vite = await createServer({ plugins: [apiTaklidi], server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "error" });
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    chromium = spawn(tarayici, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--no-first-run",
        "--remote-debugging-port=0", `--user-data-dir=${profil}`, "about:blank",
        ...(process.env.STUDYAI_TEST_BROWSER_NO_SANDBOX === "1" ? ["--no-sandbox"] : [])],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const url = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Chromium başlatılamadı.")), 15000);
        chromium.once("error", hata => { clearTimeout(timer); reject(hata); });
        chromium.stderr.on("data", data => {
            const eslesme = String(data).match(/DevTools listening on (ws:\/\/[^\s]+)/);
            if (eslesme) { clearTimeout(timer); resolve(eslesme[1]); }
        });
    });
    ws = new WebSocket(url);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const bekleyenler = new Map();
    let sayac = 0;
    ws.onmessage = ({ data }) => {
        const { id, method, params, result, error } = JSON.parse(data);
        if (method === "Runtime.exceptionThrown") konsolHatalari.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
        if (method === "Runtime.consoleAPICalled" && params.type === "error") {
            konsolHatalari.push(params.args.map(arg => arg.value ?? arg.description).join(" "));
        }
        const istek = bekleyenler.get(id);
        if (!istek) return;
        clearTimeout(istek.timer);
        bekleyenler.delete(id);
        if (error) istek.reject(new Error(error.message));
        else istek.resolve(result);
    };
    const gonder = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const id = ++sayac;
        const timer = setTimeout(() => { bekleyenler.delete(id); reject(new Error(`DevTools zaman aşımı: ${method}`)); }, 10000);
        bekleyenler.set(id, { resolve, reject, timer });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const { targetId } = await gonder("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await gonder("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => gonder(method, params, sessionId);
    await cdp("Network.enable");
    await cdp("Network.setBlockedURLs", { urls: ["https://*"] });
    await cdp("Runtime.enable");
    const degerlendir = async expression => {
        const yanit = await cdp("Runtime.evaluate", { expression, returnByValue: true });
        assert.ok(!yanit.exceptionDetails, yanit.exceptionDetails?.exception?.description || expression);
        return yanit.result.value;
    };
    const beklenen = async ifade => {
        for (let i = 0; i < 160; i++) {
            if (await degerlendir(ifade)) return;
            await bekle(50);
        }
        assert.fail(`Beklenen koşul oluşmadı: ${ifade}`);
    };
    const ekran = (width, height, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    const ac = tema => cdp("Page.navigate", { url: `${origin}/panel?theme=${tema}` });
    const metin = (secici, deger) => beklenen(`document.querySelector(${JSON.stringify(secici)})?.textContent.includes(${JSON.stringify(deger)})`);
    const yol = deger => beklenen(`location.pathname === ${JSON.stringify(deger)}`);
    const tikla = async (secici, etiket) => {
        const hedef = `[...document.querySelectorAll(${JSON.stringify(secici)})].find(e => e.textContent.trim() === ${JSON.stringify(etiket)})`;
        await beklenen(`Boolean(${hedef})`);
        await degerlendir(`${hedef}.click()`);
    };
    const geri = async () => {
        await degerlendir("history.back()");
        await yol("/panel");
        await metin(".kp-satir-olcum", "%70,83");
    };
    const tasmaYok = () => beklenen(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.kp-kart')].every(e => {
        const r = e.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth + 1;
    })`);
    const kaydet = async ad => {
        if (!process.env.STUDYAI_PANEL_GORSEL) return;
        const { data } = await cdp("Page.captureScreenshot", { format: "png" });
        await writeFile(join(process.env.STUDYAI_PANEL_GORSEL, `kontrol-paneli-${ad}.png`), Buffer.from(data, "base64"));
    };

    await ekran(1536, 1100);
    await ac("dark");
    await metin(".kp-yukleniyor", "Kontrol paneli yükleniyor");
    await metin(".kp-sayfa-baslik h1", "Hoş geldin, Deneme Öğrencisi!");
    await metin(".kp-tarih", "2 Aralık 2026");
    await metin(".kp-tarih", "Çarşamba");
    await metin(".kp-satir-olcum", "%70,83");
    assert.equal(await degerlendir("document.querySelector('.kontrol-paneli').dataset.tema"), "koyu");
    assert.equal(await degerlendir("document.querySelector('.kontrol-paneli').dir"), "ltr");
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('.kp-olcum-metin strong')].map(e => e.textContent)"), ["%70,83", "2", "3", "4"]);
    await metin(".kp-plan-gorevler", "Atlandı");
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('.kp-plan-gorevler li span')].map(e => e.textContent)"), ["Konu Özeti", "Kart Tekrarı", "Yanlışlar", "Adaptif Test"]);
    await metin(".kp-sinavlar", "Bugün");
    assert.equal(await degerlendir("document.querySelectorAll('.kp-sinavlar li').length"), 3);
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('.kp-son-calismalar time')].map(e => e.textContent)"),
        ["2 Aralık 2026", "2 Aralık 2026", "1 Aralık 2026", "30 Kasım 2026"]);
    assert.ok(await degerlendir("!document.querySelector('.kp-son-calismalar').textContent.match(/Az önce|dakika önce|saat önce|Açılan Özet/)"));
    await beklenen("document.querySelectorAll('.kp-basari .recharts-area-dot').length === 6");
    await metin(".kp-basari .kp-degisim", "+10 yüzde puan");
    await tasmaYok();
    await kaydet("koyu");

    await degerlendir("document.querySelector('.kp-olcum[href=\"#bugunku-tekrarlar\"]').click()");
    await beklenen("location.hash === '#bugunku-tekrarlar' && document.querySelector('#bugunku-tekrarlar').getBoundingClientRect().top < innerHeight");
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('.kp-tekrarlar a')].map(e => e.getAttribute('href'))"),
        [`/dersler/${ilk}/tekrarlar`, `/dersler/${ikinci}/tekrarlar`]);
    await degerlendir("document.querySelectorAll('.kp-tekrarlar a')[0].click()");
    await yol(`/dersler/${ilk}/tekrarlar`);
    await metin("body", "İstatistik özel tekrar kartı");
    assert.ok(await degerlendir("!document.body.textContent.includes('Mantık özel tekrar kartı')"));
    await geri();
    await degerlendir("document.querySelectorAll('.kp-tekrarlar a')[1].click()");
    await yol(`/dersler/${ikinci}/tekrarlar`);
    await metin("body", "Mantık özel tekrar kartı");
    assert.ok(await degerlendir("!document.body.textContent.includes('İstatistik özel tekrar kartı')"));
    await geri();

    await tikla(".kp-dugme", "Çalışmaya Devam Et");
    await yol(`/panel/calisma-plani/${planId}`);
    await metin("main h1", "Çalışma Planı");
    await geri();
    await degerlendir("document.querySelectorAll('.kp-son-calismalar a')[1].click()");
    await yol(`/dersler/${ilk}/ozet`);
    await metin("article", "Kayıtlı içerik");
    assert.deepEqual(istekler.findLast(([, yol]) => yol.endsWith("/ozetler"))?.[2], { tur: "konu", uzunluk: "uzun", konuId: "frekans" });
    await geri();

    await tikla(".kp-kisa-baglanti", "Ders Analizini İncele");
    await yol("/panel/ilerleme");
    await beklenen("document.querySelector('#il-sekme-ders')?.getAttribute('aria-selected') === 'true'");
    await geri();
    await tikla(".kp-kisa-baglanti", "Detaylı Analiz");
    await yol("/panel/ilerleme");
    await beklenen("document.querySelector('#il-sekme-genel')?.getAttribute('aria-selected') === 'true'");
    await geri();

    await tikla(".kp-sayfa-baslik a", "Derslerime Git");
    await yol("/panel/dersler");
    await geri();
    await tikla(".kp-hizli a", "Ders Ekle");
    await yol("/panel/dersler/yeni");
    await geri();
    await tikla(".kp-hizli a", "Çalışma Planı Oluştur");
    await metin("dialog[open] h2", "Çalışma Planı Oluştur");
    await geri();
    await tikla(".kp-hizli a", "Sınav Ekle");
    await metin("dialog[open] h2", "Yeni Sınav Oluştur");
    await geri();
    await tikla(".kp-hizli a", "Yanlışlarımı İncele");
    await yol("/panel/yanlislarim");
    await geri();

    await ekran(820, 900);
    await tasmaYok();
    await ekran(360, 740, true);
    await ac("light");
    await metin(".kp-satir-olcum", "%70,83");
    assert.equal(await degerlendir("document.querySelector('.kontrol-paneli').dataset.tema"), "acik");
    await tasmaYok();
    await kaydet("acik");

    bosHesap = true;
    hataVer = true;
    await ac("light");
    await metin(".kp-hata", "bir sorun oluştu");
    hataVer = false;
    await tikla(".kp-hata button", "Tekrar Dene");
    await metin(".kp-karsilama h2", "Öğrenme yolculuğun burada başlıyor.");
    await metin(".kp-olcum-metin", "Henüz Veri Yok");
    await metin("#bugunku-tekrarlar", "Bugün tekrar etmen gereken kart bulunmuyor.");
    await metin("[aria-labelledby=kp-plan]", "çalışma planın yok");
    await metin("[aria-labelledby=kp-sinavlar]", "Yaklaşan sınavın bulunmuyor.");
    await metin("[aria-labelledby=kp-gecmis]", "Henüz çalışma geçmişin bulunmuyor.");
    assert.equal(await degerlendir("document.querySelectorAll('.recharts-wrapper, .kp-tekrarlar a').length"), 0);
    assert.equal(await degerlendir("document.querySelector('.kp-karsilama .kp-dugme').getAttribute('href')"), "/panel/dersler/yeni");
    assert.ok(istekler.filter(([, yol]) => yol !== "/api/bildirimler/senkronize").every(([method]) => method === "GET"));
    assert.deepEqual(konsolHatalari, []);
    console.log("Kontrol Paneli Chromium senaryoları başarılı.");
} finally {
    if (oncekiApi === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = oncekiApi;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 999999, method: "Browser.close" }));
    if (chromium && chromium.exitCode === null && chromium.pid) {
        const cikis = new Promise(resolve => chromium.once("exit", resolve));
        chromium.kill();
        await Promise.race([cikis, bekle(3000)]);
    }
    ws?.close();
    vite?.httpServer?.closeAllConnections();
    await vite?.close();
    assert.ok(resolve(profil).startsWith(kok + sep));
    await rm(profil, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
