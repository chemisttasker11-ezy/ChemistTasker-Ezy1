import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';
import { Button, Chip, Icon, Text } from 'react-native-paper';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { attendance, attendanceWallTime, canManageKioskDevices, correctionTimestamp, formatPharmacyShiftInstant, isValidAttendanceLocal, workforce } from '@chemisttasker/shared-core';
import type { AttendanceClockOptions, AttendanceWorkerStatus, ShiftOffer, WorkerCoverTerms } from '@chemisttasker/shared-core';
import ShiftEngagementTermsDialog from '../../roles/shared/shifts/ShiftsBoard/components/ShiftEngagementTermsDialog';
import { useWorkspace } from '@/context/WorkspaceContext';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { ActionButtons, DataRow, EmptyState, Field, InfoNote, MetricGrid, ParityPage, PharmacyRequired, ScreenLink, Section, palette } from './ParityUI';
import { asArray, dateLabel, errorMessage, replaceUnderscore, toNumber } from './utils';

type AttendanceScreen =
  | 'home'
  | 'clock'
  | 'exception'
  | 'correction'
  | 'reviews'
  | 'review-detail'
  | 'review-decision'
  | 'kiosk-status';


const titles: Record<AttendanceScreen,string> = {
  home:'Attendance',
  clock:'Clock & breaks',
  exception:'Attendance exception',
  correction:'Attendance correction',
  reviews:'Attendance reviews',
  'review-detail':'Attendance review detail',
  'review-decision':'Review decision',
  'kiosk-status':'Kiosk & PIN status',
};

const isReviewScreen=(screen:AttendanceScreen)=>screen==='reviews'||screen==='review-detail'||screen==='review-decision'||screen==='exception';
const isScopedReviewDetail=(screen:AttendanceScreen)=>screen==='review-detail'||screen==='review-decision';
const reviewBackTarget={minHeight:44};
type ReviewReadIssue='access'|'retry';
const reviewReadIssue=(error:unknown):ReviewReadIssue=>{
  const status=(error as {status?:unknown}|null)?.status;
  return status===401||status===403?'access':'retry';
};
type ReviewDecision='approve'|'reject';

export function AttendanceParityScreen({screen}:{screen:AttendanceScreen}) {
  const router=useRouter();
  const params=useLocalSearchParams<{id?:string;sessionId?:string;eventId?:string;timesheetId?:string}>();
  const {user,hasCapability}=useAuth();
  const workspace=useWorkspace();
  const pharmacyId=workspace.selectedPharmacyId;
  // The selected pharmacy must actually grant roster management. Account roles
  // and assignments at other sites cannot enable a manager endpoint here.
  const manager=Boolean(pharmacyId && hasCapability('MANAGE_ROSTER',pharmacyId));
  const accountKey=user ? String(user.id ?? user.email ?? '') : '';
  const reviewSession=manager&&isReviewScreen(screen)?getSessionGeneration():null;

  // Binding the manager persona to detailScope also invalidates previously
  // mounted content on permission changes without altering the route contract.
  const detailScope = `${manager ? 'manager' : 'worker'}:${params.id || ''}:${params.sessionId || ''}:${params.eventId || ''}:${params.timesheetId || ''}`;
  const scopeKey = `${accountKey}:${pharmacyId ?? 'none'}:${screen}:${detailScope}:${reviewSession ?? 'none'}`;

  if(screen==='clock') return <WorkerClockRoute key={scopeKey}/>;
  return (
    <AttendanceParityContent
      key={scopeKey}
      screen={screen}
      accountKey={accountKey}
      pharmacyId={pharmacyId}
      manager={manager}
      reviewSession={reviewSession}
      user={user}
      params={params}
      router={router}
    />
  );
}

