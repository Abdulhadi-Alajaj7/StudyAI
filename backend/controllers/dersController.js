
import mongoose from "mongoose";
import Ders from "../models/Ders.js";
import Materyal from "../models/Materyal.js";
import MetinParcasi from "../models/MetinParcasi.js";
import KonuHaritasi from "../models/KonuHaritasi.js";
import Sohbet from "../models/Sohbet.js";
import Mesaj from "../models/Mesaj.js";
import DersOzeti from "../models/DersOzeti.js";
import Test from "../models/Test.js";
import CalismaKarti from "../models/CalismaKarti.js";
import Sinav from "../models/Sinav.js";
import GunlukPlan from "../models/GunlukPlan.js";
import { mevcutDersFiltresi } from "../utils/mevcutDersFiltresi.js";
import { guvenliDosyaSil } from "../utils/dosyaIslemleri.js";
import { dersAdiAnahtariniOlustur, dersBilgileriniDogrula, DERS_ADI_CAKISMA_MESAJI } from "../utils/dersDogrulama.js";
import { dersKartiIstatistikleriniGetir } from "../services/dersKartiIstatistikService.js";

const SOHBET_MESAJ_KILIDI_MS = 2 * 60 * 1000;
const adCakismasi = res => res.status(409).json({ hata: DERS_ADI_CAKISMA_MESAJI, kod: "DERS_ADI_CAKISMASI" });
const eskiAdCakisiyorMu = async (kullaniciId, anahtar, dersId) => {
  const kayitlar = await Ders.find({
    kullaniciId, dersAdiAnahtari: { $exists: false }, ...(dersId && { _id: { $ne: dersId } })
  }).select("dersAdi").lean();
  return kayitlar.some(kayit => dersAdiAnahtariniOlustur(kayit.dersAdi) === anahtar);
};

/* =========================
   Ders Oluştur
========================= */
export const dersOlustur = async (req, res) => {
  try {
    const { dersAdi, aciklama, donem, dersKodu, renk, simge } = req.body;

    const hata = dersBilgileriniDogrula(req.body);
    if (hata) return res.status(400).json({ hata });
    await Ders.init();
    const dersAdiAnahtari = dersAdiAnahtariniOlustur(dersAdi);
    if (await eskiAdCakisiyorMu(req.user._id, dersAdiAnahtari)) return adCakismasi(res);

    const ders = await Ders.create({
      kullaniciId: req.user._id,
      dersAdi,
      dersAdiAnahtari,
      aciklama,
      donem,
      dersKodu,
      renk,
      simge,
    });

    return res.status(201).json({
      basarili: true,
      mesaj: "Ders başarıyla oluşturuldu",
      ders: ders.toObject({ transform: (_belge, sonuc) => { delete sonuc.dersAdiAnahtari; return sonuc; } }),
    });
  } catch (hata) {
    if (hata.code === 11000) return adCakismasi(res);
    return res.status(500).json({
      hata: hata.message,
    });
  }
};

/* =========================
   Dersleri Getir
========================= */
export const dersleriGetir = async (req, res) => {
  try {
    const dersler = await Ders.find(mevcutDersFiltresi(req.user._id))
      .sort({ createdAt: -1 })
      .lean();

    const dersIds = dersler.map((ders) => ders._id);

    const materyalCounts = dersIds.length
      ? await Materyal.aggregate([
          {
            $match: {
              kullaniciId: req.user._id,
              dersId: { $in: dersIds },
            },
          },
          {
            $group: {
              _id: "$dersId",
              count: { $sum: 1 },
            },
          },
        ])
      : [];

    const materyalSayilari = new Map(
      materyalCounts.map((m) => [String(m._id), m.count])
    );

    const kartIstatistikleri = req.query?.kartIstatistikleri === "1"
      ? await dersKartiIstatistikleriniGetir(req.user._id, dersler) : null;
    const derslerWithCount = dersler.map((ders) => ({
      ...ders,
      materyalSayisi: materyalSayilari.get(String(ders._id)) || 0,
      ...(kartIstatistikleri && { kartIstatistikleri: kartIstatistikleri.get(String(ders._id)) }),
    }));

    return res.status(200).json({
      basarili: true,
      dersSayisi: derslerWithCount.length,
      dersler: derslerWithCount,
    });
  } catch (hata) {
    console.error("Dersleri getirme hatası:", hata);
    return res.status(500).json({
      hata: "Dersler getirilirken bir sunucu hatası oluştu.",
    });
  }
};

/* =========================
   Tek Ders Getir
========================= */
export const dersGetir = async (req, res) => {
  try {
    const ders = await Ders.findOne({
      _id: req.params.id,
      kullaniciId: req.user._id,
      temizleniyor: { $ne: true },
    });

    if (!ders) {
      return res.status(404).json({
        hata: "Ders bulunamadı",
      });
    }

    return res.status(200).json({
      basarili: true,
      ders,
    });
  } catch (hata) {
    return res.status(500).json({
      hata: hata.message,
    });
  }
};

