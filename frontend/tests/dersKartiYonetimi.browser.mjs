// Ders kartı, gerçek React rotaları ve taklit API ile doğrulanır.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, writeFile, rm } from "node:fs/promises";
import { resolve, join, sep, basename } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "vite";

const root = resolve(process.cwd()), alan = await mkdtemp(join(root, ".ders-karti-browser-"));
let browser, vite, ws, kapali = false, duzenleme, olusturma;
const kimlik = n => String(n).padStart(24, "0");
const dersId = kimlik(1), dersYolu = `/dersler/${dersId}`;
const kullanici = { id: "111111111111111111111111", kullaniciAdi: "Ahmet Yılmaz", email: "ahmet@example.test" };
const istatistik = (yuzde, durum, konuSayisi, kartSayisi, testSayisi) => ({
    genelHakimiyet: { yuzde, durum, toplam: konuSayisi, degerlendirilen: yuzde === null ? 0 : konuSayisi },
    konuSayisi, kartSayisi, testSayisi
});
const eskiAciklama = "Veri analizi ve istatistik yöntemleri. Bu eski açıklama elli karakterden uzun.";
const dersler = [
    { _id: dersId, dersAdi: "Uygulamalı Veri Bilimi", aciklama: eskiAciklama, donem: "2026-2027 Güz Dönemi",
        simge: "desktop", renk: "indigo", materyalSayisi: 3, kartIstatistikleri: istatistik(68, "gelistirilmeli", 12, 80, 14) },
    { _id: kimlik(2), dersAdi: "İstatistik", aciklama: "Deney verileri", donem: "Bahar Dönemi",
        simge: "book", renk: "cyan", materyalSayisi: 1, kartIstatistikleri: istatistik(0, "zayif", 2, 5, 1) },
    { _id: kimlik(3), dersAdi: "Çok uzun ders adı".repeat(12), donem: "", simge: "desktop", renk: "indigo",
        materyalSayisi: 0, kartIstatistikleri: istatistik(null, "yeterli_veri_yok", 0, 0, 0) }
];
const hatalar = [], gecik = ms => new Promise(r => setTimeout(r, ms));
let liste = dersler, listeHatasi = false, listeBeklemesi;
try {
    let chrome;
    for (const p of [process.env.STUDYAI_TEST_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].filter(Boolean)) {
        try { await access(p); chrome = p; break; } catch { /* Kurulu sonraki tarayıcı. */ }
    }
    assert.ok(chrome, "Kurulu Chromium bulunamadı.");
    await writeFile(join(alan, "fixture.html"), `<!doctype html><html lang="tr"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import App from '/src/App.jsx';import '/src/index.css';
const q=new URLSearchParams(location.search);localStorage.setItem('studyai-theme',q.get('theme')||'dark');history.replaceState(null,'',q.get('path')||'/dersler/111111111111111111111111');createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode,null,React.createElement(App)));
</script></html>`);
    vite = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "error" }); await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-extensions", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${join(alan, "profil")}`, "about:blank"], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const url = await new Promise((ok, fail) => { const timer = setTimeout(() => fail(new Error("Chromium başlatılamadı")), 20000);
        browser.once("error", fail); browser.stderr.on("data", d => { const m = String(d).match(/DevTools listening on (ws:\/\/[^\s]+)/); if (m) { clearTimeout(timer); ok(m[1]); } }); });
    ws = new WebSocket(url); await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
    let sayac = 0; const bekleyen = new Map();
    const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
        const id = ++sayac, timer = setTimeout(() => { bekleyen.delete(id); fail(new Error(`DevTools zaman aşımı: ${method}`)); }, 15000);
        bekleyen.set(id, { ok: x => { clearTimeout(timer); ok(x); }, fail: x => { clearTimeout(timer); fail(x); } });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
    ws.onmessage = async e => {
        const m = JSON.parse(String(e.data));
        if (m.id) { const p = bekleyen.get(m.id); if (p) { bekleyen.delete(m.id); m.error ? p.fail(new Error(JSON.stringify(m.error))) : p.ok(m.result); } return; }
        if (m.method === "Runtime.exceptionThrown") hatalar.push(m.params.exceptionDetails.text);
        if (m.method !== "Fetch.requestPaused" || kapali) return;
        const { request, requestId } = m.params;
        try {
            const u = new URL(request.url);
            if (u.origin === origin) return await send("Fetch.continueRequest", { requestId }, m.sessionId);
            let data = {}, status = 200;
            if (request.method !== "OPTIONS") {
                const { pathname } = u;
                if (pathname === "/auth/profil") data = { kullanici };
                else if (pathname === "/dersler" && request.method === "GET") {
                    assert.equal(u.searchParams.get("kartIstatistikleri"), "1");
                    await listeBeklemesi;
                    if (listeHatasi) { status = 500; data = { hata: "Ders listesi alınamadı." }; }
                    else data = { dersler: liste };
                } else if (pathname === "/dersler" && request.method === "POST") {
                    const body = JSON.parse(request.postData);
                    if (body.dersAdi === "Uygulamalı Veri Bilimi") {
                        status = 409; data = { kod: "DERS_ADI_CAKISMASI", hata: "Bu isimde bir dersiniz zaten mevcut." };
                    } else {
                        olusturma = body;
                        status = 201;
                        data = { ders: { ...body, _id: kimlik(4) } };
                    }
                } else if (pathname === dersYolu && request.method === "PUT") {
                    const body = JSON.parse(request.postData);
                    if (body.dersAdi === "İstatistik") {
                        status = 409; data = { kod: "DERS_ADI_CAKISMASI", hata: "Bu isimde bir dersiniz zaten mevcut." };
                    } else {
                        duzenleme = body;
                        data = { ders: { ...dersler[0], ...body } };
                    }
                } else if (pathname === dersYolu + "/konu-haritasi") data = { harita: { durum: "hazir", anaKonular: [] }, guncelMi: true };
                else if (pathname === dersYolu && request.method === "DELETE") {
                    liste = liste.filter(ders => ders._id !== dersId);
                } else if (pathname === dersYolu) data = { ders: { ...dersler[0], materyallerOnaylandi: true } };
                else if (pathname === dersYolu + "/genel-bakis") data = {
                    genelHakimiyet: dersler[0].kartIstatistikleri.genelHakimiyet,
                    testBasarisi: null, tamamlananTestSayisi: 0, soruAnalizi: { toplam: 0 },
                    basariGelisimi: [], sonTestler: [], konuDurumlari: {}, oncelikliKonular: [], kartlar: { bekleyenTekrar: 0, toplam: 0, gorulen: 0, gorulmeyen: 0, yildizli: 0, gorulmeYuzdesi: null }
                };
                else if (pathname === `/dersler/${kimlik(4)}/hazirlama`) data = { ders: { ...olusturma, _id: kimlik(4) } };
                else if (pathname.startsWith("/materyaller/ders/")) data = {
                    materyaller: pathname.endsWith(kimlik(4)) ? [{ _id: kimlik(5), durum: "hazir", orijinalDosyaAdi: "Ders notu.txt" }] : []
                };
                else throw new Error(`Beklenmeyen API isteği: ${request.method} ${pathname}`);
            }
            await send("Fetch.fulfillRequest", { requestId, responseCode: status, responseHeaders: [
                { name: "content-type", value: "application/json" }, { name: "access-control-allow-origin", value: origin },
                { name: "access-control-allow-credentials", value: "true" }, { name: "access-control-allow-methods", value: "GET,POST,PUT,DELETE,OPTIONS" }, { name: "access-control-allow-headers", value: "content-type" }], body: Buffer.from(JSON.stringify(data)).toString("base64") }, m.sessionId);
        } catch (err) { if (!kapali && !/Invalid InterceptionId/.test(err.message)) hatalar.push(err.message); }
    };
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId);
    await cdp("Network.enable"); await cdp("Network.setBlockedURLs", { urls: ["https://*"] });
    await cdp("Fetch.enable", { patterns: [{ urlPattern: "*" }] }); await cdp("Runtime.enable");
    const evaluate = async expression => { const r = await cdp("Runtime.evaluate", { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
    const bekle = async ifade => { for (let i = 0; i < 120; i++) { if (await evaluate(`Boolean(${ifade})`)) return; await gecik(100); } throw new Error(`Arayüz bekleme sınırı: ${ifade}`); };
    const ac = (path, theme = "dark") => cdp("Page.navigate", { url: `${origin}/${basename(alan)}/fixture.html?path=${encodeURIComponent(path)}&theme=${theme}` });
    const kartlar = "document.querySelectorAll('article')";
    const ekran = (width, height) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    const ekranGoruntusu = async ad => {
        const cikti = join(tmpdir(), ad);
        const { data } = await cdp("Page.captureScreenshot", { format: "png" });
        await writeFile(cikti, Buffer.from(data, "base64"));
        return cikti;
    };
    const alanYaz = (secici, deger) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(secici)});
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,${JSON.stringify(deger)});
        e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}))})()`);
    const tus = (metin, secici = "button") => evaluate(`[...document.querySelectorAll(${JSON.stringify(secici)})].find(e=>e.textContent.trim().includes(${JSON.stringify(metin)})).click()`);
    const kartBekle = () => bekle(`${kartlar}.length===3`);
    const sigiyor = () => bekle("document.documentElement.scrollWidth<=innerWidth");
    const ustKartlar = "document.querySelector('[aria-label=\"Ders istatistikleri\"]')";
    const ustDegerler = () => evaluate(`[...${ustKartlar}.querySelectorAll('dt + dd')].map(e=>e.textContent)`);
    const kartSayilari = () => evaluate("[...document.querySelectorAll('article dd')].map(e=>e.textContent)");
    await ekran(1440, 1000);
    let listeyiAc;
    listeBeklemesi = new Promise(ok => { listeyiAc = ok; });
    await ac("/panel/dersler");
    await bekle(`${ustKartlar}?.getAttribute('aria-busy')==='true'`);
    assert.deepEqual(await ustDegerler(), ["—", "—", "—"]);
    listeyiAc();
    await kartBekle();
    assert.deepEqual(await ustDegerler(), ["3", "%34", "15"]);
    assert.ok(await evaluate(`${ustKartlar}.innerText.includes('2 / 3 ders değerlendirildi')`));
    assert.equal(await evaluate(`new Set([...${ustKartlar}.children].map(e=>e.offsetTop)).size`), 1);
    await alanYaz("input[placeholder='Derslerde ara...']", "Uygulamalı");
    await bekle(`${kartlar}.length===1`);
    assert.deepEqual(await ustDegerler(), ["3", "%34", "15"]);
    await alanYaz("input[placeholder='Derslerde ara...']", "");
    await kartBekle();
    assert.deepEqual(await evaluate(`[...${kartlar}[0].querySelectorAll('dd')].map(e=>e.textContent)`), ["3", "12", "80", "14"]);
    assert.ok(await evaluate(`${kartlar}[0].innerText.includes('%68') && ${kartlar}[1].innerText.includes('%0') && ${kartlar}[2].innerText.includes('Yeterli Veri Yok')`));
    assert.ok(await evaluate(`${kartlar}[0].innerText.includes('Güz Dönemi') && !${kartlar}[0].innerText.includes('2026-2027')`));
    assert.equal(await evaluate("document.body.innerText.includes('Son çalışma') || document.body.innerText.includes('Müfredat İlerlemesi')"), false);
    assert.ok(await evaluate(`new Set([...${kartlar}].map(e=>Math.round(e.getBoundingClientRect().height))).size===1`));
    const masaustu = await ekranGoruntusu("studyai-ders-kartlari-desktop.png");

    await evaluate(`${kartlar}[0].querySelector('button[aria-expanded]').click()`);
    await bekle(`${kartlar}[0].innerText.includes('Düzenle') && ${kartlar}[0].innerText.includes('Sil')`);
    await tus("Düzenle", "article button");
    await bekle("document.querySelector('#ders-donemi')?.value==='Güz Dönemi'");
    assert.equal(await evaluate("document.querySelector('#ders-aciklamasi').value.length"), eskiAciklama.length);
    await alanYaz("#ders-adi", "İstatistik");
    await tus("Değişiklikleri Kaydet");
    await bekle("document.querySelector('#ders-adi-hatasi')?.innerText.includes('Bu isimde bir dersiniz zaten mevcut.')");
    assert.equal(await evaluate("document.querySelector('#ders-aciklamasi').value.length"), eskiAciklama.length);
    await alanYaz("#ders-adi", dersler[0].dersAdi);
    await tus("Değişiklikleri Kaydet");
    await kartBekle();
    assert.ok(!("aciklama" in duzenleme) && !("donem" in duzenleme));
    await tus("Derse Git", "article button");
    await bekle("document.body.innerText.includes('Genel Hâkimiyet: %68')");

    await ekran(820, 960);
    await ac("/panel/dersler", "light"); await kartBekle(); await sigiyor();
    assert.equal(await evaluate(`new Set([...${ustKartlar}.children].map(e=>e.offsetTop)).size`), 2);
    const tablet = await ekranGoruntusu("studyai-ders-kartlari-tablet.png");
    await ekran(390, 860);
    await ac("/panel/dersler", "light"); await kartBekle(); await sigiyor();
    assert.equal(await evaluate(`new Set([...${ustKartlar}.children].map(e=>e.offsetTop)).size`), 3);
    await ac("/panel/dersler/yeni", "light");
    await bekle("document.querySelector('#yeni-ders-adi')");
    await alanYaz("#yeni-ders-adi", "Uygulamalı Veri Bilimi");
    await alanYaz("form textarea", "x".repeat(58));
    assert.equal(await evaluate("document.querySelector('form textarea').value.length"), 50);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('form select option')].map(e=>e.value)"), ["", "Güz Dönemi", "Bahar Dönemi"]);
    await alanYaz("form select", "Bahar Dönemi");
    const eskiSimge = await evaluate("document.querySelector('article header svg path').getAttribute('d')");
    await tus("Kitap", "form button");
    assert.notEqual(await evaluate("document.querySelector('article header svg path').getAttribute('d')"), eskiSimge);
    assert.ok(await evaluate("document.querySelector('article').innerText.includes('Bahar Dönemi') && document.querySelector('article').innerText.includes('Yeterli Veri Yok')"));
    assert.deepEqual(await evaluate("[...document.querySelectorAll('article dd')].map(e=>e.textContent)"), ["0", "0", "0", "0"]);
    assert.equal(await evaluate("[...document.querySelectorAll('article button')].every(e=>e.disabled)"), true);
    await sigiyor();
    await evaluate("document.querySelector('article').scrollIntoView({block:'center'})");
    const onizleme = await ekranGoruntusu("studyai-ders-karti-onizleme.png");
    await evaluate("document.querySelector('form').requestSubmit()");
    await bekle("document.querySelector('#yeni-ders-adi-hatasi')?.innerText.includes('Bu isimde bir dersiniz zaten mevcut.')");
    assert.equal(await evaluate("document.querySelector('form textarea').value.length"), 50);
    assert.equal(await evaluate("document.querySelector('form select').value"), "Bahar Dönemi");
    await alanYaz("#yeni-ders-adi", "Yeni Ders");
    await evaluate("document.querySelector('form').requestSubmit()");
    await bekle("location.pathname.endsWith('/materyal')");
    assert.equal(olusturma.aciklama.length, 50);
    assert.equal(olusturma.donem, "Bahar Dönemi");
    assert.equal(olusturma.simge, "book");
    await bekle("document.querySelector('[aria-label=\"Ders kartı önizlemesi\"] article')?.innerText.includes('Yeni Ders')");
    assert.deepEqual(await kartSayilari(), ["1", "0", "0", "0"]);
    assert.ok(await evaluate("[...document.querySelectorAll('article button')].every(e=>e.disabled)"));
    await sigiyor();

    await ac(`/panel/dersler/${dersId}/hazir`, "light");
    await bekle("document.querySelector('article')?.innerText.includes('%68')");
    assert.deepEqual(await kartSayilari(), ["3", "12", "80", "14"]);
    assert.ok(await evaluate("document.querySelector('article button[aria-expanded]').disabled"));
    await sigiyor();
    await tus("Derse Git", "article button");
    await bekle("document.body.innerText.includes('Genel Hâkimiyet: %68')");

    await ekran(1440, 1000);
    await ac(`/panel/dersler/${dersId}/hazir`);
    await bekle("document.querySelector('article')?.innerText.includes('%68')");
    assert.deepEqual(await kartSayilari(), ["3", "12", "80", "14"]);
    await sigiyor();
    liste = [{ ...dersler[0], kartIstatistikleri: istatistik(null, "yeterli_veri_yok", 12, 0, 0) }];
    await ac(`/panel/dersler/${dersId}/hazir`);
    await bekle("document.querySelector('article')?.innerText.includes('Yeterli Veri Yok')");
    assert.deepEqual(await kartSayilari(), ["3", "12", "0", "0"]);
    listeHatasi = true;
    await ac(`/panel/dersler/${dersId}/hazir`);
    await bekle("document.body.innerText.includes('Ders kartı istatistikleri yüklenemedi.')");
    await tus("Derse Git");
    await bekle("document.body.innerText.includes('Genel Hâkimiyet: %68')");
    await ac("/panel/dersler");
    await bekle(`${ustKartlar}?.innerText.includes('İstatistik alınamadı')`);
    assert.deepEqual(await ustDegerler(), Array(3).fill("Yüklenemedi"));
    listeHatasi = false;
    liste = [];
    await ac("/panel/dersler");
    await bekle("document.body.innerText.includes('Henüz ders eklemedin')");
    assert.deepEqual(await ustDegerler(), ["0", "Yeterli Veri Yok", "0"]);
    liste = [dersler[2]];
    await ac("/panel/dersler");
    await bekle(`${kartlar}.length===1`);
    assert.deepEqual(await ustDegerler(), ["1", "Yeterli Veri Yok", "0"]);
    liste = [90, 70, 50].map((yuzde, i) => ({
        ...dersler[i], kartIstatistikleri: istatistik(yuzde, yuzde >= 80 ? "iyi" : "gelistirilmeli", 1, 1, i + 1)
    })).concat({ ...dersler[2], _id: kimlik(6) });
    await ac("/panel/dersler");
    await bekle(`${kartlar}.length===4`);
    assert.deepEqual(await ustDegerler(), ["4", "%70", "6"]);
    await evaluate(`${kartlar}[0].querySelector('button[aria-expanded]').click()`);
    await tus("Sil", "article button");
    await tus("Sil", "button.bg-red-500");
    await kartBekle();
    assert.deepEqual(await ustDegerler(), ["3", "%60", "5"]);
    assert.deepEqual(hatalar, []);
    console.log(JSON.stringify({ sonuc: "Ders kartı ve form Chromium testleri başarılı.", masaustu, tablet, onizleme }));
} finally {
    kapali = true;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 999999, method: "Browser.close" }));
    if (browser && browser.exitCode === null) { const bitti = new Promise(r => browser.once("exit", r)); browser.kill(); await Promise.race([bitti, gecik(3000)]); }
    ws?.close(); vite?.httpServer?.closeAllConnections(); await vite?.close();
    assert.ok(resolve(alan).startsWith(root + sep)); await rm(alan, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
