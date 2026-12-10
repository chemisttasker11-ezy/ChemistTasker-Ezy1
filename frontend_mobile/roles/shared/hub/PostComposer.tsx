import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { Button, Modal, Portal, Text, TextInput, IconButton, HelperText, Chip, Checkbox } from 'react-native-paper';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import {
  fetchPharmacyGroupMembers,
  fetchOrganizationMembers,
  fetchHubGroupMembers,
  createHubPost,
  updateHubPost,
} from './api';
import type { HubPost, HubPostPayload } from './types';
import { SubmissionNotice, useSubmissionGuard } from './submissionGuard';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { BrandActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { colors, themed } from '@/constants/tokens';

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  const responseDetail = (
    error as { response?: { data?: { detail?: string } } } | null
  )?.response?.data?.detail;
  if (typeof responseDetail === 'string' && responseDetail.trim()) {
    return responseDetail.trim();
  }
  const detail = (error as { detail?: string } | null)?.detail;
  if (typeof detail === 'string' && detail.trim()) {
    return detail.trim();
  }
  return fallback;
};

const STAFF_EMPLOYMENT_TYPES = new Set(['FULL_TIME', 'PART_TIME', 'CASUAL']);
const filterPharmacyStaffMembers = (members: any[]) =>
  members.filter((member) => STAFF_EMPLOYMENT_TYPES.has(member?.employmentType || member?.employment_type || ''));

const isEmailLike = (value?: string | null) => Boolean(value && value.includes('@'));
const getMemberDisplayName = (member: any, fallback = 'Member') => {
  const firstLast = `${member?.firstName ?? member?.first_name ?? ''} ${member?.lastName ?? member?.last_name ?? ''}`.trim();
  const candidates = [
    member?.fullName,
    member?.full_name,
    firstLast,
    member?.invitedName,
    member?.invited_name,
    member?.username,
  ];
  for (const candidate of candidates) {
    const value = typeof candidate === 'string' ? candidate.trim() : '';
    if (value && !isEmailLike(value)) {
      return value;
    }
  }
  const id = member?.membershipId ?? member?.membership_id ?? member?.id;
  return id ? `${fallback} ${id}` : fallback;
};

type Scope =
  | { type: 'pharmacy'; id: number }
  | { type: 'organization'; id: number }
  | { type: 'group'; id: number }
  | { type: 'orgGroup'; id: number }
  | { type: 'platform'; id: string }
  | null;

type Props = {
  visible: boolean;
  onDismiss: () => void;
  scope: Scope;
  onSaved: (post: HubPost, mode: 'create' | 'edit') => void | Promise<void>;
  editing?: HubPost | null;
};