/* =========================
   Ders Güncelle
========================= */
export const dersGuncelle = async (req, res) => {
  try {
    const { dersAdi, aciklama, donem, dersKodu, renk, simge } = req.body;

    const filtre = { _id: req.params.id, kullaniciId: req.user._id, temizleniyor: { $ne: true } };
    const mevcut = await Ders.findOne(filtre).select("dersAdi aciklama donem").lean();
    if (!mevcut) return res.status(404).json({ hata: "Ders bulunamadı veya temizleniyor." });
    const hata = dersBilgileriniDogrula(req.body, mevcut);
    if (hata) return res.status(400).json({ hata });
    const degisiklikler = {};

    if (dersAdi !== undefined && dersAdi.trim() !== mevcut.dersAdi) {
      const anahtar = dersAdiAnahtariniOlustur(dersAdi);
      if (anahtar !== dersAdiAnahtariniOlustur(mevcut.dersAdi)) {
        await Ders.init();
        if (await eskiAdCakisiyorMu(req.user._id, anahtar, mevcut._id)) return adCakismasi(res);
        degisiklikler.dersAdiAnahtari = anahtar;
      }
      filtre.dersAdi = mevcut.dersAdi;
      degisiklikler.dersAdi = dersAdi;
    }
    if (aciklama !== undefined && aciklama.trim() !== (mevcut.aciklama ?? "")) degisiklikler.aciklama = aciklama;
    if (donem !== undefined && donem !== mevcut.donem) degisiklikler.donem = donem;
    if (dersKodu !== undefined) degisiklikler.dersKodu = dersKodu;
    if (renk !== undefined) degisiklikler.renk = renk;
    if (simge !== undefined) degisiklikler.simge = simge;

    const ders = await Ders.findOneAndUpdate(
      filtre,
      { $set: degisiklikler },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!ders) {
      if (filtre.dersAdi !== undefined) {
        return res.status(409).json({ hata: "Ders adı bu sırada değişti. Lütfen sayfayı yenileyin." });
      }
      return res.status(404).json({
        hata: "Ders bulunamadı veya temizleniyor.",
      });
    }

    return res.status(200).json({
      basarili: true,
      mesaj: "Ders başarıyla güncellendi",
      ders,
    });
  } catch (hata) {
    if (hata.code === 11000) return adCakismasi(res);
    return res.status(500).json({
      hata: hata.message,
    });
  }
};

