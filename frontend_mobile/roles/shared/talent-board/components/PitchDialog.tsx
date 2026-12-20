import { formatSlotLabel } from '@chemisttasker/shared-core';
import { ResponsiveSegmentedButtons as SegmentedButtons } from '@/components/ui/ResponsiveSegmentedButtons';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Checkbox, Chip, IconButton, Menu, Modal, Portal, Text, TextInput } from 'react-native-paper';
import { GuardedDatePickerModal as DatePickerModal } from '@/components/security/GuardedModal';
import { BrandLoader } from '@/components/ui/BrandLoader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { colors, themed } from '@/constants/tokens';

type PitchAvailabilityEntry = {
  date: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  notes: string;
};

export type PitchFormState = {
  headline: string;
  body: string;
  workTypes: string[];
  postKind: 'FULL_TIME_APPLICATION' | 'AVAILABILITY';
  streetAddress: string;
  suburb: string;
  state: string;
  postcode: string;
  openToTravel: boolean;
  travelStates: string[];
  coverageRadiusKm: number;
  latitude: number | null;
  longitude: number | null;
  googlePlaceId: string;
  availabilitySlots: PitchAvailabilityEntry[];
};

const radiusOptions = [5, 10, 20, 30, 40, 50, 75, 100, 150, 200, 250, 300, 500, 1000];
const stateOptions = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];
const engagementOptions = ['FULL_TIME', 'PART_TIME', 'CASUAL', 'VOLUNTEERING', 'PLACEMENT'];
const recurringDayOptions = [
  { label: 'Mon', value: 1 },
  { label: 'Tue', value: 2 },
  { label: 'Wed', value: 3 },
  { label: 'Thu', value: 4 },
  { label: 'Fri', value: 5 },
  { label: 'Sat', value: 6 },
  { label: 'Sun', value: 0 },
];

const weekDayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const titleCase = (value: string) =>
  value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/(^|\s)\S/g, (t) => t.toUpperCase());

const toIsoDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const todayIso = () => toIsoDate(new Date());

const fromIsoDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
};

const buildMonthCells = (anchor: Date) => {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = new Date(first);
  const mondayOffset = (first.getDay() + 6) % 7;
  start.setDate(first.getDate() - mondayOffset);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return {
      iso: toIsoDate(date),
      day: date.getDate(),
      inMonth: date.getMonth() === anchor.getMonth(),
    };
  });
};

const expandRecurringDates = (startDates: string[], recurringDays: number[], recurringEndDate: string) => {
  if (!startDates.length || !recurringDays.length || !recurringEndDate) return [];
  const start = fromIsoDate([...startDates].sort()[0]);
  const end = fromIsoDate(recurringEndDate);
  const dates: string[] = [];
  for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    if (recurringDays.includes(cursor.getDay())) {
      dates.push(toIsoDate(cursor));
    }
  }
  return dates;
};

