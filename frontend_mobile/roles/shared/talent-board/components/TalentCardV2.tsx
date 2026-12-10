import skillsRegistry from '@chemisttasker/shared-core/skills_registry.json';
import { skillEvidenceState, skillLabel } from '@chemisttasker/shared-core';
import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Button, Card, Chip, IconButton, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SkillIcon } from '../../../../components/SkillIcon';
import { VerificationBadges } from '../../skills/VerificationBadges';
import { WorkerSkillRows } from '../../skills/WorkerSkillRows';
import { Candidate } from '../types';

import { ReportButton } from '../../skills/ReportButton';
import { colors, themed } from '@/constants/tokens';
const formatAuSlotDate = (date: string) => {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const formatAuSlotTime = (time?: string | null) => {
  if (!time) return '';
  const [hourRaw, minuteRaw] = String(time).slice(0, 5).split(':').map(Number);
  if (!Number.isFinite(hourRaw) || !Number.isFinite(minuteRaw)) return String(time);
  const d = new Date(2000, 0, 1, hourRaw, minuteRaw);
  return d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true });
};

const formatSlotTimeRange = (slot: { startTime?: string | null; endTime?: string | null; isAllDay?: boolean }) => {
  if (slot.isAllDay) return 'All day';
  const start = formatAuSlotTime(slot.startTime);
  const end = formatAuSlotTime(slot.endTime);
  return start && end ? `${start} - ${end}` : 'Time not set';
};