function AttendanceParityContent({
  screen,
  accountKey,
  pharmacyId,
  manager,
  reviewSession,
  user,
  params,
  router,
}:{
  screen: AttendanceScreen;
  accountKey: string;
  pharmacyId: number | null;
  manager: boolean;
  reviewSession: number | null;
  user: any;
  params: any;
  router: any;
}) {
  const accountRef=useRef(accountKey);
  accountRef.current=accountKey;
  const pharmacyRef=useRef(pharmacyId);
  pharmacyRef.current=pharmacyId;
  const canManageKiosk=pharmacyId!=null&&canManageKioskDevices(user,pharmacyId);
  const [status,setStatus]=useState<AttendanceWorkerStatus|null>(null);
  const [pending,setPending]=useState<any[]>([]);
  const [pinPharmacies,setPinPharmacies]=useState<any[]>([]);
  const [kioskDevices,setKioskDevices]=useState<any[]>([]);
  const [timeline,setTimeline]=useState<any>(null);
  const [hours,setHours]=useState<any[]>([]);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const loadSequence=useRef(0);
  const timelineSequence=useRef(0);
  const currentReviewRows=useRef<any[]>([]);
  const focusSequence=useRef(0);
  const focusedEpoch=useRef<number|null>(null);
  const [reviewFocus,setReviewFocus]=useState<number|null>(null);
  // Keep the decision lock in the session/site/route scope, not in the
  // focus-keyed detail. A retained route can refocus before the write settles.
  const activeDecision=useRef<symbol|null>(null);
  const [deciding,setDeciding]=useState(false);
  const ownsReviewFocus=useCallback((epoch:number|null)=>epoch!==null&&focusedEpoch.current===epoch
    &&reviewSession===getSessionGeneration(),[reviewSession]);

  useEffect(() => {
    return () => {
      loadSequence.current += 1;
      timelineSequence.current += 1;
      currentReviewRows.current = [];
    };
  }, []);

  const requiresEvidence=isScopedReviewDetail(screen);
  const [readIssue,setReadIssue]=useState<ReviewReadIssue|null>(null);
  const selectedPending=useMemo(()=>pending.find((row:any)=>String(row.provisional_id||row.id)===String(params.id||''))||null,[pending,params.id]);

  const load=useCallback(async(reviewEpoch:number|null=null)=>{
    if(reviewSession!==null&&!ownsReviewFocus(reviewEpoch))return;
    const sequence=++loadSequence.current;
    const currentAccount=accountKey;
    const currentPharmacy=pharmacyId;
    const isCurrent=()=>
      sequence===loadSequence.current &&
      accountRef.current===currentAccount &&
      pharmacyRef.current===currentPharmacy &&
      (reviewSession===null||ownsReviewFocus(reviewEpoch));

    setError('');
    if(requiresEvidence){
      setTimeline(null);
      setReadIssue(null);
    }
    try{
      if(screen==='home') {
        const nextStatus=await attendance.getWorkerStatus();
        if(!isCurrent()) return;
        if(typeof nextStatus?.has_active_session!=='boolean'||typeof nextStatus.is_on_break!=='boolean'
          ||(!nextStatus.has_active_session&&nextStatus.is_on_break)
          ||(nextStatus.pharmacy_name!=null&&typeof nextStatus.pharmacy_name!=='string')){
          throw new Error('Try again to check your clock status.');
        }
        setStatus(nextStatus);
      }
      if(isReviewScreen(screen)){
        currentReviewRows.current=[];
        setLoading(true);
        if(manager&&pharmacyId) {
          const nextPending=await attendance.getManagerPending(pharmacyId);
          if(!isCurrent()) return;
          if(!Array.isArray(nextPending)) throw new Error('Unable to read current attendance.');
          currentReviewRows.current=nextPending;
          setPending(nextPending);
          if(requiresEvidence){
            // Review links may carry old URL metadata. Only a row from this
            // pharmacy's current queue can identify the evidence to read.
            const row=nextPending.find(item=>String(item.provisional_id)===String(params.id||''));
            if(row){
              const sessionId=Number(row.session_id);
              if(!Number.isSafeInteger(sessionId)||sessionId<=0) throw new Error('Invalid attendance session.');
              const result=await attendance.getManagerTimeline(sessionId);
              if(!isCurrent())return;
              if(!Array.isArray(result?.timeline)||result.session_id!==sessionId||result.pharmacy_id!==pharmacyId
                ||!result.timeline.every(event=>event!==null&&typeof event==='object')){
                throw new Error('Unable to verify attendance evidence.');
              }
              setTimeline(result);
            }
          }
        } else {
          if(!isCurrent()) return;
          setPending([]);
        }
      }
      if(screen==='kiosk-status') {
        if(!canManageKiosk) setLoading(true);
        const result=await attendance.getPinPharmacies();
        if(!isCurrent()) return;
        const pinList=(result as any)?.pharmacies??result;
        if(!canManageKiosk&&!Array.isArray(pinList)&&!Array.isArray(pinList?.results)&&!Array.isArray(pinList?.data)){
          throw new Error('Unexpected pharmacy PIN response.');
        }
        setPinPharmacies(asArray(pinList));
        if(canManageKiosk&&pharmacyId){
          const devices=await attendance.getManagerKioskDevices(pharmacyId);
          if(!isCurrent()) return;
          setKioskDevices(asArray((devices as any)?.devices??devices));
        }else{
          if(!isCurrent()) return;
          setKioskDevices([]);
        }
      }
      if(screen==='correction'&&!manager) {
        setLoading(true);
        const result=await workforce.getMyHours();
        if(!isCurrent()) return;
        const envelope=result as unknown as {results?:unknown;data?:unknown}|null;
        if(!Array.isArray(result)&&!Array.isArray(envelope?.results)&&!Array.isArray(envelope?.data)){
          throw new Error('Unexpected timesheet response.');
        }
        setHours(asArray(result));
      }
    }catch(e){
      if(isCurrent()&&requiresEvidence) setReadIssue(reviewReadIssue(e));
      else if(isCurrent()) setError(screen==='correction'&&!manager
        ? 'Try again to load your timesheets.'
        : screen==='kiosk-status'&&!canManageKiosk
          ? 'Try again to check your pharmacy PINs.'
          : screen==='reviews'
            ? 'Try again to check the attendance reviews for this pharmacy.'
            : errorMessage(e,'Unable to load attendance data.'));
    }finally{
      if(isCurrent()){setLoading(false);setRefreshing(false);}
    }
  },[screen,manager,canManageKiosk,pharmacyId,accountKey,reviewSession,ownsReviewFocus,requiresEvidence,params.id]);

  useEffect(()=>{if(reviewSession===null)void load();},[load,reviewSession]);
  useFocusEffect(useCallback(()=>{
    if(reviewSession===null||reviewSession!==getSessionGeneration())return;
    const epoch=++focusSequence.current;
    focusedEpoch.current=epoch;
    setReviewFocus(epoch);
    setDeciding(activeDecision.current!==null);
    setPending([]);setTimeline(null);
    void load(epoch);
    return ()=>{
      if(focusedEpoch.current!==epoch)return;
      focusedEpoch.current=null;
      loadSequence.current+=1;
      timelineSequence.current+=1;
      currentReviewRows.current=[];
    };
  },[load,reviewSession]));

  useEffect(()=>{
    if(screen!=='exception'||!ownsReviewFocus(reviewFocus))return;
    const seq=++timelineSequence.current;
    const currentAccount=accountKey;
    const currentPharmacy=pharmacyId;
    const sessionId=selectedPending?.session_id||toNumber(params.sessionId);
    const isCurrent=()=>seq===timelineSequence.current&&accountRef.current===currentAccount
      &&pharmacyRef.current===currentPharmacy&&ownsReviewFocus(reviewFocus);
    setTimeline(null);
    if(manager && pharmacyId && sessionId){
      attendance.getManagerTimeline(Number(sessionId))
        .then((result)=>{
          if(isCurrent()){
            setTimeline(result);
          }
        })
        .catch((e)=>{
          if(isCurrent()){
            setError(errorMessage(e,'Unable to load attendance timeline.'));
          }
        });
    }
    return ()=>{
      timelineSequence.current+=1;
    };
  },[screen,selectedPending,params.sessionId,accountKey,pharmacyId,manager,reviewFocus,ownsReviewFocus]);

  if(isReviewScreen(screen)){
    if(!pharmacyId) {
      return <ParityPage title={titles[screen]} subtitle="Select a pharmacy before reviewing attendance"><PharmacyRequired onOpen={()=>router.push('/my-hours' as any)}/></ParityPage>;
    }
    if(!manager) {
      if(screen==='reviews') return <ParityPage title={titles[screen]} subtitle="Only people who manage the roster can review attendance for this pharmacy.">
        <InfoNote title="No attendance management access" tone="warning">Your current pharmacy access doesn’t include attendance reviews.</InfoNote>
        <Button mode="outlined" contentStyle={reviewBackTarget} onPress={()=>router.push('/attendance' as any)}>Back to attendance</Button>
      </ParityPage>;
      if(requiresEvidence) return <ReviewReadRecovery screen={screen} state="access" localDenied
        onBack={()=>router.push('/attendance' as any)}/>;
      return <ParityPage title={titles[screen]} subtitle="Roster management is not authorised for this pharmacy">
        <InfoNote title="No attendance management access" tone="warning">Select a pharmacy where you have MANAGE_ROSTER authority. An assignment at another pharmacy does not grant access here.</InfoNote>
      </ParityPage>;
    }
    if(!ownsReviewFocus(reviewFocus)){
      const changed=reviewSession!==getSessionGeneration();
      return <ParityPage title={titles[screen]} loading={!changed}
        error={changed?'Your session changed. Reopen attendance reviews to continue.':''}>{null}</ParityPage>;
    }
  }

  if(screen==='correction') return manager
    ? <CorrectionScreen manager={manager} pharmacyId={pharmacyId} rows={hours} params={params} loading={loading} error={error} />
    : <WorkerCorrectionTimesheets rows={hours} loading={loading} error={error} onRetry={()=>void load()} />;
  if(screen==='kiosk-status') return canManageKiosk
    ? <KioskStatus rows={pinPharmacies} devices={kioskDevices} canManageKiosk={canManageKiosk} pharmacyId={pharmacyId} loading={loading} error={error} onReload={load} />
    : <WorkerKioskPins rows={pinPharmacies} loading={loading} error={error} onRetry={()=>void load()} />;

  const reloadReview=()=>{if(activeDecision.current===null)void load(reviewFocus);};
  const refreshReview=()=>{if(ownsReviewFocus(reviewFocus)&&activeDecision.current===null){setRefreshing(true);reloadReview();}};

  if(screen==='reviews'){
    return <ParityPage title={titles[screen]} subtitle="Choose a shift to check its recorded hours." loading={loading} error={error} onRetry={reloadReview} onRefresh={refreshReview} refreshing={refreshing}>
      {loading||error?null:pending.length?<>
        <Section title={pending.length===1?'1 shift to review':`${pending.length} shifts to review`}>
          {pending.map((row:any)=><DataRow key={row.provisional_id} wrapText statusBelow title={row.worker_name||row.worker_email||'Worker'}
            subtitle={`${row.cover_type==='CROSS_SITE_COVER'?'Cross-site cover':coverInfo(row.cover_type).label} · ${dateLabel(row.started_at)}`}
            status={row.status==='PENDING'||!row.status?'Pending':replaceUnderscore(row.status)}
            onPress={()=>router.push(`/attendance/reviews/${row.provisional_id}` as any)} />)}
        </Section>
        {pending.some((row:any)=>coverInfo(row.cover_type).hint)?<InfoNote title="Unbooked locum cover" tone="warning">{UNBOOKED_HINT}</InfoNote>:null}
      </>:<EmptyState title="No attendance to review" body="No shifts at this pharmacy are waiting for a decision."
        actionLabel="Back to attendance" onAction={()=>router.push('/attendance' as any)} />}
    </ParityPage>;
  }

  if(screen==='review-detail'||screen==='review-decision'||screen==='exception'){
    const reviewRead=loadSequence.current;
    const isFocused=()=>ownsReviewFocus(reviewFocus);
    const canDecide=(row:any)=>isFocused()&&activeDecision.current===null&&reviewRead===loadSequence.current
      &&(!requiresEvidence||Boolean(timeline)&&!loading&&!readIssue)
      &&currentReviewRows.current.includes(row);
    const submitDecision=async(row:any,kind:ReviewDecision,reason:string)=>{
      if(!canDecide(row)||(kind==='approve'&&!hasRecordedClockOut(row)))return false;
      const operation=Symbol();
      activeDecision.current=operation;
      setDeciding(true);
      let confirmed=false;
      try{
        const result=(kind==='approve'
          ?await attendance.approve(Number(row.provisional_id),reason)
          :await attendance.reject(Number(row.provisional_id),reason)) as {status?:unknown}|null;
        confirmed=result?.status===(kind==='approve'?'APPROVED':'REJECTED');
        if(!confirmed)throw new Error('The decision was not confirmed. Check this review again before trying again.');
        return true;
      }finally{
        // The verdict can affect a newer focus of the same retained route.
        // Reconcile that live scope or an unconfirmed result. After a confirmed
        // decision on this focus, return directly: the queue owns its next read.
        const currentFocus=focusedEpoch.current;
        try{
          if(ownsReviewFocus(currentFocus)){
            if(confirmed&&currentFocus===reviewFocus)currentReviewRows.current=[];
            else await load(currentFocus);
          }
        }finally{
          if(activeDecision.current===operation){
            activeDecision.current=null;
            if(ownsReviewFocus(focusedEpoch.current))setDeciding(false);
          }
        }
      }
    };
    const readState=requiresEvidence?readIssue||(loading?'checking':!selectedPending?'missing':!timeline?'checking':null):null;
    return <ReviewDetail key={reviewFocus} screen={screen} row={selectedPending} timeline={timeline} loading={loading} error={error} readState={readState}
      refreshing={refreshing} onReload={reloadReview} onRefresh={refreshReview} isFocused={isFocused}
      busy={deciding} canDecide={canDecide} submitDecision={submitDecision}/>;
  }

  const refreshHome=()=>{setRefreshing(true);void load();};
  const confirmedStatus=error||refreshing?null:status;
  return <ParityPage title="Attendance" subtitle="Clocking, breaks, attendance exceptions and manager review." loading={loading} error={error} onRetry={refreshHome} onRefresh={refreshHome} refreshing={refreshing}>
    <AttendanceSummary status={confirmedStatus} checking={refreshing}/>
    <ProvisionalNote status={confirmedStatus}/>
    <CoverTerms key={accountKey}/>
    <Section title="Attendance tools">
      <ScreenLink title="Clock & breaks" subtitle="Clock in/out from a pharmacy QR token and manage breaks." onPress={()=>router.push('/attendance/clock' as any)}/>
      <ScreenLink title="Attendance correction" subtitle={manager?'Append an audited correction to a recorded event.':'Request a missing-punch correction through your timesheet.'} onPress={()=>router.push('/attendance/corrections/new' as any)}/>
      <ScreenLink title="Kiosk & PIN status" subtitle="Review pharmacies with worker PIN setup." onPress={()=>router.push('/attendance/kiosk-status' as any)}/>
      {manager?<ScreenLink title="Manager reviews" subtitle="Approve or reject provisional attendance." onPress={()=>router.push('/attendance/reviews' as any)}/>:null}
      <ScreenLink title="Published shifts" subtitle="View this week's shifts and acknowledge your roster." onPress={()=>router.push('/attendance/published-roster' as any)}/>
      <ScreenLink title="My hours" subtitle="Review timesheet periods and recorded hours." onPress={()=>router.push('/my-hours' as any)}/>
    </Section>
  </ParityPage>;
}

