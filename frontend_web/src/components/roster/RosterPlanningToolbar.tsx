import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  IconButton,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import UndoIcon from '@mui/icons-material/Undo';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import HowToRegIcon from '@mui/icons-material/HowToReg';
import CloseIcon from '@mui/icons-material/Close';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import PeopleAltIcon from '@mui/icons-material/PeopleAlt';
import ViewWeekIcon from '@mui/icons-material/ViewWeek';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import moment from 'moment';
import { formatPharmacyShiftInstant, rosterV2 } from '@chemisttasker/shared-core';
import RosterGridViews from './RosterGridViews';
import type { RosterPlanningToolbarProps, RosterPeriodData, ValidationResult, AcknowledgementData, RosterTemplateItem } from './RosterPlanningToolbar.model';
export type { RosterPlanningToolbarProps } from './RosterPlanningToolbar.model';
import RosterSafePublishButton from '../../features/workforce/RosterSafePublishButton';

export default function RosterPlanningToolbar({
  pharmacyId,
  calendarDate,
  onRosterUpdated,
  onNavigateWeek,
  activeViewMode,
  onViewModeChange,
}: RosterPlanningToolbarProps) {
  const [period, setPeriod] = useState<RosterPeriodData | null>(null);
  const [internalViewMode, setInternalViewMode] = useState<'CALENDAR' | 'STAFF' | 'STACKED'>('STAFF');
  const viewMode = activeViewMode ?? internalViewMode;

  const handleSetViewMode = (mode: 'CALENDAR' | 'STAFF' | 'STACKED') => {
    setInternalViewMode(mode);
    onViewModeChange?.(mode);
  };

  const [isLoading, setIsLoading] = useState(false);
  const [operationLoading, setActionLoading] = useState(false);
  const [ackLoading, setAckLoading] = useState(false);
  const actionLoading = operationLoading || ackLoading;
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Dialog States
  const [validationDialogOpen, setValidationDialogOpen] = useState(false);
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);

  const [ackReport, setAckReport] = useState<{ scope: string; data: AcknowledgementData } | null>(null);
  const [ackPeriod, setAckPeriod] = useState<{ scope: string; id: number } | null>(null);
  const periodReadGeneration = useRef(0);
  const pendingAckRead = useRef<symbol | null>(null);

  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  const [targetWeekDate, setTargetWeekDate] = useState<string>('');
  const [copyIncludeAssignments, setCopyIncludeAssignments] = useState(true);
  const [copyOverwrite, setCopyOverwrite] = useState(false);

  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [templateTab, setTemplateTab] = useState<'save' | 'apply'>('save');
  const [newTemplateName, setNewTemplateName] = useState('');
  const [templateIncludeUsers, setTemplateIncludeUsers] = useState(true);
  const [savedTemplates, setSavedTemplates] = useState<RosterTemplateItem[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [templateOverwrite, setTemplateOverwrite] = useState(false);

  const monday = moment(calendarDate).startOf('isoWeek');
  const sunday = moment(calendarDate).endOf('isoWeek');
  const mondayStr = monday.format('YYYY-MM-DD');

  const pharmacyWeek = `${pharmacyId ?? ''}:${mondayStr}`;
  const reportPeriodId = ackPeriod?.scope === pharmacyWeek && ackPeriod.id === period?.period_id &&
    period.status === 'PUBLISHED' ? ackPeriod.id : null;
  const ackScope = reportPeriodId === null ? null : `${pharmacyWeek}:${reportPeriodId}`;
  const ackData = ackReport?.scope === ackScope ? ackReport.data : null;
  const acknowledgementZone = typeof ackData?.pharmacy_timezone === 'string' ? ackData.pharmacy_timezone : null;

  useLayoutEffect(() => {
    return () => { periodReadGeneration.current += 1; };
  }, [pharmacyWeek]);

  useLayoutEffect(() => {
    setAckReport(null);
    setAckLoading(false);
    return () => { pendingAckRead.current = null; };
  }, [ackScope]);


  // Next Monday default for copy
  const nextMondayStr = moment(calendarDate).add(1, 'week').startOf('isoWeek').format('YYYY-MM-DD');

  // Load period data for the week
  const fetchPeriodData = useCallback(async () => {
    if (!pharmacyId) {
      setPeriod(null);
      return;
    }
    const generation = ++periodReadGeneration.current;
    setIsLoading(true);
    try {
      const result = await rosterV2.getPeriod(pharmacyId, mondayStr);
      if (generation !== periodReadGeneration.current) return;
      setPeriod(result);
      setAckPeriod(result.period_id != null && result.pharmacy_id === pharmacyId && result.week_start === mondayStr
        ? { scope: pharmacyWeek, id: result.period_id } : null);
    } catch (err: any) {
      if (generation !== periodReadGeneration.current) return;
      setAckPeriod(null);
      console.error('Failed to fetch roster period details', err);
    } finally {
      if (generation === periodReadGeneration.current) setIsLoading(false);
    }
  }, [pharmacyId, mondayStr, pharmacyWeek]);

  useEffect(() => {
    fetchPeriodData();
    setTargetWeekDate(nextMondayStr);
  }, [fetchPeriodData, nextMondayStr]);

  // 1. Run Pre-Publish Validation
  const handleValidate = async () => {
    if (!period) return;
    setActionLoading(true);
    try {
      const current = period.period_id ? period : await rosterV2.initializePeriod(pharmacyId!, mondayStr);
      setPeriod(current);
      const result = await rosterV2.validate({
        period_id: Number(current.period_id), expected_revision: Number(current.draft_revision),
      });
      setValidationResult(result as ValidationResult);
      setValidationDialogOpen(true);
    } catch (err: any) {
      setFeedbackMessage({
        type: 'error',
        text: err.response?.data?.error || 'Validation failed.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  // Publication uses the existing RosterSafePublishButton and reviewed command.

  // 3. Unpublish Roster (Revert to Draft)
  const handleUnpublish = async () => {
    if (!period) return;
    if (!window.confirm('Unpublish the whole week? All shifts will be hidden and editable. Publishing the week again will publish all its shifts, including any individually unpublished shifts. Continue?')) {
      return;
    }
    setActionLoading(true);
    try {
      await rosterV2.unpublish({ period_id: period.period_id });
      setFeedbackMessage({
        type: 'success',
        text: 'Roster reverted to DRAFT. Shifts are hidden from staff.',
      });
      await fetchPeriodData();
      onRosterUpdated?.();
    } catch (err: any) {
      setFeedbackMessage({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to unpublish.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  // 4. View Staff Acknowledgements
  const handleViewAcknowledgements = async () => {
    if (ackScope === null || reportPeriodId === null || pendingAckRead.current) return;
    const request = Symbol();
    pendingAckRead.current = request;
    setAckLoading(true);
    try {
      const res = await rosterV2.getAcknowledgements(reportPeriodId) as AcknowledgementData;
      if (pendingAckRead.current !== request) return;
      if (res?.period_id !== reportPeriodId || res.week_start !== mondayStr) {
        setFeedbackMessage({ type: 'error', text: 'Couldn’t verify this roster report. Open Staff Status to try again.' });
        return;
      }
      setAckReport({ scope: ackScope, data: res });
    } catch (err: any) {
      if (pendingAckRead.current !== request) return;
      setFeedbackMessage({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to load acknowledgements.',
      });
    } finally {
      if (pendingAckRead.current === request) {
        pendingAckRead.current = null;
        setAckLoading(false);
      }
    }
  };

  // 5. Copy Week
  const handleCopyWeek = async () => {
    if (!period) return;
    setActionLoading(true);
    try {
      const res = await rosterV2.copyWeek({
        source_period_id: period.period_id,
        target_week_start: targetWeekDate,
        include_assignments: copyIncludeAssignments,
        overwrite: copyOverwrite,
      }) as { target_week_start: string; counts: { slots_copied: number; assignments_copied: number } };
      setCopyDialogOpen(false);
      setFeedbackMessage({
        type: 'success',
        text: `Week successfully copied to ${res.target_week_start} as DRAFT! (${res.counts.slots_copied} slots, ${res.counts.assignments_copied} assignments)`,
      });
      // Navigate to target week
      onNavigateWeek?.(moment(targetWeekDate).toDate());
      onRosterUpdated?.();
    } catch (err: any) {
      setFeedbackMessage({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to copy roster week.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  // 6. Templates
  const handleOpenTemplates = async () => {
    if (!pharmacyId) return;
    setTemplateDialogOpen(true);
    try {
      const res = await rosterV2.getTemplates(pharmacyId) as RosterTemplateItem[];
      setSavedTemplates(res);
      if (res.length > 0) {
        setSelectedTemplateId(res[0].id);
      }
    } catch (err: any) {
      console.error('Failed to load templates', err);
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!period || !newTemplateName.trim()) return;
    setActionLoading(true);
    try {
      await rosterV2.createTemplate({
        from_period_id: period.period_id,
        name: newTemplateName.trim(),
        include_users: templateIncludeUsers,
      });
      setFeedbackMessage({
        type: 'success',
        text: `Template "${newTemplateName}" saved successfully!`,
      });
      setNewTemplateName('');
      setTemplateDialogOpen(false);
    } catch (err: any) {
      setFeedbackMessage({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to save template.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleApplyTemplate = async () => {
    if (!selectedTemplateId) return;
    setActionLoading(true);
    try {
      const res = await rosterV2.applyTemplate({
        template_id: selectedTemplateId,
        target_week_start: mondayStr,
        include_assignments: templateIncludeUsers,
        overwrite: templateOverwrite,
      });
      setFeedbackMessage({
        type: 'success',
        text: `Template applied to w/c ${mondayStr}! (${(res as { counts: { slots_created: number } }).counts.slots_created} shifts created)`,
      });
      setTemplateDialogOpen(false);
      await fetchPeriodData();
      onRosterUpdated?.();
    } catch (err: any) {
      setFeedbackMessage({
        type: 'error',
        text: err.response?.data?.error || err?.message || 'Failed to apply template.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  if (!pharmacyId) return null;

  const isPublished = period?.status === 'PUBLISHED';
  const leadingControls = {
    color: 'var(--ct-accent-strong)',
    '&:hover': { bgcolor: 'var(--ct-tone-violet-bg)' },
  };
  const planningAction = {
    borderColor: 'var(--ct-border-color)',
    color: 'var(--ct-text-primary)',
    fontWeight: 600,
    borderRadius: '10px',
    '&:hover': { borderColor: 'var(--ct-accent-strong)', bgcolor: 'var(--ct-hover-bg)' },
  };
  const viewButton = (selected: boolean) => ({
    flex: { xs: '1 1 auto', sm: '0 1 auto' },
    fontSize: 12,
    fontWeight: 650,
    borderRadius: '9px',
    color: selected ? 'var(--ct-tone-violet-fg)' : 'var(--ct-text-primary)',
    bgcolor: selected ? 'var(--ct-tone-violet-bg)' : 'transparent',
    boxShadow: selected ? 'inset 0 0 0 1px var(--ct-border-color)' : 'none',
    '&:hover': { bgcolor: selected ? 'var(--ct-tone-violet-bg)' : 'var(--ct-hover-bg)' },
  });

  return (
    <Box sx={{ mb: 3 }}>
      <Card
        component="section"
        aria-label="Weekly roster planning"
        elevation={0}
        sx={{
          borderRadius: 'var(--ct-card-radius)',
          border: '1px solid var(--ct-border-color)',
          bgcolor: 'var(--ct-surface-bg)',
          boxShadow: 'none',
          '& .MuiButton-root': { minHeight: 44 },
          '& .MuiButton-root:focus-visible, & .MuiIconButton-root:focus-visible': {
            outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2,
          },
        }}
      >
        <CardContent sx={{ p: { xs: 2, md: 2.5 }, '&:last-child': { pb: { xs: 2, md: 2.5 } } }}>
          <Stack
            spacing={1.75}
          >
            {/* Date navigation and the currently loaded week's publication state. */}
            <Box>
              <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                <Stack direction="row" spacing={0.3} sx={{ bgcolor: 'var(--ct-subtle-bg)', p: 0.25, borderRadius: '11px', border: '1px solid var(--ct-border-color)' }}>
                  <IconButton aria-label="Previous roster week" disabled={!onNavigateWeek}
                    onClick={() => onNavigateWeek?.(moment(calendarDate).subtract(7, 'days').toDate())}
                    sx={{ ...leadingControls, width: 44, height: 44, borderRadius: '9px' }}><ChevronLeftRoundedIcon /></IconButton>
                  <IconButton aria-label="Next roster week" disabled={!onNavigateWeek}
                    onClick={() => onNavigateWeek?.(moment(calendarDate).add(7, 'days').toDate())}
                    sx={{ ...leadingControls, width: 44, height: 44, borderRadius: '9px' }}><ChevronRightRoundedIcon /></IconButton>
                </Stack>
                <Typography
                  component="h2"
                  variant="h6"
                  sx={{
                    fontFamily: 'var(--ct-font-display)',
                    fontWeight: 600,
                    color: 'var(--ct-text-primary)',
                    fontSize: { xs: 19, md: 23 },
                    fontVariantNumeric: 'tabular-nums',
                    lineHeight: 1.15,
                    overflowWrap: 'anywhere',
                  }}
                >
                  {monday.format('MMM D')} – {sunday.format('MMM D, YYYY')}
                </Typography>

                <Button size="small" disabled={!onNavigateWeek} onClick={() => onNavigateWeek?.(new Date())}
                  sx={{ ...leadingControls, fontSize: 12, fontWeight: 650, px: 1, minHeight: 44 }}>This week</Button>
              </Stack>
              <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" sx={{ minHeight: 24, mt: 0.75 }}>
                {isLoading ? (
                  <CircularProgress aria-label="Loading roster week" size={18} sx={{ color: 'var(--ct-accent-strong)' }} />
                ) : isPublished ? (
                  <Chip
                    icon={<CheckCircleIcon sx={{ fontSize: 16, color: 'inherit !important' }} />}
                    label="PUBLISHED"
                    size="small"
                    sx={{
                      fontWeight: 700,
                      letterSpacing: 0.5,
                      bgcolor: 'var(--ct-status-green-bg)',
                      color: 'var(--ct-status-green-fg)',
                      borderRadius: '8px',
                      fontSize: 11,
                    }}
                  />
                ) : (
                  <Tooltip title="Draft schedules are strictly hidden from staff until published.">
                    <Chip
                      icon={<WarningAmberIcon sx={{ fontSize: 16, color: 'inherit !important' }} />}
                      label="DRAFT (HIDDEN)"
                      size="small"
                      sx={{
                        fontWeight: 700,
                        letterSpacing: 0.5,
                        bgcolor: 'var(--ct-status-amber-bg)',
                        color: 'var(--ct-status-amber-fg)',
                        borderRadius: '8px',
                        fontSize: 11,
                      }}
                    />
                  </Tooltip>
                )}

                {typeof period?.total_assignments === 'number' && (
                  <Typography variant="body2" sx={{ color: 'var(--ct-text-secondary)', fontWeight: 500 }}>
                    {period.total_assignments} {period.total_assignments === 1 ? 'shift' : 'shifts'} scheduled
                  </Typography>
                )}
              </Stack>

              {isPublished && period?.published_at && (
                <Typography variant="caption" sx={{ color: 'var(--ct-text-secondary)', display: 'block', mt: 0.5, fontSize: 12 }}>
                  Published {moment(period.published_at).format('MMM D, h:mm A')}
                  {period.published_by ? ` by ${period.published_by}` : ''}
                </Typography>
              )}
            </Box>

            {/* Keep view choices before editing actions in both layouts and tab order. */}
            <Stack direction={{ xs: 'column', lg: 'row' }} gap={1.25} alignItems={{ lg: 'center' }}
              justifyContent="space-between" sx={{ pt: 1.5, borderTop: '1px solid var(--ct-border-color)' }}>
              <Stack
                role="group"
                aria-label="Roster view"
                direction="row"
                flexWrap="wrap"
                useFlexGap
                gap={0.5}
                sx={{
                  width: { xs: '100%', sm: 'fit-content' },
                  flexShrink: 0,
                  bgcolor: 'var(--ct-subtle-bg)',
                  p: 0.5,
                  borderRadius: '12px',
                  border: '1px solid var(--ct-border-color)',
                }}
              >
                <Button
                  size="small"
                  variant="text"
                  aria-pressed={viewMode === 'STAFF'}
                  startIcon={<PeopleAltIcon sx={{ fontSize: 16 }} />}
                  onClick={() => handleSetViewMode('STAFF')}
                  sx={viewButton(viewMode === 'STAFF')}
                >
                  Week by staff
                </Button>
                <Button
                  size="small"
                  variant="text"
                  aria-pressed={viewMode === 'CALENDAR'}
                  startIcon={<CalendarMonthIcon sx={{ fontSize: 16 }} />}
                  onClick={() => handleSetViewMode('CALENDAR')}
                  sx={viewButton(viewMode === 'CALENDAR')}
                >
                  Calendar
                </Button>
                <Button
                  size="small"
                  variant="text"
                  aria-pressed={viewMode === 'STACKED'}
                  startIcon={<ViewWeekIcon sx={{ fontSize: 16 }} />}
                  onClick={() => handleSetViewMode('STACKED')}
                  sx={viewButton(viewMode === 'STACKED')}
                >
                  Day by day
                </Button>
              </Stack>

              <Stack role="group" aria-label="Roster actions" direction="row" gap={0.75} flexWrap="wrap" justifyContent={{ lg: 'flex-end' }}>
                {/* 1. Validation */}
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<FactCheckIcon />}
                  onClick={handleValidate}
                  disabled={actionLoading || !period}
                  sx={planningAction}
                >
                  Validate
                </Button>

                {/* 2. Publish / Unpublish */}
                {!isPublished ? (
                  <RosterSafePublishButton
                    pharmacyId={pharmacyId}
                    calendarDate={calendarDate}
                    onPublished={async () => {
                      await fetchPeriodData();
                      onRosterUpdated?.();
                    }}
                  />
                ) : (
                  <Button
                    variant="outlined"
                    size="small"
                    color="warning"
                    startIcon={<UndoIcon />}
                    onClick={handleUnpublish}
                    disabled={actionLoading || !period}
                    sx={{ ...planningAction, color: 'var(--ct-status-amber-fg)' }}
                  >
                    Unpublish whole week
                  </Button>
                )}

                {/* 3. Acknowledgements (if published) */}
                {isPublished && (
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<HowToRegIcon />}
                    onClick={handleViewAcknowledgements}
                    disabled={actionLoading || ackScope === null}
                    sx={planningAction}
                  >
                    Staff Status
                  </Button>
                )}

                {/* 4. Copy Week */}
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<ContentCopyIcon />}
                  onClick={() => setCopyDialogOpen(true)}
                  disabled={actionLoading || !period}
                  sx={planningAction}
                >
                  Copy Week
                </Button>

                {/* 5. Templates */}
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<BookmarkAddIcon />}
                  onClick={handleOpenTemplates}
                  disabled={actionLoading}
                  sx={planningAction}
                >
                  Templates
                </Button>
              </Stack>
            </Stack>
          </Stack>

          {/* Global Feedback Banner */}
          {feedbackMessage && (
            <Alert
              severity={feedbackMessage.type}
              sx={{ mt: 2, borderRadius: '8px' }}
              onClose={() => setFeedbackMessage(null)}
            >
              {feedbackMessage.text}
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Roster Grid Views: Staff Breakdown & Stacked Daily */}
      {viewMode !== 'CALENDAR' && (
        <RosterGridViews
          viewMode={viewMode}
          staffViewData={period?.staff_view || []}
          stackedViewData={period?.stacked_view || []}
          weekStart={mondayStr}
          weekEnd={sunday.format('YYYY-MM-DD')}
          periodId={period?.period_id}
          pharmacyId={pharmacyId}
          vacantSlots={period?.vacant_slots || []}
          onRosterUpdated={() => {
            fetchPeriodData();
            onRosterUpdated?.();
          }}
          isPublished={period?.status === 'PUBLISHED' || period?.status === 'ARCHIVED'}
        />
      )}

      {/* =================================================================== */}
      {/* DIALOG 1: Validation Diagnostics */}
      {/* =================================================================== */}
      <Dialog
        open={validationDialogOpen}
        onClose={() => setValidationDialogOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <FactCheckIcon color="primary" />
            <Typography variant="h6">Pre-Publish Validation Diagnostics</Typography>
          </Stack>
          <IconButton size="small" onClick={() => setValidationDialogOpen(false)}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {validationResult && (
            <Stack spacing={2}>
              {validationResult.is_valid && validationResult.warnings.length === 0 ? (
                <Alert severity="success" icon={<CheckCircleIcon fontSize="inherit" />}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    All Validation Checks Passed!
                  </Typography>
                  No double-bookings, role mismatches, approved leave conflicts, or availability issues detected. Ready to publish.
                </Alert>
              ) : null}

              {/* Errors */}
              {validationResult.errors.length > 0 && (
                <Alert severity="error" icon={<ErrorOutlineIcon fontSize="inherit" />}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                    {validationResult.errors.length} Blocking {validationResult.errors.length === 1 ? 'Error' : 'Errors'}:
                  </Typography>
                  <List dense disablePadding>
                    {validationResult.errors.map((err, i) => (
                      <ListItem key={i} disableGutters sx={{ py: 0.25 }}>
                        <ListItemText
                          primary={`• ${err.message}`}
                          primaryTypographyProps={{ variant: 'body2' }}
                        />
                      </ListItem>
                    ))}
                  </List>
                </Alert>
              )}

              {/* Warnings */}
              {validationResult.warnings.length > 0 && (
                <Alert severity="warning" icon={<WarningAmberIcon fontSize="inherit" />}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                    {validationResult.warnings.length} {validationResult.warnings.length === 1 ? 'Warning' : 'Warnings'}:
                  </Typography>
                  <List dense disablePadding>
                    {validationResult.warnings.map((warn, i) => (
                      <ListItem key={i} disableGutters sx={{ py: 0.25 }}>
                        <ListItemText
                          primary={`• ${warn.message}`}
                          primaryTypographyProps={{ variant: 'body2' }}
                        />
                      </ListItem>
                    ))}
                  </List>
                </Alert>
              )}

              <Box sx={{ bgcolor: 'action.hover', p: 1.5, borderRadius: 1.5 }}>
                <Typography variant="caption" color="text.secondary">
                  Audited <strong>{validationResult.total_assignments}</strong> shift assignments across{' '}
                  <strong>{validationResult.total_workers}</strong> unique workers for the week.
                </Typography>
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setValidationDialogOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* =================================================================== */}
      {/* DIALOG 2: Staff Acknowledgements Breakdown */}
      {/* =================================================================== */}
      <Dialog
        open={ackData !== null}
        onClose={() => setAckReport(null)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <HowToRegIcon color="info" />
            <Typography variant="h6">Staff Shift Acknowledgements</Typography>
          </Stack>
          <IconButton size="small" onClick={() => setAckReport(null)}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {ackData && (
            <Stack spacing={2.5}>
              {/* Summary Metrics */}
              <Grid container spacing={2}>
                <Grid size={4}>
                  <Paper sx={{ p: 1.5, textAlign: 'center', bgcolor: 'grey.50' }}>
                    <Typography variant="h5" sx={{ fontWeight: 700 }}>
                      {ackData.total_workers}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Rostered Staff
                    </Typography>
                  </Paper>
                </Grid>
                <Grid size={4}>
                  <Paper sx={{ p: 1.5, textAlign: 'center', bgcolor: 'success.50' }}>
                    <Typography variant="h5" sx={{ fontWeight: 700, color: 'success.main' }}>
                      {ackData.acknowledged_count}
                    </Typography>
                    <Typography variant="caption" color="success.main">
                      Confirmed
                    </Typography>
                  </Paper>
                </Grid>
                <Grid size={4}>
                  <Paper sx={{ p: 1.5, textAlign: 'center', bgcolor: 'warning.50' }}>
                    <Typography variant="h5" sx={{ fontWeight: 700, color: 'warning.main' }}>
                      {ackData.pending_count}
                    </Typography>
                    <Typography variant="caption" color="warning.main">
                      Pending
                    </Typography>
                  </Paper>
                </Grid>
              </Grid>

              {/* Workers List */}
              <List disablePadding>
                {ackData.workers.map((w) => (
                  <ListItem
                    key={w.id}
                    divider
                    sx={{
                      py: 1.5,
                      px: 2,
                      bgcolor: w.is_acknowledged ? 'rgba(46, 125, 50, 0.04)' : 'transparent',
                      borderRadius: 1,
                      mb: 0.5,
                    }}
                  >
                    <ListItemText
                      primary={
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {w.name}
                          </Typography>
                          <Chip label={w.role} size="small" variant="outlined" />
                          <Typography variant="caption" color="text.secondary">
                            ({w.shift_count} {w.shift_count === 1 ? 'shift' : 'shifts'})
                          </Typography>
                        </Stack>
                      }
                      secondary={
                        w.notes ? (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                            Note: <em>"{w.notes}"</em>
                          </Typography>
                        ) : null
                      }
                    />
                    <Box sx={{ textAlign: 'right' }}>
                      {w.is_acknowledged ? (
                        <Stack alignItems="flex-end" spacing={0.25}>
                          <Chip
                            icon={<CheckCircleIcon sx={{ fontSize: 14 }} />}
                            label="Acknowledged"
                            color="success"
                            size="small"
                          />
                          <Typography variant="caption" color="text.secondary">
                            {(typeof w.acknowledged_at === 'string'
                              ? formatPharmacyShiftInstant(w.acknowledged_at, acknowledgementZone)
                              : null) ?? 'Pharmacy-local time unavailable'}
                          </Typography>
                        </Stack>
                      ) : (
                        <Chip label="Pending Confirmation" color="warning" size="small" variant="outlined" />
                      )}
                    </Box>
                  </ListItem>
                ))}
              </List>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setAckReport(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* =================================================================== */}
      {/* DIALOG 3: Copy Week */}
      {/* =================================================================== */}
      <Dialog
        open={copyDialogOpen}
        onClose={() => setCopyDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <ContentCopyIcon color="primary" />
            <Typography variant="h6">Copy Roster Week</Typography>
          </Stack>
          <IconButton size="small" onClick={() => setCopyDialogOpen(false)}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            <Alert severity="info">
              Copies shifts from w/c <strong>{mondayStr}</strong> into a target week as <strong>DRAFT</strong>, protecting against accidental publication.
            </Alert>

            <TextField
              label="Target Week Start (Monday)"
              type="date"
              value={targetWeekDate}
              onChange={(e) => setTargetWeekDate(e.target.value)}
              fullWidth
              InputLabelProps={{ shrink: true }}
              helperText="Must be a Monday."
            />

            <FormControlLabel
              control={
                <Checkbox
                  checked={copyIncludeAssignments}
                  onChange={(e) => setCopyIncludeAssignments(e.target.checked)}
                />
              }
              label="Include assigned workers (uncheck to copy empty schedule structure)"
            />

            <FormControlLabel
              control={
                <Checkbox
                  checked={copyOverwrite}
                  onChange={(e) => setCopyOverwrite(e.target.checked)}
                />
              }
              label="Overwrite existing shifts in target week if already scheduled"
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setCopyDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            color="primary"
            startIcon={<ArrowForwardIcon />}
            onClick={handleCopyWeek}
            disabled={actionLoading || !targetWeekDate}
          >
            Copy as Draft
          </Button>
        </DialogActions>
      </Dialog>

      {/* =================================================================== */}
      {/* DIALOG 4: Templates Management */}
      {/* =================================================================== */}
      <Dialog
        open={templateDialogOpen}
        onClose={() => setTemplateDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <BookmarkAddIcon color="primary" />
            <Typography variant="h6">Roster Templates</Typography>
          </Stack>
          <IconButton size="small" onClick={() => setTemplateDialogOpen(false)}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Tabs
            value={templateTab}
            onChange={(_, val) => setTemplateTab(val)}
            sx={{ mb: 2 }}
          >
            <Tab label="Save Current Week" value="save" />
            <Tab label={`Apply Saved (${savedTemplates.length})`} value="apply" />
          </Tabs>

          {templateTab === 'save' ? (
            <Stack spacing={2.5}>
              <Typography variant="body2" color="text.secondary">
                Saves current schedule (w/c {mondayStr}) as a template for rapid planning in future weeks.
              </Typography>

              <TextField
                label="Template Name"
                placeholder="e.g. Standard 7-Day Roster"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                fullWidth
                required
              />

              <FormControlLabel
                control={
                  <Checkbox
                    checked={templateIncludeUsers}
                    onChange={(e) => setTemplateIncludeUsers(e.target.checked)}
                  />
                }
                label="Include staff assignments in template"
              />

              <Button
                variant="contained"
                color="primary"
                onClick={handleSaveAsTemplate}
                disabled={actionLoading || !newTemplateName.trim()}
              >
                Save Template
              </Button>
            </Stack>
          ) : (
            <Stack spacing={2.5}>
              {savedTemplates.length === 0 ? (
                <Alert severity="info">No templates saved yet for this pharmacy.</Alert>
              ) : (
                <>
                  <Typography variant="body2" color="text.secondary">
                    Select a template to apply to the current week (w/c {mondayStr}) as <strong>DRAFT</strong>:
                  </Typography>

                  <Select
                    value={selectedTemplateId ?? ''}
                    onChange={(e) => setSelectedTemplateId(Number(e.target.value))}
                    fullWidth
                  >
                    {savedTemplates.map((t) => (
                      <MenuItem key={t.id} value={t.id}>
                        {t.name} ({t.total_slots} {t.total_slots === 1 ? 'slot' : 'slots'})
                      </MenuItem>
                    ))}
                  </Select>

                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={templateIncludeUsers}
                        onChange={(e) => setTemplateIncludeUsers(e.target.checked)}
                      />
                    }
                    label="Include template worker assignments"
                  />

                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={templateOverwrite}
                        onChange={(e) => setTemplateOverwrite(e.target.checked)}
                      />
                    }
                    label="Overwrite existing shifts in this week"
                  />

                  <Button
                    variant="contained"
                    color="primary"
                    onClick={handleApplyTemplate}
                    disabled={actionLoading || !selectedTemplateId}
                  >
                    Apply Template to Week
                  </Button>
                </>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setTemplateDialogOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
