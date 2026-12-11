import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { Animated, FlatList, Image, RefreshControl, View, StyleSheet, TouchableOpacity, Alert, ScrollView, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, font, gradient, radius, touch, themed } from '@/constants/tokens';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration } from '@/utils/authSession';
import { Button, Text, IconButton, Menu, Modal, Portal, TextInput, HelperText, Divider, Chip, Avatar } from 'react-native-paper';
import { fetchHubPosts, fetchHubPolls, createHubComment, createHubPollComment, deleteHubComment, fetchHubComments, fetchHubPollComments, reactToHubComment, reactToHubPoll, removeHubCommentReaction, removeHubPollReaction, voteHubPoll, updateHubComment, updateHubPoll, deleteHubPoll } from './api';
import type { HubPost, HubPoll, HubReactionType } from './types';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';
import { PollComposer } from './PollComposer';
import { formatHubDate, formatMemberLabel, getHubAuthorName, reactionEmojis } from './hubUtils';

type ScopeBase =
  | { type: 'pharmacy'; id: number }
  | { type: 'organization'; id: number }
  | { type: 'group'; id: number }
  | { type: 'orgGroup'; id: number }
  | { type: 'platform'; id: string };

type Scope = ScopeBase | null;

type Props = {
  scope: Scope;
  onBack?: () => void;
  targetPostId?: number | null;
  onTargetPostHandled?: () => void;
  header?: {
    title: string;
    subtitle?: string;
    cover?: string | null;
    canEditProfile?: boolean;
    onEditProfile?: () => void;
    actions?: Array<{
      title: string;
      icon?: string;
      onPress: () => void;
      destructive?: boolean;
    }>;
  };
};

