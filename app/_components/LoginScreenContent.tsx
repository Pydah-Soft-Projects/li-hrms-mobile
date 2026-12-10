import {
    View,
    Text,
    TouchableOpacity,
    TextInput,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    Alert,
    ActivityIndicator,
    Image,
    ImageBackground,
} from 'react-native';
import { router, useRootNavigationState, usePathname } from 'expo-router';
import { Check, Lock, UserRound, Eye, EyeOff } from 'lucide-react-native';
import { MotiView } from 'moti';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useState, useEffect } from 'react';
import * as Location from 'expo-location';
import { useAuthStore } from '../../src/store/useAuthStore';
import { api } from '../../src/api/client';

type LoginPayload = {
    user: {
        _id: string;
        name: string;
        email: string;
        role: string;
        emp_no?: string;
        employeeId?: string;
        featureControl?: string[];
        scope?: 'global' | 'restricted';
        dataScope?: 'all' | 'department' | 'division' | 'own';
        departments?: Array<string | { _id?: string; name?: string }>;
        allowedDivisions?: Array<string | { _id?: string; name?: string }>;
    };
    token: string;
    accessToken?: string;
    refreshToken?: string;
};

/**
 * Shared sign-in UI used by the root stack `login` route and `(tabs)/login` (post-logout / in-tab sign-in).
 */
