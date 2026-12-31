import {render,screen,fireEvent} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {HorizontalCards} from './horizontal-cards';
it('moves cards horizontally by buttons and keyboard without changing item links',()=>{
 render(<HorizontalCards label="News slider" items={[{id:'a',content:<a href="/posts/a">First article</a>},{id:'b',content:<a href="/posts/b">Second article</a>}]}/>);
 const region=screen.getByRole('region',{name:'News slider cards'});
 Object.defineProperty(region,'clientWidth',{value:300});Object.defineProperty(region,'scrollWidth',{value:900});
 const move=vi.fn();region.scrollBy=move;region.scrollTo=vi.fn();fireEvent.scroll(region);
 fireEvent.click(screen.getByRole('button',{name:'Next items'}));expect(move).toHaveBeenCalledWith(expect.objectContaining({left:300}));
 fireEvent.keyDown(region,{key:'ArrowRight'});expect(move).toHaveBeenCalledTimes(2);
 expect(screen.getByRole('link',{name:'First article'}).getAttribute('href')).toBe('/posts/a');
});

it('ignores repeated ResizeObserver edge reads without update-depth errors',()=>{
 const Original=globalThis.ResizeObserver;
 let cb:ResizeObserverCallback=()=>{};
 globalThis.ResizeObserver=class{
  constructor(fn:ResizeObserverCallback){cb=fn;}
  observe(){cb?.([] as unknown as ResizeObserverEntry[],this as unknown as ResizeObserver);}
  unobserve(){}
  disconnect(){}
 } as unknown as typeof ResizeObserver;
 const spy=vi.spyOn(console,'error').mockImplementation(()=>{});
 render(<HorizontalCards label="t" columns={1} autoplaySeconds={3} items={[{id:'a',content:<div>A</div>},{id:'b',content:<div>B</div>}]}/>);
 for(let i=0;i<60;i++) cb?.([] as unknown as ResizeObserverEntry[],{} as ResizeObserver);
 expect(spy.mock.calls.some(call=>String(call[0]).includes('Maximum update depth'))).toBe(false);
 spy.mockRestore();
 globalThis.ResizeObserver=Original;
});

it('hides arrows and shows dots when authored that way',()=>{
 const {rerender}=render(<HorizontalCards label="Profiles" columns={1} showArrows={false} showDots items={[{id:'a',content:<div>A</div>},{id:'b',content:<div>B</div>}]}/>);
 expect(screen.queryByRole('button',{name:'Previous items'})).toBeNull();
 expect(screen.queryByRole('button',{name:'Next items'})).toBeNull();
 expect(screen.getByRole('group',{name:'Profiles pages'})).toBeTruthy();
 rerender(<HorizontalCards label="Profiles" columns={1} showArrows showDots={false} items={[{id:'a',content:<div>A</div>},{id:'b',content:<div>B</div>}]}/>);
 expect(screen.getByRole('button',{name:'Previous items'})).toBeTruthy();
 expect(screen.queryByRole('group',{name:'Profiles pages'})).toBeNull();
});

it('does not autoplay past the end when loop is off',()=>{
 vi.useFakeTimers();
 render(<HorizontalCards label="News" columns={1} autoplaySeconds={3} loop={false} items={[{id:'a',content:<div>A</div>},{id:'b',content:<div>B</div>}]}/>);
 const region=screen.getByRole('region',{name:'News cards'});
 Object.defineProperty(region,'clientWidth',{configurable:true,value:300});
 Object.defineProperty(region,'scrollWidth',{configurable:true,value:600});
 Object.defineProperty(region,'scrollLeft',{configurable:true,writable:true,value:300});
 const move=vi.fn();region.scrollBy=move;region.scrollTo=vi.fn();
 fireEvent.scroll(region);
 expect(screen.getByRole('button',{name:'Next items'})).toHaveProperty('disabled',true);
 move.mockClear();
 vi.advanceTimersByTime(10000);
 expect(move).not.toHaveBeenCalled();
 vi.useRealTimers();
});

it("marks the last page when the final group only contains one extra card", () => {
  render(<HorizontalCards label="Campus" responsiveColumns columns={3} showDots
    items={["a","b","c","d"].map(id => ({id, content:id}))}/>);
  const track = screen.getByRole("region", {name:"Campus cards"});
  Object.defineProperties(track, {
    clientWidth: {value: 900}, scrollWidth: {value: 1208}, scrollLeft: {value: 308},
  });
  fireEvent.scroll(track);
  expect(screen.getByRole("button",{name:"Go to page 2"}).getAttribute("aria-current")).toBe("true");
});
