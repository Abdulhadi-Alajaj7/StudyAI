import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { setTimeout as bekle } from "node:timers/promises";
import { createServer } from "vite";

const kok = resolve(process.cwd());
const profil = await mkdtemp(join(kok, ".ilerleme-browser-"));
const yol = "/panel/ilerleme";
const ilk = "111111111111111111111111";
const ikinci = "222222222222222222222222";
const ucuncu = "333333333333333333333333";
const dersler = [
    { _id: ilk, dersAdi: "İstatistik", renk: "indigo", simge: "desktop" },
    { _id: ikinci, dersAdi: "Mantık", renk: "purple", simge: "book" },
    { _id: ucuncu, dersAdi: "Fizik", renk: "emerald", simge: "chemistry" },
];
const hakimiyet = (gosterimYuzdesi, gosterimDurumu, onDegerlendirme = false) => ({ gosterimYuzdesi, gosterimDurumu, onDegerlendirme });
const yok = hakimiyet(null, "yeterli_veri_yok");
const iyi = hakimiyet(90, "iyi");
const on = hakimiyet(100, "iyi", true);
const kisaGecmis = [
    { gun: "2026-11-03", basariOrani: 50, dogruSayisi: 1, soruSayisi: 2 },
    { gun: "2026-11-09", basariOrani: 75, dogruSayisi: 3, soruSayisi: 4 },
    { gun: "2026-11-18", basariOrani: 50, dogruSayisi: 5, soruSayisi: 10 },
    { gun: "2026-12-02", basariOrani: 90, dogruSayisi: 9, soruSayisi: 10 },
];
const genel = {
    test: { basariOrani: 69.23, testSayisi: 4, cevaplananSoruSayisi: 22, gelisim: kisaGecmis, degisim: 40 },
    tamamlananPlanSayisi: 2, altKonuSayisi: 6, onDegerlendirmeSayisi: 1,
    dagilim: { iyi: 2, gelistirilmeli: 1, zayif: 1, yeterli_veri_yok: 2 },
    dersHakimiyetleri: [
        { dersId: ilk, ...hakimiyet(58, "gelistirilmeli", true) }, { dersId: ikinci, ...iyi }, { dersId: ucuncu, ...yok },
    ],
};
const bosGenel = {
    test: { basariOrani: null, testSayisi: 0, cevaplananSoruSayisi: 0, gelisim: [], degisim: null },
    tamamlananPlanSayisi: 0, altKonuSayisi: 0, onDegerlendirmeSayisi: 0,
    dagilim: { iyi: 0, gelistirilmeli: 0, zayif: 0, yeterli_veri_yok: 0 }, dersHakimiyetleri: [],
};
const dersAnalizi = {
    [ilk]: {
        dersId: ilk, haritaHazir: true, hakimiyet: genel.dersHakimiyetleri[0],
        toplamAltKonu: 5, degerlendirilenAltKonu: 3, soruSayisi: 29,
        anaKonular: [
            { konuId: "temel", baslik: "Temel kavramlar", ...hakimiyet(50, "gelistirilmeli", true), altKonular: [
                { konuId: "olasilik", baslik: "Olasılık Dağılımları", soruSayisi: 5, ...hakimiyet(0, "zayif") },
                { konuId: "frekans", baslik: "Frekans", soruSayisi: 3, ...on },
                { konuId: "kesikli", baslik: "Kesikli Değişkenlerin Birleşik Olasılık Dağılımlarında Beklenen Değer", soruSayisi: 0, ...yok },
            ] },
            { konuId: "cikarim", baslik: "Çıkarım", ...hakimiyet(65, "gelistirilmeli"), altKonular: [
                { konuId: "orneklem", baslik: "Örneklem", soruSayisi: 12, ...iyi },
                { konuId: "guven", baslik: "Güven Aralığı", soruSayisi: 9, ...hakimiyet(55, "gelistirilmeli") },
            ] },
        ],
    },
    [ikinci]: { dersId: ikinci, haritaHazir: true, hakimiyet: iyi, toplamAltKonu: 1, degerlendirilenAltKonu: 1, soruSayisi: 10,
        anaKonular: [{ konuId: "onermeler", baslik: "Önermeler", ...iyi, altKonular: [
            { konuId: "tablo", baslik: "Doğruluk Tablosu", soruSayisi: 10, ...iyi },
        ] }] },
    [ucuncu]: { dersId: ucuncu, haritaHazir: false, hakimiyet: yok, toplamAltKonu: 0,
        degerlendirilenAltKonu: 0, soruSayisi: 0, anaKonular: [] },
};
const sayim = (dogruSayisi, yanlisSayisi, bosSayisi) => {
    const soruSayisi = dogruSayisi + yanlisSayisi + bosSayisi;
    return { dogruSayisi, yanlisSayisi, bosSayisi, soruSayisi, basariOrani: soruSayisi ? dogruSayisi / soruSayisi * 100 : null };
};
function testAnalizi(dersId) {
    const toplam = dersId === ikinci ? sayim(9, 1, 0) : sayim(24, 4, 4);
    return {
        ...toplam, testSayisi: dersId ? 1 : 5, gelisim: dersId ? kisaGecmis.slice(-1) : kisaGecmis,
        dagilim: ["dogruSayisi", "yanlisSayisi", "bosSayisi"].map(alan => ({ alan, adet: toplam[alan], oran: toplam[alan] / toplam.soruSayisi * 100 })),
        zorluklar: [
            { zorluk: "kolay", ...sayim(9, 1, 0) },
            { zorluk: "orta", ...(dersId ? sayim(0, 0, 0) : sayim(12, 2, 2)) },
            { zorluk: "zor", ...(dersId ? sayim(0, 0, 0) : sayim(3, 1, 2)) },
        ],
        testTurleri: [
            { tur: "normal", testSayisi: 1, ...sayim(9, 1, 0) },
            { tur: "adaptif", testSayisi: dersId ? 0 : 3, ...(dersId ? sayim(0, 0, 0) : sayim(9, 3, 4)) },
            { tur: "tekrar", testSayisi: dersId ? 0 : 1, ...(dersId ? sayim(0, 0, 0) : sayim(6, 0, 0)) },
        ],
    };
}

