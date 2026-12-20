import { formatSlotLabel } from '@chemisttasker/shared-core';
import type { Dispatch, SetStateAction } from 'react';
import { Platform, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import {
  Button,
  Checkbox,
  Chip,
  Surface,
  Text,
  TextInput,
  Switch,
} from 'react-native-paper';
import {
  formatAuDate,
  formatLongSlotDate,
  type PharmacyHoursForDate,
  type SlotEntry,
  type SlotTime,
} from './PostShiftScreen.helpers';
import { ChevronLeft, ChevronRight, Plus, Pencil, Trash2 } from 'lucide-react-native';
import { colors, radius, space, touch } from '@/constants/tokens';
import { styles } from './PostShiftScreen.styles';

type Setter<T> = Dispatch<SetStateAction<T>>;

type CalendarCell = {
  iso: string;
  day: number;
  inMonth: boolean;
};

type Props = {
  flexibleTiming: boolean; setFlexibleTiming: Setter<boolean>;
  selectedDates: string[];
  setSelectedDates: Setter<string[]>;
  slotDate: string;
  setSlotDate: Setter<string>;
  slotStart: string;
  setSlotStart: Setter<string>;
  slotEnd: string;
  setSlotEnd: Setter<string>;
  setSlotDatePickerOpen: Setter<boolean>;
  slotDateHours: PharmacyHoursForDate | null;
  postingWindow: { minIso: string; maxIso: string };
  calendarMonthAnchor: Date;
  setCalendarMonthAnchor: Setter<Date>;
  monthLabel: string;
  monthCalendarCells: CalendarCell[];
  selectedDateSet: Set<string>;
  slotDateSet: Set<string>;
  getDefaultTimesForDate: (date: string, fallback?: SlotTime) => PharmacyHoursForDate;
  selectedDateTimes: Record<string, SlotTime>;
  setSelectedDateTimes: Setter<Record<string, SlotTime>>;
  slotRecurring: boolean;
  setSlotRecurring: Setter<boolean>;
  slotRecurringDays: number[];
  toggleRecurringDay: (day: number) => void;
  slotRecurringEnd: string;
  setRecurringEndPickerOpen: Setter<boolean>;
  singleUserOnly: boolean;
  setSingleUserOnly: Setter<boolean>;
  closedSelectedDates: Array<{ date: string; hours: PharmacyHoursForDate }>;
  addAllSelectedSlots: () => void;
  addSelectedDateSlot: (date: string) => void;
  slots: SlotEntry[];
  addManualSlot: () => void;
  editSlot: (index: number) => void;
  removeSlot: (index: number) => void;
};

const chipStyle = (selected: boolean) => [
  styles.chip,
  selected ? styles.chipSelected : styles.chipUnselected,
];

const chipTextStyle = (selected: boolean) =>
  selected ? styles.chipTextSelected : styles.chipText;

export default function PostShiftTimetableStep({
  flexibleTiming, setFlexibleTiming,
  selectedDates,
  setSelectedDates,
  slotDate,
  setSlotDate,
  slotStart,
  setSlotStart,
  slotEnd,
  setSlotEnd,
  setSlotDatePickerOpen,
  slotDateHours,
  postingWindow,
  calendarMonthAnchor,
  setCalendarMonthAnchor,
  monthLabel,
  monthCalendarCells,
  selectedDateSet,
  slotDateSet,
  getDefaultTimesForDate,
  selectedDateTimes,
  setSelectedDateTimes,
  slotRecurring,
  setSlotRecurring,
  slotRecurringDays,
  toggleRecurringDay,
  slotRecurringEnd,
  setRecurringEndPickerOpen,
  singleUserOnly,
  setSingleUserOnly,
  closedSelectedDates,
  addAllSelectedSlots,
  addSelectedDateSlot,
  slots,
  addManualSlot,
  editSlot,
  removeSlot,
}: Props) {
  const minMonth = postingWindow.minIso.slice(0, 7);
  const maxMonth = postingWindow.maxIso.slice(0, 7);
  const currentMonth = [calendarMonthAnchor.getFullYear(),
    String(calendarMonthAnchor.getMonth() + 1).padStart(2, '0')].join('-');
  const previousDisabled = currentMonth <= minMonth;
  const nextDisabled = currentMonth >= maxMonth;

  const { width, fontScale } = useWindowDimensions();
  const dateOnOwnLine = width <= 360 || fontScale >= 1.3;

  return (
    <>
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',minHeight:touch.min,paddingVertical:space.xs}}>
        <Text style={{color:colors.textPrimary}}>Start and finish times can move a little</Text>
        <Switch accessibilityLabel="Start and finish times can move a little" value={flexibleTiming} onValueChange={setFlexibleTiming} />
      </View>
    <Surface style={styles.card} elevation={1}>
      <View style={styles.slotHeader}>
        <Text style={styles.label}>Your dates</Text>
        <Button
          mode="contained"
          onPress={addManualSlot}
          icon="plus"
          style={styles.primaryBtn}
          contentStyle={{ minHeight: touch.min }}
          labelStyle={styles.primaryBtnText}
        >
          Add date
        </Button>
      </View>

      <View style={[styles.slotRow, dateOnOwnLine && { flexWrap: 'wrap' }]}>
        <TextInput
          mode="outlined"
          label="Date"
          value={
            selectedDates.length > 0
              ? `${selectedDates.length} dates selected`
              : formatAuDate(slotDate)
          }
          style={[styles.slotInput, dateOnOwnLine && { flexBasis: '100%' }]}
          placeholder="Select date(s)"
          right={
            <TextInput.Icon
              icon="calendar"
              accessibilityLabel="Open shift date picker"
              onPress={() => setSlotDatePickerOpen(true)}
            />
          }
          editable={false}
        />
        <TextInput
          mode="outlined"
          label="Start"
          value={slotStart}
          onChangeText={setSlotStart}
          style={styles.slotInput}
          placeholder="09:00"
        />
        <TextInput
          mode="outlined"
          label="End"
          value={slotEnd}
          onChangeText={setSlotEnd}
          style={styles.slotInput}
          placeholder="17:00"
        />
      </View>

      {slotDateHours?.closed ? (
        <View style={styles.closedNotice}>
          <Text style={styles.closedNoticeText}>
            This pharmacy is marked closed on this {slotDateHours.label}. You can still edit the times and add the shift.
          </Text>
        </View>
      ) : null}

      <Surface style={styles.calendarPanel} elevation={0}>
        <View style={styles.calendarHeader}>
          <TouchableOpacity
            style={{ minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' }}
            disabled={previousDisabled}
            accessibilityState={{ disabled: previousDisabled }}
            onPress={() =>
              setCalendarMonthAnchor(
                (previous) =>
                  new Date(previous.getFullYear(), previous.getMonth() - 1, 1),
              )
            }
            accessibilityLabel="Previous month"
          >
            <ChevronLeft size={20} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.calendarTitle}>{monthLabel}</Text>
          <TouchableOpacity
            style={{ minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' }}
            disabled={nextDisabled}
            accessibilityState={{ disabled: nextDisabled }}
            onPress={() =>
              setCalendarMonthAnchor(
                (previous) =>
                  new Date(previous.getFullYear(), previous.getMonth() + 1, 1),
              )
            }
            accessibilityLabel="Next month"
          >
            <ChevronRight size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={styles.calendarWeekHead}>
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => (
            <Text key={`${day}-${index}`} style={styles.calendarWeekText}>
              {day}
            </Text>
          ))}
        </View>

        <View style={styles.calendarGrid}>
          {monthCalendarCells.map((cell, index) => {
            if (!cell.inMonth) {
              return (
                <View
                  key={`${cell.iso}-${index}`}
                  style={[styles.calendarCell, styles.calendarCellPad]}
                />
              );
            }

            const disabled = cell.iso < postingWindow.minIso || cell.iso > postingWindow.maxIso;
            const isSelected = selectedDateSet.has(cell.iso);
            const hasSlot = slotDateSet.has(cell.iso);
            const hours = getDefaultTimesForDate(cell.iso);

            return (
              <TouchableOpacity
                key={`${cell.iso}-${index}`}
                disabled={disabled}
                accessibilityRole={Platform.OS === 'web' ? 'button' : 'checkbox'}
                {...(Platform.OS === 'web' ? { 'aria-pressed': isSelected } : {})}
                accessibilityLabel={formatLongSlotDate(cell.iso) + (hasSlot ? ', already added' : '')}
                accessibilityState={Platform.OS === 'web' ? { disabled } : { disabled, checked: isSelected }}
                style={[
                  styles.calendarCell,
                  disabled && { opacity: 0.35 },
                  hours.closed && styles.calendarCellClosed,
                  isSelected && styles.calendarCellSelected,
                  hours.closed &&
                    isSelected &&
                    styles.calendarCellClosedSelected,
                  hasSlot && styles.calendarCellWithSlot,
                ]}
                onPress={() => {
                  setSlotDate(cell.iso);
                  setSlotStart(hours.startTime);
                  setSlotEnd(hours.endTime);
                  setSelectedDates((previous) =>
                    previous.includes(cell.iso)
                      ? previous.filter((date) => date !== cell.iso)
                      : [...previous, cell.iso].sort(),
                  );
                  setSelectedDateTimes((previous) => {
                    const next = { ...previous };
                    if (selectedDateSet.has(cell.iso)) {
                      delete next[cell.iso];
                    } else if (!next[cell.iso]) {
                      next[cell.iso] = {
                        startTime: hours.startTime,
                        endTime: hours.endTime,
                      };
                    }
                    return next;
                  });
                }}
              >
                <Text
                  style={[
                    styles.calendarCellText,
                    isSelected && styles.calendarCellTextSelected,
                  ]}
                >
                  {cell.day}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={styles.hint}>
          Blue: picked, not yet added. Purple outline: already in your dates.
        </Text>
      </Surface>

      <View style={[styles.row, { minHeight: touch.min }]}>
        <Checkbox
          status={slotRecurring ? 'checked' : 'unchecked'}
          onPress={() => setSlotRecurring((value) => !value)}
        />
        <Text style={styles.rowText}>Repeat every week</Text>
      </View>

      {slotRecurring ? (
        <>
          <View style={styles.recurringRow}>
            {[0, 1, 2, 3, 4, 5, 6].map((day) => (
              <Chip
                key={day}
                selected={slotRecurringDays.includes(day)}
                onPress={() => toggleRecurringDay(day)}
                style={chipStyle(slotRecurringDays.includes(day))}
                textStyle={chipTextStyle(slotRecurringDays.includes(day))}
              >
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'][day]}
              </Chip>
            ))}
          </View>
          <TextInput
            mode="outlined"
            label="Repeat until"
            value={formatAuDate(slotRecurringEnd)}
            style={styles.input}
            placeholder="DD/MM/YYYY"
            right={
              <TextInput.Icon
                icon="calendar"
                onPress={() => setRecurringEndPickerOpen(true)}
              />
            }
            editable={false}
          />
        </>
      ) : null}

      <View style={[styles.row, { minHeight: touch.min }]}>
        <Checkbox
          status={singleUserOnly ? 'checked' : 'unchecked'}
          onPress={() => setSingleUserOnly((value) => !value)}
        />
        <Text style={styles.rowText}>One person works every date</Text>
      </View>

      {selectedDates.length > 0 ? (
        <View style={styles.selectedDaysPanel}>
          <View style={styles.selectedDaysHeader}>
            <Text style={styles.label}>Dates picked on the calendar</Text>
            <View style={styles.selectedDaysActions}>
              <Button
                mode="contained"
                onPress={addAllSelectedSlots}
                icon="plus"
                style={styles.primaryBtn}
                contentStyle={{ minHeight: touch.min }}
                labelStyle={styles.primaryBtnText}
              >
                Add all
              </Button>
              <Button
                mode="text"
                onPress={() => {
                  setSelectedDates([]);
                  setSelectedDateTimes({});
                }}
                contentStyle={{ minHeight: touch.min }}
              >
                Clear
              </Button>
            </View>
          </View>

          {closedSelectedDates.length > 0 ? (
            <View style={styles.closedNotice}>
              <Text style={styles.closedNoticeText}>
                {closedSelectedDates.length} selected date
                {closedSelectedDates.length > 1 ? 's are' : ' is'} marked closed for this pharmacy. They stay selected and the times remain editable.
              </Text>
            </View>
          ) : null}

          <View style={{ gap: 10 }}>
            {selectedDates.map((date) => {
              const times = selectedDateTimes[date] || {
                startTime: slotStart,
                endTime: slotEnd,
              };
              const hours = getDefaultTimesForDate(date, times);

              return (
                <Surface
                  key={date}
                  style={[
                    styles.selectedDayCard,
                    hours.closed && styles.selectedDayCardClosed,
                  ]}
                  elevation={0}
                >
                  <View style={styles.selectedDayHeader}>
                    <View style={styles.selectedDayChipRow}>
                      <Chip
                        onClose={() => {
                          setSelectedDates((previous) =>
                            previous.filter((value) => value !== date),
                          );
                          setSelectedDateTimes((previous) => {
                            const next = { ...previous };
                            delete next[date];
                            return next;
                          });
                        }}
                        style={styles.chipUnselected}
                        textStyle={styles.chipText}
                      >
                        {formatAuDate(date)}
                      </Chip>

                      {hours.closed ? (
                        <Chip
                          icon="block-helper"
                          style={styles.closedChip}
                          textStyle={styles.closedChipText}
                        >
                          Closed {hours.label}
                        </Chip>
                      ) : null}
                    </View>

                    <TouchableOpacity
                      style={[styles.selectedDayAddBtn, { minWidth: touch.min, minHeight: touch.min }]}
                      onPress={() => addSelectedDateSlot(date)}
                      accessibilityLabel="Add slot for date"
                    >
                      <Plus size={18} color={colors.onPrimary} />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.slotRow}>
                    <TextInput
                      mode="outlined"
                      label="Start"
                      value={times.startTime}
                      onChangeText={(value) =>
                        setSelectedDateTimes((previous) => ({
                          ...previous,
                          [date]: {
                            startTime: value,
                            endTime: times.endTime,
                          },
                        }))
                      }
                      style={styles.slotInput}
                      placeholder="09:00"
                    />
                    <TextInput
                      mode="outlined"
                      label="End"
                      value={times.endTime}
                      onChangeText={(value) =>
                        setSelectedDateTimes((previous) => ({
                          ...previous,
                          [date]: {
                            startTime: times.startTime,
                            endTime: value,
                          },
                        }))
                      }
                      style={styles.slotInput}
                      placeholder="17:00"
                    />
                  </View>
                </Surface>
              );
            })}
          </View>

          <Text style={styles.hint}>
            Adjust times per day, then use the purple plus to add one day or Add all to add everything at once.
          </Text>
        </View>
      ) : null}

      <View style={{ gap: 8, marginTop: 8 }}>
        {slots.map((slot, index) => (
          <Surface
            key={`${slot.date}-${index}`}
            style={styles.slotItem}
            elevation={0}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.slotText}>
                {formatSlotLabel(slot)}
              </Text>
              {slot.isRecurring ? (
                <Text style={styles.slotRecurringText}>
                  Recurring: {slot.recurringDays.join(', ')} until{' '}
                  {slot.recurringEndDate
                    ? formatLongSlotDate(slot.recurringEndDate)
                    : 'N/A'}
                </Text>
              ) : null}
            </View>
            <View style={styles.slotActions}>
              <TouchableOpacity
                style={{ minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => editSlot(index)}
                accessibilityLabel="Edit slot"
              >
                <Pencil size={18} color={colors.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={{ minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => removeSlot(index)}
                accessibilityLabel="Delete slot"
              >
                <Trash2 size={18} color={colors.status.red.fg} />
              </TouchableOpacity>
            </View>
          </Surface>
        ))}
        {slots.length === 0 && (
          <Text style={styles.hint}>
            Add at least one slot (date + start/end time).
          </Text>
        )}
      </View>
    </Surface>
    </>
  );
}