function AttendanceSummary({status,checking}:{status:AttendanceWorkerStatus|null;checking:boolean}) {
  const active=Boolean(status?.has_active_session);
  // Give the current clock status its own row when three readable tiles don't fit.
  return <MetricGrid reflowText items={[
    {label:'Status',value:checking?'Checking…':status?(active?'Clocked in':'Not clocked in'):'Not confirmed',tone:active?'success':'primary'},
    {label:'Pharmacy',value:status?.pharmacy_name||'—'},
    {label:'Break',value:status?(active?(status.is_on_break?'On break':'Working'):'None'):'—',tone:active?(status?.is_on_break?'warning':'success'):'primary'},
  ]}/>;
}

const UNBOOKED_HINT='No booking or membership here: a manager must approve this before any time is payable.';
const CLOCK_OUT_REQUIRED='The worker needs to clock out before you can approve these hours.';
const hasRecordedClockOut=(row:any)=>typeof row?.ended_at==='string'&&Number.isFinite(Date.parse(row.ended_at));
function coverInfo(type:string){
  return type==='UNBOOKED_LOCUM_COVER'?{label:'Unbooked locum cover',hint:UNBOOKED_HINT}:{label:replaceUnderscore(type),hint:''};
}

// The cover-terms API is snake_case; the shared terms dialog reads the camelCase offer preview.
function camelize(value:any):any{
  if(Array.isArray(value)) return value.map(camelize);
  if(value&&typeof value==='object') return Object.fromEntries(Object.entries(value).map(([key,item])=>[key.replace(/_([a-z])/g,(_,c)=>c.toUpperCase()),camelize(item)]));
  return value;
}

