import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { getCalendarScopes, type CalendarScopeApi } from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';

export type CalendarScopeProps = { scopes: CalendarScopeApi[]; scope: CalendarScopeApi; checking: boolean; select: (id: number | null) => void; refresh: () => Promise<void> };
type Props = { children: (value: CalendarScopeProps) => ReactNode };

export default function CalendarScopeGate({ children }: Props) {
  const { user } = useAuth();
  if (!user) return null;
  const authority = JSON.stringify([user.role, user.memberships, user.admin_assignments]);
  return <AccountCalendarScopes key={`${user.id}:${getSessionGeneration()}:${authority}`}>{children}</AccountCalendarScopes>;
}

function AccountCalendarScopes({ children }: Props) {
  const params = useLocalSearchParams<{ pharmacy_id?: string | string[] }>();
  const router = useRouter();
  const requested = typeof params.pharmacy_id === 'string' ? params.pharmacy_id : undefined;
  const [scopes, setScopes] = useState<CalendarScopeApi[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const active = useRef(false);
  const generation = useRef(0);
  const session = useRef(getSessionGeneration()).current;
  const requestedRef = useRef(requested); requestedRef.current = requested;
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    const current = () => active.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setChecking(true); setError('');
    try {
      const rows = await getCalendarScopes();
      if (!current()) return;
      if (!Array.isArray(rows)) throw new Error('Invalid calendar scope.');
      setScopes(rows);
      setSelected(previous => {
        const candidate = Number(requestedRef.current);
        if (rows.some(row => row.pharmacy_id === candidate)) return candidate;
        return rows.some(row => row.pharmacy_id === previous) ? previous : rows[0]?.pharmacy_id ?? null;
      });
    } catch {
      if (current()) { setScopes([]); setSelected(null); setError('Calendar access could not be checked. Please try again.'); }
    } finally { if (current()) setChecking(false); }
  }, [session]);
  useFocusEffect(useCallback(() => {
    active.current = true; void refresh();
    return () => { active.current = false; generation.current++; setChecking(true); };
  }, [refresh]));
  useEffect(() => {
    const id = Number(requested);
    if (scopes.some(row => row.pharmacy_id === id)) setSelected(id);
  }, [requested, scopes]);
  const select = (id: number | null) => {
    if (checking || !scopes.some(row => row.pharmacy_id === id)) return;
    setSelected(id); router.setParams({ pharmacy_id: String(id) });
  };
  const scope = scopes.find(row => row.pharmacy_id === selected);
  if (scope) return children({ scopes, scope, checking, select, refresh });
  return <View style={{ padding: 24, gap: 16 }}><Text variant="headlineSmall">Pharmacy Calendar</Text>
    {checking ? <ActivityIndicator accessibilityLabel="Checking calendar access" />
      : error ? <><Text accessibilityRole="alert">{error}</Text><Button onPress={() => void refresh()}>Retry</Button></>
        : <Text>No pharmacy calendar is available. An active membership or confirmed booked shift gives access to its permitted days.</Text>}
  </View>;
}
