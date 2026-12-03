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
            if (req.url === "/api/bildirimler/senkronize") return yanit(200, { kullaniciId: dersler[0]._id, bildirimler: [], okunmamisSayisi: 0 });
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
        "--disable-sync", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${profil}`, "about:blank",
        ...(process.env.STUDYAI_TEST_BROWSER_NO_SANDBOX === "1" ? ["--no-sandbox"] : [])],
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
        if (mesaj.method === "Runtime.exceptionThrown") {
            const { exception, text } = mesaj.params.exceptionDetails;
            hatalar.push(exception?.description ?? text);
        }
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
        const durum = await degerlendir("({ path: location.pathname, metin: document.body?.innerText.slice(0, 300) })");
        throw new Error(`Arayüz bekleme sınırı ${ifade} ${JSON.stringify({ durum, hatalar })}`);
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
    const tus = async (key, windowsVirtualKeyCode) => {
        for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode });
    };
    const tarihDugmesi = "[aria-label='Takvimden tarih seç']";
    const tarihGun = (tarih) => `#sinav-tarih-takvim [data-tarih='${tarih}']`;
    const hatirlatmaDugmesi = "dialog button[name=hatirlaticiGun]";
    const formYerlesimi = () => degerlendir(`(() => {
        const d = ${acikModal}, govde = d.querySelector('.sinav-modal-govde');
        return [...['#sinav-saat', '#sinav-notlar', '.sinav-hatirlatici', 'footer'].map(s => d.querySelector(s).getBoundingClientRect().top),
            d.getBoundingClientRect().height, govde.scrollHeight, govde.scrollTop];
    })()`);
    const panelGorunur = (id) => degerlendir(`(() => {
        const d = ${acikModal}, p = document.getElementById(${JSON.stringify(id)});
        const modal = d.getBoundingClientRect(), kutu = p.getBoundingClientRect();
        return getComputedStyle(p).position === 'fixed' && kutu.left >= modal.left && kutu.right <= modal.right &&
            kutu.top >= modal.top && kutu.bottom <= modal.bottom &&
            p.contains(document.elementFromPoint(kutu.left + kutu.width / 2, kutu.top + kutu.height / 2));
    })()`);
    const anaTakvim = ".sinavlar-sayfa > .sinav-iki-sutun [aria-labelledby='sinav-takvimi-baslik']";
    const takvimRengi = (durum) => degerlendir(`getComputedStyle(document.querySelector(${JSON.stringify(`${anaTakvim} ${durum}`)})).backgroundColor`);

    await ekranBoyutu(1440, 950);
    dersVar = false;
    await ac();
    await beklenen(`${sayfa}?.querySelector('a[href="/panel/dersler/yeni"]')`);
    dersVar = true;
    await ac();
    await metinVar("İlk Sınavını Ekle");
    assert.deepEqual(await istatistik(), [0, 0, 0, 0]);
    assert.equal(await degerlendir("document.querySelector('.sinav-takvim-gun[aria-current=date]').textContent.trim()"), "31");
    const bugunRengi = await takvimRengi("[aria-current=date]");
    assert.equal(bugunRengi, "rgb(81, 60, 221)");
    await tikla(`${anaTakvim} [aria-label='Sonraki ay']`);
    await metinVar("Ocak 2027");
    assert.notEqual(await takvimRengi("[aria-pressed=true]"), bugunRengi);
    await tikla(`${anaTakvim} .sinav-takvim-gun:nth-of-type(5)`);
    assert.notEqual(await takvimRengi("[aria-pressed=true]"), bugunRengi);
    await tikla(`${anaTakvim} [aria-label='Önceki ay']`);
    assert.equal(await takvimRengi("[aria-current=date]"), bugunRengi);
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
    await tikla("#sinav-ders");
    await beklenen("document.activeElement.getAttribute('role') === 'combobox'");
    await yaz("dialog [role=combobox]", "ISIK VE OLCUM");
    await beklenen("document.querySelectorAll('#sinav-ders-listesi [role=option]').length === 1");
    await tus("ArrowDown", 40);
    assert.equal(await degerlendir("document.activeElement.getAttribute('aria-activedescendant')"), `sinav-ders-secenek-${dersler[0]._id}`);
    await tus("Enter", 13);
    await beklenen("!document.querySelector('#sinav-ders-listesi') && document.activeElement.id === 'sinav-ders'");
    await yaz("#sinav-tarih", "31.02.2026");
    await dugme("Sınav Oluştur", "dialog");
    await metinVar("Geçerli bir tarih gir");
    const olusturmaYerlesimi = await formYerlesimi();
    await tikla(tarihDugmesi);
    assert.deepEqual(await formYerlesimi(), olusturmaYerlesimi);
    assert.ok(await panelGorunur("sinav-tarih-takvim"));
    await beklenen("document.activeElement.dataset.tarih === '2026-12-31'");
    await tus("ArrowRight", 39);
    await beklenen("document.activeElement.dataset.tarih === '2027-01-01'");
    await tus("Escape", 27);
    await beklenen(`${acikModal} && !document.querySelector('#sinav-tarih-takvim') && document.activeElement.getAttribute('aria-label') === 'Takvimden tarih seç'`);
    await tikla(tarihDugmesi);
    await degerlendir("document.querySelector('#sinav-notlar').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
    await beklenen("!document.querySelector('#sinav-tarih-takvim')");
    await tikla(tarihDugmesi);
    await yaz("#sinav-tarih-takvim [aria-label=Yıl]", "2040");
    await degerlendir("document.querySelector('#sinav-tarih-takvim [aria-label=Yıl]').focus()");
    await tus("Enter", 13);
    await yaz("#sinav-tarih-takvim [aria-label=Ay]", "02");
    await tikla(tarihGun("2040-02-29"));
    assert.equal(await degerlendir("document.querySelector('#sinav-tarih').value"), "29.02.2040");
    await tikla(tarihDugmesi);
    await dugme("Bugün", "#sinav-tarih-takvim");
    assert.equal(await degerlendir("document.querySelector('#sinav-tarih').value"), "31.12.2026");
    await yaz("#sinav-notlar", "Derslik 42");
    await tikla(hatirlatmaDugmesi);
    assert.ok(await panelGorunur("sinav-hatirlatma-secenekleri"));
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('#sinav-hatirlatma-secenekleri [role=option]')].map(e => e.textContent.trim())"),
        ["Sınav günü", "1 gün önce", "3 gün önce", "1 hafta önce"]);
    await beklenen("document.activeElement.getAttribute('aria-selected') === 'true'");
    await tus("ArrowDown", 40);
    await beklenen("document.activeElement.textContent.trim() === '3 gün önce'");
    await tus("Enter", 13);
    await beklenen("!document.querySelector('#sinav-hatirlatma-secenekleri') && document.activeElement.name === 'hatirlaticiGun'");
    hata = "POST";
    await dugme("Sınav Oluştur", "dialog");
    await metinVar("İşlem sırasında bir sorun oluştu.");
    assert.equal(await degerlendir("document.querySelector('#sinav-notlar').value"), "Derslik 42");
    await degerlendir("(() => { const form = document.querySelector('dialog form'); form.requestSubmit(); form.requestSubmit(); })()");
    await metinVar("Sınav başarıyla oluşturuldu.");
    assert.equal(gonderilenler.length, 1);
    assert.deepEqual(gonderilenler[0], { dersId: dersler[0]._id, tur: "vize", tarih: "2026-12-31", saat: "", notlar: "Derslik 42", hatirlaticiGun: 3 });
    assert.deepEqual(await istatistik(), [1, 1, 1, 0]);
    await tikla(".sinav-karti summary");
    await metinVar("Derslik 42");
    assert.equal(await degerlendir("document.querySelector('.sinav-karti a').getAttribute('href')"), `/dersler/${dersler[0]._id}`);

    await dugme("Yeni Sınav Ekle");
    await tikla("#sinav-ders");
    await yaz("dialog [role=combobox]", "yok");
    await metinVar("Aramana uygun ders bulunamadı.");
    await degerlendir("document.querySelector('#sinav-saat').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
    await beklenen("!document.querySelector('#sinav-ders-listesi')");
    await tikla("#sinav-ders");
    await tikla(`#sinav-ders-secenek-${dersler[1]._id}`);
    await tikla("label.sinav-tur-secimi:has([value=final]) span");
    await yaz("#sinav-saat", "08:00");
    await metinVar("Sınavından seçtiğin süre önce sistem içi bildirim alırsın.");
    assert.ok(await degerlendir("!document.querySelector('dialog [role=switch]')"));
    assert.equal(await degerlendir(`document.querySelector(${JSON.stringify(hatirlatmaDugmesi)}).value`), "1");
    await dugme("Sınav Oluştur", "dialog");
    await kartAdedi(2);
    assert.equal(await degerlendir("document.querySelector('.sinav-en-yakin h3').textContent"), "İstatistik");
    assert.equal(await degerlendir("document.querySelectorAll('.sinav-takvim-gundem li').length"), 2);
    assert.ok(await degerlendir("document.querySelector('.sinav-takvim-gun[aria-current=date].sinavli .sinav-takvim-nokta') !== null"));
    assert.equal(gonderilenler[1].hatirlaticiGun, 1);
    assert.equal(Object.hasOwn(gonderilenler[1], "hatirlaticiAktif"), false);
    await tikla("article .sinav-islemler > button");
    await dugme("Düzenle");
    assert.equal(await degerlendir("document.querySelector('#sinav-saat').value"), "08:00");
    assert.equal(await degerlendir(`document.querySelector(${JSON.stringify(hatirlatmaDugmesi)}).value`), "1");
    await dugme("Vazgeç", "dialog");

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
    assert.equal(await degerlendir("document.querySelector('#sinav-ders-deger').textContent"), "Işık ve Ölçüm");
    assert.equal(await degerlendir("document.querySelector('dialog [name=tur]:checked').value"), "vize");
    assert.equal(await degerlendir("document.querySelector('#sinav-tarih').value"), "31.12.2026");
    assert.equal(await degerlendir("document.querySelector('#sinav-notlar').value"), "Derslik 42");
    assert.equal(await degerlendir("document.querySelector('dialog [name=hatirlaticiGun]').value"), "3");
    await yaz("#sinav-tarih", "01.01.2027");
    await dugme("Vazgeç", "dialog");
    await metinVar("Vize · 31 Aralık 2026");
    await tikla("article .sinav-islemler > button");
    await dugme("Düzenle");
    const duzenlemeYerlesimi = await formYerlesimi();
    await tikla(tarihDugmesi);
    assert.deepEqual(await formYerlesimi(), duzenlemeYerlesimi);
    await tikla("#sinav-tarih-takvim [aria-label='Sonraki ay']");
    await tikla(tarihGun("2027-01-01"));
    await tikla(hatirlatmaDugmesi);
    await dugme("Sınav günü", "#sinav-hatirlatma-secenekleri");
    await dugme("Değişiklikleri Kaydet", "dialog");
    await metinVar("Sınav başarıyla güncellendi.");
    assert.equal(gonderilenler.at(-1).hatirlaticiGun, 0);
    await metinVar("Ocak 2027");
    assert.equal(await degerlendir("document.querySelectorAll('.sinav-takvim-gundem li').length"), 1);
    await tikla("[aria-label='Önceki ay']");
    await metinVar("Aralık 2026");

    await degerlendir("window.sinavTestAniniDegistir('2026-12-31T21:00:00Z')");
    await beklenen("document.querySelector('.sinav-istatistik:last-child dd').textContent === '1'");
    await beklenen(`!document.querySelector(${JSON.stringify(`${anaTakvim} [aria-current=date]`)})`);
    await tikla(`${anaTakvim} [aria-label='Sonraki ay']`);
    assert.equal(await takvimRengi("[aria-current=date]"), bugunRengi);
    await tikla(`${anaTakvim} [aria-label='Önceki ay']`);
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

    await ekranBoyutu(360, 590, true);
    dersler.push(...Array.from({ length: 8 }, (_, i) => ({ _id: String(i + 3).repeat(24), dersAdi: `Uzun ders adı ${i} `.repeat(8), simge: "desktop" })));
    await ac("light");
    await kartAdedi(1);
    await dugme("Yeni Sınav Ekle");
    await beklenen(acikModal);
    await tikla("#sinav-ders");
    assert.ok(await degerlendir("(() => { const l = document.querySelector('#sinav-ders-listesi'); return l.scrollHeight > l.clientHeight && getComputedStyle(l, '::-webkit-scrollbar').width === '6px'; })()"));
    await tus("Escape", 27);
    const mobilYerlesim = await formYerlesimi();
    await tikla(tarihDugmesi);
    assert.deepEqual(await formYerlesimi(), mobilYerlesim);
    assert.ok(await panelGorunur("sinav-tarih-takvim"));
    assert.ok(await degerlendir(`(() => {
        const d = ${acikModal}, alt = d.querySelector('footer');
        return document.documentElement.scrollWidth <= innerWidth && d.getBoundingClientRect().width < innerWidth &&
            alt.getBoundingClientRect().bottom <= innerHeight &&
            getComputedStyle(d).colorScheme === 'light';
    })()`));
    await dugme("Temizle", "#sinav-tarih-takvim");
    assert.equal(await degerlendir("document.querySelector('#sinav-tarih').value"), "");
    await tikla(hatirlatmaDugmesi);
    assert.ok(await panelGorunur("sinav-hatirlatma-secenekleri"));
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
