import assert from "node:assert/strict";
import { test } from "node:test";
import { bildirimGuncellemesiGerekli, bildirimHedefi } from "../src/utils/bildirimYardimcilari.mjs";

const dersId = "1".repeat(24);
const kaynakId = "2".repeat(24);

test("Bildirim hedefleri kayıt kimliklerinden mevcut sayfalara gider", () => {
    const kaynak = { dersId, kaynakId };
    assert.equal(bildirimHedefi({ ...kaynak, tur: "sinav" }), `/panel/sinavlarim#sinav-${kaynakId}`);
    assert.equal(bildirimHedefi({ ...kaynak, tur: "kart_tekrari" }), `/dersler/${dersId}/tekrarlar`);
    assert.equal(bildirimHedefi({ ...kaynak, tur: "calisma_plani" }), `/panel/calisma-plani/${kaynakId}`);
    assert.equal(bildirimHedefi({ ...kaynak, tur: "sinav", kaynakId: "https://example.test" }), null);
    assert.equal(bildirimHedefi({ ...kaynak, tur: "gecersiz" }), null);
});

test("Öğrenme verisini ilgilendiren başarılı cevaplar bildirim yenilemesine girer", () => {
    const gunceller = (method, url, data, girdi) => bildirimGuncellemesiGerekli({ config: { method, url, data: girdi }, data });
    const kart = `/dersler/${dersId}/calisma-kartlari/${kaynakId}`;
    const testSonucu = `/dersler/${dersId}/testler/${kaynakId}/tamamla`;
    const plan = `/calisma-planlari/${kaynakId}`;
    assert.ok(gunceller("post", "/sinavlar"));
    assert.ok(gunceller("put", `/sinavlar/${kaynakId}`));
    assert.ok(gunceller("delete", `/sinavlar/${kaynakId}`));
    assert.ok(gunceller("delete", `/dersler/${dersId}`));
    assert.ok(gunceller("post", "/calisma-planlari"));
    assert.ok(gunceller("delete", "/calisma-planlari"));
    assert.ok(gunceller("post", `${plan}/yenile`));
    assert.ok(gunceller("patch", `${plan}/gorevler/${dersId}`));
    assert.ok(gunceller("get", plan, { plan: {} }));
    assert.ok(gunceller("patch", kart, {}, '{"zorluk":"zor"}'));
    assert.ok(gunceller("patch", `${kart}/tekrar/sifirla`));
    assert.ok(gunceller("post", testSonucu, { test: { calismaPlaniId: kaynakId } }));
    assert.equal(gunceller("get", "/calisma-planlari", { planlar: [] }), false);
    assert.equal(gunceller("get", "/sinavlar"), false);
    assert.equal(gunceller("patch", kart, {}, '{"goruldu":true}'), false);
    assert.equal(gunceller("patch", kart, {}, "bozuk veri"), false);
    assert.equal(gunceller("post", testSonucu, { test: {} }), false);
    assert.equal(gunceller("post", "/bildirimler/senkronize"), false);
});
