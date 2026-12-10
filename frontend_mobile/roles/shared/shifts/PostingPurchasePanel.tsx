import React, { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Checkbox, HelperText, Surface, Text, TextInput } from 'react-native-paper';
import { postingPurchaseAmount, postingPurchaseMessage, postingPurchaseSelection, postingPurchaseSnapshot, postingPurchaseTerms,
  type PostingPurchaseController, type PostingPurchaseView } from '@chemisttasker/shared-core';

export default function PostingPurchasePanel({controller,view,formSignature,onReview,onAnother,disabled=false,vacancyCount='1',onVacancyCountChange,freshDraft=false}:{
  controller:PostingPurchaseController|null;view:PostingPurchaseView;formSignature:string;onReview:()=>void|Promise<void>;
  onAnother:()=>void|Promise<void>;disabled?:boolean;
  vacancyCount?:string;onVacancyCountChange?:(value:string)=>void;freshDraft?:boolean;
}) {
  const purchase=view.purchase,quote=view.quote,selection=purchase?postingPurchaseSelection(purchase):null;
  const canRetryAvailability = view.capability === 'unavailable' && !view.hasRecovery && !view.hasPendingRequest && !purchase;
  const consentKey=quote?`quote:${quote.quote_token}`:view.pendingReview?`pending:${JSON.stringify(view.pendingReview)}`
    :selection?`attempt:${selection.id}:${selection.attemptId}:${selection.policyHash}`:'';
  const [consent,setConsent]=useState(''),[showDetails,setShowDetails]=useState(false);
  const [refundReason,setRefundReason]=useState('');
  useEffect(()=>{setConsent('');setShowDetails(false);setRefundReason('');},[consentKey]);
  const blocked=disabled||view.busy||!controller;
  const terms=quote?.policy??view.pendingReview?.policy??purchase?.policy;
  const retained=quote?view.reviewedPayload:view.pendingReview?.postingPayload??purchase?.posting_payload;
  const unpaid=purchase?.payment_state==='unpaid'&&purchase.publication_state==='pending';
  const activeAttempt=unpaid&&['prepared','open','unknown'].includes(purchase?.attempt?.state??'');
  const expired=unpaid&&purchase?.attempt?.state==='expired';
  const canFinish=expired||(purchase?.payment_state==='paid'&&purchase.publication_state==='published')||purchase?.payment_state==='refunded';
  const publicationFailed=purchase?.reconciliation_reason==='PUBLICATION_REVIEW_REQUIRED'&&!purchase.publication_refund;
  const refund=purchase?.publication_refund;
  const changed=!!quote&&view.formSignature!==formSignature;
  const consentRef=useRef({key:consentKey,value:consent,blocked,changed});consentRef.current={key:consentKey,value:consent,blocked,changed};
  const chooseConsent=(checked:boolean)=>{const value=checked?consentKey:'';consentRef.current.value=value;setConsent(value);};
  const mayConfirm=()=>{const current=consentRef.current;return !!consentKey&&current.key===consentKey&&current.value===consentKey&&!current.blocked&&!current.changed;};
  return <Surface testID="posting-purchase-panel" elevation={0} style={{padding:16,marginVertical:12,borderRadius:12,gap:12}}>
    <Text variant="titleLarge" accessibilityRole="header">Posting purchase</Text>
    {!purchase&&!view.hasPendingRequest&&onVacancyCountChange&&<>
      <TextInput label="Number of advertised vacancies" value={vacancyCount} onChangeText={onVacancyCountChange}
        disabled={blocked} keyboardType="number-pad" maxLength={4}/>
      <Text>AUD80 per vacancy, or AUD40 with an eligible subscription. Each includes 30 days of advertising and no later successful-hire platform fee.</Text>
    </>}
    {view.busy&&<Text accessibilityLiveRegion="polite">Checking the current posting purchase…</Text>}
    {!!view.error&&<HelperText type="error" accessibilityLiveRegion="polite">{view.error}</HelperText>}
    {!!view.notice&&<Text accessibilityLiveRegion="polite">{view.notice}</Text>}
    {!controller&&<HelperText type="error">Choose an authorized pharmacy workspace before continuing with this posting purchase.</HelperText>}
    {view.capability==='unavailable'&&<Text>We couldn’t check whether posting purchases are available. Your form is unchanged.</Text>}
    {view.capability==='disabled'&&!purchase&&!view.hasPendingRequest&&<Text>New posting purchases are not enabled.{!freshDraft&&' You can review any existing saved purchases here.'}</Text>}
    {purchase&&<Text accessibilityLiveRegion="polite">{postingPurchaseMessage(purchase)}</Text>}
    {purchase?.recruitment&&<Text>{purchase.recruitment.filled_vacancies} of {purchase.recruitment.vacancy_count} purchased vacancies filled.
      {purchase.recruitment.advertising_expires_at&&` Advertising ends ${new Date(purchase.recruitment.advertising_expires_at).toLocaleString('en-AU',{timeZoneName:'short'})}.`}</Text>}
    {refund&&<Text>Retained refund: {postingPurchaseAmount(purchase!.policy)} · {refund.state}. {refund.reason}</Text>}
    {view.hasPendingRequest&&<Text>An earlier request needs verification. The exact saved posting and terms are retained. Check that request or retry it before starting another purchase.</Text>}
    {quote&&<Text>Review this saved posting, its upfront price and every term below. Saving the purchase does not open checkout or confirm payment.</Text>}
    {changed&&<HelperText type="error">The form changed after this quote. Review the current posting again before continuing.</HelperText>}
    {terms&&postingPurchaseTerms(terms).map(([label,value])=><View key={label} style={{gap:2}}>
      <Text variant="titleSmall">{label}</Text><Text selectable>{value}</Text>
    </View>)}
    {retained&&<><Button disabled={blocked} onPress={()=>setShowDetails(value=>!value)}>{showDetails?'Hide retained posting details':'Review retained posting details'}</Button>
      {showDetails&&postingPurchaseSnapshot(retained).map(([label,value])=><View key={label} style={{gap:2}}><Text variant="titleSmall">{label}</Text><Text testID={`posting-retained-${label.toLowerCase().replaceAll(' ','-')}`} selectable>{value}</Text></View>)}</>}
    {publicationFailed&&<>
      <TextInput label="Why the publication failure cannot be resolved" multiline value={refundReason}
        onChangeText={setRefundReason} maxLength={1000} disabled={blocked}/>
      <Text>Try publication recovery first. An authorized billing administrator can prepare a refund for an unresolved system failure.</Text>
    </>}
    {(quote||view.pendingReview||expired)&&<Checkbox.Item status={consent===consentKey&&!!consentKey?'checked':'unchecked'} disabled={blocked||changed}
      onPress={()=>chooseConsent(consentRef.current.value!==consentKey)} label="I have reviewed this retained posting, price and all purchase terms."/>}
    {quote&&<Button mode="contained" disabled={blocked||changed||consent!==consentKey} onPress={()=>{if(mayConfirm())void controller?.confirm(formSignature,quote.quote_token);}}>Save purchase and continue</Button>}
    {!purchase&&!view.hasPendingRequest&&view.capability==='enabled'&&<Button testID="posting-purchase-review" disabled={blocked} onPress={()=>void onReview()}>{quote?'Review updated posting':'Review posting price and terms'}</Button>}
    {view.hasPendingRequest&&<Button disabled={blocked||!!view.pendingReview&&consent!==consentKey} onPress={()=>{if(!blocked&&(!view.pendingReview||mayConfirm()))void controller?.retryPending();}}>Retry saved request</Button>}
    {view.hasPendingRequest&&view.pendingReview&&<Button disabled={blocked} onPress={()=>void controller?.resolvePending()}>Resolve saved request</Button>}
    {activeAttempt&&selection&&!view.hasPendingRequest&&<Button mode="contained" disabled={blocked} onPress={()=>void controller?.resume(selection)}>Open secure payment</Button>}
    {activeAttempt&&selection&&!view.hasPendingRequest&&<Button disabled={blocked} onPress={()=>Alert.alert('Expire payment attempt?',
      'Ask the payment provider to expire this attempt? Its current payment status will be checked first.',[
        {text:'Cancel',style:'cancel'},{text:'Expire attempt',onPress:()=>void controller?.expire(selection)},
      ])}>Expire payment attempt</Button>}
    {expired&&selection&&!view.hasPendingRequest&&<Button mode="contained" disabled={blocked||consent!==consentKey} onPress={()=>{if(mayConfirm())void controller?.replace(selection);}}>Start another payment attempt</Button>}
    {publicationFailed&&selection&&!view.hasPendingRequest&&<Button disabled={blocked} onPress={()=>void controller?.recoverPublication(selection)}>Retry paid publication</Button>}
    {publicationFailed&&selection&&!view.hasPendingRequest&&<Button disabled={blocked||refundReason.trim().length<10}
      onPress={()=>void controller?.prepareRefund(selection,refundReason)}>Prepare publication-failure refund</Button>}
    {refund&&selection&&!['succeeded','review'].includes(refund.state)&&!view.hasPendingRequest&&<Button disabled={blocked}
      onPress={()=>Alert.alert('Continue retained refund?',`Submit or recover ${postingPurchaseAmount(purchase!.policy)} to the original payment method? Publication will remain stopped.`,[
        {text:'Cancel',style:'cancel'},{text:'Continue refund',onPress:()=>void controller?.submitRefund(selection,refund.id)},
      ])}>{refund.state==='submitted'?'Check provider refund':'Continue retained refund'}</Button>}
    {canFinish&&!view.hasPendingRequest&&<Button disabled={blocked} onPress={()=>void onAnother()}>Start a new posting</Button>}
    <Button disabled={blocked} onPress={()=>void controller?.refresh()}>{canRetryAvailability ? 'Retry availability check' : 'Check purchase status'}</Button>
    {!freshDraft&&!view.hasPendingRequest&&<Button disabled={blocked} onPress={()=>void controller?.discover()}>My saved purchases</Button>}
    {view.purchases.map(row=><View key={row.id} style={{gap:4}}><Text>Draft revision {row.draft_revision} · {row.payment_state} · {row.publication_state}</Text>
      <Button disabled={blocked||view.hasPendingRequest} onPress={()=>void controller?.select(row.id)}>Review purchase</Button></View>)}
    {view.nextBefore&&<Button disabled={blocked} onPress={()=>void controller?.discover(true)}>Load earlier purchases</Button>}
    {view.discoveryLoaded&&!view.purchases.length&&<Text>No saved posting purchases for this pharmacy.</Text>}
    {freshDraft&&!view.hasPendingRequest&&<Text>To review purchases from earlier drafts, return to Shift Centre and open Post Shift again without a pattern. Saved requests will not change.</Text>}
  </Surface>;
}
