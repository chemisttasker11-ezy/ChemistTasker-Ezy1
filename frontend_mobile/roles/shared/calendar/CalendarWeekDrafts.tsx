import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Card, Checkbox, Chip, Dialog, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { addDays, format } from 'date-fns';
import {
  ApiError,
  copyLastCalendarWeek,
  createCalendarDraft,
  createCalendarTaskStarter,
  deleteCalendarDraft,
  deleteCalendarTaskStarter,
  getCalendarDrafts,
  getCalendarTaskStarters,
  getCalendarWeekSummary,
  previewCalendarDraftCopy,
  publishCalendarDrafts,
  updateCalendarDraft,
  type CalendarDraft,
  type CalendarDraftFields,
  type CalendarTaskStarter,
  type CalendarWeekSummary,
} from '@chemisttasker/shared-core';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { colors } from '@/constants/tokens';
import { withCalendarRequestBudget } from './calendarModel';

type Member = { id: number; label: string };
type Props = {
  pharmacy: number;
  pharmacyName: string;
  week: string;
  date: string;
  members: Member[];
  directoryReady: boolean;
  retryDirectory: () => void;
  isCurrent: () => boolean;
  onPublish: () => void;
  onDenied: () => void;
  activity?: number;
};
type Editor = { source?: CalendarDraft; fields: CalendarDraftFields; removing?: boolean };

const initialFields = (date: string): CalendarDraftFields => ({ date, title: '', body: '', assignee_ids: [] });