// Approved emergency cover is closed, so it is listed apart from the live clock-in status.
function CoverTerms() {
  const router=useRouter();
  const {user}=useAuth();
  const accountKey=user ? String(user.id ?? user.email ?? '') : '';
  const accountRef=useRef(accountKey);
  accountRef.current=accountKey;
  const loadSequence=useRef(0);
  const [covers,setCovers]=useState<WorkerCoverTerms[]>([]);
  const [failed,setFailed]=useState(false);
  const [selectedId,setSelectedId]=useState<number|null>(null);
  const [accepting,setAccepting]=useState(false);
  const [acceptError,setAcceptError]=useState('');
  const acceptingRef=useRef(false);
  const paymentPath=user?.role==='PHARMACIST'?'/pharmacist/profile-payment':user?.role==='OTHER_STAFF'?'/otherstaff/profile-payment':null;
  const loadCovers=useCallback(async()=>{
    const seq=++loadSequence.current;
    const currentAccount=accountKey;
    try{
      const data=asArray(await attendance.getWorkerCoverTerms());
      if(seq===loadSequence.current&&accountRef.current===currentAccount){
        setCovers(data);
        setFailed(false);
      }
    }catch{
      if(seq===loadSequence.current&&accountRef.current===currentAccount){
        setFailed(true);
      }
    }
  },[accountKey]);

  useEffect(()=>{
    loadSequence.current+=1;
    setCovers([]);
    setFailed(false);
    void loadCovers();
    return ()=>{
      loadSequence.current+=1;
      acceptingRef.current=false;
    };
  },[loadCovers]);

  const selected=covers.find((cover)=>cover.assignment_id===selectedId);
  const offers=useMemo(()=>selected?([{engagementTermsPreview:camelize(selected.engagement_terms_preview)}] as unknown as ShiftOffer[]):null,[selected]);
  const shown=covers.filter((cover)=>{
    const terms=cover.engagement_terms_preview;
    return cover.status==='APPROVED'&&(cover.engagement_terms_accepted_at||terms.payment_profile_incomplete||terms.pricing_missing||(terms.acceptance_required&&terms.settlement_channel==='INVOICE'));
  });
  const openPaymentProfile=paymentPath?()=>router.push(paymentPath as any):undefined;
  const accept=async(payload:{engagementTermsAccepted?:boolean;independentContractorStatusConfirmed?:boolean})=>{
    if(selectedId==null||acceptingRef.current) return;
    acceptingRef.current=true;
    setAccepting(true);setAcceptError('');
    try{
      await attendance.acceptWorkerCoverTerms(selectedId,{...payload,termsVersion:selected?.engagement_terms_preview.terms_version});
      setSelectedId(null);
      await loadCovers();
    }catch(e:any){
      if(e?.status===409&&e?.payload?.code==='TERMS_CHANGED'){
        // Discard the rejected preview before fetching a new version and consents.
        setCovers((current)=>current.filter((cover)=>cover.assignment_id!==selectedId));
        setAcceptError('These terms have changed. Review the updated terms and confirm both agreements again.');
        await loadCovers();
      }else setAcceptError(errorMessage(e,'Could not accept the terms. Try again.'));
    }
    finally{acceptingRef.current=false;setAccepting(false);}
  };

  if(!failed&&!shown.length) return null;
  return <Section title="Approved cover" description="Accept the engagement terms for cover a manager approved so it can be invoiced.">
    {failed?<>
      <InfoNote title="Cover terms" tone="warning">Unable to load your approved cover terms.</InfoNote>
      <Button mode="outlined" onPress={()=>void loadCovers()}>Try again</Button>
    </>:null}
    {shown.map((cover)=>{
      const terms=cover.engagement_terms_preview;
      const first=terms.occurrences[0];
      const accepted=Boolean(cover.engagement_terms_accepted_at);
      const when=first?` · ${first.date} ${first.start_time.slice(0,5)}–${first.end_time.slice(0,5)}`:'';
      return <View key={cover.assignment_id} style={scannerStyles.coverRow}>
        <DataRow title={cover.pharmacy_name} subtitle={`${coverInfo(cover.cover_type).label}${when}${accepted?' · Terms accepted':''}`}/>
        {!accepted&&terms.payment_profile_incomplete?<>
          <InfoNote title="Payment details incomplete" tone="warning">{terms.notice||'Your payment details are incomplete.'}</InfoNote>
          {openPaymentProfile?<Button mode="outlined" onPress={openPaymentProfile}>Complete payment profile</Button>:null}
        </>:null}
        {!accepted&&terms.pricing_missing?<InfoNote title="Pay rate not set" tone="info">{terms.notice||'Ask the pharmacy to set its pay rates before you can accept these terms.'}</InfoNote>:null}
        {!accepted&&!terms.blocked?<ActionButtons><Button mode="contained" onPress={()=>{setAcceptError('');setSelectedId(cover.assignment_id);}}>Accept terms</Button></ActionButtons>:null}
      </View>;
    })}
    {offers?<ShiftEngagementTermsDialog visible offers={offers} loading={accepting} error={acceptError} onDismiss={()=>setSelectedId(null)} onConfirm={accept} onOpenPaymentProfile={openPaymentProfile}/>:null}
  </Section>;
}

function ProvisionalNote({status}:{status:any}) {
  if(!status?.is_provisional) return null;
  return <InfoNote title="Provisional attendance" tone="warning">{status.cover_type==='UNBOOKED_LOCUM_COVER'?'Unbooked cover: a manager at this pharmacy must approve this session before it is payable.':'This session needs manager review before it is treated as approved roster history.'}</InfoNote>;
}

function validWorkerClockStatus(data:AttendanceWorkerStatus|null|undefined):data is AttendanceWorkerStatus {
  if (!data || typeof data.has_active_session!=='boolean' || typeof data.is_on_break!=='boolean') return false;
  return data.has_active_session
    ? typeof data.session_id==='number' && Number.isSafeInteger(data.session_id) && data.session_id>0
    : data.session_id===null && !data.is_on_break;
}

function WorkerClockRoute() {
  const {user,isLoading,identityGeneration}=useAuth();
  const session=useSyncExternalStore(watchSessionGeneration,getSessionGeneration,getSessionGeneration);
  if(isLoading||(user&&identityGeneration!==session))return <ParityPage title="Clock & breaks" loading>{null}</ParityPage>;
  if(!user)return <ParityPage title="Clock & breaks" error="Sign in to check your attendance status.">{null}</ParityPage>;
  return <ScopedWorkerClock key={session} session={session}/>;
}

function ScopedWorkerClock({session}:{session:number}) {
  const [read,setRead]=useState<{kind:'checking'|'unavailable'}|{kind:'ready';ticket:number;status:AttendanceWorkerStatus}>({kind:'checking'});
  const sequence=useRef(0);
  const activeRead=useRef<number|null>(null);
  const authority=useRef<number|null>(null);
  const focused=useRef(false);
  const ownsScope=useCallback(()=>focused.current&&session===getSessionGeneration(),[session]);
  const load=useCallback(async(supersede=false)=>{
    if(!ownsScope()||(!supersede&&activeRead.current!==null))return;
    const ticket=++sequence.current;
    const current=()=>ownsScope()&&sequence.current===ticket;
    activeRead.current=ticket;
    authority.current=null;
    setRead({kind:'checking'});
    try{
      const status=await attendance.getWorkerStatus();
      if(!current())return;
      if(!validWorkerClockStatus(status))throw new Error('Incomplete worker attendance status');
      authority.current=ticket;
      setRead({kind:'ready',status,ticket});
    }catch{
      if(current())setRead({kind:'unavailable'});
    }finally{
      if(activeRead.current===ticket)activeRead.current=null;
    }
  },[ownsScope]);
  useFocusEffect(useCallback(()=>{
    focused.current=true;
    void load();
    return ()=>{
      focused.current=false;
      authority.current=null;
      activeRead.current=null;
      sequence.current++;
    };
  },[load]));
  const ticket=read.kind==='ready'?read.ticket:null;
  return <ClockScreen
    status={read.kind==='ready'?read.status:null}
    statusTicket={ticket}
    loading={read.kind==='checking'}
    error={read.kind==='unavailable'?'Could not check your current attendance status. Try again before clocking or using breaks.':''}
    onRetry={()=>void load()}
    onReload={()=>load(true)}
    ownsScope={ownsScope}
    ownsStatus={()=>ownsScope()&&ticket!==null&&authority.current===ticket}
  />;
}

