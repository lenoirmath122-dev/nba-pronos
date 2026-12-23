import { redirect } from "next/navigation";

// Ancienne page des compétitions terminées : ce contenu est dans « Palmarès ».
export default function HistoryPage() {
  redirect("/profile?tab=palmares");
}
