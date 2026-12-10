import React, { useEffect, useMemo, useState } from 'react';
import { SkillIcon } from '../../../components/SkillIcon';
import { SoftwarePicker, SOFTWARE_GROUP, roleSoftware } from '../../shared/skills/SoftwarePicker';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Checkbox, Chip, HelperText, Searchbar, Text } from 'react-native-paper';
import { updateOnboardingForm, searchRoleSkillGroups, normalizeSavedSkillCodes, normalizeVerification, skillId, skillLabel, workerSkillRole, claimModeLabel, evidenceExplainer, evidenceStateLabel, type EvidenceState } from '@chemisttasker/shared-core';
import { SkillEvidenceIcon } from '../../shared/skills/VerificationBadges';
import { pickSingleDocument, roleKey, toRNFile } from './shared';
import { useUnsavedChangesGuard } from '../../shared/forms/useUnsavedChangesGuard';
import { ProfileReadBoundary } from '../../shared/profile/ProfileReadBoundary';
import { SegmentTabs, tabPanelProps } from '@/components/ui/SegmentTabs';
import { colors, themed } from '@/constants/tokens';

type CertRow = { skill_code: string; path?: string; url?: string | null; uploaded_at?: string | null };
type ApiData = { skills?: string[]; skill_certificates?: CertRow[]; role_type?: string | null; verification?: unknown };

const registry = require('@chemisttasker/shared-core/skills_registry.json') as any;

export default function OtherStaffSkillsScreen() {
  return (
    <ProfileReadBoundary<ApiData> role={roleKey} page="skills">
      {(data, isCurrent) => <SkillsForm initial={data} isCurrent={isCurrent} />}
    </ProfileReadBoundary>
  );
}