let veriYok = false, hataVer = false, vite, chromium, ws;
const istekler = [];
const konsolHatalari = [];
const apiTaklidi = {
    name: "ilerleme-test-api",
    transformIndexHtml() {
        return [{ tag: "script", injectTo: "head-prepend",
            children: "localStorage.setItem('studyai-theme', new URLSearchParams(location.search).get('theme') || 'dark');" }];
    },
    configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
            const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
            if (!pathname.startsWith("/api/")) return next();
            const yanit = (veri, kod = 200) => {
                res.writeHead(kod, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(veri));
            };
            if (pathname === "/api/auth/profil") return yanit({ kullanici: {
                id: ilk, kullaniciAdi: "Test Öğrencisi", email: "test@example.test",
            } });
            if (pathname !== "/api/ilerleme") return yanit({ hata: "Kayıt bulunamadı." }, 404);
            const gorunum = searchParams.get("gorunum");
            const dersId = searchParams.get("dersId");
            istekler.push({ gorunum, dersId, method: req.method });
            if (hataVer) { hataVer = false; return yanit({ hata: "Hata" }, 503); }
            if (gorunum === "ders" && dersId === ikinci) await bekle(200);
            const analiz = gorunum === "genel" ? (veriYok ? bosGenel : genel)
                : gorunum === "ders" ? (veriYok ? null : dersAnalizi[dersId ?? ilk])
                    : testAnalizi(dersId);
            return yanit({ dersler: veriYok ? [] : dersler, analiz });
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
        "--remote-debugging-port=0", `--user-data-dir=${profil}`, "about:blank"],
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
    const ac = tema => cdp("Page.navigate", { url: `${origin}${yol}?theme=${tema}` });
    const metin = (secici, metin) => beklenen(`document.querySelector(${JSON.stringify(secici)})?.textContent.includes(${JSON.stringify(metin)})`);
    const sekme = id => degerlendir(`document.querySelector("#il-sekme-${id}").click()`);
    const dersSec = id => degerlendir(`(() => {
        const secim = document.querySelector('#il-ders-secimi');
        secim.value = ${JSON.stringify(id)};
        secim.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    const tasmaYok = () => beklenen(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.ilerleme .il-panel')].every(e => {
        const r = e.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth + 1;
    })`);
    const kaydet = async id => {
        if (!process.env.STUDYAI_ILERLEME_GORSEL) return;
        const { data } = await cdp("Page.captureScreenshot", { format: "png" });
        await writeFile(join(process.env.STUDYAI_ILERLEME_GORSEL, `ilerleme-${id}.png`), Buffer.from(data, "base64"));
    };

    await ekran(1440, 1060);
    await ac("dark");
    await metin(".il-basari", "%69,23");
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('[role=tab]')].map(b => [b.textContent, b.getAttribute('aria-selected')])"),
        [["Genel Bakış", "true"], ["Ders Analizi", "false"], ["Test Analizi", "false"]]);
    assert.equal(await degerlendir("document.querySelector('.ilerleme').dir"), "ltr");
    assert.equal(await degerlendir("document.querySelector('.ilerleme').dataset.tema"), "koyu");
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('.il-olcum dd')].map(d => d.textContent)"), ["4", "22", "2"]);
    await metin(".il-genel-alt", "Ön değerlendirmedeki 1 alt konu");
    await beklenen("document.querySelectorAll('.il-gelisim-grafik .recharts-area-dot').length === 4");
    const nokta = await degerlendir(`(() => {
        const r = document.querySelector('.il-gelisim-grafik .recharts-area-dot').getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...nokta });
    await metin(".il-gelisim-grafik .il-grafik-ipucu", "1 / 2 doğru");
    await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
    await kaydet("genel");

    await degerlendir("document.querySelector('#il-sekme-genel').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))");
    await metin(".il-ders-ozeti", "İstatistik");
    assert.equal(await degerlendir("document.querySelector('#il-ders-secimi').value"), ilk);
    assert.equal(await degerlendir("document.activeElement.id"), "il-sekme-ders");
    await metin(".il-konu-gruplari", "%0");
    await metin(".il-konu-gruplari", "Henüz Veri Yok");
    await metin(".il-konu-haritasi", "Ön Değerlendirme");
    await degerlendir("document.querySelector('.il-konu-grubu summary').click()");
    assert.equal(await degerlendir("document.querySelector('.il-konu-grubu').open"), false);
    await degerlendir("document.querySelector('.il-konu-grubu summary').click()");
    await kaydet("ders");
    await dersSec(ikinci);
    await metin("#il-icerik-ders [role=status]", "yükleniyor");
    assert.equal(await degerlendir("document.querySelector('.il-konu-haritasi')"), null);
    await dersSec(ucuncu);
    await metin("#il-konu-hakimiyeti + .il-bos", "henüz hazır değil");
    await bekle(220);
    assert.equal(await degerlendir("document.querySelector('.il-ders-ozeti-bilgi p').textContent"), "Fizik");
    await dersSec(ikinci);
    await metin(".il-konu-haritasi", "Doğruluk Tablosu");
    assert.ok(await degerlendir("!document.querySelector('.il-konu-haritasi').textContent.includes('Frekans')"));

    hataVer = true;
    await sekme("test");
    await metin(".il-hata", "bir sorun oluştu");
    await degerlendir("document.querySelector('.il-hata button').click()");
    await metin(".il-basari", "%75");
    assert.equal(await degerlendir("document.querySelector('#il-ders-secimi').value"), "");
    await metin(".il-basari", "normal, adaptif ve tekrar testleri");
    await metin(".il-test-turleri", "Tekrar Testi");
    await metin(".il-test-alt", "12 doğru · 2 yanlış · 2 boş");
    await kaydet("test");
    await dersSec(ikinci);
    await metin(".il-basari", "%90");
    await metin(".il-zorluklar", "Henüz Veri Yok");
    await beklenen("document.querySelectorAll('.il-mini-grafik .recharts-area-dot').length === 1");
    assert.deepEqual(istekler.at(-1), { gorunum: "test", dersId: ikinci, method: "GET" });

    await ekran(820, 1060);
    await tasmaYok();
    await ekran(360, 740, true);
    await ac("light");
    await metin(".il-basari", "%69,23");
    assert.equal(await degerlendir("document.querySelector('.ilerleme').dataset.tema"), "acik");
    await tasmaYok();
    assert.ok(await degerlendir("!document.querySelector('.ilerleme').textContent.match(/Son 7 Gün|Son 30 Gün|Tüm Zamanlar/)"));
    await sekme("ders");
    await metin(".il-konu-haritasi", "Birleşik Olasılık");
    await tasmaYok();
    await kaydet("mobil");
    await sekme("test");
    await metin(".il-test-turleri", "Normal Test");
    await tasmaYok();

    veriYok = true;
    await sekme("genel");
    await metin(".il-basari", "Henüz Veri Yok");
    assert.equal(await degerlendir("document.querySelectorAll('.ilerleme .recharts-wrapper').length"), 0);
    await metin(".il-olcumler", "Henüz tamamlanan plan yok.");
    await sekme("ders");
    await metin("#il-icerik-ders .il-bos", "henüz bir dersin bulunmuyor");
    assert.ok(await degerlendir("document.querySelector('#il-ders-secimi').disabled"));
    assert.deepEqual(konsolHatalari, []);
    console.log("İlerleme Chromium senaryoları başarılı.");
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
