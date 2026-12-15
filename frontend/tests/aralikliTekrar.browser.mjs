// Mevcut kart çevirme akışı ve yeni tekrar ekranı, taklit API ile çalıştırılır.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, writeFile, rm } from "node:fs/promises";
import { resolve, join, sep, basename } from "node:path";
import { createServer } from "vite";

const root = resolve(process.cwd()), alan = await mkdtemp(join(root, ".tekrar-browser-"));
let browser, vite, ws, kapali = false, hataSonraki = false;
const dersId = "111111111111111111111111";
const dersYolu = `/dersler/${dersId}`, kartYolu = dersYolu + "/calisma-kartlari", tekrarYolu = dersYolu + "/tekrarlar";
const kullanici = { id: dersId, kullaniciAdi: "Ahmet Yılmaz", email: "ahmet@example.test" };
const planId = "444444444444444444444444", ozetGorevi = "555555555555555555555555";
const plan = { _id: planId, dersId, dersAdi: "İstatistik", konuId: "olcum", konuAdi: "Ölçüm", gun: "2026-11-29",
    gerekce: "Bu konuda seviyeni belirlemeye ihtiyaç var.", oncelik: 25, hakimiyet: null, durum: "bekliyor", aktif: true,
    kaynakVar: true, toplam: 1, tamamlanan: 0, yuzde: 0, gorevler: [
        { _id: ozetGorevi, tur: "ozet", dersId, konuId: "olcum", durum: "bekliyor" },
    ] };
const planYolu = "/panel/calisma-plani", planApi = "/calisma-planlari";
let planOlusturuldu = 0, ozetOlusturuldu = 0, ozetKayitli = true;
const ozet = { _id: "666666666666666666666666", tur: "konu", uzunluk: "kisa", konuId: "olcum",
    ozetBasligi: "Ölçüm", icerik: { genelBakis: "Ölçüm ders notları." } };
