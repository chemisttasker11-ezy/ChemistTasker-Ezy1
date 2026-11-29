'use client';

// Talent filters, shared by the Vite dashboard and the Next public site. Each app owns its data and filtering;
// both show the shared skill symbols (renderSkillIcon can override them).
import React, { useEffect, useRef, useState } from 'react';
import { Box, Button, Collapse, IconButton, InputAdornment, Stack, TextField, Typography } from '@mui/material';
import skillsRegistry from '@chemisttasker/shared-core/skills_registry.json';
import { findSkill, skillLabel, softwareSubgroups, type TalentFilters } from '@chemisttasker/shared-core';
import { SkillSymbol } from '@chemisttasker/shared-ui/SkillGlyph';
import {
  CommuteOutlined as CommuteIcon,
  ExpandLess as ExpandLessIcon,
  ExpandMore as ExpandMoreIcon,
  SchoolOutlined as SchoolIcon,
  Search as SearchIcon,
} from '@mui/icons-material';
import { FilterChip, FilterChips, FilterSection, FiltersHeader, filterColors as c } from '../filterParts';

export type TalentFilterState = TalentFilters;

export const EMPTY_TALENT_FILTERS: TalentFilterState = {
  search: '', roles: [], workTypes: [], states: [], skills: [],
  willingToTravel: false, placementSeeker: false, availabilityStart: null, availabilityEnd: null,
};

const toggleList = (list: string[], value: string) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

