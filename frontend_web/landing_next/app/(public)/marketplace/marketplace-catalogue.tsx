'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowRight, MapPin, PackageOpen, RefreshCw, Search, SlidersHorizontal, TriangleAlert} from 'lucide-react';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {chemistTaskerApi} from '@/lib/chemisttasker-api';
import {marketplaceImageUrl} from '@/lib/marketplace-image-url';
import {getSessionGeneration,watchSession} from '@/shared/browser-session';

type ListingImage={url?:string;derivative_url?:string;alt?:string};
type PublicListing={id:string|number;slug?:string;title:string;summary?:string;category?:string|{slug?:string;name?:string};condition?:string;mode?:'SELL'|'SWAP'|'FREE'|string;item_amount?:number|string|null;currency?:string;seller_role_label?:string;coarse_location?:string;permitted_buyer_labels?:string[];delivery_options?:string[];image_url?:string;images?:ListingImage[]};
type ListingsResponse=PublicListing[]|{results?:PublicListing[];count?:number;next?:string|null};
const categoryOptions=[['','All categories'],['books-study','Books & study'],['workwear','Workwear'],['pharmacy-fixtures','Pharmacy fixtures'],['office-tools','Office & tools'],['pharmacy-stock','Ordinary pharmacy stock']];
const modeOptions=[['','All'],['SELL','Sell'],['SWAP','Swap'],['FREE','Free']];
function listingImage(listing:PublicListing){return marketplaceImageUrl(listing.image_url||listing.images?.[0]?.derivative_url||listing.images?.[0]?.url);}
function ListingPhoto({src,alt}:{src:string|undefined;alt:string}){const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[src]);return src&&!failed?<img src={src} alt={alt} onError={()=>setFailed(true)}/>:<span><PackageOpen size={34}/>{failed?'Photo unavailable':'No photo available'}</span>;}
function categoryName(listing:PublicListing){return typeof listing.category==='string'?listing.category:listing.category?.name||'Approved goods';}
function modeLabel(listing:PublicListing){return listing.mode==='FREE'?'Free':listing.mode==='SWAP'?'Swap':'Sell';}
function amountLabel(listing:PublicListing){if(listing.mode==='FREE')return 'Free';if(listing.mode==='SWAP')return 'Swap';if(listing.item_amount===null||listing.item_amount===undefined||listing.item_amount==='')return 'Price on listing';const amount=Number(listing.item_amount);return Number.isFinite(amount)?new Intl.NumberFormat('en-AU',{style:'currency',currency:listing.currency||'AUD',maximumFractionDigits:amount%1?2:0}).format(amount):String(listing.item_amount);}
function syncCategorySearchParam(url:URL,value:string){if(value)url.searchParams.set('category',value);else url.searchParams.delete('category');}
type ListingFilters={search?:string;category?:string;mode?:string};
type CatalogueScope={controller:AbortController;generation:number;filters:ListingFilters;next:number|null;loadingMore:boolean};
const firstPaging={next:null as number|null,status:'idle' as 'idle'|'loading'|'error',appended:false};
function nextListingPage(next:unknown,page:number,filters:ListingFilters) {
 if(typeof next!=='string'||!next)return null;
 try {
  // Use only the DRF page number, never its backend URL.
  const url=new URL(next,'https://catalogue.invalid/api/v1/marketplace/listings/');
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.hash||
     !['/api/v1/marketplace/listings/','/api/platform/marketplace/listings/'].includes(url.pathname))return null;
  const expected=new URLSearchParams({page:String(page+1)});
  for(const [key,value] of Object.entries(filters)){if(value)expected.set(key,value);}
  url.searchParams.sort();expected.sort();
  return url.searchParams.toString()===expected.toString()?page+1:null;
 } catch {return null;}
}
function pageRows(data:ListingsResponse){return Array.isArray(data)?data:Array.isArray(data.results)?data.results:[];}