const kartlar = [1, 2, 3].map(n => ({
    bekliyor: n < 3, tamamlandi: false, kart: {
        _id: String(n), soru: `Soru yüzü ${n}`, cevap: `Cevap yüzü ${n}`, goruldu: false, yildizli: n === 2,
        ...(n < 3 ? { konuId: n === 1 ? "olcum" : "olasik", konuBasligi: n === 1 ? "Ölçüm" : "Olasılık" } : {}),
        ardisikKolaySayisi: n === 2 ? 1 : 0, tekrarSureleri: { zor: 1, orta: 2, kolay: n === 2 ? null : 3 }
    }
}));
const yazmalar = [], hatalar = [], gecik = ms => new Promise(r => setTimeout(r, ms));
try {
    let chrome;
    for (const p of [process.env.STUDYAI_TEST_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].filter(Boolean)) {
        try { await access(p); chrome = p; break; } catch { /* Kurulu sonraki tarayıcı. */ }
    }
    assert.ok(chrome, "Kurulu Chromium bulunamadı.");
    await writeFile(join(alan, "fixture.html"), `<!doctype html><html lang="tr"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import App from '/src/App.jsx';import '/src/index.css';
const q=new URLSearchParams(location.search);localStorage.setItem('studyai-theme',q.get('theme')||'dark');history.replaceState(null,'',q.get('path')||'/dersler/111111111111111111111111/calisma-kartlari');createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode,null,React.createElement(App)));
</script></html>`);
    vite = await createServer({ server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "error" }); await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-extensions", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${join(alan, "profil")}`, "about:blank",
        ...(process.env.STUDYAI_TEST_BROWSER_NO_SANDBOX === "1" ? ["--no-sandbox"] : [])],
    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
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
                else if (pathname === "/bildirimler/senkronize") data = { kullaniciId: dersId, bildirimler: [], okunmamisSayisi: 0 };
                else if (pathname === planApi && request.method === "GET") data = { planlar: planOlusturuldu ? [plan] : [] };
                else if (pathname === `${planApi}/ders-secenekleri`) data = { dersler: [
                    { _id: dersId, dersAdi: "İstatistik", uygun: true, hakimiyet: { gosterimYuzdesi: null } },
                ] };
                else if (pathname === planApi && request.method === "POST") {
                    assert.deepEqual(JSON.parse(request.postData), { dersId });
                    planOlusturuldu++;
                    data = { plan, yeni: true };
                }
                else if (pathname === `${planApi}/${planId}`) data = { plan };
                else if (pathname === `${planApi}/${planId}/gorevler/${ozetGorevi}/baslat`) {
                    plan.gorevler[0].durum = "devam_ediyor";
                    data = { plan };
                } else if (pathname === `${planApi}/${planId}/gorevler/${ozetGorevi}` && request.method === "PATCH") {
                    assert.equal(JSON.parse(request.postData).onay, true);
                    Object.assign(plan, { durum: "tamamlandi", aktif: false, yuzde: 100, tamamlanan: 1 });
                    plan.gorevler[0].durum = "tamamlandi";
                    data = { plan };
                }
                else if (pathname.endsWith("/genel-bakis")) data = { genelHakimiyet: { yuzde: null } };
                else if (pathname === dersYolu) data = { ders: { _id: dersId, dersAdi: "İstatistik", materyallerOnaylandi: true } };
                else if (pathname === `/materyaller/ders/${dersId}`) data = { materyaller: [] };
                else if (pathname === dersYolu + "/ozetler") {
                    if (request.method === "GET") {
                        assert.equal(u.searchParams.get("konuId"), "olcum");
                        assert.equal(u.searchParams.get("uzunluk"), "kisa");
                        if (ozetKayitli) data = { ozet };
                        else { status = 404; data = { kod: "OZET_BULUNAMADI", hata: "Kayıtlı özet bulunamadı." }; }
                    } else {
                        ozetOlusturuldu++;
                        assert.deepEqual(JSON.parse(request.postData), { tur: "konu", uzunluk: "kisa", konuId: "olcum" });
                        ozetKayitli = true;
                        data = { ozet };
                    }
                }
                else if (pathname === dersYolu + "/konu-haritasi") data = { harita: { durum: "hazir", anaKonular: [
                    { konuId: "istatistik", baslik: "İstatistik", altKonular: [{ konuId: "olcum", baslik: "Ölçüm" }, { konuId: "olasik", baslik: "Olasılık" }] },
                ] } };
                else if (pathname === kartYolu) data = { kartlar: kartlar.map(x => x.kart), dersKartTamamlandi: true };
                else if (pathname === kartYolu + "/tekrarlar") {
                    const bekleyenler = kartlar.filter(x => x.bekliyor).map(x => x.kart);
                    const tamamlanan = kartlar.filter(x => x.tamamlandi).length;
                    data = { kartlar: bekleyenler, bekleyen: bekleyenler.length, tamamlanan, toplam: bekleyenler.length + tamamlanan };
                } else if (pathname.startsWith(kartYolu + "/") && request.method === "PATCH") {
                    const [id, islem] = pathname.slice(kartYolu.length + 1).split("/");
                    const x = kartlar.find(x => x.kart._id === id);
                    const body = JSON.parse(request.postData);
                    yazmalar.push({ id, islem, body });
                    if (islem || body.zorluk) {
                        assert.equal(body.surum, x.kart.__v ?? 0);
                        if (hataSonraki) { hataSonraki = false; status = 503; }
                        else {
                            const cikarildi = islem || (body.zorluk === "kolay" && x.kart.ardisikKolaySayisi === 1);
                            x.bekliyor = false;
                            x.tamamlandi = !cikarildi;
                            x.kart.__v = body.surum + 1;
                            x.kart.zorluk = cikarildi ? null : body.zorluk;
                            x.kart.ardisikKolaySayisi = x.kart.zorluk === "kolay" ? 1 : 0;
                            x.kart.tekrarSureleri.kolay = x.kart.ardisikKolaySayisi ? null : 3;
                        }
                    } else Object.assign(x.kart, body);
                    data = { kart: x.kart };
                } else throw new Error(`Beklenmeyen API isteği: ${request.method} ${pathname}`);
            }
            await send("Fetch.fulfillRequest", { requestId, responseCode: status, responseHeaders: [
                { name: "content-type", value: "application/json" }, { name: "access-control-allow-origin", value: origin },
                { name: "access-control-allow-credentials", value: "true" }, { name: "access-control-allow-methods", value: "GET,POST,PATCH,OPTIONS" }, { name: "access-control-allow-headers", value: "content-type,x-bildirim-oturumu" }], body: Buffer.from(JSON.stringify(data)).toString("base64") }, m.sessionId);
        } catch (err) { if (!kapali && !/Invalid InterceptionId/.test(err.message)) hatalar.push(err.message); }
    };
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId);
    await cdp("Network.enable"); await cdp("Network.setBlockedURLs", { urls: ["https://*"] });
    await cdp("Fetch.enable", { patterns: [{ urlPattern: "*" }] }); await cdp("Runtime.enable");
    const evaluate = async expression => {
        const r = await cdp("Runtime.evaluate", { expression, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
    };
    const bekle = async ifade => { for (let i = 0; i < 120; i++) { if (await evaluate(`Boolean(${ifade})`)) return; await gecik(100); } throw new Error(`Arayüz bekleme sınırı: ${ifade}`); };
    const ac = (path, theme = "dark") => cdp("Page.navigate", { url: `${origin}/${basename(alan)}/fixture.html?path=${encodeURIComponent(path)}&theme=${theme}` });
    const sayfa = "document.querySelector('[aria-labelledby=tekrarlar-baslik]')";
    const metin = yazi => `${sayfa}?.innerText.includes(${JSON.stringify(yazi)})`;
    const ilerleme = yazi => `${sayfa}?.querySelector('[aria-labelledby=tekrar-ilerlemesi]')?.previousElementSibling?.textContent.includes(${JSON.stringify(yazi)})`;
    const tikla = async yazi => {
        const dugme = `[...document.querySelectorAll('button')].find(e=>!e.closest('[inert]') && (e.textContent.trim().startsWith(${JSON.stringify(yazi)}) || e.getAttribute('aria-label')===${JSON.stringify(yazi)}))`;
        await bekle(dugme);
        await evaluate(`${dugme}.click()`);
    };
    const gorunurYuz = yazi => `[...document.querySelectorAll('button')].some(e=>!e.closest('[inert]')&&e.innerText.includes(${JSON.stringify(yazi)}))`;
    const cevir = () => tikla("Cevabı görmek için kartı çevir");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
    await ac(kartYolu);
    await bekle("document.body.innerText.includes('2 kart tekrar edilmeyi bekliyor.')");
    const konuyuAc = () => evaluate("document.querySelector('.kart-konu-tetikleyici').click()");
    const konuyuSec = (ad) => evaluate(`[...document.querySelectorAll('#kart-konu-listesi [role=option]')].find(e => e.title.endsWith(${JSON.stringify(ad)})).click()`);
    const kartKonumu = () => evaluate("[...document.querySelectorAll('[aria-label=\"Kart filtreleri\"] button, [aria-hidden=\"false\"][style*=\"backface\"]')].map(e => e.getBoundingClientRect().top)");
    const konum = await kartKonumu();
    await konuyuAc();
    await bekle("document.querySelector('#kart-konu-listesi')?.innerText.includes('Konu Eşleşmesi Yok')");
    assert.deepEqual(await kartKonumu(), konum);
    await evaluate(`(() => { const e = document.querySelector('.kart-konu-arama input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, 'OLCUM');
        e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await bekle("document.querySelectorAll('#kart-konu-listesi [role=option]').length === 1");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await bekle("!document.querySelector('#kart-konu-listesi') && document.body.innerText.includes('Kart 1 / 1')");
    await tikla("Yıldızlı Kartlar");
    await bekle("document.body.innerText.includes('Bu konuya ait çalışma kartı bulunamadı.')");
    await tikla("Tüm kartlara dön");
    await konuyuAc();
    await konuyuSec("Konu Eşleşmesi Yok");
    await bekle(gorunurYuz("Soru yüzü 3"));
    await konuyuAc();
    await konuyuSec("Ölçüm");
    await evaluate("[...document.querySelectorAll('a')].find(e=>e.innerText.includes('Bugünkü Tekrarlar')).click()");
    await bekle(`${sayfa} && ${gorunurYuz("Soru yüzü 1")}`);
    assert.equal(await evaluate("new URLSearchParams(location.search).get('konu')"), "konu:olcum");
    await tikla("Sonraki Kart");
    assert.equal(await evaluate(gorunurYuz("Soru yüzü 2")), false);
    await ac(kartYolu);
    await bekle("document.body.innerText.includes('2 kart tekrar edilmeyi bekliyor.')");
    await evaluate("[...document.querySelectorAll('a')].find(e=>e.innerText.includes('Bugünkü Tekrarlar')).click()");
    await bekle(ilerleme("0 / 2"));
    assert.equal(await evaluate("location.pathname"), tekrarYolu);
    assert.equal(await evaluate(`${sayfa}.querySelector('a').getAttribute('href')`), kartYolu);
    assert.ok(await evaluate(gorunurYuz("Soru yüzü 1")));
    assert.equal(await evaluate(gorunurYuz("Cevap yüzü 1")), false);
    assert.equal(await evaluate(`!!${sayfa}.querySelector('[aria-label="Tekrar değerlendirmesi"]')`), false);
    assert.equal(await evaluate(`getComputedStyle(${sayfa}.querySelector('[aria-hidden="false"][style*="backface"]')).backgroundColor`), "rgb(17, 29, 49)");

    await cevir(); await bekle(gorunurYuz("Cevap yüzü 1"));
    assert.equal(await evaluate(gorunurYuz("Soru yüzü 1")), false);
    assert.ok(await evaluate(`${sayfa}.querySelector('[aria-hidden="true"][style*="backface"]').parentElement.style.transform === 'rotateY(180deg)'`));
    assert.deepEqual(await evaluate(`[...${sayfa}.querySelectorAll('[aria-label="Tekrar değerlendirmesi"] button')].map(e=>e.lastElementChild.textContent)`), ["1 gün", "2 gün", "3 gün"]);
    await tikla("Sonraki Kart"); await bekle(gorunurYuz("Soru yüzü 2"));
    assert.ok(await evaluate(ilerleme("0 / 2")));
    assert.deepEqual(yazmalar, [{ id: "1", islem: undefined, body: { goruldu: true } }]);
    await tikla("Sonraki Kart"); await bekle(gorunurYuz("Soru yüzü 1"));
    await cevir(); await bekle(gorunurYuz("Cevap yüzü 1"));
    hataSonraki = true;
    await tikla("Kolay"); await bekle(`${sayfa}.querySelector('[role=alert]') && !${sayfa}.querySelector('[aria-label="Tekrar değerlendirmesi"] button').disabled`);
    assert.ok(await evaluate(ilerleme("0 / 2")));
    await evaluate(`(()=>{const b=${sayfa}.querySelector('[aria-label="Tekrar değerlendirmesi"] button:last-child');b.click();b.click()})()`);
    await bekle(ilerleme("1 / 2"));
    assert.equal(yazmalar.filter(x => x.body.zorluk).length, 2); // Bir hata, bir başarılı tekrar.
    await bekle(gorunurYuz("Soru yüzü 2"));
    assert.ok(await evaluate(`[...${sayfa}.querySelectorAll('button')].some(e=>e.innerText.includes('Tekrar Listesinden Çıkar'))`));
    await cevir(); await bekle(metin("Listeden çıkar"));
    await tikla("Kolay");
    await bekle(`${ilerleme("1 / 1")} && ${metin("Bugünkü tekrarlarını tamamladın.")}`);
    assert.ok(await evaluate(metin("Bu kartı art arda iki kez kolay olarak değerlendirdiğin için tekrar listesinden çıkarıldı.")));

    await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await ac(tekrarYolu, "light"); await bekle(ilerleme("1 / 1"));
    assert.equal(await evaluate(`getComputedStyle(${sayfa}.querySelector('dl > div')).backgroundColor`), "rgb(255, 255, 255)");
    await bekle("document.documentElement.scrollWidth<=innerWidth");
    await evaluate(`${sayfa}.querySelector('a').click()`);
    await bekle("document.body.innerText.includes('Bugün tekrar edilecek kartın yok.')");
    await konuyuAc();
    assert.ok(await evaluate("(() => { const p = document.querySelector('.kart-konu-panel'), b = p.getBoundingClientRect(); return p.dataset.tema === 'acik' && b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight; })()"));
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await bekle("!document.querySelector('.kart-konu-panel')");
    await tikla("Yıldızlı Kartlar"); await bekle(gorunurYuz("Soru yüzü 2"));
    await cevir(); await bekle(gorunurYuz("Cevap yüzü 2"));
    await tikla("Orta");
    await bekle(gorunurYuz("Soru yüzü 2"));
    assert.ok(yazmalar.some(x => x.id === "2" && x.body.zorluk === "orta" && x.body.surum === 1));
    await ac(planYolu, "light");
    await bekle("document.body.innerText.includes('Henüz çalışma planın yok.')");
    assert.equal(planOlusturuldu, 0);
    await tikla("Çalışma Planı Oluştur");
    await bekle("document.querySelector('dialog input[type=radio]')");
    await evaluate("document.querySelector('dialog input[type=radio]').click()");
    await tikla("Plan Oluştur");
    await bekle(`location.pathname === '${planYolu}/${planId}' && document.body.innerText.includes('Henüz Veri Yok')`);
    assert.equal(planOlusturuldu, 1);
    await tikla("Özete Git");
    await bekle("document.body.innerText.includes('Konu Tekrarını Tamamla')");
    assert.equal(ozetOlusturuldu, 0);
    assert.equal(plan.gorevler[0].durum, "devam_ediyor");
    ozetKayitli = false;
    const ozetYolu = dersYolu + `/ozet?plan=${planId}&gorev=${ozetGorevi}`;
    await ac(ozetYolu);
    await bekle("document.body.innerText.includes('Konu Tekrarını Tamamla')");
    assert.equal(ozetOlusturuldu, 1);
    await tikla("Konu Tekrarını Tamamla");
    await bekle(`location.pathname === '${planYolu}/${planId}' && document.body.innerText.includes('Çalışmayı Bitir')`);
    await tikla("Çalışmayı Bitir");
    await bekle("document.querySelector('#tamamlama-basligi')?.textContent === 'Tebrikler!' && document.body.innerText.includes('Çalışma planını tamamladın.')");
    assert.deepEqual(hatalar, []);
    console.log("Çalışma Planı, Konu Filtresi ve Aralıklı Tekrar Chromium senaryoları başarılı.");
} finally {
    kapali = true;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 999999, method: "Browser.close" }));
    if (browser && browser.exitCode === null) { const bitti = new Promise(r => browser.once("exit", r)); browser.kill(); await Promise.race([bitti, gecik(3000)]); }
    ws?.close(); vite?.httpServer?.closeAllConnections(); await vite?.close();
    assert.ok(resolve(alan).startsWith(root + sep)); await rm(alan, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
