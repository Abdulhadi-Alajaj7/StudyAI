import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { setTimeout as bekle } from "node:timers/promises";
import { createServer } from "vite";

const kok = resolve(process.cwd());
const profil = await mkdtemp(join(kok, ".calisma-plani-browser-"));
const planYolu = "/panel/calisma-plani";
const planApi = "/api/calisma-planlari";
const planId = "111111111111111111111111";
const dersId = "222222222222222222222222";
const testId = "333333333333333333333333";
const gorevId = "444444444444444444444444";
const kartGoreviId = "888888888888888888888888";
const kartYolu = `/api/dersler/${dersId}/calisma-kartlari`;
const dersYolu = `/dersler/${dersId}`;
const testYolu = `${dersYolu}/testler/${testId}`;
const ders = { _id: dersId, dersAdi: "İstatistik", renk: "violet", simge: "desktop", materyallerOnaylandi: true };
const hakimiyet = { gosterimYuzdesi: 56, gosterimDurumu: "gelistirilmeli" };
const dersler = [
    { ...ders, hakimiyet, uygun: true, sinav: { kalanGun: 2 } },
    { _id: "555555555555555555555555", dersAdi: "Malzeme Bilimi", hakimiyet, uygun: false,
        uygunOlmamaNedeni: "Ders materyalleri henüz onaylanmadı." },
    { _id: "666666666666666666666666", dersAdi: "Astronomi", hakimiyet, uygun: false,
        uygunOlmamaNedeni: "Konu haritası henüz hazır değil." },
];
const test = {
    _id: testId, dersId, kaynak: "adaptif", durum: "devam_ediyor", kapsamTuru: "konu", konuId: "eda",
    konuBasligi: "Keşifsel Analiz", soruSayisi: 1, zorluk: "orta",
    sorular: [{ _id: "777777777777777777777777", metin: "Örnek çalışma sorusu", konuId: "eda",
        ogrenciCevabi: "A", secenekler: ["A", "B", "C", "D"].map(anahtar => ({ anahtar, metin: `Seçenek ${anahtar}` })) }],
};
const tamamlanan = { ...test, durum: "tamamlandi", sonuc: { dogruSayisi: 1, yanlisSayisi: 0, bosSayisi: 0, basariOrani: 100 },
    sorular: test.sorular.map(soru => ({ ...soru, dogruCevap: "A", aciklama: "Doğru cevap açıklaması" })) };
let planlar = [{ _id: planId, dersAdi: ders.dersAdi, konuAdi: "Keşifsel Analiz", ders, gun: "2026-12-02",
    aktif: true, durum: "devam_ediyor", toplam: 4, tamamlanan: 1, yuzde: 25 }];
