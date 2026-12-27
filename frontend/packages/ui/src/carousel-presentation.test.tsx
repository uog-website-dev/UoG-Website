import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {ContentCarousel} from './visual-presentation';
const slides=[{id:'one',content:<p>First campus</p>,thumbnail:<span>First logo</span>},{id:'two',content:<p>Second campus</p>,thumbnail:<span>Second logo</span>}];
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
it('supports logo thumbnail selection while retaining stable slide identity',()=>{
 render(<ContentCarousel items={slides} navigation="thumbnails"/>);
 expect(screen.getByText('First logo')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Go to slide 2'}));
 expect(screen.getByText('Second campus')).toBeTruthy();
 expect(screen.getByRole('button',{name:'Go to slide 2'}).getAttribute('aria-current')).toBe('true');
});
it('bounds autoplay, pauses for focus and respects explicit pause',()=>{
 vi.useFakeTimers();render(<ContentCarousel items={slides} navigation="overlay" autoplaySeconds={5}/>);
 act(()=>vi.advanceTimersByTime(5000));expect(screen.getByText('Second campus')).toBeTruthy();
 const pause=screen.getByRole('button',{name:'Pause carousel'});fireEvent.focus(pause);
 act(()=>vi.advanceTimersByTime(10000));expect(screen.getByText('Second campus')).toBeTruthy();
 fireEvent.click(pause);act(()=>vi.advanceTimersByTime(10000));expect(screen.getByText('Second campus')).toBeTruthy();
 expect(screen.getByRole('button',{name:'Play carousel'})).toBeTruthy();
});
it('disables automatic rotation for reduced motion',()=>{
 vi.spyOn(window,'matchMedia').mockImplementation(query=>({matches:query.includes('prefers-reduced-motion'),media:query,onchange:null,addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),dispatchEvent:()=>true}));
 vi.useFakeTimers();render(<ContentCarousel items={slides} autoplaySeconds={5}/>);
 act(()=>vi.advanceTimersByTime(20000));expect(screen.getByText('First campus')).toBeTruthy();
 expect(screen.getByRole('button',{name:'Pause carousel'})).toHaveProperty('disabled',true);
});

it('hero sliders move with arrow keys and swipes and restart the progress bar on each slide',()=>{
 // jsdom has no PointerEvent; a MouseEvent subclass carries pointerType and clientX.
 if(!('PointerEvent' in window))vi.stubGlobal('PointerEvent',class extends MouseEvent{pointerType:string;constructor(type:string,init:PointerEventInit={}){super(type,init);this.pointerType=init.pointerType??'mouse';}});
 vi.useFakeTimers();const {container}=render(<ContentCarousel items={slides} autoplaySeconds={5} heroMotion/>);
 const root=screen.getByRole('region',{name:'Content carousel'});
 const bar=()=>container.querySelector('[data-carousel-progress] > *');
 const first=bar();expect(first).toBeTruthy();
 fireEvent.keyDown(root,{key:'ArrowRight'});expect(screen.getByText('Second campus')).toBeTruthy();
 expect(bar()).not.toBe(first);
 fireEvent.keyDown(root,{key:'ArrowLeft'});expect(screen.getByText('First campus')).toBeTruthy();
 fireEvent.pointerDown(root,{pointerType:'touch',clientX:300});fireEvent.pointerUp(root,{pointerType:'touch',clientX:120});
 expect(screen.getByText('Second campus')).toBeTruthy();
 // Manual navigation earns a full interval before the next automatic advance.
 act(()=>vi.advanceTimersByTime(4000));expect(screen.getByText('Second campus')).toBeTruthy();
 act(()=>vi.advanceTimersByTime(1000));expect(screen.getByText('First campus')).toBeTruthy();
});
it('plain carousels keep their markup without hero motion',()=>{
 const {container}=render(<ContentCarousel items={slides} autoplaySeconds={5}/>);
 expect(container.querySelector('[data-carousel-progress]')).toBeNull();
 expect(container.querySelector('[data-carousel-light]')).toBeNull();
});

it('validates the full imported comparison tree on the frontend contract',async()=>{
 const {validateVisualLayout}=await import('@uog/types');
 const {default:layout}=await import('../../types/src/layout/aau-comparison.fixture.json');
 const checked=validateVisualLayout(layout);
 expect(checked).toMatchObject({ok:true});
});
