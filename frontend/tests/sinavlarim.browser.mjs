import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { setTimeout as bekle } from "node:timers/promises";
import { createServer } from "vite";

const kok = resolve(process.cwd());
const profil = await mkdtemp(join(kok, ".sinavlarim-browser-"));
const dersler = [
    { _id: "111111111111111111111111", dersAdi: "Işık ve Ölçüm", simge: "desktop" },
    { _id: "222222222222222222222222", dersAdi: "İstatistik", simge: "desktop" },
];
const sinavlar = [];
const gonderilenler = [];
let dersVar = true, hata = "", sira = 0, vite, browser, ws;

const apiTaklidi = {
    name: "sinavlarim-test-api",
    transformIndexHtml() {
        return [{ tag: "script", injectTo: "head-prepend", children: `(() => {
            localStorage.setItem('studyai-theme', new URLSearchParams(location.search).get('theme') || 'dark');
            let testAni = '2026-12-31T19:00:00Z';
            const GercekTarih = Date;
            window.Date = class extends GercekTarih {
                constructor(...args) { super(...(args.length ? args : [testAni])); }
                static now() { return GercekTarih.parse(testAni); }
            };
            window.sinavTestAniniDegistir = (an) => { testAni = an; window.dispatchEvent(new Event('focus')); };
        })();` }];
    },
    configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
            if (!req.url.startsWith("/api/")) return next();
            const [kaynak, id] = req.url.slice(5).split("/");
            const yanit = (durum, veri) => {
                res.writeHead(durum, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(veri));
            };
            if (req.url === "/api/auth/profil") return yanit(200, { kullanici: { id: dersler[0]._id, kullaniciAdi: "Test Öğrencisi", email: "test@example.test" } });
            if (kaynak !== "sinavlar") return yanit(404, { hata: "Uç nokta bulunamadı." });
            if (hata === req.method) {
                hata = "";
                return yanit(503, { hata: "Geçici hata." });
            }
            if (req.method === "GET") return yanit(200, { sinavlar, dersler: dersVar ? dersler : [] });
            if (req.method === "DELETE") {
                sinavlar.splice(sinavlar.findIndex(sinav => sinav._id === id), 1);
                return yanit(200, { mesaj: "Sınav başarıyla silindi." });
            }
            let govde = "";
            for await (const parca of req) govde += parca;
            const veri = JSON.parse(govde);
            gonderilenler.push(veri);
            await bekle(120);
            const sinav = { _id: id ?? String(++sira), ...veri };
            if (id) sinavlar[sinavlar.findIndex(kayit => kayit._id === id)] = sinav;
            else sinavlar.push(sinav);
            return yanit(id ? 200 : 201, { sinav, mesaj: id ? "Sınav başarıyla güncellendi." : "Sınav başarıyla oluşturuldu." });
        });
    },
};