let silmeSayisi = 0, silmeyiYanitle, planDetayIstekleri = 0, vite, chromium, ws;
let planDetayi, kartlar = [], kartYazmalari = [], gecisYazmalari = [];
const hatalar = [];
async function istekGovdesi(req) {
    let veri = "";
    for await (const parca of req) veri += parca;
    return JSON.parse(veri);
}
const apiTaklidi = {
    name: "calisma-plani-test-api",
    transformIndexHtml() {
        return [{ tag: "script", injectTo: "head-prepend",
            children: "localStorage.setItem('studyai-theme', new URLSearchParams(location.search).get('theme') || 'dark');" }];
    },
    configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
            const { pathname } = new URL(req.url, "http://127.0.0.1");
            if (!pathname.startsWith("/api/")) return next();
            const yanit = (veri, kod = 200) => {
                res.writeHead(kod, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(veri));
            };
            if (pathname === "/api/auth/profil") return yanit({ kullanici: {
                id: dersId, kullaniciAdi: "Test Öğrencisi", email: "test@example.test",
            } });
            if (pathname === "/api/bildirimler/senkronize") {
                const kalan = planDetayi?.gorevler.filter(gorev => ["bekliyor", "devam_ediyor"].includes(gorev.durum)).length;
                return yanit({ kullaniciId: dersId, okunmamisSayisi: kalan ? 1 : 0, bildirimler: kalan ? [{
                    _id: "999999999999999999999999", tur: "calisma_plani", kaynakId: planId, dersId,
                    baslik: "Çalışma planın seni bekliyor", mesaj: `Keşifsel Analiz · ${kalan} adım kaldı.`,
                    dersAdi: ders.dersAdi, tarih: "2026-12-02", okundu: false,
                }] : [] });
            }
            if (pathname === planApi && req.method === "GET") return yanit({ planlar });
            if (pathname === planApi && req.method === "DELETE") {
                silmeSayisi++;
                const basarili = await new Promise(resolve => { silmeyiYanitle = resolve; });
                silmeyiYanitle = null;
                if (!basarili) return yanit({ hata: "Geçici silme hatası." }, 503);
                planlar = [];
                return yanit({ basarili: true });
            }
            if (pathname === `${planApi}/ders-secenekleri`) return yanit({ dersler });
            if (pathname === `${planApi}/${planId}`) {
                planDetayIstekleri++;
                if (planDetayi) return yanit({ plan: planDetayi });
            }
            if (pathname === kartYolu) return yanit({ kartlar, dersKartTamamlandi: true });
            if (pathname.startsWith(kartYolu + "/") && req.method === "PATCH") {
                const girdi = await istekGovdesi(req);
                const kart = kartlar.find(kart => pathname === `${kartYolu}/${kart._id}`);
                kartYazmalari.push([kart._id, girdi]);
                Object.assign(kart, {
                    zorluk: girdi.zorluk, sonDegerlendirmeTarihi: "2026-12-02T14:30:00Z",
                    sonrakiTekrarTarihi: "2026-12-03T00:00:00+03:00", __v: kart.__v + 1,
                });
                return yanit({ kart });
            }
            if (pathname === `${planApi}/${planId}/gorevler/${kartGoreviId}` && req.method === "PATCH") {
                gecisYazmalari.push(await istekGovdesi(req));
                const degerlendirilen = kartlar.filter(kart => kart.sonDegerlendirmeTarihi).length;
                planDetayi.gorevler[1].durum = degerlendirilen ? "tamamlandi" : "atlandi";
                planDetayi.gorevler[2].durum = "devam_ediyor";
                Object.assign(planDetayi, { tamamlanan: degerlendirilen ? 2 : 1, ilerlenen: 2, yuzde: 67 });
                return yanit({ plan: planDetayi });
            }
            if (pathname === "/api" + dersYolu) return yanit({ ders });
            if (pathname.endsWith("/genel-bakis")) return yanit({ genelHakimiyet: { yuzde: 56 } });
            if (pathname === "/api" + testYolu) return yanit({ test });
            if (pathname === `/api${testYolu}/son-soru`) return yanit({ basarili: true });
            if ([`/api${testYolu}/tamamla`, `/api${testYolu}/sonuc`].includes(pathname)) return yanit({ test: tamamlanan });
            return yanit({ hata: "Kayıt bulunamadı." }, 404);
        });
    },
};