export default function MarketplaceCatalogue({initialCategory='' }:{initialCategory?:string}){
 const router=useRouter();
 const [query,setQuery]=useState('');const [category,setCategory]=useState(initialCategory);const [mode,setMode]=useState('');
 const [listings,setListings]=useState<PublicListing[]>([]);const [count,setCount]=useState(0);
 const [state,setState]=useState<'loading'|'ready'|'error'|'denied'>('loading');const [reloadKey,setReloadKey]=useState(0);
 const [paging,setPaging]=useState(firstPaging);
 const scopeRef=useRef<CatalogueScope|null>(null);
 const renderedCategory=useRef(category);
 renderedCategory.current=category;
 const invalidateScope=useCallback(()=>{
  scopeRef.current?.controller.abort();scopeRef.current=null;
  setPaging(firstPaging);setListings([]);setCount(0);setState('loading');
 },[]);
 const isCurrent=useCallback((scope:CatalogueScope)=>scopeRef.current===scope&&!scope.controller.signal.aborted&&scope.generation===getSessionGeneration(),[]);
 useEffect(()=>{
  if(renderedCategory.current===initialCategory)return;
  invalidateScope();
  setCategory(initialCategory);
 },[initialCategory,invalidateScope]);
 useEffect(()=>watchSession(()=>{invalidateScope();setReloadKey(value=>value+1);}),[invalidateScope]);
 useEffect(()=>{
  invalidateScope();
  const scope:CatalogueScope={controller:new AbortController(),generation:getSessionGeneration(),filters:{search:query.trim()||undefined,category:category||undefined,mode:mode||undefined},next:null,loadingMore:false};
  scopeRef.current=scope;
  const timer=window.setTimeout(async()=>{
   if(!isCurrent(scope))return;
   try {
    const data=await chemistTaskerApi.marketplace.listListings(scope.filters) as ListingsResponse;
    if(!isCurrent(scope))return;
    if(!Array.isArray(data)&&!Array.isArray(data.results))throw new Error('Invalid listings page');
    const rows=pageRows(data);
    scope.next=Array.isArray(data)?null:nextListingPage(data.next,1,scope.filters);
    setPaging({...firstPaging,next:scope.next});
    setListings(rows);setCount(Array.isArray(data)?rows.length:data.count??rows.length);setState('ready');
   } catch(error){
    const failure=error as {name?:string;status?:number}|null;
    if(isCurrent(scope)&&failure?.name!=='AbortError')setState(failure?.status===403?'denied':'error');
   }
  },query?250:0);
  return()=>{window.clearTimeout(timer);scope.controller.abort();if(scopeRef.current===scope)scopeRef.current=null;};
 },[query,category,mode,reloadKey,invalidateScope,isCurrent]);
 const loadMore=async()=>{
  const scope=scopeRef.current;
  if(!scope||!isCurrent(scope)||scope.next===null||scope.loadingMore)return;
  const page=scope.next;
  scope.loadingMore=true;
  setPaging(previous=>({...previous,status:'loading'}));
  try {
   const data=await chemistTaskerApi.marketplace.listListings({...scope.filters,page}) as ListingsResponse;
   if(!isCurrent(scope))return;
   if(!Array.isArray(data)&&!Array.isArray(data.results))throw new Error('Invalid listings page');
   const rows=pageRows(data);
   setListings(previous=>{
    const seen=new Set(previous.map(row=>String(row.id)));
    return [...previous,...rows.filter(row=>{const id=String(row.id);if(seen.has(id))return false;seen.add(id);return true;})];
   });
   if(!Array.isArray(data)&&typeof data.count==='number')setCount(data.count);
   scope.next=Array.isArray(data)?null:nextListingPage(data.next,page,scope.filters);
   setPaging({next:scope.next,status:'idle',appended:true});
  } catch {
   if(isCurrent(scope))setPaging(previous=>({...previous,status:'error'}));
  } finally {scope.loadingMore=false;}
 };
 const hasFilters=Boolean(query||category||mode);
 const resultLabel=useMemo(()=>count+' approved '+(count===1?'listing':'listings')+(paging.appended?'; '+listings.length+' shown':''),[count,listings.length,paging.appended]);
 const clear=()=>{invalidateScope();setQuery('');setCategory('');setMode('');const url=new URL(window.location.href);syncCategorySearchParam(url,'');router.replace(url.pathname+url.search+'#browse',{scroll:false});};
 return <section id="browse" className="marketplace-catalogue" aria-labelledby="browse-title"><div className="container"><div className="marketplace-section-heading catalogue-heading"><h2 id="browse-title">Browse approved listings.</h2><p>Search by item, then narrow by category or exchange type.</p></div><form className="marketplace-filters" role="search" onSubmit={event=>event.preventDefault()}><label className="marketplace-search"><span>Search listings</span><div><Search size={19}/><input value={query} onChange={event=>{if(query!==event.target.value){invalidateScope();setQuery(event.target.value);}}} placeholder="Try textbooks, uniforms or shelving"/></div></label><label><span>Category</span><select value={category} onChange={event=>{const value=event.target.value;if(category!==value){invalidateScope();setCategory(value);}const url=new URL(window.location.href);syncCategorySearchParam(url,value);router.replace(`${url.pathname}${url.search}#browse`,{scroll:false});}}>{categoryOptions.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label><fieldset><legend>Exchange type</legend><div className="marketplace-mode-options">{modeOptions.map(([value,label])=><button type="button" key={value||'all'} aria-pressed={mode===value} onClick={()=>{if(mode!==value){invalidateScope();setMode(value);}}}>{label}</button>)}</div></fieldset></form><div className="marketplace-results-bar"><span role="status" aria-live="polite">{state==='ready'?resultLabel:state==='loading'?'Checking approved listings':null}</span>{hasFilters&&<button type="button" onClick={clear}><SlidersHorizontal size={16}/> Clear filters</button>}</div>{state==='loading'&&<div className="marketplace-listing-grid" aria-label="Loading marketplace listings">{Array.from({length:4},(_,index)=><div className="marketplace-skeleton" key={index}><span/><span/><span/></div>)}</div>}{state==='error'&&<div className="marketplace-state marketplace-error" role="alert"><TriangleAlert size={29}/><h3>We couldn&apos;t load listings.</h3><button className="button secondary" onClick={()=>setReloadKey(value=>value+1)}><RefreshCw size={17}/> Try again</button></div>}{state==='denied'&&<div className="marketplace-state marketplace-error" role="alert"><TriangleAlert size={29} aria-hidden="true"/><h3>Marketplace listings are unavailable.</h3><p>If you need help opening the marketplace, contact support.</p><Link className="button secondary" href="/contact" referrerPolicy="no-referrer">Contact support</Link></div>}{state==='ready'&&listings.length===0&&<div className="marketplace-state"><PackageOpen size={31}/><h3>{hasFilters?'No listings match your filters.':'No listings yet.'}</h3><p>{hasFilters?'Try clearing a filter or searching more broadly.':'New approved goods will appear here once published.'}</p>{hasFilters&&<button className="button secondary" onClick={clear}>Clear filters</button>}</div>}{state==='ready'&&listings.length>0&&<div className="marketplace-listing-grid">{listings.map(listing=>{const image=listingImage(listing);return <article className="marketplace-listing" key={listing.id}><Link className="marketplace-listing-image" href={`/marketplace/items/${listing.id}/${listing.slug||'listing'}`}><ListingPhoto src={image} alt={listing.images?.[0]?.alt||listing.title}/></Link><div className="marketplace-listing-body"><div className="marketplace-listing-meta"><span>{modeLabel(listing)}</span><span>{categoryName(listing)}</span></div><h3><Link href={`/marketplace/items/${listing.id}/${listing.slug||'listing'}`}>{listing.title}</Link></h3>{listing.summary&&<p>{listing.summary}</p>}<strong className="marketplace-price">{amountLabel(listing)}</strong><div className="marketplace-seller"><span>{listing.seller_role_label||'Verified member'}</span>{listing.coarse_location&&<span><MapPin size={14}/>{listing.coarse_location}</span>}</div><Link className="marketplace-card-link" href={`/marketplace/items/${listing.id}/${listing.slug||'listing'}`}>View listing <ArrowRight size={16}/></Link></div></article>})}</div>}{state==='ready'&&listings.length>0&&paging.next!==null&&<div className="marketplace-state">{paging.status==='error'&&<p role="alert">We couldn&apos;t load more listings.</p>}<button type="button" className="button secondary" onClick={()=>void loadMore()} aria-disabled={paging.status==='loading'}>{paging.status==='loading'?'Loading more listings…':paging.status==='error'?'Try loading more again':'Load more listings'}</button></div>}</div></section>;
}