function ClockScreen({status,statusTicket,loading,error,onRetry,onReload,ownsScope,ownsStatus}:{
  status:AttendanceWorkerStatus|null;statusTicket:number|null;loading:boolean;error:string;
  onRetry:()=>void;onReload:()=>Promise<void>;ownsScope:()=>boolean;ownsStatus:()=>boolean;
}) {
  const router=useRouter();
  const [qrToken,setQrToken]=useState('');
  const [clockOutNote,setClockOutNote]=useState('');
  const alive=useRef(true);
  const clockBusy=useRef(false);
  const sessionRef=useRef(status?.session_id);
  sessionRef.current=status?.session_id;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{setClockOutNote('');},[status?.session_id]);
  const [busy,setBusy]=useState(false);
  const [localError,setLocalError]=useState('');
  const [scannerOpen,setScannerOpen]=useState(false);
  const [scanLocked,setScanLocked]=useState(false);
  const [permission,requestPermission]=useCameraPermissions();
  useEffect(()=>{
    // A new observation invalidates an old scanner, permission continuation
    // or typed token. Never reopen the camera on a status retry or refocus.
    setScannerOpen(false);setScanLocked(false);setQrToken('');
  },[statusTicket]);
  const active=Boolean(status?.has_active_session);
  const run=async(kind:'in'|'out'|'break-start'|'break-end',scannedToken?:string,confirmation?:AttendanceClockOptions,breakKind?:'PAID'|'UNPAID')=>{
    if(!alive.current||!ownsStatus()||clockBusy.current) return;
    if(confirmation?.observed_session_id!=null&&sessionRef.current!=null
      &&confirmation.observed_session_id!==sessionRef.current){
      setLocalError('Your attendance changed. Review the current session before clocking out.');return;
    }
    const token=(scannedToken??qrToken).trim();
    const clockOptions=kind==='out'?{
      note:clockOutNote,observed_session_id:status?.session_id??undefined,...confirmation,
    }:confirmation;
    clockBusy.current=true;
    setBusy(true);setLocalError('');
    try{
      if(kind==='in') await attendance.clockIn(token, confirmation);
      if(kind==='out') await attendance.clockOut(token, clockOptions);
      if(kind==='break-start') await attendance.breakStart(breakKind);
      if(kind==='break-end') await attendance.breakEnd();
      if(!alive.current||!ownsScope()) return;
      if(kind==='out') setClockOutNote('');
      setQrToken('');
      setScannerOpen(false);
      await onReload();
    }catch(e: any){
      if(!alive.current||!ownsStatus()) return;
      // shared-core ApiError carries the server body in `payload`.
      const errData = e?.payload;
      const is409 = e?.status === 409 && errData?.code === 'CONFIRM_OPPOSITE_ACTION';
      if (is409) {
        const message = errData?.message || (kind === 'out' ? 'You just clocked in. Clock out now?' : 'You just clocked out. Clock in now?');
        Alert.alert(
          'Confirm clock action',
          message,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Confirm',
              onPress: () => {
                void run(kind, token, { ...clockOptions, confirm_opposite: true, expected_action: errData.pending_action, observed_session_id: errData.observed_session_id });
              },
            },
          ]
        );
        return;
      }
      if (e?.status === 409 && errData?.code === 'STALE_CONFIRMATION') {
        setScannerOpen(false);
        setQrToken('');
        await onReload();
        if(alive.current&&ownsScope())setLocalError(errData.error || errData.message || 'Your attendance changed. Review the current status and try again.');
      } else setLocalError(errorMessage(e,'Attendance action failed.'));
    }
    finally{clockBusy.current=false;if(alive.current){setBusy(false);setScanLocked(false);}}
  };

  const openScanner=async()=>{
    if(!alive.current||!ownsStatus()||clockBusy.current)return;
    setLocalError('');
    if(!permission?.granted){
      if(permission&&!permission.canAskAgain){
        setLocalError('Camera access is blocked. Open device settings and allow camera access for ChemistTasker.');
        return;
      }
      const next=await requestPermission();
      if(!alive.current||!ownsStatus()||clockBusy.current)return;
      if(!next.granted){
        setLocalError(next.canAskAgain
          ? 'Camera permission is required to scan the pharmacy attendance QR code.'
          : 'Camera access is blocked. Open device settings and allow camera access for ChemistTasker.');
        return;
      }
    }
    setScanLocked(false);
    setScannerOpen(true);
  };

  const handleBarcodeScanned=({data}:BarcodeScanningResult)=>{
    if(!ownsStatus()||scanLocked||busy||!data?.trim()) return;
    const token=data.trim();
    setScanLocked(true);
    setQrToken(token);
    void run(active?'out':'in',token);
  };

  const cameraBlocked=permission?.status==='denied'&&!permission.canAskAgain;

  return <ParityPage title="Clock & breaks" subtitle="Scan the rotating pharmacy kiosk QR to clock in or out. Break actions use your active session."
    loading={loading} error={error||localError} onRetry={error?onRetry:undefined}>
    {status?<><MetricGrid minItemWidth={140} items={[{label:'Status',value:active?'Clocked in':'Not clocked in',tone:active?'success':'primary'},{label:'Pharmacy',value:status.pharmacy_name||'—'},{label:'Started',value:status.started_at?dateLabel(status.started_at):'—'}]}/>
      <ProvisionalNote status={status}/></>:null}
    <ScreenLink title="Clock in or out with location" subtitle="Optional mobile attendance for an eligible confirmed locum shift." onPress={()=>{if(ownsScope())router.push('/attendance/location' as any);}}/>
    {status?<>
      <Section title={active?'Scan to clock out':'Scan to clock in'} description="The kiosk QR changes regularly and is valid only for its pharmacy.">
        {scannerOpen ? <View style={scannerStyles.scannerShell}>
          <View style={scannerStyles.cameraFrame}>
            <CameraView
              accessibilityLabel="Attendance QR camera"
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{barcodeTypes:['qr']}}
              onBarcodeScanned={scanLocked||busy?undefined:handleBarcodeScanned}
            />
            <View pointerEvents="none" style={scannerStyles.scanOverlay}>
              <View style={scannerStyles.guideFrame} />
            </View>
            <View style={scannerStyles.cameraStatus}>
              <Icon source={busy?'progress-clock':'qrcode-scan'} size={20} color="#FFFFFF" />
              <Text style={scannerStyles.cameraStatusText}>{busy?'Verifying attendance…':'Centre the kiosk QR inside the frame'}</Text>
            </View>
          </View>
          <Button mode="outlined" disabled={busy} icon="close" onPress={()=>setScannerOpen(false)}>Cancel scanner</Button>
        </View> : <View style={scannerStyles.scanStart}>
          <View style={scannerStyles.scanIcon} accessibilityElementsHidden>
            <Icon source="qrcode-scan" size={30} color={palette.primary} />
          </View>
          <View style={scannerStyles.scanCopy}>
            <Text variant="titleSmall" style={scannerStyles.scanTitle}>Ready to scan</Text>
            <Text variant="bodySmall" style={scannerStyles.scanBody}>Hold your phone steady in front of the QR displayed on the kiosk.</Text>
          </View>
          <Button mode="contained" loading={busy} disabled={busy} icon="camera-outline" onPress={()=>void openScanner()}>
            Open camera
          </Button>
          {cameraBlocked?<Button mode="text" icon="cog-outline" onPress={()=>{if(ownsStatus())void Linking.openSettings();}}>Open device settings</Button>:null}
        </View>}
      </Section>

      {active?<Section title="Clock-out note" description="Optional. Your manager can see this explanation with the recorded attendance.">
        <Field label="Clock-out note (optional)" value={clockOutNote} onChangeText={(value)=>setClockOutNote(value.slice(0,1000))} multiline disabled={busy}/>
      </Section>:null}
      <Section title="Manual fallback" description="Use the token only when the camera cannot scan the displayed code.">
        <Field label="Kiosk QR token" value={qrToken} onChangeText={setQrToken} placeholder="Paste or enter the QR token"/>
        {!active?<Button mode="outlined" loading={busy} disabled={!qrToken.trim()||busy} onPress={()=>void run('in')}>Clock in with token</Button>:null}
        {active?<Button mode="outlined" loading={busy} disabled={!qrToken.trim()||busy} onPress={()=>void run('out')}>Clock out with token</Button>:null}
      </Section>

      {active?<Section title="Breaks" description="Break actions use your current attendance session and do not need another scan.">
        <ActionButtons>
          {!status?.is_on_break?<><Button mode="contained-tonal" disabled={busy} onPress={()=>void run('break-start',undefined,undefined,'PAID')}>Paid break (10 min)</Button><Button mode="outlined" disabled={busy} onPress={()=>void run('break-start',undefined,undefined,'UNPAID')}>Unpaid break (30 min)</Button></>:null}
          {status?.is_on_break?<Button mode="contained-tonal" disabled={busy} onPress={()=>void run('break-end')}>End break</Button>:null}
        </ActionButtons>
      </Section>:null}
      <InfoNote title="Audit trail">QR clocking, kiosk PIN clocking, breaks and corrections feed the same attendance history and timesheet workflow.</InfoNote>
    </>:null}
  </ParityPage>;
}

