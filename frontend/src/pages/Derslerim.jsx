import SilmeGostergesi from "../components/SilmeGostergesi";
import { kullaniciHataMesaji } from "../utils/kullaniciHatasi.mjs";
import React, { useState, useEffect, useRef } from "react";
import { useOutletContext, useNavigate } from "react-router-dom";
import api from "../api";
import { dersDetayYolu, dersDuzenlemeYolu } from "../utils/dersDetayYollari.mjs";
import { 
    PlusIcon, 
    MagnifyingGlassIcon, 
    BookOpenIcon, 
    ChartPieIcon,
    AcademicCapIcon,
    ClipboardDocumentCheckIcon,
    TrashIcon,
} from "@heroicons/react/24/outline";
import DersKarti from "../components/DersKarti";
import { performansSayisi, performansYuzdesi } from "../utils/dersPerformansSunumu.mjs";

function Derslerim() {
    const { isDark } = useOutletContext();
    const navigate = useNavigate();
    
    const [dersler, setDersler] = useState([]);
    const [loading, setLoading] = useState(true);
    const [hata, setHata] = useState(null);
    const [silmeHatasi, setSilmeHatasi] = useState("");
    const [aramaMetni, setAramaMetni] = useState("");

    const [siliniyor, setSiliniyor] = useState(false);
    const silmeIstekRef = useRef(false);

    const [silModalAcik, setSilModalAcik] = useState(false);
    const [silinecekDers, setSilinecekDers] = useState(null);

    const [aktifMenuId, setAktifMenuId] = useState(null);

    // Theme Variables
    const cardBg = isDark ? "bg-[#162137] border-[#26334A]" : "bg-white border-[#E7E5EF]";
    const textPrimary = isDark ? "text-[#F8FAFC]" : "text-[#0F172A]";
    const textSecondary = isDark ? "text-[#A7B0C2]" : "text-[#64748B]";
    const inputBg = isDark ? "bg-[#0B1120] border-[#26334A] text-[#F8FAFC]" : "bg-white border-[#E7E5EF] text-[#0F172A]";
    const modalOverlay = isDark ? "bg-black/60" : "bg-black/40";
    const buttonPrimary = "bg-[#4F46E5] hover:bg-[#4338CA] text-white";

    const dersleriGetir = async () => {
        setLoading(true);
        try {
            const res = await api.get("/dersler", { withCredentials: true, params: { kartIstatistikleri: 1 } });
            setDersler(res.data.dersler);
            setHata(null);
        } catch (err) {
            setHata(err.response?.data?.hata || "Dersler yüklenirken bir hata oluştu.");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        dersleriGetir();
    }, []);

    const filtreliDersler = dersler.filter(d => 
        d.dersAdi.toLowerCase().includes(aramaMetni.toLowerCase())
    );
    const hakimiyetler = dersler.map(ders => ders.kartIstatistikleri?.genelHakimiyet?.yuzde).filter(Number.isFinite);
    const ortalama = hakimiyetler.length
        ? performansYuzdesi(hakimiyetler.reduce((toplam, yuzde) => toplam + yuzde, 0) / hakimiyetler.length)
        : "Yeterli Veri Yok";
    const tamamlananTestler = dersler.reduce((toplam, ders) => toplam + (ders.kartIstatistikleri?.testSayisi ?? 0), 0);
    const istatistikler = [
        ["Toplam Ders", performansSayisi.format(dersler.length), "Kayıtlı ders", AcademicCapIcon,
            isDark ? "bg-violet-500/25 text-violet-200" : "bg-violet-100 text-violet-700", textPrimary],
        ["Ortalama Hâkimiyet", ortalama, `${hakimiyetler.length} / ${dersler.length} ders değerlendirildi`, ChartPieIcon,
            isDark ? "bg-cyan-500/25 text-cyan-300" : "bg-cyan-100 text-cyan-700",
            hakimiyetler.length ? (isDark ? "text-cyan-300" : "text-cyan-700") : textSecondary],
        ["Tamamlanan Testler", performansSayisi.format(tamamlananTestler), "Normal ve adaptif testler", ClipboardDocumentCheckIcon,
            isDark ? "bg-emerald-500/25 text-emerald-300" : "bg-emerald-100 text-emerald-700", textPrimary]
    ];

    const silOnayAc = (ders) => {
        setSilinecekDers(ders);
        setSilModalAcik(true);
        setAktifMenuId(null);
    };

    const handleSil = async () => {
        if (!silinecekDers || silmeIstekRef.current) return;
        silmeIstekRef.current = true;
        setSiliniyor(true);
        setSilmeHatasi("");
        const silinecekId = silinecekDers._id;
        try {
            await api.delete(`/dersler/${silinecekId}`, { withCredentials: true });
            setDersler(onceki => onceki.filter(d => d._id !== silinecekId));
            setSilinecekDers(null);
        } catch (err) {
            setSilmeHatasi(kullaniciHataMesaji(err, "Silme işlemi başarısız. Dersiniz listede korundu."));
        } finally {
            setSilModalAcik(false);
            silmeIstekRef.current = false;
            setSiliniyor(false);
        }
    };

    const toggleMenu = (id) => {
        if (aktifMenuId === id) setAktifMenuId(null);
        else setAktifMenuId(id);
    };

    return (
        <>
        <div className="max-w-[1440px] mx-auto pb-10" inert={siliniyor || undefined} aria-hidden={siliniyor || undefined}>
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
                <div>
                    <h1 className={`text-[32px] md:text-[38px] font-bold tracking-tight ${textPrimary}`}>Derslerim</h1>
                    <p className={`mt-1.5 text-[16px] ${textSecondary}`}>
                        Tüm derslerini yönet, öğrenme materyallerini düzenle ve çalışmaya devam et.
                    </p>
                </div>
                <button 
                    onClick={() => navigate("/panel/dersler/yeni")}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-medium transition-colors ${buttonPrimary}`}
                >
                    <PlusIcon className="w-5 h-5" />
                    Yeni Ders Oluştur
                </button>
            </div>

            <dl aria-label="Ders istatistikleri" aria-busy={loading}
                className="mb-8 grid auto-rows-fr grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {istatistikler.map(istatistik => {
                    const [baslik, deger, aciklama, Icon, simgeRengi, degerRengi] = istatistik;
                    return (
                        <div key={baslik} className={`relative flex min-h-20 flex-col justify-center rounded-2xl border py-3.5 pl-20 pr-4 ${cardBg}`}>
                            <dt className={`text-xs font-semibold ${textSecondary}`}>
                                <span aria-hidden="true" className={`absolute left-5 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl ${simgeRengi}`}>
                                    <Icon className="size-6" />
                                </span>
                                {baslik}
                            </dt>
                            <dd className={`mt-0.5 text-xl font-extrabold leading-tight tabular-nums ${loading || hata ? textSecondary : degerRengi}`}>
                                {loading ? "—" : hata ? "Yüklenemedi" : deger}
                            </dd>
                            <dd className={`mt-0.5 text-xs ${textSecondary}`}>
                                {loading ? "Yükleniyor…" : hata ? "İstatistik alınamadı" : aciklama}
                            </dd>
                        </div>
                    );
                })}
            </dl>

            {/* Toolbar */}
            <div className={`p-4 rounded-2xl border ${cardBg} mb-8 flex flex-col md:flex-row gap-4 items-center justify-between`}>
                <div className="relative w-full md:w-[350px]">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <MagnifyingGlassIcon className={`w-5 h-5 ${textSecondary}`} />
                    </div>
                    <input
                        type="text"
                        placeholder="Derslerde ara..."
                        value={aramaMetni}
                        onChange={(e) => setAramaMetni(e.target.value)}
                        className={`w-full pl-10 pr-4 py-2.5 rounded-xl border focus:outline-none focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent transition-all ${inputBg}`}
                    />
                </div>
            </div>

            {/* Main Content */}
            {silmeHatasi && <p role="alert" className="mb-6 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-500">{silmeHatasi}</p>}
            {loading ? (
                <div className="py-20 flex justify-center">
                    <div className="w-10 h-10 border-4 border-[#4F46E5]/30 border-t-[#4F46E5] rounded-full animate-spin"></div>
                </div>
            ) : hata ? (
                <div className={`p-6 rounded-2xl border border-red-500/20 bg-red-500/5 text-red-500 text-center`}>
                    {hata}
                </div>
            ) : dersler.length === 0 ? (
                <div className={`py-20 flex flex-col items-center justify-center text-center rounded-2xl border border-dashed ${isDark ? 'border-[#26334A]' : 'border-[#CBD5E1]'}`}>
                    <div className="w-16 h-16 rounded-full bg-indigo-500/10 flex items-center justify-center mb-4">
                        <BookOpenIcon className="w-8 h-8 text-[#4F46E5]" />
                    </div>
                    <h3 className={`text-[20px] font-bold ${textPrimary} mb-2`}>Henüz ders eklemedin</h3>
                    <p className={`${textSecondary} max-w-md mb-6`}>İlk dersini oluşturarak öğrenme alanını hazırlamaya başla.</p>
                    <button 
                        onClick={() => navigate("/panel/dersler/yeni")}
                        className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-medium transition-colors ${buttonPrimary}`}
                    >
                        <PlusIcon className="w-5 h-5" />
                        İlk Dersini Oluştur
                    </button>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filtreliDersler.map(ders => (
                        <DersKarti
                            key={ders._id}
                            ders={ders}
                            isDark={isDark}
                            isMenuOpen={aktifMenuId === ders._id}
                            onToggleMenu={() => toggleMenu(ders._id)}
                            onEdit={() => navigate(dersDuzenlemeYolu(ders._id))}
                            onDelete={() => silOnayAc(ders)}
                            onClick={() => navigate(dersDetayYolu(ders._id), { state: { ders } })}
                        />
                    ))}
                    {filtreliDersler.length === 0 && (
                        <div className={`col-span-full py-10 text-center ${textSecondary}`}>
                            Aramanızla eşleşen ders bulunamadı.
                        </div>
                    )}
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {silModalAcik && !siliniyor && (
                <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${modalOverlay}`}>
                    <div className={`w-full max-w-sm rounded-2xl border shadow-xl p-6 ${cardBg}`} onClick={e => e.stopPropagation()}>
                        <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center mb-4 mx-auto">
                            <TrashIcon className="w-6 h-6 text-red-500" />
                        </div>
                        <h3 className={`text-[18px] font-bold text-center mb-2 ${textPrimary}`}>Dersi Sil</h3>
                        <p className={`text-center text-[14px] mb-6 ${textSecondary}`}>
                            <strong className={textPrimary}>{silinecekDers?.dersAdi}</strong> dersini silmek istediğinize emin misiniz? Bu işlem geri alınamaz.
                        </p>
                        <div className="flex items-center gap-3">
                            <button 
                                onClick={() => { setSilModalAcik(false); setSilinecekDers(null); }}
                                className={`flex-1 px-4 py-2.5 rounded-xl font-medium border ${isDark ? 'border-[#26334A] hover:bg-white/5' : 'border-[#E7E5EF] hover:bg-black/5'} ${textPrimary}`}
                            >
                                İptal
                            </button>
                            <button 
                                onClick={handleSil}
                                className="flex-1 px-4 py-2.5 rounded-xl font-medium bg-red-500 hover:bg-red-600 text-white transition-colors"
                            >
                                Sil
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
        {siliniyor && <SilmeGostergesi isDark={isDark} />}
        </>
    );
}

export default Derslerim;
