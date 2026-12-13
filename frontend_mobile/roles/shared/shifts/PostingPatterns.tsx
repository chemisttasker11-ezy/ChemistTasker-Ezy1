import React, { useEffect, useRef, useState } from 'react';
import { FlatList, View } from 'react-native';
import { Button, HelperText, Portal, Text, TextInput, useTheme } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { captureNamedPostingPattern, shiftPostingPatterns, type PostingPatternSettings, type PostingPatternSummary, type ShiftPostingDraft } from '@chemisttasker/shared-core';
import { space } from '@/constants/tokens';
import { getSessionGeneration } from '@/utils/authSession';

type Mode = { kind: 'list' } | { kind: 'save' } | { kind: 'apply' | 'rename' | 'remove'; row: PostingPatternSummary };
type Props = {
    pharmacyId: number;
    pharmacyName: string;
    canSave: boolean;
    disabled: boolean;
    draft: () => ShiftPostingDraft;
    automatic: PostingPatternSettings['automaticEscalation'];
    onApply: (row: PostingPatternSummary, current: () => boolean) => Promise<string | null>;
};

export default function PostingPatterns(props: Props) {
    const { pharmacyId, pharmacyName, canSave, disabled } = props;
    const [mode, setMode] = useState<Mode | null>(null);
    const [rows, setRows] = useState<PostingPatternSummary[]>([]);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [readFailed, setReadFailed] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const live = useRef(props); live.current = props;
    const mounted = useRef(false), running = useRef(false);
    const { colors } = useTheme();
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const dismiss = () => { if (!running.current) { setMode(null); setError(''); } };
    const run = async (operation: (current: () => boolean) => Promise<void>, kind: 'read' | 'write' | 'apply') => {
        if (running.current || live.current.disabled) return;
        const session = getSessionGeneration();
        const current = () => mounted.current && getSessionGeneration() === session
            && live.current.pharmacyId === pharmacyId;
        running.current = true; setBusy(true); setError(''); setNotice('');
        try { await operation(current); }
        catch (cause) {
            if (!current()) return;
            const { status, payload } = cause as { status?: number; payload?: { code?: string } };
            if (kind === 'write' && payload?.code === 'PATTERN_NAME_TAKEN') {
                setError('You already have a pattern with this name at this pharmacy.');
            } else if (kind === 'write' && status === 400) {
                setError('Check the pattern name, pay and audience before saving.');
            } else if (kind === 'apply' && ![401, 403, 404].includes(status ?? 0)) {
                setError('Could not open this pattern. Your current form was kept.');
            } else {
                setRows([]); setMode({ kind: 'list' }); setReadFailed(true);
                if (kind === 'write' && ![401, 403, 404, 409].includes(status ?? 0)) {
                    setUncertain(true); setError('Could not confirm the change. Reload the list to check.');
                } else {
                    setError(kind === 'read' ? 'Could not load shift patterns. Try again.'
                        : 'This pattern changed or is no longer available. Reload the list.');
                }
            }
        } finally {
            running.current = false;
            if (current()) setBusy(false);
        }
    };
    const browse = () => {
        if (running.current || disabled) return;
        setRows([]); setReadFailed(false); setMode({ kind: 'list' });
        void run(async current => {
            const result = await shiftPostingPatterns.list(pharmacyId);
            if (current()) { setRows(result); setUncertain(false); }
        }, 'read');
    };
    const write = (action: Exclude<Mode, { kind: 'list' }>) => {
        if (action.kind === 'apply') {
            void run(async current => {
                const problem = await live.current.onApply(action.row, current);
                if (!current()) return;
                if (problem) setError(problem);
                else setMode(null);
            }, 'apply');
            return;
        }
        if (uncertain) return;
        const trimmed = name.trim();
        if ((action.kind === 'save' || action.kind === 'rename')
            && (!trimmed || Array.from(trimmed).length > 80)) {
            setError('Enter a name of 1 to 80 characters.'); return;
        }
        void run(async current => {
            if (action.kind === 'save') {
                if (!live.current.canSave) return;
                await shiftPostingPatterns.create(pharmacyId, captureNamedPostingPattern(live.current.draft(), trimmed, live.current.automatic));
                if (current()) { setMode(null); setNotice('Shift pattern saved privately.'); }
            } else if (action.kind === 'rename') {
                const updated = await shiftPostingPatterns.rename(pharmacyId, action.row.id, trimmed, action.row.revision);
                if (current()) {
                    setRows(previous => previous.map(row => row.id === updated.id ? updated : row));
                    setMode({ kind: 'list' }); setNotice('Shift pattern renamed.');
                }
            } else {
                await shiftPostingPatterns.remove(pharmacyId, action.row.id, action.row.revision);
                if (current()) {
                    setRows(previous => previous.filter(row => row.id !== action.row.id));
                    setMode({ kind: 'list' }); setNotice('Shift pattern deleted.');
                }
            }
        }, 'write');
    };
    const changeMode = (next: Mode) => {
        if (running.current) return;
        setError(''); setMode(next);
        setName(next.kind === 'rename' ? next.row.name : '');
    };
    const named = mode?.kind === 'save' || mode?.kind === 'rename';
    return <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            <Button onPress={browse} disabled={disabled || busy}>My shift patterns</Button>
            {canSave && <Button disabled={disabled || busy || uncertain} onPress={() => changeMode({ kind: 'save' })}>Save as a shift pattern</Button>}
        </View>
        {!!notice && !mode && <Text accessibilityRole="alert">{notice}</Text>}
        {uncertain && !mode && <Text accessibilityRole="alert">Reload My shift patterns to check the previous change.</Text>}
        <Portal>
            <Dialog visible={mode !== null && !disabled} dismissable={!busy} onDismiss={dismiss}>
                <Dialog.Title>{mode?.kind === 'save' ? 'Save as a shift pattern'
                    : mode?.kind === 'apply' ? 'Start a new draft?' : mode?.kind === 'rename' ? 'Rename shift pattern'
                        : mode?.kind === 'remove' ? 'Delete shift pattern?' : 'My shift patterns'}</Dialog.Title>
                <Dialog.Content>
                    <Text variant="bodyMedium">{pharmacyName}</Text>
                    {busy && <Text accessibilityLiveRegion="polite">{mode?.kind === 'list' ? 'Loading shift patterns…' : 'Working…'}</Text>}
                    {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
                    {!!error && <HelperText type="error" accessibilityLiveRegion="polite">{error}</HelperText>}
                    {named && <TextInput mode="outlined" label="Pattern name" value={name} onChangeText={setName}
                        editable={!busy} returnKeyType="done" onSubmitEditing={() => { if (mode) write(mode); }} />}
                    {mode?.kind === 'save' && <Text>Save job, pay and audience preferences privately. Dates and posting purchases stay out of the pattern.</Text>}
                    {mode?.kind === 'apply' && <Text>Use “{mode.row.name}” in a new draft? This replaces the form on screen, not any saved draft or purchase.</Text>}
                    {mode?.kind === 'remove' && <Text>Delete “{mode.row.name}”? Existing drafts and posts will not change.</Text>}
                    {mode?.kind === 'list' && !busy && !readFailed && !rows.length
                        && <Text>No shift patterns yet. Save one from Review when creating a shift.</Text>}
                </Dialog.Content>
                {mode?.kind === 'list' && rows.length > 0 && <Dialog.ScrollArea style={{ maxHeight: 320 }}>
                    <FlatList data={rows} keyExtractor={row => row.id} keyboardShouldPersistTaps="handled"
                        renderItem={({ item }) => <View style={{ paddingVertical: space.sm }}>
                            <Text variant="titleSmall">{item.name}</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                                <Button accessibilityLabel={`Use ${item.name}`} disabled={busy} onPress={() => changeMode({ kind: 'apply', row: item })}>Use pattern</Button>
                                <Button accessibilityLabel={`Rename ${item.name}`} disabled={busy} onPress={() => changeMode({ kind: 'rename', row: item })}>Rename</Button>
                                <Button accessibilityLabel={`Delete ${item.name}`} textColor={colors.error} disabled={busy} onPress={() => changeMode({ kind: 'remove', row: item })}>Delete</Button>
                            </View>
                        </View>} />
                </Dialog.ScrollArea>}
                <Dialog.Actions>
                    <Button disabled={busy} onPress={mode && ['rename', 'apply', 'remove'].includes(mode.kind)
                        ? () => changeMode({ kind: 'list' }) : dismiss}>{mode?.kind === 'list' ? 'Close' : 'Cancel'}</Button>
                    {mode?.kind === 'list' && readFailed && <Button disabled={busy} onPress={browse}>Reload</Button>}
                    {mode && mode.kind !== 'list' && <Button disabled={disabled || busy}
                        textColor={mode.kind === 'remove' ? colors.error : undefined} onPress={() => write(mode)}>
                        {mode.kind === 'remove' ? 'Delete pattern' : mode.kind === 'apply' ? 'Start new draft' : 'Save pattern'}
                    </Button>}
                </Dialog.Actions>
            </Dialog>
        </Portal>
    </>;
}
