import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Avatar, Box, Button, Dialog, DialogContent, DialogTitle, IconButton, InputAdornment, Paper, Stack, Tab, Tabs, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import { Building2, Globe, Hash, Lock, Search, Settings, ShieldCheck, Store, Users, X } from 'lucide-react';
import type { HubGroupMemberOption } from '../../../../types/hub';
import DashboardContentState from '../../../../components/dashboard/DashboardContentState';
import { EMPLOYMENT_LABELS, initialsOf, roleLabel } from '../../../../components/social/socialFormat';
import { getMemberDisplayName } from './hubUtils';
import { Pill } from '../../../../components/ui/Pill';

/** A member of a hub space; `isAdmin` is set where the API says who manages the space (groups). */
export type HubPerson = HubGroupMemberOption & { isAdmin?: boolean };

export type HubSpaceKind = 'pharmacy' | 'organization' | 'group' | 'platform';
type TabKey = 'discussion' | 'about';

const KIND_ICON: Record<HubSpaceKind, ReactNode> = {
  pharmacy: <Store size={23} />,
  organization: <Building2 size={23} />,
  group: <Hash size={23} />,
  platform: <Globe size={23} />,
};

const cardSx = { borderRadius: 'var(--ct-card-radius)', borderColor: 'var(--ct-border-color)', bgcolor: 'var(--ct-surface-bg)' } as const;

export interface HubSpaceProps {
  kind: HubSpaceKind;
  name: string;
  /** Small line above the name, e.g. "Pharmacy hub" or "Group in Smoke Pharmacy". */
  eyebrow: string;
  /** Who can see this space, e.g. "Private to your team". */
  privacy: string;
  isPublic?: boolean;
  coverImage?: string | null;
  about?: string | null;
  aboutFallback: string;
  /** Loads the people in this space; omitted for platform hubs. */
  membersLoader?: () => Promise<HubPerson[]>;
  memberFilter?: (members: HubPerson[]) => HubPerson[];
  onOpenSettings?: () => void;
  settingsLabel?: string;
  /** Extra controls next to settings (e.g. a group menu). */
  actions?: ReactNode;
  /** Extra pills beside the name (e.g. "Created by you"). */
  badges?: ReactNode;
  aboutFacts?: Array<{ label: string; value: ReactNode }>;
  /** Called with the member count once members load (shown beside the space in the hub menu). */
  onMemberCount?: (count: number) => void;
  /** The discussion feed. */
  children: ReactNode;
}

function MemberAvatar({ member, size = 40 }: { member: HubPerson; size?: number }) {
  const name = getMemberDisplayName(member);
  return (
    <Avatar
      src={member.profilePhotoUrl || undefined}
      alt={name}
      sx={{ width: size, height: size, fontSize: Math.round(size * 0.36), fontWeight: 600, bgcolor: 'var(--ct-tone-violet-bg)', color: 'var(--ct-tone-violet-fg)' }}
    >
      {initialsOf(null, null, name)}
    </Avatar>
  );
}

const memberSubtitle = (member: HubPerson) =>
  [roleLabel(member.role) || null, member.jobTitle && member.jobTitle.toLowerCase() !== roleLabel(member.role).toLowerCase() ? member.jobTitle : null, member.employmentType ? EMPLOYMENT_LABELS[member.employmentType] : null]
    .filter(Boolean)
    .join(' · ');

// A compact edition of the ChemistTasker orbit. The threads and small conversation
// marks live inside the cover, not between the visitor and the discussion.
function CommunityCoverArt() {
  return (
    <Box component="svg" aria-hidden="true" focusable="false" viewBox="0 0 296 148" preserveAspectRatio="xMidYMid slice"
      sx={{ position: 'absolute', inset: '0 0 0 auto', width: { xs: '47%', sm: '45%' }, maxWidth: 320, height: '100%',
        color: '#BFB0FF', pointerEvents: 'none', opacity: { xs: 0.77, sm: 0.94 },
        maskImage: 'linear-gradient(to right, transparent, #000 30%)' }}>
      <path fill="#6965E4" fillOpacity=".48" d="M148-35c90-28 169 29 168 98-1 65-45 109-110 104-50-4-54-43-87-64-33-21-59-29-62-58-3-33 35-63 91-80Z"/>
      <path fill="#187FC8" fillOpacity=".68" d="M306 65c-32-6-64-15-94-3-30 13-36 48-66 58-34 11-65-12-98 3L33 154h278Z"/>
      <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeOpacity=".74">
        <path d="M19 132C95 147 125 92 158 65c47-40 82-43 138-32M51 151c72-13 83-37 120-63 39-28 78-27 125-20M121 6c27-14 58-14 86-5s52 29 89 22"/>
        <path d="M191 41h24a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7h-13l-9 7v-7h-2a7 7 0 0 1-7-7V48a7 7 0 0 1 7-7Zm51 42h19a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-2v6l-8-6h-9a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6Z"/>
        <path d="M191 50h18m-18 6h12m45 35h11m-11 5h7"/>
      </g>
      <g fill="#AFE9FF"><circle cx="159" cy="65" r="2.8"/><circle cx="171" cy="88" r="2"/><circle cx="82" cy="132" r="2.6"/><circle cx="260" cy="31" r="2.6"/></g>
      <g fill="none" stroke="#D7C7FF" strokeWidth="1.1" strokeOpacity=".9"><path d="M270 11v9m-4.5-4.5h9M227 114v8m-4-4h8"/></g>
    </Box>
  );
}

