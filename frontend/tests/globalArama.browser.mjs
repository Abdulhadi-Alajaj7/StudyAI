import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { setTimeout as bekle } from "node:timers/promises";
import { createServer } from "vite";

const kok = resolve(process.cwd());
const profil = await mkdtemp(join(kok, ".global-arama-browser-"));
const sahip = "1".repeat(24), diger = "2".repeat(24), dersId = "3".repeat(24);
const sinavId = "4".repeat(24), devamId = "5".repeat(24), bitmisId = "6".repeat(24);
const ozetId = "7".repeat(24), soruId = "8".repeat(24);
const ders = { _id: dersId, dersAdi: "Otomata Teorisi", materyallerOnaylandi: true, simge: "desktop" };
const dersYolu = `/dersler/${dersId}`;
const sinavYolu = "/panel/sinavlarim";
const ana = "ana", alt = "alt/1";
const harita = { durum: "hazir", anaKonular: [
    { konuId: ana, baslik: "Sonlu Otomata", altKonular: [{ konuId: alt, baslik: "Deterministik Sonlu Otomata" }] },
] };
const aramaKaydi = (id, baslik, ek = {}) => ({ id, dersId, dersAdi: ders.dersAdi, baslik, ...ek });
const veriler = {
    dersler: [aramaKaydi(dersId, ders.dersAdi, { aciklama: "Ders detayları ve konu haritası" })],
    konular: [
        aramaKaydi(ana, "Sonlu Otomata", { seviye: "Ana Konu" }),
        aramaKaydi(alt, "Deterministik Sonlu Otomata", { seviye: "Alt Konu" }),
    ],
    testler: [
        aramaKaydi(devamId, "Otomata · Devam Testi", { durum: "devam_ediyor", soruSayisi: 1 }),
        aramaKaydi(bitmisId, "Otomata · Adaptif Test", { durum: "tamamlandi", soruSayisi: 1 }),
    ],
    ozetler: [aramaKaydi(ozetId, "Deterministik Sonlu Otomata · Konu Özeti", {
        aciklama: "Otomata Teorisi · Kısa", secim: { tur: "konu", uzunluk: "kisa", konuId: alt },
    })],
    sinavlar: [aramaKaydi(sinavId, "Otomata Teorisi · Final", { sinavTuru: "Final", tarih: "2026-12-15" })],
};
const bos = Object.fromEntries(Object.keys(veriler).map(tur => [tur, []]));
const testKaydi = {
    _id: devamId, dersId, durum: "devam_ediyor", kapsamTuru: "konu", konuId: ana,
    konuBasligi: "Sonlu Otomata", soruSayisi: 1, zorluk: "orta",
    sorular: [{ _id: soruId, metin: "İzole test sorusu", konuId: ana, ogrenciCevabi: null,
        secenekler: ["A", "B", "C", "D"].map(anahtar => ({ anahtar, metin: `Seçenek ${anahtar}` })) }],
};
let oturum = sahip, hata = true, vite, chromium, ws;
const aramalar = [], kaynakIstekleri = [], tarayiciHatalari = [];
const apiTaklidi = {
    name: "global-arama-test-api",
    transformIndexHtml() {
        return [{ tag: "script", injectTo: "head-prepend",
            children: "localStorage.setItem('studyai-theme', new URLSearchParams(location.search).get('theme') || 'dark');" }];
    },
    configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
            const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
            if (!pathname.startsWith("/api/")) return next();
            const yol = pathname.slice(4);
            const yanit = (veri, status = 200) => {
                res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(veri));
            };
            if (yol === "/auth/profil") return yanit({ kullanici: { id: oturum, kullaniciAdi: "Test Öğrencisi" } });
            if (yol === "/bildirimler/senkronize") return yanit({ kullaniciId: oturum, bildirimler: [], okunmamisSayisi: 0 });
            if (yol === "/arama") {
                const q = searchParams.get("q");
                aramalar.push({ q, method: req.method, params: Object.fromEntries(searchParams) });
                const gecikme = q === "eski sorgu" || q === "yavaş" || q === "oturum" ? 1100 : 120;
                await bekle(gecikme);
                if (q === "hata" && hata) return yanit({ hata: "Geçici hata." }, 503);
                let sonuclar = oturum === diger || q === "eşleşme yok" ? bos : veriler;
                if (q === "eski sorgu") sonuclar = { ...bos, dersler: [aramaKaydi(dersId, "Önceki sorgu sonucu")] };
                if (q === "çok sonuç") sonuclar = Object.fromEntries(Object.entries(veriler).map(([kategori, grup]) => [
                    kategori, Array.from({ length: 5 }, (_, i) => ({ ...grup[0],
                        id: (i + 20).toString(16).padStart(24, "0"), baslik: `${grup[0].baslik} ${i + 1}` })),
                ]));
                return yanit({ kullaniciId: oturum, sonuclar, gosterilen: Object.values(sonuclar).flat().length });
            }
            kaynakIstekleri.push({ yol, method: req.method, params: Object.fromEntries(searchParams) });
            if (yol === "/sinavlar") return yanit({ dersler: [ders], sinavlar: [
                { _id: sinavId, dersId, tarih: "2026-12-15", tur: "final" },
            ] });
            if (yol === dersYolu) return yanit({ ders });
            if (yol.endsWith("/genel-bakis")) return yanit({
                genelHakimiyet: { yuzde: null, degerlendirilen: 0, toplam: 0 },
                basariGelisimi: [], soruAnalizi: { toplam: 0, dogru: 0, yanlis: 0, bos: 0 },
                tamamlananTestSayisi: 0, testBasarisi: null, konuDurumlari: {},
                kartlar: { toplam: 0, gorulen: 0, gorulmeyen: 0, yildizli: 0, bekleyenTekrar: 0, gorulmeYuzdesi: null },
                oncelikliKonular: [], sonTestler: [],
            });
            if (yol.endsWith("/konu-haritasi")) return yanit({ harita });
            if (yol.endsWith("/konu-hakimiyeti")) return yanit({ altKonular: [], anaKonular: [] });
            if (yol.startsWith("/materyaller/ders/")) return yanit({ materyaller: [] });
            if (yol.endsWith("/calisma-kartlari")) return yanit({ kartlar: [] });
            if (yol.endsWith("/ozetler") && req.method === "GET") return yanit({ ozet: {
                _id: ozetId, tur: "konu", uzunluk: "kisa", konuId: alt, konuBasligi: "Deterministik Sonlu Otomata",
                icerik: { genelBakis: "Aramadan açılan kayıtlı özet." }, kullanilanKaynaklar: [],
            } });
            if (yol === `${dersYolu}/testler/${devamId}`) return yanit({ test: testKaydi });
            if (yol === `${dersYolu}/testler/${devamId}/son-soru`) return yanit({ basarili: true });
            if (yol === `${dersYolu}/testler/${bitmisId}/sonuc`) return yanit({ test: {
                ...testKaydi, _id: bitmisId, durum: "tamamlandi", sonuc: { dogruSayisi: 1, yanlisSayisi: 0, bosSayisi: 0, basariOrani: 100 },
                sorular: testKaydi.sorular.map(soru => ({ ...soru, ogrenciCevabi: "A", dogruCevap: "A" })),
            } });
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
    vite = await createServer({ plugins: [apiTaklidi], cacheDir: join(profil, "vite-cache"),
        server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "error" });
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    chromium = spawn(tarayici, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--no-first-run",
        "--disable-component-update", "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profil}`, "about:blank",
        ...(process.env.STUDYAI_TEST_BROWSER_NO_SANDBOX === "1" ? ["--no-sandbox"] : [])],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const url = await new Promise((tamam, reddet) => {
        const timer = setTimeout(() => reddet(new Error("Chromium başlatılamadı.")), 15_000);
        chromium.once("error", hata => { clearTimeout(timer); reddet(hata); });
        chromium.stderr.on("data", veri => {
            const eslesme = String(veri).match(/DevTools listening on (ws:\/\/[^\s]+)/);
            if (eslesme) { clearTimeout(timer); tamam(eslesme[1]); }
        });
    });
    ws = new WebSocket(url);
    await new Promise((tamam, reddet) => { ws.onopen = tamam; ws.onerror = reddet; });
    const bekleyen = new Map(), istekKimlikleri = new Map(), iptaller = [];
    let sayac = 0;
    ws.onmessage = ({ data }) => {
        const { id, method, params, result, error } = JSON.parse(data);
        if (method === "Runtime.exceptionThrown") tarayiciHatalari.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
        if (method === "Network.requestWillBeSent" && params.request.url.includes("/api/arama?")) {
            istekKimlikleri.set(params.requestId, new URL(params.request.url).searchParams.get("q"));
        }
        if (method === "Network.loadingFailed" && params.canceled && istekKimlikleri.has(params.requestId)) {
            iptaller.push(istekKimlikleri.get(params.requestId));
        }
        const istek = bekleyen.get(id);
        if (!istek) return;
        bekleyen.delete(id);
        clearTimeout(istek.timer);
        if (error) istek.reddet(new Error(error.message));
        else istek.tamam(result);
    };
    const gonder = (method, params = {}, sessionId) => new Promise((tamam, reddet) => {
        const id = ++sayac;
        const timer = setTimeout(() => reddet(new Error(`DevTools zaman aşımı: ${method}`)), 10_000);
        bekleyen.set(id, { tamam, reddet, timer });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const { targetId } = await gonder("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await gonder("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => gonder(method, params, sessionId);
    await cdp("Network.enable");
    await cdp("Network.setBlockedURLs", { urls: ["https://*"] });
    await cdp("Runtime.enable");
    const degerlendir = async expression => {
        const r = await cdp("Runtime.evaluate", { expression, returnByValue: true });
        assert.ok(!r.exceptionDetails, r.exceptionDetails?.exception?.description ?? expression);
        return r.result.value;
    };
    const beklenen = async ifade => {
        for (let i = 0; i < 220; i++) {
            if (await (typeof ifade === "function" ? ifade() : degerlendir(`Boolean((${ifade}))`))) return;
            await bekle(50);
        }
        const durum = await degerlendir("({ url: location.href, sayfa: document.body?.innerText.slice(0, 650) })");
        assert.fail(`Beklenen koşul oluşmadı: ${ifade}\n${JSON.stringify(durum)}\n${tarayiciHatalari.join("\n")}`);
    };
    const sec = secici => `document.querySelector(${JSON.stringify(secici)})`;
    async function tikla(secici) {
        const hedef = sec(secici);
        await beklenen(hedef);
        await degerlendir(`${hedef}.click()`);
    }
    const panel = ".arama-paneli", girdi = ".arama-cubugu input";
    const metinVar = (secici, metin) => beklenen(`${sec(secici)}?.textContent.includes(${JSON.stringify(metin)})`);
    const kapali = () => beklenen(`!${sec(panel)}`);
    const adet = n => beklenen(`document.querySelectorAll('.arama-sonuc').length === ${n}`);
    const yol = (deger, ek = "") => beklenen(`location.pathname + location.search + location.hash === ${JSON.stringify(deger + ek)}`);
    const ekran = (width, height, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    async function tus(key, windowsVirtualKeyCode, modifiers = 0) {
        await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, windowsVirtualKeyCode, modifiers });
        await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode, modifiers });
    }
    const yaz = metin => degerlendir(`(() => {
        const girdi = ${sec(girdi)};
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(girdi, ${JSON.stringify(metin)});
        girdi.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    async function aranmisPanel() {
        await tus("k", 75, 2);
        await beklenen(sec(panel));
        await yaz("otomata");
        await adet(7);
    }
    const panelFits = () => beklenen(`(() => {
        const r = ${sec(panel)}?.getBoundingClientRect();
        return r && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
            document.documentElement.scrollWidth <= innerWidth;
    })()`);

    await ekran(1440, 900);
    await cdp("Page.navigate", { url: origin + sinavYolu });
    await beklenen(`${sec(girdi)} && !${sec(girdi)}.disabled`);
    await tikla(girdi);
    await metinVar(panel, "Derslerini, konularını ve diğer çalışma içeriklerini ara.");
    await tus("Escape", 27);
    await kapali();
    await tus("k", 75, 2);
    await beklenen(`document.activeElement === ${sec(girdi)}`);
    await yaz("o");
    await metinVar(panel, "Aramak için en az 2 karakter gir.");
    await bekle(450);
    assert.equal(aramalar.length, 0);
    await yaz("ot");
    await yaz("otom");
    await bekle(100);
    assert.equal(aramalar.length, 0);
    await yaz("eski sorgu");
    await beklenen(() => aramalar.some(kayit => kayit.q === "eski sorgu"));
    await metinVar(panel, "Aranıyor");
    await yaz("otomata");
    await adet(7);
    await beklenen(() => iptaller.includes("eski sorgu"));
    await bekle(750);
    assert.deepEqual(aramalar.map(({ q }) => q), ["eski sorgu", "otomata"]);
    assert.equal(await degerlendir(`${sec(panel)}.textContent.includes('Önceki sorgu sonucu')`), false);
    await metinVar(".arama-panel-baslik", "7 sonuç");
    await metinVar('[data-tur="sinavlar"]', "15 Aralık 2026");
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('.arama-grubu')].map(grup => grup.dataset.tur)"),
        ["dersler", "konular", "testler", "ozetler", "sinavlar"]);
    await panelFits();
    if (process.env.STUDYAI_ARAMA_GORSEL) {
        const { data } = await cdp("Page.captureScreenshot", { format: "png" });
        await writeFile(process.env.STUDYAI_ARAMA_GORSEL, Buffer.from(data, "base64"));
    }
    await degerlendir("Array.from(document.querySelectorAll('.arama-kategoriler button')).find(b => b.textContent === 'Testler').click()");
    await adet(2);
    await metinVar(".arama-panel-baslik", "2 sonuç");
    assert.equal(aramalar.length, 2);
    await degerlendir("Array.from(document.querySelectorAll('.arama-kategoriler button')).find(b => b.textContent === 'Tümü').click()");
    await degerlendir(`${sec(girdi)}.focus()`);
    await tus("ArrowDown", 40);
    await tus("ArrowDown", 40);
    await tus("ArrowUp", 38);
    await metinVar(".arama-sonuc[aria-selected=true]", "Otomata Teorisi");
    await tus("Enter", 13);
    await yol(dersYolu);
    await kapali();
    await metinVar("#ders-performansi", "Ders Performansı");

    for (const [kategori, sira, hedefYol, ek, secici, gosterilen] of [
        ["konular", 1, `${dersYolu}/konular`, "?konu=alt%2F1", ".konu-alt[aria-pressed=true]", "Deterministik Sonlu Otomata"],
        ["konular", 0, `${dersYolu}/konular`, "?konu=ana", ".konu-ana-sec[aria-pressed=true]", "Sonlu Otomata"],
        ["testler", 0, `${dersYolu}/testler/${devamId}/coz`, "", "main", "İzole test sorusu"],
        ["testler", 1, `${dersYolu}/testler/${bitmisId}/sonuc`, "", "body", "Test Sonucu"],
        ["ozetler", 0, `${dersYolu}/ozet`, "?tur=konu&uzunluk=kisa&konuId=alt%2F1", "body", "Aramadan açılan kayıtlı özet."],
        ["sinavlar", 0, sinavYolu, `#sinav-${sinavId}`, `#sinav-${sinavId}`, "Otomata Teorisi"],
    ]) {
        await aranmisPanel();
        await degerlendir(`document.querySelectorAll('[data-tur=${kategori}] .arama-sonuc')[${sira}].click()`);
        await yol(hedefYol, ek);
        await kapali();
        await metinVar(secici, gosterilen);
        if (kategori === "konular" || kategori === "sinavlar") await beklenen(`document.activeElement === ${sec(secici)}`);
    }
    assert.ok(kaynakIstekleri.some(({ yol, method, params }) =>
        yol.endsWith("/ozetler") && method === "GET" && params.konuId === alt && params.uzunluk === "kisa"));
    assert.ok(kaynakIstekleri.every(({ yol, method }) => method !== "POST" || !/testler|ozetler/.test(yol)));

    await tus("k", 75, 4);
    await beklenen(sec(panel));
    await tikla(".bildirim-zil");
    await kapali();
    await beklenen(sec(".bildirim-paneli"));
    await tus("k", 75, 2);
    await beklenen(sec(panel));
    await beklenen(`!${sec(".bildirim-paneli")}`);
    await tikla("header button:has(p)");
    await kapali();
    await beklenen("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Çıkış Yap')");
    await tus("k", 75, 2);
    await beklenen(sec(panel));
    await beklenen("![...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Çıkış Yap')");
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, x: 15, y: 360 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, x: 15, y: 360 });
    await kapali();

    await tus("k", 75, 2);
    await yaz("yavaş");
    await beklenen(() => aramalar.some(kayit => kayit.q === "yavaş"));
    await tikla(".arama-temizle");
    await beklenen(() => iptaller.includes("yavaş"));
    await metinVar(panel, "Derslerini, konularını ve diğer çalışma içeriklerini ara.");
    await yaz("hata");
    await metinVar(".arama-durum", "Arama sırasında bir hata oluştu.");
    hata = false;
    await tikla(".arama-tekrar");
    await adet(7);
    await yaz("eşleşme yok");
    await metinVar(panel, "Aramana uygun sonuç bulunamadı.");
    await yaz("çok sonuç");
    await adet(25);
    await ekran(768, 650);
    await panelFits();
    await ekran(360, 560, true);
    await panelFits();
    await tus("ArrowUp", 38);
    await beklenen("document.querySelector('.arama-liste').scrollTop > 0");
    await tikla(".arama-mobil-kapat");
    await kapali();
    await tikla("[aria-label='Tema Değiştir']");
    await tikla(".arama-mobil-dugme");
    await beklenen(sec(panel));
    assert.equal(await degerlendir(`getComputedStyle(${sec(panel)}).colorScheme`), "light");
    await tikla("[aria-label='Menüyü aç']");
    await kapali();
    await tikla("[aria-label='Menüyü kapat']");
    await tikla(".arama-mobil-dugme");
    await yaz("oturum");
    await beklenen(() => aramalar.some(kayit => kayit.q === "oturum"));
    oturum = diger;
    await kapali();
    assert.equal(await degerlendir(`${sec(girdi)}.value`), "");
    await cdp("Page.navigate", { url: `${origin}${sinavYolu}?theme=light` });
    await beklenen(sec(".arama-mobil-dugme:not(:disabled)"));
    await tikla(".arama-mobil-dugme");
    await yaz("otomata");
    await metinVar(panel, "Aramana uygun sonuç bulunamadı.");
    assert.ok(aramalar.every(({ method, params }) => method === "GET" && Object.keys(params).length === 1));
    assert.deepEqual(tarayiciHatalari, []);
    console.log("Global Arama Chromium senaryoları başarılı.");
} finally {
    if (oncekiApi === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = oncekiApi;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 999999, method: "Browser.close" }));
    if (chromium && chromium.exitCode === null) {
        const cikis = new Promise(tamam => chromium.once("exit", tamam));
        chromium.kill();
        await Promise.race([cikis, bekle(3000)]);
    }
    ws?.close();
    vite?.httpServer?.closeAllConnections();
    await vite?.close();
    assert.ok(resolve(profil).startsWith(kok + sep));
    await rm(profil, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
