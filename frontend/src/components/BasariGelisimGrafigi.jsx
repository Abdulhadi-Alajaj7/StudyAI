import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { performansSayisi, performansTarihi, performansYuzdesi } from "../utils/dersPerformansSunumu.mjs";

const sayi = deger => performansSayisi.format(deger);
const kisaTarih = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" });

export default function BasariGelisimGrafigi({ noktalar, kucuk = false }) {
    const gradientId = useId();
    const veri = noktalar.map(nokta => ({ ...nokta, zaman: Date.parse(nokta.gun) }));
    const tekGun = veri.length === 1 ? veri[0].zaman : null;
    const uzunDonem = veri[0]?.gun.slice(0, 4) !== veri.at(-1)?.gun.slice(0, 4);
    const nokta = { r: kucuk ? 3 : 4, fill: "var(--il-panel)", stroke: "var(--il-grafik)", strokeWidth: 2 };
    return <div className={kucuk ? "il-mini-grafik" : "il-gelisim-grafik"}>
        <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={veri} margin={{ top: 10, right: 14, bottom: 0, left: kucuk ? 6 : 0 }} accessibilityLayer={!kucuk}>
                <defs>
                    <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="var(--il-grafik)" stopOpacity={0.38} />
                        <stop offset="100%" stopColor="var(--il-grafik)" stopOpacity={0.04} />
                    </linearGradient>
                </defs>
                {!kucuk && <CartesianGrid vertical={false} stroke="var(--il-izgara)" strokeDasharray="4 5" />}
                <XAxis dataKey="zaman" type="number" scale="time" hide={kucuk}
                    domain={tekGun === null ? ["dataMin", "dataMax"] : [tekGun - 43_200_000, tekGun + 43_200_000]}
                    ticks={tekGun === null ? undefined : [tekGun]} tickCount={6} minTickGap={20}
                    tickFormatter={gun => uzunDonem ? performansTarihi(gun) : kisaTarih.format(gun)}
                    tick={{ fill: "var(--il-ikincil)", fontSize: 11 }} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis hide={kucuk} domain={[0, 100]} allowDataOverflow ticks={[0, 25, 50, 75, 100]} width={46}
                    tick={{ fill: "var(--il-ikincil)", fontSize: 11 }} tickFormatter={performansYuzdesi} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ stroke: "var(--il-kenar)", strokeDasharray: "4 4" }} content={({ active, payload }) => {
                    const gun = active && payload?.[0]?.payload;
                    return gun ? <div className="il-grafik-ipucu grid gap-0.5 rounded-lg border border-[var(--il-kenar)] bg-[var(--il-panel)] px-3 py-2 text-xs text-[var(--il-metin)] shadow-sm">
                        <strong>{performansTarihi(gun.gun)}</strong>
                        <span>{performansYuzdesi(gun.basariOrani)} · {sayi(gun.dogruSayisi)} / {sayi(gun.soruSayisi)} doğru</span>
                    </div> : null;
                }} />
                <Area name="Başarı oranı" type="monotone" dataKey="basariOrani" stroke="var(--il-grafik)" strokeWidth={3}
                    fill={`url(#${gradientId})`} dot={veri.length <= 40 ? nokta : false} activeDot={{ ...nokta, r: 5 }}
                    isAnimationActive={false} />
            </AreaChart>
        </ResponsiveContainer>
    </div>;
}
