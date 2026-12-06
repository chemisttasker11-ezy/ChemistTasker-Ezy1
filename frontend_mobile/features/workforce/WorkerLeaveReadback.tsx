import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { WorkforceLeave, WorkforceLeaveType } from '@chemisttasker/shared-core';
import { Button } from '@/components/ui/Button';
import { pharmacyTime } from '@/features/attendance/displayTime';
import { colors, font, radius, space, type } from '@/constants/tokens';
import LeavePayTreatment from './LeavePayTreatment';
import { LeaveBalanceEstimate } from './LeaveBalanceSummary';

const leaveNames: Record<WorkforceLeaveType, string> = {
  ANNUAL: 'Annual leave', SICK: 'Sick leave', CARER: 'Carer’s leave',
  COMPASSIONATE: 'Compassionate leave', STUDY: 'Study leave', UNPAID: 'Unpaid leave', OTHER: 'Other leave',
};

const outcomes = {
  PENDING: { label: 'Waiting for approval', detail: 'Your pharmacy hasn’t decided yet. Follow your current roster unless your pharmacy tells you otherwise.', tone: colors.status.amber },
  APPROVED: { label: 'Approved', detail: 'Your pharmacy approved this leave.', tone: colors.status.green },
  REJECTED: { label: 'Not approved', detail: 'Your pharmacy didn’t approve this request.', tone: colors.status.red },
  CANCELLED: { label: 'Cancelled', detail: 'This request is no longer active.', tone: colors.tone.violet },
};

const leaveTime = (instant: string, timeZone?: string) => {
  const time = pharmacyTime(instant, timeZone);
  return time === '—' ? 'Time unavailable' : time;
};

export default function WorkerLeaveReadback({ row, busy, onCancel }: { row: WorkforceLeave; busy: boolean; onCancel: () => void }) {
  const status = String(row.status || '').toUpperCase() as keyof typeof outcomes;
  const outcome = outcomes[status];
  const assignments = row.affected_assignments ?? [];
  const showOverlap = (status === 'PENDING' || status === 'APPROVED') && assignments.length > 0;
  const note = typeof row.note === 'string' ? row.note : '';
  const managerNote = typeof row.manager_note === 'string' ? row.manager_note : '';

  return <View style={styles.request}>
    <View style={styles.head}>
      <View style={styles.summary}>
        <Text accessibilityRole="header" style={styles.heading}>{leaveNames[row.leave_type] ?? 'Leave request'}</Text>
        <Text style={[styles.badge, { color: outcome?.tone.fg ?? colors.textSecondary, backgroundColor: outcome?.tone.bg ?? colors.subtleBg }]}>
          {outcome?.label ?? 'Status unavailable'}
        </Text>
      </View>
      <Text style={styles.pharmacy}>{row.pharmacy_name || 'Pharmacy'}</Text>
    </View>

    <View style={styles.detail}>
      <View style={styles.dates}>
        <Text style={styles.body}>From: {leaveTime(row.start_at, row.timezone)}</Text>
        <Text style={styles.body}>Until: {leaveTime(row.end_at, row.timezone)}</Text>
      </View>
      {outcome ? <Text style={styles.body}>{outcome.detail}</Text> : null}
    </View>

    {showOverlap ? <View style={styles.detail}>
      <Text accessibilityRole="header" style={styles.pharmacy}>{status === 'APPROVED' ? 'Rostered shifts affected' : 'Overlapping shifts'}</Text>
      {assignments.map(assignment => <View key={assignment.assignment_id} style={styles.overlap}>
        <Text style={styles.body}>Starts: {leaveTime(assignment.start_at, assignment.timezone || row.timezone)}</Text>
        <Text style={styles.body}>Ends: {leaveTime(assignment.end_at, assignment.timezone || row.timezone)}</Text>
      </View>)}
    </View> : null}

    {(note || managerNote) ? <View style={styles.detail}>
      {note ? <><Text style={styles.pharmacy}>Your note</Text><Text style={styles.body}>{note}</Text></> : null}
      {managerNote ? <><Text style={styles.pharmacy}>Pharmacy note</Text><Text style={styles.body}>{managerNote}</Text></> : null}
    </View> : null}

    <LeaveBalanceEstimate value={row.leave_balance} />
    {row.status === 'APPROVED' ? <LeavePayTreatment value={row.pay_treatment} /> : null}
    {status === 'PENDING' ? <Button variant="outlined" label="Cancel request" disabled={busy} onPress={onCancel} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  request: { gap: space.md, borderBottomColor: colors.border, borderBottomWidth: 1, paddingVertical: space.md },
  head: { gap: space.xs },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', rowGap: space.xs, columnGap: space.sm },
  heading: { maxWidth: '100%', color: colors.textPrimary, fontFamily: font.outfit.medium, fontSize: type.titleMedium.fontSize, lineHeight: type.titleMedium.lineHeight },
  pharmacy: { color: colors.textPrimary, fontFamily: font.inter.semiBold, fontSize: type.bodyMedium.fontSize, lineHeight: type.bodyMedium.lineHeight },
  body: { color: colors.textSecondary, fontFamily: font.inter.regular, fontSize: type.bodyMedium.fontSize, lineHeight: type.bodyMedium.lineHeight },
  detail: { gap: space.xs },
  dates: { borderLeftWidth: 1, borderLeftColor: colors.tone.violet.border, paddingLeft: space.sm, gap: space.xxs },
  overlap: { backgroundColor: colors.subtleBg, borderRadius: radius.control, padding: space.sm, gap: space.xs },
  badge: {
    alignSelf: 'flex-start', maxWidth: '100%', paddingVertical: space.xs, paddingHorizontal: space.sm, borderRadius: radius.control,
    fontFamily: font.inter.semiBold, fontSize: type.labelMedium.fontSize, lineHeight: type.labelMedium.lineHeight,
  },
});