// Covers say which team you're in; a visual fallback never needs a network request.
function HubCover({ cover }: { cover?: string | null }) {
  const [photoVisible, setPhotoVisible] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <LinearGradient
        colors={gradient.brand.colors}
        locations={gradient.brand.locations}
        start={{ x: 0, y: 0.15 }}
        end={{ x: 1, y: 0.95 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={feedStyles.coverOrbit} />
      <View style={feedStyles.coverArc} />
      <View style={feedStyles.coverDot} />
      {cover && !photoFailed ? (
        <Image
          accessibilityIgnoresInvertColors
          source={{ uri: cover }}
          resizeMode="cover"
          onLoad={() => setPhotoVisible(true)}
          onError={() => { setPhotoVisible(false); setPhotoFailed(true); }}
          style={[feedStyles.headerImage, { opacity: photoVisible ? 1 : 0 }]}
        />
      ) : null}
      {photoVisible ? (
        <LinearGradient
          colors={['rgba(6,18,58,0.04)', 'rgba(6,18,58,0.76)', 'rgba(6,18,58,0.95)']}
          locations={[0, 0.40, 1]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
    </View>
  );
}

type FeedItem =
  | { kind: 'post'; sortAt: number; item: HubPost }
  | { kind: 'poll'; sortAt: number; item: HubPoll };

function PollCardMobile({
  poll,
  onVote,
  onUpdate,
  onEdit,
  onDelete,
  isCurrent,
  handleAuthorityError,
}: AuthorityBoundary & {
  poll: HubPoll;
  onVote: (pollId: number, optionId: number) => Promise<void> | void;
  onUpdate: (poll: HubPoll) => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const [menuVisible, setMenuVisible] = useState(false);
  const [reactionMenuVisible, setReactionMenuVisible] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [comments, setComments] = useState<any[]>(((poll as any).recentComments ?? []));
  const [commentDraft, setCommentDraft] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);

  const author = (poll as any).author || (poll as any).createdBy || {};
  const user = author.user || author.userDetails || author.user_details || {};
  const authorName = getHubAuthorName(user, 'Member');
  const authorLabel = formatMemberLabel(authorName, author.role, null, 'Member');
  const authorAvatar = user.profilePhotoUrl || user.profile_photo_url || null;
  const reactionSummary = (poll as any).reactionSummary || {};
  const reactionEntries = Object.entries(reactionSummary).filter(([, v]) => Number(v) > 0);
  const viewerReaction = (poll as any).viewerReaction as HubReactionType | null | undefined;
  const totalReactions = Object.values(reactionSummary).reduce((sum: number, value: any) => sum + Number(value ?? 0), 0);

  const loadComments = async () => {
    if (!isCurrent() || commentsLoading) return;
    setCommentsLoading(true);
    setCommentError(null);
    try {
      const data = await fetchHubPollComments(poll.id);
      if (isCurrent()) setComments(data);
    } catch (error) {
      if (isCurrent() && !handleAuthorityError(error)) setCommentError('Could not load comments.');
    } finally {
      if (isCurrent()) setCommentsLoading(false);
    }
  };

  return (
    <View style={pollStyles.card}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
        <View style={{ flexDirection: 'row', flex: 1, gap: 10 }}>
          {authorAvatar ? <Avatar.Image size={36} source={{ uri: authorAvatar }} /> : <Avatar.Text size={36} label={authorName.charAt(0) || 'U'} />}
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: colors.textStrong }}>{authorLabel}</Text>
            <Text style={{ color: colors.textSubtle, fontSize: 12 }}>{formatHubDate(poll.createdAt)}</Text>
            <Text style={[pollStyles.question, { marginTop: 6 }]}>{poll.question}</Text>
          </View>
        </View>
        {poll.canManage ? (
          <Menu
            visible={menuVisible}
            onDismiss={() => setMenuVisible(false)}
            anchor={<IconButton icon="dots-vertical" size={20} onPress={() => setMenuVisible(true)} />}
          >
            {onEdit ? <Menu.Item onPress={() => { setMenuVisible(false); onEdit(); }} title="Edit" /> : null}
            {onDelete ? <Menu.Item onPress={() => { setMenuVisible(false); onDelete(); }} title="Delete" /> : null}
          </Menu>
        ) : null}
      </View>
      {poll.options
        .slice()
        .sort((a, b) => a.position - b.position)
        .map((opt) => {
          const isSelected = poll.selectedOptionId === opt.id;
          return (
            <TouchableOpacity
              key={opt.id}
              style={[pollStyles.option, isSelected ? pollStyles.optionSelected : null]}
              disabled={!poll.canVote}
              onPress={() => onVote(poll.id, opt.id)}
            >
              <Text style={pollStyles.optionLabel}>{opt.label}</Text>
              <Text style={pollStyles.optionMeta}>{opt.percentage ?? 0}% • {opt.voteCount} votes</Text>
            </TouchableOpacity>
          );
        })}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Menu
            visible={reactionMenuVisible}
            onDismiss={() => setReactionMenuVisible(false)}
            anchor={
              <Button compact onPress={() => setReactionMenuVisible(true)}>
                {totalReactions ? `${totalReactions}` : viewerReaction ? (reactionEmojis[viewerReaction] || 'React') : 'React'}
              </Button>
            }
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 4, gap: 10 }}>
                {Object.keys(reactionEmojis).map((key) => (
                <TouchableOpacity
                  key={key}
                  onPress={async () => {
                    if (!isCurrent()) return;
                    setReactionMenuVisible(false);
                    try {
                      const updated = await reactToHubPoll(poll.id, key as HubReactionType);
                      if (isCurrent()) onUpdate(updated);
                    } catch {
                      if (isCurrent()) setCommentError('Failed to react');
                    }
                  }}
                  style={{ padding: 6 }}
                >
                  <Text style={{ fontSize: 16 }}>{reactionEmojis[key as keyof typeof reactionEmojis] || ''}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {viewerReaction ? <Menu.Item onPress={async () => {
              if (!isCurrent()) return;
              setReactionMenuVisible(false);
              try {
                const updated = await removeHubPollReaction(poll.id);
                if (isCurrent()) onUpdate(updated);
              } catch {
                if (isCurrent()) setCommentError('Failed to remove reaction');
              }
            }} title="Remove reaction" /> : null}
          </Menu>
          <Button compact onPress={async () => { if (!isCurrent()) return; const next = !commentsOpen; setCommentsOpen(next); if (next) await loadComments(); }}>
            Comment{(poll as any).commentCount ? ` (${(poll as any).commentCount})` : ''}
          </Button>
          <Text style={{ color: colors.textSubtle, fontSize: 12 }}>{poll.totalVotes} votes</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {reactionEntries.map(([reaction, count]) => (
            <Chip key={reaction} compact>{`${reactionEmojis[reaction as keyof typeof reactionEmojis] || ''} ${count}`}</Chip>
          ))}
          {poll.hasVoted ? <Chip compact>You voted</Chip> : null}
        </View>
      </View>
      {commentsOpen ? (
        <View style={{ marginTop: 12, gap: 8 }}>
          {commentsLoading ? (
            <ActivityIndicator />
          ) : comments.length ? (
            comments.map((comment: any) => {
              const commentAuthor = comment.author || {};
              const commentUser = commentAuthor.user || commentAuthor.userDetails || commentAuthor.user_details || {};
              const commentName = getHubAuthorName(commentUser, 'Member');
              return (
                <View key={comment.id} style={{ paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }}>
                  <Text style={{ fontWeight: '600', color: colors.textStrong }}>
                    {formatMemberLabel(commentName, commentAuthor.role, null, 'Member')}
                  </Text>
                  <Text style={{ color: colors.textSubtle, fontSize: 12 }}>{formatHubDate(comment.createdAt || comment.created_at)}</Text>
                  <Text style={{ color: colors.textStrong, marginTop: 4 }}>{comment.body}</Text>
                </View>
              );
            })
          ) : (
            <Text style={{ color: colors.textSubtle }}>No comments yet.</Text>
          )}
          <TextInput mode="outlined" label="Add a comment" value={commentDraft} onChangeText={setCommentDraft} multiline />
          {commentError ? <HelperText type="error">{commentError}</HelperText> : null}
          <Button mode="contained" onPress={async () => {
            if (!isCurrent() || !commentDraft.trim()) return;
            try {
              const created = await createHubPollComment(poll.id, { body: commentDraft.trim() } as any);
              if (!isCurrent()) return;
              setComments((prev) => [...prev, created]);
              setCommentDraft('');
              onUpdate({ ...(poll as any), commentCount: ((poll as any).commentCount || 0) + 1, recentComments: [...(((poll as any).recentComments ?? [])), created].slice(-2) } as any);
            } catch {
              if (isCurrent()) setCommentError('Failed to add comment');
            }
          }}>
            Post comment
          </Button>
        </View>
      ) : null}
    </View>
  );
}

export function HubFeed(props: Props) {
  const { user } = useAuth();
  const session = getSessionGeneration();
  if (!user?.id) return null;
  return <BoundHubFeed key={JSON.stringify([user.id, session, props.scope?.type, props.scope?.id])}
    {...props} session={session} />;
}

// Replace the whole private subtree on authority loss, not just the failed list:
// private cards and their overlays no longer belong to this read attempt.
function BoundHubFeed({ session, ...props }: Props & { session: number }) {
  const [denied, setDenied] = useState<string | null>(null);
  const epochRef = useRef(0);
  const mounted = useRef(false);
  const epoch = epochRef.current;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const ownsEpoch = useCallback(() => mounted.current && session === getSessionGeneration() &&
    epoch === epochRef.current, [epoch, session]);
  const isCurrent = useCallback(() => !denied && ownsEpoch(), [denied, ownsEpoch]);
  const handleAuthorityError = useCallback((error: unknown, scopeRead = false) => {
    const status = (error as { status?: unknown } | null)?.status;
    if (status !== 401 && status !== 403 && !(scopeRead && status === 404)) return false;
    if (isCurrent()) {
      ++epochRef.current;
      setDenied(status === 401 ? 'Your session has ended. Sign in again to view this feed.' :
        'You no longer have access to this hub. If you think this is a mistake, contact the pharmacy’s owner or admin.');
    }
    return true;
  }, [isCurrent]);

  if (!denied) return <HubFeedContent {...props} isCurrent={isCurrent} handleAuthorityError={handleAuthorityError} />;
  return <View style={{ flex: 1, padding: 16, gap: 12 }}>
    <Text accessibilityRole="alert">{denied}</Text>
    <Button mode="contained" onPress={() => {
      if (!ownsEpoch()) return;
      ++epochRef.current;
      setDenied(null);
    }}>Retry loading feed</Button>
    {props.onBack ? <Button mode="text" onPress={props.onBack}>Back to Hub</Button> : null}
  </View>;
}

type AuthorityBoundary = {
  isCurrent: () => boolean;
  handleAuthorityError: (error: unknown, scopeRead?: boolean) => boolean;
};

function HubFeedContent({ scope, onBack, targetPostId, onTargetPostHandled, header, isCurrent, handleAuthorityError }: Props & AuthorityBoundary) {
  const scopeId = scope?.id;
  const scopeType = scope?.type;
  const stableScope = React.useMemo(() => {
    if (scopeId == null || !scopeType) return null;
    if (scopeType === 'platform') return { type: 'platform' as const, id: String(scopeId) };
    const id = Number(scopeId);
    if (!Number.isFinite(id)) return null;
    return { type: scopeType === 'orgGroup' ? 'group' as const : scopeType, id };
  }, [scopeId, scopeType]);

  const scopeValid = Boolean(stableScope);

  const { fontScale } = useWindowDimensions();
  const [coverCopyHeight, setCoverCopyHeight] = useState(0);
  // Keep large-type and longer real names below the back/settings controls.
  // Normal team photos retain their space; the default cover is more compact.
  const minimumCoverHeight = (header?.cover ? 220 : 196) + Math.max(0, Math.ceil((fontScale - 1) * 180));
  const HEADER_EXPANDED = Math.max(minimumCoverHeight, coverCopyHeight + touch.min + 40);
  const HEADER_COLLAPSED = fontScale > 1.2 ? 82 : 72;
  const scrollY = React.useRef(new Animated.Value(0)).current;
  const headerHeight = scrollY.interpolate({
    inputRange: [0, HEADER_EXPANDED - HEADER_COLLAPSED],
    outputRange: [HEADER_EXPANDED, HEADER_COLLAPSED],
    extrapolate: 'clamp',
  });
  const heroOpacity = scrollY.interpolate({
    inputRange: [0, HEADER_EXPANDED - HEADER_COLLAPSED],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const barOpacity = scrollY.interpolate({
    inputRange: [0, HEADER_EXPANDED - HEADER_COLLAPSED],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const [posts, setPosts] = useState<HubPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [pageError, setPageError] = useState(false);
  const postRequest = useRef(0);
  const postPending = useRef(false);
  const pollRequest = useRef(0);
  const [next, setNext] = useState<string | null>(null);
  const [composerVisible, setComposerVisible] = useState(false);
  const [pollVisible, setPollVisible] = useState(false);
  const [editing, setEditing] = useState<HubPost | null>(null);
  const [profileMenuVisible, setProfileMenuVisible] = useState(false);
  const [commentPost, setCommentPost] = useState<HubPost | null>(null);
  const commentRequest = useRef(0);
  const [comments, setComments] = useState<any[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [replyToId, setReplyToId] = useState<number | null>(null);
  const [commentReactionMenu, setCommentReactionMenu] = useState<number | null>(null);
  const [polls, setPolls] = useState<HubPoll[]>([]);
  const [pollsLoading, setPollsLoading] = useState(true);
  const [pollsError, setPollsError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [editingPoll, setEditingPoll] = useState<HubPoll | null>(null);
  const listRef = React.useRef<FlatList<FeedItem>>(null);
  const feedItems = React.useMemo<FeedItem[]>(() => {
    const postItems = posts.map((item) => ({
      kind: 'post' as const,
      sortAt: new Date(item.createdAt).getTime() || 0,
      item,
    }));
    const pollItems = polls.map((item) => ({
      kind: 'poll' as const,
      sortAt: new Date(item.createdAt).getTime() || 0,
      item,
    }));
    return [...postItems, ...pollItems].sort((a, b) => b.sortAt - a.sortAt);
  }, [polls, posts]);
  const openCommentRequest = commentRequest.current;
  const ownsComment = () => Boolean(commentPost && isCurrent() && openCommentRequest === commentRequest.current);
  const buildCommentTree = (list: any[]) => {
    if (!list?.length) return [];
    const nodes = list.map((c) => ({ ...c, replies: [] as any[] }));
    const lookup = new Map<number, any>();
    nodes.forEach((n) => lookup.set(n.id, n));
    const roots: any[] = [];
    nodes.forEach((n) => {
      const parentId = n.parent_comment || n.parentCommentId;
      if (parentId && lookup.has(parentId)) {
        lookup.get(parentId).replies.push(n);
      } else {
        roots.push(n);
      }
    });
    return roots;
  };

  const renderCommentNode = (c: any, depth: number) => {
    const created = c.created_at || c.createdAt;
    const author = c.author || {};
    const user = author.user_details || author.user || {};
    const role = author.role || null;
    const baseName = getHubAuthorName(user, 'Member');
    const displayName = formatMemberLabel(baseName, role, null, 'Member');
    const initials = displayName ? (displayName.trim().charAt(0) || 'M').toUpperCase() : 'M';
    const viewerReaction = c.viewer_reaction || c.viewerReaction;
    const summary = c.reaction_summary || c.reactionSummary || {};
    const isReplyingHere = replyToId === c.id && !editingCommentId;
    const commentPostId = c.post || c.postId || commentPost?.id;
    return (
      <View
        key={c.id}
        style={{
          paddingVertical: 8,
          paddingHorizontal: 10,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: colors.divider,
          backgroundColor: colors.surfaceBg,
          marginTop: depth ? 6 : 10,
          marginLeft: depth ? 12 : 0,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar.Text size={28} label={initials} style={{ backgroundColor: '#4B5563' }} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: colors.textStrong }}>{displayName}</Text>
            {created ? <Text style={{ color: colors.textSubtle, fontSize: 12 }}>{formatHubDate(created)}</Text> : null}
          </View>
        </View>

        <Text style={{ color: colors.textStrong, marginTop: 2 }}>{c.body}</Text>

        {Object.entries(summary).filter(([, v]) => Number(v) > 0).length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginTop: 4 }}>
            {Object.entries(summary)
              .filter(([, v]) => Number(v) > 0)
              .map(([reaction, count]) => {
                const emoji = reactionEmojis[reaction as keyof typeof reactionEmojis] ?? '';
                const qty = Number(count) || 0;
                return (
                  <View key={reaction} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text style={{ fontSize: 14 }}>{emoji}</Text>
                    <Text style={{ color: colors.textStrong, fontSize: 12 }}>{qty}</Text>
                  </View>
                );
              })}
          </View>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Menu
            visible={commentReactionMenu === c.id}
            onDismiss={() => setCommentReactionMenu(null)}
            anchor={
              <Button
                compact
                onPress={() => setCommentReactionMenu(c.id)}
              >
                {viewerReaction ? (reactionEmojis[viewerReaction as keyof typeof reactionEmojis] || '') : 'React'}
              </Button>
            }
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 4, gap: 10 }}>
              {Object.keys(reactionEmojis).map((key) => (
                <TouchableOpacity
                  key={key}
                  onPress={async () => {
                    if (!ownsComment()) return;
                    setCommentReactionMenu(null);
                    try {
                      await reactToHubComment(commentPostId, c.id, key as HubReactionType);
                      if (ownsComment()) void onRefresh();
                    } catch {
                      if (ownsComment()) setCommentError('Failed to react');
                    }
                  }}
                  style={{ padding: 6 }}
                >
                  <Text style={{ fontSize: 16 }}>{reactionEmojis[key as keyof typeof reactionEmojis] || ''}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {viewerReaction ? (
              <Menu.Item
                onPress={async () => {
                  if (!ownsComment()) return;
                  try {
                    await removeHubCommentReaction(commentPostId, c.id);
                    if (ownsComment()) void onRefresh();
                  } catch {
                    if (ownsComment()) setCommentError('Failed to remove reaction');
                  }
                }}
                title="Remove reaction"
              />
            ) : null}
          </Menu>
          <Button compact onPress={() => { setReplyToId(c.id); setEditingCommentId(null); }}>
            Reply
          </Button>
          {c.can_edit || c.is_admin ? (
            <Button
              compact
              onPress={() => {
                setCommentDraft(c.body);
                setEditingCommentId(c.id);
              }}
            >
              Edit
            </Button>
          ) : null}
          {c.can_edit || c.is_admin ? (
            <Button
              compact
              textColor={colors.danger}
              onPress={async () => {
                if (!ownsComment()) return;
                try {
                  await deleteHubComment(c.post, c.id);
                  if (!ownsComment()) return;
                  setComments((prev) => prev.filter((item) => item.id !== c.id));
                  onRefresh();
                } catch {
                  if (ownsComment()) setCommentError('Failed to delete comment');
                }
              }}
            >
              Delete
            </Button>
          ) : null}
        </View>

        {c.replies?.length ? (
          <View style={{ marginTop: 4, gap: 6 }}>
            {c.replies.map((child: any) => renderCommentNode(child, depth + 1))}
          </View>
        ) : null}
        {isReplyingHere ? (
          <View style={{ marginTop: 8, gap: 6, marginLeft: 6 }}>
            <TextInput
              mode="outlined"
              label="Reply"
              placeholder="Reply to comment"
              value={commentDraft}
              onChangeText={setCommentDraft}
              multiline
            />
            {commentError ? <HelperText type="error">{commentError}</HelperText> : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                mode="contained"
                onPress={async () => {
                  if (!commentPost || !ownsComment() || !commentDraft.trim()) return;
                  setCommentsLoading(true);
                  try {
                    const payload = { body: commentDraft.trim(), parentComment: c.id } as any;
                    const created = await createHubComment(commentPost.id, payload);
                    if (!ownsComment()) return;
                    setComments((prev) => [...prev, created]);
                    setCommentDraft('');
                    setReplyToId(null);
                    onRefresh();
                  } catch {
                    if (ownsComment()) setCommentError('Failed to add reply');
                  } finally {
                    if (ownsComment()) setCommentsLoading(false);
                  }
                }}
              >
                Post reply
              </Button>
              <Button
                mode="text"
                onPress={() => {
                  setReplyToId(null);
                  setCommentDraft('');
                  setCommentError(null);
                }}
              >
                Cancel
              </Button>
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  const load = useCallback(
    async (url?: string, append = false) => {
      if (!stableScope || !isCurrent() || (append && postPending.current)) return;
      const request = ++postRequest.current;
      postPending.current = true;
      setLoading(true);
      try {
        const data = await fetchHubPosts(stableScope, { cursor: url });
        if (!isCurrent() || request !== postRequest.current) return;
        setPosts((prev) => (append ? [...prev, ...data.posts] : data.posts));
        setNext(data.next);
        setPostsError(null);
        setPageError(false);
      } catch (error) {
        if (!isCurrent() || request !== postRequest.current) return;
        if (handleAuthorityError(error, !append)) return;
        if (append) {
          setPageError(true);
        } else {
          setPostsError('Could not load posts.');
        }
      } finally {
        if (isCurrent() && request === postRequest.current) {
          postPending.current = false;
          setLoading(false);
        }
      }
    },
    [handleAuthorityError, isCurrent, stableScope],
  );

  const loadPolls = useCallback(async () => {
    if (!stableScope || !isCurrent()) return;
    const request = ++pollRequest.current;
    setPollsLoading(true);
    try {
      const data = await fetchHubPolls(stableScope);
      if (!isCurrent() || request !== pollRequest.current) return;
      setPolls(data);
      setPollsError(null);
    } catch (error) {
      if (!isCurrent() || request !== pollRequest.current) return;
      if (handleAuthorityError(error, true)) return;
      setPollsError('Could not load polls.');
    } finally {
      if (isCurrent() && request === pollRequest.current) setPollsLoading(false);
    }
  }, [handleAuthorityError, isCurrent, stableScope]);

  useEffect(() => {
    setPosts([]);
    setNext(null);
    setPostsError(null);
    setPageError(false);
    setCommentPost(null);
    setComments([]);
    setCommentDraft('');
    setCommentError(null);
    setEditingCommentId(null);
    setReplyToId(null);
    setPolls([]);
    setPollsError(null);
    void load();
    void loadPolls();
    return () => {
      ++postRequest.current;
      ++pollRequest.current;
    };
  }, [load, loadPolls]);

  useEffect(() => {
    if (!targetPostId || !feedItems.length) return;
    const index = feedItems.findIndex((entry) => entry.kind === 'post' && entry.item.id === targetPostId);
    if (index < 0) return;
    const timer = setTimeout(() => {
      if (!isCurrent()) return;
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.1 });
      onTargetPostHandled?.();
    }, 150);
    return () => clearTimeout(timer);
  }, [feedItems, isCurrent, onTargetPostHandled, targetPostId]);

  const onRefresh = useCallback(async () => {
    if (!isCurrent()) return;
    setRefreshing(true);
    try {
      await Promise.all([load(), loadPolls()]);
    } finally {
      if (isCurrent()) setRefreshing(false);
    }
  }, [isCurrent, load, loadPolls]);

  const closeComments = () => {
    ++commentRequest.current;
    setCommentPost(null);
    setComments([]);
    setCommentDraft('');
    setCommentError(null);
    setEditingCommentId(null);
    setReplyToId(null);
    setCommentReactionMenu(null);
    setCommentsLoading(false);
  };

  const renderFooter = () => {
    if (!next) return null;
    return (
      <View>
        {pageError ? <HelperText type="error" accessibilityLiveRegion="polite">Could not load more posts.</HelperText> : null}
        <Button onPress={() => load(next, true)} disabled={loading || refreshing} mode="text" style={{ marginVertical: 8 }}>
          Load more
        </Button>
      </View>
    );
  };

  if (!scopeValid) {
    return (
      <View style={{ padding: 16 }}>
        <Text>Select a pharmacy or organization to see posts.</Text>
      </View>
    );
  }

  const listHeader = () => (
    <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: header ? 0 : 12, paddingBottom: 8, alignItems: 'center' }}>
      <Button icon="pencil" mode="contained" onPress={() => { if (isCurrent()) { setEditing(null); setComposerVisible(true); } }}>
        New post
      </Button>
      <Button
        icon="poll"
        mode="contained-tonal"
        onPress={() => {
          if (!isCurrent()) return;
          setEditingPoll(null);
          setPollVisible(true);
        }}
      >
        New poll
      </Button>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      {scope?.type === "platform" && <Text accessibilityRole="text" style={{ padding: 16, backgroundColor: themed('#F5F8FC', colors.surfaceMuted), color: colors.textNavy, borderLeftWidth: 3, borderLeftColor: colors.primary }}>Posts and discussions in this hub are publicly readable. Share only information intended for a public audience.</Text>}
      {header ? (
        <Animated.View style={[feedStyles.headerContainer, { height: headerHeight }]}>
          <HubCover key={header.cover ?? 'brand'} cover={header.cover} />
          <View style={feedStyles.headerTopRow}>
            {onBack ? (
              <IconButton
                icon="arrow-left"
                accessibilityLabel="Back to hubs"
                mode="contained-tonal"
                size={22}
                onPress={onBack}
                style={feedStyles.headerControl}
              />
            ) : null}
            {(header.canEditProfile && header.onEditProfile) || header.actions?.length ? (
              <Animated.View style={{ opacity: heroOpacity }}>
                <Menu
                  visible={profileMenuVisible}
                  onDismiss={() => setProfileMenuVisible(false)}
                  anchor={
                    <IconButton
                      icon="dots-vertical"
                      accessibilityLabel="Hub settings"
                      mode="contained-tonal"
                      size={20}
                      style={feedStyles.headerControl}
                      onPress={() => setProfileMenuVisible(true)}
                    />
                  }
                >
                  {header.canEditProfile && header.onEditProfile ? (
                    <Menu.Item
                      onPress={() => {
                        setProfileMenuVisible(false);
                        header.onEditProfile?.();
                      }}
                      title="Edit profile"
                      leadingIcon="pencil"
                    />
                  ) : null}
                  {(header.actions ?? []).map((action) => (
                    <Menu.Item
                      key={action.title}
                      onPress={() => {
                        setProfileMenuVisible(false);
                        action.onPress();
                      }}
                      title={action.title}
                      leadingIcon={action.icon}
                      titleStyle={action.destructive ? { color: colors.danger } : undefined}
                    />
                  ))}
                </Menu>
              </Animated.View>
            ) : null}
          </View>
          <Animated.View pointerEvents="none" style={[feedStyles.heroOverlay, { opacity: heroOpacity }]}
            onLayout={({ nativeEvent }) => setCoverCopyHeight(Math.ceil(nativeEvent.layout.height))}>
            <Text accessibilityRole="header" style={feedStyles.heroTitle}>{header.title}</Text>
            {header.subtitle ? <Text style={feedStyles.heroSubtitle}>{header.subtitle}</Text> : null}
          </Animated.View>
          <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[feedStyles.barTitleContainer, { opacity: barOpacity }]}>
            <Text numberOfLines={1} style={feedStyles.barTitle}>{header.title}</Text>
          </Animated.View>
        </Animated.View>
      ) : null}

      <Animated.FlatList
        ref={listRef}
        key={stableScope ? `${stableScope.type}:${stableScope.id}` : 'empty-scope'}
        data={feedItems}
        keyExtractor={(entry) => `${entry.kind}-${entry.item.id}`}
        renderItem={({ item: entry }) =>
          entry.kind === 'post' ? (
            <PostCard
              post={entry.item}
              onEdit={(p) => { if (isCurrent()) { setEditing(p); setComposerVisible(true); } }}
              onComment={() => {
                if (!isCurrent()) return;
                closeComments();
                const request = commentRequest.current;
                const owns = () => isCurrent() && request === commentRequest.current;
                setCommentPost(entry.item);
                setCommentsLoading(true);
                fetchHubComments(entry.item.id)
                  .then((data: any) => {
                    if (!owns()) return;
                    const list = Array.isArray(data?.results) ? data.results : Array.isArray(data) ? data : [];
                    setComments(list.map((c: any) => ({ ...c, post: c.post || c.postId || entry.item.id })));
                  })
                  .catch((error) => {
                    if (owns() && !handleAuthorityError(error)) setCommentError('Could not load comments.');
                  })
                  .finally(() => { if (owns()) setCommentsLoading(false); });
              }}
              onRefresh={onRefresh}
              highlighted={targetPostId === entry.item.id}
            />
          ) : (
            <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
              <PollCardMobile
                poll={entry.item}
                isCurrent={isCurrent}
                handleAuthorityError={handleAuthorityError}
                onUpdate={(updated) => { if (isCurrent()) setPolls((prev) => prev.map((p) => (p.id === updated.id ? updated : p))); }}
                onVote={async (pollId, optionId) => {
                  if (!isCurrent() || !entry.item.canVote) return;
                  try {
                    setPolls((prev) =>
                      prev.map((p) =>
                        p.id === pollId ? { ...p, selectedOptionId: optionId, hasVoted: true } : p,
                      ),
                    );
                    const updated = await voteHubPoll(pollId, optionId);
                    if (isCurrent()) setPolls((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                  } catch {
                    if (isCurrent()) setPollError('Failed to vote');
                  }
                }}
                onEdit={entry.item.canManage ? () => {
                  if (!isCurrent()) return;
                  setEditingPoll(entry.item);
                  setPollVisible(true);
                } : undefined}
                onDelete={entry.item.canManage ? () => {
                  if (!isCurrent()) return;
                  Alert.alert('Delete poll', 'Are you sure you want to delete this poll?', [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: async () => {
                        if (!isCurrent()) return;
                        try {
                          await deleteHubPoll(entry.item.id);
                          if (isCurrent()) setPolls((prev) => prev.filter((p) => p.id !== entry.item.id));
                        } catch {
                          if (isCurrent()) setPollError('Failed to delete poll');
                        }
                      },
                    },
                  ]);
                } : undefined}
              />
            </View>
          )
        }
        ListHeaderComponent={
          <>
            {listHeader()}
            {postsError ? <HelperText type="error" accessibilityLiveRegion="polite">{postsError}</HelperText> : null}
            {pollsError && pollsError !== postsError ? <HelperText type="error" accessibilityLiveRegion="polite">{pollsError}</HelperText> : null}
            {postsError || pollsError ? (
              <Button mode="text" disabled={loading || pollsLoading || refreshing} onPress={onRefresh}>
                Retry loading feed
              </Button>
            ) : null}
            {pollError ? <HelperText type="error">{pollError}</HelperText> : null}
          </>
        }
        ListFooterComponent={renderFooter}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={
          (loading || pollsLoading) ? (
            <View style={{ padding: 16, alignItems: 'center' }}>
              <ActivityIndicator />
            </View>
          ) : postsError || pollsError ? undefined : (
            <View style={{ padding: 16 }}>
              <Text style={{ color: colors.textSubtle }}>No posts yet.</Text>
            </View>
          )
        }
        contentContainerStyle={{ paddingTop: header ? HEADER_EXPANDED + 16 : 8, paddingBottom: 24 }}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: false }
        )}
        scrollEventThrottle={16}
      />

      <PostComposer
        visible={composerVisible}
        onDismiss={() => { setComposerVisible(false); setEditing(null); }}
        scope={scope}
        onSaved={async (post, mode) => {
          if (!isCurrent()) return;
          setPosts((prev) => {
            if (mode === 'edit') {
              return prev.map((item) => (item.id === post.id ? post : item));
            }
            const withoutDuplicate = prev.filter((item) => item.id !== post.id);
            return [post, ...withoutDuplicate];
          });
          await onRefresh();
        }}
        editing={editing || undefined}
      />
      <PollComposer
        visible={pollVisible}
        onDismiss={() => {
          setPollVisible(false);
          setEditingPoll(null);
        }}
        scope={scope}
        onSaved={onRefresh}
        editing={editingPoll || undefined}
      />

      <Portal>
        <Modal
          visible={!!commentPost}
          onDismiss={closeComments}
          contentContainerStyle={commentModalStyles.container}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text variant="titleMedium">Comments</Text>
            <IconButton icon="close" onPress={closeComments} />
          </View>
          <ScrollView style={commentModalStyles.list} contentContainerStyle={{ paddingBottom: 12 }}>
            {commentsLoading ? (
              <View style={{ paddingVertical: 16, alignItems: 'center' }}>
                <ActivityIndicator />
              </View>
            ) : comments.length ? (
              <View style={{ gap: 8 }}>
                {buildCommentTree(comments).map((node) => renderCommentNode(node, 0))}
              </View>
            ) : commentError ? null : (
              <Text style={{ color: colors.textSubtle, marginVertical: 8 }}>No comments yet.</Text>
            )}
          </ScrollView>
        <Divider style={{ marginVertical: 8 }} />
        {!replyToId ? (
          <View style={{ gap: 8 }}>
            <TextInput
              mode="outlined"
              label={replyToId ? 'Reply' : 'Add a comment'}
              placeholder={editingCommentId ? 'Edit your comment' : replyToId ? 'Reply to comment' : 'Add a comment'}
              value={commentDraft}
              onChangeText={setCommentDraft}
              multiline
              style={{ marginBottom: 4 }}
            />
            {commentError ? <HelperText type="error">{commentError}</HelperText> : null}
            <Button
              mode="contained"
              onPress={async () => {
                if (!commentPost || !ownsComment() || !commentDraft.trim()) return;
                setCommentsLoading(true);
                try {
                  const payload = { body: commentDraft.trim(), parentComment: replyToId || null } as any;
                  const created = editingCommentId
                    ? await updateHubComment(commentPost.id, editingCommentId, payload)
                    : await createHubComment(commentPost.id, payload);
                  if (!ownsComment()) return;
                  setComments((prev) => editingCommentId
                    ? prev.map((c) => (c.id === editingCommentId ? created : c))
                    : [...prev, { ...created, post: commentPost.id }]);
                  setCommentDraft('');
                  setEditingCommentId(null);
                  setReplyToId(null);
                  onRefresh();
                } catch {
                  if (ownsComment()) setCommentError('Failed to add comment');
                } finally {
                  if (ownsComment()) setCommentsLoading(false);
                }
              }}
            >
              Post comment
            </Button>
          </View>
        ) : null}
        </Modal>
      </Portal>
    </View>
  );
}

const feedStyles = StyleSheet.create({
  headerContainer: {
    width: '100%',
    backgroundColor: colors.brandNavy,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
  headerImage: { width: '100%', height: '100%', position: 'absolute', top: 0, left: 0 },
  coverOrbit: {
    width: 270, height: 174, borderRadius: 150, position: 'absolute', top: -98, right: -62,
    backgroundColor: 'rgba(181,154,247,0.25)', transform: [{ rotate: '-24deg' }],
  },
  coverArc: {
    width: 306, height: 198, borderRadius: 160, position: 'absolute', top: -97, right: -54,
    borderWidth: 1, borderColor: 'rgba(148,232,240,0.48)', transform: [{ rotate: '-28deg' }],
  },
  coverDot: {
    width: 10, height: 10, borderRadius: radius.pill, position: 'absolute', top: 61, right: 69,
    borderWidth: 2, borderColor: themed('#9DE8F0', colors.border), backgroundColor: '#007486',
  },
  headerControl: { margin: 0, minWidth: touch.min, minHeight: touch.min },
  headerTopRow: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroOverlay: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    gap: 6,
  },
  heroTitle: { color: '#FFFFFF', fontSize: 25, fontFamily: font.outfit.semiBold, letterSpacing: -0.25 },
  heroSubtitle: { color: '#EBE7FC', fontSize: 14, lineHeight: 20 },
  barTitleContainer: {
    position: 'absolute',
    bottom: 10,
    left: 16,
    right: 16,
  },
  barTitle: { color: 'white', fontWeight: '700', fontSize: 16 },
});

const pollStyles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: colors.surfaceBg,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 1,
  },
  question: { fontWeight: '700', color: colors.textStrong, marginBottom: 8 },
  option: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 10,
    padding: 10,
    marginBottom: 6,
    backgroundColor: colors.surfaceMuted,
  },
  optionSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoftBg },
  optionLabel: { fontWeight: '600', color: colors.textStrong },
  optionMeta: { color: colors.textSubtle, marginTop: 2, fontSize: 12 },
});

const commentModalStyles = StyleSheet.create({
  container: {
    backgroundColor: colors.surfaceBg,
    margin: 16,
    padding: 16,
    borderRadius: 12,
    maxHeight: '85%',
    minHeight: 260,
  },
  list: { maxHeight: '65%' },
});
