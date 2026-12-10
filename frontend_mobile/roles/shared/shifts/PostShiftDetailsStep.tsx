import type { SupportEntry } from '@chemisttasker/shared-core';
import { ShiftContextFields } from '../pharmacies/PharmacyProfileFields';
import type { Dispatch, SetStateAction } from 'react';
import { TouchableOpacity, View } from 'react-native';
import {
  Button,
  Menu,
  Surface,
  Text,
  TextInput,
  Switch,
} from 'react-native-paper';
import {
  EMPLOYMENT_TYPES,
  ROLE_OPTIONS,
  type PharmacyOption,
  type ShiftDescriptionTemplate,
} from './PostShiftScreen.helpers';
import { ChevronDown } from 'lucide-react-native';
import { colors, touch, space } from '@/constants/tokens';
import { styles } from './PostShiftScreen.styles';
import { ResponsiveSegmentedButtons } from '@/components/ui/ResponsiveSegmentedButtons';

type Setter<T> = Dispatch<SetStateAction<T>>;

type Props = {
  hasTravel: boolean; setHasTravel: Setter<boolean>;
  hasAccommodation: boolean; setHasAccommodation: Setter<boolean>;
  isUrgent: boolean; setIsUrgent: Setter<boolean>;
  pharmacyMenuVisible: boolean;
  setPharmacyMenuVisible: Setter<boolean>;
  pharmacies: PharmacyOption[];
  pharmacyId: number | '';
  setPharmacyId: Setter<number | ''>;
  roleNeeded: string;
  setRoleNeeded: Setter<string>;
  roleLocked?: boolean;
  employmentType: string;
  setEmploymentType: Setter<string>;
  getEmploymentLabel: (value: string) => string;
  descriptionTemplateLoading: boolean;
  descriptionTemplateError: string;
  retryDescriptionTemplate: () => void;
  descriptionTemplate: ShiftDescriptionTemplate | null;
  descriptionTemplateSaving: boolean;
  handleUseDescriptionTemplate: () => void;
  handleSaveDescriptionTemplate: () => void | Promise<void>;
  handleDeleteDescriptionTemplate: () => void;
  description: string;
  setDescription: Setter<string>;
  workloadTags: string[];
  setWorkloadTags: Setter<string[]>;
  supportOnShift: SupportEntry[];
  setSupportOnShift: Setter<SupportEntry[]>;
};

const ROLE_LABELS: Record<string, string> = {
  PHARMACIST: 'Pharmacist', INTERN: 'Intern pharmacist', TECHNICIAN: 'Dispensary technician', ASSISTANT: 'Assistant', STUDENT: 'Pharmacy student',
  EXPLORER: 'New to pharmacy',
};

