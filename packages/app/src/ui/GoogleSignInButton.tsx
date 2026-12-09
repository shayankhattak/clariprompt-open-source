import {useEffect,useState} from 'react';
import { t } from '../i18n';

export interface GoogleSignInMethods {
  available():Promise<boolean>;
  pending():Promise<{email:string}>;
}

/** Local asset from Google's official branding download; no third-party script runs on this page. */
export function GoogleSignInButton({onClick,disabled=false}:{onClick:()=>void;disabled?:boolean}){
  return <button type="button" className="google-signin-button" onClick={onClick} disabled={disabled}
    style={{display:'flex',alignItems:'center',justifyContent:'center',gap:10,width:'100%',minHeight:44,padding:'10px 12px',border:'1px solid #747775',borderRadius:4,background:'#fff',color:'#1f1f1f',fontFamily:'"Google Sans", Arial, sans-serif',fontWeight:500,fontSize:14,lineHeight:'20px',cursor:disabled?'default':'pointer',opacity:disabled?0.65:1}}>
    <img src="/assets/google-g-2026.png" alt="" aria-hidden="true" width={20} height={20} />
    {t('google.continue')}
  </button>;
}

function redirectState(){
  const query=typeof window==='undefined'?new URLSearchParams():new URLSearchParams(window.location.search);
  const error=query.get('auth_error');
  return {pending:query.get('auth_step')==='google_email',error:error?(error==='google_cancelled'?t('google.cancelled'):t('google.failed')):''};
}

/** Shared by /account and /app; email sign-in remains usable when the provider is unavailable. */
export function useGoogleSignIn(methods:GoogleSignInMethods|undefined){
  const [returned]=useState(redirectState);
  const [available,setAvailable]=useState(false);
  const [pendingEmail,setPendingEmail]=useState<string|null>(null);
  const [error,setError]=useState(returned.error);
  const [loading,setLoading]=useState(!!methods&&returned.pending);
  useEffect(()=>{
    if(!methods)return;
    let active=true;
    const state=returned;
    const url=new URL(window.location.href);
    if(url.searchParams.has('auth_error')){
      url.searchParams.delete('auth_error');
      window.history.replaceState(window.history.state,'',url.toString());
    }
    void methods.available().then(value=>{if(active)setAvailable(value);}).catch(()=>{});
    if(state.pending)void methods.pending().then(value=>{if(active)setPendingEmail(value.email);}).catch(e=>{
      if(active)setError(e instanceof Error?e.message:t('google.expired'));
    }).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[methods,returned]);
  return {available,pendingEmail,error,loading,clearError:()=>setError(''),reset:()=>{
    setError('');setPendingEmail(null);
    const url=new URL(window.location.href);url.searchParams.delete('auth_step');url.searchParams.delete('auth_error');
    window.history.replaceState(window.history.state,'',url.toString());
  }};
}
