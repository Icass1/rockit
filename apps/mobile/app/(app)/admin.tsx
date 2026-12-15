import { Redirect } from "expo-router";
import { useSettingsUser } from "@/hooks/useSettingsUser";
import AdminScreen from "@/components/Admin/AdminScreen";

export default function AdministrationRoute() {
    const { username, admin, isLoading } = useSettingsUser();

    if (isLoading) return null;
    if (!admin) return <Redirect href="/(app)/settings" />;

    return <AdminScreen key={username} />;
}
