import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Fingerprint, KeyRound, ScanEye, ScanFace } from 'lucide-react-native';
import { BottomSheet, Button, IconTile, type Tone } from '@/components/ui';
import { colors, font, space, type } from '@/constants/tokens';
import type { UnlockKind } from '@/utils/biometricAuth';

export type FasterSignInSheetProps = {
  open: boolean;
  /** The account being enrolled, shown so a shared phone never enrolls the wrong person. */
  account: string;
  kinds: UnlockKind[];
  /** True while the phone's own unlock prompt is open. */
  busy: boolean;
  onEnable: () => void;
  onNotNow: () => void;
};

type Option = { title: string; detail: string; icon: React.ReactNode; tone: Tone };

function optionFor(kind: UnlockKind, hasBiometrics: boolean): Option {
  const ios = Platform.OS === 'ios';
  switch (kind) {
    case 'fingerprint':
      return { title: ios ? 'Touch ID' : 'Fingerprint', detail: 'Touch the sensor', icon: <Fingerprint />, tone: 'violet' };
    case 'face':
      return { title: ios ? 'Face ID' : 'Face unlock', detail: 'Look at your phone', icon: <ScanFace />, tone: 'blue' };
    case 'iris':
      return { title: 'Iris', detail: 'Look at your phone', icon: <ScanEye />, tone: 'cyan' };
    default:
      return {
        title: ios ? 'Passcode' : 'PIN, pattern or password',
        detail: hasBiometrics ? 'Your screen lock, always there as a backup' : "Your phone's screen lock",
        icon: <KeyRound />,
        tone: 'magenta',
      };
  }
}

/** Offers phone-unlock sign-in after a password login: one row per way this phone can unlock. */
export function FasterSignInSheet({ open, account, kinds, busy, onEnable, onNotNow }: FasterSignInSheetProps) {
  const hasBiometrics = kinds.some((kind) => kind !== 'screenLock');
  return (
    <BottomSheet
      open={open}
      onClose={onNotNow}
      dismissable={!busy}
      title="Sign in faster next time"
      subtitle={`Unlock ChemistTasker as ${account} the way you unlock your phone, instead of typing your password.`}
      footer={
        <View style={styles.actions}>
          <Button label="Turn on" onPress={onEnable} busy={busy} busyLabel="Check your phone…" haptic="medium" />
          <Button label="Not now" variant="outlined" onPress={onNotNow} disabled={busy} />
        </View>
      }
    >
      <View accessibilityRole="list" style={styles.list}>
        {kinds.map((kind) => {
          const option = optionFor(kind, hasBiometrics);
          return (
            <View key={kind} accessible accessibilityLabel={`${option.title}. ${option.detail}`} style={styles.row}>
              <IconTile icon={option.icon} tone={option.tone} size={40} />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{option.title}</Text>
                <Text style={styles.rowDetail}>{option.detail}</Text>
              </View>
            </View>
          );
        })}
      </View>
      <Text style={styles.note}>
        Your phone checks it&rsquo;s you. ChemistTasker never sees your fingerprint, face or PIN. You can turn this off in Settings.
      </Text>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  rowText: { flex: 1 },
  rowTitle: {
    color: colors.textPrimary,
    fontFamily: font.inter.medium,
    fontSize: type.bodyLarge.fontSize,
    lineHeight: type.bodyLarge.lineHeight,
  },
  rowDetail: {
    color: colors.textSecondary,
    fontFamily: font.inter.regular,
    fontSize: type.bodySmall.fontSize,
    lineHeight: type.bodySmall.lineHeight,
  },
  note: {
    marginTop: space.lg,
    color: colors.textSecondary,
    fontFamily: font.inter.regular,
    fontSize: type.bodySmall.fontSize,
    lineHeight: type.bodySmall.lineHeight,
  },
  actions: { gap: space.sm },
});
