import { Link, useLocation } from "react-router-dom";
import { ArrowLeftIcon } from "@heroicons/react/24/outline";
import { calismaPlaniYolu, planGorevBaglantisiniOku } from "../utils/calismaPlaniYollari.mjs";

export default function PlanGoreviBaglantisi() {
    const { search } = useLocation();
    const baglanti = planGorevBaglantisiniOku(search);
    return baglanti && <Link to={calismaPlaniYolu(baglanti.plan)}
        className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-violet-500 hover:underline dark:text-violet-300">
        <ArrowLeftIcon className="size-4" aria-hidden="true" /> Çalışma Planına Dön
    </Link>;
}
