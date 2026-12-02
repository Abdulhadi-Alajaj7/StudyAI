export const mevcutDersFiltresi = (kullaniciId, { onaysizDahil = false } = {}) => ({
    kullaniciId,
    temizleniyor: { $ne: true },
    silmeNiyeti: { $ne: "kullanici" },
    ...(!onaysizDahil && { materyallerOnaylandi: true }),
});