const oncekiApi = process.env.VITE_API_BASE_URL;
try {
    let chrome;
    for (const yol of [process.env.STUDYAI_TEST_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].filter(Boolean)) {
        try { await access(yol); chrome = yol; break; } catch { /* Sonraki kurulu tarayıcı. */ }
    }
    assert.ok(chrome, "Kurulu Chromium bulunamadı.");
    process.env.VITE_API_BASE_URL = "/api";
    vite = await createServer({ plugins: [apiTaklidi], server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "error" });
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-component-update",
        "--disable-sync", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profil}`, "about:blank"],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const url = await new Promise((ok, fail) => {
        const zaman = setTimeout(() => fail(new Error("Chromium başlatılamadı.")), 15_000);
        browser.once("error", error => { clearTimeout(zaman); fail(error); });
        browser.stderr.on("data", (data) => {
            const eslesme = String(data).match(/DevTools listening on (ws:\/\/[^\s]+)/);
            if (eslesme) { clearTimeout(zaman); ok(eslesme[1]); }
        });
    });
    ws = new WebSocket(url);
    await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
    const bekleyen = new Map(), hatalar = [];
    let sayac = 0;
    ws.onmessage = ({ data }) => {
        const mesaj = JSON.parse(data);
        if (mesaj.method === "Runtime.exceptionThrown") hatalar.push(mesaj.params.exceptionDetails.text);
        const istek = bekleyen.get(mesaj.id);
        if (istek) {
            bekleyen.delete(mesaj.id);
            clearTimeout(istek.zaman);
            if (mesaj.error) istek.fail(new Error(mesaj.error.message));
            else istek.ok(mesaj.result);
        }
    };
    const gonder = (method, params = {}, sessionId) => new Promise((ok, fail) => {
        const id = ++sayac;
        const zaman = setTimeout(() => { bekleyen.delete(id); fail(new Error(`DevTools zaman aşımı ${method}`)); }, 10_000);
        bekleyen.set(id, { ok, fail, zaman });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const { targetId } = await gonder("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await gonder("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => gonder(method, params, sessionId);
    await cdp("Network.enable");
    await cdp("Network.setBlockedURLs", { urls: ["https://*"] });
    await cdp("Runtime.enable");
    const degerlendir = async (expression) => {
        const sonuc = await cdp("Runtime.evaluate", { expression, returnByValue: true });
        if (sonuc.exceptionDetails) throw new Error(sonuc.exceptionDetails.exception?.description ?? sonuc.exceptionDetails.text);
        return sonuc.result.value;
    };
    const beklenen = async (ifade) => {
        for (let i = 0; i < 100; i++) {
            if (await degerlendir(`Boolean(${ifade})`)) return;
            await bekle(100);
        }
        throw new Error(`Arayüz bekleme sınırı ${ifade}`);
    };
    const ac = (tema = "dark") => cdp("Page.navigate", { url: `${origin}/panel/sinavlarim?theme=${tema}` });
    const tikla = (secici) => degerlendir(`document.querySelector(${JSON.stringify(secici)}).click()`);
    const dugme = (metin, kapsam = ".sinavlar-sayfa") => degerlendir(`[...document.querySelectorAll(${JSON.stringify(`${kapsam} button`)})].find(e => e.textContent.trim() === ${JSON.stringify(metin)}).click()`);
    const yaz = (secici, deger) => degerlendir(`(() => {
        const el = document.querySelector(${JSON.stringify(secici)});
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(deger)});
        el.dispatchEvent(new Event(el.matches('select') ? 'change' : 'input', { bubbles: true }));
    })()`);
    const ekranBoyutu = (width, height, mobile = false) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
    const sayfa = "document.querySelector('.sinavlar-sayfa')";
    const kartAdedi = (adet) => beklenen(`${sayfa}?.querySelectorAll('article').length === ${adet}`);
    const istatistik = () => degerlendir("[...document.querySelectorAll('.sinav-istatistik dd')].map(e => Number(e.textContent))");
    const metinVar = (metin) => beklenen(`${sayfa}?.innerText.includes(${JSON.stringify(metin)})`);
    const acikModal = "document.querySelector('dialog[open]')";

    await ekranBoyutu(1440, 950);
    dersVar = false;
    await ac();
    await beklenen(`${sayfa}?.querySelector('a[href="/panel/dersler/yeni"]')`);
    dersVar = true;
    await ac();
    await metinVar("İlk Sınavını Ekle");
    assert.deepEqual(await istatistik(), [0, 0, 0, 0]);
    assert.equal(await degerlendir("document.querySelector('.sinav-takvim-gun[aria-current=date]').textContent.trim()"), "31");
    await dugme("İlk Sınavını Ekle");
    await beklenen(acikModal);
    assert.equal(await degerlendir("document.activeElement.id"), "sinav-ders");
    assert.equal(await degerlendir("document.body.style.overflow"), "hidden");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await beklenen(`!${acikModal}`);
    assert.equal(await degerlendir("document.activeElement.textContent.trim()"), "İlk Sınavını Ekle");

    await dugme("Yeni Sınav Ekle");
    await dugme("Sınav Oluştur", "dialog");
    await beklenen("document.querySelector('#sinav-ders[aria-invalid=true]')");
    await yaz("#sinav-ders", dersler[0]._id);
    await yaz("#sinav-tarih", "31.02.2026");
    await dugme("Sınav Oluştur", "dialog");
    await metinVar("Geçerli bir tarih gir");
    await yaz("#sinav-tarih", "31.12.2026");
    await yaz("#sinav-notlar", "Derslik 42");
    await yaz("dialog select[name=hatirlaticiGun]", "3");
    hata = "POST";
    await dugme("Sınav Oluştur", "dialog");
    await metinVar("İşlem sırasında bir sorun oluştu.");
    assert.equal(await degerlendir("document.querySelector('#sinav-notlar').value"), "Derslik 42");
    await degerlendir("(() => { const form = document.querySelector('dialog form'); form.requestSubmit(); form.requestSubmit(); })()");
    await metinVar("Sınav başarıyla oluşturuldu.");
    assert.equal(gonderilenler.length, 1);
    assert.deepEqual(gonderilenler[0], { dersId: dersler[0]._id, tur: "vize", tarih: "2026-12-31", saat: "", notlar: "Derslik 42", hatirlaticiAktif: true, hatirlaticiGun: 3 });
    assert.deepEqual(await istatistik(), [1, 1, 1, 0]);
    await tikla(".sinav-karti summary");
    await metinVar("Derslik 42");
    assert.equal(await degerlendir("document.querySelector('.sinav-karti a').getAttribute('href')"), `/dersler/${dersler[0]._id}`);

    await dugme("Yeni Sınav Ekle");
    await yaz("#sinav-ders", dersler[1]._id);
    await tikla("label.sinav-tur-secimi:has([value=final]) span");
    await yaz("#sinav-saat", "08:00");
    await tikla("#sinav-hatirlatici");
    assert.equal(await degerlendir("!!document.querySelector('dialog select[name=hatirlaticiGun]')"), false);
    await dugme("Sınav Oluştur", "dialog");
    await kartAdedi(2);
    assert.equal(await degerlendir("document.querySelector('.sinav-en-yakin h3').textContent"), "İstatistik");
    assert.equal(await degerlendir("document.querySelectorAll('.sinav-takvim-gundem li').length"), 2);
    assert.equal(gonderilenler[1].hatirlaticiGun, null);

    await yaz("input[type=search]", "ISIK VE OLCUM");
    await kartAdedi(1);
    assert.deepEqual(await istatistik(), [2, 2, 2, 0]);
    await yaz("select[aria-label='Sınav türüne göre filtrele']", "final");
    await metinVar("Aramana ve filtrelerine uyan sınav bulunamadı.");
    await yaz("select[aria-label='Sınav türüne göre filtrele']", "");
    await yaz("input[type=search]", "");
    await yaz("select[aria-label='Derse göre filtrele']", dersler[0]._id);
    await kartAdedi(1);
    await tikla("article .sinav-islemler > button");
    await dugme("Düzenle");
    assert.equal(await degerlendir("document.querySelector('#sinav-tarih').value"), "31.12.2026");
    assert.equal(await degerlendir("document.querySelector('#sinav-notlar').value"), "Derslik 42");
    await yaz("#sinav-tarih", "01.01.2027");
    await dugme("Vazgeç", "dialog");
    await metinVar("Vize · 31 Aralık 2026");
    await tikla("article .sinav-islemler > button");
    await dugme("Düzenle");
    await yaz("#sinav-tarih", "01.01.2027");
    await dugme("Değişiklikleri Kaydet", "dialog");
    await metinVar("Sınav başarıyla güncellendi.");
    await metinVar("Ocak 2027");
    assert.equal(await degerlendir("document.querySelectorAll('.sinav-takvim-gundem li').length"), 1);
    await tikla("[aria-label='Önceki ay']");
    await metinVar("Aralık 2026");

    await degerlendir("window.sinavTestAniniDegistir('2026-12-31T21:00:00Z')");
    await beklenen("document.querySelector('.sinav-istatistik:last-child dd').textContent === '1'");
    assert.deepEqual(await istatistik(), [2, 1, 1, 1]);
    await yaz("select[aria-label='Derse göre filtrele']", "");
    await dugme("Geçmiş (1)");
    await metinVar("Geçmiş Sınav");
    await tikla("article .sinav-islemler > button");
    await dugme("Sil");
    await dugme("Vazgeç", "dialog");
    await kartAdedi(1);
    await tikla("article .sinav-islemler > button");
    await dugme("Sil");
    await dugme("Sınavı Sil", "dialog");
    await metinVar("Sınav başarıyla silindi.");
    assert.deepEqual(await istatistik(), [1, 1, 1, 0]);
    assert.equal(await degerlendir("document.querySelector('.sinav-takvim-gun.sinavli')"), null);

    await ekranBoyutu(390, 650, true);
    await ac("light");
    await kartAdedi(1);
    await dugme("Yeni Sınav Ekle");
    await beklenen(acikModal);
    assert.ok(await degerlendir(`(() => {
        const d = ${acikModal}, govde = d.querySelector('.sinav-modal-govde'), alt = d.querySelector('footer');
        return document.documentElement.scrollWidth <= innerWidth && d.getBoundingClientRect().width < innerWidth &&
            govde.scrollHeight > govde.clientHeight && alt.getBoundingClientRect().bottom <= innerHeight &&
            getComputedStyle(d).colorScheme === 'light';
    })()`));
    assert.deepEqual(hatalar, []);
    console.log("Sınavlarım Chromium senaryoları başarılı.");
} finally {
    if (oncekiApi === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = oncekiApi;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 999_999, method: "Browser.close" }));
    if (browser && browser.exitCode === null) {
        const cikis = new Promise(ok => browser.once("exit", ok));
        browser.kill();
        await Promise.race([cikis, bekle(3_000)]);
    }
    ws?.close();
    vite?.httpServer?.closeAllConnections();
    await vite?.close();
    assert.ok(resolve(profil).startsWith(kok + sep));
    await rm(profil, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
