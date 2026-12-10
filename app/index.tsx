import { View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuthStore } from '../src/store/useAuthStore';
import { useAuthPersistHydrated } from '../src/hooks/useAuthPersistHydrated';
import { SkeletonBlock } from '../src/components/Skeleton';

const screenFill = { flex: 1 as const, backgroundColor: '#F8FAFC' as const };

export default function HomeScreen() {
    const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
    const hydrated = useAuthPersistHydrated();

    if (!hydrated) {
        return (
            <View style={screenFill} className="flex-1 justify-center px-10">
                <SkeletonBlock height={14} width="40%" />
                <SkeletonBlock height={40} width="72%" style={{ marginTop: 16 }} />
                <SkeletonBlock height={18} width="88%" style={{ marginTop: 12 }} />
                <SkeletonBlock height={56} style={{ marginTop: 40 }} radius={20} />
            </View>
        );
    }

    if (isAuthenticated) {
        return <Redirect href="/(tabs)" />;
    }

    return <Redirect href="/login" />;
}