export default function TalentCardV2({
  candidate,
  onViewCalendar,
  onRequestBooking,
  onToggleLike,
  canViewAvailability,
  canRequestBooking,
}: {
  candidate: Candidate;
  onViewCalendar: (candidate: Candidate) => void;
  onRequestBooking: (candidate: Candidate) => void;
  onToggleLike: (candidate: Candidate) => void;
  canViewAvailability?: boolean;
  canRequestBooking?: boolean;
}) {
  const [availabilityExpanded, setAvailabilityExpanded] = useState(false);
  const availabilitySlots = (candidate.availableSlots || [])
    .filter((slot) => slot?.date)
    .sort((a, b) => `${a.date}T${a.startTime || ''}`.localeCompare(`${b.date}T${b.startTime || ''}`));
  const availabilityPreview = availabilitySlots.slice(0, 2);
  const remainingSlots = Math.max(availabilitySlots.length - availabilityPreview.length, 0);
  const showCalendarButton = (candidate.availableDates || []).length > 0;
  const isFullTimeApplication = Boolean(candidate.isFullTimeApplication || candidate.postKind === 'FULL_TIME_APPLICATION');
  const travelStateLabel =
    candidate.willingToTravel && (candidate.travelStates || []).length > 0
      ? `Open to Travel: ${(candidate.travelStates || []).join(', ')}`
      : candidate.willingToTravel
        ? 'Open to Travel'
        : candidate.coverageRadius;
  const roleLower = (candidate.role || '').toLowerCase();
  const isStudentLike = roleLower.includes('student') || roleLower.includes('intern');
  const isPharmacist = roleLower.includes('pharmacist');
  const iconColor = isStudentLike ? themed('#16A34A', colors.status.green.fg) : isPharmacist ? themed('#4F46E5', colors.accent) : themed('#D97706', colors.status.amber.fg);
  const avatarBg = isStudentLike ? themed('#ECFDF3', colors.status.green.bg) : isPharmacist ? colors.accentSoftBg : themed('#FFFBEB', colors.status.amber.bg);
  const avatarBorder = isStudentLike ? '#86EFAC' : isPharmacist ? '#C7D2FE' : '#FDE68A';
  const roleIconName = isStudentLike ? 'school-outline' : isPharmacist ? 'pill' : 'briefcase-outline';

  return (
    <Card mode="outlined" style={styles.card}>
      <View style={styles.topBar}>
        <View style={styles.topRow}>
          <Text variant="bodyMedium" style={styles.cityText}>{candidate.city || candidate.state}</Text>
          <Text style={styles.ref}>{candidate.refId}</Text>
        </View>
        <View style={styles.topMetaRow}>
          <Chip compact style={styles.travelChip}>{travelStateLabel}</Chip>
        </View>
      </View>

      <Card.Content style={styles.content}>
        <View style={styles.identityRow}>
          <View style={styles.identityLeft}>
            <View style={[styles.avatarCircle, { backgroundColor: avatarBg, borderColor: avatarBorder }]}>
              <MaterialCommunityIcons name={roleIconName as any} size={28} color={iconColor} />
            </View>
            <View style={styles.roleBlock}>
              <View style={styles.roleRow}>
                <Text variant="titleMedium" style={styles.role}>{candidate.role}</Text>
                {candidate.experienceBadge ? <Chip compact>{candidate.experienceBadge}</Chip> : null}
              </View>
            </View>
          </View>
          <Text style={styles.rating}>{candidate.ratingCount > 0 ? `★ ${candidate.ratingAverage.toFixed(1)} (${candidate.ratingCount})` : 'No reviews yet'}</Text>
        </View>

        <View style={{ gap: 8 }}>
          <Text variant="bodySmall" style={styles.subtle}>{candidate.headline}</Text>
          {candidate.verification ? <VerificationBadges summary={candidate.verification} role={candidate.role} compact /> : null}
        </View>
        {candidate.pitch ? <Text style={styles.pitch}>“{candidate.pitch}”</Text> : null}

        <View style={styles.detailsCol}>
          <View style={styles.headerMetaRow}>
            <View style={styles.engagementRow}>
            <Chip compact style={styles.engagementChip}>
              Engagement: {candidate.workTypes.length ? candidate.workTypes.join(', ') : '-'}
            </Chip>
          </View>
          </View>

          <View style={styles.availabilityBox}>
            <View style={styles.availabilityHeader}>
              <Text variant="bodyMedium">{isFullTimeApplication ? 'Open to Opportunities' : 'Availability'}</Text>
              {!isFullTimeApplication && showCalendarButton && canViewAvailability !== false ? (
                <Button compact onPress={() => onViewCalendar(candidate)} textColor={themed('#4F46E5', colors.accent)}>View Calendar</Button>
              ) : null}
            </View>

            {isFullTimeApplication ? (
              <Text variant="bodySmall" style={styles.subtle}>Open anytime</Text>
            ) : showCalendarButton ? (
              <View style={styles.availabilityList}>
                <TouchableOpacity style={styles.accordionToggle} onPress={() => setAvailabilityExpanded((value) => !value)}>
                  <Text style={styles.slotCount}>
                    {availabilitySlots.length} available slot{availabilitySlots.length === 1 ? '' : 's'}
                    {remainingSlots > 0 ? ` (${remainingSlots} more)` : ''}
                  </Text>
                  <MaterialCommunityIcons name={availabilityExpanded ? 'chevron-up' : 'chevron-down'} size={20} color={themed('#4F46E5', colors.accent)} />
                </TouchableOpacity>
                {(availabilityExpanded ? availabilitySlots : availabilityPreview).map((slot, index) => (
                  <View key={`${slot.date}-${slot.startTime}-${index}`} style={styles.slotRow}>
                    <MaterialCommunityIcons name="map-marker-outline" size={16} color={themed('#4F46E5', colors.accent)} style={{ marginTop: 1 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.slotDate}>{formatAuSlotDate(slot.date)}</Text>
                      <View style={styles.slotTimeRow}>
                        <MaterialCommunityIcons name="clock-outline" size={13} color={colors.textSubtle} />
                        <Text style={styles.slotTime}>
                          {formatSlotTimeRange(slot)}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <Text variant="bodySmall" style={styles.subtle}>No dates shared yet</Text>
            )}
          </View>

          {!candidate.isExplorer ? (
            <View style={styles.skillsBlock}>
              <WorkerSkillRows skills={[...candidate.clinicalServices, ...candidate.dispenseSoftware, ...candidate.expandedScope]} verification={candidate.verification ?? null} />
            </View>
          ) : null}
        </View>

        {isFullTimeApplication && canRequestBooking ? (
          <View style={styles.bookingRow}>
            <Button mode="contained" onPress={() => onRequestBooking(candidate)} buttonColor="#4F46E5" textColor="#FFFFFF">
              Propose Shift
            </Button>
          </View>
        ) : null}
        {!isFullTimeApplication && showCalendarButton && canRequestBooking ? (
          <View style={styles.bookingRow}>
            <Button mode="contained" onPress={() => onViewCalendar(candidate)} buttonColor="#4F46E5" textColor="#FFFFFF">
              Request Booking
            </Button>
          </View>
        ) : null}
      </Card.Content>

      <View style={styles.actions}>
        <ReportButton kind="talent" id={candidate.id} />
        <View style={styles.likeWrap}>
          <IconButton
            accessibilityLabel={candidate.isLikedByMe ? 'Remove saved card' : 'Save card privately'}
            accessibilityState={{ selected: candidate.isLikedByMe }}
            icon={candidate.isLikedByMe ? 'heart' : 'heart-outline'}
            iconColor={candidate.isLikedByMe ? colors.danger : colors.textSubtle}
            onPress={() => onToggleLike(candidate)}
            size={20}
          />
          <Text style={styles.subtle}>{candidate.isLikedByMe ? 'Saved' : 'Save'}</Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, backgroundColor: colors.surfaceBg },
  topBar: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    gap: 6,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  topMetaRow: { alignItems: 'flex-start' },
  cityText: { fontWeight: '600', color: colors.textStrong },
  ref: { color: colors.textFaint, fontFamily: 'monospace', fontSize: 11, letterSpacing: 0.3 },
  travelChip: { backgroundColor: colors.surfaceMuted },
  content: { gap: 10 },
  identityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  identityLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  avatarCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: themed('#C7D2FE', colors.border),
    backgroundColor: colors.accentSoftBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleBlock: { flex: 1, gap: 6 },
  detailsCol: { gap: 8 },
  headerMetaRow: { alignItems: 'flex-start' },
  roleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  role: { fontWeight: '700' },
  subtle: { color: colors.textSubtle },
  pitch: { color: colors.textSubtle, fontStyle: 'italic' },
  rating: { color: colors.textStrong, fontWeight: '700' },
  engagementRow: { alignItems: 'flex-start' },
  engagementChip: { backgroundColor: colors.accentSoftBg },
  availabilityBox: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.divider, borderRadius: 10, padding: 10, gap: 4 },
  availabilityHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  availabilityList: { gap: 6 },
  accordionToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  slotCount: { color: colors.textBody, fontSize: 12, fontWeight: '700' },
  slotRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  slotDate: { color: colors.textStrong, fontSize: 12, fontWeight: '700' },
  slotTimeRow: { flexDirection: 'row', gap: 4, alignItems: 'center', marginTop: 2 },
  slotTime: { color: colors.textSubtle, fontSize: 12 },
  bookingRow: { marginTop: 4, alignItems: 'flex-end' },
  skillsBlock: { gap: 4 },
  skillTitle: { color: colors.textBody, fontSize: 12 },
  actions: { paddingHorizontal: 8, paddingBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  likeWrap: { flexDirection: 'row', alignItems: 'center' },
});
