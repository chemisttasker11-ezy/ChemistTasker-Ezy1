import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Text } from 'react-native-paper';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { readSavedContacts, removeContact, saveContact, type SavedContact, type SavedContactsRead } from '@/features/share/savedContacts';
import { safeShareCodeLabel } from '@/features/share/shareCode';
import { colors, radius, space } from '@/constants/tokens';

export default function SavedQrContacts() {
  const router = useRouter();
  const { user, isLoading, identityGeneration } = useAuth();
  const session = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const id = user?.id;
  if (isLoading || id == null || identityGeneration !== session) {
    return <SafeAreaView style={styles.page} edges={['top','left','right','bottom']}>
      <View style={styles.content}>
        <Button icon="arrow-left" onPress={() => router.back()}>Back</Button>
        <Text variant="headlineMedium" style={styles.title}>Saved QR contacts</Text>
        <Text accessibilityLiveRegion="polite" style={styles.muted}>
          {isLoading || id != null ? 'Checking access to saved contacts…' : 'Sign in to see your saved QR contacts.'}
        </Text>
      </View>
    </SafeAreaView>;
  }
  return <ScopedSavedContacts key={`${id}:${session}`} id={id} session={session} />;
}

function ScopedSavedContacts({id,session}:{id:number;session:number}) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<SavedContactsRead|null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [working, setWorking] = useState<'sync'|'remove'|null>(null);
  const operation = useRef(false);
  const deviceReady = useRef(false);
  const generation = useRef(0);
  const activeRead = useRef<number|null>(null);
  const initialized = useRef(false);
  const heading = useRef<ComponentRef<typeof View>>(null);
  const focusAfterRead = useRef<Element|null>(null);
  const contacts = snapshot?.contacts ?? [];

  const reload = useCallback(async (explicit=false) => {
    if (session !== getSessionGeneration() || activeRead.current !== null || (explicit && operation.current)) return;
    const ticket = ++generation.current;
    const current=()=>ticket===generation.current&&session===getSessionGeneration();
    const initialize = !explicit && !initialized.current;
    initialized.current = true;
    activeRead.current = ticket;
    setLoading(true);
    const focusSource = explicit && Platform.OS==='web' && typeof document!=='undefined' &&
      document.activeElement?.matches('[data-testid="saved-contacts-retry"]:focus-visible') ? document.activeElement : null;
    try {
      const result = await readSavedContacts(id,{initialize});
      if (!current()) return;
      deviceReady.current=result.deviceAvailable;
      if (focusSource?.isConnected && document.activeElement===focusSource &&
        result.accountAvailable && result.deviceAvailable) focusAfterRead.current=focusSource;
      setSnapshot(result);
    } catch {
      if (current()) {
        deviceReady.current=false;
        setSnapshot(previous=>({
          contacts:previous?.contacts??[], accountAvailable:false, deviceAvailable:false,
          legacyInvitePending:previous?.legacyInvitePending??false,
        }));
      }
    } finally {
      if (activeRead.current===ticket) activeRead.current=null;
      if (current()) setLoading(false);
    }
  }, [id,session]);
  useFocusEffect(useCallback(() => {
    void reload();
    return () => { generation.current++; activeRead.current=null; focusAfterRead.current=null; };
  }, [reload]));
  useEffect(()=>{
    const source=focusAfterRead.current;
    if(loading||!source)return;
    focusAfterRead.current=null;
    if(!source.isConnected&&session===getSessionGeneration()&&document.activeElement===document.body)heading.current?.focus();
  },[loading,session]);

  const open = async (contact: SavedContact) => {
    if (session!==getSessionGeneration() || activeRead.current!==null) return;
    const ticket=generation.current;
    if (contact.kind === 'pharmacy-invitation') {
      router.push({ pathname: '/membership/apply/[token]', params: { token: contact.token } } as any);
      return;
    }
    try { await Linking.openURL(contact.url); }
    catch { if(ticket===generation.current&&session===getSessionGeneration())setError('Could not open this contact.'); }
  };
  const runMutation = async (kind:'remove'|'sync', work:(current:()=>boolean)=>Promise<void>, failed:string) => {
    if (session!==getSessionGeneration() || !deviceReady.current || operation.current || activeRead.current!==null) return;
    const ticket=++generation.current;
    const current=()=>ticket===generation.current&&session===getSessionGeneration();
    operation.current=true;
    setWorking(kind);setError('');
    try { await work(current); }
    catch { if (current()) setError(failed); }
    finally {
      operation.current=false;
      if(session===getSessionGeneration())setWorking(null);
    }
  };
  const remove = (url:string) => runMutation('remove', async current => {
    const rows=await removeContact(id,url);
    if(current())setSnapshot(previous=>previous ? {...previous,contacts:rows} : previous);
  },'Could not remove this saved contact.');
  const syncDrafts = () => runMutation('sync',async current => {
    for(const contact of contacts){
      if(!current())return;
      if(contact.kind==='pharmacy-invitation'||contact.synced)continue;
      await saveContact(id,contact);
    }
    if(!current())return;
    const result=await readSavedContacts(id);
    if(!current())return;
    deviceReady.current=result.deviceAvailable;
    setSnapshot(result);
    if(result.contacts.some(row=>row.kind!=='pharmacy-invitation'&&!row.synced)){
      setError('Some saved contacts remain local. Check your connection and retry.');
    }
  },'Some contacts could not sync. Your local drafts remain available.');

  const incomplete = snapshot && (!snapshot.accountAvailable || !snapshot.deviceAvailable);
  const disabled = loading || working !== null;
  const mutationsDisabled = disabled || snapshot?.deviceAvailable !== true;
  const title = snapshot?.accountAvailable === false
    ? snapshot.deviceAvailable ? 'Couldn’t check your account contacts' : 'Couldn’t load all saved contacts'
    : 'Couldn’t read contacts from this device';
  const detail = snapshot?.accountAvailable === false
    ? snapshot.deviceAvailable
      ? contacts.length ? 'Showing contacts saved on this device. Account changes couldn’t be checked.' : 'We couldn’t check whether your account has saved contacts.'
      : 'Some contacts may be missing. Retry before removing or syncing.'
    : 'Contacts saved only on this device may be missing. Retry before removing or syncing.';
  return <SafeAreaView style={styles.page} edges={['top','left','right','bottom']}>
    <ScrollView contentContainerStyle={styles.content}>
      <Button icon="arrow-left" onPress={() => router.back()}>Back</Button>
      <View ref={heading} accessibilityRole="header" tabIndex={Platform.OS==='web'?-1:undefined}>
        <Text variant="headlineMedium" style={styles.title}>Saved QR contacts</Text>
      </View>
      <Text style={styles.muted}>Public worker and organisation contacts sync to your account when online. Pharmacy invitation codes stay securely on this device. Saving never creates staff or favourite status.</Text>
      {incomplete ? <Card mode="outlined" style={styles.card}><Card.Content style={styles.group}>
        <Text variant="titleMedium" style={styles.title}>{title}</Text>
        <Text accessibilityLiveRegion="polite" style={styles.muted}>{loading?'Checking saved contacts…':detail}</Text>
        <Button mode="outlined" testID="saved-contacts-retry" disabled={working!==null}
          accessibilityState={{busy:loading}} onPress={() => void reload(true)}>Retry saved contacts</Button>
      </Card.Content></Card> : loading ? <Text accessibilityLiveRegion="polite" style={styles.muted}>Checking saved contacts…</Text> : null}
      {!loading && snapshot?.legacyInvitePending ? <Text style={styles.muted}>An older invitation can’t be shown here. Open the original invitation or scan it again.</Text> : null}
      {contacts.map(contact => <Card key={contact.url} mode="outlined" style={styles.card}><Card.Content style={styles.group}>
        <Text variant="titleMedium">{safeShareCodeLabel(contact)}</Text>
        <Text selectable style={styles.muted}>{contact.url}</Text>
        <Text style={styles.muted}>{contact.kind==='pharmacy-invitation'?'Private invitation · this device only':
          contact.synced ? loading ? 'Last loaded contact' : snapshot?.accountAvailable ? 'Synced to your account' : 'Saved on this device · account status not checked'
          : 'Local draft · not synced'}</Text>
        <View style={styles.actions}>
          <Button mode="contained" disabled={disabled} onPress={() => void open(contact)}>Open</Button>
          <Button mode="outlined" disabled={mutationsDisabled} onPress={() => void remove(contact.url)}>Remove</Button>
        </View>
      </Card.Content></Card>)}
      {!loading&&!incomplete&&snapshot&&!snapshot.legacyInvitePending&&!contacts.length ? <Text style={styles.muted}>No saved QR contacts yet.</Text> : null}
      {contacts.some(contact => contact.kind !== 'pharmacy-invitation' && !contact.synced) ?
        <Button mode="contained" onPress={() => void syncDrafts()} disabled={mutationsDisabled} loading={working==='sync'}>Sync local drafts to my account</Button> : null}
      <Button mode="outlined" onPress={() => router.push('/share/scan' as any)}>Scan another code</Button>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.pageBg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space['3xl'] },
  card: { backgroundColor: colors.surfaceBg, borderColor: colors.border, borderRadius: radius.card },
  group: { gap: space.sm },
  title: { color: colors.textPrimary, fontWeight: '700' },
  muted: { color: colors.textSecondary, lineHeight: 21 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  error: { color: colors.status.red.fg },
});
