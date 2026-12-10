import {
  Box,
  Drawer,
  FormControl,
  IconButton,
  InputLabel,
  ListItemButton,
  MenuItem,
  Select,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import BusinessCenterIcon from '@mui/icons-material/BusinessCenter';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import GroupIcon from '@mui/icons-material/Group';
import HomeIcon from '@mui/icons-material/Home';
import TagIcon from '@mui/icons-material/Tag';
import type { ReactNode } from 'react';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';

import type {
  HubChemistTaskerHub,
  HubGroup,
  HubOrganization,
  HubPharmacy,
} from '../../../../types/hub';

type HubViewType = 'home' | 'orgHome' | 'group' | 'orgGroup' | 'platformHome';

interface InternalSidebarProps {
  isOpen: boolean;
  toggleSidebar: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
  chemisttaskerHubs: HubChemistTaskerHub[];
  pharmacies: HubPharmacy[];
  selectedPharmacyId: number | null;
  onPharmacyChange: (id: number) => void;
  communityGroups: HubGroup[];
  organizationGroups: HubGroup[];
  activeOrganization?: HubOrganization | null;
  selectedViewId: number | string;
  selectedViewType: HubViewType;
  onSelectView: (view: {
    type: HubViewType;
    id: number | string;
  }) => void;
  canCreateCommunityGroup: boolean;
  canCreateOrganizationGroup: boolean;
  onRequestCreateCommunityGroup: () => void;
  onRequestCreateOrganizationGroup: () => void;
  /** Member counts reported by loaded spaces, keyed "pharmacy:<id>" / "org:<id>". */
  memberCounts?: Record<string, number>;
}

const membersText = (count?: number | null) => (count == null ? undefined : `${count} ${count === 1 ? 'member' : 'members'}`);
const AUDIENCE_TEXT: Record<string, string> = { ALL: 'Everyone', PUBLIC: 'Everyone', OWNER: 'Owners', PHARMACIST: 'Pharmacists', INTERN: 'Interns', STAFF: 'Pharmacy team', OTHER_STAFF: 'Pharmacy team', EXPLORER: 'New to pharmacy' };

const toolSx = {
  width: 44, height: 44, flexShrink: 0, color: 'text.secondary',
  '&.Mui-focusVisible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: -3 },
};

const rowSx = (expanded: boolean) => ({
  width: '100%',
  m: 0,
  minHeight: 44,
  borderRadius: 1.5,
  textAlign: 'left',
  px: 1.25,
  gap: 1.25,
  justifyContent: expanded ? 'flex-start' : 'center',
  '&.Mui-selected, &.Mui-selected:hover': {
    bgcolor: 'var(--ct-tone-violet-bg)',
    color: 'var(--ct-accent-strong)',
  },
  '&.Mui-focusVisible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: -2 },
});

function NavigationSection({
  label, expanded, action, children,
}: {
  label: string;
  expanded: boolean;
  action?: { label: string; open: () => void };
  children: ReactNode;
}) {
  return (
    <Box component="section" aria-label={label}>
      {(expanded || action) && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: expanded ? 'space-between' : 'center', pl: expanded ? 1.25 : 0, minHeight: 28 }}>
          {expanded && <Typography variant="caption" color="text.secondary" fontWeight={600}>{label}</Typography>}
          {action && (
            <Tooltip title={action.label}>
              <IconButton onClick={action.open} aria-label={action.label} sx={toolSx}>
                <AddIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      )}
      {children}
    </Box>
  );
}