/* =========================
   Materyalleri Onayla
========================= */
/* =========================
   Ders Sil
========================= */
export const dersSil = async (req, res) => {
  let kilitliDers = null;
  let kaliciTemizlikBasladi = false;
  const temizlikIslemToken = new mongoose.Types.ObjectId();

  try {
    kilitliDers = await Ders.findOneAndUpdate(
      {
        _id: req.params.id,
        kullaniciId: req.user._id,
        temizleniyor: { $ne: true },
        aktifMateryalIslemSayisi: 0,
        hazirlamaDurumu: { $ne: "isleniyor" },
      },
      {
        $set: {
          temizleniyor: true,
          silmeNiyeti: "kullanici",
          temizlikIslemToken,
        },
        $currentDate: { temizlikKilitSonYenilemeTarihi: true },
      },
      { new: true }
    );

    if (!kilitliDers) {
      const mevcutDers = await Ders.findOne({
        _id: req.params.id,
        kullaniciId: req.user._id,
      }).select("temizleniyor aktifMateryalIslemSayisi");

      if (!mevcutDers) {
        return res.status(404).json({
          hata: "Ders bulunamadı veya yetkiniz yok.",
        });
      }

      return res.status(409).json({
        hata: mevcutDers.temizleniyor
          ? "Ders silme işlemi zaten devam ediyor."
          : "Aktif materyal işlemleri tamamlanmadan ders silinemez.",
      });
    }

    const eskiSohbetKilidiEsigi = new Date(Date.now() - SOHBET_MESAJ_KILIDI_MS);
    const aktifSohbet = await Sohbet.findOne({
      dersId: kilitliDers._id,
      kullaniciId: req.user._id,
      aktifIstekId: { $exists: true, $ne: null },
    }).select("_id aktifIstekId aktifIstekBaslamaTarihi").lean();

    if (aktifSohbet) {
      if (
        aktifSohbet.aktifIstekBaslamaTarihi &&
        new Date(aktifSohbet.aktifIstekBaslamaTarihi) < eskiSohbetKilidiEsigi
      ) {
        await Sohbet.updateOne(
          {
            _id: aktifSohbet._id,
            dersId: kilitliDers._id,
            kullaniciId: req.user._id,
            aktifIstekId: aktifSohbet.aktifIstekId,
            aktifIstekBaslamaTarihi: aktifSohbet.aktifIstekBaslamaTarihi,
          },
          { $unset: { aktifIstekId: "", aktifIstekBaslamaTarihi: "" } }
        );
      }
      await Ders.updateOne(
        {
          _id: kilitliDers._id,
          kullaniciId: req.user._id,
          temizleniyor: true,
          silmeNiyeti: "kullanici",
          temizlikIslemToken,
          aktifMateryalIslemSayisi: 0,
        },
        {
          $set: {
            temizleniyor: false,
            silmeNiyeti: null,
            temizlikIslemToken: null,
            temizlikKilitSonYenilemeTarihi: null,
          },
        }
      );
      return res.status(409).json({
        hata: "Ders asistanı yanıt hazırlarken ders silinemez. Yanıt tamamlandıktan sonra yeniden deneyin.",
      });
    }

    const temizlikLeaseYenile = async () => {
      const sonuc = await Ders.updateOne(
        {
          _id: kilitliDers._id,
          kullaniciId: req.user._id,
          temizleniyor: true,
          silmeNiyeti: "kullanici",
          temizlikIslemToken,
          aktifMateryalIslemSayisi: 0,
        },
        {
          $currentDate: { temizlikKilitSonYenilemeTarihi: true },
        },
        { timestamps: false }
      );

      if ((sonuc.matchedCount ?? sonuc.modifiedCount ?? 0) !== 1) {
        throw new Error("Ders silme işlem sahipliği kaybedildi.");
      }
    };

    const materyaller = await Materyal.find({
      dersId: kilitliDers._id,
    }).select("_id dosyaYolu");

    await temizlikLeaseYenile();
    kaliciTemizlikBasladi = true;

    await Materyal.updateMany(
      { dersId: kilitliDers._id },
      { $set: { durum: "siliniyor" } }
    );

    await temizlikLeaseYenile();

    // Dosyaları kayıtlarından önce sil; hata olursa yollar mevcut kalır ve
    // geçici ders temizleyicisi temizleniyor kilidini devralıp tekrar deneyebilir.
    for (const mat of materyaller) {
      await temizlikLeaseYenile();
      guvenliDosyaSil(mat.dosyaYolu);
    }

    await temizlikLeaseYenile();

    // Sohbet silme işlemi, yanıtın transaction içindeki son sohbet yazımıyla
    // sıralanır. Mesajlar ancak sohbetler silindikten sonra temizlenir; böylece
    // tamamlanmakta olan bir yanıt yetim mesaj bırakamaz.
    await Sohbet.deleteMany({
      dersId: kilitliDers._id,
      kullaniciId: req.user._id,
    });

    await Promise.all([
      MetinParcasi.deleteMany({ dersId: kilitliDers._id }),
      KonuHaritasi.deleteMany({ dersId: kilitliDers._id }),
      Materyal.deleteMany({ dersId: kilitliDers._id }),
      Mesaj.deleteMany({
        dersId: kilitliDers._id,
        kullaniciId: req.user._id,
      }),
      DersOzeti.deleteMany({
        dersId: kilitliDers._id,
        kullaniciId: req.user._id,
      }),
      CalismaKarti.deleteMany({ dersId: kilitliDers._id, kullaniciId: req.user._id }),
      Sinav.deleteMany({ dersId: kilitliDers._id, kullaniciId: req.user._id }),
      GunlukPlan.deleteMany({ dersId: kilitliDers._id, kullaniciId: req.user._id }),
      Test.deleteMany({
        dersId: kilitliDers._id,
        kullaniciId: req.user._id,
      }),
    ]);

    await temizlikLeaseYenile();

    const silmeSonucu = await Ders.deleteOne({
      _id: kilitliDers._id,
      kullaniciId: req.user._id,
      temizleniyor: true,
      silmeNiyeti: "kullanici",
      temizlikIslemToken,
      aktifMateryalIslemSayisi: 0,
    });

    if ((silmeSonucu?.deletedCount ?? 0) !== 1) {
      throw new Error("Ders silme işlem sahipliği kaybedildi.");
    }

    return res.status(200).json({
      basarili: true,
      mesaj: "Ders başarıyla silindi",
    });
  } catch (hata) {
    console.error("Ders silme hatası:", hata);

    if (kilitliDers && !kaliciTemizlikBasladi) {
      try {
        await Ders.updateOne(
          {
            _id: kilitliDers._id,
            kullaniciId: req.user._id,
            temizleniyor: true,
            silmeNiyeti: "kullanici",
            temizlikIslemToken,
            aktifMateryalIslemSayisi: 0,
          },
          {
            $set: {
              temizleniyor: false,
              silmeNiyeti: null,
              temizlikIslemToken: null,
              temizlikKilitSonYenilemeTarihi: null,
            },
          }
        );
      } catch (kilitHatasi) {
        console.error("Ders silme kilidi bırakılamadı:", kilitHatasi);
      }
    }

    return res.status(500).json({
      hata: hata.message,
    });
  }
};