const oncekiApi = process.env.VITE_API_BASE_URL;
try {
    let tarayiciYolu;
    for (const yol of [process.env.STUDYAI_TEST_BROWSER, "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/chromium"].filter(Boolean)) {
        if (await access(yol).then(() => true, () => false)) { tarayiciYolu = yol; break; }
    }
    assert.ok(tarayiciYolu, "Kurulu Chromium bulunamadı.");
    process.env.VITE_API_BASE_URL = "/api";
    vite = await createServer({ plugins: [apiTaklidi], cacheDir: join(profil, "vite-cache"),
        server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, logLevel: "error" });
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    chromium = spawn(tarayiciYolu, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--no-first-run",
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
    const istekler = new Map();
    let sayac = 0;
    ws.onmessage = ({ data }) => {
        const { id, method, params, error, result } = JSON.parse(data);
        if (method === "Runtime.exceptionThrown") hatalar.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
        const istek = istekler.get(id);
        if (!istek) return;
        clearTimeout(istek.timer);
        istekler.delete(id);
        if (error) istek.reject(new Error(error.message));
        else istek.resolve(result);
    };
    const gonder = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const id = ++sayac;
        const timer = setTimeout(() => { istekler.delete(id); reject(new Error(`DevTools zaman aşımı: ${method}`)); }, 10000);
        istekler.set(id, { resolve, reject, timer });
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
    const beklenen = async (ifade) => {
        for (let i = 0; i < 220; i++) {
            if (await (typeof ifade === "function" ? ifade() : degerlendir(ifade))) return;
            await bekle(50);
        }
        assert.fail(`Beklenen koşul oluşmadı: ${ifade}`);
    };
    const dugme = (metin, secici = "button") => `[...document.querySelectorAll(${JSON.stringify(secici)})].find(b => b.textContent.trim() === ${JSON.stringify(metin)})`;
    const tikla = async (metin, secici) => {
        const ifade = dugme(metin, secici);
        await beklenen(`Boolean(${ifade})`);
        await degerlendir(`${ifade}.click()`);
    };
    const metinVar = (metin, secici = "body") => beklenen(`document.querySelector(${JSON.stringify(secici)})?.textContent.includes(${JSON.stringify(metin)})`);
    const ekran = (width, height, mobile) => cdp("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    const ac = (yol, tema) => cdp("Page.navigate", { url: origin + yol + (yol.includes("?") ? "&" : "?") + `theme=${tema}` });
    const onayla = () => tikla("Tüm Planları Sil", "dialog button");

    await ekran(1280, 900, false);
    await ac(planYolu, "dark");
    await metinVar("Keşifsel Analiz");
    const sil = dugme("Planları Sil"), olustur = dugme("Çalışma Planı Oluştur");
    assert.ok(await degerlendir(`${sil}.getBoundingClientRect().right < ${olustur}.getBoundingClientRect().left`));
    await tikla("Planları Sil");
    await metinVar("Çalışma Planları Silinsin mi?", "dialog[open]");
    const koyuZemin = await degerlendir("getComputedStyle(document.querySelector('dialog')).backgroundColor");
    assert.equal(await degerlendir("document.activeElement.textContent.trim()"), "Vazgeç");
    assert.equal(silmeSayisi, 0);
    await tikla("Vazgeç", "dialog button");
    assert.equal(silmeSayisi, 0);
    assert.ok(await degerlendir(`document.activeElement === ${sil}`));

    await tikla("Planları Sil");
    await onayla();
    await beklenen(() => typeof silmeyiYanitle === "function");
    await metinVar("Siliniyor…", "dialog");
    assert.ok(await degerlendir(`[...document.querySelectorAll("dialog button")].every(b => b.disabled)`));
    await degerlendir("document.querySelector('dialog form').requestSubmit()");
    silmeyiYanitle(false);
    await beklenen("Boolean(document.querySelector('dialog [role=alert]'))");
    assert.equal(silmeSayisi, 1);
    await metinVar("Keşifsel Analiz");
    await tikla("Vazgeç", "dialog button");

    await ekran(360, 620, true);
    await ac(planYolu, "light");
    await metinVar("Keşifsel Analiz");
    await tikla("Planları Sil");
    assert.notEqual(await degerlendir("getComputedStyle(document.querySelector('dialog')).backgroundColor"), koyuZemin);
    assert.ok(await degerlendir(`(() => {
        const d = document.querySelector("dialog"), r = d.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && d.querySelector("footer").getBoundingClientRect().bottom <= innerHeight;
    })()`));
    await metinVar("Oluşturulan özetler, testler, çalışma kartları ve öğrenme ilerlemeniz korunacaktır.", "dialog");
    await degerlendir("window.planSayfasiIsareti = true");
    await onayla();
    await beklenen(() => typeof silmeyiYanitle === "function");
    silmeyiYanitle(true);
    await metinVar("Tüm çalışma planları silindi.", "[role=status]");
    await metinVar("Henüz çalışma planın yok.");
    assert.ok(await degerlendir(`${sil}.disabled && window.planSayfasiIsareti && !document.querySelector('dialog')`));
    assert.equal(silmeSayisi, 2);

    await tikla("Çalışma Planı Oluştur");
    await metinVar("Ders materyalleri henüz onaylanmadı.", "dialog");
    await metinVar("Konu haritası henüz hazır değil.", "dialog");
    await metinVar("Sınava 2 gün kaldı", "dialog");
    assert.deepEqual(await degerlendir("[...document.querySelectorAll('dialog input[type=radio]')].map(i => [i.getAttribute('aria-label'), i.disabled])"),
        [["İstatistik", false], ["Malzeme Bilimi", true], ["Astronomi", true]]);
    await degerlendir(`(() => {
        const alan = document.querySelector('input[type=search]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(alan, "Astronomi");
        alan.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await beklenen("document.querySelectorAll('dialog input[type=radio]').length === 1");
    await tikla("Vazgeç", "dialog button");

    await ac(`${testYolu}/coz?plan=${planId}&gorev=${gorevId}`, "light");
    await metinVar("Örnek çalışma sorusu");
    assert.equal(await degerlendir("location.search"), "");
    await tikla("Testi Bitir");
    await tikla("Testi Bitir", "[aria-modal=true] button");
    await metinVar("Test Sonucu");
    assert.equal(await degerlendir("location.pathname + location.search"), `${testYolu}/sonuc`);
    assert.equal(planDetayIstekleri, 0);

    for (const degerlendirmeSayisi of [0, 1, 2, 3]) {
        kartYazmalari = [];
        gecisYazmalari = [];
        kartlar = Array.from({ length: 3 }, (_, i) => ({
            _id: String(i + 8).padStart(24, "0"), konuId: "olcum", soru: `İzole kart ${i + 1}`, cevap: "Yanıt",
            goruldu: true, zorluk: null, __v: 0, tekrarSureleri: { zor: 1, orta: 2, kolay: 3 },
            sonrakiTekrarTarihi: null,
        }));
        planDetayi = {
            _id: planId, dersId, dersAdi: ders.dersAdi, konuId: "eda", konuAdi: "Keşifsel Analiz", gun: "2026-12-02",
            kapsam: "ana", aktif: true, kaynakVar: true, durum: "devam_ediyor", toplam: 3, tamamlanan: 1, yuzde: 33,
            altKonular: [{ konuId: "olcum", baslik: "Ölçüm" }], gorevler: [
                { _id: gorevId, tur: "ozet", durum: "tamamlandi" },
                { _id: kartGoreviId, tur: "kart", durum: "devam_ediyor" },
                { _id: testId, tur: "adaptif", durum: "bekliyor" },
            ],
        };
        await ac(`${planYolu}/${planId}`, degerlendirmeSayisi ? "dark" : "light");
        const tamamla = dugme("Kart Tekrarını Tamamla");
        await beklenen(`Boolean(${tamamla}) && !${tamamla}.disabled`);
        for (let i = 0; i < degerlendirmeSayisi; i++) {
            const cevir = "document.querySelector('button[aria-label=\"Cevabı görmek için kartı çevir\"]')";
            await degerlendir(`${cevir}.click()`);
            const zor = "[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Zor') && b.textContent.includes('1 gün'))";
            await beklenen(`Boolean(${zor}) && !${zor}.disabled`);
            await degerlendir(`${zor}.click()`);
            await beklenen(() => kartYazmalari.length === i + 1);
            await beklenen(`!${tamamla}.disabled && !(${zor})`);
        }
        assert.equal(await degerlendir(`Boolean(${dugme("Bu Adımı Geç")})`), false);
        const kartlarOnce = structuredClone(kartlar);
        await tikla("Kart Tekrarını Tamamla");
        await metinVar("Adaptif Test", "#plan-adim-basligi");
        assert.deepEqual(gecisYazmalari, [{ onay: true }]);
        assert.equal(kartYazmalari.length, degerlendirmeSayisi);
        assert.deepEqual(kartlar, kartlarOnce);
        assert.equal(await degerlendir('document.querySelector("[role=progressbar]").getAttribute("aria-valuenow")'), "67");
        if (!degerlendirmeSayisi) await metinVar("Atlandı", "nav[aria-label='Çalışma adımları']");
        await cdp("Page.reload");
        await metinVar("Adaptif Test", "#plan-adim-basligi");
        await beklenen("document.querySelector('.bildirim-rozet')?.textContent === '1'");
        await degerlendir("document.querySelector('.bildirim-zil').click()");
        await metinVar("1 adım kaldı", ".bildirim-paneli");
    }
    assert.deepEqual(hatalar, []);
    console.log("Çalışma Planım Chromium senaryoları başarılı.");
} finally {
    if (oncekiApi === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = oncekiApi;
    silmeyiYanitle?.(false);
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