export default function LoginScreenContent() {
    const rootNavigationState = useRootNavigationState();
    const pathname = usePathname();
    const { setAuth, isAuthenticated, rememberMe: storedRememberMe, rememberedIdentifier } = useAuthStore();

    const [identifier, setIdentifier] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isIdentifierFocused, setIsIdentifierFocused] = useState(false);
    const [isPasswordFocused, setIsPasswordFocused] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        setRememberMe(Boolean(storedRememberMe));
        if (storedRememberMe && rememberedIdentifier) {
            setIdentifier(rememberedIdentifier);
        }
    }, [rememberedIdentifier, storedRememberMe]);

    useEffect(() => {
        if (!rootNavigationState?.key) return;
        if (!isAuthenticated) return;
        
        // Only trigger layout replacement if the user is actually on the login route.
        // This avoids background-rendered instances of this component (such as in hidden tabs)
        // from hijacking the router when navigating between active tab pages like Profile.
        if (pathname === '/login') {
            router.replace('/(tabs)');
        }
    }, [rootNavigationState?.key, isAuthenticated, pathname]);

    if (isAuthenticated) {
        return (
            <View className="flex-1 items-center justify-center bg-white">
                <ActivityIndicator size="large" color="#0DB8A0" />
            </View>
        );
    }

    const handleLogin = async () => {
        if (!identifier || !password) {
            Alert.alert('Required', 'Please enter username / employee number / email and password.');
            return;
        }

        setLoading(true);
        let latitude: number | undefined = undefined;
        let longitude: number | undefined = undefined;

        try {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status === 'granted') {
                const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                latitude = pos.coords.latitude;
                longitude = pos.coords.longitude;
            }
        } catch {
            /* location error ignored if optional */
        }

        try {
            const response = await api.login({ identifier, email: identifier, password, latitude, longitude });
            if (response.data.success && response.data.data) {
                const payload = response.data.data as LoginPayload;
                const { user } = payload;
                const accessToken = payload.accessToken || payload.token;
                setAuth(
                    {
                        id: user._id,
                        name: user.name,
                        email: user.email,
                        role: user.role,
                        emp_no: user.emp_no,
                        employeeRef: user.employeeId,
                        featureControl: Array.isArray(user.featureControl) ? user.featureControl : undefined,
                        scope: user.scope,
                        dataScope: user.dataScope,
                        departments: Array.isArray(user.departments) ? user.departments : undefined,
                        allowedDivisions: Array.isArray(user.allowedDivisions) ? user.allowedDivisions : undefined,
                    },
                    accessToken,
                    payload.refreshToken,
                    { rememberMe, identifier: identifier.trim() }
                );
                requestAnimationFrame(() => {
                    router.replace('/(tabs)');
                });
            } else {
                Alert.alert('Access Denied', response.data.message || 'Invalid credentials.');
            }
        } catch (error: unknown) {
            const err = error as { response?: { data?: { message?: string } } };
            const errorMsg = err.response?.data?.message || 'Unable to connect to service. Please check your network.';
            Alert.alert('Connection Error', errorMsg);
        } finally {
            setLoading(false);
        }
    };

    return (
        <ImageBackground
            source={require('../../assets/login-bg.jpg')}
            resizeMode="cover"
            className="flex-1 bg-[#F8FAFC]"
        >
            <StatusBar style="dark" />

            <SafeAreaView className="flex-1">
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                    className="flex-1"
                >
                    <ScrollView
                        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                        className="px-6 py-8"
                    >
                        <MotiView
                            from={{ opacity: 0, translateY: 20 }}
                            animate={{ opacity: 1, translateY: 0 }}
                            transition={{ type: 'timing', duration: 400 }}
                            className="items-center"
                        >
                            {/* Top HRMS badge */}
                            <View className="mb-5 rounded-full bg-[#0A2144] px-6 py-1.5">
                                <Text className="text-sm font-extrabold tracking-widest text-white">HRMS</Text>
                            </View>

                            {/* Centered Campo logo */}
                            <View className="mb-3 items-center justify-center">
                                <Image
                                    source={require('../../assets/campo-logo.png')}
                                    resizeMode="contain"
                                    style={{ width: 175, height: 56 }}
                                />
                            </View>

                            <Text className="max-w-[280px] text-center text-sm leading-5 text-slate-500">
                                Your workforce hub for employees, attendance, payroll and more.
                            </Text>
                        </MotiView>

                        {/* Form */}
                        <View className="mt-8">
                            <View
                                className="h-14 flex-row items-center rounded-full border bg-white px-5"
                                style={{ borderColor: isIdentifierFocused ? '#0DB8A0' : '#CBD5E1' }}
                            >
                                <UserRound size={20} color={isIdentifierFocused ? '#0DB8A0' : '#64748B'} strokeWidth={2} />
                                <TextInput
                                    placeholder="Employee ID / Email"
                                    value={identifier}
                                    onChangeText={setIdentifier}
                                    onFocus={() => setIsIdentifierFocused(true)}
                                    onBlur={() => setIsIdentifierFocused(false)}
                                    className="ml-3 flex-1 text-[15px] font-medium text-[#0A2144]"
                                    style={{ height: 48, paddingVertical: 0, textAlignVertical: 'center', includeFontPadding: false }}
                                    placeholderTextColor="#94A3B8"
                                    autoCapitalize="none"
                                    returnKeyType="next"
                                />
                            </View>

                            <View
                                className="mt-4 h-14 flex-row items-center rounded-full border bg-white px-5"
                                style={{ borderColor: isPasswordFocused ? '#0DB8A0' : '#CBD5E1' }}
                            >
                                <Lock size={20} color={isPasswordFocused ? '#0DB8A0' : '#64748B'} strokeWidth={2} />
                                <TextInput
                                    placeholder="Password"
                                    value={password}
                                    onChangeText={setPassword}
                                    onFocus={() => setIsPasswordFocused(true)}
                                    onBlur={() => setIsPasswordFocused(false)}
                                    secureTextEntry={!showPassword}
                                    className="ml-3 flex-1 text-[15px] font-medium text-[#0A2144]"
                                    style={{ height: 48, paddingVertical: 0, textAlignVertical: 'center', includeFontPadding: false }}
                                    placeholderTextColor="#94A3B8"
                                    returnKeyType="done"
                                    onSubmitEditing={handleLogin}
                                />
                                <TouchableOpacity
                                    onPress={() => setShowPassword((prev) => !prev)}
                                    activeOpacity={0.7}
                                    hitSlop={8}
                                    accessibilityRole="button"
                                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                                    className="ml-2 p-1"
                                >
                                    {showPassword ? (
                                        <EyeOff size={20} color={isPasswordFocused ? '#0DB8A0' : '#64748B'} strokeWidth={2} />
                                    ) : (
                                        <Eye size={20} color={isPasswordFocused ? '#0DB8A0' : '#64748B'} strokeWidth={2} />
                                    )}
                                </TouchableOpacity>
                            </View>

                            <View className="mt-3 flex-row items-center justify-between px-1">
                                <TouchableOpacity
                                    onPress={() => setRememberMe((value) => !value)}
                                    activeOpacity={0.85}
                                    className="flex-row items-center"
                                >
                                    <View
                                        className={`mr-2 h-4 w-4 items-center justify-center rounded border ${
                                            rememberMe ? 'border-[#0DB8A0] bg-[#0DB8A0]' : 'border-slate-300 bg-white'
                                        }`}
                                    >
                                        {rememberMe ? <Check size={12} color="#FFFFFF" strokeWidth={3} /> : null}
                                    </View>
                                    <Text className="text-xs font-medium text-slate-600">Remember me</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    onPress={() => Alert.alert('Forgot Password', 'Please contact your HR administrator to reset your password.')}
                                >
                                    <Text className="text-xs font-semibold text-[#0A2144]">Forgot Password?</Text>
                                </TouchableOpacity>
                            </View>

                            <TouchableOpacity
                                onPress={handleLogin}
                                activeOpacity={0.88}
                                disabled={loading}
                                className={`mt-6 h-14 items-center justify-center rounded-full bg-[#0A2144] ${loading ? 'opacity-70' : ''}`}
                            >
                                {loading ? (
                                    <ActivityIndicator color="#FFFFFF" size="small" />
                                ) : (
                                    <Text className="text-base font-bold tracking-wide text-white">Sign In</Text>
                                )}
                            </TouchableOpacity>
                        </View>
                    </ScrollView>
                </KeyboardAvoidingView>
            </SafeAreaView>
        </ImageBackground>
    );
}
