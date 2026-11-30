'use client';
import {useEffect} from 'react';
import {useSession} from '@/shared/session-provider';
import {loginHref} from '@/shared/browser-session';
import {resolveUserHomePath} from '@/migrated/utils/dashboardPath';
import {authDomain} from '@chemisttasker/shared-core';
import Link from 'next/link';
export default function DashboardGate(){const {user,status,reload}=useSession();useEffect(()=>{if(status==='anonymous')window.location.replace(loginHref('/dashboard'));else if(status==='authenticated'&&user){const path=resolveUserHomePath(user);if(path!=='/dashboard')window.location.replace(path);}},[user,status]);return <main className="container" style={{padding:'64px 24px'}}>{status==='unavailable'?<><h1>Your account is temporarily unavailable.</h1><button onClick={()=>void reload()}>Try again</button></>:user&&resolveUserHomePath(user)==='/dashboard'?<><h1>Access unavailable</h1><p>Your current account does not have a dashboard assigned. Ask the ChemistTasker team to review which workspace you need.</p><Link href={authDomain.accessRequestHref('/dashboard')}>Request access</Link><p>Your permissions stay the same until an authorised person changes them.</p></>:<p role="status">Opening your dashboard…</p>}</main>;}
