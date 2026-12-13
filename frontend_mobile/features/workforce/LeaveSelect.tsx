import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Portal, Text, TextInput } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';

export function LeaveSelect({ label, value, options, disabled, onChange }: {
  label: string; value: string; options: Array<{ value: string; label: string }>; disabled?: boolean; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false), [search, setSearch] = useState('');
  const selected = options.find(option => option.value === value);
  return <View style={{ gap: 4 }}><Text variant="labelLarge">{label}</Text>
    <Button mode="outlined" accessibilityLabel={label} disabled={disabled} onPress={() => { if (!disabled) { setSearch(''); setOpen(true); } }}>
      {selected?.label ?? 'Select…'}
    </Button>
    <Portal><Dialog visible={open && !disabled} onDismiss={() => setOpen(false)}>
      <Dialog.Title>{label}</Dialog.Title>
      <Dialog.Content><TextInput label="Search options" value={search} onChangeText={setSearch} autoCapitalize="none" /></Dialog.Content>
      <Dialog.ScrollArea><ScrollView style={{ maxHeight: 320 }} keyboardShouldPersistTaps="handled">
        {options.filter(option => option.label.toLowerCase().includes(search.trim().toLowerCase())).map(option => <Button
          key={option.value} onPress={() => { if (!disabled) { onChange(option.value); setOpen(false); } }}>{option.label}</Button>)}
        {!options.length && <Text>No eligible options are available in this employee page.</Text>}
      </ScrollView></Dialog.ScrollArea>
      <Dialog.Actions><Button onPress={() => setOpen(false)}>Close</Button></Dialog.Actions>
    </Dialog></Portal>
  </View>;
}