/** One discussion-first layout for platform, pharmacy, organisation and group covers. */
export default function HubSpace({
  kind,
  name,
  eyebrow,
  privacy,
  isPublic = false,
  coverImage,
  about,
  aboutFallback,
  membersLoader,
  memberFilter,
  onOpenSettings,
  settingsLabel = 'Edit profile',
  actions,
  badges,
  aboutFacts = [],
  onMemberCount,
  children,
}: HubSpaceProps) {
  const [tab, setTab] = useState<TabKey>('discussion');
  const tabId = useId();
  const [coverFailed, setCoverFailed] = useState(false);
  const [members, setMembers] = useState<HubPerson[]>([]);
  const [membersOpen, setMembersOpen] = useState(false);
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [membersState, setMembersState] = useState<'idle' | 'loading' | 'ready' | 'error'>(membersLoader ? 'loading' : 'idle');
  const [memberQuery, setMemberQuery] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { setCoverFailed(false); }, [coverImage]);

  useEffect(() => {
    if (!membersLoader) { setMembersState('idle'); setMembers([]); return; }
    let active = true;
    setMembersState('loading');
    membersLoader()
      .then((list) => {
        if (!active) return;
        const filtered = memberFilter ? memberFilter(list) : list;
        const sorted = [...filtered].sort((a, b) =>
          Number(Boolean(b.isAdmin)) - Number(Boolean(a.isAdmin)) ||
          Number(Boolean(b.isOwnPharmacy)) - Number(Boolean(a.isOwnPharmacy)) ||
          getMemberDisplayName(a).localeCompare(getMemberDisplayName(b)));
        setMembers(sorted);
        setMembersState('ready');
        onMemberCount?.(sorted.length);
      })
      .catch(() => { if (active) setMembersState('error'); });
    return () => { active = false; };
  }, [membersLoader, memberFilter, attempt]);

  const aboutText = (about || '').trim();
  const hasMembers = Boolean(membersLoader);
  const memberCountText = membersState === 'ready' ? `${members.length} ${members.length === 1 ? 'member' : 'members'}` : null;
  const showCover = Boolean(coverImage) && !coverFailed;
  const visibleMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    return q ? members.filter((m) => getMemberDisplayName(m).toLowerCase().includes(q)) : members;
  }, [members, memberQuery]);

  const admins = visibleMembers.filter((m) => m.isAdmin);
  const others = visibleMembers.filter((m) => !m.isAdmin);
  const seeMembers = hasMembers ? (
    <Button size="small" startIcon={<Users size={16} />} onClick={() => setMembersOpen(true)} sx={{ minHeight: 44, px: 1 }}>
      {memberCountText ? `See ${memberCountText}` : 'See members'}
    </Button>
  ) : null;

  const settingsButton = onOpenSettings ? (
    <Button variant="outlined" onClick={onOpenSettings} startIcon={<Settings size={16} />} sx={{ minHeight: 44 }}>
      {settingsLabel}
    </Button>
  ) : null;



  return (
    <Box sx={{ width: '100%', maxWidth: 820, mx: 'auto' }}>
      <Paper variant="outlined" sx={{ ...cardSx, overflow: 'hidden', mb: { xs: 1.5, md: 2 } }}>
        {showCover && (
          <Box component="img" src={coverImage!} alt="" onError={() => setCoverFailed(true)}
            sx={{ width: '100%', height: { xs: 72, md: 112 }, objectFit: 'cover', display: 'block' }} />
        )}
        <Box sx={{
          position: 'relative', isolation: 'isolate', px: { xs: 1.75, md: 2.5 },
          pt: { xs: 1.75, md: 2.25 }, pb: 1.5, color: showCover ? 'var(--ct-text-primary)' : '#F4F0FF',
          background: showCover ? 'var(--ct-surface-bg)' : kind === 'platform'
            ? 'linear-gradient(108deg, #09163E 0%, #221654 61%, #433097 100%)'
            : 'linear-gradient(108deg, #0C244A 0%, #172753 62%, #343480 100%)',
        }}>
          {!showCover && <CommunityCoverArt />}
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.25} alignItems={{ md: 'center' }} justifyContent="space-between" sx={{ position: 'relative' }}>
            <Stack direction="row" spacing={{ xs: 1.25, md: 1.75 }} alignItems="flex-start" sx={{ minWidth: 0 }}>
              <Box
                aria-hidden
                sx={{
                  width: { xs: 40, md: 48 }, height: { xs: 40, md: 48 }, flexShrink: 0,
                  borderRadius: 2, bgcolor: showCover ? 'var(--ct-tone-violet-bg)' : '#E7DEFF',
                  color: showCover ? 'var(--ct-tone-violet-fg)' : '#3C18A8',
                  display: 'grid', placeItems: 'center',
                }}
              >
                {KIND_ICON[kind]}
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600, color: showCover ? 'var(--ct-text-secondary)' : '#E0D5FF', fontSize: 13, overflowWrap: 'anywhere' }}>
                  {eyebrow}
                </Typography>
                <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography component="h1" tabIndex={-1} sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 500, fontSize: { xs: 24, md: 28 }, lineHeight: 1.2, color: 'inherit', overflowWrap: 'anywhere', '&:focus-visible': { outline: showCover ? '2px solid var(--ct-accent-strong)' : '2px solid #BBE7FF', outlineOffset: 3, borderRadius: 1 } }}>
                    {name}
                  </Typography>
                  {badges}
                </Stack>
                <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5, color: showCover ? 'var(--ct-text-secondary)' : '#F2ECFF' }}>
                  <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
                    {isPublic ? <Globe size={15} aria-hidden style={{ flexShrink: 0 }} /> : <Lock size={15} aria-hidden style={{ flexShrink: 0 }} />}
                    <Typography variant="body2" sx={{ color: 'inherit', overflowWrap: 'anywhere' }}>{privacy}</Typography>
                  </Stack>
                  {hasMembers && memberCountText && (
                    <Button size="small" onClick={() => setMembersOpen(true)} sx={{ minHeight: 44, px: 0.75,
                      ...(!showCover && { color: '#F7F2FF', textDecoration: 'underline', textUnderlineOffset: '0.17em' }) }}>
                      {memberCountText}
                    </Button>
                  )}
                </Stack>
              </Box>
            </Stack>
            {(settingsButton || actions) && (
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap
                sx={showCover ? undefined : {
                  '& .MuiButton-root:not(:disabled), & .MuiIconButton-root:not(:disabled)': {
                    color: '#fff', borderColor: '#ADA6DC', backgroundColor: '#18214D',
                    '&:hover': { backgroundColor: '#29366A' },
                  },
                }}>
                {settingsButton}
                {actions}
              </Stack>
            )}
          </Stack>
        </Box>
        <Box sx={{ px: { xs: 1.75, md: 2.5 } }}>
          <Tabs
            value={tab}
            onChange={(_, value: TabKey) => setTab(value)}
            aria-label={`${name} sections`}
            variant="scrollable"
            allowScrollButtonsMobile
            sx={{ minHeight: 48, '& .MuiTab-root': { minHeight: 48, fontWeight: 600 } }}
          >
            <Tab id={`${tabId}-discussion-tab`} aria-controls={`${tabId}-discussion`} value="discussion" label="Discussion" />
            <Tab id={`${tabId}-about-tab`} aria-controls={`${tabId}-about`} value="about" label="About" />
          </Tabs>
        </Box>
      </Paper>

      <Box role="tabpanel" hidden={tab !== 'discussion'} id={`${tabId}-discussion`} aria-labelledby={`${tabId}-discussion-tab`} sx={{ minWidth: 0 }}>
        {tab === 'discussion' && children}
      </Box>

      <Dialog open={membersOpen} onClose={() => setMembersOpen(false)} fullScreen={phone} fullWidth maxWidth="sm" aria-labelledby="hub-members-title">
        <DialogTitle id="hub-members-title" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <span>Members{memberCountText ? ` · ${members.length}` : ''}</span>
          <IconButton aria-label="Close members" onClick={() => setMembersOpen(false)}><X size={18} /></IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <Box sx={{ px: 2.5, py: 1.75, position: 'sticky', top: 0, zIndex: 1, bgcolor: 'var(--ct-surface-bg)', borderBottom: '1px solid var(--ct-border-color)' }}>
            <TextField
              size="small"
              fullWidth
              placeholder="Find a member"
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
              inputProps={{ 'aria-label': 'Find a member' }}
              InputProps={{ startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment> }}
            />
          </Box>
          {membersState === 'loading' && <Box sx={{ p: 2.5 }}><DashboardContentState compact kind="loading" title="Loading members" /></Box>}
          {membersState === 'error' && <Box sx={{ p: 2.5 }}><DashboardContentState compact kind="error" title="We couldn't load the members" description="Check your connection and try again." actionLabel="Try again" onAction={() => setAttempt((n) => n + 1)} /></Box>}
          {membersState === 'ready' && visibleMembers.length === 0 && (
            <Box sx={{ p: 2.5 }}><DashboardContentState compact kind="empty" icon={<Users size={24} />} title={members.length ? 'No one matches' : 'No members yet'} description={members.length ? 'Try another name.' : 'People appear here once they join.'} /></Box>
          )}
          {membersState === 'ready' && [
            { key: 'admins', title: 'Admins', hint: 'Manage this space and its posts.', list: admins },
            { key: 'members', title: admins.length ? 'Members' : '', hint: '', list: others },
          ].filter((section) => section.list.length > 0).map((section) => (
            <Box key={section.key} component="section" aria-label={section.title || 'Members'} sx={{ px: 2.5, py: 1.5, '& + section': { borderTop: '1px solid var(--ct-border-color)' } }}>
              {section.title && (
                <Box sx={{ mb: 1 }}>
                  <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, color: 'var(--ct-text-primary)' }}>
                    {section.title} <Box component="span" sx={{ fontWeight: 500, color: 'var(--ct-text-secondary)' }}>{section.list.length}</Box>
                  </Typography>
                  {section.hint && <Typography variant="caption" sx={{ color: 'var(--ct-text-secondary)' }}>{section.hint}</Typography>}
                </Box>
              )}
              <Stack spacing={1.25}>
                {section.list.map((m) => (
                  <Stack key={m.membershipId} direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
                    <MemberAvatar member={m} size={44} />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
                        <Typography noWrap sx={{ fontWeight: 600, color: 'var(--ct-text-primary)' }}>{getMemberDisplayName(m)}</Typography>
                        {m.isAdmin && <Pill tone="violet" icon={<ShieldCheck />} label="Admin" />}
                      </Stack>
                      <Typography variant="body2" noWrap sx={{ color: 'var(--ct-text-secondary)' }}>
                        {[memberSubtitle(m), kind !== 'pharmacy' ? m.pharmacyName : null].filter(Boolean).join(' · ')}
                      </Typography>
                    </Box>
                  </Stack>
                ))}
              </Stack>
            </Box>
          ))}
        </DialogContent>
      </Dialog>

      <Box role="tabpanel" tabIndex={0} hidden={tab !== 'about'} id={`${tabId}-about`} aria-labelledby={`${tabId}-about-tab`}>
        {tab === 'about' && (
          <Paper variant="outlined" sx={{ ...cardSx, p: { xs: 2.25, md: 3 } }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
              <Typography component="h2" sx={{ fontFamily: 'var(--ct-font-display)', fontWeight: 500, fontSize: 22, color: 'var(--ct-text-primary)' }}>About</Typography>
            </Stack>
            <Typography sx={{ mt: 1.5, color: aboutText ? 'var(--ct-text-primary)' : 'var(--ct-text-secondary)', whiteSpace: 'pre-line', lineHeight: 1.65 }}>
              {aboutText || aboutFallback}
            </Typography>
            <Box component="dl" sx={{ mt: 2.5, mb: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '160px 1fr' }, rowGap: 1.25, columnGap: 2 }}>
              <Typography component="dt" variant="body2" sx={{ color: 'var(--ct-text-secondary)' }}>Who can see it</Typography>
              <Typography component="dd" variant="body2" sx={{ m: 0, color: 'var(--ct-text-primary)', display: 'flex', alignItems: 'center', gap: 0.75 }}>
                {isPublic ? <Globe size={15} aria-hidden /> : <Lock size={15} aria-hidden />} {privacy}
              </Typography>
              {hasMembers && (
                <>
                  <Typography component="dt" variant="body2" sx={{ color: 'var(--ct-text-secondary)', alignSelf: 'center' }}>Members</Typography>
                  <Box component="dd" sx={{ m: 0, ml: -1 }}>{seeMembers}</Box>
                </>
              )}
              {aboutFacts.map((fact) => (
                <Box key={fact.label} sx={{ display: 'contents' }}>
                  <Typography component="dt" variant="body2" sx={{ color: 'var(--ct-text-secondary)' }}>{fact.label}</Typography>
                  <Typography component="dd" variant="body2" sx={{ m: 0, color: 'var(--ct-text-primary)' }}>{fact.value}</Typography>
                </Box>
              ))}
            </Box>
          </Paper>
        )}
      </Box>
    </Box>
  );
}
