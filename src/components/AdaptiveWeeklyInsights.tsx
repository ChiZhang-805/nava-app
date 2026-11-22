import {useLayoutEffect, useRef, useState} from 'react';

/** Fit complete sentences into the report's remaining space; never truncate. */
export default function AdaptiveWeeklyInsights({items}: {items:string[]}) {
  const root = useRef<HTMLDivElement>(null);
  const [count,setCount]=useState(3);
  const key=items.join('\n');
  useLayoutEffect(()=>{
    const element=root.current;
    const report=element?.closest<HTMLElement>('.weekly-health-report');
    if(!element || !report)return;
    let frame=0;
    let disposed=false;
    const measure=()=>{
      if(disposed)return;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const card=element.closest<HTMLElement>('.weekly-insight-card')!;
        const header=card.querySelector<HTMLElement>('.weekly-insight-header')!;
        const css=getComputedStyle(card), reportCss=getComputedStyle(report);
        const controls=report.querySelector<HTMLElement>('.weekly-period-controls')!;
        const score=report.querySelector<HTMLElement>('.weekly-score-card')!;
        const chartFloor=Math.max(122,Math.min(160,window.innerHeight*.16));
        const available=report.clientHeight-controls.offsetHeight-score.offsetHeight-chartFloor
          -3*parseFloat(reportCss.rowGap)-parseFloat(reportCss.paddingBottom)
          -parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)-header.offsetHeight-parseFloat(css.rowGap||'0')-4;
        const list=element.querySelector<HTMLElement>('[data-insight-measure]')!;
        const gap=parseFloat(getComputedStyle(list).rowGap)||0;
        let used=0,next=0;
        for(const li of Array.from(list.children).slice(0,5)){
          const size=(li as HTMLElement).offsetHeight+(next?gap:0);
          // Preserve the three baseline lines on compact screens; their report scrolls.
          if(next>=3 && used+size>available)break;
          used+=size;next++;
        }
        setCount(Math.max(1,next));
      });
    };
    const observer=new ResizeObserver(measure);observer.observe(report);observer.observe(element);
    measure();document.fonts.ready.then(measure);
    return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();};
  },[key]);
  return <div className="weekly-insight-copy" ref={root} data-visible-insights={Math.min(count,items.length)} data-available-insights={items.length}>
    <ul className="weekly-ai-summary-list">{items.slice(0,count).map((text,index)=><li key={index}><span>{text}</span></li>)}</ul>
    <ul className="weekly-insight-measure" data-insight-measure aria-hidden="true">{items.slice(0,5).map((text,index)=><li key={index}><span>{text}</span></li>)}</ul>
  </div>;
}