export default function PitchDialog(props: {
  open: boolean;
  isExplorer: boolean;
  existingPostId: number | null;
  pitchClocks?: { expiry?: string; confirmationDue?: string | null; availabilityExpiry?: string | null } | null;
  pitchClockNotice?: string | null;
  onRenewPitch?: () => void;
  onConfirmAvailability?: () => void;
  existingReferenceCode?: string | null;
  pitchForm: PitchFormState;
  setPitchForm: React.Dispatch<React.SetStateAction<PitchFormState>>;
  onSlotDraftDirtyChange?: (dirty: boolean) => void;
  isSaveInFlight?: () => boolean;
  pitchError: string | null;
  pitchSaving: boolean;
  defaultsStatus?: 'loading' | 'ready' | 'error';
  onRetryDefaults?: () => void;
  onClose: () => void;
  onSave: () => void;
  onDelete?: () => void;
  deleteConfirmOpen?: boolean;
  deleteBusy?: boolean;
  capturedPostId?: number | null;
  capturedReferenceCode?: string | null;
  capturedHeadline?: string | null;
  onRequestDelete?: () => void;
  onConfirmDelete?: () => void;
  onCancelDelete?: () => void;
}) {
  const {
    open,
    isExplorer,
    existingPostId,
    pitchClocks,
    pitchClockNotice,
    onRenewPitch,
    onConfirmAvailability,
    existingReferenceCode,
    pitchForm,
    setPitchForm,
    onSlotDraftDirtyChange,
    isSaveInFlight,
    pitchError,
    pitchSaving,
    defaultsStatus = 'ready',
    onRetryDefaults,
    onClose,
    onSave,
    onDelete,
    deleteConfirmOpen = false,
    deleteBusy = false,
    capturedPostId = null,
    capturedReferenceCode = null,
    capturedHeadline = null,
    onRequestDelete,
    onConfirmDelete,
    onCancelDelete,
  } = props;

  const [tabIndex, setTabIndex] = useState(0);
  const [availabilityEntries, setRawAvailabilityEntries] = useState<PitchAvailabilityEntry[]>([]);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const [selectedDates, setRawSelectedDates] = useState<string[]>([]);
  const [isRecurring, setRawIsRecurring] = useState(false);
  const [recurringDays, setRawRecurringDays] = useState<number[]>([]);
  const [recurringEndDate, setRawRecurringEndDate] = useState('');
  const [recurringEndPickerOpen, setRecurringEndPickerOpen] = useState(false);
  const [travelMenuVisible, setTravelMenuVisible] = useState(false);
  const [engagementMenuVisible, setEngagementMenuVisible] = useState(false);
  const [calendarGridWidth, setCalendarGridWidth] = useState(0);
  const [currentEntry, setRawCurrentEntry] = useState<PitchAvailabilityEntry>({
    date: '',
    startTime: '09:00',
    endTime: '17:00',
    isAllDay: false,
    notes: '',
  });

  const whileNotSaving = <T,>(setter: React.Dispatch<React.SetStateAction<T>>): React.Dispatch<React.SetStateAction<T>> =>
    (action) => { if (!isSaveInFlight?.()) setter(action); };
  const setAvailabilityEntries = whileNotSaving(setRawAvailabilityEntries);
  const setSelectedDates = whileNotSaving(setRawSelectedDates);
  const setIsRecurring = whileNotSaving(setRawIsRecurring);
  const setRecurringDays = whileNotSaving(setRawRecurringDays);
  const setRecurringEndDate = whileNotSaving(setRawRecurringEndDate);
  const setCurrentEntry = whileNotSaving(setRawCurrentEntry);

  const slotDraftDirty = selectedDates.length > 0 || isRecurring || recurringDays.length > 0 || !!recurringEndDate ||
    !!currentEntry.date || currentEntry.startTime !== '09:00' || currentEntry.endTime !== '17:00' ||
    currentEntry.isAllDay || !!currentEntry.notes;

  useEffect(() => {
    if (!open) {
      setCurrentEntry({ date: '', startTime: '09:00', endTime: '17:00', isAllDay: false, notes: '' });
      setSelectedDates([]);
      setIsRecurring(false);
      setRecurringDays([]);
      setRecurringEndDate('');
      onSlotDraftDirtyChange?.(false);
      return;
    }
    onSlotDraftDirtyChange?.(slotDraftDirty);
  }, [open, slotDraftDirty, onSlotDraftDirtyChange]);

  useEffect(() => {
    if (!open) return;
    setAvailabilityEntries((pitchForm.availabilitySlots || []).filter((slot) => slot.date >= todayIso()));
  }, [open, pitchForm.availabilitySlots]);

  useEffect(() => {
    if (pitchForm.postKind === 'FULL_TIME_APPLICATION') {
      setAvailabilityEntries([]);
      setAvailabilityError(null);
    } else if (!pitchForm.availabilitySlots || pitchForm.availabilitySlots.length === 0) {
      setAvailabilityEntries([]);
    }
  }, [pitchForm.postKind, pitchForm.availabilitySlots]);

  const validateTimeRange = (start: string, end: string) => new Date(`2025-01-01T${end}`) > new Date(`2025-01-01T${start}`);
  const monthCells = useMemo(() => buildMonthCells(calendarMonth), [calendarMonth]);
  const savedAvailabilityDateSet = useMemo(
    () => new Set(availabilityEntries.map((entry) => entry.date).filter(Boolean)),
    [availabilityEntries]
  );
  const recurringPreviewDateSet = useMemo(() => {
    if (!isRecurring || !currentEntry.date || !recurringEndDate || !recurringDays.length) return new Set<string>();
    const dates = new Set<string>();
    const end = new Date(`${recurringEndDate}T00:00:00`);
    for (let cursor = new Date(`${currentEntry.date}T00:00:00`), count = 0; cursor <= end && count < 366; cursor.setDate(cursor.getDate() + 1), count += 1) {
      if (recurringDays.includes(cursor.getDay())) dates.add(toIsoDate(cursor));
    }
    return dates;
  }, [currentEntry.date, isRecurring, recurringDays, recurringEndDate]);
  const syncSelectedDates = (dates: string[]) => {
    const sorted = [...new Set(dates)].sort();
    setSelectedDates(sorted);
    setCurrentEntry((prev) => ({ ...prev, date: sorted[0] || '' }));
    if (isRecurring) setRecurringEndDate((prev) => prev || sorted[sorted.length - 1] || '');
  };
  const toggleCalendarDate = (date: string) => {
    syncSelectedDates(selectedDates.includes(date) ? selectedDates.filter((item) => item !== date) : [...selectedDates, date]);
  };
  const addCalendarDate = (date: string) => {
    setSelectedDates((prevDates) => {
      if (prevDates.includes(date)) return prevDates;
      const sorted = [...prevDates, date].sort();
      setCurrentEntry((prev) => ({ ...prev, date: sorted[0] || '' }));
      if (isRecurring) setRecurringEndDate((prev) => prev || sorted[sorted.length - 1] || '');
      return sorted;
    });
  };
  const getCalendarDateFromTouch = (locationX: number, locationY: number) => {
    if (!calendarGridWidth) return null;
    const cellSize = calendarGridWidth / 7;
    const column = Math.max(0, Math.min(6, Math.floor(locationX / cellSize)));
    const row = Math.max(0, Math.floor(locationY / cellSize));
    const cell = monthCells[row * 7 + column];
    return cell?.inMonth ? cell.iso : null;
  };

  const handleAddAvailability = async () => {
    const targetDates = isRecurring
      ? expandRecurringDates([currentEntry.date].filter(Boolean), recurringDays, recurringEndDate)
      : (selectedDates.length ? selectedDates : [currentEntry.date].filter(Boolean));
    const futureTargetDates = targetDates.filter((date) => date >= todayIso());
    if (!futureTargetDates.length) {
      setAvailabilityError(isRecurring ? 'Please select a start date, recurring days, and an end date.' : 'Please select at least one date.');
      return;
    }
    if (!currentEntry.startTime || !currentEntry.endTime) {
      setAvailabilityError('Please set start and end times.');
      return;
    }
    if (!validateTimeRange(currentEntry.startTime, currentEntry.endTime)) {
      setAvailabilityError('End time must be after start time.');
      return;
    }
    setAvailabilityError(null);
    const existingKeys = new Set(availabilityEntries.map((entry) => `${entry.date}-${entry.startTime}-${entry.endTime}`));
    const nextEntries = futureTargetDates
      .map((date) => {
        return {
          date,
          startTime: currentEntry.isAllDay ? '00:00' : currentEntry.startTime,
          endTime: currentEntry.isAllDay ? '23:59' : currentEntry.endTime,
          isAllDay: currentEntry.isAllDay,
          notes: currentEntry.notes,
        };
      })
      .filter((entry) => !existingKeys.has(`${entry.date}-${entry.startTime}-${entry.endTime}`));
    if (!nextEntries.length) {
      setAvailabilityError('Those availability slots are already added.');
      return;
    }
    const mergedEntries = [...availabilityEntries, ...nextEntries].sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));
    setAvailabilityEntries(mergedEntries);
    setPitchForm((prev) => ({ ...prev, availabilitySlots: mergedEntries }));
    setCurrentEntry({ date: '', startTime: '09:00', endTime: '17:00', isAllDay: false, notes: '' });
    setSelectedDates([]);
    setIsRecurring(false);
    setRecurringDays([]);
    setRecurringEndDate('');
  };

  const handleDeleteAvailability = (index: number) => {
    setAvailabilityEntries((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      setPitchForm((prevForm) => ({ ...prevForm, availabilitySlots: next }));
      return next;
    });
  };

  const lastTabIndex = 2;
  const handleNextTab = () => {
    if (tabIndex >= lastTabIndex) {
      if (slotDraftDirty) {
        setAvailabilityError('Add this time slot or clear its details before saving.');
        return;
      }
      onSave();
      return;
    }
    setTabIndex((prev) => Math.min(prev + 1, lastTabIndex));
  };
  const handleBackTab = () => {
    setTabIndex((prev) => Math.max(prev - 1, 0));
  };

  return (
    <Portal>
      <Modal
        visible={open}
        onDismiss={pitchSaving || deleteBusy || deleteConfirmOpen ? undefined : onClose}
        contentContainerStyle={styles.modal}
      >
        <Text variant="titleLarge" style={styles.title}>{existingPostId ? 'Update Pitch' : 'Pitch Yourself'}</Text>
        {defaultsStatus === 'loading' ? <BrandLoader /> : defaultsStatus === 'error' ? (
          <View style={styles.tabBody}>
            <Text style={styles.errorText}>{pitchError || 'Failed to load your profile.'}</Text>
            <Button onPress={onRetryDefaults}>Retry</Button>
          </View>
        ) : <>
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" pointerEvents={pitchSaving ? 'none' : 'auto'}>
        {existingPostId && pitchClocks ? <View style={{ padding: 12, gap: 6 }}>
          {pitchClocks.expiry ? <Text>Listing expiry: {new Date(pitchClocks.expiry).toLocaleString()}</Text> : null}
          {pitchClocks.confirmationDue ? <Text>Availability confirmation due: {new Date(pitchClocks.confirmationDue).toLocaleString()}</Text> : null}
          {pitchClocks.availabilityExpiry ? <Text>Availability expires: {new Date(pitchClocks.availabilityExpiry).toLocaleString()}</Text> : null}
          <Text>These actions apply to your saved pitch, not unsaved edits.</Text>
          {pitchClockNotice ? <Text accessibilityLiveRegion="polite">{pitchClockNotice}</Text> : null}
          <Button onPress={onRenewPitch} disabled={!onRenewPitch || pitchSaving || deleteBusy || deleteConfirmOpen}>Renew listing for 30 days</Button>
          {pitchClocks.confirmationDue && Date.parse(pitchClocks.confirmationDue) <= Date.now() ? <Button onPress={onConfirmAvailability} disabled={!onConfirmAvailability || pitchSaving || deleteBusy || deleteConfirmOpen}>Confirm current availability</Button> : null}
        </View> : null}
        <SegmentedButtons
          value={String(tabIndex)}
          onValueChange={(v) => setTabIndex(Number(v))}
          buttons={[
            { label: 'Basic', value: '0' },
            { label: 'Location', value: '1' },
            { label: 'Availability', value: '2' },
          ]}
          style={{ marginBottom: 10 }}
        />

          {tabIndex === 0 ? (
            <View style={styles.tabBody}>
              {pitchError ? <Text style={styles.errorText}>{pitchError}</Text> : null}
              <View style={styles.warningBox}>
                <Text style={styles.warningText}>Please do not add contact details or identifying information.</Text>
              </View>
              <TextInput
                mode="outlined"
                label="Headline"
                value={pitchForm.headline}
                onChangeText={(value) => setPitchForm((prev) => ({ ...prev, headline: value }))}
                editable={!pitchSaving}
              />
              <TextInput
                mode="outlined"
                label={isExplorer ? "What's on your mind?" : 'Short Bio'}
                multiline
                numberOfLines={4}
                value={pitchForm.body}
                onChangeText={(value) => setPitchForm((prev) => ({ ...prev, body: value }))}
                editable={!pitchSaving}
              />
            </View>
          ) : null}

          {tabIndex === 1 ? (
            <View style={styles.tabBody}>
              <TextInput
                mode="outlined"
                label="Address"
                value={pitchForm.streetAddress}
                onChangeText={(value) => setPitchForm((prev) => ({ ...prev, streetAddress: value }))}
                editable={!pitchSaving}
              />
              <View style={styles.row}>
                <TextInput
                  mode="outlined"
                  label="Suburb"
                  value={pitchForm.suburb}
                  onChangeText={(value) => setPitchForm((prev) => ({ ...prev, suburb: value }))}
                  style={styles.flex}
                  editable={!pitchSaving}
                />
                <TextInput
                  mode="outlined"
                  label="State"
                  value={pitchForm.state}
                  onChangeText={(value) => setPitchForm((prev) => ({ ...prev, state: value }))}
                  style={styles.flex}
                  editable={!pitchSaving}
                />
              </View>
              <TextInput
                mode="outlined"
                label="Postcode"
                value={pitchForm.postcode}
                onChangeText={(value) => setPitchForm((prev) => ({ ...prev, postcode: value }))}
                editable={!pitchSaving}
              />

              <Text style={styles.label}>Work Travel Radius (km)</Text>
              <View style={styles.chipsWrap}>
                {radiusOptions.map((value) => (
                  <Chip
                    key={value}
                    selected={pitchForm.coverageRadiusKm === value}
                    onPress={() => setPitchForm((prev) => ({ ...prev, coverageRadiusKm: value }))}
                    disabled={pitchForm.openToTravel}
                  >
                    {value}
                  </Chip>
                ))}
              </View>

              <Checkbox.Item
                label="Willing to travel/Regional"
                status={pitchForm.openToTravel ? 'checked' : 'unchecked'}
                onPress={() =>
                  setPitchForm((prev) => ({
                    ...prev,
                    openToTravel: !prev.openToTravel,
                    travelStates: !prev.openToTravel ? prev.travelStates : [],
                  }))
                }
                position="leading"
              />

              {pitchForm.openToTravel ? (
                <Menu
                  visible={travelMenuVisible}
                  onDismiss={() => setTravelMenuVisible(false)}
                  anchor={
                    <Button mode="outlined" onPress={() => setTravelMenuVisible(true)}>
                      {`Travel States: ${pitchForm.travelStates.join(', ') || 'Select'}`}
                    </Button>
                  }
                >
                  {stateOptions.map((state) => {
                    const selected = pitchForm.travelStates.includes(state);
                    return (
                      <Checkbox.Item
                        key={state}
                        label={state}
                        status={selected ? 'checked' : 'unchecked'}
                        onPress={() =>
                          setPitchForm((prev) => ({
                            ...prev,
                            travelStates: selected
                              ? prev.travelStates.filter((s) => s !== state)
                              : [...prev.travelStates, state],
                          }))
                        }
                        position="leading"
                        style={styles.checkboxItem}
                      />
                    );
                  })}
                </Menu>
              ) : null}

              <Menu
                visible={engagementMenuVisible}
                onDismiss={() => setEngagementMenuVisible(false)}
                anchor={
                  <Button mode="outlined" onPress={() => setEngagementMenuVisible(true)}>
                    {`Engagement Type: ${pitchForm.workTypes.length ? pitchForm.workTypes.map(titleCase).join(', ') : 'Select'}`}
                  </Button>
                }
              >
                {engagementOptions.map((value) => {
                  const selected = pitchForm.workTypes.includes(value);
                  return (
                  <Checkbox.Item
                    key={value}
                    label={titleCase(value)}
                    status={selected ? 'checked' : 'unchecked'}
                    onPress={() =>
                      setPitchForm((prev) => ({
                        ...prev,
                        workTypes: selected
                          ? prev.workTypes.filter((w) => w !== value)
                          : [...prev.workTypes, value],
                      }))
                    }
                    position="leading"
                    style={styles.checkboxItem}
                  />
                  );
                })}
              </Menu>
            </View>
          ) : null}

          {tabIndex === 2 ? (
            <View style={styles.tabBody}>
              <Text style={styles.label}>Availability Style</Text>
              <SegmentedButtons
                value={pitchForm.postKind}
                onValueChange={(value) => {
                  setAvailabilityEntries([]);
                  setPitchForm((prev) => ({
                    ...prev,
                    postKind: value as 'FULL_TIME_APPLICATION' | 'AVAILABILITY',
                    workTypes:
                      value === 'FULL_TIME_APPLICATION' && !prev.workTypes.includes('FULL_TIME')
                        ? [...prev.workTypes, 'FULL_TIME']
                        : prev.workTypes,
                    availabilitySlots: value === 'FULL_TIME_APPLICATION' ? [] : prev.availabilitySlots,
                  }));
                }}
                buttons={[
                  { label: 'Open to Opportunities', value: 'FULL_TIME_APPLICATION' },
                  { label: 'Posting Availability', value: 'AVAILABILITY' },
                ]}
              />
              {pitchForm.postKind === 'FULL_TIME_APPLICATION' ? (
                <View style={styles.infoBox}>
                  <Text style={styles.infoTitle}>Open anytime</Text>
                  <Text style={styles.smallMuted}>
                    Opportunity posts do not show dated availability on the talent board.
                  </Text>
                </View>
              ) : (
                <>
              {availabilityError ? <Text style={styles.errorText}>{availabilityError}</Text> : null}
              <SegmentedButtons
                value={isRecurring ? 'recurring' : 'single'}
                onValueChange={(value) => {
                  setIsRecurring(value === 'recurring');
                  setRecurringDays([]);
                  setRecurringEndDate((prev) => value === 'recurring' ? prev || selectedDates[selectedDates.length - 1] || '' : '');
                }}
                buttons={[
                  { label: 'Recurring availability', value: 'recurring' },
                  { label: 'Pick specific dates', value: 'single' },
                ]}
                style={styles.modeTabs}
              />
              <Text style={styles.modeDescription}>
                {isRecurring
                  ? 'Select the start date on the calendar, set the end date below, then choose the weekdays you are available before publishing.'
                  : 'Pick the dates you are available on the calendar. Tap again to deselect, or drag across dates to select multiple days.'}
              </Text>
              <View style={styles.calendarPanel}>
                <View style={styles.calendarHeader}>
                  <IconButton icon="chevron-left" size={18} onPress={() => setCalendarMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))} />
                  <Text style={styles.calendarTitle}>
                    {calendarMonth.toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}
                  </Text>
                  <IconButton icon="chevron-right" size={18} onPress={() => setCalendarMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))} />
                </View>
                <View style={styles.calendarWeekHead}>
                  {weekDayLabels.map((day) => (
                    <Text key={day} style={styles.calendarWeekText}>{day.slice(0, 1)}</Text>
                  ))}
                </View>
                <View
                  style={styles.calendarGrid}
                  onLayout={(event) => setCalendarGridWidth(event.nativeEvent.layout.width)}
                  onStartShouldSetResponder={() => true}
                  onMoveShouldSetResponder={() => true}
                  onResponderGrant={(event) => {
                    const date = getCalendarDateFromTouch(event.nativeEvent.locationX, event.nativeEvent.locationY);
                    if (date) toggleCalendarDate(date);
                  }}
                  onResponderMove={(event) => {
                    const date = getCalendarDateFromTouch(event.nativeEvent.locationX, event.nativeEvent.locationY);
                    if (date) addCalendarDate(date);
                  }}
                >
                  {monthCells.map((cell, index) => {
                    const selected = selectedDates.includes(cell.iso);
                    const saved = savedAvailabilityDateSet.has(cell.iso);
                    const recurringPreview = recurringPreviewDateSet.has(cell.iso);
                    return (
                      <View
                        key={`${cell.iso}-${index}`}
                        style={[
                          styles.calendarCell,
                          !cell.inMonth && styles.calendarCellMuted,
                          saved && styles.calendarCellSaved,
                          recurringPreview && styles.calendarCellRecurring,
                          selected && styles.calendarCellSelected,
                        ]}
                      >
                        <Text style={[styles.calendarCellText, recurringPreview && styles.calendarCellTextRecurring, selected && styles.calendarCellTextSelected]}>{cell.day}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
              <TextInput
                mode="outlined"
                label={isRecurring ? 'Start Date' : 'Date'}
                value={currentEntry.date}
                placeholder="YYYY-MM-DD"
                onChangeText={(value) => syncSelectedDates(value ? [value] : [])}
                editable={!pitchSaving}
              />
              {selectedDates.length > 0 ? <Text style={styles.hint}>{`Selected dates: ${selectedDates.join(', ')}`}</Text> : null}
              {isRecurring ? (
                <>
                  <TextInput
                    mode="outlined"
                    label="End Date"
                    value={recurringEndDate}
                    placeholder="YYYY-MM-DD"
                    right={<TextInput.Icon icon="calendar" onPress={() => setRecurringEndPickerOpen(true)} />}
                    editable={false}
                  />
                  <View style={styles.chipsWrap}>
                    {recurringDayOptions.map(({ label, value }) => (
                      <Chip
                        key={label}
                        selected={recurringDays.includes(value)}
                        onPress={() =>
                          setRecurringDays((prev) =>
                            prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value].sort()
                          )
                        }
                      >
                        {label}
                      </Chip>
                    ))}
                  </View>
                </>
              ) : null}

              <Checkbox.Item
                label="All Day"
                status={currentEntry.isAllDay ? 'checked' : 'unchecked'}
                onPress={() =>
                  setCurrentEntry((prev) => ({
                    ...prev,
                    isAllDay: !prev.isAllDay,
                    startTime: !prev.isAllDay ? '00:00' : '09:00',
                    endTime: !prev.isAllDay ? '23:59' : '17:00',
                  }))
                }
                position="leading"
              />

              <View style={styles.row}>
                <TextInput
                  mode="outlined"
                  label="Start Time"
                  value={currentEntry.startTime}
                  onChangeText={(value) => setCurrentEntry((prev) => ({ ...prev, startTime: value }))}
                  style={styles.flex}
                  disabled={currentEntry.isAllDay}
                  editable={!pitchSaving}
                />
                <TextInput
                  mode="outlined"
                  label="End Time"
                  value={currentEntry.endTime}
                  onChangeText={(value) => setCurrentEntry((prev) => ({ ...prev, endTime: value }))}
                  style={styles.flex}
                  disabled={currentEntry.isAllDay}
                  editable={!pitchSaving}
                />
              </View>
              <TextInput
                mode="outlined"
                label="Notes"
                multiline
                value={currentEntry.notes}
                onChangeText={(value) => setCurrentEntry((prev) => ({ ...prev, notes: value }))}
                editable={!pitchSaving}
              />
              <Text style={styles.smallMuted}>Notes added here are public and visible on your pitch.</Text>
              <Button mode="contained" onPress={handleAddAvailability}>Add Availability</Button>
              {slotDraftDirty ? <Button onPress={() => {
                setCurrentEntry({ date: '', startTime: '09:00', endTime: '17:00', isAllDay: false, notes: '' });
                setSelectedDates([]);
                setIsRecurring(false);
                setRecurringDays([]);
                setRecurringEndDate('');
                setAvailabilityError(null);
              }}>Clear unfinished time slot</Button> : null}

              <Text style={styles.label}>Your Time Slots</Text>
              {availabilityEntries.length === 0 ? (
                <Text style={styles.smallMuted}>No time slots added yet.</Text>
              ) : (
                availabilityEntries.map((entry, index) => (
                  <View key={`${entry.date}-${index}`} style={styles.slotItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '600' }}>
                        {formatSlotLabel(entry)}
                      </Text>
                      {entry.notes ? <Text style={styles.smallMuted}>{entry.notes}</Text> : null}
                    </View>
                    <Button textColor={colors.danger} onPress={() => handleDeleteAvailability(index)}>Delete</Button>
                  </View>
                ))
              )}
                </>
              )}
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          {existingPostId ? (
            <Button
              testID={`pitch-delete-request-${existingPostId}`}
              accessibilityLabel={`Delete pitch ${existingPostId}`}
              textColor={colors.danger}
              onPress={onRequestDelete || onDelete}
              disabled={pitchSaving || deleteBusy || deleteConfirmOpen}
            >
              Delete Pitch
            </Button>
          ) : <View />}
          <Button onPress={handleBackTab} disabled={pitchSaving || deleteBusy || deleteConfirmOpen || tabIndex === 0}>Back</Button>
          <Button mode="contained" onPress={handleNextTab} disabled={pitchSaving || deleteBusy || deleteConfirmOpen}>
            {pitchSaving ? 'Saving...' : tabIndex === lastTabIndex ? (existingPostId ? 'Update Availability' : 'Post Availability') : 'Next'}
          </Button>
          <Button onPress={onClose} disabled={pitchSaving || deleteBusy || deleteConfirmOpen}>Cancel</Button>
        </View>

        </>}
        {defaultsStatus !== 'ready' ? <Button onPress={onClose}>Cancel</Button> : null}
        <DatePickerModal
          mode="single"
          locale="en"
          visible={recurringEndPickerOpen}
          onDismiss={() => setRecurringEndPickerOpen(false)}
          date={recurringEndDate ? fromIsoDate(recurringEndDate) : new Date()}
          onConfirm={({ date }) => {
            setRecurringEndDate(date ? toIsoDate(date) : '');
            setRecurringEndPickerOpen(false);
          }}
        />
      </Modal>
      <ConfirmDialog
        open={Boolean(deleteConfirmOpen)}
        title="Delete this pitch?"
        body={`Headline: ${capturedHeadline || pitchForm.headline || 'Talent availability'}\nReference: ${capturedReferenceCode || (capturedPostId ? `REF-${capturedPostId}` : (existingPostId ? `REF-${existingPostId}` : 'N/A'))}\nPost ID: ${capturedPostId || existingPostId || 'Unknown'}`}
        confirmLabel="Delete this pitch"
        busyLabel="Deleting…"
        busy={Boolean(deleteBusy)}
        destructive={true}
        confirmTestID="pitch-delete-confirm"
        onConfirm={onConfirmDelete || (() => {})}
        onClose={onCancelDelete || (() => {})}
      />
    </Portal>
  );
}