export function InternalSidebar({
  isOpen,
  toggleSidebar,
  mobileOpen,
  onMobileClose,
  chemisttaskerHubs,
  pharmacies,
  selectedPharmacyId,
  onPharmacyChange,
  communityGroups,
  organizationGroups,
  activeOrganization,
  selectedViewId,
  selectedViewType,
  onSelectView,
  canCreateCommunityGroup,
  canCreateOrganizationGroup,
  onRequestCreateCommunityGroup,
  onRequestCreateOrganizationGroup,
  memberCounts = {},
}: InternalSidebarProps) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const showExpandedContent = isMobile || isOpen;
  const activePharmacy = pharmacies.find((pharmacy) => pharmacy.id === selectedPharmacyId);
  const primaryOrganizationId = activeOrganization?.id;
  const showCommunityGroups = communityGroups.length > 0 || Boolean(activePharmacy && canCreateCommunityGroup);
  const showOrganisationGroups = organizationGroups.length > 0 || Boolean(activeOrganization && canCreateOrganizationGroup);
  const hasInternalSpaces = Boolean(pharmacies.length || primaryOrganizationId || showCommunityGroups || showOrganisationGroups);
  const desktopWidth = isOpen ? (hasInternalSpaces ? 256 : 216) : 68;
  const drawerWidth = isMobile ? 'min(20rem, calc(100% - 12px))' : desktopWidth;
  const collapseLabel = isOpen ? 'Collapse hub navigation' : 'Expand hub navigation';

  if (!hasInternalSpaces && !chemisttaskerHubs.length) return null;

  const row = (type: HubViewType, id: number | string, name: string, icon: ReactNode, description?: string) => {
    const current = selectedViewType === type && selectedViewId === id;
    return (
      <ListItemButton
        key={type + ':' + id}
        component="button"
        onClick={() => onSelectView({ type, id })}
        aria-label={showExpandedContent ? undefined : name}
        aria-current={current ? 'location' : undefined}
        title={showExpandedContent ? undefined : name}
        selected={current}
        sx={rowSx(showExpandedContent)}
      >
        <Box component="span" aria-hidden="true" sx={{ display: 'flex', flexShrink: 0, color: current ? 'inherit' : 'text.secondary' }}>
          {icon}
        </Box>
        {showExpandedContent && (
          <Box component="span" sx={{ display: 'block', minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography component="span" variant="body2" display="block" fontWeight={current ? 700 : 500}>{name}</Typography>
            {description && (
              <Typography
                component="span"
                variant="caption"
                display="block"
                sx={{ color: current ? 'var(--ct-tone-violet-fg)' : 'text.secondary' }}
              >
                {description}
              </Typography>
            )}
          </Box>
        )}
      </ListItemButton>
    );
  };

  return (
    <Drawer
      variant={isMobile ? 'temporary' : 'permanent'}
      open={isMobile ? mobileOpen : isOpen}
      onClose={isMobile ? onMobileClose : undefined}
      sx={{
        width: isMobile ? undefined : desktopWidth,
        flexShrink: 0,
        alignSelf: 'flex-start',
        display: isMobile ? undefined : 'block',
        [`& .MuiDrawer-paper`]: {
          width: drawerWidth,
          boxSizing: 'border-box',
          position: isMobile ? 'fixed' : 'relative',
          transition: isMobile
            ? undefined
            : theme.transitions.create('width', {
                duration: theme.transitions.duration.shorter,
              }),
          overflowX: 'hidden',
          overflowY: 'auto',
          boxShadow: isMobile ? 16 : 'none',
          borderRadius: isMobile ? 0 : 3,
          height: isMobile ? '100dvh' : 'auto',
          maxHeight: isMobile ? '100dvh' : 'min(70dvh, 640px)',
          margin: 0,
          border: isMobile ? 'none' : '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          display: 'flex',
          flexDirection: 'column',
        },
      }}
    >
      <Box
        component="nav"
        aria-label="Hubs and groups"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          boxSizing: 'border-box',
          p: isMobile ? 1.5 : 1,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            minHeight: 44,
            pl: showExpandedContent ? 1 : 0,
            gap: 1,
            width: '100%',
            flexShrink: 0,
          }}
        >
          {showExpandedContent && <Typography variant="subtitle2">Hubs and groups</Typography>}

          {isMobile ? (
            <Tooltip title="Close hub navigation">
              <IconButton onClick={onMobileClose} aria-label="Close hub navigation" sx={toolSx}>
                <CloseIcon />
              </IconButton>
            </Tooltip>
          ) : (
            <Tooltip title={collapseLabel}>
              <IconButton
                onClick={toggleSidebar}
                aria-label={collapseLabel}
                aria-expanded={isOpen}
                sx={{ ...toolSx, mx: isOpen ? 0 : 'auto' }}
              >
                {isOpen ? <ChevronLeftIcon /> : <ChevronRightIcon />}
              </IconButton>
            </Tooltip>
          )}
        </Box>

        <Box
          sx={{
            flexGrow: 1,
            width: '100%',
            display: 'grid',
            gap: 1,
          }}
        >
          {showExpandedContent && pharmacies.length > 0 && (
            <Box sx={{ px: 1, py: 0.5 }}>
              <PharmacySwitcher
                pharmacies={pharmacies}
                selectedId={activePharmacy?.id ?? null}
                onChange={onPharmacyChange}
              />
            </Box>
          )}
          {activePharmacy && row('home', activePharmacy.id, 'Pharmacy home', <HomeIcon fontSize="small" />,
            membersText(memberCounts['pharmacy:' + activePharmacy.id]))}

          {showCommunityGroups && (
            <NavigationSection
              label="Community groups"
              expanded={showExpandedContent}
              action={activePharmacy && canCreateCommunityGroup ? { label: 'Create community group', open: onRequestCreateCommunityGroup } : undefined}
            >
              {communityGroups.map((group) => row('group', group.id, group.name, <TagIcon fontSize="small" />, membersText(group.memberCount)))}
            </NavigationSection>
          )}

          {activeOrganization && row('orgHome', activeOrganization.id, 'Organisation home', <BusinessCenterIcon fontSize="small" />, activeOrganization.name)}

          {showOrganisationGroups && (
            <NavigationSection
              label="Organisation groups"
              expanded={showExpandedContent}
              action={activeOrganization && canCreateOrganizationGroup ? { label: 'Create organisation group', open: onRequestCreateOrganizationGroup } : undefined}
            >
              {organizationGroups.map((group) => row('orgGroup', group.id, group.name, <TagIcon fontSize="small" />, membersText(group.memberCount)))}
            </NavigationSection>
          )}

          {chemisttaskerHubs.length > 0 && (
            <NavigationSection label="ChemistTasker hubs" expanded={showExpandedContent}>
              {chemisttaskerHubs.map((hub) => row('platformHome', hub.key, hub.label, <GroupIcon fontSize="small" />,
                AUDIENCE_TEXT[hub.audienceType] ?? hub.audienceType.replace(/_/g, ' ').toLowerCase()))}
            </NavigationSection>
          )}
        </Box>
      </Box>
    </Drawer>
  );
}

