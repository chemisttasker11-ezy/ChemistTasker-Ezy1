'use client';
import Link from 'next/link';
import {useSession} from '@/shared/session-provider';
import {loginHref} from '@/shared/browser-session';

export default function AccessNotice({hub,path}:{hub:string;path:string}) {
 const {user,status,reload}=useSession();
 if(status==='loading')return <p role="status">Checking your posting access…</p>;
 if(status==='unavailable')return <p>We couldn’t check your account. <button onClick={()=>void reload()}>Reconnect</button></p>;
 if(!user)return <p><Link href={loginHref(path)} style={{textDecoration:'underline',textUnderlineOffset:'0.16em'}}>Sign in</Link> with your existing ChemistTasker account to post and interact in your eligible hubs.</p>;
 const audience:Record<string,string>={public:'verified ChemistTasker members',pharmacist:'pharmacists',intern:'interns',staff:'the pharmacy team, including pharmacy assistants and dispensary technicians',explorer:'people new to pharmacy',owner:'pharmacy owners'};
 // Hub audience follows the account type; support cannot change it, so no request link here.
 return <p>This hub is for {audience[hub]||'eligible members'}. You can still read and share these discussions or <Link href="/hubs">explore your communities</Link>.</p>;
}
