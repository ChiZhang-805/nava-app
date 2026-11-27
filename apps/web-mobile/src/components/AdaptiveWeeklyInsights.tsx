/** Show the complete five-point weekly summary; the report owns scrolling. */
export default function AdaptiveWeeklyInsights({items}: {items:string[]}) {
  const visible=items.slice(0,5);
  return <div className="weekly-insight-copy" data-visible-insights={visible.length} data-available-insights={items.length}>
    <ul className="weekly-ai-summary-list">{visible.map((text,index)=><li key={index}><span>{text}</span></li>)}</ul>
  </div>;
}
