"use client";
import { useId, useState } from "react";
export default function FieldHelp({text}:{text:string}) {
 const id=useId();
 const [open,setOpen]=useState(false);
 const [dismissed,setDismissed]=useState(false);
 return <span className="field-help" data-open={open} data-dismissed={dismissed} onMouseLeave={()=>setDismissed(false)} onFocus={()=>setDismissed(false)} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node))setOpen(false);}} onKeyDown={event=>{if(event.key==="Escape"){setOpen(false);setDismissed(true); }}}>
  <button type="button" className="help-icon" aria-label="Giải thích trường" aria-describedby={id} onClick={()=>{setDismissed(open);setOpen(!open);}}><svg aria-hidden="true" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2"/><path d="M6.7 6.1a1.4 1.4 0 1 1 2.1 1.2c-.6.3-.8.6-.8 1.3M8 11.3v.1"/></svg></button>
  <span role="tooltip" id={id} className="help-tooltip">{text}</span>
 </span>;
}

