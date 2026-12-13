import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, Card, Checkbox, Chip, Portal, RadioButton, Text } from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { useRouter } from 'expo-router';
import { ContentState } from '@/components/ui/ContentState';
import type { OfferRequirementMode } from '@chemisttasker/shared-core';
import { useUnsavedChangesGuard } from '@/roles/shared/forms/useUnsavedChangesGuard';
import { InfoNote } from '@/features/parity/ParityUI';
import { requirementModeLabel, requirementProfilePath } from './requirementPresentation';
import { useOfferRequirements } from './useOfferRequirements';

type Controller = ReturnType<typeof useOfferRequirements>;

function useRequirementsGuard(data: Controller, active: boolean) {
  const guard = useUnsavedChangesGuard({ choices: data.draft, pending: Boolean(data.pending) }, {
    enabled: active, saving: data.busy,
    message: data.pending ? 'This action’s result is not confirmed. Stay here to retry the same action, or leave and check the current offer later.'
      : 'Leave without saving these booking requirements?',
  });
  useEffect(() => {
    guard.markClean({ choices: data.baseline, pending: false });
  }, [data.scope, data.record?.offer_id, data.record?.version]);
  return guard;
}

function RequirementContents({ data }: { data: Controller }) {
  const router = useRouter();
  const [declining, setDeclining] = useState(false);
  useEffect(() => setDeclining(false), [data.record]);
  const row = data.record;
  return <View style={{ gap: 16 }}>
    {data.busy ? <Text accessibilityRole="progressbar">Checking the current offer…</Text> : null}
    {data.error ? <Text accessibilityRole="alert">{data.error}</Text> : null}
    {data.notice ? <InfoNote title="Offer updated">{data.notice}</InfoNote> : null}
    {data.pending ? <InfoNote title="Result not confirmed">Retrying uses the same offer, version and choices.</InfoNote> : null}
    {!row ? <Button disabled={data.busy} onPress={data.refresh}>Refresh requirements</Button> : null}
    {row ? <>
      <Text variant="titleLarge">Offer #{row.offer_id} · {row.worker_name}</Text>
      <Text>{row.version ? `Requirements version ${row.version}` : 'No additional requirements requested.'}
        {row.reviewed_at ? ' · Worker has reviewed this version.' : row.version ? ' · Worker review pending.' : ''}</Text>
      <Text>These conditions apply to this offer. The worker may accept and review the offer while evidence is missing. Requested evidence must be complete before the pharmacy can make the final booking confirmation.</Text>
      {row.requirements.map(item => {
        const profile = !row.can_manage && item.profile_section ? requirementProfilePath(data.userRole, item.profile_section) : null;
        const hidden = item.state === 'profile_not_revealed';
        return <Card key={item.code} mode="outlined"><Card.Content style={{ gap: 8 }}>
          <Text variant="titleMedium">{item.label} · {requirementModeLabel[item.mode]}</Text>
          <Chip>{hidden ? 'Profile not revealed' : item.met ? 'Ready' : 'Needs attention'}</Chip>
          <Text>{hidden ? 'Evidence is available after the existing profile reveal.' : item.state.replaceAll('_', ' ')}</Text>
          {item.mode === 'SHOWN' ? <Text variant="bodySmall">Cover shown records the supplied document and expiry. It is not an independent verification.</Text> : null}
          {profile ? <Button disabled={data.busy || Boolean(data.pending)} onPress={() => void data.openProfile(item.profile_section!, () => router.push(profile as any))}>Update {item.label}</Button> : null}
        </Card.Content></Card>;
      })}
      {row.can_manage ? <>
        <Text variant="titleMedium">Choose requirements for this offer</Text>
        <Text>Choose only the evidence needed for this booking. “Shown in profile” accepts the worker’s declared skill; “Verified badge” requires its existing verification badge.</Text>
        {row.options.map(option => {
          const selected = data.draft.find(item => item.code === option.code);
          const disabled = data.busy || Boolean(data.pending) || !row.can_edit;
          return <View key={option.code}>
            <Checkbox.Item label={option.label} status={selected ? 'checked' : 'unchecked'} disabled={disabled}
              onPress={() => data.choose(option.code, selected ? null : option.modes[0])} />
            {selected ? <RadioButton.Group value={selected.mode} onValueChange={mode => data.choose(option.code, mode as OfferRequirementMode)}>
              {option.modes.map(mode => <RadioButton.Item key={mode} label={requirementModeLabel[mode]} value={mode} disabled={disabled} />)}
            </RadioButton.Group> : null}
          </View>;
        })}
        {!data.draft.length && row.version > 0 && row.can_edit ? <InfoNote title="Remove conditions">Saving with nothing selected removes the previous requested conditions.</InfoNote> : null}
        {row.edit_blocked_reason ? <InfoNote title="Requirements cannot be edited">{row.edit_blocked_reason}</InfoNote> : null}
        <Button mode="contained" disabled={data.busy || (!data.pending && (!row.can_edit || JSON.stringify(data.draft) === JSON.stringify(data.baseline)))} onPress={() => void data.save()}>
          {data.pending?.action === 'request' ? 'Retry saving requirements' : 'Save requirements'}
        </Button>
      </> : <>
        <Text>Reviewing acknowledges this version. Update your profile and refresh to check evidence, or decline the offer if you cannot meet the conditions. Your agreed rates and dates stay in the existing offer terms.</Text>
        <Button mode="contained" disabled={data.busy || (data.pending ? data.pending.action !== 'review' : !row.can_review)} onPress={() => void data.review()}>
          {data.pending?.action === 'review' ? 'Retry review' : 'I have reviewed these requirements'}
        </Button>
        {(declining || data.pending?.action === 'decline') ? <View style={{ gap: 8 }}>
          <Text>Decline this offer and its requested conditions?</Text>
          <Button disabled={data.busy || (data.pending ? data.pending.action !== 'decline' : !row.can_decline)} onPress={() => void data.decline()}>
            {data.pending?.action === 'decline' ? 'Retry decline' : 'Confirm decline offer'}
          </Button>
          {!data.pending ? <Button disabled={data.busy} onPress={() => setDeclining(false)}>Keep offer</Button> : null}
        </View> : <Button disabled={data.busy || Boolean(data.pending) || !row.can_decline} onPress={() => setDeclining(true)}>Decline offer</Button>}
      </>}
      <Button disabled={data.busy || Boolean(data.pending)} onPress={data.refresh}>Refresh evidence and status</Button>
    </> : null}
  </View>;
}

