import { Stack, useRouter } from 'expo-router';
import { TouchableOpacity, Text } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { ProfileDataProvider } from '../../../src/features/profile/ProfileDataContext';

export default function ProfileStackLayout() {
    const router = useRouter();

    const renderBackButton = () => (
        <TouchableOpacity
            onPress={() => {
                if (router.canGoBack()) {
                    router.back();
                } else {
                    router.replace('/(tabs)/profile');
                }
            }}
            activeOpacity={0.7}
            hitSlop={8}
            className="flex-row items-center py-1 pr-3"
        >
            <ChevronLeft size={22} color="#0A2144" strokeWidth={2.5} />
            <Text className="text-base font-bold text-[#0A2144]">Profile</Text>
        </TouchableOpacity>
    );

    return (
        <ProfileDataProvider>
            <Stack
                screenOptions={{
                    headerBackTitle: 'Profile',
                    headerTintColor: '#0A2144',
                    headerTitleStyle: { fontWeight: '900' },
                    headerShadowVisible: false,
                    contentStyle: { backgroundColor: '#FFFFFF' },
                }}
            >
                <Stack.Screen name="index" options={{ headerShown: false }} />
                <Stack.Screen name="employment" options={{ title: 'Work', headerLeft: renderBackButton }} />
                <Stack.Screen name="security" options={{ title: 'Security', headerLeft: renderBackButton }} />
            </Stack>
        </ProfileDataProvider>
    );
}
