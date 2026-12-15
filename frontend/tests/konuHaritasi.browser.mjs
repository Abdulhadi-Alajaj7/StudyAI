// Gerçek React arayüzü; bütün uygulama API'leri mock, gerçek backend/SMTP erişimi yok.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, writeFile, rm } from "node:fs/promises";
import { resolve, join, sep, basename } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "vite";

const root = resolve(process.cwd()), alan = await mkdtemp(join(root, ".konu-browser-"));
let browser, vite, ws, kapali = false, senaryo = "normal";
const istekler = [];
const dersId = "111111111111111111111111", digerId = "666666666666666666666666";
const ders = { _id: dersId, dersAdi: "Algoritma Çözümleme", dersKodu: "ALG 204", donem: "Güz", renk: "mor", simge: "kitap", materyallerOnaylandi: true };
// Eski özet alanı yanlış olsa bile sayaçlar görünen konu dizisinden hesaplanmalı.
const harita = { durum: "hazir", toplamAltKonuSayisi: 999, anaKonular: [
    { konuId: "buyume", baslik: "Büyüme Analizi", aciklama: "Girdi büyüklüğü ile kaynak tüketimi arasındaki ilişkiler.", altKonular: [
        { konuId: "asimptotik", baslik: "Asimptotik sınırlar", aciklama: "Algoritmaların büyüme hızlarını karşılaştırma." },
        { konuId: "karmasiklik", baslik: "Zaman ve alan karmaşıklığı" }] },
    { konuId: "graf", baslik: "Graf Modelleri", altKonular: [
        { konuId: "dugum", baslik: "Düğümler ve kenarlar" }, { konuId: "dolasim", baslik: "Graf üzerinde dolaşım" }] },
    { konuId: "ozet", baslik: "Konu özeti", altKonular: [] }
] };
const altKonular = [
    { konuId: "asimptotik", durum: "zayif", yuzde: 40, soruSayisi: 10 },
    { konuId: "karmasiklik", durum: "gelistirilmeli", yuzde: 50, soruSayisi: 10 },
    { konuId: "dugum", durum: "iyi", yuzde: 80, soruSayisi: 5 },
    { konuId: "dolasim", durum: "yeterli_veri_yok", yuzde: null, soruSayisi: 3,
        gosterimYuzdesi: 200 / 3, gosterimDurumu: "gelistirilmeli", onDegerlendirme: true }
];
const anaKonular = [
    { konuId: "buyume", gosterimYuzdesi: 45, gosterimDurumu: "zayif", toplam: 2, degerlendirilen: 2 },
    { konuId: "graf", gosterimYuzdesi: (80 + 200 / 3) / 2, gosterimDurumu: "gelistirilmeli", toplam: 2, degerlendirilen: 2, onDegerlendirme: true },
    { konuId: "ozet", gosterimYuzdesi: null, gosterimDurumu: "yeterli_veri_yok", toplam: 0, degerlendirilen: 0 },
];
const materyaller = ["pdf", "doc", "docx", "ppt", "pptx", "txt"].map((uzanti, i) => ({
    _id: String(i), orijinalDosyaAdi: `Algoritma notları ${i + 1}.${uzanti}`, dosyaAdi: `sunucu-${i}.${uzanti}`,
    dosyaTuru: uzanti, durum: "hazir", ...(i === 1 ? {} : { dosyaBoyutu: 1024 * (i + 1) })
}));
const kullanici = { id: "111111111111111111111111", kullaniciAdi: "Ahmet Yılmaz", email: "ahmet@example.test" };
const hatalar = [], gecik = ms => new Promise(r => setTimeout(r, ms));
const planId = "777777777777777777777777";
const gorevler = ["ozet", "kart", "yanlis", "adaptif"].map((tur, i) => ({
    _id: String(i + 2).repeat(24), tur, durum: i ? "bekliyor" : "devam_ediyor", baslamaTarihi: "2026-12-01T12:00:00Z",
}));
const testId = gorevler[3]._id;
const tekrarKarti = { _id: "888888888888888888888888", konuId: "asimptotik", konuBasligi: "Asimptotik sınırlar",
    soru: "Büyüme hızını nasıl gösteririz?", cevap: "Asimptotik gösterimle", goruldu: false, yildizli: false, tekrarSureleri: { zor: 1, orta: 2, kolay: 3 } };
