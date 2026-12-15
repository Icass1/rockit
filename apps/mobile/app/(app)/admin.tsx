import { Redirect } from "expo-router";
import AdminScreen from "@/components/Admin/AdminScreen";
import { useSettingsUser } from "@/hooks/useSettingsUser";

export default function AdministrationRoute() {
    const { username, admin, isLoading } = useSettingsUser();

    if (isLoading) return null;
    if (!admin) return <Redirect href="/(app)/settings" />;

    return <AdminScreen key={username} />;
}