const styles = StyleSheet.create({
  modal: {
    margin: 12,
    backgroundColor: colors.surfaceBg,
    borderRadius: 16,
    padding: 14,
    maxHeight: '94%',
  },
  title: { fontWeight: '700', marginBottom: 8 },
  tabBody: { gap: 10, paddingVertical: 8 },
  warningBox: { backgroundColor: themed('#FFF1F2', colors.status.red.bg), borderWidth: 1, borderColor: themed('#F87171', colors.border), borderRadius: 12, padding: 12 },
  warningText: { color: colors.dangerText, fontWeight: '700', fontSize: 12, textAlign: 'center' },
  infoBox: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.divider, borderRadius: 12, padding: 12, gap: 4 },
  infoTitle: { fontWeight: '700', color: colors.textStrong },
  errorText: { color: colors.dangerText, fontSize: 13 },
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
  label: { fontWeight: '600', color: colors.textStrong },
  modeTabs: { alignSelf: 'center', maxWidth: 520 },
  modeDescription: { color: colors.textSubtle, fontSize: 12, fontWeight: '600', textAlign: 'center', alignSelf: 'center', maxWidth: 520 },
  checkboxItem: { paddingVertical: 0 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  smallMuted: { color: colors.textSubtle, fontSize: 12 },
  hint: { color: colors.textSubtle, fontSize: 11 },
  calendarPanel: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 12,
    padding: 6,
    gap: 6,
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarTitle: { fontWeight: '700', color: colors.textStrong },
  calendarWeekHead: {
    flexDirection: 'row',
  },
  calendarWeekText: {
    flex: 1,
    textAlign: 'center',
    color: colors.textSubtle,
    fontSize: 11,
    fontWeight: '700',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  calendarCell: {
    width: '13.65%',
    height: 30,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceBg,
  },
  calendarCellMuted: { opacity: 0.35 },
  calendarCellSaved: { borderColor: themed('#A5B4FC', colors.accent), borderWidth: 2 },
  calendarCellRecurring: { backgroundColor: themed('#DCFCE7', colors.status.green.bg), borderColor: themed('#86EFAC', colors.border) },
  calendarCellSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  calendarCellWithEntry: { borderColor: themed('#7C3AED', colors.tone.violet.fg), borderWidth: 2 },
  calendarCellText: { color: colors.textStrong, fontWeight: '600', fontSize: 12 },
  calendarCellTextRecurring: { color: themed('#166534', colors.status.green.fg), fontWeight: '800' },
  calendarCellTextSelected: { color: '#FFFFFF' },
  selectedDaysPanel: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  selectedDaysHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectedDayCard: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 10,
    padding: 8,
    gap: 8,
  },
  slotItem: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
  },
});
