import { GuardedDatePickerInput } from '@/components/security/GuardedModal';
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '@/context/AuthContext';
import { getSessionGeneration, watchSessionGeneration } from '@/utils/authSession';
import { ContentState } from '@/components/ui';
import { useWindowDimensions } from 'react-native';
import { ReceiptText } from 'lucide-react-native';
import { ReceiptShareSession } from './receiptShare';
import { Button, Chip, IconButton } from 'react-native-paper';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { nativeFileBytes } from './nativeFileBytes';
import {
  finance,
  financeStatus,
  financeToday,
  type FinanceCustomer,
  type FinanceCustomerInput,
  type FinanceItem,
  type FinanceItemInput,
  type FinanceExpense,
  type FinanceExpenseInput,
  type FinanceInvoice,
} from '@chemisttasker/shared-core';
import FinanceWorkspace from '@/roles/shared/invoices/FinanceWorkspace';
import { ActionButtons, ChoiceChips, DataRow, EmptyState, Field, InfoNote, MetricGrid, ParityPage, Section } from './ParityUI';
import { dateFromIso, isoDate, dateLabel, errorMessage, idempotencyKey, money, replaceUnderscore, toNumber } from './utils';

type FinanceScreen =
  | 'home' | 'customers' | 'customer-new' | 'items' | 'item-new' | 'expenses' | 'expense-new'
  | 'expense-receipt' | 'receipt' | 'bas' | 'received-detail';

const titles: Record<FinanceScreen,string> = {
  home:'Finance',
  customers:'Customers',
  'customer-new':'New customer',
  items:'Reusable items',
  'item-new':'New reusable item',
  expenses:'Expenses',
  'expense-new':'New expense',
  'expense-receipt':'Expense receipt',
  receipt:'Receipt',
  bas:'GST / BAS worksheet',
  'received-detail':'Received invoice',
};

type FinanceListScreen = 'customers' | 'items' | 'expenses';

export function FinanceParityScreen({screen}:{screen:FinanceScreen}) {
  if(screen==='customers'||screen==='items'||screen==='expenses') return <FinanceListRoute screen={screen}/>;
  return <FinanceOtherRoute screen={screen}/>;
}

