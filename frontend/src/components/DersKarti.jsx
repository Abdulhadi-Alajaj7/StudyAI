import {
    AcademicCapIcon, ArrowRightIcon, CalendarDaysIcon, ClipboardDocumentCheckIcon, DocumentTextIcon,
    EllipsisVerticalIcon, ListBulletIcon, PencilSquareIcon, RectangleStackIcon, TrashIcon
} from "@heroicons/react/24/outline";
import DersGorunumSimgesi from "./DersGorunumSimgesi";
import { dersDoneminiGoster } from "../utils/dersFormu.mjs";
import { performansSayisi, performansYuzdesi } from "../utils/dersPerformansSunumu.mjs";

const hakimiyetDurumlari = {
    zayif: ["Zayıf", "bg-rose-500", "text-rose-700", "text-rose-300"],
    gelistirilmeli: ["Geliştirilmeli", "bg-amber-400", "text-amber-800", "text-amber-300"],
    iyi: ["İyi", "bg-emerald-500", "text-emerald-700", "text-emerald-300"],
    yeterli_veri_yok: ["Yeterli Veri Yok", "", "text-slate-600", "text-slate-300"]
};

export default function DersKarti({ ders, isDark, isMenuOpen, onToggleMenu, onEdit, onDelete, onClick, onizleme = false }) {
    if (!ders) return null;
    const ana = isDark ? "text-slate-100" : "text-slate-900";
    const ikincil = isDark ? "text-[#B4C2D8]" : "text-slate-600";
    const kart = isDark ? "border-[#2B3C59] bg-[#111C2E]" : "border-[#DFE3F0] bg-white";
    const ayirici = isDark ? "border-[#30425F]" : "border-slate-200";
    const sayilar = ders.kartIstatistikleri;
    const hakimiyet = sayilar?.genelHakimiyet;
    const yuzde = hakimiyet?.yuzde;
    const [durum, dolgu, acikRenk, koyuRenk] = hakimiyetDurumlari[hakimiyet?.durum ?? "yeterli_veri_yok"];
    const hakimiyetRengi = isDark ? koyuRenk : acikRenk;
    const donem = dersDoneminiGoster(ders.donem);
    const istatistikler = [
        ["Materyal", ders.materyalSayisi ?? 0, DocumentTextIcon, isDark ? "bg-amber-400/15 text-amber-300" : "bg-amber-100 text-amber-800"],
        ["Konu", sayilar?.konuSayisi, ListBulletIcon, isDark ? "bg-emerald-400/15 text-emerald-300" : "bg-emerald-100 text-emerald-700"],
        ["Kart", sayilar?.kartSayisi, RectangleStackIcon, isDark ? "bg-sky-400/15 text-sky-300" : "bg-sky-100 text-sky-700"],
        ["Test", sayilar?.testSayisi, ClipboardDocumentCheckIcon, isDark ? "bg-violet-400/20 text-violet-300" : "bg-violet-100 text-violet-700"],
    ];

    return <article className={`@container flex h-full min-w-0 flex-col rounded-2xl border ${kart} ${ana}`}>
        <header className="relative isolate rounded-t-[15px] px-4 pb-3.5 pt-3 sm:px-5">
            <div aria-hidden="true" className={`absolute inset-0 -z-10 overflow-hidden rounded-t-[15px] bg-gradient-to-br ${isDark
                ? "from-[#1A2341] via-[#22224E] to-[#34206A]"
                : "from-[#F3F1FF] via-[#EEEBFF] to-[#DED6FB]"}`}>
                <div className={`absolute -bottom-16 -right-12 h-28 w-[96%] -rotate-12 rounded-[50%] ${isDark ? "bg-indigo-700/23" : "bg-violet-300/30"}`} />
                <div className={`absolute -bottom-[5.5rem] -right-5 h-28 w-full -rotate-6 rounded-[50%] ${isDark ? "bg-[#181E4E]/60" : "bg-indigo-200/40"}`} />
            </div>
            <div className="mb-2 flex min-h-10 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                    <DersGorunumSimgesi renk={ders.renk} simge={ders.simge} isDark={isDark} className="size-10" iconClassName="size-5" />
                    {ders.dersKodu && <span title={ders.dersKodu} className={`min-w-0 truncate text-[10px] font-semibold ${ikincil}`}>{ders.dersKodu}</span>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                    {donem && <span className={`inline-flex max-w-28 items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold @min-[22rem]:max-w-36 @min-[22rem]:px-2.5 @min-[22rem]:text-xs ${isDark ? "border-violet-300/25 bg-violet-400/15 text-violet-100" : "border-violet-200 bg-violet-100/70 text-violet-800"}`} title={donem}>
                        <CalendarDaysIcon className="size-3 shrink-0" aria-hidden="true" /><span className="truncate">{donem}</span>
                    </span>}
                    {(onToggleMenu || onizleme) && <div className="relative">
                        <button type="button" onClick={onToggleMenu} disabled={!onToggleMenu} aria-expanded={Boolean(isMenuOpen)}
                            aria-label={`${ders.dersAdi || "Ders"} işlemleri`} className="rounded-lg p-1.5 enabled:hover:bg-violet-500/15">
                            <EllipsisVerticalIcon className="size-5" aria-hidden="true" />
                        </button>
                        {!!onToggleMenu && isMenuOpen && <div className={`absolute right-0 z-20 mt-1 w-36 overflow-hidden rounded-xl border shadow-lg ${kart}`}>
                            <button type="button" onClick={onEdit} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-violet-500/10">
                                <PencilSquareIcon className="size-4" aria-hidden="true" /> Düzenle
                            </button>
                            <button type="button" onClick={onDelete} className={`flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-red-500/10 ${isDark ? "text-red-300" : "text-red-700"}`}>
                                <TrashIcon className="size-4" aria-hidden="true" /> Sil
                            </button>
                        </div>}
                    </div>}
                </div>
            </div>
            <h3 title={ders.dersAdi} className="truncate text-lg font-extrabold tracking-tight">{ders.dersAdi || "İsimsiz Ders"}</h3>
            <p className={`mt-1 line-clamp-2 h-9 break-words text-xs leading-[18px] ${ikincil}`}>{ders.aciklama || "Açıklama eklenmemiş."}</p>
        </header>
        <div className="flex flex-1 flex-col gap-3 px-4 pb-4 pt-3.5 sm:px-5">
            <dl className={`grid grid-cols-4 gap-0.5 border-b pb-3 ${ayirici}`}>
                {istatistikler.map((istatistik, index) => {
                    const [etiket, adet, Icon, renk] = istatistik;
                    return <div key={etiket} className={`flex min-w-0 flex-col items-center justify-center gap-1 text-center @min-[20rem]:flex-row @min-[20rem]:gap-1.5 @min-[20rem]:text-left ${index ? `border-l ${ayirici}` : ""}`}>
                        <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${renk}`}><Icon className="size-4" aria-hidden="true" /></span>
                        <div className="flex min-w-0 flex-col-reverse">
                            <dt className={`text-[10px] ${ikincil}`}>{etiket}</dt>
                            <dd className="text-base font-bold leading-tight tabular-nums">{adet == null && !onizleme ? "—" : performansSayisi.format(adet ?? 0)}</dd>
                        </div>
                    </div>;
                })}
            </dl>
            <div>
                <div className="flex min-h-7 items-center justify-between gap-2">
                    <p className={`flex min-w-0 items-center gap-1.5 text-xs font-semibold ${ikincil}`}><AcademicCapIcon className={`size-4 shrink-0 ${isDark ? "text-violet-300" : "text-violet-700"}`} aria-hidden="true" /> Genel Hâkimiyet</p>
                    {Number.isFinite(yuzde) && <p className={`text-lg font-extrabold tabular-nums ${hakimiyetRengi}`}>{performansYuzdesi(yuzde)}</p>}
                </div>
                <p className={`mb-1 text-right text-[10px] font-semibold ${hakimiyetRengi}`}>{durum}</p>
                <div className={`h-1.5 overflow-hidden rounded-full ${isDark ? "bg-[#31435F]" : "bg-slate-200"}`}
                    role={Number.isFinite(yuzde) ? "progressbar" : undefined} aria-label={Number.isFinite(yuzde) ? "Genel Hâkimiyet" : undefined}
                    aria-valuenow={Number.isFinite(yuzde) ? yuzde : undefined}>
                    {Number.isFinite(yuzde) && <div className={`h-full rounded-full ${dolgu}`} style={{ width: `${yuzde}%` }} />}
                </div>
            </div>
            <button type="button" onClick={onClick} disabled={!onClick}
                className="mt-auto flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#5B4EEB] to-[#4934D3] px-3 py-2.5 text-sm font-bold text-white enabled:hover:brightness-110">
                Derse Git <ArrowRightIcon className="size-4" aria-hidden="true" />
            </button>
        </div>
    </article>;
}
