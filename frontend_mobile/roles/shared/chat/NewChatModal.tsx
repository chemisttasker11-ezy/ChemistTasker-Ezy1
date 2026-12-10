import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, FlatList, TouchableOpacity } from 'react-native';
import { Modal, Portal, Text, TextInput, Button, Avatar, useTheme, HelperText } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import type { UserLite } from './types';
import { searchParticipants, startDirectChat } from './hooks';
import { getSessionGeneration } from '@/utils/authSession';
import { colors } from '@/constants/tokens';

type Props = {
  visible: boolean;
  onDismiss: () => void;
  onCreated: (roomId: number, displayName?: string) => void;
};

export default function NewChatModal({ visible, onDismiss, onCreated }: Props) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UserLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resultQuery, setResultQuery] = useState('');
  const alive = useRef(true);
  const submitting = useRef(false);
  const sessionGeneration = useRef(getSessionGeneration()).current;
  const current = () => alive.current && sessionGeneration === getSessionGeneration();
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const valid = () => !cancelled && alive.current && sessionGeneration === getSessionGeneration();
    const run = async () => {
      if (!valid()) return;
      const q = query.trim();
      if (q.length < 2) {
        setResults([]);
        setResultQuery(q);
        setLoading(false);
        setError(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const people = await searchParticipants(q);
        if (valid()) { setResults(people); setResultQuery(q); }
      } catch (err: any) {
        if (valid()) { setResults([]); setResultQuery(q); setError(err?.message || 'Search failed'); }
      } finally {
        if (valid()) setLoading(false);
      }
    };
    const handle = setTimeout(run, 250);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, sessionGeneration]);

  const displayName = (u: UserLite) => {
    const first = (u as any).first_name || (u as any).firstName || '';
    const last = (u as any).last_name || (u as any).lastName || '';
    const full = `${first} ${last}`.trim();
    return full || 'Chat participant';
  };

  const startChat = async (user: UserLite) => {
    if (!user?.id || !current() || submitting.current || resultQuery !== query.trim()) return;
    submitting.current = true;
    setSubmittingId(user.id);
    setError(null);
    try {
      const res: any = await startDirectChat({ userId: user.id });
      if (!current()) return;
      const roomId = res?.id ?? res?.room?.id ?? res?.room_id;
      if (roomId) {
        onCreated(roomId, displayName(user));
        onDismiss();
      } else {
        setError('Chat created but no room id returned');
      }
    } catch (err: any) {
      if (current()) setError(err?.message || 'Failed to start chat');
    } finally {
      submitting.current = false;
      if (current()) setSubmittingId(null);
    }
  };

  return (
    <Portal>
      <Modal visible={visible} onDismiss={onDismiss} contentContainerStyle={styles.modal}>
        <Text variant="titleMedium" style={styles.title}>
          New Chat
        </Text>
        <TextInput
          mode="outlined"
          label="Search eligible people by name"
          value={query}
          onChangeText={value => { setQuery(value); setError(null); }}
          editable={submittingId == null}
          maxLength={100}
          style={styles.input}
          autoCapitalize="none"
        />
        {error ? <HelperText type="error">{error}</HelperText> : null}
        {loading || (query.trim().length >= 2 && resultQuery !== query.trim()) ? (
          <View style={styles.loading}>
            <ActivityIndicator />
          </View>
        ) : (
          <FlatList
            data={results}
            keyExtractor={item => String(item.id)}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.row}
                onPress={() => startChat(item)}
                disabled={submittingId != null}
              >
                <Avatar.Text
                  size={40}
                  label={displayName(item).slice(0, 2).toUpperCase()}
                  style={{ backgroundColor: theme.colors.primary, opacity: 0.85 }}
                />
                <View style={styles.rowContent}>
                  <Text variant="bodyMedium" numberOfLines={1}>
                    {displayName(item)}
                  </Text>
                  <Text variant="labelSmall" style={styles.sub}>Eligible contact</Text>
                </View>
                {submittingId === item.id ? <ActivityIndicator /> : <Button compact>Chat</Button>}
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              query.length >= 2 ? (
                <Text style={styles.empty}>No eligible contacts found</Text>
              ) : (
                <Text style={styles.empty}>Type at least 2 characters to search</Text>
              )
            }
          />
        )}
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  modal: {
    margin: 16,
    padding: 16,
    borderRadius: 12,
    backgroundColor: colors.surfaceBg,
    maxHeight: '80%',
  },
  title: {
    marginBottom: 8,
    fontWeight: '600',
  },
  input: {
    marginBottom: 8,
  },
  loading: {
    paddingVertical: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
  },
  rowContent: {
    flex: 1,
  },
  sub: {
    color: colors.textSubtle,
  },
  empty: {
    textAlign: 'center',
    paddingVertical: 12,
    color: colors.textSubtle,
  },
});
