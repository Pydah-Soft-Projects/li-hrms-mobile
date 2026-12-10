import {
    View,
    Text,
    ScrollView,
    RefreshControl,
    TouchableOpacity,
    Modal,
    ActivityIndicator,
    useWindowDimensions,
} from 'react-native';
import { MotiView, MotiText } from 'moti';
import { Clock, MapPin, CheckCircle2, AlertCircle, History, Radio, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { api } from '../../src/api/client';
import { useAuthStore } from '../../src/store/useAuthStore';
import { canViewAttendanceModule } from '../../src/lib/permissions';
import { ModuleAccessDenied } from '../../src/components/ModuleAccessDenied';
import {
    todayYmdIST,
    formatTimeIST,
    istYearMonth,
    formatDateOnlyIST,
    addCalendarDaysIST,
} from '../../src/utils/dateIST';
import { SkeletonBlock, SkeletonCard } from '../../src/components/Skeleton';

const POLL_MS = 35_000;

type CalShift = {
    inTime?: string | null;
    outTime?: string | null;
    shiftEndTime?: string | null;
    shiftName?: string;
    isLateIn?: boolean;
    shiftId?: { name?: string } | unknown;
};
type CalDay = {
    date?: string;
    status?: string;
    totalHours?: number | null;
    lateInMinutes?: number | null;
    earlyOutMinutes?: number | null;
    shifts?: CalShift[];
    inTime?: string | null;
    outTime?: string | null;
    hasLeave?: boolean;
    hasOD?: boolean;
    leaveInfo?: { isHalfDay?: boolean; halfDayType?: string | null; leaveType?: string; purpose?: string } | null;
    odInfo?: { isHalfDay?: boolean; halfDayType?: string | null; odType?: string; purpose?: string } | null;
};

type ListDayRow = {
    date: string;
    status: string;
    inStr: string | null;
    outStr: string | null;
    label: string;
};

type LeaveOrOdRecord = {
    _id?: string;
    leaveType?: string;
    odType?: string;
    odType_extended?: string;
    status?: string;
    fromDate?: string;
    toDate?: string;
    purpose?: string;
    placeVisited?: string;
    isHalfDay?: boolean;
    halfDayType?: string;
    odStartTime?: string;
    odEndTime?: string;
    durationHours?: number;
    numberOfDays?: number;
};

function dateInRecordRange(ymd: string, fromDate?: string, toDate?: string): boolean {
    if (!fromDate) return false;
    const start = String(fromDate).slice(0, 10);
    const end = toDate ? String(toDate).slice(0, 10) : start;
    return ymd >= start && ymd <= end;
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return v != null && typeof v === 'object' && !Array.isArray(v);
}

function asCalDay(v: unknown): CalDay | null {
    if (!isRecord(v)) return null;
    return v as CalDay;
}

function shiftBounds(shifts: CalShift[] | undefined) {
    if (!shifts?.length) return { inStr: null as string | null, outStr: null as string | null };
    const first = shifts[0];
    const last = shifts[shifts.length - 1];
    return {
        inStr: first?.inTime ?? null,
        /** Only show out when a real punch exists — never duplicate in-time as out. */
        outStr: last?.outTime ?? null,
    };
}

function formatWorkedHours(h: number | null | undefined): string {
    if (h == null || Number.isNaN(Number(h))) return '—';
    const totalMin = Math.round(Number(h) * 60);
    const hh = Math.floor(totalMin / 60);
    const mm = totalMin % 60;
    return `${hh}h ${String(mm).padStart(2, '0')}m`;
}

function computeLiveWorkedHours(
    serverTotalHours: number | null | undefined,
    inIso: string | null | undefined,
    outIso: string | null | undefined,
    now: Date
): number | null | undefined {
    if (serverTotalHours != null && Number(serverTotalHours) > 0) {
        return Number(serverTotalHours);
    }
    if (inIso) {
        const inMs = Date.parse(inIso);
        const endMs = outIso ? Date.parse(outIso) : now.getTime();
        if (!Number.isNaN(inMs) && !Number.isNaN(endMs) && endMs > inMs) {
            return (endMs - inMs) / 3600000;
        }
    }
    return serverTotalHours;
}

function formatLateEarly(mins: number | null | undefined): string {
    if (mins == null || mins <= 0) return 'None';
    return `${mins} min`;
}

export default function AttendanceScreen() {
    const { user, employee } = useAuthStore();
    const canViewModule = canViewAttendanceModule(user);
    const empNo = (user?.emp_no || employee?.emp_no || '').trim().toUpperCase();
    const { width } = useWindowDimensions();

    const [time, setTime] = useState(() => new Date());
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [calendarMap, setCalendarMap] = useState<Record<string, CalDay>>({});
    const [periodYear, setPeriodYear] = useState<number | null>(null);
    const [periodMonth, setPeriodMonth] = useState<number | null>(null);
    const [recentAttendanceList, setRecentAttendanceList] = useState<ListDayRow[]>([]);
    const [lastSynced, setLastSynced] = useState<Date | null>(null);
    const [todayDetail, setTodayDetail] = useState<CalDay | null>(null);
    const [myLeaves, setMyLeaves] = useState<LeaveOrOdRecord[]>([]);
    const [myODs, setMyODs] = useState<LeaveOrOdRecord[]>([]);
    const [selectedCalDate, setSelectedCalDate] = useState<string>(() => todayYmdIST());
    const [dayModalOpen, setDayModalOpen] = useState(false);
    const [monthLoading, setMonthLoading] = useState(false);

    const today = todayYmdIST();
    const { year: istY, month: istM } = istYearMonth();
    const [viewYear, setViewYear] = useState<number>(() => istY);
    const [viewMonth, setViewMonth] = useState<number>(() => istM);
    const todayRef = useRef(today);
    todayRef.current = today;

    const changeMonth = (delta: number) => {
        if (monthLoading) return;
        const next = new Date(viewYear, viewMonth - 1 + delta, 1);
        const ny = next.getFullYear();
        const nm = next.getMonth() + 1;
        setMonthLoading(true);
        setDayModalOpen(false);
        setViewYear(ny);
        setViewMonth(nm);
        const defaultDay = ny === istY && nm === istM ? today : `${ny}-${String(nm).padStart(2, '0')}-01`;
        setSelectedCalDate(defaultDay);
    };

    const loadCalendar = useCallback(async () => {
        if (!useAuthStore.getState().isAuthenticated) return;
        if (!empNo) {
            setError('Employee number missing. Sign in again or contact HR.');
            setLoading(false);
            setRefreshing(false);
            return;
        }
        setError(null);
        const todayY = todayRef.current;
        const listStart = addCalendarDaysIST(todayY, -13);
        try {
            const [calRes, detailRes, listRes, leavesRes, odsRes] = await Promise.all([
                api.getAttendanceCalendar(empNo, viewYear, viewMonth),
                api.getAttendanceDetail(empNo, todayY),
                api.getAttendanceList(empNo, listStart, todayY, 1, 40).catch(() => ({
                    status: 500,
                    data: { success: false as const },
                })),
                api.getMyLeaves().catch(() => ({ data: { success: false, data: [] } })),
                api.getMyODs().catch(() => ({ data: { success: false, data: [] } })),
            ]);
            const lvData = (leavesRes as { data?: { data?: unknown } })?.data?.data;
            setMyLeaves(Array.isArray(lvData) ? (lvData as LeaveOrOdRecord[]) : []);
            const odData = (odsRes as { data?: { data?: unknown } })?.data?.data;
            setMyODs(Array.isArray(odData) ? (odData as LeaveOrOdRecord[]) : []);

            const body = calRes.data;
            if (!body.success || !body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
                setError((body as { message?: string }).message || 'Could not load attendance.');
                setCalendarMap({});
            } else {
                const raw = body.data as Record<string, unknown>;
                const next: Record<string, CalDay> = {};
                for (const [k, v] of Object.entries(raw)) {
                    const d = asCalDay(v);
                    if (d) next[k] = d;
                }
                setCalendarMap(next);
                setPeriodYear(body.year ?? viewYear);
                setPeriodMonth(body.month ?? viewMonth);
            }

            const det = detailRes.data as { success?: boolean; data?: unknown };
            if (detailRes.status === 200 && det.success && det.data && isRecord(det.data)) {
                setTodayDetail(asCalDay(det.data));
            } else {
                setTodayDetail(null);
            }

            const lb = listRes.data as { success?: boolean; data?: unknown };
            if (listRes.status === 200 && lb.success && Array.isArray(lb.data)) {
                const rows: ListDayRow[] = (lb.data as unknown[]).map((rec) => {
                    const r = rec as Record<string, unknown>;
                    const date = String(r.date ?? '');
                    const status = String(r.status ?? '—');
                    const day = asCalDay(rec);
                    const b = shiftBounds(day?.shifts);
                    const ind = b.inStr ?? (r.inTime != null ? String(r.inTime) : null);
                    const outd = b.outStr ?? (r.outTime != null ? String(r.outTime) : null);
                    return {
                        date,
                        status,
                        inStr: ind || null,
                        outStr: outd || null,
                        label: date ? formatDateOnlyIST(date) : '—',
                    };
                });
                setRecentAttendanceList(rows);
            } else {
                setRecentAttendanceList([]);
            }
            setLastSynced(new Date());
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Network error');
            setCalendarMap({});
            setRecentAttendanceList([]);
        } finally {
            setLoading(false);
            setRefreshing(false);
            setMonthLoading(false);
        }
    }, [empNo, viewYear, viewMonth]);

    useEffect(() => {
        const tick = setInterval(() => setTime(new Date()), 1000);
        return () => clearInterval(tick);
    }, []);

    useEffect(() => {
        if (!empNo) return;
        setLoading(true);
        loadCalendar();
        const poll = setInterval(loadCalendar, POLL_MS);
        return () => clearInterval(poll);
    }, [empNo, loadCalendar]);

    useFocusEffect(
        useCallback(() => {
            if (empNo) loadCalendar();
        }, [empNo, loadCalendar])
    );

    const calendarToday = calendarMap[today] ?? null;
    const mergedToday = useMemo((): CalDay | null => {
        if (todayDetail) {
            const cal = calendarToday;
            return {
                ...cal,
                ...todayDetail,
                shifts:
                    todayDetail.shifts && todayDetail.shifts.length > 0
                        ? todayDetail.shifts
                        : cal?.shifts,
            } as CalDay;
        }
        return calendarToday;
    }, [calendarToday, todayDetail]);

    const firstShift = mergedToday?.shifts?.[0];
    const populatedShiftName =
        firstShift && isRecord(firstShift.shiftId)
            ? String((firstShift.shiftId as { name?: string }).name || '')
            : '';
    const shiftLabel = firstShift?.shiftName || populatedShiftName || 'General Shift';

    const { inStr, outStr } = useMemo(() => {
        const bounds = shiftBounds(mergedToday?.shifts);
        if (bounds.inStr || bounds.outStr) return bounds;
        return {
            inStr: mergedToday?.inTime ?? null,
            outStr: mergedToday?.outTime ?? null,
        };
    }, [mergedToday]);

    const recentRows = useMemo(() => {
        const keys = Object.keys(calendarMap)
            .filter((k) => k <= today)
            .sort()
            .reverse()
            .slice(0, 8);
        return keys.map((dateKey) => {
            const rec = calendarMap[dateKey];
            const { inStr: i, outStr: o } = shiftBounds(rec?.shifts);
            const status = rec?.status || '—';
            return { dateKey, status, inStr: i, outStr: o, label: formatDateOnlyIST(dateKey) };
        });
    }, [calendarMap, today]);

    const rawTodayStatus = (mergedToday?.status || '').toUpperCase();
    const isHolidayToday = rawTodayStatus === 'HOLIDAY';
    const isWeekOffToday = rawTodayStatus === 'WEEK_OFF';
    const isNonWorkingToday = isHolidayToday || isWeekOffToday;

    const statusLine = isHolidayToday
        ? 'Company holiday (calendar)'
        : isWeekOffToday
          ? 'Weekly off (calendar)'
          : mergedToday?.status
            ? mergedToday.status.replace(/_/g, ' ')
            : 'No record yet';

    if (!canViewModule) {
        return <ModuleAccessDenied moduleLabel="Attendance" />;
    }

    if (!empNo && !loading) {
        return (
            <View className="flex-1 bg-white items-center justify-center px-4">
                <StatusBar style="dark" />
                <Text className="text-neutral-600 text-center font-semibold">{error || 'No employee linked.'}</Text>
            </View>
        );
    }

    return (
        <View className="flex-1 bg-white">
            <StatusBar style="dark" />

            <LinearGradient colors={['#FFFFFE', '#F0FDFA', '#FFFFFF']} className="absolute inset-0" />

            <SafeAreaView className="flex-1">
                <ScrollView
                    className="flex-1 px-4 pt-3"
                    showsVerticalScrollIndicator={false}
                    refreshControl={
                        <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadCalendar(); }} />
                    }
                >
                    <View className="mb-3 flex-row items-center justify-between">
                        <View className="mr-2 flex-1">
                            <View className="mb-1 flex-row items-center">
                                <View className="mr-2 h-1 w-6 rounded-full bg-[#1D63ED]" />
                                <Text className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                                    My Attendance
                                </Text>
                            </View>
                            <Text className="text-2xl font-black tracking-tight text-[#0A2144]">
                                Attendance
                            </Text>
                            <Text className="mt-0.5 text-[11px] font-semibold text-slate-500">
                                Today · {formatDateOnlyIST(today)} (IST)
                            </Text>
                        </View>
                        <View className="items-end">
                            <View className="flex-row items-center rounded-full border border-blue-100 bg-[#EFF6FF] px-3 py-1.5">
                                <Radio size={12} color="#1D63ED" />
                                <Text className="ml-1.5 text-[10px] font-black uppercase text-[#1D63ED]">
                                    {lastSynced ? lastSynced.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'IST'}
                                </Text>
                            </View>
                        </View>
                    </View>

                    {loading && !calendarMap[today] && !todayDetail ? (
                        <View className="pb-20">
                            <SkeletonBlock height={24} width="36%" />
                            <SkeletonBlock height={220} style={{ marginTop: 12 }} radius={24} />
                            <View style={{ marginTop: 12 }}>
                                <SkeletonCard />
                                <SkeletonCard />
                            </View>
                        </View>
                    ) : (
                        <>
                            {error ? (
                                <Text className="mb-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</Text>
                            ) : null}

                            <MotiView
                                from={{ opacity: 0, translateY: 12 }}
                                animate={{ opacity: 1, translateY: 0 }}
                                className="mb-3 rounded-2xl border border-slate-100 bg-white p-3.5 shadow-sm"
                            >
                                <View className="mb-2.5 flex-row items-center justify-between">
                                    <Text className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                        Today — {shiftLabel}
                                    </Text>
                                    <View
                                        className={`flex-row items-center rounded-full border px-3 py-1 ${
                                            isHolidayToday
                                                ? 'border-red-200 bg-red-50'
                                                : isWeekOffToday
                                                  ? 'border-orange-200 bg-orange-50'
                                                  : 'border-blue-100 bg-[#EFF6FF]'
                                        }`}
                                    >
                                        <MapPin
                                            size={12}
                                            color={isHolidayToday ? '#DC2626' : isWeekOffToday ? '#EA580C' : '#1D63ED'}
                                            strokeWidth={2.5}
                                        />
                                        <Text
                                            className={`ml-1.5 text-[10px] font-black uppercase ${
                                                isHolidayToday ? 'text-red-800' : isWeekOffToday ? 'text-orange-800' : 'text-[#1D63ED]'
                                            }`}
                                        >
                                            {statusLine}
                                        </Text>
                                    </View>
                                </View>

                                <View className="w-full rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
                                    {isNonWorkingToday ? (
                                        <Text className="text-center text-xs font-semibold text-neutral-700">
                                            {isHolidayToday
                                                ? 'Holiday — no regular shift expected today.'
                                                : 'Weekly off — no regular shift expected today.'}
                                        </Text>
                                    ) : (
                                        <>
                                            <View className="flex-row justify-between">
                                                <View className="flex-1">
                                                    <Text className="text-[9px] font-black uppercase text-slate-400">In</Text>
                                                    <Text className="mt-0.5 text-base font-black text-[#0A2144]">
                                                        {inStr ? formatTimeIST(inStr) : '—'}
                                                    </Text>
                                                </View>
                                                <View className="flex-1 items-center">
                                                    <Text className="text-[9px] font-black uppercase text-slate-400">Out</Text>
                                                    <Text className="mt-0.5 text-base font-black text-[#0A2144]">
                                                        {outStr ? formatTimeIST(outStr) : '—'}
                                                    </Text>
                                                </View>
                                                <View className="flex-1 items-end">
                                                    <Text className="text-[9px] font-black uppercase text-slate-400">Hours</Text>
                                                    <Text className="mt-0.5 text-base font-black text-[#1D63ED]">
                                                        {isNonWorkingToday
                                                            ? '—'
                                                            : formatWorkedHours(computeLiveWorkedHours(mergedToday?.totalHours, inStr, outStr, time))}
                                                    </Text>
                                                </View>
                                            </View>
                                            <View className="mt-2 flex-row items-center justify-between border-t border-slate-200/70 pt-2">
                                                <Text className="text-[10px] font-bold text-slate-500">
                                                    Late: {formatLateEarly(mergedToday?.lateInMinutes ?? undefined)} · Early: {formatLateEarly(mergedToday?.earlyOutMinutes ?? undefined)}
                                                </Text>
                                                {inStr && !outStr ? (
                                                    <Text className="text-[10px] font-extrabold text-[#1D63ED]">Live since IN</Text>
                                                ) : null}
                                            </View>
                                        </>
                                    )}
                                </View>
                            </MotiView>

                            {(() => {
                                const calYear = periodYear ?? istY;
                                const calMonth = periodMonth ?? istM;
                                const sortedKeys = Object.keys(calendarMap)
                                    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
                                    .sort();

                                const cells: Array<{ day: number | null; key: string; dateKey?: string; monthTag?: string }> = [];
                                let monthLabel = new Date(calYear, calMonth - 1, 1).toLocaleDateString('en-US', {
                                    month: 'long',
                                    year: 'numeric',
                                });

                                if (sortedKeys.length > 0) {
                                    const [sy, sm, sd] = sortedKeys[0].split('-').map(Number);
                                    const [ey, em, ed] = sortedKeys[sortedKeys.length - 1].split('-').map(Number);
                                    const startDate = new Date(sy, sm - 1, sd);
                                    const endDate = new Date(ey, em - 1, ed);
                                    const firstWeekday = startDate.getDay();
                                    for (let i = 0; i < firstWeekday; i++) {
                                        cells.push({ day: null, key: `pad-${i}` });
                                    }
                                    const cur = new Date(startDate);
                                    while (cur <= endDate) {
                                        const cy = cur.getFullYear();
                                        const cm = cur.getMonth() + 1;
                                        const cd = cur.getDate();
                                        const dateKey = `${cy}-${String(cm).padStart(2, '0')}-${String(cd).padStart(2, '0')}`;
                                        const monthTag =
                                            cd === 1 && (sm !== em || sy !== ey)
                                                ? cur.toLocaleDateString('en-US', { month: 'short' })
                                                : undefined;
                                        cells.push({ day: cd, key: dateKey, dateKey, monthTag });
                                        cur.setDate(cur.getDate() + 1);
                                    }
                                    if (sm !== em || sy !== ey) {
                                        const sTxt = `${sd} ${startDate.toLocaleDateString('en-US', { month: 'short' })}`;
                                        const eTxt = `${ed} ${endDate.toLocaleDateString('en-US', { month: 'short' })}`;
                                        monthLabel = `${sTxt} – ${eTxt}`;
                                    }
                                } else {
                                    const daysInMonth = new Date(calYear, calMonth, 0).getDate();
                                    const firstWeekday = new Date(calYear, calMonth - 1, 1).getDay();
                                    for (let i = 0; i < firstWeekday; i++) {
                                        cells.push({ day: null, key: `pad-${i}` });
                                    }
                                    for (let d = 1; d <= daysInMonth; d++) {
                                        const dateKey = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                                        cells.push({ day: d, key: dateKey, dateKey });
                                    }
                                }

                                while (cells.length % 7 !== 0) {
                                    cells.push({ day: null, key: `tail-${cells.length}` });
                                }

                                const activeKey = selectedCalDate || today;
                                const activeDay = activeKey === today ? mergedToday : calendarMap[activeKey] || null;
                                const activeBounds = shiftBounds(activeDay?.shifts);
                                const activeIn = activeDay?.inTime ?? activeBounds.inStr;
                                const activeOut = activeDay?.outTime ?? activeBounds.outStr;
                                const activeStatus = (activeDay?.status || '').toUpperCase() || 'NO RECORD';
                                const activeHours =
                                    activeKey === today
                                        ? computeLiveWorkedHours(activeDay?.totalHours, activeIn, activeOut, time)
                                        : activeDay?.totalHours;

                                return (
                                    <View className="mb-28">
                                        <View className="mb-3 flex-row items-center justify-between">
                                            <Text className="text-lg font-black tracking-tight text-[#0A2144]">
                                                Attendance calendar
                                            </Text>
                                            <View className="flex-row items-center gap-1.5">
                                                <TouchableOpacity
                                                    onPress={() => changeMonth(-1)}
                                                    disabled={monthLoading}
                                                    activeOpacity={0.7}
                                                    hitSlop={6}
                                                    className={`h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white ${monthLoading ? 'opacity-50' : ''}`}
                                                    accessibilityLabel="Previous month"
                                                >
                                                    <ChevronLeft size={15} color="#0A2144" strokeWidth={2.5} />
                                                </TouchableOpacity>
                                                <View className="flex-row items-center rounded-full bg-[#EFF6FF] px-3 py-1">
                                                    {monthLoading ? (
                                                        <ActivityIndicator size="small" color="#1D63ED" style={{ marginRight: 5, transform: [{ scale: 0.7 }] }} />
                                                    ) : null}
                                                    <Text className="text-[10px] font-black uppercase tracking-wider text-[#1D63ED]">
                                                        {monthLabel}
                                                    </Text>
                                                </View>
                                                <TouchableOpacity
                                                    onPress={() => changeMonth(1)}
                                                    disabled={monthLoading}
                                                    activeOpacity={0.7}
                                                    hitSlop={6}
                                                    className={`h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white ${monthLoading ? 'opacity-50' : ''}`}
                                                    accessibilityLabel="Next month"
                                                >
                                                    <ChevronRight size={15} color="#0A2144" strokeWidth={2.5} />
                                                </TouchableOpacity>
                                            </View>
                                        </View>

                                        <View className="relative rounded-3xl border border-slate-100 bg-white p-3.5 shadow-sm">
                                            {monthLoading ? (
                                                <View className="absolute inset-0 z-10 items-center justify-center rounded-3xl bg-white/75">
                                                    <ActivityIndicator size="small" color="#1D63ED" />
                                                    <Text className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-[#0A2144]">
                                                        Loading month…
                                                    </Text>
                                                </View>
                                            ) : null}
                                            {/* Weekday headers */}
                                            <View className="mb-2 flex-row">
                                                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((wd, idx) => (
                                                    <View key={`${wd}-${idx}`} className="flex-1 items-center py-1">
                                                        <Text className="text-[10px] font-black uppercase text-slate-400">{wd}</Text>
                                                    </View>
                                                ))}
                                            </View>

                                            {/* Calendar grid */}
                                            <View className="flex-row flex-wrap">
                                                {cells.map((cell) => {
                                                    if (!cell.day || !cell.dateKey) {
                                                        return <View key={cell.key} style={{ width: '14.285%' }} className="h-10" />;
                                                    }
                                                    const info = calendarMap[cell.dateKey];
                                                    const st = (info?.status || '').toUpperCase();
                                                    const hasOd = Boolean(info?.hasOD) || st === 'OD';
                                                    const hasLeave = Boolean(info?.hasLeave) || st === 'LEAVE';
                                                    const hasLateOrEarly =
                                                        (info?.lateInMinutes ?? 0) > 0 ||
                                                        (info?.earlyOutMinutes ?? 0) > 0 ||
                                                        Boolean(info?.shifts?.some((s) => s.isLateIn));
                                                    const isSelected = dayModalOpen && activeKey === cell.dateKey;
                                                    const isTodayCell = today === cell.dateKey;

                                                    let bg = '#F8FAFC';
                                                    let fg = '#64748B';
                                                    if (st === 'PRESENT') {
                                                        bg = '#ECFDF5';
                                                        fg = '#059669';
                                                    } else if (st === 'PARTIAL' || st === 'HALF_DAY') {
                                                        bg = '#E0F2FE';
                                                        fg = '#0284C7';
                                                    } else if (hasLeave || hasOd) {
                                                        bg = '#DBEAFE';
                                                        fg = '#0A2144';
                                                    } else if (st === 'ABSENT') {
                                                        bg = '#FFE4E6';
                                                        fg = '#E11D48';
                                                    } else if (st === 'HOLIDAY') {
                                                        bg = '#FCE7F3';
                                                        fg = '#BE185D';
                                                    } else if (st === 'WEEK_OFF') {
                                                        bg = '#E2E8F0';
                                                        fg = '#475569';
                                                    }

                                                    return (
                                                        <View key={cell.key} style={{ width: '14.285%' }} className="items-center py-0.5">
                                                            <TouchableOpacity
                                                                onPress={() => {
                                                                    setSelectedCalDate(cell.dateKey!);
                                                                    setDayModalOpen(true);
                                                                }}
                                                                activeOpacity={0.75}
                                                                style={{
                                                                    backgroundColor: isSelected ? '#0A2144' : bg,
                                                                    borderWidth: isTodayCell && !isSelected ? 1.5 : 0,
                                                                    borderColor: '#1D63ED',
                                                                }}
                                                                className="relative h-9 w-9 items-center justify-center rounded-xl"
                                                            >
                                                                <Text
                                                                    style={{ color: isSelected ? '#FFFFFF' : fg }}
                                                                    className="text-xs font-extrabold"
                                                                >
                                                                    {cell.day}
                                                                </Text>
                                                                {hasOd ? (
                                                                    <View
                                                                        style={{ backgroundColor: isSelected ? '#38BDF8' : '#0A2144' }}
                                                                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full"
                                                                    />
                                                                ) : null}
                                                                {(st === 'PRESENT' || st === 'PARTIAL' || st === 'HALF_DAY') && hasLateOrEarly ? (
                                                                    <View
                                                                        style={{ backgroundColor: '#EF4444' }}
                                                                        className="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full"
                                                                    />
                                                                ) : null}
                                                            </TouchableOpacity>
                                                        </View>
                                                    );
                                                })}
                                            </View>

                                            {/* Legend */}
                                            <View className="mt-3 flex-row flex-wrap justify-between border-t border-slate-100 pt-2.5">
                                                {[
                                                    { label: 'Present', color: '#059669' },
                                                    { label: 'Late/Early', color: '#EF4444' },
                                                    { label: 'Partial', color: '#0284C7' },
                                                    { label: 'Leave/OD', color: '#0A2144' },
                                                    { label: 'Absent', color: '#E11D48' },
                                                    { label: 'Holiday', color: '#DB2777' },
                                                    { label: 'Week Off', color: '#64748B' },
                                                ].map((item) => (
                                                    <View key={item.label} className="mr-2 mb-1 flex-row items-center">
                                                        <View
                                                            style={{ backgroundColor: item.color }}
                                                            className="mr-1 h-2 w-2 rounded-full"
                                                        />
                                                        <Text className="text-[9px] font-bold text-slate-500">{item.label}</Text>
                                                    </View>
                                                ))}
                                            </View>
                                        </View>

                                        {/* Day Details Popup Modal */}
                                        <Modal
                                            visible={dayModalOpen}
                                            transparent
                                            animationType="fade"
                                            onRequestClose={() => setDayModalOpen(false)}
                                        >
                                            <TouchableOpacity
                                                activeOpacity={1}
                                                onPress={() => setDayModalOpen(false)}
                                                className="flex-1 items-center justify-center bg-black/50 px-6"
                                            >
                                                <TouchableOpacity
                                                    activeOpacity={1}
                                                    className="w-full max-w-[360px] rounded-3xl bg-white p-5 shadow-xl"
                                                >
                                                    <View className="mb-3 flex-row items-center justify-between">
                                                        <View>
                                                            <Text className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                                                Attendance detail
                                                            </Text>
                                                            <Text className="text-base font-black text-[#0A2144]">
                                                                {activeKey === today ? `Today · ${activeKey}` : activeKey}
                                                            </Text>
                                                        </View>
                                                        <TouchableOpacity
                                                            onPress={() => setDayModalOpen(false)}
                                                            className="h-8 w-8 items-center justify-center rounded-full bg-slate-100"
                                                        >
                                                            <X size={16} color="#0A2144" strokeWidth={2.5} />
                                                        </TouchableOpacity>
                                                    </View>

                                                    <View className="mb-3 flex-row flex-wrap gap-2">
                                                        <View className="rounded-full bg-[#EFF6FF] px-3 py-1">
                                                            <Text className="text-[10px] font-black uppercase text-[#1D63ED]">
                                                                {activeStatus.replace(/_/g, ' ')}
                                                            </Text>
                                                        </View>
                                                        {activeDay?.hasOD ? (
                                                            <View className="rounded-full bg-[#DBEAFE] px-3 py-1">
                                                                <Text className="text-[10px] font-black uppercase text-[#0A2144]">
                                                                    {activeDay.odInfo?.isHalfDay
                                                                        ? `OD · ${activeDay.odInfo.halfDayType === 'first_half' ? '1st Half' : '2nd Half'}`
                                                                        : 'Approved OD'}
                                                                </Text>
                                                            </View>
                                                        ) : null}
                                                        {activeDay?.hasLeave ? (
                                                            <View className="rounded-full bg-[#FEF3C7] px-3 py-1">
                                                                <Text className="text-[10px] font-black uppercase text-[#B45309]">
                                                                    {activeDay.leaveInfo?.isHalfDay
                                                                        ? `Leave · ${activeDay.leaveInfo.halfDayType === 'first_half' ? '1st Half' : '2nd Half'}`
                                                                        : 'Approved Leave'}
                                                                </Text>
                                                            </View>
                                                        ) : null}
                                                    </View>

                                                    <View className="flex-row justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
                                                        <View className="flex-1">
                                                            <Text className="text-[9px] font-bold uppercase text-slate-400">In</Text>
                                                            <Text className="mt-0.5 text-sm font-black text-[#0A2144]">
                                                                {activeIn ? formatTimeIST(activeIn) : '—'}
                                                            </Text>
                                                        </View>
                                                        <View className="flex-1 items-center">
                                                            <Text className="text-[9px] font-bold uppercase text-slate-400">Out</Text>
                                                            <Text className="mt-0.5 text-sm font-black text-[#0A2144]">
                                                                {activeOut ? formatTimeIST(activeOut) : '—'}
                                                            </Text>
                                                        </View>
                                                        <View className="flex-1 items-end">
                                                            <Text className="text-[9px] font-bold uppercase text-slate-400">Hours</Text>
                                                            <Text className="mt-0.5 text-sm font-black text-[#1D63ED]">
                                                                {formatWorkedHours(activeHours)}
                                                            </Text>
                                                        </View>
                                                    </View>

                                                    <View className="mt-3 flex-row justify-between px-1">
                                                        <Text className="text-xs font-semibold text-slate-500">
                                                            Late in: {formatLateEarly(activeDay?.lateInMinutes ?? undefined)}
                                                        </Text>
                                                        <Text className="text-xs font-semibold text-slate-500">
                                                            Early out: {formatLateEarly(activeDay?.earlyOutMinutes ?? undefined)}
                                                        </Text>
                                                    </View>

                                                    {(() => {
                                                        const dayOds = myODs.filter((o) => dateInRecordRange(activeKey, o.fromDate, o.toDate));
                                                        const dayLeaves = myLeaves.filter((l) => dateInRecordRange(activeKey, l.fromDate, l.toDate));
                                                        if (dayOds.length === 0 && dayLeaves.length === 0 && !activeDay?.hasOD && !activeDay?.hasLeave) {
                                                            return null;
                                                        }
                                                        return (
                                                            <View className="mt-3 border-t border-slate-100 pt-3">
                                                                {dayOds.map((od, i) => (
                                                                    <View key={od._id || `od-${i}`} className="mb-2 rounded-2xl border border-blue-200 bg-[#EFF6FF] p-3">
                                                                        <View className="flex-row items-center justify-between">
                                                                            <Text className="text-[10px] font-black uppercase text-[#0A2144]">
                                                                                OD · {(od.odType_extended || od.odType || 'On Duty').replace(/_/g, ' ')}
                                                                            </Text>
                                                                            <Text className="text-[10px] font-bold uppercase text-[#1D63ED]">
                                                                                {(od.status || 'approved').replace(/_/g, ' ')}
                                                                            </Text>
                                                                        </View>
                                                                        {od.isHalfDay ? (
                                                                            <Text className="mt-1 text-xs font-bold text-[#0A2144]">
                                                                                {od.halfDayType === 'first_half' ? 'First half' : 'Second half'}
                                                                            </Text>
                                                                        ) : od.odStartTime || od.odEndTime ? (
                                                                            <Text className="mt-1 text-xs font-bold text-[#0A2144]">
                                                                                {od.odStartTime || '—'} → {od.odEndTime || '—'}
                                                                                {od.durationHours ? ` (${od.durationHours}h)` : ''}
                                                                            </Text>
                                                                        ) : null}
                                                                        {od.placeVisited ? (
                                                                            <Text className="mt-1 text-xs font-medium text-slate-600">
                                                                                Place: {od.placeVisited}
                                                                            </Text>
                                                                        ) : null}
                                                                        {od.purpose ? (
                                                                            <Text className="mt-1 text-xs text-slate-600" numberOfLines={3}>
                                                                                {od.purpose}
                                                                            </Text>
                                                                        ) : null}
                                                                    </View>
                                                                ))}
                                                                {dayLeaves.map((lv, i) => (
                                                                    <View key={lv._id || `lv-${i}`} className="mb-2 rounded-2xl border border-amber-100 bg-[#FFFBEB] p-3">
                                                                        <View className="flex-row items-center justify-between">
                                                                            <Text className="text-[10px] font-black uppercase text-[#B45309]">
                                                                                Leave · {(lv.leaveType || 'Leave').replace(/_/g, ' ')}
                                                                            </Text>
                                                                            <Text className="text-[10px] font-bold uppercase text-[#92400E]">
                                                                                {(lv.status || 'approved').replace(/_/g, ' ')}
                                                                            </Text>
                                                                        </View>
                                                                        {lv.isHalfDay ? (
                                                                            <Text className="mt-1 text-xs font-bold text-[#0A2144]">
                                                                                {lv.halfDayType === 'first_half' ? 'First half' : 'Second half'}
                                                                            </Text>
                                                                        ) : lv.numberOfDays ? (
                                                                            <Text className="mt-1 text-xs font-bold text-[#0A2144]">
                                                                                {lv.numberOfDays} {lv.numberOfDays === 1 ? 'day' : 'days'}
                                                                            </Text>
                                                                        ) : null}
                                                                        {lv.purpose ? (
                                                                            <Text className="mt-1 text-xs text-slate-600" numberOfLines={3}>
                                                                                {lv.purpose}
                                                                            </Text>
                                                                        ) : null}
                                                                    </View>
                                                                ))}
                                                            </View>
                                                        );
                                                    })()}
                                                </TouchableOpacity>
                                            </TouchableOpacity>
                                        </Modal>
                                    </View>
                                );
                            })()}
                        </>
                    )}
                </ScrollView>
            </SafeAreaView>
        </View>
    );
}
