import { useContext, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { App as NativeApp } from '@capacitor/app';
import { loadJournal, saveJournal, deleteJournal, saveJournalSettings, journalAI, type JournalCategory, type JournalRecord } from '../services/journal';
import { FirstRecordFeedback } from './ColdStartExperience';
import { usesNativePhotos, pickNativePhoto } from '../services/nativePhotos';
import { registerPreviewActivity, updatePreviewActivity } from '../services/previewEnvironment';
import { startVoiceInput, type VoiceInputSession } from '../services/voice';
import { requestScreenWakeLock, type ScreenWakeLockSentinel } from '../services/focusImmersion';
import type { RecordModule } from './RecordsScreen';
import './journal-experience.css';
import { AppSkinContext } from '../services/appSkinContext';
import AppSkinPicker from '../components/AppSkinPicker';
import BottomSheet from '../components/BottomSheet';
import type { AppSkin } from '../services/appSkin';
import { claimJournalDailyCompletion } from '../services/journalDailyCompletion';
import { uploadConfirmedFoodPhoto } from '../services/journalFoodPhoto';
import { getNativeAppViewport } from '../services/mobileViewport';
import { estimateTodoDuration } from '../services/todoDurationEstimate';

const categoryMap:Record<RecordModule,JournalCategory>={mood:'mood',diet:'food',exercise:'sport',focus:'focus',sleep:'sleep',face:'face'};
type Props={user:User;module:RecordModule;locale:'zh'|'en';skin:AppSkin;forceGuide?:boolean;guidePreview?:boolean;staged?:boolean;onInitialLoad?:()=>void;onSaved:()=>void;onExit:()=>void};

/** Exactly one iframe, scoped to the authenticated parent. It never receives the JWT. */
export default function JournalExperience({user,module,locale,skin,forceGuide=false,guidePreview=false,staged=false,onInitialLoad,onSaved,onExit}:Props){
  const skinSettings=useContext(AppSkinContext);
  const [appearanceOpen,setAppearanceOpen]=useState(false);
  const skinRef=useRef(skin);skinRef.current=skin;
  const initialSkin=useRef(skin);
  const bridgePort=useRef<MessagePort|null>(null);
  useEffect(()=>{bridgePort.current?.postMessage({type:'skin',skin});},[skin]);
  const frame=useRef<HTMLIFrameElement>(null), callbacks=useRef({onSaved,onExit});
  callbacks.current={onSaved,onExit};
  const [error,setError]=useState(''),[ready,setReady]=useState(false),[attempt,setAttempt]=useState(0);
  const [firstFeedback,setFirstFeedback]=useState<JournalRecord|null>(null);
  const [guideActive,setGuideActive]=useState(false);
  const isActive=ready&&!staged&&!error;
  const activeRef=useRef(isActive),interruptRef=useRef<()=>void>(()=>{});
  const stagedRef=useRef(staged);
  const previewState=useRef<'ready'|'running'|'paused'>('running');
  activeRef.current=isActive;
  stagedRef.current=staged;
  useEffect(()=>{if(ready||error)onInitialLoad?.();},[ready,error,onInitialLoad]);
  useEffect(()=>{if(frame.current)frame.current.inert=!isActive||Boolean(firstFeedback);},[isActive,firstFeedback]);
  useEffect(()=>{
    if(!isActive)return;
    return registerPreviewActivity({module:module==='focus'?'focus':'recording',state:previewState.current},()=>interruptRef.current());
  },[isActive,module]);
  useEffect(()=>{
    let alive=true,channel:MessageChannel|null=null,settings:Record<string,unknown>={};
    let bootExpired=false;
    const bootTimer=window.setTimeout(()=>{
      if(!alive||stagedRef.current)return;
      bootExpired=true;
      setError(locale==='zh'?'加载时间较长，请检查网络后重试。':'Loading is taking longer than expected. Check your connection and retry.');
    },20000);
    const failBoot=()=>{
      window.clearTimeout(bootTimer);
      if(alive)setError(locale==='zh'?'记录未能加载，请重试。':'Could not load your journal. Please retry.');
    };
    let firstSaved:JournalRecord|null=null;
    setFirstFeedback(null);
    setReady(false);
    const controllers=new Map<number,AbortController>();
    let queue=Promise.resolve();
    let voice:VoiceInputSession|null=null,wake:ScreenWakeLockSentinel|null=null;
    const viewport=()=>{
      const r=frame.current?.getBoundingClientRect(),style=frame.current?.parentElement&&getComputedStyle(frame.current.parentElement);
      const native=getNativeAppViewport();
      const visibleTop=native?0:(window.visualViewport?.offsetTop??0);
      const visibleBottom=visibleTop+(native?.visibleHeight??window.visualViewport?.height??innerHeight);
      const logicalHeight=frame.current?.clientHeight||r?.height||innerHeight;
      const scale=r&&r.height>0?r.height/logicalHeight:1;
      const visibleOffset=r?Math.max(0,visibleTop-r.top)/scale:0;
      return {type:'viewport',visibleOffset,visibleHeight:r?Math.max(1,Math.min(r.height,visibleBottom-r.top)/scale-visibleOffset):logicalHeight,safeTop:parseFloat(style?.getPropertyValue('--journal-safe-top')||'0')||0,safeBottom:parseFloat(style?.getPropertyValue('--journal-safe-bottom')||'0')||0};
    };
    const resize=()=>channel?.port1.postMessage(viewport());
    window.addEventListener('resize',resize);window.visualViewport?.addEventListener('resize',resize);window.visualViewport?.addEventListener('scroll',resize);
    window.addEventListener('nava:auth-viewport',resize);
    const interrupt=()=>channel?.port1.postMessage({type:'interrupt'});
    interruptRef.current=interrupt;
    const visibility=()=>{if(document.hidden&&activeRef.current)interrupt();};
    document.addEventListener('visibilitychange',visibility);
    const native=usesNativePhotos()?NativeApp.addListener('appStateChange',({isActive})=>{if(!isActive&&activeRef.current)interrupt();}):null;
    // Fetch while the iframe parses its assets, rather than after its load event.
    // Attach both handlers immediately so an early failure never goes unhandled.
    const initialRequest=loadJournal(user.id).then(value=>({value}),()=>({value:null}));
    let connecting=false;
    const start=async()=>{
      if(connecting)return;
      connecting=true;
      try{
        const {value:initial}=await initialRequest;
        if(!alive||bootExpired||!frame.current?.contentWindow)return;
        if(!initial)throw Error('Journal unavailable');
        settings=initial.settings;channel=new MessageChannel();
        channel.port1.onmessage=async({data})=>{
          if(data.cancel){controllers.get(data.cancel)?.abort();return;}
          const {id,method,payload,context}=data;
          const controller=new AbortController();controllers.set(id,controller);
          try{
            let result:unknown=null;
            if(method==='save'){
              if(guidePreview)throw Error(locale==='zh'?'新手引导预览不会保存真实记录。':'The guide preview does not save real records.');
              const prior=initial.records.find(record=>record.id===payload.record.id);
              const photoPath=payload.record.category==='food' ? await uploadConfirmedFoodPhoto(user.id,payload.record.id,payload.foodPhoto) : null;
              // A lost response may follow a committed save. Keep private evidence;
              // deterministic photo paths make the same confirmation retryable.
              const saved=await saveJournal({...payload.record,mediaPath:photoPath??prior?.mediaPath??null},payload.expectedVersion??null);
              // This receipt is transient bridge metadata, never a stored field.
              result={...saved,showDailyCompletion:alive&&!controller.signal.aborted&&claimJournalDailyCompletion(user.id,saved,initial.records)};
              if(!initial.records.some(r=>r.category===categoryMap[module]))firstSaved=saved;
              const existing=initial.records.findIndex(r=>r.id===saved.id);
              if(existing<0)initial.records.push(saved);else initial.records[existing]=saved;
              callbacks.current.onSaved();
            }else if(method==='delete'){
              if(guidePreview)throw Error(locale==='zh'?'新手引导预览不会删除真实记录。':'The guide preview does not delete real records.');
              await deleteJournal(user.id,payload.id);callbacks.current.onSaved();
            }else if(method==='settings'){
              if(!/^fluffy-[a-z0-9-]+$/.test(payload.key)||/key|token|secret/.test(payload.key))throw Error('Invalid preference');
              settings={...settings,[payload.key]:payload.value};
              if(!guidePreview){const snapshot=settings;queue=queue.catch(()=>{}).then(()=>saveJournalSettings(user.id,snapshot));await queue;}
            }else if(method==='first-feedback'){
              if(firstSaved)setFirstFeedback(firstSaved);
            }else if(method==='ai'){
              result=await journalAI({...payload,category:context.category||categoryMap[module],recordDate:context.recordDate||new Date().toLocaleDateString('en-CA')},controller.signal);
            }else if(method==='estimate-duration'&&module==='focus'){
              result=await estimateTodoDuration(String(payload?.task??''),locale,{userId:user.id,notes:String(payload?.notes??''),focusSession:true,signal:controller.signal});
            }else if(method==='photo'){
              result=await pickNativePhoto(payload.source==='camera'?'camera':'library',payload.facing==='user'?'user':'environment',controller.signal);
            }else if(method==='voice-start'){
              await voice?.cancel();
              voice=await startVoiceInput({locale:payload.locale==='en'?'en':'zh',onTranscript:(text,final)=>channel?.port1.postMessage({type:'voice',text,final}),onEnd:()=>channel?.port1.postMessage({type:'voice-end'}),onError:()=>channel?.port1.postMessage({type:'voice-error'})});
              if(!alive){await voice.cancel();voice=null;}
            }else if(method==='voice-stop'){await voice?.stop();voice=null;
            }else if(method==='voice-cancel'){await voice?.cancel();voice=null;
            }else if(method==='wake'){
              if(payload.enabled){wake=await requestScreenWakeLock();if(!alive)await wake?.release();result=Boolean(wake);}
              else{await wake?.release();wake=null;result=false;}
            }else if(method==='activity-state'){
              if(module==='focus'&&['ready','running','paused'].includes(payload?.state)){
                previewState.current=payload.state;
                if(activeRef.current)updatePreviewActivity(payload.state);
              }
            }else if(method==='guide-state')setGuideActive(Boolean(payload?.active));
            else if(method==='ready'){if(!bootExpired){window.clearTimeout(bootTimer);setReady(true);}}
            else if(method==='boot-error')failBoot();
            else if(method==='exit')callbacks.current.onExit();
            else if(method==='appearance')setAppearanceOpen(true);
            else if(method!=='locale')throw Error('Unknown journal action');
            if(alive&&!controller.signal.aborted)channel?.port1.postMessage({id,result});
          }catch(cause){if(alive)channel?.port1.postMessage({id,error:cause instanceof Error?cause.message:'操作失败，请重试。'});}
          finally{controllers.delete(id);}
        };
        bridgePort.current=channel.port1;
        frame.current.contentWindow.postMessage({type:'nava-journal-connect',initial:{...initial,category:categoryMap[module],locale,skin:skinRef.current,forceGuide,nativePhotos:usesNativePhotos(),viewport:viewport()}},location.origin,[channel.port2]);
      }catch{failBoot();}
    };
    const element=frame.current; element?.addEventListener('load',start);
    const bridgeReady=(event:MessageEvent)=>{
      if(event.origin===location.origin&&event.source===element?.contentWindow&&event.data?.type==='nava-journal-ready')void start();
    };
    window.addEventListener('message',bridgeReady);
    const observer=new ResizeObserver(resize);if(element)observer.observe(element);
    return()=>{alive=false;window.clearTimeout(bootTimer);setGuideActive(false);if(activeRef.current)interrupt();observer.disconnect();void voice?.cancel();void wake?.release();void native?.then(handle=>handle.remove());document.removeEventListener('visibilitychange',visibility);window.removeEventListener('message',bridgeReady);window.removeEventListener('resize',resize);window.removeEventListener('nava:auth-viewport',resize);window.visualViewport?.removeEventListener('resize',resize);window.visualViewport?.removeEventListener('scroll',resize);element?.removeEventListener('load',start);for(const c of controllers.values())c.abort();channel?.port1.close();};
  },[user.id,module,locale,attempt,forceGuide,guidePreview]);
  return <section className={`journal-experience${guideActive?' is-guiding':''}${staged?' is-staged':''}`} aria-hidden={staged||undefined} {...(staged?{inert:''}:{})} aria-label={locale==='zh'?'生活记录':'Journal'}>
    <iframe key={`${module}-${locale}-${attempt}-${forceGuide}`} ref={frame} style={{visibility:isActive?'visible':'hidden'}} aria-hidden={!isActive||Boolean(firstFeedback)} tabIndex={!isActive||firstFeedback?-1:undefined} src={`${import.meta.env.BASE_URL}journal/index.html?v=20261006-skins-a11y-v3&skin=${encodeURIComponent(initialSkin.current)}&category=${encodeURIComponent(categoryMap[module])}`} title={locale==='zh'?'记录与回顾':'Journal and recap'} allow="camera; microphone"/>
    {appearanceOpen&&skinSettings&&<BottomSheet label={locale==='zh'?'界面皮肤':'Appearance'} closeLabel={locale==='zh'?'关闭':'Close'} onClose={()=>setAppearanceOpen(false)}><AppSkinPicker value={skin} onChange={next=>{skinSettings.changeSkin(next);setAppearanceOpen(false);}}/></BottomSheet>}
    {firstFeedback&&<div className="cold-feedback-layer"><FirstRecordFeedback record={firstFeedback} onClose={()=>setFirstFeedback(null)}/></div>}
    {error&&<div className="journal-loading is-error" role="alert"><strong>{error}</strong><button onClick={()=>{setError('');setReady(false);setAttempt(x=>x+1);}}>{locale==='zh'?'重试':'Retry'}</button><button onClick={onExit}>{locale==='zh'?'返回首页':'Back home'}</button></div>}
  </section>;
}