function RequirementsDialog({ manager, shiftId, onChanged }: { manager: boolean; shiftId?: number; onChanged?: () => unknown }) {
  const [open, setOpen] = useState(false);
  const data = useOfferRequirements({ active: open, shiftId, onChanged });
  const guard = useRequirementsGuard(data, open);
  const close = () => { if (!data.busy) guard.confirmDiscard(() => { if (data.discardDraft()) setOpen(false); }); };
  return <>
    <Button onPress={() => setOpen(true)}>{manager ? 'Booking requirements' : 'Review requested booking requirements'}</Button>
    <Portal><Dialog visible={open} onDismiss={close} style={{ maxHeight: '85%' }}>
      <Dialog.Title>{manager ? 'Set booking requirements' : 'Requested booking requirements'}</Dialog.Title>
      <Dialog.ScrollArea style={{ flexShrink: 1 }}><ScrollView contentContainerStyle={{ gap: 16, paddingVertical: 12 }}>
        {!data.record ? <>
          <Text>{manager ? 'Choose a worker’s unconfirmed offer to request ID, cover or skill evidence.' : 'Open an offer to review the pharmacy’s requested evidence.'}</Text>
          {!data.busy && !data.error && !data.rows.length && !data.notice ? <Text>No offers with {manager ? 'editable' : 'requested'} conditions are currently available.</Text> : null}
          {data.rows.map(row => <Button key={row.offer_id} disabled={data.busy} onPress={() => data.select(row.offer_id)}>
            {row.worker_name} · Offer #{row.offer_id} · {row.version ? `${row.requirements.length} requested` : 'No requirements'}
          </Button>)}
        </> : null}
        <RequirementContents data={data} />
      </ScrollView></Dialog.ScrollArea>
      <Dialog.Actions>
        {data.record || data.error ? <Button disabled={data.busy || Boolean(data.pending)} onPress={() => guard.confirmDiscard(data.back)}>Back to offers</Button> : null}
        <Button disabled={data.busy} onPress={close}>Close</Button>
      </Dialog.Actions>
    </Dialog></Portal>
  </>;
}

export const ManagerOfferRequirements = ({ shiftId, onChanged }: { shiftId: number; onChanged?: () => unknown }) =>
  <RequirementsDialog manager shiftId={shiftId} onChanged={onChanged} />;

export const WorkerOfferRequirementsInbox = () => <RequirementsDialog manager={false} />;

export function OfferRequirementsDetail({ offerId, onUnavailable }: { offerId: number; onUnavailable: () => void }) {
  const data = useOfferRequirements({ active: true, offerId });
  useRequirementsGuard(data, true);
  if (!data.record) {
    if (data.readFailure === 'unavailable') return (
      <ContentState kind="forbidden" title="Offer unavailable"
        description="This link may be out of date, or the offer may not be available in your current account."
        actionLabel="Leave this offer" onAction={onUnavailable} />
    );
    if (data.readFailure === 'retryable') return (
      <ContentState kind="error" title="Couldn’t check booking requirements"
        description={data.pending ? 'The result of your earlier action is not confirmed. Check the current offer before trying that action again.'
          : 'Try again to check the latest requirements for this offer.'}
        onAction={data.refresh} />
    );
    if (data.busy || (!data.error && !data.notice)) return <ContentState kind="loading" title="Checking the current offer…" />;
  }
  return <RequirementContents data={data} />;
}