const scannerStyles=StyleSheet.create({
  coverRow:{gap:8},
  scannerShell:{gap:12},
  cameraFrame:{height:360,borderRadius:16,overflow:'hidden',backgroundColor:'#07111F',position:'relative'},
  scanOverlay:{...StyleSheet.absoluteFill,alignItems:'center',justifyContent:'center',backgroundColor:'rgba(7,17,31,0.24)'},
  guideFrame:{width:'68%',aspectRatio:1,borderWidth:3,borderRadius:16,borderColor:'#FFFFFF',backgroundColor:'transparent'},
  cameraStatus:{position:'absolute',left:16,right:16,bottom:16,minHeight:48,borderRadius:12,paddingHorizontal:14,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,backgroundColor:'rgba(7,17,31,0.82)'},
  cameraStatusText:{color:'#FFFFFF',fontWeight:'700',textAlign:'center',flexShrink:1},
  scanStart:{gap:12,alignItems:'stretch'},
  scanIcon:{width:56,height:56,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:palette.primarySoft},
  scanCopy:{gap:4},
  scanTitle:{color:palette.text,fontWeight:'700'},
  scanBody:{color:palette.muted,lineHeight:20},
});

type ReviewReadState=ReviewReadIssue|'checking'|'missing';
function ReviewReadRecovery({screen,state,localDenied,onBack,onRetry}:{
  screen:AttendanceScreen;state:ReviewReadState;localDenied?:boolean;onBack:()=>void;onRetry?:()=>void;
}) {
  if(state==='checking')return <ParityPage title={titles[screen]} subtitle="Checking recorded attendance" loading>{null}</ParityPage>;
  if(state==='missing')return <ParityPage title={titles[screen]}>
    <EmptyState title="Attendance record not found" body="This shift is no longer waiting for a decision at this pharmacy."
      actionLabel="Back to reviews" onAction={onBack}/>
  </ParityPage>;
  return <ParityPage title={titles[screen]}>
    {state==='access'
      ? <InfoNote title={localDenied?"No attendance management access":"Attendance review access unavailable"} tone="warning">
          {localDenied?'Your current pharmacy access doesn’t include attendance reviews.':'Your current access doesn’t include the evidence for this review.'}
        </InfoNote>
      : <InfoNote title="Attendance evidence not confirmed" tone="warning">
          We couldn’t check the recorded attendance. Check it again before making a decision.
        </InfoNote>}
    {state==='retry'?<Button mode="contained" contentStyle={reviewBackTarget} onPress={onRetry}>Check again</Button>:null}
    <Button mode="outlined" contentStyle={reviewBackTarget} onPress={onBack}>
      {localDenied?'Back to attendance':'Back to reviews'}
    </Button>
  </ParityPage>;
}

function ReviewDetail({screen,row,timeline,loading,error,readState,refreshing,onReload,onRefresh,isFocused,busy,canDecide,submitDecision}:{
  screen:AttendanceScreen;row:any;timeline:any;loading:boolean;error:string;readState:ReviewReadState|null;refreshing:boolean;
  onReload:()=>void;onRefresh:()=>void;isFocused:()=>boolean;busy:boolean;canDecide:(row:any)=>boolean;
  submitDecision:(row:any,kind:ReviewDecision,reason:string)=>Promise<boolean>;
}) {
  const router=useRouter();
  const [reason,setReason]=useState('');
  const [localError,setLocalError]=useState('');
  const activeRef=useRef(true);
  useEffect(()=>{activeRef.current=true;return()=>{activeRef.current=false;};},[]);
  const isCurrent=()=>activeRef.current&&isFocused();
  const canApprove=Boolean(row&&canDecide(row)&&hasRecordedClockOut(row));
  const act=async(kind:ReviewDecision)=>{
    if(!isCurrent()||!row||!canDecide(row)||(kind==='approve'&&!canApprove))return;
    if(kind==='reject'&&!reason.trim()){
      setLocalError('A rejection reason is required.');
      return;
    }
    setLocalError('');
    try{
      if(await submitDecision(row,kind,reason.trim())&&isCurrent())router.replace('/attendance/reviews' as any);
    }catch(e){if(isCurrent())setLocalError(errorMessage(e));}
  };
  if(readState)return <ReviewReadRecovery screen={screen} state={readState} onRetry={onReload}
    onBack={()=>router.replace('/attendance/reviews' as any)}/>;
  const events=asArray<any>(timeline?.timeline);
  const timeZone=typeof timeline?.pharmacy_timezone==='string'?timeline.pharmacy_timezone:null;
  const recordedTime=(instant:unknown)=>(
    timeZone&&typeof instant==='string'?formatPharmacyShiftInstant(instant,timeZone):null
  )??'Recorded time unavailable';
  return <ParityPage title={titles[screen]} subtitle="Session chronology and audit-safe manager decision." loading={loading}
    error={error||localError} onRetry={onReload} onRefresh={onRefresh} refreshing={refreshing}>
    {!row?<EmptyState title="Attendance record not found" body="This provisional attendance item is no longer pending for the selected pharmacy."/>:<>
      <Section title={row.worker_name||'Worker'} description={row.worker_email}>
        <MetricGrid reflowText={isScopedReviewDetail(screen)} items={[
          {label:'Cover type',value:coverInfo(row.cover_type).label},
          {label:'Started',value:row.started_at?recordedTime(row.started_at):'—'},
          {label:'Ended',value:row.ended_at?recordedTime(row.ended_at):'In progress',tone:row.ended_at?'success':'warning'},
        ]}/>
        {coverInfo(row.cover_type).hint?<InfoNote title="Unbooked locum cover" tone="warning">{UNBOOKED_HINT}</InfoNote>:null}
        {!hasRecordedClockOut(row)?<InfoNote title="Waiting for clock-out" tone="warning">{CLOCK_OUT_REQUIRED}</InfoNote>:null}
        {row.source_pharmacy_name?<DataRow title="Home pharmacy" subtitle={row.source_pharmacy_name}/>:null}
      </Section>
      <Section title="Session chronology" description="Recorded times use this pharmacy’s local time.">
        {events.length?events.map((ev:any,index:number)=>{
          const recorded=recordedTime(ev.effective_timestamp||ev.original_timestamp);
          return <DataRow key={ev.event_id||index} title={replaceUnderscore(ev.event_type||'Attendance event')+(ev.event_type==='BREAK_START'?' · '+(ev.break_kind==='PAID'?'Paid':ev.break_kind==='UNPAID'?'Unpaid':'Legacy untyped'):'')} subtitle={`${recorded}${ev.is_corrected?' · corrected':''}`} status={ev.is_corrected?'Corrected':'Original'} onPress={()=>router.push(`/attendance/corrections/new?eventId=${ev.event_id}&sessionId=${row.session_id}` as any)}/>;
        }):<EmptyState title="No timeline events" body="No event chronology was returned for this session."/>}
      </Section>
      {screen==='review-decision'?<>
        <Field label="Manager note / rejection reason" value={reason} multiline onChangeText={setReason}/>
        <ActionButtons><Button mode="contained" loading={busy} disabled={busy||loading||!canApprove} onPress={()=>void act('approve')}>Approve & backfill</Button><Button mode="outlined" textColor={palette.danger} disabled={busy||loading||!canDecide(row)||!reason.trim()} onPress={()=>void act('reject')}>Reject</Button></ActionButtons>
      </>:<Button mode="contained" onPress={()=>router.push(`/attendance/reviews/${row.provisional_id}/decision` as any)}>Make decision</Button>}
    </>}
  </ParityPage>;
}