const plan = { _id: planId, dersId, dersAdi: ders.dersAdi, konuId: "buyume", konuAdi: "Büyüme Analizi",
    kapsam: "ana", gun: "2026-12-01", hakimiyet: null, aktif: true, kaynakVar: true, gorevler, toplam: 4,
    gerekce: "Bu konuya ait henüz performans verin bulunmadığı için önerildi.",
    durum: "devam_ediyor", tamamlanan: 0, atlanan: 0, ilerlenen: 0, yuzde: 0,
    altKonular: harita.anaKonular[0].altKonular, ders: { renk: ders.renk, simge: ders.simge },
};
const planTesti = { _id: testId, dersId, calismaPlaniId: planId, planGorevId: testId, kaynak: "adaptif",
    kapsamTuru: "konu", konuId: plan.konuId, konuBasligi: plan.konuAdi, soruSayisi: 20, zorluk: "karisik",
    durum: "devam_ediyor", sorular: Array.from({ length: 20 }, (_, i) => ({
        _id: String(100 + i).padStart(24, "0"), metin: `Soru metni ${i + 1}`, zorluk: "orta",
        secenekler: ["A", "B", "C", "D"].map(anahtar => ({ anahtar, metin: `Seçenek ${anahtar}` })), ogrenciCevabi: null,
    })),
};
let planKaydi = false;
let kartDurumu = "bos";
function adimiBitir(indeks, durum) {
    gorevler[indeks].durum = durum;
    plan.tamamlanan += Number(durum === "tamamlandi");
    plan.atlanan += Number(durum === "atlandi");
    plan.ilerlenen++;
    plan.yuzde = plan.ilerlenen * 25;
    if (gorevler[indeks + 1]) gorevler[indeks + 1].durum = "devam_ediyor";
    else {
        plan.aktif = false;
        plan.durum = "tamamlandi";
        plan.bitisHakimiyeti = 0;
    }
}