export function PostComposer({ visible, onDismiss, scope, onSaved, editing }: Props) {
  const { user } = useAuth();
  const [body, setBody] = useState(editing?.body || '');
  const [attachments, setAttachments] = useState<DocumentPicker.DocumentPickerAsset[]>([]);
  const [taggedMemberIds, setTaggedMemberIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const submission = useSubmissionGuard();

  useEffect(() => {
    const handle = setTimeout(() => {
      const trimmed = memberSearch.trim();
      setMemberQuery(trimmed.length >= 2 ? trimmed : '');
    }, 300);
    return () => clearTimeout(handle);
  }, [memberSearch]);

  const stableScope = useMemo(() => {
    if (!scope || scope.id == null) return null;
    if (scope.type === 'platform') {
      return { type: 'platform' as const, id: String(scope.id) };
    }
    const idNum = typeof scope.id === 'string' ? Number(scope.id) : scope.id;
    if (!Number.isFinite(idNum)) return null;
    const normalizedType = scope.type === 'orgGroup' ? 'group' : scope.type;
    return { type: normalizedType as 'pharmacy' | 'organization' | 'group', id: idNum };
  }, [scope]);

  // The hub member directory lists the viewer's own pharmacy first and searches on the server; members already
  // loaded stay known so selected tags keep their names while a search narrows the list.
  const loadMembers = async (search = '') => {
    if (!stableScope) {
      setMembers([]);
      return;
    }
    setMembersLoading(true);
    setMemberError(null);
    try {
      let resp: any = [];
      if (stableScope.type === 'pharmacy') {
        resp = await fetchPharmacyGroupMembers(stableScope.id as any, search);
      } else if (stableScope.type === 'organization') {
        resp = await fetchOrganizationMembers(stableScope.id as any, search);
      } else if (stableScope.type === 'group') {
        resp = await fetchHubGroupMembers(stableScope.id as any);
      } else {
        resp = [];
      }
      const normalized = Array.isArray(resp?.results) ? resp.results : Array.isArray(resp) ? resp : [];
      const loaded = filterPharmacyStaffMembers(normalized).filter(
        (member: any) => user?.id == null || member?.userId !== user.id,
      );
      const idOf = (member: any) => member.membershipId || member.membership_id || member.id;
      setMembers((previous) => {
        const loadedIds = new Set(loaded.map(idOf));
        return [...loaded, ...previous.filter((member) => !loadedIds.has(idOf(member)))];
      });
    } catch (err: any) {
      setMemberError(err?.message || 'Failed to load members');
    } finally {
      setMembersLoading(false);
    }
  };

  useEffect(() => {
    if (visible && memberQuery) {
      loadMembers(memberQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberQuery]);

  const visibleMembers = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    if (!query) return members;
    return members.filter((m) =>
      [getMemberDisplayName(m), m.jobTitle, m.role, m.pharmacyName || m.pharmacy_name]
        .filter(Boolean)
        .some((value: string) => String(value).toLowerCase().includes(query)),
    );
  }, [members, memberSearch]);

  useEffect(() => {
    if (visible) {
      loadMembers();
    } else {
      setMembers([]);
      setMemberSearch('');
      setTaggedMemberIds([]);
      setMemberError(null);
      setAttachments([]);
      setBody(editing?.body || '');
    }
  }, [visible, stableScope, editing]);

  const pickFiles = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.length) return;
      setAttachments((prev) => [...prev, ...res.assets]);
    } catch (err: any) {
      setError(err?.message || 'File pick failed');
    }
  };

  const normalizeAttachments = async (temporaryFiles: string[]) => {
    const cacheDir = (FileSystem as any).cacheDirectory || (FileSystem as any).documentDirectory || null;
    return Promise.all(
      attachments.map(async (file, idx) => {
        const name = file.name || `attachment-${idx}`;
        const type = file.mimeType || 'application/octet-stream';
        let uri = file.uri;

        if (Platform.OS === 'web') {
          // On web, fetch the blob and build a File so FormData sends bytes.
          const resp = await fetch(uri);
          const blob = await resp.blob();
          return new File([blob], name, { type: blob.type || type }) as any;
        }

        if (uri && Platform.OS === 'android' && uri.startsWith('content://') && cacheDir) {
          try {
            const ext = (file.name && file.name.split('.').pop()) || 'bin';
            const target = `${cacheDir}hub-attach-${Date.now()}-${idx}.${ext}`;
            temporaryFiles.push(target);
            await FileSystem.copyAsync({ from: uri, to: target });
            uri = target;
          } catch {
            // fallback to original URI
          }
        }

        return {
          uri,
          name,
          type,
        };
      }),
    );
  };

  const handleSave = async () => {
    if (!stableScope) {
      setError('Select a space first.');
      return;
    }
    if (!body.trim()) {
      setError('Add some text before posting.');
      return;
    }
    if (!submission.start()) {
      return;
    }
    setError(null);
    const generation = getSessionGeneration();
    const temporaryFiles: string[] = [];
    try {
      const files = await normalizeAttachments(temporaryFiles);
      if (generation !== getSessionGeneration()) return;

      const payload: HubPostPayload = {
        body: body.trim(),
        visibility: 'NORMAL' as any,
        allowComments: true,
      };
      if (taggedMemberIds.length) {
        payload.taggedMemberIds = Array.from(new Set(taggedMemberIds));
      }
      if (files.length) {
        payload.attachments = files as any;
      }
      let savedPost: HubPost;
      if (editing?.id) {
        savedPost = await updateHubPost(editing.id, payload as any);
      } else {
        savedPost = await createHubPost(stableScope as any, payload as any);
      }
      await onSaved(savedPost, editing?.id ? 'edit' : 'create');
      onDismiss();
      setBody('');
      setAttachments([]);
      setTaggedMemberIds([]);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Save failed'));
    } finally {
      const discardedFiles = generation !== getSessionGeneration()
        ? attachments.filter(file => file.uri.startsWith('file://')).map(file => file.uri) : [];
      for (const uri of [...temporaryFiles, ...discardedFiles]) {
        try { new FileSystem.File(uri).delete(); } catch {}
      }
      submission.finish();
    }
  };

  const handleDismiss = () => {
    if (submission.submitting) {
      return;
    }
    onDismiss();
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={handleDismiss}
        dismissable={!submission.submitting}
        dismissableBackButton={!submission.submitting}
        contentContainerStyle={styles.modal}
      >
        <View style={styles.header}>
          <Text variant="titleMedium">{editing ? 'Edit post' : 'New post'}</Text>
          <IconButton icon="close" onPress={handleDismiss} disabled={submission.submitting} />
        </View>
        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{error}</Text>
          </View>
        ) : null}
        {submission.submitting ? (
          <SubmissionNotice message="Posting your update. Please wait and keep this screen open." />
        ) : null}
        <TextInput
          label="Share an update"
          value={body}
          onChangeText={(value) => {
            setBody(value);
            if (error) {
              setError(null);
            }
          }}
          multiline
          mode="outlined"
          numberOfLines={4}
          disabled={submission.submitting}
          style={{ marginBottom: 8 }}
        />
        <View style={styles.attachmentRow}>
          <Button compact mode="text" icon="paperclip" onPress={pickFiles} disabled={submission.submitting}>
            Attach
          </Button>
          <Text style={styles.muted}>{attachments.length ? `${attachments.length} file(s)` : 'No attachments'}</Text>
        </View>
        {attachments.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4, marginBottom: 8 }}>
            {attachments.map((file, index) => (
              <Chip
                key={`${file.name}-${index}`}
                icon="file"
                onClose={submission.submitting ? undefined : () => setAttachments((prev) => prev.filter((_, i) => i !== index))}
              >
                {file.name}
              </Chip>
            ))}
          </View>
        )}
        <View style={{ marginBottom: 8 }}>
          <Text style={{ fontWeight: '600', marginBottom: 4 }}>Tag members</Text>
          <TextInput
            mode="outlined"
            dense
            placeholder="Search by name, role or pharmacy"
            value={memberSearch}
            onChangeText={setMemberSearch}
            style={{ marginBottom: 6 }}
          />
          {membersLoading && !members.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
              <BrandActivityIndicator size="small" accessibilityLabel="Loading members…" />
              <Text style={styles.muted}>Loading members...</Text>
            </View>
          ) : memberError ? (
            <HelperText type="error">{memberError}</HelperText>
          ) : visibleMembers.length ? (
            <View style={{ borderWidth: 1, borderColor: colors.divider, borderRadius: 8, padding: 8, maxHeight: 180 }}>
              {visibleMembers.map((m) => {
                const id = m.membershipId || m.membership_id || m.id;
                const name = getMemberDisplayName(m);
                const checked = taggedMemberIds.includes(id);
                return (
                  <View key={id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4, gap: 8 }}>
                    <Checkbox
                      status={checked ? 'checked' : 'unchecked'}
                      disabled={submission.submitting}
                      onPress={() =>
                        setTaggedMemberIds((prev) =>
                          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                        )
                      }
                    />
                    <View style={{ flex: 1 }}>
                      <Text>{name}</Text>
                      {m.role || m.pharmacyName ? (
                        <Text style={styles.muted}>
                          {[m.role, m.pharmacyName || m.pharmacy_name].filter(Boolean).join(' | ')}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <Text style={styles.muted}>No members available to tag.</Text>
          )}
          {taggedMemberIds.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {taggedMemberIds.map((id) => {
                const member = members.find((m) => (m.membershipId || m.membership_id || m.id) === id);
                const label = member
                  ? `${getMemberDisplayName(member)}${
                      member.pharmacyName || member.pharmacy_name ? ' @ ' + (member.pharmacyName || member.pharmacy_name) : ''
                    }`
                  : `Member #${id}`;
                return (
                  <Chip
                    key={id}
                    onClose={submission.submitting ? undefined : () => setTaggedMemberIds((prev) => prev.filter((x) => x !== id))}
                    compact
                  >
                    {label}
                  </Chip>
                );
              })}
            </View>
          ) : null}
        </View>
        <Button
          mode="contained"
          onPress={handleSave}
          disabled={submission.submitting || !stableScope}
          loading={submission.submitting}
          style={{ marginTop: 8 }}
        >
          {submission.submitting ? (editing ? 'Saving...' : 'Posting...') : editing ? 'Save changes' : 'Post'}
        </Button>
      </Modal>
    </Portal>
  );
}

export default PostComposer;

const styles = StyleSheet.create({
  modal: {
    marginHorizontal: 16,
    backgroundColor: colors.surfaceBg,
    padding: 16,
    borderRadius: 12,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  muted: { color: colors.textSubtle },
  attachmentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  errorBanner: {
    backgroundColor: themed('#FEE2E2', colors.status.red.bg),
    borderColor: themed('#FCA5A5', colors.border),
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  errorBannerText: {
    color: colors.dangerText,
    fontWeight: '600',
  },
});
