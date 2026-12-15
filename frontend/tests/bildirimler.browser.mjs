import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { setTimeout as bekle } from "node:timers/promises";
import { createServer } from "vite";

const kok = resolve(process.cwd());
const profil = await mkdtemp(join(kok, ".bildirim-browser-"));
const kisi = "1".repeat(24), diger = "2".repeat(24), dersId = "3".repeat(24);
const sinavId = "4".repeat(24), planId = "5".repeat(24);
const ders = { _id: dersId, dersAdi: "Matematik", materyallerOnaylandi: true, simge: "desktop" };
const ornek = [
    { _id: "6".repeat(24), tur: "sinav", kaynakId: sinavId, baslik: "Yarın sınavın var!", mesaj: "Final sınavını unutma.", tarih: "2026-12-04" },
    { _id: "7".repeat(24), tur: "kart_tekrari", kaynakId: dersId, baslik: "Bugünkü tekrarların hazır", mesaj: "2 kart tekrar edilmeyi bekliyor." },
    { _id: "8".repeat(24), tur: "calisma_plani", kaynakId: planId, baslik: "Çalışma planın seni bekliyor", mesaj: "Türev · 2 adım kaldı." },
].map(kayit => ({ dersId, dersAdi: ders.dersAdi, tarih: "2026-12-03", okundu: false, ...kayit }));
let kullanici = kisi, listeSahibi = kisi, kayitlar = structuredClone(ornek), senkronHatasi = false, yazmaHatasi = false;
let senkronBekleme = 700, senkronSayisi = 0, bildirimYazmalari = [], digerIstekler = [];
let vite, chromium, ws;
const yanit = (res, veri, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(veri));
};
const liste = () => ({ kullaniciId: listeSahibi, bildirimler: kayitlar, okunmamisSayisi: kayitlar.filter(kayit => !kayit.okundu).length });
const apiTaklidi = {
    name: "bildirim-test-api",
    transformIndexHtml() {
        return [{ tag: "script", injectTo: "head-prepend", children: `(() => {
            localStorage.setItem('studyai-theme', new URLSearchParams(location.search).get('theme') || 'dark');
            const GercekTarih = Date;
            let an = '2026-12-03T19:00:00Z';
            window.Date = class extends GercekTarih {
                constructor(...args) { super(...(args.length ? args : [an])); }
                static now() { return GercekTarih.parse(an); }
            };
            window.bildirimTestAni = (yeniAn, odak = true) => {
                an = yeniAn;
                if (odak) window.dispatchEvent(new Event('focus'));
            };
        })();` }];
    },
    configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
            const { pathname } = new URL(req.url, "http://127.0.0.1");
            if (!pathname.startsWith("/api/")) return next();
            if (pathname === "/api/auth/profil") return yanit(res, { kullanici: { id: kullanici, kullaniciAdi: "Test Öğrencisi" } });
            if (pathname === "/api/auth/cikis") return yanit(res, {});
            if (pathname === "/api/bildirimler/senkronize" && req.method === "POST") {
                senkronSayisi++;
                await bekle(senkronBekleme);
                return senkronHatasi ? yanit(res, { hata: "Geçici hata." }, 503) : yanit(res, liste());
            }
            if (pathname.startsWith("/api/bildirimler/")) {
                let govde = "";
                for await (const parca of req) govde += parca;
                const [, , , id] = pathname.split("/");
                const okundu = JSON.parse(govde).okundu;
                bildirimYazmalari.push({ id, okundu, method: req.method });
                if (yazmaHatasi) return yanit(res, { hata: "Geçici hata." }, 503);
                kayitlar = kayitlar.map(kayit => id === "tumu-okundu" || id === kayit._id
                    ? { ...kayit, okundu: id === "tumu-okundu" || okundu } : kayit);
                return yanit(res, liste());
            }
            digerIstekler.push([req.method, pathname]);
            if (pathname === "/api/sinavlar") return yanit(res, { dersler: [ders], sinavlar: [
                { _id: sinavId, dersId, tur: "final", tarih: "2026-12-04" },
            ] });
            if (pathname === `/api/dersler/${dersId}`) return yanit(res, { ders });
            if (pathname.endsWith("/genel-bakis")) return yanit(res, { genelHakimiyet: { yuzde: null } });
            if (pathname.endsWith("/calisma-kartlari/tekrarlar")) {
                return yanit(res, { kartlar: [], tamamlanan: 0, bekleyen: 0, toplam: 0 });
            }
            if (pathname === `/api/calisma-planlari/${planId}`) return yanit(res, {
                plan: { _id: planId, dersId, dersAdi: ders.dersAdi, konuAdi: "Türev", gun: "2026-12-03",
                    gorevler: [], yuzde: 0, durum: "devam_ediyor", aktif: true, toplam: 0, tamamlanan: 0 },
            });
            return yanit(res, { hata: "Kayıt bulunamadı." }, 404);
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
    let tarayiciCiktisi = "";
    const url = await new Promise((tamam, reddet) => {
        const timer = setTimeout(() => reddet(new Error(`Chromium başlatılamadı: ${tarayiciCiktisi}`)), 15_000);
        chromium.once("error", hata => { clearTimeout(timer); reddet(hata); });
        chromium.stderr.on("data", veri => {
            tarayiciCiktisi = (tarayiciCiktisi + veri).slice(-4000);
            const eslesme = tarayiciCiktisi.match(/DevTools listening on (ws:\/\/[^\s]+)/);
            if (eslesme) { clearTimeout(timer); tamam(eslesme[1]); }
        });
    });
    ws = new WebSocket(url);
    await new Promise((tamam, reddet) => { ws.onopen = tamam; ws.onerror = reddet; });
    const bekleyen = new Map(), hatalar = [];
    let sayac = 0;
    ws.onmessage = ({ data }) => {
        const { id, method, params, result, error } = JSON.parse(data);
        if (method === "Runtime.exceptionThrown") hatalar.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
        const istek = bekleyen.get(id);
        if (!istek) return;
        bekleyen.delete(id);
        clearTimeout(istek.timer);
        if (error) istek.reddet(new Error(error.message));
        else istek.tamam(result);
    };
    const gonder = (method, params = {}, sessionId) => new Promise((tamam, reddet) => {
        const id = ++sayac;
        const timer = setTimeout(() => reddet(new Error(`DevTools zaman aşımı: ${method}\n${tarayiciCiktisi}`)), 10_000);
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
        const yanit = await cdp("Runtime.evaluate", { expression, returnByValue: true });
        assert.ok(!yanit.exceptionDetails, yanit.exceptionDetails?.exception?.description ?? expression);
        return yanit.result.value;
    };
    const beklenen = async ifade => {
        for (let i = 0; i < 240; i++) {
            if (await degerlendir(`Boolean((${ifade}))`)) return;
            await bekle(50);
        }
        const durum = await degerlendir("({ url: location.href, sayfa: document.body?.innerText.slice(0, 500) })");
        assert.fail(`Beklenen koşul oluşmadı: ${ifade}\n${JSON.stringify(durum)}\n${hatalar.join("\n")}`);
    };
    const sec = secici => `document.querySelector(${JSON.stringify(secici)})`;
    const tikla = async secici => {
        const hedef = sec(secici);
        await beklenen(`Boolean(${hedef})`);
        await degerlendir(`${hedef}.click()`);
    };
    const metin = (secici, icerik) => beklenen(`${sec(secici)}?.textContent.includes(${JSON.stringify(icerik)})`);
    const secenek = deger => degerlendir(`(() => {
        const filtre = document.querySelector('.bildirim-filtre select');
        filtre.value = ${JSON.stringify(deger)};
        filtre.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    const tus = async (key, windowsVirtualKeyCode) => {
        await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, windowsVirtualKeyCode });
        await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode });
    };
    const ekran = (width, height, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    const panel = ".bildirim-paneli";
    const kapali = () => beklenen(`!${sec(panel)}`);
    const kartAdedi = adet => beklenen(`document.querySelectorAll('.bildirim-karti').length === ${adet}`);
    const rozet = sayi => sayi ? metin(".bildirim-rozet", String(sayi)) : beklenen("!document.querySelector('.bildirim-rozet')");
    const yoklama = () => beklenen(`(() => {
        const r = ${sec(panel)}?.getBoundingClientRect();
        return r && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    })()`);
    const yol = (pathname, hash = "") => beklenen(`location.pathname === ${JSON.stringify(pathname)} && location.hash === ${JSON.stringify(hash)}`);

    await ekran(1440, 900);
    await cdp("Page.navigate", { url: `${origin}/panel/sinavlarim` });
    await beklenen(`document.querySelector('.bildirim-zil[aria-disabled="false"]')`);
    await tikla(".bildirim-zil");
    await beklenen("document.querySelector('.bildirim-yukleniyor')");
    await kartAdedi(3);
    await rozet(3);
    await yoklama();
    assert.equal(senkronSayisi, 1);
    assert.equal(bildirimYazmalari.length, 0);
    assert.equal(await degerlendir("document.activeElement.getAttribute('aria-label')"), "Bildirimleri kapat");
    await metin(".bildirim-karti time", "4 Aralık 2026");
    if (process.env.STUDYAI_BILDIRIM_GORSEL) {
        const { data } = await cdp("Page.captureScreenshot", { format: "png" });
        await writeFile(process.env.STUDYAI_BILDIRIM_GORSEL, Buffer.from(data, "base64"));
    }
    await tus("Escape", 27);
    await kapali();
    assert.equal(await degerlendir("document.activeElement.className"), "bildirim-zil");
    await tikla(".bildirim-zil");
    await tikla(".bildirim-zil");
    await kapali();
    await tikla(".bildirim-zil");
    // Panel dışındaki bir noktaya gerçek işaretçi girdisi gönderilir.
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, x: 330, y: 140 });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, x: 330, y: 140 });
    await kapali();
    await tikla("header button:has(p)");
    await metin("header button:has(svg):not([aria-label]) + div", "Çıkış Yap");
    await tikla(".bildirim-zil");
    assert.equal(await degerlendir("document.querySelector('header button[aria-label=\"Bildirimleri kapat\"]') !== null"), true);
    assert.equal(await degerlendir("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Çıkış Yap')"), false);

    await tikla('[role="tab"][aria-selected="true"]');
    await degerlendir('document.querySelector(\'[role="tab"][aria-selected="true"]\').focus()');
    await tus("ArrowRight", 39);
    await metin('[role="tab"][aria-selected="true"]', "Okunmamış");
    await secenek("sinav");
    await kartAdedi(1);
    assert.equal(senkronSayisi, 1);
    yazmaHatasi = true;
    await tikla(".bildirim-karti button[aria-label^='Okundu']");
    await metin(".bildirim-hata", "Okunma durumu güncellenemedi.");
    await rozet(3);
    await kartAdedi(1);
    yazmaHatasi = false;
    await tikla(".bildirim-hata button");
    await rozet(2);
    await metin(".bildirim-bos", "Bu bildirim türünde gösterilecek kayıt yok.");
    await tikla('[role="tab"][aria-selected="false"]');
    await kartAdedi(1);
    await tikla(".bildirim-karti button[aria-label^='Okunmadı']");
    await rozet(3);
    await tikla(".bildirim-karti .bildirim-hedef");
    await yol("/panel/sinavlarim", `#sinav-${sinavId}`);
    await beklenen(`document.activeElement.id === "sinav-${sinavId}"`);
    await kapali();
    await rozet(2);

    await tikla(".bildirim-zil");
    await secenek("kart_tekrari");
    await tikla(".bildirim-hedef");
    await yol(`/dersler/${dersId}/tekrarlar`);
    await rozet(1);
    await tikla(".bildirim-zil");
    await secenek("calisma_plani");
    await tikla(".bildirim-hedef");
    await yol(`/panel/calisma-plani/${planId}`);
    await rozet(0);
    await tikla(".bildirim-zil");
    await tikla('[role="tab"][aria-selected="false"]');
    await metin(".bildirim-bos", "Okunmamış bildirimin yok.");

    senkronBekleme = 30;
    const oncekiSenkron = senkronSayisi;
    await degerlendir(`for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('studyai:bildirim-guncelle'))`);
    for (let i = 0; i < 100 && senkronSayisi === oncekiSenkron; i++) await bekle(50);
    await bekle(1000);
    assert.equal(senkronSayisi, oncekiSenkron + 1);
    assert.ok(digerIstekler.some(([, kaynak]) => kaynak.endsWith("/calisma-kartlari/tekrarlar")));
    assert.ok(digerIstekler.some(([, kaynak]) => kaynak === `/api/calisma-planlari/${planId}`));

    kayitlar = structuredClone(ornek);
    await degerlendir("window.bildirimTestAni('2026-12-03T21:00:00Z')");
    await rozet(3);
    await tikla(".bildirim-ozet button");
    await rozet(0);
    assert.ok(kayitlar.every(kayit => kayit.okundu));
    assert.ok(bildirimYazmalari.every(({ method }) => method === "PATCH"));

    kayitlar = structuredClone(ornek);
    await degerlendir("window.bildirimTestAni('2026-12-03T21:02:00Z')");
    await rozet(3);
    senkronHatasi = true;
    await degerlendir("window.bildirimTestAni('2026-12-03T21:04:00Z')");
    await metin(".bildirim-hata", "Bildirimler yüklenemedi.");
    await rozet(3);
    senkronHatasi = false;
    await tikla(".bildirim-hata button");
    await beklenen("!document.querySelector('.bildirim-hata')");

    await secenek("");
    kayitlar = Array.from({ length: 18 }, (_, i) => ({ ...ornek[i % 3], _id: (i + 30).toString(16).padStart(24, "0") }));
    await degerlendir("window.bildirimTestAni('2026-12-03T21:06:00Z')");
    await kartAdedi(18);
    await ekran(768, 700);
    await yoklama();
    await ekran(360, 540, true);
    await yoklama();
    assert.ok(await degerlendir(`(() => {
        const liste = document.querySelector('.bildirim-liste');
        liste.scrollTop = liste.scrollHeight;
        return liste.scrollTop > 0 && document.documentElement.scrollWidth <= innerWidth;
    })()`));
    await tikla("button[aria-label='Tema Değiştir']");
    assert.equal(await degerlendir(`getComputedStyle(${sec(panel)}).colorScheme`), "light");

    listeSahibi = diger;
    kayitlar = [];
    await degerlendir("window.bildirimTestAni('2026-12-03T21:08:00Z')");
    await metin(".bildirim-hata", "Bildirimler yüklenemedi.");
    await rozet(0);
    await kartAdedi(0);
    kullanici = diger;
    await cdp("Page.navigate", { url: `${origin}/panel/sinavlarim?theme=light` });
    await beklenen('document.querySelector(\'.bildirim-zil[aria-disabled="false"]\')');
    await tikla(".bildirim-zil");
    await metin(".bildirim-bos", "Şu anda bildirimin yok.");
    assert.deepEqual(hatalar, []);
    console.log("Bildirim Chromium senaryoları başarılı.");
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
