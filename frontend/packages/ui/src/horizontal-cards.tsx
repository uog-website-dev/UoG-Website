"use client";
import {useEffect,useId,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {Box,Button,Typography,useMediaQuery,useTheme} from '@mui/material';
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import PauseRounded from '@mui/icons-material/PauseRounded';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';

export const containedImageHover={overflow:'hidden',borderRadius:2,'& img':{transition:'transform 240ms ease',transform:'scale(1)'},'@media (hover:hover) and (pointer:fine)':{'&:hover img':{transform:'scale(1.045)'}},'&:focus-within img':{transform:'scale(1.045)'},'@media (prefers-reduced-motion:reduce)':{'& img':{transition:'none',transform:'none'},'&:hover img,&:focus-within img':{transform:'none'}}};

export const newsCardHover={'@media (hover:hover) and (pointer:fine)':{'&:hover [data-image-hover="zoom"] img':{transform:'scale(1.045)'}},'@media (prefers-reduced-motion:reduce)':{'&:hover [data-image-hover="zoom"] img':{transform:'none'}}};

export function HorizontalCards({
  items,
  columns=3,
  responsiveColumns=false,
  label='Published content slider',
  autoplaySeconds=0,
  loop=false,
  showArrows=true,
  showDots=false,
  gap=24,
}:{
  items:{id:string;content:ReactNode}[];
  columns?:number;
  /** The builder has already resolved this count for the preview or public viewport. */
  responsiveColumns?:boolean;
  label?:string;
  autoplaySeconds?:number;
  loop?:boolean;
  showArrows?:boolean;
  showDots?:boolean;
  /** Pixel gap between cards (default 24). */
  gap?:number;
}){
 const track=useRef<HTMLDivElement>(null);const [edges,setEdges]=useState({start:true,end:false});
 const edgesRef=useRef(edges);edgesRef.current=edges;
 const [page,setPage]=useState(0);
 const [hovered,setHovered]=useState(false);const [focused,setFocused]=useState(false);
 const [hidden,setHidden]=useState(false);const [paused,setPaused]=useState(false);
 const reduced=useMediaQuery('(prefers-reduced-motion: reduce)');
 const theme=useTheme();
 const small=useMediaQuery(theme.breakpoints.down('sm'));
 const medium=useMediaQuery(theme.breakpoints.down('lg'));
 const maxColumns=responsiveColumns ? 6 : small ? 1 : medium ? 2 : 6;
 const count=Math.max(1,Math.min(maxColumns,columns));const identity=items.map(item=>item.id).join('|');
 const liveId=useId();
 const pages=Math.max(1,Math.ceil(items.length/count));
 const update=()=>{
  const el=track.current;if(!el)return;
  const start=el.scrollLeft<=2;const end=el.scrollLeft+el.clientWidth>=el.scrollWidth-2;
  const width=Math.max(1,el.clientWidth);
  const nextPage=end && !start ? pages-1 : Math.min(pages-1,Math.max(0,Math.round(el.scrollLeft/width)));
  setEdges((previous)=>previous.start===start&&previous.end===end?previous:{start,end});
  setPage((previous)=>previous===nextPage?previous:nextPage);
 };
 useEffect(()=>{const el=track.current;if(!el)return;el.scrollLeft=0;update();const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(update):null;observer?.observe(el);return()=>observer?.disconnect();},[identity,count,gap]);
 useEffect(()=>{const change=()=>setHidden(document.hidden);change();document.addEventListener('visibilitychange',change);return()=>document.removeEventListener('visibilitychange',change);},[]);
 const move=(direction:number)=>{
  const el=track.current;if(!el)return;
  const at=edgesRef.current;
  if(loop&&direction>0&&at.end){el.scrollTo({left:0,behavior:reduced?'instant':'smooth'});return;}
  if(loop&&direction<0&&at.start){el.scrollTo({left:el.scrollWidth,behavior:reduced?'instant':'smooth'});return;}
  el.scrollBy({left:direction*el.clientWidth,behavior:reduced?'instant':'smooth'});
 };
 const goToPage=(index:number)=>{
  const el=track.current;if(!el)return;
  setPaused(true);
  el.scrollTo({left:index*el.clientWidth,behavior:reduced?'instant':'smooth'});
 };
 const interval=[3,5,8,10].includes(autoplaySeconds)?autoplaySeconds:0;
 // Stop advancing once the last page is reached unless looping.
 const running=interval>0&&items.length>count&&!paused&&!hovered&&!focused&&!hidden&&!reduced&&(loop||!edges.end);
 useEffect(()=>{if(!running)return;const timer=setInterval(()=>move(1),interval*1000);return()=>clearInterval(timer);},[running,interval,loop,reduced]);
 const showControls=showArrows||showDots||interval>0;
 return <Box component="section" aria-label={label} aria-roledescription="carousel" onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)} onFocusCapture={()=>setFocused(true)} onBlurCapture={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFocused(false);}} sx={{minWidth:0}}>
  {showControls?<Box sx={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:1,mb:2,flexWrap:'wrap',position:'relative'}}>
   {showArrows?<Button aria-label="Previous items" disabled={!loop&&edges.start} onClick={()=>move(-1)} sx={{minWidth:44,minHeight:44}}><ArrowBackRounded/></Button>:null}
   {showDots&&pages>1?<Box role="group" aria-label={`${label} pages`} sx={{display:'flex',gap:0.75,flex:1,justifyContent:'center',flexWrap:'wrap'}}>
    {Array.from({length:pages},(_,index)=>(
     <Button key={index} type="button" aria-label={`Go to page ${index+1}`} aria-current={page===index?'true':undefined} onClick={()=>goToPage(index)}
      sx={{minWidth:44,minHeight:44,p:0,border:0,bgcolor:'transparent',"&:focus-visible":{outline:'3px solid',outlineColor:'primary.main',outlineOffset:2}}}>
      <Box aria-hidden sx={{width:page===index?22:9,height:9,borderRadius:8,bgcolor:page===index?'primary.main':'action.disabled',opacity:page===index?1:0.55}}/>
     </Button>
    ))}
   </Box>:null}
   {showArrows?<Button aria-label="Next items" disabled={!loop&&edges.end} onClick={()=>move(1)} sx={{minWidth:44,minHeight:44}}><ArrowForwardRounded/></Button>:null}
   {interval>0?<Button type="button" aria-label={paused?'Play carousel':'Pause carousel'} disabled={reduced} onClick={()=>setPaused((value)=>!value)}
    sx={{minWidth:44,minHeight:44,position:'absolute',width:"1px",height:"1px",p:0,m:-1,overflow:'hidden',clipPath:'inset(50%)',"&:focus-visible":{position:'relative',width:44,height:44,m:0,clipPath:'none',outline:'3px solid',outlineColor:'primary.main',outlineOffset:2}}}>
    {paused?<PlayArrowRounded/>:<PauseRounded/>}
   </Button>:null}
   <Typography id={liveId} sx={{position:'absolute',width:"1px",height:"1px",p:0,m:-1,overflow:'hidden',clipPath:'inset(50%)',whiteSpace:'nowrap'}} aria-live={running?'off':'polite'} aria-atomic="true">{page+1} of {pages}</Typography>
  </Box>:null}
  <Box ref={track} tabIndex={0} role="region" aria-label={`${label} cards`} aria-describedby={interval>0?liveId:undefined} onScroll={update}
   onKeyDown={event=>{if(event.target!==event.currentTarget)return;if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();move(event.key==='ArrowRight'?1:-1);}else if(event.key==='Home'||event.key==='End'){event.preventDefault();const el=track.current;el?.scrollTo({left:event.key==='Home'?0:el.scrollWidth,behavior:reduced?'instant':'smooth'});}}}
   sx={{display:'grid',gridAutoFlow:'column',gridAutoColumns:`calc((100% - ${gap*(count-1)}px) / ${count})`,gap:`${gap}px`,overflowX:'auto',scrollSnapType:'x mandatory',scrollPaddingInline:1,pb:2,overscrollBehaviorX:'contain','&:focus-visible':{outline:'3px solid',outlineColor:'primary.main',outlineOffset:2}}}>
   {items.map(item=><Box key={item.id} sx={{scrollSnapAlign:'start',minWidth:0,height:'100%'}}>{item.content}</Box>)}
  </Box>
 </Box>;
}