function WorkerCorrectionTimesheets({ rows, loading, error, onRetry }: { rows: any[]; loading: boolean; error: string; onRetry: () => void }) {
  const router = useRouter();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  return <ParityPage title="Attendance correction" subtitle="Find the timesheet for the shift you want reviewed." loading={loading} error={error} onRetry={onRetry}>
    {loading || error ? null : rows.length ? <>
      <Section title="Your timesheets">{rows.map(row => <DataRow key={row.id} wrapText title={row.pharmacy?.name || 'Pharmacy'}
        subtitle={`${row.start_date || ''} – ${row.end_date || ''} · ${replaceUnderscore(row.status || '')}`}
        onPress={() => { if (mounted.current && Number.isSafeInteger(Number(row.id)) && Number(row.id) > 0) router.push(`/my-hours/${row.id}` as any); }} />)}</Section>
      <InfoNote title="What happens next">Choose the shift or attendance event and add a note for your manager. Invoice and attendance changes keep their existing review steps.</InfoNote>
    </> : <EmptyState title="No timesheets available"
      body="If this invoice-track shift has no timesheet, use its existing invoice review or contact the pharmacy. Attendance is not required to invoice." />}
  </ParityPage>;
}

function CorrectionScreen({manager,pharmacyId,params,loading,error}:{
  manager:boolean;pharmacyId:number|null;rows:any[];params:any;loading:boolean;error:string;
}) {
  const [eventId,setEventId]=useState(String(params.eventId||''));
  const [timestamp,setTimestamp]=useState('');
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const mounted=useRef(true);
  const [localError,setLocalError]=useState('');
  const [success,setSuccess]=useState('');
  const [context,setContext]=useState<{timeZone:string;event:any}|null>(null);
  const [contextLoading,setContextLoading]=useState(false);
  const [contextError,setContextError]=useState('');

  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    if(!manager)return;
    let active=true;
    const requestedSession=toNumber(params.sessionId);
    const requestedEvent=toNumber(params.eventId);
    setContext(null);setContextError('');
    if(!pharmacyId||!Number.isSafeInteger(requestedSession)||requestedSession<=0||
       !Number.isSafeInteger(requestedEvent)||requestedEvent<=0){
      setContextError('Open an event from the attendance review timeline. A session and event are required.');
      return;
    }
    setContextLoading(true);
    void attendance.getManagerTimeline(requestedSession)
      .then((timeline:any)=>{
        if(!active)return;
        if(Number(timeline?.pharmacy_id)!==pharmacyId){
          throw new Error('This event belongs to a different pharmacy. Return to the selected pharmacy.');
        }
        const event=asArray<any>(timeline?.timeline)
          .find((entry:any)=>Number(entry.event_id)===requestedEvent);
        if(!event||!event.effective_timestamp||!timeline.pharmacy_timezone){
          throw new Error('The original event or pharmacy timezone is unavailable. Reload the attendance review.');
        }
        const timeZone=String(timeline.pharmacy_timezone);
        const local=attendanceWallTime(event.effective_timestamp,timeZone);
        setContext({timeZone,event});
        setEventId(String(event.event_id));
        setTimestamp(local);
      })
      .catch((e)=>{if(active)setContextError(errorMessage(e,'Unable to verify attendance event context.'));})
      .finally(()=>{if(active)setContextLoading(false);});
    return()=>{active=false;};
  },[manager,pharmacyId,params.eventId,params.sessionId]);

  const submit=async()=>{
    if(busyRef.current)return;
    if(!reason.trim()){setLocalError('Explain the requested attendance change.');return;}
    if(!isValidAttendanceLocal(timestamp)){
      setLocalError('Enter a valid pharmacy-local date and time (YYYY-MM-DDTHH:mm).');
      return;
    }
    busyRef.current=true;setBusy(true);setLocalError('');setSuccess('');
    try{
      if(manager){
        if(!context||Number(eventId)!==Number(context.event.event_id)){
          throw new Error('Open and verify an event from the attendance timeline before correcting it.');
        }
        const instant=correctionTimestamp(timestamp,context.event.effective_timestamp,context.timeZone);
        await attendance.correct(toNumber(eventId),instant,reason.trim());
        if(mounted.current)setSuccess('Correction appended to the attendance audit history.');
      }
    }catch(e){if(mounted.current)setLocalError(errorMessage(e,'Unable to submit attendance correction.'));}
    finally{busyRef.current=false;if(mounted.current)setBusy(false);}
  };

  return <ParityPage title="Attendance correction" subtitle={manager
      ? 'Append a manager correction without deleting original scan evidence.'
      : 'Request a review of a missing punch on your own timesheet.'}
    loading={loading||contextLoading} error={error||contextError||localError}>
    {success?<InfoNote title={manager?'Saved':'Request sent'} tone="success">{success}</InfoNote>:null}
    {manager?<>
      <InfoNote title="Audited event context">Open an event from the selected pharmacy’s session timeline. Freehand event IDs and device-local time are not accepted.</InfoNote>
      {context?<DataRow title={'Event '+eventId} subtitle={'Session '+String(params.sessionId)+' · '+context.timeZone}/>:null}
    </>:null}
    <Field label="Corrected date/time" value={timestamp} onChangeText={setTimestamp}/>
    <Field label="Reason" value={reason} multiline onChangeText={setReason}/>
    <Button mode="contained" loading={busy} disabled={busy||!reason.trim()||(manager&&!context)}
      onPress={()=>void submit()}>{manager?'Save correction':'Request correction'}</Button>
  </ParityPage>;
}

