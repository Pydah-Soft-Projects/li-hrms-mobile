import '../src/styles/global.css';
import { cssInterop } from 'nativewind';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, router, useSegments } from 'expo-router';

cssInterop(LinearGradient, { className: 'style' });
import { useEffect, useRef, useState } from 'react';
import { View, Image, Text } from 'react-native';
import { MotiView } from 'moti';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useAuthStore } from '../src/store/useAuthStore';
import { useAuthPersistHydrated } from '../src/hooks/useAuthPersistHydrated';
import { NotificationProvider } from '../src/notifications/NotificationProvider';
import { useMobileSessionTracker } from '../src/hooks/useMobileSessionTracker';
import { startGeofenceMonitoring, stopGeofenceMonitoring } from '../src/geofence/geofenceService';
import '../src/odTrail/odLocationTrailBackground';

function isPublicUnauthenticatedRoute(segments: readonly string[]): boolean {
    const first = segments[0];
    if (first == null || first === '') return true;
    if (first === 'login' || first === 'index') return true;
    if (first === '(tabs)' && segments[1] === 'login') return true;
    return false;
}

function navigateToSignIn(): void {
    try {
        router.replace('/login');
    } catch (e) {
        if (__DEV__) console.warn('[AuthStackGuard] replace /login', e);
    }
}

/** After logout or when session is missing, keep users off protected stack routes and open sign-in. */
function AuthStackGuard() {
    const hydrated = useAuthPersistHydrated();
    const isLoggingOut = useAuthStore((s) => s.isLoggingOut);
    const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
    const segments = useSegments();
    const segmentKey = segments.join('/');
    const unauthKickRef = useRef(false);

    useEffect(() => {
        if (isLoggingOut) unauthKickRef.current = false;
    }, [isLoggingOut]);

    useEffect(() => {
        if (isAuthenticated) {
            void startGeofenceMonitoring();
        } else {
            void stopGeofenceMonitoring();
        }
        return () => {
            void stopGeofenceMonitoring();
        };
    }, [isAuthenticated]);

    useEffect(() => {
        if (!hydrated) return;
        if (isLoggingOut || isAuthenticated) {
            unauthKickRef.current = false;
            return;
        }
        if (isPublicUnauthenticatedRoute(segments)) {
            unauthKickRef.current = false;
            return;
        }
        if (unauthKickRef.current) return;
        unauthKickRef.current = true;
        const id = requestAnimationFrame(() => {
            navigateToSignIn();
        });
        return () => cancelAnimationFrame(id);
    }, [hydrated, isLoggingOut, isAuthenticated, segmentKey]);

    return null;
}

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
    useMobileSessionTracker();

    const [loaded] = useFonts({
        // Add custom fonts here if needed
    });
    const [showAnimatedSplash, setShowAnimatedSplash] = useState(true);

    useEffect(() => {
        if (loaded) {
            SplashScreen.hideAsync();
            const timer = setTimeout(() => setShowAnimatedSplash(false), 1400);
            return () => clearTimeout(timer);
        }
    }, [loaded]);

    if (!loaded) {
        return <View style={{ flex: 1, backgroundColor: '#F8FAFC' }} />;
    }

    return (
        <SafeAreaProvider>
            <NotificationProvider>
                <AuthStackGuard />
                <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="index" />
                <Stack.Screen name="login" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="apply-leave" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="apply-od" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="apply-loan" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="complaints" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="apply-complaint" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="complaint/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="leave/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="od/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="loan/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="payslip/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="apply-ot" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="apply-permission" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="background-setup" options={{ animation: 'slide_from_right' }} />
                </Stack>
                {showAnimatedSplash ? (
                    <MotiView
                        from={{ opacity: 1 }}
                        animate={{ opacity: 1 }}
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            right: 0,
                            bottom: 0,
                            backgroundColor: '#F8FAFC',
                            alignItems: 'center',
                            justifyContent: 'center',
                            zIndex: 9999,
                        }}
                    >
                        <MotiView
                            from={{ opacity: 0, scale: 0.72, translateY: 12 }}
                            animate={{ opacity: 1, scale: 1, translateY: 0 }}
                            transition={{ type: 'spring', damping: 14, stiffness: 130 }}
                            style={{ alignItems: 'center' }}
                        >
                            <MotiView
                                from={{ scale: 0.96 }}
                                animate={{ scale: 1.04 }}
                                transition={{ type: 'timing', duration: 650, loop: true }}
                            >
                                <Image
                                    source={require('../assets/campo-logo.png')}
                                    resizeMode="contain"
                                    style={{ width: 195, height: 64 }}
                                />
                            </MotiView>
                            <MotiView
                                from={{ opacity: 0, scaleX: 0.4 }}
                                animate={{ opacity: 1, scaleX: 1 }}
                                transition={{ type: 'timing', duration: 500, delay: 200 }}
                                style={{
                                    marginTop: 14,
                                    height: 4,
                                    width: 64,
                                    borderRadius: 999,
                                    backgroundColor: '#0DB8A0',
                                }}
                            />
                            <Text
                                style={{
                                    marginTop: 12,
                                    fontSize: 11,
                                    fontWeight: '800',
                                    letterSpacing: 3,
                                    color: '#0A2144',
                                }}
                            >
                                HRMS
                            </Text>
                        </MotiView>
                    </MotiView>
                ) : null}
            </NotificationProvider>
        </SafeAreaProvider>
    );
}