export default function CalendarWeekDrafts({ pharmacy, pharmacyName, week, date, members, directoryReady, retryDirectory, isCurrent, onPublish, onDenied, activity = 0 }: Props) {
  const [drafts, setDrafts] = useState<CalendarDraft[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [review, setReview] = useState<CalendarDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyPreview, setCopyPreview] = useState<Awaited<ReturnType<typeof previewCalendarDraftCopy>> | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [starters, setStarters] = useState<CalendarTaskStarter[] | null>(null);
  const [startersFailed, setStartersFailed] = useState(false);
  const [startersOpen, setStartersOpen] = useState(false);
  const [newStarter, setNewStarter] = useState<{ title: string; body: string } | null>(null);
  const [summary, setSummary] = useState<CalendarWeekSummary | null>(null);
  const alive = useRef(false);
  const canAct = () => alive.current && isCurrent();
  const latest = useRef({ isCurrent, onDenied });
  latest.current = { isCurrent, onDenied };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setDrafts(null);
    getCalendarDrafts(pharmacy, week, controller.signal).then((result) => {
      if (controller.signal.aborted || !latest.current.isCurrent()) return;
      setDrafts(result.items);
      setHasMore(result.has_more);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || !latest.current.isCurrent()) return;
      setFailed(true);
      if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
    });
    return () => controller.abort();
  }, [pharmacy, week, refresh]);

  useEffect(() => {
    if (!copyOpen) return;
    const controller = new AbortController();
    setCopyPreview(null);
    setCopyFailed(false);
    previewCalendarDraftCopy(pharmacy, week, controller.signal).then((result) => {
      if (controller.signal.aborted || !latest.current.isCurrent()) return;
      if (!Number.isInteger(result?.source_count)) setCopyFailed(true);
      else setCopyPreview(result);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || !latest.current.isCurrent()) return;
      setCopyFailed(true);
      if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
    });
    return () => controller.abort();
  }, [copyOpen, pharmacy, week]);

  useEffect(() => {
    const controller = new AbortController();
    getCalendarWeekSummary(pharmacy, week, controller.signal).then((result) => {
      if (!controller.signal.aborted && latest.current.isCurrent()) setSummary(result);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || !latest.current.isCurrent()) return;
      setSummary(null);
      if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
    });
    return () => controller.abort();
  }, [pharmacy, week, refresh, activity]);

  useEffect(() => {
    const controller = new AbortController();
    setStartersFailed(false);
    getCalendarTaskStarters(pharmacy, controller.signal).then((result) => {
      if (!controller.signal.aborted && latest.current.isCurrent()) setStarters(result.items);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted || !latest.current.isCurrent()) return;
      setStartersFailed(true);
      if (cause instanceof ApiError && cause.status === 403) latest.current.onDenied();
    });
    return () => controller.abort();
  }, [pharmacy, refresh]);

  const ready = drafts?.filter((row) => !row.blocker) ?? [];
  const assigneeList = (ids: number[]) =>
    ids.map((id) => members.find((member) => member.id === id)?.label ?? 'Unavailable staff member').join(', ');
  const dayLabel = (day: string) => format(new Date(`${day}T12:00:00`), 'EEE d MMM');
  const update = (value: Partial<CalendarDraftFields>) =>
    setEditor((previous) => (previous ? { ...previous, fields: { ...previous.fields, ...value } } : null));
  const toggleAssignee = (id: number) =>
    setEditor((previous) => {
      if (!previous) return previous;
      const current = new Set(previous.fields.assignee_ids);
      if (current.has(id)) current.delete(id); else current.add(id);
      return { ...previous, fields: { ...previous.fields, assignee_ids: [...current] } };
    });
  const openDraft = (source?: CalendarDraft) => {
    setError('');
    setEditor({ source, fields: source ? { date: source.date, title: source.title, body: source.body, assignee_ids: source.assignee_ids } : initialFields(date) });
  };
  const beginReview = () => { setError(''); setReview(drafts ?? []); };

  async function run<T>(operation: () => Promise<T>, done: string | ((result: T) => string), after?: () => void) {
    if (busy || !canAct()) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await operation();
      if (!canAct()) return;
      setEditor(null);
      setReview(null);
      setNotice(typeof done === 'function' ? done(result) : done);
      setRefresh((value) => value + 1);
      after?.();
    } catch (cause) {
      if (!canAct()) return;
      if (cause instanceof ApiError && cause.status === 403) { onDenied(); return; }
      setError(cause instanceof ApiError && cause.status === 400
        ? 'A draft or assignment changed. Check the selection or reload the latest drafts before trying again.'
        : 'The change was not confirmed. Reload to check the latest drafts before retrying.');
    } finally {
      if (canAct()) setBusy(false);
    }
  }

  const chosen = review?.filter((row) => !row.blocker) ?? [];
  const namesVerified = directoryReady && chosen.every((row) => row.assignee_ids.every((id) => members.some((member) => member.id === id)));

  return (
    <Card style={{ marginBottom: 12 }}>
      <Card.Content>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text variant="titleMedium" accessibilityRole="header">Private work drafts</Text>
            <Text variant="bodySmall">Drafts are visible only to managers with access to this pharmacy.</Text>
            {summary && (
              <Text variant="bodySmall" accessibilityLabel="Weekly work summary" style={{ opacity: 0.75 }}>
                This week: {summary.notes} {summary.notes === 1 ? 'note' : 'notes'} · {summary.notes_completed} completed · {summary.notes_signed_off} signed off · {summary.drafts_open} {summary.drafts_open === 1 ? 'draft' : 'drafts'} open{summary.drafts_unassigned ? ` (${summary.drafts_unassigned} needs assignment)` : ''}
              </Text>
            )}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Button mode="outlined" icon="book-open-variant" onPress={() => { setError(''); setStartersOpen(true); }} disabled={busy}>Starters</Button>
            <Button mode="outlined" icon="content-copy" onPress={() => { setError(''); setCopyOpen(true); }} disabled={busy}>Copy last week</Button>
            <Button mode="outlined" icon="plus" onPress={() => openDraft()} disabled={busy}>Add draft</Button>
          </View>
        </View>
        {Boolean(notice) && <HelperText type="info" visible>{notice}</HelperText>}
        {failed ? (
          <View style={{ marginTop: 8 }}>
            <HelperText type="error" visible>Drafts could not be loaded.</HelperText>
            <Button mode="text" onPress={() => setRefresh((value) => value + 1)}>Retry drafts</Button>
          </View>
        ) : drafts === null ? (
          <ActivityIndicator style={{ marginVertical: 12 }} />
        ) : drafts.length === 0 ? (
          <Text variant="bodySmall" style={{ marginTop: 8, opacity: 0.7 }}>No private drafts for this week.</Text>
        ) : null}
        {hasMore && <HelperText type="info" visible>Showing the first 100 drafts. Refresh the list after publishing or removing some to see the rest.</HelperText>}
        {drafts?.map((row) => (
          <View key={row.id} style={{ marginTop: 8, borderLeftWidth: 3, borderLeftColor: row.blocker ? colors.status.amber.solid : colors.accent, paddingLeft: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Text style={{ fontWeight: '600' }}>{dayLabel(row.date)} · {row.title}</Text>
                <Text variant="bodySmall">{row.blocker || (directoryReady ? assigneeList(row.assignee_ids) : 'Staff details unavailable')}</Text>
              </View>
              <Chip compact>{row.blocker ? 'Needs assignment' : 'Draft'}</Chip>
              <Button mode="text" compact accessibilityLabel={`Edit draft ${row.title}`} onPress={() => openDraft(row)}>Edit</Button>
            </View>
          </View>
        ))}
        {Boolean(drafts?.length) && (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <Text variant="bodySmall">{ready.length} ready · {(drafts?.length ?? 0) - ready.length} held</Text>
            <Button mode="contained" onPress={beginReview} disabled={busy}>Review &amp; publish</Button>
          </View>
        )}
      </Card.Content>

      <Portal>
        <Dialog visible={copyOpen} onDismiss={() => !busy && setCopyOpen(false)}>
          <Dialog.Title>Copy last week to draft?</Dialog.Title>
          <Dialog.ScrollArea>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 8 }}>
              <Text style={{ fontWeight: '600' }}>{pharmacyName} · Week of {dayLabel(week)}</Text>
              <Text variant="bodySmall" style={{ marginTop: 4 }}>Source: week of {format(addDays(new Date(`${week}T12:00:00`), -7), 'EEE d MMM')}.</Text>
              <Text variant="bodySmall" style={{ marginTop: 4 }}>Copies only one-off work notes, without assignees or completions. Events and repeating work are not copied. Nothing is published.</Text>
              {copyFailed ? (
                <HelperText type="error" visible>Could not check the previous week. Close this and try again.</HelperText>
              ) : !copyPreview ? (
                <ActivityIndicator style={{ marginVertical: 12 }} accessibilityLabel="Checking last week" />
              ) : copyPreview.source_count > copyPreview.limit ? (
                <HelperText type="info" visible>Too many notes to copy in one action. Add drafts individually.</HelperText>
              ) : (
                <Text style={{ marginTop: 6 }}>{copyPreview.source_count} one-off work {copyPreview.source_count === 1 ? 'note' : 'notes'} found. Anything already copied to this week will be skipped.</Text>
              )}
              {Boolean(error) && <HelperText type="error" visible>{error}</HelperText>}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setCopyOpen(false)} disabled={busy}>Cancel</Button>
            <Button mode="contained" disabled={busy || !copyPreview?.source_count || copyPreview.source_count > copyPreview.limit} onPress={() => {
              void run(() => withCalendarRequestBudget(() => copyLastCalendarWeek(pharmacy, week)), (result) =>
                `${result.created_count} copied to draft. ${result.already_copied_count} already copied.`, () => setCopyOpen(false));
            }}>Copy to draft</Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={startersOpen} onDismiss={() => !busy && setStartersOpen(false)}>
          <Dialog.Title>Work starters</Dialog.Title>
          <Dialog.ScrollArea>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 8 }}>
              <Text variant="bodySmall">Reusable starting points for {pharmacyName} drafts. Starters are private to managers and never publish anything.</Text>
              {Boolean(error) && <HelperText type="error" visible>{error}</HelperText>}
              {newStarter ? (
                <View style={{ gap: 10, marginTop: 8 }}>
                  <TextInput label="Starter name" mode="outlined" value={newStarter.title} disabled={busy} maxLength={255}
                    onChangeText={(text) => setNewStarter({ ...newStarter, title: text })} />
                  <TextInput label="Instructions (optional)" mode="outlined" multiline value={newStarter.body} disabled={busy} maxLength={4000}
                    onChangeText={(text) => setNewStarter({ ...newStarter, body: text })} />
                  <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
                    <Button onPress={() => setNewStarter(null)} disabled={busy}>Cancel</Button>
                    <Button mode="contained" disabled={busy || !newStarter.title.trim()} onPress={() => {
                      const fields = { title: newStarter.title.trim(), body: newStarter.body };
                      void run(() => withCalendarRequestBudget(() => createCalendarTaskStarter(pharmacy, fields)), 'Starter saved.', () => setNewStarter(null));
                    }}>Save starter</Button>
                  </View>
                </View>
              ) : (
                <View style={{ marginTop: 8, gap: 8 }}>
                  {starters === null && !startersFailed && <ActivityIndicator style={{ marginVertical: 12 }} accessibilityLabel="Loading starters" />}
                  {startersFailed && (
                    <View>
                      <HelperText type="error" visible>Starters could not be loaded.</HelperText>
                      <Button mode="text" onPress={() => setRefresh((value) => value + 1)}>Retry starters</Button>
                    </View>
                  )}
                  {starters?.length === 0 && <Text variant="bodySmall" style={{ opacity: 0.7 }}>No starters yet. Save one to speed up weekly planning.</Text>}
                  {starters?.map((row) => (
                    <View key={row.id} style={{ borderWidth: 1, borderColor: colors.inputBorder, borderRadius: 8, padding: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontWeight: '600' }}>{row.title}</Text>
                        {Boolean(row.body) && <Text variant="bodySmall">{row.body}</Text>}
                      </View>
                      <Button textColor={colors.dangerText} compact accessibilityLabel={`Delete starter ${row.title}`} disabled={busy}
                        onPress={() => void run(() => withCalendarRequestBudget(() => deleteCalendarTaskStarter(pharmacy, row.id)), 'Starter removed.')}>Delete</Button>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setStartersOpen(false)} disabled={busy}>Close</Button>
            {!newStarter && <Button mode="outlined" icon="plus" disabled={busy} onPress={() => { setError(''); setNewStarter({ title: '', body: '' }); }}>New starter</Button>}
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={Boolean(editor)} onDismiss={() => !busy && setEditor(null)}>
          <Dialog.Title>{editor?.removing ? 'Remove draft?' : editor?.source ? 'Edit private draft' : 'Add private draft'}</Dialog.Title>
          <Dialog.ScrollArea>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 8 }}>
              {Boolean(error) && <HelperText type="error" visible>{error}</HelperText>}
              {editor?.removing ? (
                <Text>{editor.fields.title} will not be added to Calendar.</Text>
              ) : editor && (
                <View style={{ gap: 10 }}>
                  {startersFailed && (
                    <View>
                      <HelperText type="info" visible>Saved starters could not be loaded.</HelperText>
                      <Button mode="text" compact onPress={() => setRefresh((value) => value + 1)}>Retry starters</Button>
                    </View>
                  )}
                  {Boolean(starters?.length) && (
                    <View>
                      <Text variant="bodySmall" style={{ marginBottom: 4 }}>Start from a starter (optional)</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {starters!.map((row) => (
                          <Chip key={row.id} compact mode="outlined" disabled={busy} onPress={() => update({ title: row.title, body: row.body })}>{row.title}</Chip>
                        ))}
                      </View>
                    </View>
                  )}
                  <TextInput label="Title" mode="outlined" value={editor.fields.title} onChangeText={(text) => update({ title: text })} disabled={busy} maxLength={255} />
                  <TextInput label="Date (YYYY-MM-DD)" mode="outlined" value={editor.fields.date} onChangeText={(text) => update({ date: text })} disabled={busy} autoCapitalize="none" keyboardType="numbers-and-punctuation" />
                  <TextInput label="Instructions (optional)" mode="outlined" multiline value={editor.fields.body} onChangeText={(text) => update({ body: text })} disabled={busy} maxLength={4000} />
                  {!directoryReady && (
                    <View>
                      <HelperText type="info" visible>Staff list unavailable. You can still save an unassigned draft.</HelperText>
                      <Button mode="text" compact onPress={retryDirectory}>Retry staff list</Button>
                    </View>
                  )}
                  {directoryReady && (
                    <View>
                      <Text variant="bodySmall" style={{ marginBottom: 4 }}>Assignees (optional in draft)</Text>
                      {members.map((member) => (
                        <View key={member.id} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40 }}>
                          <Checkbox
                            status={editor.fields.assignee_ids.includes(member.id) ? 'checked' : 'unchecked'}
                            disabled={busy}
                            onPress={() => toggleAssignee(member.id)}
                          />
                          <Text>{member.label}</Text>
                        </View>
                      ))}
                      {editor.fields.assignee_ids.filter((id) => !members.some((member) => member.id === id)).length > 0 && (
                        <HelperText type="info" visible>This draft includes staff who are no longer in the list.</HelperText>
                      )}
                    </View>
                  )}
                </View>
              )}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setEditor(null)} disabled={busy}>Cancel</Button>
            {Boolean(error) && <Button disabled={busy} onPress={() => { setEditor(null); setRefresh((value) => value + 1); }}>Reload drafts</Button>}
            {editor?.source && !editor.removing && (
              <Button textColor={colors.dangerText} disabled={busy} onPress={() => setEditor({ ...editor, removing: true })}>Remove</Button>
            )}
            {editor?.source && editor.removing ? (
              <Button mode="contained" buttonColor={colors.status.red.solid} textColor={colors.surfaceBg} disabled={busy} onPress={() => {
                const source = editor.source!;
                void run(() => withCalendarRequestBudget(() => deleteCalendarDraft(pharmacy, source.id, source.revision)), 'Draft removed.');
              }}>Remove draft</Button>
            ) : editor && (
              <Button mode="contained" disabled={busy || !editor.fields.title.trim() || !editor.fields.date || (!directoryReady && editor.fields.assignee_ids.length > 0)} onPress={() => {
                const { fields, source } = editor;
                void run(() => withCalendarRequestBudget(() => source ? updateCalendarDraft(pharmacy, source.id, { ...fields, revision: source.revision }) : createCalendarDraft(pharmacy, fields)), 'Draft saved privately.');
              }}>Save draft</Button>
            )}
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={review !== null} onDismiss={() => !busy && setReview(null)}>
          <Dialog.Title>Review &amp; publish</Dialog.Title>
          <Dialog.ScrollArea>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 8 }}>
              <Text style={{ fontWeight: '600' }}>{pharmacyName} · Week of {dayLabel(week)}</Text>
              <Text variant="bodySmall" style={{ marginTop: 4 }}>{chosen.length} ready to publish. {(review?.length ?? 0) - chosen.length} will stay in draft.</Text>
              {!namesVerified && (
                <View style={{ marginTop: 6 }}>
                  <HelperText type="error" visible>Make sure every assignee is shown in the current staff list before publishing.</HelperText>
                  <Button mode="text" compact onPress={retryDirectory}>Retry staff list</Button>
                </View>
              )}
              {Boolean(error) && <HelperText type="error" visible>{error}</HelperText>}
              {review?.map((row) => (
                <View key={row.id} style={{ marginTop: 8, borderWidth: 1, borderColor: colors.inputBorder, borderRadius: 8, padding: 10 }}>
                  <Text style={{ fontWeight: '600' }}>{dayLabel(row.date)} · {row.title}</Text>
                  <Text variant="bodySmall" style={row.blocker ? { color: colors.status.amber.fg } : undefined}>
                    {row.blocker ? `Held: ${row.blocker}` : directoryReady ? assigneeList(row.assignee_ids) : 'Staff list unavailable'}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </Dialog.ScrollArea>
          <Dialog.Actions>
            <Button onPress={() => setReview(null)} disabled={busy}>Back</Button>
            {Boolean(error) && <Button disabled={busy} onPress={() => { setReview(null); setRefresh((value) => value + 1); }}>Reload drafts</Button>}
            <Button mode="contained" disabled={busy || !namesVerified || !chosen.length || Boolean(error)} onPress={() => {
              void run(
                () => withCalendarRequestBudget(() => publishCalendarDrafts(pharmacy, week, chosen.map(({ id, revision }) => ({ id, revision })))),
                `${chosen.length} ${chosen.length === 1 ? 'work note published' : 'work notes published'} to Calendar.`,
                onPublish,
              );
            }}>Publish {chosen.length} {chosen.length === 1 ? 'work note' : 'work notes'}</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </Card>
  );
}
