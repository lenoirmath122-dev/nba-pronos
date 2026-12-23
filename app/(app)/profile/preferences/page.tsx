import { redirect } from "next/navigation";

// Équipe favorite et présentation sont dans « Modifier le profil ».
export default function PreferencesPage() {
  redirect("/profile/modifier");
}
