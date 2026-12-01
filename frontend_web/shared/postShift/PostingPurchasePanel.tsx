import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Paper, Stack, Typography } from '@mui/material';
import { postingPurchaseMessage, postingPurchaseSelection, postingPurchaseSnapshot, postingPurchaseTerms,
  type PostingPurchaseController, type PostingPurchasePolicy, type PostingPurchaseView } from '@chemisttasker/shared-core';

function Terms({policy}:{policy:PostingPurchasePolicy}) {
  return <Box component="dl" sx={{m:0}}>{postingPurchaseTerms(policy).map(([label,value])=><Box key={label} sx={{mb:1}}>
    <Typography component="dt" fontWeight={600}>{label}</Typography><Typography component="dd" sx={{m:0,whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{value}</Typography>
  </Box>)}</Box>;
}
function Snapshot({payload}:{payload:Record<string,unknown>}) {
  return <Box component="details"><Typography component="summary" sx={{cursor:'pointer',fontWeight:600}}>Review retained posting details</Typography>
    <Box component="dl" sx={{my:1}}>{postingPurchaseSnapshot(payload).map(([label,value])=><Box key={label} sx={{mb:0.5}}>
      <Typography component="dt" variant="body2" fontWeight={600}>{label}</Typography><Typography component="dd" variant="body2" sx={{m:0,overflowWrap:'anywhere'}}>{value}</Typography>
    </Box>)}</Box>
  </Box>;
}
export default function PostingPurchasePanel({controller,view,formSignature,onReview,onAnother,disabled=false}:{
  controller:PostingPurchaseController|null;view:PostingPurchaseView;formSignature:string;onReview:()=>void|Promise<void>;
  onAnother:()=>void|Promise<void>;disabled?:boolean;
}) {
  const purchase=view.purchase,quote=view.quote,selection=purchase?postingPurchaseSelection(purchase):null;
  const consentKey=quote?`quote:${quote.quote_token}`:view.pendingReview?`pending:${JSON.stringify(view.pendingReview)}`
    :selection?`attempt:${selection.id}:${selection.attemptId}:${selection.policyHash}`:'';
  const [consent,setConsent]=useState('');
  useEffect(()=>setConsent(''),[consentKey]);
  const blocked=disabled||view.busy||!controller;
  const terms=quote?.policy??view.pendingReview?.policy??purchase?.policy;
  const retained=quote?view.reviewedPayload:view.pendingReview?.postingPayload??purchase?.posting_payload;
  const unpaid=purchase?.payment_state==='unpaid'&&purchase.publication_state==='pending';
  const activeAttempt=unpaid&&['prepared','open','unknown'].includes(purchase?.attempt?.state??'');
  const expired=unpaid&&purchase?.attempt?.state==='expired';
  const canFinish=expired||(purchase?.payment_state==='paid'&&purchase.publication_state==='published');
  const changed=!!quote&&view.formSignature!==formSignature;
  const consentRef=useRef({key:consentKey,value:consent,blocked,changed});consentRef.current={key:consentKey,value:consent,blocked,changed};
  const chooseConsent=(checked:boolean)=>{const value=checked?consentKey:'';consentRef.current.value=value;setConsent(value);};
  const mayConfirm=()=>{const current=consentRef.current;return !!consentKey&&current.key===consentKey&&current.value===consentKey&&!current.blocked&&!current.changed;};
  return <Paper variant="outlined" data-testid="posting-purchase-panel" sx={{p:2,my:2,minWidth:0}}>
    <Stack spacing={1.5}>
      <Typography component="h2" variant="h6">Posting purchase</Typography>
      {view.busy&&<Typography role="status">Checking the current posting purchase…</Typography>}
      {view.error&&<Alert severity="error">{view.error}</Alert>}
      {view.notice&&<Alert severity="info">{view.notice}</Alert>}
      {!controller&&<Alert severity="error">Choose an authorized pharmacy workspace before continuing with this posting purchase.</Alert>}
      {view.capability==='unavailable'&&<Alert severity="warning">Posting purchase availability could not be verified. Your form is kept; try again before submitting this full-time or part-time post.</Alert>}
      {view.capability==='disabled'&&!purchase&&!view.hasPendingRequest&&<Typography>New posting purchases are not enabled. You can review any existing saved purchases here.</Typography>}
      {purchase&&<Alert severity={purchase.publication_state==='published'?'success':purchase.publication_state==='reconciliation'?'warning':'info'}>{postingPurchaseMessage(purchase)}</Alert>}
      {view.hasPendingRequest&&<Alert severity="warning">An earlier request needs verification. The exact saved posting and terms are retained. Check that request or retry it before starting another purchase.</Alert>}
      {quote&&<Typography>Review this saved posting, its upfront price and every term below. Saving the purchase does not open checkout or confirm payment.</Typography>}
      {changed&&<Alert severity="warning">The form changed after this quote. Review the current posting again before continuing.</Alert>}
      {terms&&<Terms policy={terms}/>}
      {retained&&<Snapshot payload={retained}/>}
      {(quote||view.pendingReview||expired)&&<FormControlLabel control={<Checkbox checked={consent===consentKey&&!!consentKey}
        disabled={blocked||changed} onChange={event=>chooseConsent(event.target.checked)}/>} label="I have reviewed this retained posting, price and all purchase terms."/>}
      <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1}>
        {quote&&<Button variant="contained" disabled={blocked||changed||consent!==consentKey} onClick={()=>{if(mayConfirm())void controller?.confirm(formSignature,quote.quote_token);}}>Save purchase and continue</Button>}
        {!purchase&&!view.hasPendingRequest&&view.capability==='enabled'&&<Button disabled={blocked} onClick={()=>void onReview()}>{quote?'Review updated posting':'Review posting price and terms'}</Button>}
        {view.hasPendingRequest&&<Button disabled={blocked||!!view.pendingReview&&consent!==consentKey} onClick={()=>{if(!blocked&&(!view.pendingReview||mayConfirm()))void controller?.retryPending();}}>Retry saved request</Button>}
        {view.hasPendingRequest&&view.pendingReview&&<Button disabled={blocked} onClick={()=>void controller?.resolvePending()}>Resolve saved request</Button>}
        {activeAttempt&&selection&&!view.hasPendingRequest&&<Button variant="contained" disabled={blocked} onClick={()=>void controller?.resume(selection)}>Open secure payment</Button>}
        {activeAttempt&&selection&&!view.hasPendingRequest&&<Button disabled={blocked} onClick={()=>{if(window.confirm('Ask the payment provider to expire this attempt? Its current payment status will be checked first.'))void controller?.expire(selection);}}>Expire payment attempt</Button>}
        {expired&&selection&&!view.hasPendingRequest&&<Button variant="contained" disabled={blocked||consent!==consentKey} onClick={()=>{if(mayConfirm())void controller?.replace(selection);}}>Start another payment attempt</Button>}
        {canFinish&&!view.hasPendingRequest&&<Button disabled={blocked} onClick={()=>void onAnother()}>Start a new posting</Button>}
        <Button disabled={blocked} onClick={()=>void controller?.refresh()}>Check purchase status</Button>
        {!view.hasPendingRequest&&<Button disabled={blocked} onClick={()=>void controller?.discover()}>My saved purchases</Button>}
      </Stack>
      {view.purchases.length>0&&<Stack spacing={1} aria-label="Saved posting purchases">
        {view.purchases.map(row=><Stack key={row.id} direction="row" alignItems="center" spacing={1} sx={{minWidth:0}}>
          <Typography sx={{flex:1}}>Draft revision {row.draft_revision} · {row.payment_state} · {row.publication_state}</Typography>
          <Button disabled={blocked||view.hasPendingRequest} onClick={()=>void controller?.select(row.id)}>Review purchase</Button>
        </Stack>)}
        {view.nextBefore&&<Button disabled={blocked} onClick={()=>void controller?.discover(true)}>Load earlier purchases</Button>}
      </Stack>}
      {view.discoveryLoaded&&!view.purchases.length&&<Typography>No saved posting purchases for this pharmacy.</Typography>}
    </Stack>
  </Paper>;
}