function planApiYanitiniGetir(path, method, body) {
    const temel = "/calisma-planlari";
    const secim = { ...ders, hakimiyet: { gosterimYuzdesi: null }, sinav: { kalanGun: 2 } };
    if (path === `${temel}/ders-secenekleri`) return { dersler: [
        { ...secim, _id: digerId, dersAdi: "Sayısal Yöntemler", uygun: false, uygunOlmamaNedeni: "Konu haritası henüz hazır değil." },
        { ...secim, sinav: null, uygun: true },
    ] };
    if (path === temel && method === "GET") return { planlar: planKaydi ? [plan] : [] };
    if (path === temel && method === "POST") {
        assert.equal(body.dersId, dersId);
        planKaydi = true;
        return { plan, yeni: true };
    }
    if (path === `${temel}/${planId}`) return { plan };
    const gorevTemeli = `${temel}/${planId}/gorevler/`;
    if (path.startsWith(gorevTemeli) && method === "PATCH") {
        const i = gorevler.findIndex(gorev => gorev._id === path.slice(gorevTemeli.length));
        assert.ok(i >= 0);
        assert.ok(body.atla === true || body.onay === true);
        const kartDegerlendirilmedi = gorevler[i].tur === "kart" && !tekrarKarti.sonDegerlendirmeTarihi;
        adimiBitir(i, body.atla || kartDegerlendirilmedi ? "atlandi" : "tamamlandi");
        return { plan };
    }
    if (path === `${gorevTemeli}${gorevler[2]._id}/yanlislar`) return { sorular: [] };
    if (path === `${gorevTemeli}${testId}/test` && method === "POST") {
        plan.devamEdenTestId = testId;
        return { dersId, testId };
    }
    const dersTemeli = `/dersler/${dersId}`;
    if (path === `${dersTemeli}/ozetler`) {
        assert.equal(method, "GET");
        return { ozet: { uzunluk: "orta", icerik: { genelBakis: "Kayıtlı konu özeti örneği" } } };
    }
    if (path === `${dersTemeli}/calisma-kartlari`) {
        if (kartDurumu === "bos") return { kartlar: [] };
        const ilgisiz = { ...tekrarKarti, _id: digerId, konuId: "dugum", soru: "İlgisiz kart" };
        return { kartlar: kartDurumu === "ilgisiz" ? [ilgisiz] : [
            tekrarKarti, { ...tekrarKarti, _id: "999999999999999999999999", soru: "İkinci çalışma kartı" }, ilgisiz,
        ] };
    }
    if (path === `${dersTemeli}/calisma-kartlari/tekrarlar`) return { kartlar: [], bekleyen: 0 };
    if (path === `${dersTemeli}/calisma-kartlari/${tekrarKarti._id}` && method === "PATCH") {
        Object.assign(tekrarKarti, body);
        if (body.zorluk) tekrarKarti.sonDegerlendirmeTarihi = "2026-12-01T13:00:00Z";
        return { kart: tekrarKarti };
    }
    const testTemeli = `${dersTemeli}/testler/${testId}`;
    if (path === testTemeli || path === `${testTemeli}/sonuc`) return { test: planTesti };
    if (path === `${testTemeli}/son-soru` && method === "PATCH") {
        planTesti.sonGoruntulenenSoru = body.soruIndex;
        return { basarili: true };
    }
    if (path === `${testTemeli}/tamamla` && method === "POST") {
        adimiBitir(3, "tamamlandi");
        gorevler[3].tamamlayanKayitId = testId;
        planTesti.durum = "tamamlandi";
        planTesti.tamamlanmaTarihi = "2026-12-01T13:15:00Z";
        planTesti.sonuc = { dogruSayisi: 0, yanlisSayisi: 0, bosSayisi: 20, basariOrani: 0 };
        for (const soru of planTesti.sorular) {
            soru.dogruCevap = "A";
            soru.aciklama = "Soru için kayıtlı açıklama.";
        }
        return { test: planTesti };
    }
    return null;
}
try {
    let chrome;
    for (const p of [process.env.STUDYAI_TEST_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].filter(Boolean)) {
        try { await access(p); chrome = p; break; } catch { /* Kurulu sonraki tarayıcı. */ }
    }
    assert.ok(chrome, "Kurulu Chromium bulunamadı.");
    await writeFile(join(alan, "fixture.html"), `<!doctype html><html lang="tr"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><div id="root"></div><script type="module">
import React from 'react';import {createRoot} from 'react-dom/client';import App from '/src/App.jsx';import '/src/index.css';
const q=new URLSearchParams(location.search);localStorage.setItem('studyai-theme',q.get('theme')||'dark');history.replaceState(null,'',q.get('path')||'/dersler/111111111111111111111111/konular');createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode,null,React.createElement(App)));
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
                istekler.push({ method: request.method, path: u.pathname });
                const planYaniti = senaryo === "plan" ? planApiYanitiniGetir(u.pathname, request.method, JSON.parse(request.postData || "{}")) : null;
                if (planYaniti) data = planYaniti;
                else if (u.pathname === "/auth/profil") data = { kullanici };
                else if (u.pathname === "/dersler" && request.method === "GET") data = { dersler: [ders] };
                else if (u.pathname.endsWith("/genel-bakis")) data = { genelHakimiyet: { yuzde: null } };
                else if (u.pathname === `/dersler/${dersId}` || u.pathname === `/dersler/${digerId}`) {
                    data = { ders: u.pathname.includes(digerId) ? { ...ders, _id: digerId, dersAdi: "Sayısal Yöntemler" } : ders };
                } else if (u.pathname === `/dersler/${dersId}/konu-haritasi` || u.pathname === `/dersler/${digerId}/konu-haritasi`) {
                    if (senaryo === "harita-hatasi") { status = 503; data = { hata: "Konu haritası yüklenemedi." }; }
                    else if (senaryo === "bos") data = { harita: null };
                    else if (u.pathname.includes(digerId)) data = { harita: { durum: "hazir", anaKonular: [{ konuId: "kok", baslik: "Kök bulma", altKonular: [] }] } };
                    else if (senaryo === "uzun") data = { harita: { durum: "hazir", anaKonular: Array.from({ length: 15 }, (_, i) => ({
                        konuId: `ana-${i}`, baslik: `Uzun ana konu ${i} ` + "KonuBaşlığı".repeat(18),
                        altKonular: Array.from({ length: 8 }, (_, j) => ({ konuId: `alt-${i}-${j}`, baslik: "AltBaşlık".repeat(18) }))
                    })) } };
                    else data = { harita, guncelMi: true };
                } else if (u.pathname === `/dersler/${dersId}/konu-hakimiyeti` || u.pathname === `/dersler/${digerId}/konu-hakimiyeti`) {
                    if (senaryo === "hakimiyet-hatasi") { status = 503; data = { hata: "Analiz yüklenemedi." }; }
                    else data = u.pathname.includes(digerId) ? { altKonular: [], anaKonular: [] } : { altKonular, anaKonular };
                } else if (u.pathname === `/dersler/${dersId}/calisma-kartlari` || u.pathname === `/dersler/${digerId}/calisma-kartlari`) {
                    data = { kartlar: [{ konuId: "buyume" }, { konuId: "asimptotik" }, { konuId: "asimptotik" }] };
                } else if (u.pathname === `/materyaller/ders/${dersId}` || u.pathname === `/materyaller/ders/${digerId}`) {
                    if (senaryo === "materyal-hatasi") { status = 503; data = { hata: "Materyaller yüklenemedi." }; }
                    else data = { materyaller: senaryo === "bos" || u.pathname.includes(digerId) ? [] : senaryo === "uzun" ? [{ ...materyaller[0], orijinalDosyaAdi: "UzunDosyaAdı".repeat(24) + ".pdf" }] : materyaller };
                } else throw new Error(`Beklenmeyen API isteği: ${request.method} ${u.pathname} (${senaryo})`);
            }
            await send("Fetch.fulfillRequest", { requestId, responseCode: status, responseHeaders: [
                { name: "content-type", value: "application/json" }, { name: "access-control-allow-origin", value: origin },
                { name: "access-control-allow-credentials", value: "true" }, { name: "access-control-allow-methods", value: "GET,POST,PUT,PATCH,OPTIONS" }, { name: "access-control-allow-headers", value: "content-type" }], body: Buffer.from(JSON.stringify(data)).toString("base64") }, m.sessionId);
        } catch (err) { if (!kapali && !/Invalid InterceptionId/.test(err.message)) hatalar.push(err.message); }
    };
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cdp = (method, params) => send(method, params, sessionId);
    await cdp("Network.enable"); await cdp("Network.setBlockedURLs", { urls: ["https://*"] });
    await cdp("Fetch.enable", { patterns: [{ urlPattern: "*" }] }); await cdp("Runtime.enable");
    const evaluate = async expression => { const r = await cdp("Runtime.evaluate", { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    const bekle = async ifade => { for (let i = 0; i < 120; i++) { if (await evaluate(`Boolean(${ifade})`)) return; await gecik(100); } throw new Error(`Arayüz bekleme sınırı: ${ifade}`); };
    const ac = (path, theme = "dark") => cdp("Page.navigate", { url: `${origin}/${basename(alan)}/fixture.html?path=${encodeURIComponent(path)}&theme=${theme}` });
    const sayfa = `/dersler/${dersId}/konular`;
    const hazir = () => bekle("document.querySelectorAll('.konu-dali').length===3 && document.querySelectorAll('.konu-materyal').length===6");
    const sayilariDogrula = async (ana, alt) => assert.deepEqual(await evaluate("[...document.querySelectorAll('.konu-sayilari dd')].map(e=>Number(e.textContent))"), [ana, alt]);
    // Mevcut sidebar'ın 300 ms margin geçişi bitmeden dar ara kareyi ölçme.
    const yerlesti = () => bekle("document.querySelector('.ders-konu-sayfasi')?.getBoundingClientRect().width>innerWidth-(innerWidth>=1024?341:innerWidth>=640?49:33)");
    const tasmiyor = async () => assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth"), "Sayfa yatay taşmamalı");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1350, deviceScaleFactor: 1, mobile: false });
    await ac(sayfa); await hazir();
    await sayilariDogrula(3, 4);
    await bekle("document.querySelectorAll('.konu-alt .konu-hakimiyet').length===4");
    await bekle("document.querySelector('[aria-label=\"2 çalışma kartı\"]')");
    assert.equal(await evaluate("document.querySelector('.konu-ana-sec .konu-kart-sayisi').getAttribute('aria-label')"), "1 çalışma kartı");
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.konu-alt .konu-hakimiyet-satir')].map(e=>[Math.round(parseFloat(e.children[0].firstElementChild.style.width)),e.children[1].textContent,e.children[2].textContent])"), [
        [40, "%40", "Zayıf"],
        [50, "%50", "Geliştirilmeli"],
        [80, "%80", "İyi"],
        [67, "%67", "Geliştirilmeli"],
    ]);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.konu-soru-sayisi')].map(e=>e.textContent)"), ["10 soru", "10 soru", "5 soru", "3 soru"]);
    assert.ok(await evaluate("[...document.querySelectorAll('.konu-alt-sayilari')].every(e=>{const [kart,soru]=e.children;return kart.offsetLeft===soru.offsetLeft && kart.offsetTop<soru.offsetTop})"));
    assert.equal(await evaluate("document.querySelector('[data-durum=yeterli_veri_yok] .konu-hakimiyet-seviye').textContent"), "Henüz Veri Yok");
    assert.equal(await evaluate("document.querySelector('.konu-hakimiyet-bilgi').textContent.trim()"), "Hâkimiyet seviyeni daha iyi belirlemek için en az 5 soru çözmelisin.");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.konu-hakimiyet-bilgi')).color"), "rgb(251, 191, 36)");
    const hakimiyetRenkleri = () => evaluate("[...document.querySelectorAll('.konu-hakimiyet-satir > span,.konu-hakimiyet-cubuk > span,.konu-hakimiyet-seviye,.konu-hakimiyet-bilgi')].map(e=>{const s=getComputedStyle(e);return [s.color,s.backgroundColor,s.borderColor]})");
    const koyuHakimiyetRenkleri = await hakimiyetRenkleri();
    const cubukOrani = () => evaluate("(()=>{const e=document.querySelector('.konu-hakimiyet-cubuk'),genislik=e.getBoundingClientRect().width;e.style.flex='1 0 36px';e.style.minWidth='0';const eski=e.getBoundingClientRect().width;e.removeAttribute('style');return genislik/eski})()");
    assert.ok(Math.abs(await cubukOrani() - .8) < .01);
    assert.equal(await evaluate("document.querySelectorAll('.konu-ana .konu-hakimiyet').length"), 3);
    const konuStili = await evaluate("(()=>{const e=document.querySelector('.konu-ana');return {zemin:getComputedStyle(e).backgroundColor,kenar:getComputedStyle(e).borderColor,baslik:getComputedStyle(document.querySelector('.konu-ana-baslik')).fontSize}})()");
    assert.equal(await evaluate("document.querySelector('.konu-ders-koku h3').textContent"), ders.dersAdi);
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.konu-dosya-adi')].map(e=>e.textContent)"), materyaller.map(m => m.orijinalDosyaAdi));
    assert.equal(await evaluate("document.querySelectorAll('.konu-materyal-paneli button,.konu-materyal-paneli a,.konu-materyal-paneli input').length"), 0, "Materyal paneli tamamen salt okunur");
    assert.equal(await evaluate("document.querySelectorAll('.ders-konu-sayfasi input,.ders-konu-sayfasi select').length"), 0);
    assert.equal(await evaluate("document.querySelectorAll('.konu-dosya-boyutu').length"), 5, "Eksik boyut uydurulmamalı");
    assert.ok(await evaluate("(()=>{const a=document.querySelector('.konu-harita-karti').getBoundingClientRect(),b=document.querySelector('.konu-materyal-paneli').getBoundingClientRect();return b.left>a.right&&Math.abs(a.top-b.top)<2})()"), "Masaüstünde iki panel yan yana");
    await evaluate("document.querySelector('.konu-alt').click()");
    await bekle("document.querySelector('.konu-alt[aria-pressed=true]')");
    assert.equal(await evaluate("document.querySelectorAll('[aria-pressed=true]').length"), 1);
    await evaluate("document.querySelector('.konu-ana-sec').click()");
    await bekle("document.querySelector('.konu-ana-sec[aria-pressed=true]')");
    assert.equal(await evaluate("document.querySelectorAll('[aria-pressed=true]').length"), 1);
    await evaluate("document.querySelector('.konu-dal-ac').click()");
    await bekle("document.querySelector('.konu-dal-ac').getAttribute('aria-expanded')==='false'");
    assert.ok(await evaluate("document.querySelector('.konu-altlar').hidden"));
    assert.ok(await evaluate("document.querySelector('.konu-ana .konu-hakimiyet').textContent.includes('%45')"));
    await sayilariDogrula(3, 4); // Kapalı dallar toplamdan düşmemeli.
    // Native butonun klavye davranışı da çalışmalı.
    await evaluate("document.querySelector('.konu-dal-ac').focus()");
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", windowsVirtualKeyCode: 13 });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await bekle("document.querySelector('.konu-dal-ac').getAttribute('aria-expanded')==='true'");
    await tasmiyor();
    await evaluate("document.activeElement.blur()");
    const masaustu = join(tmpdir(), "studyai-konu-desktop.png");
    await writeFile(masaustu, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).data, "base64"));
    await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
    await yerlesti();
    await tasmiyor();
    assert.ok(await evaluate("document.querySelector('.konu-materyal-paneli').getBoundingClientRect().top>document.querySelector('.konu-harita-karti').getBoundingClientRect().bottom"), "Mobilde paneller alt alta");
    const mobil = join(tmpdir(), "studyai-konu-mobile.png");
    const { cssContentSize } = await cdp("Page.getLayoutMetrics");
    await writeFile(mobil, Buffer.from((await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: Math.ceil(cssContentSize.height), scale: 1 } })).data, "base64"));
    await ac(sayfa, "light"); await hazir(); await tasmiyor();
    assert.equal(await evaluate("document.querySelector('.ders-konu-sayfasi').dataset.tema"), "acik");
    await bekle("document.querySelectorAll('.konu-hakimiyet').length===7");
    assert.notDeepEqual(await hakimiyetRenkleri(), koyuHakimiyetRenkleri);
    assert.ok(Math.abs(await cubukOrani() - .8) < .01);
    assert.ok(await evaluate("[...document.querySelectorAll('.konu-alt,.konu-hakimiyet')].every(e=>e.scrollWidth<=e.clientWidth+1)"));
    await tasmiyor();
    senaryo = "uzun"; await ac(sayfa); await bekle("document.querySelectorAll('.konu-alt').length===120"); await tasmiyor();
    await sayilariDogrula(15, 120);
    assert.ok(await evaluate("[...document.querySelectorAll('.konu-alt,.konu-ana-sec,.konu-materyal')].every(e=>e.scrollWidth<=e.clientWidth+1)"), "Uzun başlıklar ve dosya adları kendi kartında kırılmalı");
    await cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 844, deviceScaleFactor: 1, mobile: true }); await yerlesti(); await tasmiyor();
    await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false }); await yerlesti(); await tasmiyor();
    senaryo = "bos"; await ac(sayfa); await bekle("document.querySelector('.konu-materyal-bos')");
    await sayilariDogrula(0, 0);
    assert.ok(await evaluate("document.querySelector('.konu-harita-karti').textContent.includes('henüz bir konu haritası bulunmuyor')"));
    senaryo = "harita-hatasi"; await ac(sayfa); await bekle("document.querySelector('.konu-harita-karti [role=alert]')");
    assert.equal(await evaluate("document.querySelector('.konu-sayilari')"), null, "API hatasında sahte sıfırlar gösterilmemeli");
    assert.equal(await evaluate("document.querySelectorAll('.konu-materyal').length"), 6, "Harita hatası materyalleri engellememeli");
    senaryo = "materyal-hatasi"; await ac(sayfa); await bekle("document.querySelector('.konu-materyal-paneli [role=alert]')");
    assert.equal(await evaluate("document.querySelectorAll('.konu-dali').length"), 3);
    assert.equal(await evaluate("document.querySelector('.konu-materyal-bos')"), null, "API hatası boş liste gibi gösterilmemeli");
    senaryo = "hakimiyet-hatasi";
    const oncekiAnalizIstekleri = istekler.filter(i => i.path.endsWith("/konu-hakimiyeti")).length;
    await ac(sayfa); await hazir();
    await bekle("document.querySelector('[aria-label=\"2 çalışma kartı\"]')");
    assert.ok(istekler.filter(i => i.path.endsWith("/konu-hakimiyeti")).length > oncekiAnalizIstekleri);
    assert.equal(await evaluate("document.querySelectorAll('.konu-hakimiyet').length"), 0);
    assert.equal(await evaluate("document.querySelectorAll('.konu-soru-sayisi').length"), 0);
    senaryo = "normal"; await ac(`/dersler/${digerId}/konular`); await bekle("document.querySelector('.konu-ana-baslik')?.textContent==='Kök bulma'");
    assert.equal(await evaluate("document.querySelector('.konu-ders-koku h3').textContent"), "Sayısal Yöntemler");
    assert.equal(await evaluate("document.querySelectorAll('.konu-alt,.konu-materyal,[aria-pressed=true]').length"), 0, "Önceki dersin verisi veya seçimi kalmamalı");
    await sayilariDogrula(1, 0);
    // Hazır sayfasının yalnızca harita listesi yenilenmeli; diğer bölümler ve gezinme korunmalı.
    await ac(`/panel/dersler/${dersId}/hazir`);
    await bekle("document.querySelectorAll('.konu-dali').length===3");
    assert.deepEqual(await evaluate("(()=>{const e=document.querySelector('.konu-ana');return {zemin:getComputedStyle(e).backgroundColor,kenar:getComputedStyle(e).borderColor,baslik:getComputedStyle(document.querySelector('.konu-ana-baslik')).fontSize}})()"), konuStili, "İki sayfanın kart stili aynı olmalı");
    assert.equal(await evaluate("document.querySelectorAll('.konu-alt').length"), 4);
    assert.ok(await evaluate("document.querySelector('.ders-konu-sayfasi').textContent.includes('3 Ana Konu, 4 Alt Konu')"));
    for (const metin of ["Dersin Hazır!", "Ders Kurulum Özeti", "Artık Neler Yapabilirsin?", "Sonraki Adım"]) {
        assert.ok(await evaluate(`document.body.innerText.toLocaleLowerCase('tr-TR').includes(${JSON.stringify(metin)}.toLocaleLowerCase('tr-TR'))`), metin);
    }
    assert.ok(await evaluate("[...document.querySelectorAll('button')].some(e=>e.textContent.includes('Derse Git')&&!e.disabled)"));
    assert.equal(await evaluate("document.querySelectorAll('.ders-konu-sayfasi button:not(.konu-ana-sec):not(.konu-alt):not(.konu-dal-ac)').length"), 0, "Salt okunur haritada üretim işlemi olmamalı");
    await evaluate("document.querySelector('.konu-dal-ac').click()");
    await bekle("document.querySelector('.konu-altlar').hidden");
    await evaluate("document.querySelector('.konu-dal-ac').click()");
    await bekle("!document.querySelector('.konu-altlar').hidden");
    await tasmiyor();
    await evaluate("window.scrollTo(0,document.querySelector('.ders-konu-sayfasi').getBoundingClientRect().top+scrollY-100)");
    const hazirMasaustu = join(tmpdir(), "studyai-hazir-harita-desktop.png");
    await writeFile(hazirMasaustu, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).data, "base64"));
    await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
    await yerlesti(); await tasmiyor();
    assert.ok(await evaluate("[...document.querySelectorAll('.konu-ana,.konu-alt')].every(e=>e.scrollWidth<=e.clientWidth+1)"));
    senaryo = "uzun"; await ac(`/panel/dersler/${dersId}/hazir`, "light");
    await bekle("document.querySelectorAll('.konu-alt').length===120"); await tasmiyor();
    assert.ok(await evaluate("[...document.querySelectorAll('.konu-ana,.konu-alt')].every(e=>e.scrollWidth<=e.clientWidth+1)"));
    assert.equal(await evaluate("document.querySelector('.ders-konu-sayfasi').dataset.tema"), "acik");
    assert.ok(istekler.some(i => i.path === `/dersler/${dersId}/konu-haritasi`));
    assert.ok(istekler.some(i => i.path === `/materyaller/ders/${dersId}`));
    assert.ok(istekler.every(i => i.method === "GET"));

    senaryo = "plan";
    const planListesi = "/panel/calisma-plani";
    const dugme = (ad, kapsam = "document") => `[...((${kapsam})?.querySelectorAll('button') ?? [])].find(e=>e.textContent.trim()===${JSON.stringify(ad)})`;
    const tikla = async (ad, kapsam) => {
        const ifade = dugme(ad, kapsam);
        await bekle(`${ifade} && !${ifade}.disabled`);
        await evaluate(`${ifade}.click()`);
    };
    await ac(planListesi, "light");
    await tikla("Çalışma Planı Oluştur");
    await bekle("document.querySelectorAll('dialog[open] input[type=radio]').length===2");
    assert.equal(planKaydi, false);
    assert.equal(await evaluate("document.querySelector('dialog button[type=submit]').disabled"), true);
    await tasmiyor();
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await bekle("!document.querySelector('dialog[open]')");
    assert.equal(await evaluate("document.activeElement.textContent.trim()"), "Çalışma Planı Oluştur");
    await tikla("Çalışma Planı Oluştur");
    await bekle("document.querySelectorAll('dialog input[type=radio]').length===2");
    const secenekIstekSayisi = () => istekler.filter(i => i.path.endsWith("/ders-secenekleri")).length;
    const aramaOncesiIstek = secenekIstekSayisi();
    const ara = metin => evaluate(`(() => {
        const e = document.querySelector('dialog input[type=search]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(metin)});
        e.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.ok(await evaluate("document.querySelector('dialog input[type=radio]').disabled && document.querySelector('dialog').textContent.includes('Sınava 2 gün kaldı')"));
    await ara("sayisal yontemler");
    await bekle("document.querySelectorAll('dialog input[type=radio]').length===1");
    assert.ok(await evaluate("document.querySelector('dialog input[type=radio]').disabled && document.querySelector('dialog').textContent.includes('Konu haritası henüz hazır değil.')"));
    await ara("eşleşme yok");
    await bekle("document.querySelector('dialog').textContent.includes('Aramanla eşleşen ders bulunamadı.')");
    assert.equal(secenekIstekSayisi(), aramaOncesiIstek);
    await ara("");
    await bekle("document.querySelectorAll('dialog input[type=radio]').length===2");
    await evaluate("document.querySelectorAll('dialog input[type=radio]')[1].click()");
    await tikla("Plan Oluştur");
    await bekle(`location.pathname==='${planListesi}/${planId}'`);
    await bekle(dugme("Konu Tekrarını Tamamla"));
    assert.ok(await evaluate("!document.body.innerText.includes('Planı Yenile') && !document.body.innerText.includes('Orta Özet')"));
    assert.equal(istekler.filter(i => i.path.endsWith("/ozetler")).length, 1);
    await ac(`${planListesi}/${planId}`, "dark");
    await bekle(dugme("Konu Tekrarını Tamamla"));
    await tikla("Konu Tekrarını Tamamla");
    await bekle("document.body.innerText.includes('Henüz Çalışma Kartın Yok')");
    assert.ok(await evaluate(`!${dugme("Kart Tekrarını Tamamla")}`));
    assert.ok(await evaluate(`Boolean(${dugme("Bu Adımı Geç")})`));
    await evaluate("[...document.querySelectorAll('a')].find(e=>e.textContent.trim()==='Kart Oluşturmaya Git').click()");
    await bekle("location.pathname.endsWith('/calisma-kartlari') && document.querySelector('[aria-label=\"Kart filtreleri\"]')");
    assert.ok(await evaluate("document.body.innerText.includes('Bugünkü Tekrarlar')"));
    kartDurumu = "ilgisiz";
    await ac(`${planListesi}/${planId}`, "dark");
    await bekle("document.body.innerText.includes('Bu konuya ait çalışma kartı bulunmuyor.')");
    assert.ok(await evaluate("!document.body.innerText.includes('Kart Oluşturmaya Git')"));
    await tikla("Bu Adımı Geç");
    await bekle("document.body.innerText.includes('Tekrar Edilecek Yanlış Soru Yok')");
    assert.equal(gorevler[1].durum, "atlandi");
    gorevler[1].durum = "devam_ediyor";
    gorevler[2].durum = "bekliyor";
    Object.assign(plan, { tamamlanan: 1, atlanan: 0, ilerlenen: 1, yuzde: 25 });
    kartDurumu = "dolu";
    await ac(`${planListesi}/${planId}`, "dark");
    await bekle("document.body.innerText.includes('Büyüme hızını nasıl gösteririz?')");
    assert.ok(await evaluate("!document.body.innerText.includes('İlgisiz kart')"));
    assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Kart filtreleri\"]'))"), false);
    await tikla("Sonraki");
    await bekle("document.body.innerText.includes('İkinci çalışma kartı')");
    await tikla("Önceki");
    await evaluate("document.querySelector('[aria-label=\"Konu Filtresi, Tüm Alt Konular\"]').click()");
    const bosAltKonu = "[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.includes('Zaman ve alan karmaşıklığı'))";
    await bekle(bosAltKonu);
    await evaluate(`${bosAltKonu}.click()`);
    await bekle("document.body.innerText.includes('Bu konuya ait çalışma kartı bulunamadı.')");
    await tikla("Tüm kartlara dön");
    await evaluate("document.querySelector('[aria-label=\"Yıldız ekle\"]').click()");
    await bekle("document.querySelector('[aria-label=\"Yıldızı kaldır\"]')");
    await evaluate("document.querySelector('[aria-label=\"Cevabı görmek için kartı çevir\"]').click()");
    await bekle("document.body.innerText.includes('Cevabı ne kadar kolay hatırladınız?')");
    assert.equal(gorevler[1].durum, "devam_ediyor");
    assert.equal(tekrarKarti.sonDegerlendirmeTarihi, undefined);
    await evaluate("[...document.querySelectorAll('button')].find(e=>e.textContent.startsWith('Orta')&&e.textContent.includes('gün')).click()");
    await tikla("Kart Tekrarını Tamamla");
    await bekle("document.body.innerText.includes('Bu konuya ait tekrar edilmesi gereken yanlış sorun bulunmuyor.')");
    assert.equal(tekrarKarti.zorluk, "orta");
    assert.equal(gorevler[1].durum, "tamamlandi");
    await tikla("Sonraki Adıma Geç");
    await bekle(dugme("Testi Oluştur"));
    assert.ok(await evaluate("document.body.innerText.includes('Bilgini Test Et') && document.body.innerText.includes('Zorluk Seviyesi')"));
    assert.equal(istekler.filter(i => i.path.endsWith("/test") && i.method === "POST").length, 0);
    await tikla("Testi Oluştur");
    await bekle("location.pathname.endsWith('/coz')");
    await tikla("Testi Bitir");
    await tikla("Testi Bitir", "document.querySelector('[role=dialog]')");
    await bekle(`location.pathname==='${planListesi}/${planId}'`);
    await bekle("document.body.innerText.includes('Cevapları İncele (20 Soru)')");
    assert.ok(await evaluate("document.body.innerText.includes('3 tamamlanan · 1 atlanan')"));
    assert.equal(await evaluate("document.querySelector('#tamamlama-basligi')"), null);
    const bitirDugmesi = dugme("Çalışmayı Bitir");
    assert.ok(await evaluate(`Boolean([...document.querySelectorAll('h2')].find(e=>e.textContent.includes('Cevapları İncele')).compareDocumentPosition(${bitirDugmesi}) & Node.DOCUMENT_POSITION_FOLLOWING)`));
    await evaluate("[...document.querySelectorAll('button[aria-expanded]')].find(e=>e.textContent.includes('Soru metni 20')).click()");
    await bekle("document.body.innerText.includes('Soru için kayıtlı açıklama.')");
    const yazmaSayisi = () => istekler.filter(i => i.method !== "GET").length;
    const yazilan = yazmaSayisi();
    await evaluate(`(() => { const e = ${bitirDugmesi}; e.click(); e.click(); })()`);
    await bekle("document.querySelector('#tamamlama-basligi') && document.body.innerText.includes('İlk hâkimiyet değerlendirmen tamamlandı.')");
    assert.ok(await evaluate("document.body.innerText.includes('Henüz Veri Yok') && document.body.innerText.includes('%0')"));
    assert.equal(await evaluate("document.querySelectorAll('main a, main button').length"), 1);
    assert.equal(await evaluate("document.querySelectorAll('main [aria-label=\"Çalışma adımları\"]').length"), 0);
    assert.equal(await evaluate("[...document.querySelectorAll('main li')].filter(e=>e.textContent.includes('Atlandı')).length"), 1);
    for (const [ilk, son, metin] of [[35, 65, "+30 Puan Gelişim"], [65, 35, "-30 Puan Düşüş"], [65, 65, "Hâkimiyet seviyen değişmedi."]]) {
        Object.assign(plan, { hakimiyet: ilk, bitisHakimiyeti: son });
        await ac(`${planListesi}/${planId}?gorunum=tamamlandi`, "light");
        await bekle(`document.body.innerText.includes(${JSON.stringify(metin)})`);
        assert.equal(await evaluate("document.querySelectorAll('main [role=progressbar]').length"), 2);
        assert.equal(await evaluate("document.activeElement.id"), "tamamlama-basligi");
    }
    assert.equal(yazmaSayisi(), yazilan);
    await tasmiyor();
    await evaluate("document.querySelector('main a').click()");
    const planBaglantisi = `document.querySelector('section[aria-labelledby="planlar-baslik"] a[href="${planListesi}/${planId}"]')`;
    await bekle(`location.pathname==='${planListesi}' && ${planBaglantisi}?.textContent.includes('Büyüme Analizi')`);
    await evaluate(`${planBaglantisi}.click()`);
    await bekle(dugme("Çalışmayı Bitir"));
    assert.equal(yazmaSayisi(), yazilan);
    assert.deepEqual(hatalar, []);
    console.log(JSON.stringify({ sonuc: "başarılı", senaryolar: ["Konular ve Hazır sayfası", "hâkimiyet ve ön değerlendirme", "klavye, temalar, mobil ve uzun konu listesi", "ders seçimi ve odak", "yenileme sonrası plan", "kayıtlı özet", "kart kapsamı, yıldızlama ve değerlendirme", "yanlış adımını atlama", "20 soruluk testten otomatik dönüş ve sonuç"], istekSayisi: istekler.length, masaustu, mobil, hazirMasaustu }));
} finally {
    kapali = true;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: 999999, method: "Browser.close" }));
    if (browser && browser.exitCode === null) { const bitti = new Promise(r => browser.once("exit", r)); browser.kill(); await Promise.race([bitti, gecik(3000)]); }
    ws?.close(); vite?.httpServer?.closeAllConnections(); await vite?.close();
    assert.ok(resolve(alan).startsWith(root + sep)); await rm(alan, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