export default function PostShiftDetailsStep({
  hasTravel, setHasTravel, hasAccommodation, setHasAccommodation, isUrgent, setIsUrgent,
  pharmacyMenuVisible,
  setPharmacyMenuVisible,
  pharmacies,
  pharmacyId,
  setPharmacyId,
  roleNeeded,
  setRoleNeeded,
  roleLocked,
  employmentType,
  setEmploymentType,
  getEmploymentLabel,
  descriptionTemplateLoading,
  descriptionTemplateError,
  retryDescriptionTemplate,
  descriptionTemplate,
  descriptionTemplateSaving,
  handleUseDescriptionTemplate,
  handleSaveDescriptionTemplate,
  handleDeleteDescriptionTemplate,
  description,
  setDescription,
  workloadTags,
  setWorkloadTags,
  supportOnShift,
  setSupportOnShift,
}: Props) {
  const pharmacyName = pharmacies.find((pharmacy) => pharmacy.id === pharmacyId)?.name;
  return (
    <Surface style={styles.card} elevation={1}>
      <Text style={styles.label}>Who do you need?</Text>
      {roleLocked ? (
        <View>
          <Text>Role: {ROLE_LABELS[roleNeeded] ?? roleNeeded}</Text>
          <Text style={styles.hint}>To advertise a different role, create a new post.</Text>
        </View>
      ) : (
        <ResponsiveSegmentedButtons accessibilityLabel="Who do you need?" value={roleNeeded} onValueChange={setRoleNeeded} buttons={ROLE_OPTIONS.map(role => ({ value: role, label: ROLE_LABELS[role] ?? role }))} />
      )}

      <Text style={styles.label}>Type of work</Text>
      <ResponsiveSegmentedButtons accessibilityLabel="Type of work" value={employmentType === 'CASUAL' ? 'LOCUM' : employmentType} onValueChange={setEmploymentType} buttons={EMPLOYMENT_TYPES.map(employment => ({ value: employment, label: getEmploymentLabel(employment) }))} />

      {pharmacies.length > 1 ? (
        <>
          <Text style={styles.label}>Pharmacy</Text>
          <Menu
            visible={pharmacyMenuVisible}
            onDismiss={() => setPharmacyMenuVisible(false)}
            anchor={
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Pharmacy" style={[styles.selector, { borderWidth: 1, borderColor: pharmacyMenuVisible ? colors.primary : colors.border }]} onPress={() => setPharmacyMenuVisible(true)}>
                <Text style={styles.selectorText}>{pharmacyName || 'Select pharmacy'}</Text>
                <ChevronDown size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            }
          >
            {pharmacies.map((pharmacy) => (
              <Menu.Item key={pharmacy.id} title={pharmacy.name || `Pharmacy ${pharmacy.id}`}
                onPress={() => { if (pharmacy.id !== pharmacyId) setPharmacyId(pharmacy.id); setPharmacyMenuVisible(false); }} />
            ))}
          </Menu>
        </>
      ) : (
        <Text style={styles.templateStatus}>Pharmacy: {pharmacyName || 'Loading…'}</Text>
      )}

      <Text style={styles.label} accessibilityRole="header">About the shift</Text>
      <Text style={styles.helper}>What should the person know before they apply?</Text>
      <TextInput
        mode="outlined"
        value={description}
        onChangeText={setDescription}
        multiline
        numberOfLines={3}
        style={styles.input}
        label="Description"
        placeholder="For example: busy community pharmacy, Webster packs on Tuesdays."
      />
      {descriptionTemplateError ? (
        <View style={{ gap: space.sm }} accessibilityRole="alert">
          <Text style={{ color: colors.status.red.fg }}>
            Saved description unavailable: {descriptionTemplateError}
          </Text>
          <Button mode="outlined" icon="refresh" contentStyle={{ minHeight: touch.min }}
            onPress={retryDescriptionTemplate} disabled={descriptionTemplateLoading}>
            Retry saved description
          </Button>
        </View>
      ) : null}
      <View style={styles.templateActions}>
        {descriptionTemplate?.description ? (
          <Button mode="text" compact onPress={handleUseDescriptionTemplate} style={styles.templateButton} contentStyle={{ minHeight: touch.min }}>Use saved description</Button>
        ) : null}
        <Button
          mode="text"
          compact
          loading={descriptionTemplateSaving}
          disabled={descriptionTemplateLoading || descriptionTemplateSaving || Boolean(descriptionTemplateError) || !pharmacyId || !roleNeeded || !description.trim()}
          onPress={handleSaveDescriptionTemplate}
          style={styles.templateButton}
          contentStyle={{ minHeight: touch.min }}
        >
          {descriptionTemplateSaving ? 'Saving…' : 'Save for future shifts'}
        </Button>
        {descriptionTemplate?.id ? (
          <Button
            mode="text"
            compact
            textColor={colors.status.red.fg}
            disabled={descriptionTemplateSaving || descriptionTemplateLoading}
            onPress={handleDeleteDescriptionTemplate}
            style={styles.templateButton}
            contentStyle={{ minHeight: touch.min }}
            accessibilityLabel="Delete saved description template"
          >
            Delete template
          </Button>
        ) : null}
      </View>

      <Text style={styles.label} accessibilityRole="header">On the day</Text>
      <Text style={styles.helper}>Optional. Helps people judge the workload before they apply.</Text>
      <ShiftContextFields workload={workloadTags} support={supportOnShift}
        onWorkloadChange={setWorkloadTags} onSupportChange={setSupportOnShift} />
      <Text style={styles.label}>Extras</Text>
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',minHeight:touch.min,paddingVertical:space.xxs}}>
        <Text style={{color:colors.textPrimary}}>Travel provided</Text><Switch accessibilityLabel="Travel provided" value={hasTravel} onValueChange={setHasTravel} />
      </View>
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',minHeight:touch.min,paddingVertical:space.xxs}}>
        <Text style={{color:colors.textPrimary}}>Accommodation provided</Text><Switch accessibilityLabel="Accommodation provided" value={hasAccommodation} onValueChange={setHasAccommodation} />
      </View>
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',minHeight:touch.min,paddingVertical:space.xxs}}>
        <Text style={{color:colors.textPrimary}}>Urgent shift</Text><Switch accessibilityLabel="Urgent shift" value={isUrgent} onValueChange={setIsUrgent} />
      </View>
    </Surface>
  );
}