function SkillsForm({ initial, isCurrent }: { initial: ApiData; isCurrent: () => boolean }) {
  const [subtype] = useState<string | null>(initial.role_type || null);
  const currentRole = workerSkillRole('otherstaff',subtype);
  const [query, setQuery] = useState('');
  const groups = useMemo(() => searchRoleSkillGroups(registry,currentRole,query).filter(group => group.key !== SOFTWARE_GROUP),[currentRole,query]);
  const software = useMemo(() => roleSoftware(currentRole, query), [currentRole, query]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('');
  const [selected, setSelected] = useState<string[]>(() => normalizeSavedSkillCodes(registry, initial.skills || []));
  const [evidence, setEvidence] = useState<Record<string, EvidenceState>>(() => normalizeVerification(initial.verification)?.skillEvidence ?? {});
  const [existingCerts, setExistingCerts] = useState<Record<string, CertRow>>(() => Object.fromEntries((initial.skill_certificates || []).map(row => [skillId(registry, row.skill_code) || row.skill_code, row])));
  const [pendingFiles, setPendingFiles] = useState<Record<string, any>>({});
  const unsaved = useUnsavedChangesGuard(
    { selected, pendingFiles },
    { onSave: () => save(), saving }
  );

  const skillIndex = useMemo(() => new Map(registry.skills.map((item: any) => [item.code,item])),[]);

  useEffect(() => {
    unsaved.markClean({ selected, pendingFiles: {} });
    // The keyed read boundary mounts this form once per successful account-scoped read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requiresCert = (code: string) => {
    const item = skillIndex.get(code) as any;
    return Boolean(item?.certificate && currentRole && !['familiarity','none'].includes(item.eligibility[currentRole]));
  };
  const hasExisting = (code: string) => Boolean(existingCerts[code]?.path || existingCerts[code]?.url);
  const hasPending = (code: string) => Boolean(pendingFiles[code]);

  const toggle = (code: string) => {
    setSelected((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
  };

  const pickForSkill = async (code: string) => {
    const asset = await pickSingleDocument();
    if (!asset || !isCurrent()) return;
    setPendingFiles((p) => ({ ...p, [code]: asset }));
  };


  const save = async () => {
    if (!isCurrent() || saving) return false;
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('tab', 'skills');
      fd.append('skills', JSON.stringify(selected));
      selected.forEach((code) => {
        if (pendingFiles[code]) fd.append(code, toRNFile(pendingFiles[code]));
      });
      const res: ApiData = (await updateOnboardingForm(roleKey, fd as any)) as any;
      if (!isCurrent()) return false;
      setSelected(normalizeSavedSkillCodes(registry, res?.skills || []));
      const map: Record<string, CertRow> = {};
      (res?.skill_certificates || []).forEach((row) => { map[skillId(registry, row.skill_code) || row.skill_code] = row; });
      setExistingCerts(map);
      setEvidence(normalizeVerification((res as any)?.verification)?.skillEvidence ?? {});
      setPendingFiles({});
      unsaved.markClean({ selected: normalizeSavedSkillCodes(registry, res?.skills || []), pendingFiles: {} });
      Alert.alert('Saved', 'Skills saved.');
    } catch (err: any) {
      if (!isCurrent()) return false;
      const resp = err?.response?.data;
      if (resp && typeof resp === 'object') {
        setError(Object.entries(resp).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`).join('\n'));
      } else {
        setError(err?.message || 'Failed to save skills.');
      }
      return false;
    } finally {
      if (isCurrent()) setSaving(false);
    }
  };

  const activeTab = groups.some(g => g.key === tab) ? tab : groups[0]?.key;
  const currentItems = query.trim() ? groups.flatMap(group => group.items) : groups.find(g => g.key === activeTab)?.items || [];

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="titleLarge" style={styles.title}>Skills</Text>
        <Text variant="bodySmall" style={styles.help}>Tick what you have done on the job, then the software you use: pharmacies match shifts on these. A certificate is never required; adding one earns a Verified mark on that skill once we have checked it.</Text>

        <Searchbar placeholder="Search skills or software" value={query} onChangeText={setQuery} accessibilityLabel="Search skills or software" />
        <Text style={styles.help}>{selected.filter(code => (skillIndex.get(code) as any)?.group !== SOFTWARE_GROUP).length} skills selected. There is no minimum.</Text>
        {groups.length > 0 && activeTab ? <SegmentTabs
          tabs={groups.map(group => ({ value: group.key, label: group.label }))}
          value={activeTab}
          onChange={setTab}
          label="Skill categories"
          idPrefix="otherstaff-skill-categories"
          mobileWrap
        /> : null}
        {currentRole && currentItems.length === 0 && software.length === 0 ? <Text accessibilityRole="alert">Nothing matches. Try a shorter word, such as Webster or Fred.</Text> : null}

        <View {...(activeTab ? tabPanelProps("otherstaff-skill-categories", activeTab) : {})}>
        {currentItems.map((item: any) => {
          const checked = selected.includes(item.code);
          const required = requiresCert(item.code);
          const state: EvidenceState = evidence[item.code] ?? (hasExisting(item.code) ? 'pending' : 'not_supplied');
          return (
            <View key={item.code} style={[styles.rowCard, checked && { borderColor: themed('#2463A6', colors.tone.blue.fg), backgroundColor: themed('#F0F6FC', colors.surfaceMuted) }]}>
              <View style={styles.rowTop}>
                <Checkbox.Item label="" accessibilityLabel={`Select ${item.label}`} style={{ width: 48, paddingHorizontal: 0 }} position="leading" disabled={saving} status={checked ? 'checked' : 'unchecked'} onPress={() => toggle(item.code)} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <SkillIcon skill={item.code} size={28} />
                    <Text style={[styles.itemLabel, { flexShrink: 1 }]}>{item.label}</Text>
                  </View>
                  {currentRole && claimModeLabel(item.eligibility[currentRole]) ? <Text style={styles.itemDesc}>{claimModeLabel(item.eligibility[currentRole])}</Text> : null}
                  {item.definition ? <Text style={styles.itemDesc}>{item.definition}</Text> : null}
                </View>
              </View>
              {checked && required ? (
                hasPending(item.code)
                  ? <Text style={styles.itemDesc}>Certificate selected · save to send it for checking</Text>
                  : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessible accessibilityLabel={`${evidenceStateLabel(state)}. ${evidenceExplainer(state, 'worker')}`}>
                      <SkillEvidenceIcon state={state} audience="worker" />
                      <Text style={styles.itemDesc}>{evidenceStateLabel(state)} · {state === 'not_supplied' ? 'certificate optional' : evidenceExplainer(state, 'worker')}</Text>
                    </View>
              ) : !checked && required ? <Text style={styles.itemDesc}>Certificate optional · earns a Verified mark</Text> : null}
              {checked && required ? (
                <Button mode="outlined" onPress={() => pickForSkill(item.code)}>
                  {hasPending(item.code) ? 'Change certificate' : hasExisting(item.code) ? 'Replace certificate' : 'Add certificate (optional)'}
                </Button>
              ) : null}
            </View>
          );
        })}
        </View>

        {!currentRole ? <HelperText type="info">Choose your role under Role & qualifications first.</HelperText> : null}
        <SoftwarePicker role={currentRole} items={software} selected={selected} disabled={saving} onToggle={toggle} />

        {error ? <HelperText type="error">{error}</HelperText> : null}
        <Button mode="contained" onPress={save} loading={saving} disabled={saving || !currentRole}>Save Skills</Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceMuted },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  title: { fontWeight: '700', color: colors.textStrong },
  help: { color: colors.textSubtle },
  rowCard: { borderWidth: 1, borderColor: colors.divider, borderRadius: 12, padding: 10, gap: 8, backgroundColor: colors.surfaceBg },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  itemLabel: { color: colors.textStrong, fontWeight: '600' },
  itemDesc: { color: colors.textSubtle, marginTop: 2 },
});

