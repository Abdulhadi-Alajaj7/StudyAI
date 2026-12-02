import assert from "node:assert/strict";
import { test } from "node:test";
import api from "../src/api.js";
import { calismaPlaniApi } from "../src/services/calismaPlaniApi.mjs";
import { bagliPlanYolu, planGorevBaglantisiniOku, testPlanSorgusu } from "../src/utils/calismaPlaniYollari.mjs";

test("toplu silme oturumla yapılır ve kullanıcı kimliği göndermez", async t => {
    const sil = t.mock.method(api, "delete", async () => ({ data: { basarili: true } }));
    assert.deepEqual(await calismaPlaniApi.tumunuSil(), { basarili: true });
    assert.deepEqual(sil.mock.calls[0].arguments, ["/calisma-planlari", { withCredentials: true, signal: undefined }]);
});

test("test dönüş yolu yalnızca API'nin güncel plan bağlantısını kullanır", () => {
    const plan = "111111111111111111111111";
    const gorev = "222222222222222222222222";
    const sorgu = `?plan=${plan}&gorev=${gorev}`;
    const baglanti = planGorevBaglantisiniOku(sorgu);
    const bagliTest = { calismaPlaniId: plan, planGorevId: gorev };
    assert.equal(testPlanSorgusu(bagliTest, baglanti), sorgu);
    assert.equal(bagliPlanYolu(bagliTest, true), `/panel/calisma-plani/${plan}?adim=${gorev}`);
    assert.equal(testPlanSorgusu({ planGorevId: gorev }, baglanti), sorgu);
    assert.equal(testPlanSorgusu(bagliTest, { ...baglanti, plan: gorev }), "");
    assert.equal(testPlanSorgusu({ kaynak: "adaptif" }, baglanti), "");
    assert.equal(bagliPlanYolu({ kaynak: "adaptif" }, true), null);
});