function FinanceOtherRoute({screen}:{screen:Exclude<FinanceScreen,FinanceListScreen>}) {
  if(screen==='home') return <FinanceWorkspace/>;
  if(screen==='expense-receipt') return <ExpenseReceiptRoute/>;
  if(screen==='receipt') return <ReceiptScreen/>;
  if(screen==='received-detail') return <ReceivedDetailRoute/>;
  const router=useRouter();
  const params=useLocalSearchParams<{id?:string}>();
  const id=toNumber(params.id);
  const [customers,setCustomers]=useState<FinanceCustomer[]>([]);
  const [items,setItems]=useState<FinanceItem[]>([]);
  const [expenses,setExpenses]=useState<FinanceExpense[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');

  const load=useCallback(async()=>{
    setError('');
    try{
      if(screen==='customer-new') setCustomers(await finance.customers());
      if(screen==='item-new') setItems(await finance.items());
      if(screen==='expense-new') setExpenses(await finance.expenses());
    }catch(e){setError(errorMessage(e,'Unable to load finance records.'));}
    finally{setLoading(false);}
  },[screen]);

  useEffect(()=>{void load();},[load]);

  if(screen==='customer-new') return <CustomerEditor customer={customers.find(x=>Number(x.id)===id)} loading={loading} error={error} onSaved={load}/>;
  if(screen==='item-new') return <ItemEditor item={items.find(x=>Number(x.id)===id)} loading={loading} error={error} onSaved={load}/>;
  if(screen==='expense-new') return <ExpenseEditor expense={expenses.find(x=>Number(x.id)===id)} loading={loading} error={error} onSaved={load}/>;
  if(screen==='bas') return <BasScreen/>;

  return <ParityPage title={titles[screen]} subtitle="Finance workspace" loading={loading} error={error}><EmptyState title="No data" body="No records are available for this view."/></ParityPage>;
}

const financeListDetails = {
  customers: { subtitle:'Reusable billing contacts for invoices.', title:'Customers',
    failed:'Customers couldn’t load', denied:'Customers unavailable', retry:'Reload customers',
    createLabel:'Create customer', createPath:'/finance/customers/new' },
  items: { subtitle:'Reusable invoice line items and tax treatment.', title:'Reusable items',
    failed:'Reusable items couldn’t load', denied:'Reusable items unavailable', retry:'Reload items',
    createLabel:'Add item', createPath:'/finance/items/new' },
  expenses: { subtitle:'Business expenses, evidence and GST treatment.', title:'Expenses',
    failed:'Expenses couldn’t load', denied:'Expenses unavailable', retry:'Reload expenses',
    createLabel:'Add expense', createPath:'/finance/expenses/new' },
} as const;

type FinanceListRows =
  | { screen:'customers'; rows:FinanceCustomer[] }
  | { screen:'items'; rows:FinanceItem[] }
  | { screen:'expenses'; rows:FinanceExpense[] };

type FinanceListState = { kind:'loading' | 'failed' | 'denied' } | ({ kind:'ready' } & FinanceListRows);

async function readFinanceList(screen:FinanceListScreen):Promise<FinanceListRows> {
  if(screen==='customers') return {screen,rows:await finance.customers()};
  if(screen==='items') return {screen,rows:await finance.items()};
  return {screen,rows:await finance.expenses()};
}

function FinanceListRoute({screen}:{screen:FinanceListScreen}) {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  if (isLoading || (user && identityGeneration !== generation)) {
    const { title, subtitle } = financeListDetails[screen];
    return <ParityPage title={title} subtitle={subtitle} loading>{null}</ParityPage>;
  }
  if (!user || String(user.role).toUpperCase() === 'EXPLORER') return null;
  return <ScopedFinanceList key={`${user.id}:${generation}:${screen}`} screen={screen} generation={generation}/>;
}

function ScopedFinanceList({screen,generation}:{screen:FinanceListScreen;generation:number}) {
  const router = useRouter();
  const details = financeListDetails[screen];
  const [state,setState] = useState<FinanceListState>({kind:'loading'});
  const [actionError,setActionError] = useState('');
  const [actionBusy,setActionBusy] = useState(false);
  const readInFlight = useRef(false);
  const seedInFlight = useRef(false);
  const attempt = useRef(0);

  const load = useCallback(async () => {
    if (readInFlight.current || generation !== getSessionGeneration()) return;
    readInFlight.current = true;
    const token = ++attempt.current;
    const current = () => token === attempt.current && generation === getSessionGeneration();
    setActionError('');
    setState({kind:'loading'});
    try {
      const next = await readFinanceList(screen);
      if (current()) setState({kind:'ready',...next});
    } catch (error) {
      if (!current()) return;
      const failure = error as { status?:number; response?:{status?:number} } | null;
      const status = failure?.status ?? failure?.response?.status;
      setState({kind:status === 401 || status === 403 ? 'denied' : 'failed'});
    } finally {
      if (current()) readInFlight.current = false;
    }
  }, [screen,generation]);

  useEffect(() => {
    void load();
    return () => { ++attempt.current; readInFlight.current = false; };
  }, [load]);

  const financeHome = () => router.push('/finance');
  const openCreate = () => router.push(details.createPath);
  if (state.kind !== 'ready') return <ParityPage title={details.title} subtitle={details.subtitle} loading={state.kind === 'loading'}>
    {state.kind === 'failed' ? <ContentState kind="error" compact title={details.failed}
      description="Try again to check the records in your account." actionLabel={details.retry} onAction={() => void load()}/> : null}
    {state.kind === 'denied' ? <ContentState kind="forbidden" compact title={details.denied}
      description="This account can’t open these records. If you think this is a mistake, contact the pharmacy’s owner or admin." actionLabel="Open Finance" onAction={financeHome}/> : null}
  </ParityPage>;

  const common = {title:details.title,subtitle:details.subtitle,onRefresh:()=>void load(),
    right:<IconButton icon="plus" accessibilityLabel={`Open form: ${details.createLabel.toLowerCase()}`} onPress={openCreate}/>};

  if (state.screen === 'customers') return <ParityPage {...common}>
    <Section title="Saved customers">{state.rows.length?state.rows.map(c=><DataRow key={c.id} title={c.name||c.legal_name}
      subtitle={`${c.email||'No invoice email'} · ${c.payment_terms_days}-day terms · ABN ${c.abn||'not supplied'}`+
      (c.abn_checked_at && c.abn_result
        ? ` · ABR: ${String(c.abn_result.entity_name||'Entity unknown')} · Status ${String(c.abn_result.abn_status||'Unknown')} · ${c.abn_result.abn_gst_registered===true?'GST registered':'GST not registered'} · Checked ${dateLabel(c.abn_checked_at)} · ABR does not prove ownership`
        : '')}
      status={c.active?'Active':'Inactive'} onPress={()=>router.push(`/finance/customers/new?id=${c.id}` as any)}/>):<EmptyState icon={<ReceiptText />} title="No customers" body="Create a customer before issuing invoices." actionLabel={details.createLabel} onAction={openCreate}/>}</Section>
    <Button mode="text" onPress={financeHome}>CSV exports</Button>
  </ParityPage>;

  if (state.screen === 'items') {
    const seedRecommendedItems = async () => {
      if(seedInFlight.current || generation !== getSessionGeneration())return;
      seedInFlight.current = true;
      setActionBusy(true);setActionError('');
      try{
        await finance.seedItems();
        if(generation === getSessionGeneration())await load();
      } catch(e){
        if(generation === getSessionGeneration())setActionError(errorMessage(e,'Unable to add recommended reusable items.'));
      } finally {
        seedInFlight.current = false;
        if(generation === getSessionGeneration())setActionBusy(false);
      }
    };
    return <ParityPage {...common} error={actionError}>
      <Section title="Saved items">
        {state.rows.length?state.rows.map(i=><DataRow key={i.id} title={i.name} subtitle={`${i.code||'No code'} · ${money(i.unit_price)} / ${i.unit} · ${replaceUnderscore(i.tax_code)}`} status={i.active?'Active':'Inactive'} onPress={()=>router.push(`/finance/items/new?id=${i.id}` as any)}/>):<EmptyState icon={<ReceiptText />} title="No reusable items" body="Add common professional-service or expense items for faster invoicing." actionLabel={details.createLabel} onAction={openCreate}/>}
        <ActionButtons><Button mode="outlined" loading={actionBusy} disabled={actionBusy} onPress={()=>void seedRecommendedItems()}>Add recommended defaults</Button></ActionButtons>
      </Section>
    </ParityPage>;
  }

  return <ParityPage {...common}>
    <MetricGrid items={[{label:'Expenses',value:state.rows.length},{label:'Evidence missing',value:state.rows.filter(e=>!e.evidence_confirmed).length,tone:state.rows.some(e=>!e.evidence_confirmed)?'warning':'neutral'}]}/>
    <Section title="Your expenses">{state.rows.length?state.rows.map(e=><DataRow key={e.id} title={e.supplier||e.description} subtitle={`${e.description} · ${money(e.amount)} · ${e.incurred_on}`} status={e.receipts?.length?`${e.receipts.length} receipt(s)`:'No receipt'} onPress={()=>router.push(`/finance/expenses/new?id=${e.id}` as any)}/>):<EmptyState icon={<ReceiptText />} title="No expenses" body="Record business expenses and attach evidence for your GST worksheet." actionLabel={details.createLabel} onAction={openCreate}/>}</Section>
    <Button mode="text" onPress={financeHome}>CSV exports</Button>
  </ParityPage>;
}

function CustomerEditor({customer,loading,error,onSaved}:{customer?:FinanceCustomer;loading:boolean;error:string;onSaved:()=>Promise<void>}) {
  const router=useRouter();
  const [form,setForm]=useState<FinanceCustomerInput>(()=>customer?{
    name:customer.name,legal_name:customer.legal_name,abn:customer.abn,contact_name:customer.contact_name,email:customer.email,phone:customer.phone,address:customer.address,payment_terms_days:customer.payment_terms_days,notes:customer.notes,active:customer.active,
  }:{name:'',legal_name:'',abn:'',contact_name:'',email:'',phone:'',address:'',payment_terms_days:14,notes:'',active:true});
  const [busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  useEffect(()=>{if(customer)setForm({name:customer.name,legal_name:customer.legal_name,abn:customer.abn,contact_name:customer.contact_name,email:customer.email,phone:customer.phone,address:customer.address,payment_terms_days:customer.payment_terms_days,notes:customer.notes,active:customer.active});},[customer]);
  const save=async()=>{
    setBusy(true);setLocalError('');
    try{
      const saved:any=await finance.saveCustomer(form,customer?.id);
      if(form.abn.trim() && saved?.id) {
        try { await finance.lookupAbn(saved.id); } catch { /* Save remains valid if the external lookup is unavailable. */ }
      }
      await onSaved();router.replace('/finance/customers' as any);
    }catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}
  };
  const lookup=async()=>{
    if(!customer?.id||busy)return;setBusy(true);setLocalError('');
    try{await finance.lookupAbn(customer.id);await onSaved();}catch(e){setLocalError(errorMessage(e,'Unable to verify this ABN.'));}finally{setBusy(false);}
  };
  const patch=(key:keyof FinanceCustomerInput,value:any)=>setForm(v=>({...v,[key]:value}));
  return <ParityPage title={customer?'Edit customer':'New customer'} subtitle="Maintain reusable invoice customer details and ABN verification." loading={loading} error={error||localError}>
    <Field label="Display name" value={form.name} onChangeText={v=>patch('name',v)}/>
    <Field label="Legal entity name" value={form.legal_name} onChangeText={v=>patch('legal_name',v)}/>
    <Field label="ABN" value={form.abn} keyboardType="numeric" onChangeText={v=>patch('abn',v)}/>
    {customer?.abn_checked_at && customer.abn_result && form.abn===customer.abn
      ? <InfoNote title="ABR lookup evidence">
          {String(customer.abn_result.entity_name||'Entity name unavailable')} · {String(customer.abn_result.entity_type||'Entity type unavailable')} · ABN status: {String(customer.abn_result.abn_status||'Unknown')} ·
          {customer.abn_result.abn_gst_registered===true?' GST registered':' GST not registered'} · Checked {dateLabel(customer.abn_checked_at)}.
          This public registry result does not establish ownership of the ABN or confirm the customer identity.
        </InfoNote>
      : null}
    <Field label="Accounts contact" value={form.contact_name} onChangeText={v=>patch('contact_name',v)}/>
    <Field label="Invoice email" value={form.email} keyboardType="email-address" onChangeText={v=>patch('email',v)}/>
    <Field label="Phone" value={form.phone} keyboardType="phone-pad" onChangeText={v=>patch('phone',v)}/>
    <Field label="Billing address" value={form.address} multiline onChangeText={v=>patch('address',v)}/>
    <Field label="Payment terms (days)" value={String(form.payment_terms_days)} keyboardType="numeric" onChangeText={v=>patch('payment_terms_days',toNumber(v,14))}/>
    <ChoiceChips value={form.active?'ACTIVE':'INACTIVE'} onChange={v=>patch('active',v==='ACTIVE')} options={[{value:'ACTIVE',label:'Active'},{value:'INACTIVE',label:'Inactive'}]}/>
    <Field label="Notes" value={form.notes} multiline onChangeText={v=>patch('notes',v)}/>
    <ActionButtons>
      <Button mode="contained" loading={busy} disabled={!form.name.trim()||busy} onPress={()=>void save()}>{customer?'Save changes':'Save customer'}</Button>
      {customer?.id&&form.abn.trim()?<Button mode="outlined" disabled={busy} onPress={()=>void lookup()}>Verify ABN</Button>:null}
    </ActionButtons>
  </ParityPage>;
}

function ItemEditor({item,loading,error,onSaved}:{item?:FinanceItem;loading:boolean;error:string;onSaved:()=>Promise<void>}) {
  const router=useRouter();
  const [form,setForm]=useState<FinanceItemInput>(()=>item?{code:item.code,name:item.name,category:item.category,unit:item.unit,unit_price:item.unit_price,tax_code:item.tax_code,super_eligible:item.super_eligible,active:item.active}:{code:'',name:'',category:'ProfessionalServices',unit:'Hours',unit_price:'0.00',tax_code:'OUT_OF_SCOPE',super_eligible:false,active:true});
  const [busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  useEffect(()=>{if(item)setForm({code:item.code,name:item.name,category:item.category,unit:item.unit,unit_price:item.unit_price,tax_code:item.tax_code,super_eligible:item.super_eligible,active:item.active});},[item]);
  const isSuperannuation=form.category==='Superannuation';
  const save=async()=>{setBusy(true);setLocalError('');try{await finance.saveItem(form,item?.id);await onSaved();router.replace('/finance/items' as any);}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  return <ParityPage title={item?'Edit reusable item':'New reusable item'} subtitle="Maintain an invoice line template and its tax/super treatment." loading={loading} error={error||localError}>
    <Field label="Code" value={form.code} onChangeText={v=>setForm(x=>({...x,code:v}))}/>
    <Field label="Name" value={form.name} onChangeText={v=>setForm(x=>({...x,name:v}))}/>
    <ChoiceChips value={form.category} onChange={v=>setForm(x=>({...x,category:v as any,...(v==='Superannuation'?{tax_code:'OUT_OF_SCOPE',super_eligible:false,unit:'Lump Sum'}:{})}))} options={[{value:'ProfessionalServices',label:'Professional services'},{value:'Superannuation',label:'Super'},{value:'Transportation',label:'Transport'},{value:'Accommodation',label:'Accommodation'},{value:'Miscellaneous',label:'Misc'}]}/>
    {isSuperannuation?<InfoNote title="Superannuation item">Super requests are always out of scope for GST, use a lump-sum unit, and cannot themselves attract super.</InfoNote>:null}
    <Field label="Unit" value={form.unit} disabled={isSuperannuation} onChangeText={v=>setForm(x=>({...x,unit:v}))}/>
    <Field label="Unit price (AUD)" value={String(form.unit_price)} keyboardType="decimal-pad" onChangeText={v=>setForm(x=>({...x,unit_price:v}))}/>
    <ChoiceChips disabled={isSuperannuation} value={form.tax_code} onChange={v=>setForm(x=>({...x,tax_code:v as any}))} options={[{value:'GST',label:'GST'},{value:'GST_FREE',label:'GST free'},{value:'INPUT_TAXED',label:'Input taxed'},{value:'OUT_OF_SCOPE',label:'Out of scope'}]}/>
    <ChoiceChips disabled={isSuperannuation} value={form.super_eligible?'YES':'NO'} onChange={v=>setForm(x=>({...x,super_eligible:v==='YES'}))} options={[{value:'YES',label:'Super eligible'},{value:'NO',label:'Not super eligible'}]}/>
    <ChoiceChips value={form.active?'ACTIVE':'INACTIVE'} onChange={v=>setForm(x=>({...x,active:v==='ACTIVE'}))} options={[{value:'ACTIVE',label:'Active'},{value:'INACTIVE',label:'Inactive'}]}/>
    <Button mode="contained" loading={busy} disabled={!form.name.trim()||busy} onPress={()=>void save()}>{item?'Save changes':'Save item'}</Button>
  </ParityPage>;
}

function ExpenseEditor({expense,loading,error,onSaved}:{expense?:FinanceExpense;loading:boolean;error:string;onSaved:()=>Promise<void>}) {
  const router=useRouter();
  const [form,setForm]=useState<FinanceExpenseInput>(()=>expense?{
    request_key:expense.request_key,version:expense.version,supplier:expense.supplier,description:expense.description,category:expense.category,incurred_on:expense.incurred_on,paid_on:expense.paid_on,amount:expense.amount,gst_amount:expense.gst_amount,tax_code:expense.tax_code,business_use_percent:expense.business_use_percent,gst_registered:expense.gst_registered,evidence_confirmed:expense.evidence_confirmed,reimbursable:expense.reimbursable,reference:expense.reference,notes:expense.notes,
  }:{request_key:idempotencyKey('expense'),version:1,supplier:'',description:'',category:'Other',incurred_on:financeToday(),paid_on:null,amount:'',gst_amount:'0.00',tax_code:'OUT_OF_SCOPE',business_use_percent:'100.00',gst_registered:false,evidence_confirmed:false,reimbursable:false,reference:'',notes:''});
  const [busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  useEffect(()=>{if(expense)setForm({request_key:expense.request_key,version:expense.version,supplier:expense.supplier,description:expense.description,category:expense.category,incurred_on:expense.incurred_on,paid_on:expense.paid_on,amount:expense.amount,gst_amount:expense.gst_amount,tax_code:expense.tax_code,business_use_percent:expense.business_use_percent,gst_registered:expense.gst_registered,evidence_confirmed:expense.evidence_confirmed,reimbursable:expense.reimbursable,reference:expense.reference,notes:expense.notes});},[expense]);
  const save=async()=>{setBusy(true);setLocalError('');try{const saved=await finance.saveExpense(form,expense?.id);await onSaved();router.replace(`/finance/expenses/${saved.id}/receipt` as any);}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  return <ParityPage title={expense?'Edit expense':'New expense'} subtitle="Record business expense, GST treatment and supporting evidence." loading={loading} error={error||localError}>
    <Field label="Supplier" value={form.supplier} onChangeText={v=>setForm(x=>({...x,supplier:v}))}/>
    <Field label="Description" value={form.description} multiline onChangeText={v=>setForm(x=>({...x,description:v}))}/>
    <Field label="Category" value={form.category} onChangeText={v=>setForm(x=>({...x,category:v}))}/>
    <GuardedDatePickerInput locale="en-AU" label="Incurred date" value={dateFromIso(form.incurred_on)} onChange={date=>date && setForm(x=>({...x,incurred_on:isoDate(date)}))} inputMode="start"/>
    <GuardedDatePickerInput locale="en-AU" label="Paid date (optional)" value={dateFromIso(form.paid_on || undefined)} onChange={date=>setForm(x=>({...x,paid_on:date ? isoDate(date) : null}))} inputMode="start"/>
    <Field label="Amount (AUD)" value={String(form.amount)} keyboardType="decimal-pad" onChangeText={v=>setForm(x=>({...x,amount:v}))}/>
    <Field label="GST amount (AUD)" value={String(form.gst_amount)} keyboardType="decimal-pad" onChangeText={v=>setForm(x=>({...x,gst_amount:v}))}/>
    <ChoiceChips value={form.tax_code} onChange={v=>setForm(x=>({...x,tax_code:v as any}))} options={[{value:'GST',label:'GST'},{value:'GST_FREE',label:'GST free'},{value:'INPUT_TAXED',label:'Input taxed'},{value:'OUT_OF_SCOPE',label:'Out of scope'}]}/>
    <Field label="Business use %" value={String(form.business_use_percent)} keyboardType="decimal-pad" onChangeText={v=>setForm(x=>({...x,business_use_percent:v}))}/>
    <ChoiceChips value={form.gst_registered?'YES':'NO'} onChange={v=>setForm(x=>({...x,gst_registered:v==='YES'}))} options={[{value:'YES',label:'GST registered'},{value:'NO',label:'Not GST registered'}]}/>
    <ChoiceChips value={form.evidence_confirmed?'YES':'NO'} onChange={v=>setForm(x=>({...x,evidence_confirmed:v==='YES'}))} options={[{value:'YES',label:'Evidence confirmed'},{value:'NO',label:'Evidence pending'}]}/>
    <ChoiceChips value={form.reimbursable?'YES':'NO'} onChange={v=>setForm(x=>({...x,reimbursable:v==='YES'}))} options={[{value:'YES',label:'Reimbursable'},{value:'NO',label:'Not reimbursable'}]}/>
    <Field label="Reference" value={form.reference} onChangeText={v=>setForm(x=>({...x,reference:v}))}/>
    <Field label="Notes" value={form.notes} multiline onChangeText={v=>setForm(x=>({...x,notes:v}))}/>
    <Button mode="contained" loading={busy} disabled={!form.supplier.trim()||!String(form.amount).trim()||busy} onPress={()=>void save()}>{expense?'Save & manage receipt':'Save & add receipt'}</Button>
  </ParityPage>;
}

const expenseReceiptTitle = 'Expense receipt';
const expenseReceiptSubtitle = 'Capture or attach evidence to this expense.';

type ExpenseReceiptState =
  | { kind: 'loading' | 'failed' | 'unavailable' | 'denied' }
  | { kind: 'ready'; expense: FinanceExpense };

function ExpenseReceiptRoute() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const { id: rawId } = useLocalSearchParams<{ id?: string }>();
  const id = Number(rawId);
  if (isLoading || (user && identityGeneration !== generation)) {
    return <ParityPage title={expenseReceiptTitle} subtitle={expenseReceiptSubtitle} loading>{null}</ParityPage>;
  }
  if (!user || String(user.role).toUpperCase() === 'EXPLORER') return null;
  return <ScopedExpenseReceipt key={`${user.id}:${generation}:${id}`} id={id} generation={generation} />;
}

function ScopedExpenseReceipt({ id, generation }: { id: number; generation: number }) {
  const router = useRouter();
  const validId = Number.isSafeInteger(id) && id > 0;
  const pending = useRef(false);
  const attempt = useRef(0);
  const [state, setState] = useState<ExpenseReceiptState>({ kind: validId ? 'loading' : 'unavailable' });

  const load = useCallback(async () => {
    if (!validId || pending.current || generation !== getSessionGeneration()) return;
    pending.current = true;
    const token = ++attempt.current;
    const isCurrent = () => token === attempt.current && generation === getSessionGeneration();
    setState(previous => previous.kind === 'ready' ? previous : { kind: 'loading' });
    try {
      const expenses = await finance.expenses();
      if (!isCurrent()) return;
      const expense = expenses.find(item => Number(item.id) === id);
      setState(expense ? { kind: 'ready', expense } : { kind: 'unavailable' });
    } catch (error) {
      if (!isCurrent()) return;
      const failure = error as { status?: number; response?: { status?: number } } | null;
      const status = failure?.status ?? failure?.response?.status;
      setState({ kind: status === 401 || status === 403 ? 'denied' : 'failed' });
    } finally {
      if (isCurrent()) pending.current = false;
    }
  }, [generation, id, validId]);

  useEffect(() => {
    void load();
    return () => { ++attempt.current; pending.current = false; };
  }, [load]);

  if (state.kind === 'ready') return <ExpenseReceipt expense={state.expense} onReload={load} />;
  return (
    <ParityPage title={expenseReceiptTitle} subtitle={expenseReceiptSubtitle} loading={state.kind === 'loading'}>
      {state.kind === 'failed' ? <ContentState kind="error" compact
        title="This expense couldn’t load"
        description="Try loading this expense again."
        actionLabel="Reload expense" onAction={() => void load()} /> : null}
      {state.kind === 'unavailable' ? <ContentState kind="empty" compact
        title="Expense unavailable"
        description="Open Expenses to find the records available to this account."
        actionLabel="Open Expenses" onAction={() => router.replace('/finance/expenses' as any)} /> : null}
      {state.kind === 'denied' ? <ContentState kind="forbidden" compact
        title="Expense access unavailable"
        description="This account cannot open this expense. If you think this is a mistake, contact the pharmacy’s owner or admin."
        actionLabel="Open Finance" onAction={() => router.replace('/finance' as any)} /> : null}
    </ParityPage>
  );
}

function ExpenseReceipt({expense,onReload}:{expense:FinanceExpense;onReload:()=>Promise<void>}) {
  const router=useRouter();
  const [busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  const { width, fontScale } = useWindowDimensions();
  const reflow = width < 360 || fontScale > 1.2;
  const uploadInFlight=useRef(false);
  const upload=async()=>{
    if(!expense || uploadInFlight.current)return;uploadInFlight.current=true;setBusy(true);setLocalError('');
    const generation=getSessionGeneration();let assetUri:string|undefined;
    try{
      const permission=await ImagePicker.requestCameraPermissionsAsync();
      const result=permission.granted?await ImagePicker.launchCameraAsync({mediaTypes:['images'],quality:0.85}):await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:0.85});
      if(result.canceled)return;
      const asset=result.assets[0];assetUri=asset.uri;const blob=await (await fetch(asset.uri)).blob();
      if(generation!==getSessionGeneration())return;
      await finance.uploadReceipt(expense.id,blob,asset.fileName||`receipt-${Date.now()}.jpg`);
      if(generation!==getSessionGeneration())return;
      await onReload();
    }catch(e){if(generation===getSessionGeneration())setLocalError(errorMessage(e,'Unable to upload receipt.'));}finally{if(assetUri?.startsWith('file://')){try{new File(assetUri).delete();}catch{}}uploadInFlight.current=false;if(generation===getSessionGeneration())setBusy(false);}
  };
  const attachFile=async()=>{
    if(!expense || uploadInFlight.current)return;uploadInFlight.current=true;setBusy(true);setLocalError('');
    const generation=getSessionGeneration();let assetUri:string|undefined;
    try{
      const result=await DocumentPicker.getDocumentAsync({type:['application/pdf','image/png','image/jpeg'],copyToCacheDirectory:true});
      if(result.canceled)return;
      const asset=result.assets[0];assetUri=asset.uri;const blob=await (await fetch(asset.uri)).blob();
      if(generation!==getSessionGeneration())return;
      await finance.uploadReceipt(expense.id,blob,asset.name);
      if(generation!==getSessionGeneration())return;
      await onReload();
    }catch(e){if(generation===getSessionGeneration())setLocalError(errorMessage(e,'Unable to upload receipt.'));}finally{if(assetUri?.startsWith('file://')){try{new File(assetUri).delete();}catch{}}uploadInFlight.current=false;if(generation===getSessionGeneration())setBusy(false);}
  };
  return <ParityPage title={expenseReceiptTitle} subtitle={expenseReceiptSubtitle} error={localError}>
    <>
      <DataRow title={expense.supplier} subtitle={`${expense.description} · ${money(expense.amount)}`} status={expense.evidence_confirmed?'Evidence confirmed':'Evidence pending'} wrapText={reflow} statusBelow={reflow}/>
      <Button mode="contained" icon="camera" loading={busy} disabled={busy} onPress={()=>void upload()}>Capture / add receipt</Button>
      <Button mode="outlined" contentStyle={{minHeight:44}} disabled={busy} onPress={()=>void attachFile()}>Attach PDF or image</Button>
      <Section title="Receipts">{expense.receipts?.length?expense.receipts.map(r=><DataRow key={r.id} title={r.filename} subtitle={`${Math.ceil(r.size/1024)} KB · ${dateLabel(r.created_at)}`} wrapText={reflow} onPress={()=>router.push(`/finance/receipts/${r.id}` as any)}/>):<EmptyState icon={<ReceiptText />} title="No receipts" body="Add at least one receipt when evidence is required."/>}</Section>
    </>
  </ParityPage>;
}

const receiptSubtitle = 'Download or share the stored finance evidence.';
type ReceiptMetadata =
  | { kind: 'loading' | 'failed' | 'unlisted' | 'denied' }
  | { kind: 'ready'; receipt: FinanceExpense['receipts'][number] };

function ReceiptScreen() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const { id: rawId } = useLocalSearchParams<{ id?: string }>();
  const receiptId = typeof rawId === 'string' && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : NaN;
  const router = useRouter();
  if (isLoading || (user && identityGeneration !== generation)) {
    return <ParityPage title="Receipt" subtitle={receiptSubtitle} loading>{null}</ParityPage>;
  }
  if (!user || String(user.role).toUpperCase() === 'EXPLORER') return null;
  if (!Number.isSafeInteger(receiptId)) {
    return <ParityPage title="Receipt" subtitle={receiptSubtitle}>
      <ContentState kind="empty" compact title="This receipt link isn’t valid"
        description="Open Expenses to find available receipt links."
        actionLabel="Open Expenses" onAction={() => router.replace('/finance/expenses' as any)} />
    </ParityPage>;
  }
  const scope = `${user.id}:${generation}:${receiptId}`;
  const accountScope = String(user.id ?? user.email ?? user.username ?? 'anonymous');
  return <ScopedReceiptMetadata key={scope} receiptId={receiptId} generation={generation} accountScope={accountScope} />;
}

function ScopedReceiptMetadata({ receiptId, generation, accountScope }: { receiptId: number; generation: number; accountScope: string }) {
  const router = useRouter();
  const [state, setState] = useState<ReceiptMetadata>({ kind: 'loading' });
  const pending = useRef(false);
  const attempt = useRef(0);
  const load = useCallback(async () => {
    if (pending.current || getSessionGeneration() !== generation) return;
    pending.current = true;
    const token = ++attempt.current;
    const current = () => attempt.current === token && getSessionGeneration() === generation;
    setState({ kind: 'loading' });
    try {
      // Expense metadata does not include archived receipts. It is not the download authority.
      const expenses = await finance.expenses();
      if (!current()) return;
      if (expenses.some(expense => !Array.isArray(expense?.receipts))) {
        setState({ kind: 'failed' });
        return;
      }
      const receipt = expenses.flatMap(expense => expense.receipts).find(row => row?.id === receiptId);
      setState(!receipt ? { kind: 'unlisted' }
        : typeof receipt.filename === 'string' && receipt.filename.trim() ? { kind: 'ready', receipt } : { kind: 'failed' });
    } catch (error) {
      if (!current()) return;
      const failure = error as { status?: number; response?: { status?: number } } | null;
      const status = failure?.status ?? failure?.response?.status;
      setState({ kind: status === 401 || status === 403 ? 'denied' : 'failed' });
    } finally {
      if (current()) pending.current = false;
    }
  }, [generation, receiptId]);
  useEffect(() => {
    void load();
    return () => { ++attempt.current; pending.current = false; };
  }, [load]);
  const openExpenses = () => router.replace('/finance/expenses' as any);
  const metadata = state.kind === 'ready' ? <Section title="Attached file">
    <DataRow title={state.receipt.filename} wrapText />
  </Section> : state.kind === 'failed' ? <ContentState kind="error" compact
    title="Couldn’t check this receipt" description="Reload the receipt details, or try opening the receipt directly."
    actionLabel="Reload receipt details" onAction={() => void load()} />
    : state.kind === 'unlisted' || state.kind === 'denied' ? <ContentState kind="empty" compact
      title={state.kind === 'unlisted' ? 'Receipt details aren’t listed' : 'Receipt details unavailable'}
      description="Open Expenses to see the records available to this account."
      actionLabel="Open Expenses" onAction={openExpenses} /> : null;
  return <ReceiptScreenInner accountScope={accountScope} receiptId={receiptId} loading={state.kind === 'loading'} error="" metadata={metadata} />;
}

export function ReceiptScreenInner({ accountScope, receiptId, loading, error, metadata }: {
  accountScope: string; receiptId: number; loading: boolean; error: string; metadata?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const sessionRef = useRef<ReceiptShareSession | null>(null);
  if (!sessionRef.current) sessionRef.current = new ReceiptShareSession();

  useEffect(() => {
    return () => {
      sessionRef.current?.invalidate();
    };
  }, []);

  const open = async () => {
    if (sessionRef.current?.isBusy) return;
    setBusy(true);
    setLocalError('');
    const res = await sessionRef.current!.openReceipt(accountScope, receiptId);
    if (!sessionRef.current || !sessionRef.current.isBusy) {
      setBusy(false);
    }
    if (!res.ok && res.error && res.error !== 'Operation already in progress') {
      setLocalError(res.error);
    }
  };

  return (
    <ParityPage
      title="Receipt"
      subtitle={receiptSubtitle}
      loading={loading}
      error={error || localError}
    >
      {metadata}
      <InfoNote title="Receipt evidence">
        Receipt files remain protected by the authenticated finance API.
      </InfoNote>
      <Button
        mode="contained"
        icon="share-variant"
        loading={busy}
        disabled={busy || loading}
        onPress={() => void open()}
      >
        Open / share receipt
      </Button>
    </ParityPage>
  );
}

function BasScreen() {
  const router=useRouter();
  const [start,setStart]=useState(`${financeToday().slice(0,4)}-01-01`),[end,setEnd]=useState(financeToday()),[basis,setBasis]=useState<'cash'|'accrual'>('cash'),[worksheet,setWorksheet]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const worksheetGen=useRef(0);
  useEffect(()=>()=>{worksheetGen.current+=1;},[]);
  const invalidate=()=>{worksheetGen.current+=1;setWorksheet(null);};
  const calculate=async()=>{const request=++worksheetGen.current;setBusy(true);setError('');try{const result=await finance.worksheet(start,end,basis);if(request===worksheetGen.current)setWorksheet(result);}catch(e){if(request===worksheetGen.current)setError(errorMessage(e));}finally{setBusy(false);}};
  return <ParityPage title="GST / BAS worksheet" subtitle="Estimate GST fields from supported ChemistTasker finance records." error={error}>
    <InfoNote title="Estimate only" tone="warning">DRAFT: Not a complete BAS. This worksheet is not a lodged BAS and may exclude legacy invoices or unsupported adjustments.</InfoNote>
    <GuardedDatePickerInput locale="en-AU" label="Start" value={dateFromIso(start)} onChange={date=>{if(date){setStart(isoDate(date));invalidate();}}} inputMode="start"/><GuardedDatePickerInput locale="en-AU" label="End" value={dateFromIso(end)} onChange={date=>{if(date){setEnd(isoDate(date));invalidate();}}} inputMode="start"/><ChoiceChips value={basis} onChange={v=>{setBasis(v as any);invalidate();}} options={[{value:'cash',label:'Cash'},{value:'accrual',label:'Accrual'}]}/><Button mode="contained" loading={busy} onPress={()=>void calculate()}>Calculate worksheet</Button>
    {worksheet?<><MetricGrid items={[{label:'G1',value:money(worksheet.G1)},{label:'1A',value:money(worksheet['1A'])},{label:'1B',value:money(worksheet['1B'])},{label:'Estimated GST net',value:money(worksheet.estimated_gst_net),tone:'primary'}]}/>
      <InfoNote title="Excluded legacy invoices">{String(worksheet.excluded_legacy_invoice_count||0)} legacy invoice(s) excluded. Review the warnings and evidence before any BAS lodgement.</InfoNote></>:null}
    {worksheet?.warnings?.length?<Section title="Warnings">{worksheet.warnings.map((w:string,i:number)=><DataRow key={i} title={w} status="Review"/>)}</Section>:null}
    <Button mode="text" onPress={()=>router.push('/finance' as any)}>CSV exports</Button>
  </ParityPage>;
}

const receivedDetailSubtitle = 'Review the current immutable invoice revision.';
type ReceivedDetailRead =
  | { kind: 'loading' | 'failed' | 'unavailable' }
  | { kind: 'ready'; invoice: FinanceInvoice };

function ReceivedDetailRoute() {
  const { user, isLoading, identityGeneration } = useAuth();
  const generation = useSyncExternalStore(watchSessionGeneration, getSessionGeneration, getSessionGeneration);
  const { id: rawId } = useLocalSearchParams<{ id?: string }>();
  const id = typeof rawId === 'string' && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : NaN;
  if (isLoading || (user && identityGeneration !== generation)) {
    return <ParityPage title="Received invoice" subtitle={receivedDetailSubtitle} loading>{null}</ParityPage>;
  }
  if (!user || String(user.role).toUpperCase() === 'EXPLORER') return null;
  return <ScopedReceivedDetail key={`${user.id}:${generation}:${id}`} id={id} generation={generation} />;
}

function ScopedReceivedDetail({ id, generation }: { id: number; generation: number }) {
  const router = useRouter();
  const validId = Number.isSafeInteger(id);
  const pending = useRef(false);
  const attempt = useRef(0);
  const [state, setState] = useState<ReceivedDetailRead>({ kind: validId ? 'loading' : 'unavailable' });

  const load = useCallback(async () => {
    if (!validId || pending.current || generation !== getSessionGeneration()) return;
    pending.current = true;
    const token = ++attempt.current;
    const current = () => token === attempt.current && generation === getSessionGeneration();
    setState(previous => previous.kind === 'ready' ? previous : { kind: 'loading' });
    try {
      // Use the existing received-record read and never fall back to issued or bulk records.
      const invoice = await finance.receivedInvoice(id);
      if (!current()) return;
      const amountPresent = (value: unknown) => (typeof value === 'number'
        || (typeof value === 'string' && value.trim().length > 0)) && Number.isFinite(Number(value));
      if (invoice?.id !== id || typeof invoice.number !== 'string' || !invoice.number
        || !Number.isSafeInteger(invoice.version) || invoice.version < 1 || !invoice.payload
        || !amountPresent(invoice.calculation?.payable) || !amountPresent(invoice.balance)) {
        setState({ kind: 'failed' });
        return;
      }
      setState({ kind: 'ready', invoice });
    } catch (error) {
      if (!current()) return;
      const failure = error as { status?: number; response?: { status?: number } } | null;
      const status = failure?.status ?? failure?.response?.status;
      setState({ kind: status === 401 || status === 403 || status === 404 || status === 410 ? 'unavailable' : 'failed' });
    } finally {
      if (current()) pending.current = false;
    }
  }, [generation, id, validId]);

  useEffect(() => {
    void load();
    return () => { ++attempt.current; pending.current = false; };
  }, [load]);

  if (state.kind === 'ready') return <ReceivedDetail invoice={state.invoice} onReload={load} />;
  return <ParityPage title="Received invoice" subtitle={receivedDetailSubtitle} loading={state.kind === 'loading'}>
    {state.kind === 'failed' ? <ContentState kind="error" compact
      title="Couldn’t load this invoice" description="Try loading this received invoice again."
      actionLabel="Reload invoice" onAction={() => void load()} /> : null}
    {state.kind === 'unavailable' ? <ContentState kind="empty" compact
      title="Invoice unavailable" description="Open Received invoices to find the invoices available to this account."
      actionLabel="Open received invoices" onAction={() => router.replace('/finance/received' as any)} /> : null}
  </ParityPage>;
}

function ReceivedDetail({invoice,onReload}:{invoice:FinanceInvoice;onReload:()=>Promise<void>}) {
  const [note,setNote]=useState(''),[fundConfirmed,setFundConfirmed]=useState(false),[busy,setBusy]=useState(false),[localError,setLocalError]=useState('');
  useEffect(()=>setFundConfirmed(false),[invoice?.id,invoice?.version]);
  const act=async(kind:'approve'|'revise'|'paid')=>{if(!invoice)return;setBusy(true);setLocalError('');try{if(kind==='approve')await finance.approveForPayment(invoice.id,invoice.version,note);if(kind==='revise'){if(!note.trim())throw new Error('Add a revision note first.');await finance.requestRevision(invoice.id,invoice.version,note);}if(kind==='paid'){if(invoice.kind==='super_request'&&!fundConfirmed)throw new Error('Confirm the payment went to the super fund.');await finance.markReceivedPaid(invoice.id,invoice.version,note,invoice.kind==='super_request'?fundConfirmed:undefined);}await onReload();}catch(e){setLocalError(errorMessage(e));}finally{setBusy(false);}};
  return <ParityPage title="Received invoice" subtitle={receivedDetailSubtitle} error={localError}>
      <MetricGrid reflowText minItemWidth={145} items={[{label:'Invoice',value:invoice.number},{label:'Revision',value:invoice.version},{label:'Payable',value:money(invoice.calculation.payable)},{label:'Balance',value:money(invoice.balance)}]}/>
      <DataRow title={invoice.payload.issuer_name} subtitle={invoice.payload.reference||'No reference'} status={financeStatus(invoice)}/>
      {invoice.last_review_note?<InfoNote title="Latest review note">{invoice.last_review_note}</InfoNote>:null}
      <Field label="Review note" value={note} multiline onChangeText={setNote}/>
      {invoice.kind==='super_request'?<Chip selected={fundConfirmed} disabled={busy} onPress={()=>setFundConfirmed(!fundConfirmed)}>Payment went to super fund</Chip>:null}
      <ActionButtons><Button mode="contained" loading={busy} onPress={()=>void act('approve')}>Approve for payment</Button><Button mode="outlined" disabled={busy||!note.trim()} onPress={()=>void act('revise')}>Request revision</Button><Button disabled={busy||(invoice.kind==='super_request'&&!fundConfirmed)} onPress={()=>void act('paid')}>Mark paid</Button></ActionButtons>
  </ParityPage>;
}