export default function TalentFiltersSidebar({
  filters,
  onChange,
  hideSearch = false,
  allowSaved = true,
  roleOptions,
  stateOptions,
  workTypeOptions,
  roleSkillOptions,
  softwareOptions,
  expandedRoleSkills,
  onToggleRoleSkillExpand,
  renderSkillIcon,
}: {
  filters: TalentFilterState;
  onChange: (next: TalentFilterState) => void;
  hideSearch?: boolean;
  allowSaved?: boolean;
  roleOptions: string[];
  stateOptions: string[];
  workTypeOptions: string[];
  roleSkillOptions: Record<string, string[]>;
  softwareOptions: string[];
  expandedRoleSkills: Record<string, boolean>;
  onToggleRoleSkillExpand: (role: string) => void;
  renderSkillIcon?: (skill: string) => React.ReactNode;
}) {
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const locationRequest = useRef(0);
  const locationPending = useRef(false);
  const latest = useRef({ filters, onChange });
  latest.current = { filters, onChange };
  useEffect(() => () => { locationRequest.current += 1; locationPending.current = false; }, []);
  const locate = () => {
    if (locationPending.current) return;
    if (!navigator.geolocation) { setLocationError('Location is unavailable in this browser.'); return; }
    const request = ++locationRequest.current;
    locationPending.current = true;
    setLocating(true); setLocationError('');
    navigator.geolocation.getCurrentPosition(position => {
      if (locationRequest.current !== request) return;
      locationPending.current = false; setLocating(false);
      latest.current.onChange({ ...latest.current.filters,
        originLatitude: position.coords.latitude, originLongitude: position.coords.longitude,
        originLabel: 'Current location', maxDistanceKm: latest.current.filters.maxDistanceKm || '25' });
    }, () => {
      if (locationRequest.current !== request) return;
      locationPending.current = false; setLocating(false); setLocationError('Location could not be read. Check browser permission and retry.');
    }, { timeout: 15000, maximumAge: 300000 });
  };
  const icon = (skill: string) => renderSkillIcon ? renderSkillIcon(skill) : <SkillSymbol skill={skill} size={18} />;
  const active = filters.roles.length + filters.workTypes.length + filters.states.length + filters.skills.length
    + (filters.willingToTravel ? 1 : 0) + (filters.placementSeeker ? 1 : 0)
    + (filters.availabilityStart || filters.availabilityEnd ? 1 : 0)
    + (filters.savedOnly ? 1 : 0) + (filters.minHourlyRate || filters.maxHourlyRate ? 1 : 0)
    + (filters.maxDistanceKm && filters.originLatitude != null ? 1 : 0);
  const toggleSkill = (skill: string) => onChange({ ...filters, skills: toggleList(filters.skills, skill) });

  return (
    <Box sx={{ px: { xs: 2, sm: 2.25 }, py: 2, width: '100%', minWidth: 0 }}>
      <FiltersHeader active={active} onClearAll={() => {
        locationRequest.current += 1; locationPending.current = false; setLocating(false);
        onChange(EMPTY_TALENT_FILTERS);
      }} />

      {!hideSearch && (
        <TextField
          fullWidth
          size="small"
          label="Search talent"
          placeholder="Role, suburb or skill"
          value={filters.search}
          onChange={(event) => onChange({ ...filters, search: event.target.value })}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
          sx={{ mb: 1.5 }}
        />
      )}

      <FilterChips>
        {allowSaved && <FilterChip selected={Boolean(filters.savedOnly)} onClick={() => onChange({ ...filters, savedOnly: !filters.savedOnly })}>
          Saved cards
        </FilterChip>}
        <FilterChip selected={filters.willingToTravel} onClick={() => onChange({ ...filters, willingToTravel: !filters.willingToTravel })} icon={<CommuteIcon />}>
          Open to travel
        </FilterChip>
        <FilterChip selected={filters.placementSeeker} onClick={() => onChange({ ...filters, placementSeeker: !filters.placementSeeker })} icon={<SchoolIcon />}>
          Students & interns seeking placements
        </FilterChip>
      </FilterChips>

      <FilterSection idPrefix="talent-filter" title="Distance">
        <Stack spacing={1}>
          <Button size="small" variant="outlined" onClick={locate} disabled={locating}>
            {locating ? 'Finding location…' : filters.originLatitude != null ? 'Update current location' : 'Use my current location'}
          </Button>
          {locationError && <Typography role="alert" color="error" variant="caption">{locationError}</Typography>}
          <TextField label="Within kilometres" type="number" size="small" fullWidth
            value={filters.maxDistanceKm ?? ''} disabled={filters.originLatitude == null}
            inputProps={{ min: 1, max: 2000 }}
            onChange={event => onChange({ ...filters, maxDistanceKm: event.target.value || null })}
            helperText="Uses saved candidate locations. Cards without a location are excluded when active." />
          {filters.originLatitude != null && <Button size="small" onClick={() => {
            locationRequest.current += 1; locationPending.current = false; setLocating(false);
            onChange({ ...filters, originLatitude: null, originLongitude: null, maxDistanceKm: null, originLabel: '' });
          }}>Clear distance</Button>}
        </Stack>
      </FilterSection>

      <FilterSection idPrefix="talent-filter" title="Weekday hourly preference">
        <Stack spacing={1}>
          <TextField label="Minimum $/hour" type="number" size="small" value={filters.minHourlyRate ?? ''}
            inputProps={{ min: 0, step: '0.01' }} onChange={event => onChange({ ...filters, minHourlyRate: event.target.value || null })} />
          <TextField label="Maximum $/hour" type="number" size="small" value={filters.maxHourlyRate ?? ''}
            inputProps={{ min: 0, step: '0.01' }} onChange={event => onChange({ ...filters, maxHourlyRate: event.target.value || null })}
            helperText="Matches the worker's saved weekday preference, where provided. Booking terms are agreed separately." />
        </Stack>
      </FilterSection>

      <FilterSection idPrefix="talent-filter" title="Role">
        <Stack spacing={1}>
          <FilterChips>
            {roleOptions.map((role) => (
              <FilterChip key={role} selected={filters.roles.includes(role)} onClick={() => onChange({ ...filters, roles: toggleList(filters.roles, role) })}>{role}</FilterChip>
            ))}
          </FilterChips>
          {roleOptions.filter((role) => (roleSkillOptions[role] || []).length > 0).map((role) => {
            const expanded = expandedRoleSkills[role] ?? false;
            return (
              <Box key={role} sx={{ minWidth: 0 }}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 0.5 }}>
                  <Box component="span" sx={{ fontSize: 13, color: c.muted }}>{role} skills</Box>
                  <IconButton
                    type="button"
                    size="small"
                    onClick={() => onToggleRoleSkillExpand(role)}
                    aria-label={(expanded ? 'Hide' : 'Show') + ' skills for ' + role}
                    aria-expanded={expanded}
                    sx={{ width: 36, height: 36, color: c.muted }}
                  >
                    {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                  </IconButton>
                </Stack>
                <Collapse in={expanded} timeout="auto" unmountOnExit>
                  <Box sx={{ pb: 0.75 }}>
                    <FilterChips>
                      {roleSkillOptions[role].map((skill) => (
                        <FilterChip key={skill} selected={filters.skills.includes(skill)} onClick={() => toggleSkill(skill)} icon={icon(skill)}>{skillLabel(skillsRegistry as any, skill)}</FilterChip>
                      ))}
                    </FilterChips>
                  </Box>
                </Collapse>
              </Box>
            );
          })}
        </Stack>
      </FilterSection>

      {softwareOptions.length > 0 && (
        <FilterSection idPrefix="talent-filter" title="Software">
          <Stack spacing={1}>
            {softwareSubgroups(skillsRegistry as any).map((category) => {
              const inCategory = softwareOptions.filter((skill) => (findSkill(skillsRegistry as any, skill) as any)?.subgroup === category);
              if (!inCategory.length) return null;
              return (
                <Box key={category} role="group" aria-label={category}>
                  <Box component="span" sx={{ display: 'block', px: 0.5, mb: 0.5, fontSize: 12, fontWeight: 600, color: c.muted }}>{category}</Box>
                  <FilterChips>
                    {inCategory.map((skill) => (
                      <FilterChip key={skill} selected={filters.skills.includes(skill)} onClick={() => toggleSkill(skill)} icon={icon(skill)}>{skillLabel(skillsRegistry as any, skill)}</FilterChip>
                    ))}
                  </FilterChips>
                </Box>
              );
            })}
          </Stack>
        </FilterSection>
      )}

      <FilterSection idPrefix="talent-filter" title="Engagement type">
        <FilterChips>
          {workTypeOptions.map((type) => (
            <FilterChip key={type} selected={filters.workTypes.includes(type)} onClick={() => onChange({ ...filters, workTypes: toggleList(filters.workTypes, type) })}>{type}</FilterChip>
          ))}
        </FilterChips>
      </FilterSection>

      <FilterSection idPrefix="talent-filter" title="Availability dates">
        <Stack spacing={1.25}>
          <TextField
            label="Start date"
            type="date"
            size="small"
            fullWidth
            value={filters.availabilityStart ?? ''}
            onChange={(event) => onChange({ ...filters, availabilityStart: event.target.value || null })}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            label="End date"
            type="date"
            size="small"
            fullWidth
            value={filters.availabilityEnd ?? ''}
            inputProps={{ min: filters.availabilityStart ?? undefined }}
            onChange={(event) => onChange({ ...filters, availabilityEnd: event.target.value || null })}
            InputLabelProps={{ shrink: true }}
          />
        </Stack>
      </FilterSection>

      {stateOptions.length > 0 && (
        <FilterSection idPrefix="talent-filter" title="Location">
          <FilterChips>
            {stateOptions.map((state) => (
              <FilterChip key={state} selected={filters.states.includes(state)} onClick={() => onChange({ ...filters, states: toggleList(filters.states, state) })}>{state}</FilterChip>
            ))}
          </FilterChips>
        </FilterSection>
      )}
    </Box>
  );
}