function ManagerWorkerPins({pharmacyId}:{pharmacyId:number}) {
  const [workers,setWorkers]=useState<Array<{membership_id:number;name:string;locked:boolean;needs_setup:boolean}>>([]);
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [choice,setChoice]=useState<{worker:{membership_id:number;name:string;locked:boolean;needs_setup:boolean};action:'unlock'|'reset'}|null>(null);
  const [version,setVersion]=useState(0);
  const activeScope=useRef(true),inFlight=useRef(false);
  useEffect(()=>{activeScope.current=true;return()=>{activeScope.current=false;};},[]);
  useEffect(()=>{
    let active=true;setLoading(true);setError('');setWorkers([]);setChoice(null);
    attendance.getManagerWorkerPins(pharmacyId).then(data => {
        if (!Array.isArray(data?.workers)) throw new Error("Invalid worker PIN response");
        if (active) setWorkers(data.workers);
      })
      .catch(()=>{if(active)setError('Unable to load worker PINs. Check your connection and try again.');})
      .finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[pharmacyId,version]);
  const submit=async()=>{
    if(!choice||busy||inFlight.current||loading||error||!activeScope.current)return;
    inFlight.current=true;setBusy(true);setError('');setSuccess('');
    try{
      await attendance.manageWorkerPin(choice.worker.membership_id,choice.action);
      if(!activeScope.current)return;
      setSuccess(choice.action==='reset'?'PIN reset. The worker can set a new PIN online.':'Online PIN lock cleared.');
      setWorkers([]);setLoading(true);setChoice(null);setVersion(v=>v+1);
    }catch{
      if(activeScope.current){setChoice(null);setWorkers([]);setError('Unable to verify the PIN update. Refresh before trying again.');}
    }finally{inFlight.current=false;if(activeScope.current)setBusy(false);}
  };
  return <Section title="Manage staff PINs" description="An offline terminal may retain its local PIN and lock until its offline authorization expires or the worker is re-enrolled.">
    {success?<InfoNote title="PIN updated" tone="success">{success}</InfoNote>:null}
    {loading?<Text accessibilityLiveRegion="polite">Loading worker PINs…</Text>:null}
    {error?<><Text accessibilityRole="alert">{error}</Text><Button style={{minHeight:44}} disabled={busy||loading} onPress={()=>setVersion(v=>v+1)}>Retry</Button></>:null}
    {!loading&&!error&&!workers.length?<Text>No worker PINs configured.</Text>:null}
    {!loading&&!error&&workers.map(worker=><View key={worker.membership_id} style={{gap:8,paddingVertical:12}}>
      <DataRow title={worker.name} status={worker.locked?'Locked':worker.needs_setup?'New PIN needed':'Ready'}/>
      <ActionButtons><Button style={{minHeight:44}} accessibilityLabel={`Unlock ${worker.name}’s PIN`} disabled={!worker.locked||busy} onPress={()=>setChoice({worker,action:'unlock'})}>Unlock</Button><Button style={{minHeight:44}} accessibilityLabel={`Reset ${worker.name}’s PIN`} disabled={busy} onPress={()=>setChoice({worker,action:'reset'})}>Reset</Button></ActionButtons>
    </View>)}
    {choice?<><InfoNote title={`${choice.action==='reset'?'Reset':'Unlock'} ${choice.worker.name}’s PIN?`} tone="warning">{choice.action==='reset'?'The worker must choose a new PIN in the app or at the kiosk.':'This clears the online lock.'} An offline terminal may retain its local PIN and lock until offline authorization expires or the worker is re-enrolled.</InfoNote><ActionButtons><Button mode="contained" style={{minHeight:44}} loading={busy} disabled={busy||loading||!!error} onPress={()=>void submit()}>{choice.action==='reset'?'Reset PIN':'Unlock PIN'}</Button><Button style={{minHeight:44}} disabled={busy} onPress={()=>setChoice(null)}>Cancel</Button></ActionButtons></>:null}
  </Section>;
}

function WorkerKioskPins({rows,loading,error,onRetry}:{rows:any[];loading:boolean;error:string;onRetry:()=>void}) {
  const router=useRouter();
  return <ParityPage title="Your attendance PINs" subtitle="Check or set up the PIN you use at each pharmacy’s kiosk."
    loading={loading} error={error} onRetry={onRetry}>
    {loading||error ? null : rows.length ? <>
      <Section title="Your pharmacies">
        {rows.map(row=><DataRow key={row.id} title={row.name} wrapText statusBelow
          subtitle={row.has_pin?'Manage your attendance PIN':'Choose a PIN for this kiosk'}
          status={row.has_pin?'Ready':'Set up PIN'} onPress={()=>router.push('/attendance-pin' as any)} />)}
      </Section>
      <InfoNote title="At the pharmacy kiosk">Your attendance PIN is separate from your account password.</InfoNote>
    </> : <EmptyState title="No pharmacies for PIN setup"
      body="You’ll need an accepted staff membership to set a kiosk PIN. Booked locums can clock in by scanning the pharmacy’s QR code."
      actionLabel="View pending invitations" onAction={()=>router.push('/admin-invitations' as any)} />}
  </ParityPage>;
}

function KioskStatus({rows,devices,canManageKiosk,pharmacyId,loading,error,onReload}:{rows:any[];devices:any[];canManageKiosk:boolean;pharmacyId:number|null;loading:boolean;error:string;onReload:()=>Promise<void>}) {
  const router=useRouter();
  const [confirmDeviceId,setConfirmDeviceId]=useState<number|null>(null);
  const [busyDeviceId,setBusyDeviceId]=useState<number|null>(null);
  const [localError,setLocalError]=useState('');
  const [success,setSuccess]=useState('');

  const revokeDevice=async(device:any)=>{
    setBusyDeviceId(Number(device.id));setLocalError('');setSuccess('');
    try{
      await attendance.revokeManagerKioskDevice(Number(device.id));
      setConfirmDeviceId(null);
      setSuccess(`${device.device_name||'Kiosk terminal'} was revoked.`);
      await onReload();
    }catch(e){
      setLocalError(errorMessage(e,'Unable to revoke this kiosk device.'));
    }finally{
      setBusyDeviceId(null);
    }
  };

  return <ParityPage title="Kiosk devices & PINs" subtitle="Review attendance terminals and worker PIN setup." loading={loading} error={error||localError} onRetry={onReload}>
    {success?<InfoNote title="Device updated" tone="success">{success}</InfoNote>:null}
    {canManageKiosk&&pharmacyId?<ManagerWorkerPins key={pharmacyId} pharmacyId={pharmacyId}/>:null}
    {canManageKiosk?<Section title="Registered kiosk devices" description="Revocation blocks new attendance. Previously signed offline evidence can still upload for review.">
      {!pharmacyId?<PharmacyRequired onOpen={()=>router.push('/owner/dashboard' as any)}/>:devices.length?devices.map((device:any)=><View key={device.id} style={{paddingVertical:14,borderBottomWidth:1,borderBottomColor:palette.border,gap:8}}>
        <DataRow title={device.device_name||'Kiosk terminal'} subtitle={[replaceUnderscore(device.client_kind||''),device.platform||'Unknown platform',device.app_version?`v${device.app_version}`:null].filter(Boolean).join(' · ')} status={device.is_active?'Active':'Revoked'} />
        <MetricGrid items={[
          {label:'Last seen',value:device.last_seen_at?dateLabel(device.last_seen_at):'Never'},
          {label:'Last sync',value:device.last_sync_at?dateLabel(device.last_sync_at):'Never'},
          {label:'Received sequence',value:Number(device.last_contiguous_sequence||0)},
        ]}/>
        {device.is_active?(confirmDeviceId===Number(device.id)?<>
          <InfoNote title="Confirm revocation" tone="warning">This terminal will need pairing again before recording attendance.</InfoNote>
          <ActionButtons>
            <Button mode="contained" buttonColor={palette.danger} loading={busyDeviceId===Number(device.id)} disabled={busyDeviceId!==null} onPress={()=>void revokeDevice(device)}>Confirm revoke</Button>
            <Button mode="outlined" disabled={busyDeviceId!==null} onPress={()=>setConfirmDeviceId(null)}>Cancel</Button>
          </ActionButtons>
        </>:<Button mode="outlined" textColor={palette.danger} disabled={busyDeviceId!==null} onPress={()=>setConfirmDeviceId(Number(device.id))}>Revoke kiosk</Button>):<InfoNote title="Revoked">{device.revoked_at?`Revoked ${dateLabel(device.revoked_at)}. `:''}Pair again to record new attendance.</InfoNote>}
      </View>):<EmptyState title="No registered kiosks" body="No attendance terminal is registered for this pharmacy."/>}
    </Section>:null}
    <Section title="Worker attendance PINs">{rows.length?rows.map((row:any)=><DataRow key={row.id} title={row.name} subtitle={row.has_pin?'Worker PIN is configured':'Worker PIN setup required'} status={row.has_pin?'Ready':'Action needed'} onPress={()=>router.push('/attendance-pin' as any)}/>):<EmptyState title="No PIN pharmacies" body="No pharmacies are currently available for worker PIN management."/>}</Section>
    <InfoNote title="Device lifecycle">A native kiosk needs its dashboard PIN and a server revocation before it disconnects. Unsynced attendance remains on the terminal.</InfoNote>
  </ParityPage>;
}
