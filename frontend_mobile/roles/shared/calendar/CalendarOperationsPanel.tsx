import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Text } from 'react-native-paper';
import {
  calendarAuditPresentation, calendarDailySections, calendarZonedTime, getCalendarDailyOverview, getCalendarHistory,
  type CalendarDailyOverview, type CalendarHistoryEntry, type CalendarScopeApi,
} from '@chemisttasker/shared-core';
import { getSessionGeneration } from '@/utils/authSession';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';

type Props = { scope: CalendarScopeApi; date: string; onDenied: () => Promise<void> };
export default function CalendarOperationsPanel({ scope, date, onDenied }: Props) {
  const [historyOpen, setHistoryOpen] = useState(false);
  return <View style={{ gap: 16 }}>
    {scope.can_daily_overview && <DailyOverview key={date} scope={scope} date={date} onDenied={onDenied} />}
    {scope.can_manage && <Card><Card.Content><Button onPress={() => setHistoryOpen(open => !open)} accessibilityState={{ expanded: historyOpen }}>{historyOpen ? 'Hide calendar history' : 'Show calendar history'}</Button>
      {historyOpen && <CalendarHistory scope={scope} onDenied={onDenied} />}
    </Card.Content></Card>}
  </View>;
}

function DailyOverview({ scope, date, onDenied }: Props) {
  const [data, setData] = useState<CalendarDailyOverview | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const active = useRef(false), generation = useRef(0);
  const session = useRef(getSessionGeneration()).current;
  const load = useCallback(async () => {
    const request = ++generation.current;
    const current = () => active.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setLoading(true); setError(''); setData(null);
    try {
      const result = await getCalendarDailyOverview(scope.pharmacy_id, date);
      if (!current()) return;
      if (result.pharmacy_id !== scope.pharmacy_id || result.date !== date) throw new Error('Wrong calendar scope.');
      setData(result);
    } catch (failure: any) {
      if (!current()) return;
      setError('The daily overview could not be loaded. Please try again.');
      if (failure?.status === 403) void onDenied();
    } finally { if (current()) setLoading(false); }
  }, [scope.pharmacy_id, date, session, onDenied]);
  useEffect(() => { active.current = true; void load(); return () => { active.current = false; generation.current++; }; }, [load]);
  return <Card><Card.Content style={{ gap: 12 }}>
    <Text variant="titleLarge">Daily overview · {date}</Text>
    <Text>Times shown in {scope.timezone}. Approved leave and cover affect available staffing.</Text>
    {loading && <ActivityIndicator accessibilityLabel="Loading daily overview" />}
    {error ? <><Text accessibilityRole="alert">{error}</Text><Button onPress={() => void load()}>Retry daily overview</Button></> : null}
    {data ? <><Text variant="titleMedium">{data.available_worker_count} available {data.available_worker_count === 1 ? 'worker' : 'workers'}</Text>
      {calendarDailySections(data).map(section => <View key={section.title} style={{ gap: 8 }}><Text variant="titleMedium">{section.title}</Text>
        {section.rows.length === 0 ? <Text>None for this day.</Text> : section.rows.map(row => <View key={row.id} style={{ gap: 4 }}><Text variant="titleSmall">{row.title}</Text><Text>{row.detail}</Text></View>)}
      </View>)}</> : null}
  </Card.Content></Card>;
}

function CalendarHistory({ scope, onDenied }: Omit<Props, 'date'>) {
  const [rows, setRows] = useState<CalendarHistoryEntry[]>([]), [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [expanded, setExpanded] = useState<number[]>([]);
  const active = useRef(false), generation = useRef(0);
  const session = useRef(getSessionGeneration()).current;
  const load = useCallback(async (before?: number) => {
    const request = ++generation.current;
    const current = () => active.current && request === generation.current && session === getSessionGeneration();
    if (!current()) return;
    setLoading(true); setError('');
    try {
      const result = await getCalendarHistory(scope.pharmacy_id, before);
      if (!current()) return;
      if (!Array.isArray(result.results) || (result.next_before != null && (!Number.isSafeInteger(result.next_before) || result.next_before <= 0))) throw new Error('Invalid history page.');
      setRows(previous => before ? [...previous, ...result.results.filter(row => !previous.some(old => old.id === row.id))] : result.results);
      setNext(result.next_before);
    } catch (failure: any) {
      if (!current()) return;
      setError('Calendar history could not be loaded. Please try again.');
      if (failure?.status === 403) { setRows([]); setNext(null); void onDenied(); }
    } finally { if (current()) setLoading(false); }
  }, [scope.pharmacy_id, session, onDenied]);
  useEffect(() => { active.current = true; void load(); return () => { active.current = false; generation.current++; }; }, [load]);
  return <View style={{ gap: 12 }}><Text variant="titleLarge">Calendar history</Text>
    {rows.map(row => { const display = calendarAuditPresentation(row), open = expanded.includes(row.id); return <Card key={row.id}><Card.Content style={{ gap: 8 }}>
      <Text variant="titleMedium">{display.heading}</Text><Text>{display.actor} · {calendarZonedTime(row.created_at, scope.timezone)} · {row.entity_type} {row.entity_id}</Text>
      <Button accessibilityState={{ expanded: open }} onPress={() => setExpanded(ids => open ? ids.filter(id => id !== row.id) : [...ids, row.id])}>{open ? 'Hide recorded values' : 'Recorded values before and after'}</Button>
      {open ? display.values.length ? display.values.map(value => <View key={value.field} style={{ gap: 4 }}><Text variant="titleSmall">{value.field}</Text><Text>Before: {value.before}</Text><Text>After: {value.after}</Text></View>) : <Text>No additional recorded values.</Text> : null}
    </Card.Content></Card>; })}
    {loading && <ActivityIndicator accessibilityLabel="Loading calendar history" />}
    {error ? <><Text accessibilityRole="alert">{error}</Text><Button onPress={() => void load(next ?? undefined)}>Retry history</Button></> : null}
    {!loading && !error && !rows.length ? <Text>No calendar changes have been recorded.</Text> : null}
    {next != null && <Button disabled={loading} onPress={() => void load(next)}>Load older changes</Button>}
  </View>;
}