interface PharmacySwitcherProps {
  pharmacies: HubPharmacy[];
  selectedId: number | null;
  onChange: (id: number) => void;
}

function PharmacySwitcher({ pharmacies, selectedId, onChange }: PharmacySwitcherProps) {
  const selected = pharmacies.find((p) => p.id === selectedId);

  return (
    <FormControl fullWidth size="small">
      <InputLabel id="pharmacy-select-label">Pharmacy</InputLabel>
      <Select
        labelId="pharmacy-select-label"
        value={selectedId ?? ''}
        label="Pharmacy"
        onChange={(e) => onChange(e.target.value as number)}
        renderValue={() => (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            <Box
              sx={{
                display: 'flex',
                height: 24,
                width: 24,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 1,
                bgcolor: 'primary.main',
                color: 'white',
                fontSize: '0.8rem',
                flexShrink: 0,
              }}
            >
              {selected?.name.charAt(0)}
            </Box>
            <Typography
              variant="body2"
              sx={{
                flexGrow: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                minWidth: 0,
              }}
            >
              {selected?.name}
            </Typography>
          </Box>
        )}
      >
        {pharmacies.map((pharmacy) => (
          <MenuItem key={pharmacy.id} value={pharmacy.id}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box
                sx={{
                  display: 'flex',
                  height: 24,
                  width: 24,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 1,
                  bgcolor: 'grey.200',
                  fontSize: '0.8rem',
                  flexShrink: 0,
                }}
              >
                {pharmacy.name.charAt(0)}
              </Box>
              <Typography variant="body2" sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{pharmacy.name}</Typography>
            </Box>
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
