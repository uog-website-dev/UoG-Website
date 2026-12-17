import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { menusFromResponse, PublicMenuFrame, resolvePresentation, safeMenuHref, SiteNavigation } from "./site-navigation";

const header = [
  { label: "Department", href: "/about", children: [{ label: "People", href: "/about/people" }] },
  { label: "Blocked", href: "javascript:alert(1)" },
];
const footer = [{ label: "Contacts", href: "/contacts" }];

describe("safeMenuHref", () => {
  it("keeps same-site paths and http(s) URLs", () => {
    expect(safeMenuHref("/about")).toBe("/about");
    expect(safeMenuHref("https://example.com/news")).toBe("https://example.com/news");
  });

  it("rejects scriptable, protocol-relative and credentialed targets", () => {
    for (const value of ["javascript:alert(1)", "data:text/html,bad", "//evil.example", "https://user:pass@example.com/"]) {
      expect(safeMenuHref(value)).toBeNull();
    }
  });
});

describe("menusFromResponse", () => {
  it("reads only the resolved Site header and footer", () => {
    const parsed = menusFromResponse(200, {
      site: 11,
      locations: {
        header: [{ label: "Department", href: "/about", children: [] }],
        footer: [{ label: "Contacts", href: "/contacts", children: [] }],
        sidebar: [{ label: "Not shown", href: "/side" }],
      },
      otherSite: [{ label: "Hospital", href: "/hospital" }],
    });
    expect(parsed.header.map((item) => item.label)).toEqual(["Department"]);
    expect(parsed.footer.map((item) => item.label)).toEqual(["Contacts"]);
    expect(JSON.stringify(parsed)).not.toContain("Hospital");
  });

  it("treats a disabled module as an empty menu", () => {
    expect(menusFromResponse(404, { error: { code: "not_found" } })).toEqual({
      header: [],
      footer: [],
    });
  });
});

describe("PublicMenuFrame", () => {
  it("shows this Site's header and footer and does not link unsafe URLs", () => {
    render(
      <PublicMenuFrame header={header} footer={footer}>
        <p>Page</p>
      </PublicMenuFrame>,
    );
    fireEvent.click(screen.getByRole("button", {name:"Show Department menu"}));
    expect(screen.getByRole("link", { name: "People" }).getAttribute("href")).toBe("/about/people");
    expect(screen.queryByRole("link", { name: "Overview" })).toBeNull();
    expect(screen.getByRole("link", { name: "Contacts" }).getAttribute("href")).toBe("/contacts");
    expect(screen.queryByRole("link", { name: "Blocked" })).toBeNull();
    expect(screen.getByText("Blocked").tagName).toBe("SPAN");
    expect(screen.queryByText("Hospital")).toBeNull();
  });

  it("opens the mobile header from the keyboard and closes it with Escape", async () => {
    const user = userEvent.setup();
    render(
      <PublicMenuFrame header={header} footer={footer}>
        <p>Page</p>
      </PublicMenuFrame>,
    );
    const open = screen.getByRole("button", { name: "Open site header" });
    open.focus();
    expect(document.activeElement).toBe(open);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(document.querySelector(".MuiDrawer-paper")).toBeTruthy());
    const drawer = within(document.querySelector(".MuiDrawer-paper") as HTMLElement);
    await user.click(drawer.getByRole("button",{name:"Department"}));
    expect(drawer.getByRole("link", { name: "People" })).toBeTruthy();
    expect(open.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector(".MuiDrawer-paper")).toBeNull());
  });

  it("closes the mobile header from its close button", async () => {
    render(
      <PublicMenuFrame header={[{ label: "Department", href: "/about" }]} footer={[]}>
        <p>Page</p>
      </PublicMenuFrame>,
    );
    const open = screen.getByRole("button", { name: "Open site header" });
    await waitFor(() => expect(open.getAttribute("aria-controls")).toBeNull());
    fireEvent.click(open);
    await waitFor(() => expect(document.querySelector(".MuiDrawer-paper")).toBeTruthy());
    fireEvent.click(within(document.querySelector(".MuiDrawer-paper") as HTMLElement).getByRole("button", { name: "Close site header" }));
    await waitFor(() => expect(document.querySelector(".MuiDrawer-paper")).toBeNull());
  });
});

it('resolves utility navigation independently of primary and footer menus', () => {
  const parsed=menusFromResponse(200,{locations:{header:[{label:'Primary',href:'/primary'}],secondary:[{label:'Utility',href:'/utility'}],footer:[{label:'Footer',href:'/footer'}]}});
  expect(parsed.utility?.[0]?.label).toBe('Utility');
  expect(parsed.header[0]?.label).toBe('Primary');
  expect(parsed.footer[0]?.label).toBe('Footer');
});

it('marks only the exact same-origin current destination and qualifies private preview links', () => {
 render(<SiteNavigation label="Preview header" items={[...header,{label:'External same path',href:'https://other.example/about/people'}]} currentPath="/about/people" siteOrigin="https://informatics.example"/>);
 const person=screen.getByRole('link',{name:'People'});
 expect(person.getAttribute('href')).toBe('https://informatics.example/about/people');
 expect(person.getAttribute('aria-current')).toBe('page');
 expect(screen.getByRole('link',{name:'Department'}).getAttribute('aria-current')).toBeNull();
 expect(screen.getByRole('link',{name:'External same path'}).getAttribute('aria-current')).toBeNull();
});
it('closes the mobile menu after activating a nested link and restores the trigger', async () => {
 render(<SiteNavigation label="Test navigation" items={header} mobile/>);
 const open=screen.getByRole('button',{name:'Open test navigation'});
 fireEvent.click(open);
 await waitFor(()=>expect(document.querySelector('.MuiDrawer-paper')).toBeTruthy());
 const drawer=within(document.querySelector('.MuiDrawer-paper') as HTMLElement);
 fireEvent.click(drawer.getByRole('button',{name:'Department'}));
 const link=drawer.getByRole('link',{name:'People'});link.addEventListener('click',event=>event.preventDefault());fireEvent.click(link);
 await waitFor(()=>expect(document.querySelector('.MuiDrawer-paper')).toBeNull());
 expect(open.getAttribute('aria-expanded')).toBe('false');
});
it('bounds malformed trees and rejects encoded controls and error response trees', () => {
 const tree={label:'Root',href:'/root',children:[] as unknown[]};let cursor=tree;
 for(let i=0;i<100;i++){const child={label:'Nested',href:'/nested',children:[] as unknown[]};cursor.children.push(child);cursor=child;}
 const parsed=menusFromResponse(200,{locations:{header:[tree]}});expect(JSON.stringify(parsed).match(/Nested/g)?.length).toBe(5);
 expect(menusFromResponse(500,{locations:{header}})).toEqual({header:[],footer:[]});
 for(const href of ['/bad%0aheader','https://example.com/%5cpath','/bad%ZZ'])expect(safeMenuHref(href)).toBeNull();
});
it('opens a disclosure with ArrowDown and returns focus on Escape', async () => {
 const user=userEvent.setup();render(<SiteNavigation label="Dropdown" items={header} dropdown/>);
 const trigger=screen.getByRole('button',{name:'Show Department menu'});trigger.focus();await user.keyboard('{ArrowDown}');
 expect(trigger.getAttribute('aria-expanded')).toBe('true');
 expect(document.activeElement).toBe(screen.getByRole('link',{name:'People'}));
 expect(screen.queryByRole('link',{name:'Overview'})).toBeNull();
 await user.keyboard('{Escape}');expect(trigger.getAttribute('aria-expanded')).toBe('false');expect(document.activeElement).toBe(trigger);
});

it('escapes hostile labels on public and preview surfaces and keeps empty frames stable', () => {
 const text='<img src=x onerror="window.menuInjected=1">';
 const view=render(<PublicMenuFrame header={[{label:text,href:'javascript:alert(1)'}]} footer={[]}><p>Readable body</p></PublicMenuFrame>);
 expect(screen.getByText(text)).toBeTruthy();expect(screen.queryByRole('link',{name:text})).toBeNull();expect(document.querySelector('img[src="x"]')).toBeNull();
 view.rerender(<PublicMenuFrame header={[]} footer={[]}><p>Readable body</p></PublicMenuFrame>);
 expect(screen.getByText('Readable body')).toBeTruthy();expect(screen.queryByRole('navigation')).toBeNull();
});

it('tracks the actual public browser pathname and history navigation',async()=>{
 const previous=window.location.href;
 try{
  window.history.replaceState({},'', '/about/people');render(<SiteNavigation items={[...header,...footer]} label="Public navigation"/>);
  await waitFor(()=>expect(screen.getByRole('link',{name:'People'}).getAttribute('aria-current')).toBe('page'));
  window.history.replaceState({},'', '/contacts');fireEvent(window,new PopStateEvent('popstate'));
  await waitFor(()=>expect(screen.getByRole('link',{name:'Contacts'}).getAttribute('aria-current')).toBe('page'));
  expect(screen.getByRole('link',{name:'People'}).getAttribute('aria-current')).toBeNull();
 }finally{window.history.replaceState({},'',previous);}
});


it('keeps one dropdown open, switches on hover, and closes on outside click',async()=>{
 const user=userEvent.setup();const items=[header[0]!,{label:"Research",href:"/research",children:[{label:"Projects",href:"/projects"}]}];
 render(<><SiteNavigation label="Primary" items={items} dropdown/><button>Outside</button></>);
 const first=screen.getByRole('button',{name:'Show Department menu'}),second=screen.getByRole('button',{name:'Show Research menu'});
 await user.hover(first);await waitFor(()=>expect(first.getAttribute('aria-expanded')).toBe('true'));
 await user.hover(second);await waitFor(()=>{expect(first.getAttribute('aria-expanded')).toBe('false');expect(second.getAttribute('aria-expanded')).toBe('true');});
 expect(screen.queryByRole('region',{name:'Department links'})).toBeNull();expect(screen.getAllByRole('region')).toHaveLength(1);
 await user.click(screen.getByRole('button',{name:'Outside'}));expect(second.getAttribute('aria-expanded')).toBe('false');
});
it('closes disclosures across separate navigation instances and on focus leaving',async()=>{
 const user=userEvent.setup();render(<><SiteNavigation label="Header" items={header} dropdown/><SiteNavigation label="Body" items={[{label:"Other",href:"/other",children:[{label:"More",href:"/more"}]}]} dropdown/><button>After navigation</button></>);
 const first=screen.getByRole('button',{name:'Show Department menu'}),second=screen.getByRole('button',{name:'Show Other menu'});
 await user.click(first);await user.click(second);expect(first.getAttribute('aria-expanded')).toBe('false');expect(second.getAttribute('aria-expanded')).toBe('true');
 screen.getByRole('button',{name:'After navigation'}).focus();await waitFor(()=>expect(second.getAttribute('aria-expanded')).toBe('false'));
});
it('uses column groups for nested navigation and preserves every destination',async()=>{
 const user=userEvent.setup();render(<SiteNavigation label="Primary" dropdown items={[{label:"Academics",href:"/academics",description:"Programmes and courses.",children:[{label:"Colleges",href:"/colleges",description:"Faculty colleges.",children:[{label:"Informatics",href:"/informatics"}]},{label:"Institutes",href:"/institutes",children:[{label:"Technology",href:"/technology"}]}]}]}/>);
 await user.click(screen.getByRole('button',{name:'Show Academics menu'}));
 expect(screen.getByRole('link',{name:'Informatics'}).getAttribute('href')).toBe('/informatics');
 expect(screen.getByRole('link',{name:'View all institutes'}).getAttribute('href')).toBe('/institutes');
 expect(screen.getByText('Programmes and courses.')).toBeTruthy();
 expect(screen.getByText('Faculty colleges.')).toBeTruthy();
});

it('keeps menu item descriptions, presentation and images from public delivery payloads',()=>{
 const image='/api/v1/site-context/media/11111111-1111-4111-8111-111111111111/?variant=display';
 const parsed=menusFromResponse(200,{locations:{header:[{label:'Academics',href:'/academics',description:'Study with us.',children:[{label:'Colleges',href:'/colleges',description:'Column copy.',presentation:'featured',image,children:[{label:'Informatics',href:'/informatics'}]}]}]}});
 expect(parsed.header[0]?.description).toBe('Study with us.');
 expect(parsed.header[0]?.children?.[0]?.description).toBe('Column copy.');
 expect(parsed.header[0]?.children?.[0]?.presentation).toBe('featured');
 expect(parsed.header[0]?.children?.[0]?.image).toBe(image);
});

it('auto-promotes only leaf promo nodes, not populated link groups',()=>{
 const image='/api/v1/site-context/media/11111111-1111-4111-8111-111111111111/?variant=display';
 expect(resolvePresentation({label:'Identity',href:'/about',image,children:[{label:'History',href:'/history'}]})).toBe('links');
 expect(resolvePresentation({label:'Promo',href:'/promo',image})).toBe('featured');
 expect(resolvePresentation({label:'CTA',href:'/cta',description:'Join us.'})).toBe('cta');
 expect(resolvePresentation({label:'Forced',href:'/x',presentation:'featured',children:[{label:'A',href:'/a'}]})).toBe('featured');
});

it('exposes a top-level destination beside the disclosure control',async()=>{
 const user=userEvent.setup();render(<SiteNavigation label="Primary" dropdown items={header}/>);
 expect(screen.getByRole('link',{name:'Department'}).getAttribute('href')).toBe('/about');
 await user.click(screen.getByRole('button',{name:'Show Department menu'}));
 expect(screen.getByRole('region',{name:'Department links'})).toBeTruthy();
});


it('skips unavailable root labels when moving between top-level controls',async()=>{
 const user=userEvent.setup();render(<SiteNavigation label="Primary" dropdown items={[...header,{label:"News",href:"/posts"}]}/>);
 screen.getByRole('button',{name:'Show Department menu'}).focus();await user.keyboard('{ArrowRight}');
 expect(document.activeElement).toBe(screen.getByRole('link',{name:'News'}));
});


function fiveSubmenus() {
 let node={label:'Level 5',href:'/level-5',children:[] as any[]};
 for(let level=4;level>=0;level--)node={label:level===0?'Academics':`Level ${level}`,href:`/level-${level}`,children:[node]};
 return [node];
}
it('preserves five submenu levels and opens deep desktop branches by keyboard',async()=>{
 const user=userEvent.setup();
 const nodes=menusFromResponse(200,{locations:{header:fiveSubmenus()}}).header;
 render(<SiteNavigation label="Deep desktop" dropdown items={nodes}/>);
 await user.click(screen.getByRole('button',{name:'Show Academics menu'}));
 for(const level of [2,3,4]){
  const toggle=screen.getByRole('button',{name:`Show Level ${level} submenu`});
  toggle.focus();await user.keyboard('{Enter}');expect(toggle.getAttribute('aria-expanded')).toBe('true');
 }
 const leaf=screen.getByRole('link',{name:'Level 5'});expect(leaf.getAttribute('href')).toBe('/level-5');
 leaf.focus();await user.keyboard('{Escape}');
 expect(document.activeElement).toBe(screen.getByRole('button',{name:'Show Level 4 submenu'}));
});
it('collapses utility links and a quick action into the mobile drawer',async()=>{
 const user=userEvent.setup();
 render(<SiteNavigation label="Compact header" items={[{label:'Primary',href:'/primary'}]} mobile drawerSections={[{label:'Site utility',items:[{label:'Jobs',href:'/jobs'}]},{label:'Quick links',items:[],action:{label:'Apply now',href:'/apply'}}]}/>);
 const open=screen.getByRole('button',{name:'Open compact header'});
 expect(open.getAttribute('aria-expanded')).toBe('false');
 await user.click(open);
 await waitFor(()=>expect(document.querySelector('.MuiDrawer-paper')).toBeTruthy());
 const drawer=within(document.querySelector('.MuiDrawer-paper') as HTMLElement);
 expect(drawer.getByRole('navigation',{name:'Site utility'}).textContent).toContain('Jobs');
 expect(drawer.getByRole('link',{name:'Apply now'}).getAttribute('href')).toBe('/apply');
 expect(drawer.getByRole('heading',{name:'Site utility'})).toBeTruthy();
});

it('allows all five submenu levels in the mobile drawer without unsafe links',async()=>{
 const user=userEvent.setup();render(<SiteNavigation label="Deep mobile" mobile items={fiveSubmenus()}/>);
 await user.click(screen.getByRole('button',{name:'Open deep mobile'}));
 await waitFor(()=>expect(document.querySelector('.MuiDrawer-paper')).toBeTruthy());
 const drawer=within(document.querySelector('.MuiDrawer-paper') as HTMLElement);
 for(const label of ['Academics','Level 1','Level 2','Level 3','Level 4'])await user.click(drawer.getByRole('button',{name:label}));
 expect(drawer.getByRole('link',{name:'Level 5'}).getAttribute('href')).toBe('/level-5');
 await user.keyboard('{Escape}');expect(drawer.getByRole('button',{name:'Level 4'}).getAttribute('aria-expanded')).toBe('false');
});

describe('mega menu standards', () => {
  const mega = [{
    label: 'Academics',
    href: '/academics',
    children: [
      { label: 'Programmes', href: '/academics', children: [
        { label: 'Undergraduate', href: '/academics/ug' },
        { label: 'Graduate', href: '/academics/grad' },
      ]},
      { label: 'Courses', href: '/academics', children: [
        { label: 'Catalogue', href: '/academics/courses' },
      ]},
      { label: 'Staff directory', href: '/staff' },
    ],
  }];

  it('opens a column-sized mega panel with columns and leaf destinations', async () => {
    const user = userEvent.setup();
    render(<SiteNavigation label="Primary" dropdown items={mega} />);
    expect(screen.getByRole('link', { name: 'Academics' }).getAttribute('href')).toBe('/academics');
    await user.click(screen.getByRole('button', { name: 'Show Academics menu' }));
    const panel = screen.getByRole('region', { name: 'Academics links' });
    expect(panel.getAttribute('data-mega')).toBe('true');
    expect(panel.getAttribute('data-mega-columns')).toBe('3');
    expect(panel.getAttribute('style') ?? '').not.toMatch(/100vw/);
    expect(screen.queryByRole('link', { name: 'Overview' })).toBeNull();
    expect(screen.queryByText('ACADEMICS')).toBeNull();
    expect(screen.getByRole('link', { name: 'Undergraduate' }).getAttribute('href')).toBe('/academics/ug');
    expect(screen.getByRole('link', { name: 'Catalogue' }).getAttribute('href')).toBe('/academics/courses');
    expect(screen.getByRole('link', { name: 'Staff directory' }).getAttribute('href')).toBe('/staff');
    expect(screen.getByText('Programmes')).toBeTruthy();
    expect(screen.getByText('Courses')).toBeTruthy();
  });

  it('keeps image+children groups as link columns unless presentation is featured', async () => {
    const user = userEvent.setup();
    const withImage = [{
      ...mega[0]!,
      children: [
        {
          label: 'Programmes',
          href: '/academics',
          description: 'Column note.',
          image: '/api/v1/site-context/media/11111111-1111-4111-8111-111111111111/?variant=display',
          children: [{ label: 'Undergraduate', href: '/academics/ug' }],
        },
      ],
    }];
    const { container } = render(<SiteNavigation label="Primary" dropdown items={withImage} />);
    await user.click(screen.getByRole('button', { name: 'Show Academics menu' }));
    expect(container.querySelector('[data-mega-card="featured"]')).toBeNull();
    expect(container.querySelector('[data-mega-card="links"]')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Undergraduate' })).toBeTruthy();
    expect(screen.getByText('Column note.')).toBeTruthy();
  });

  it('renders a featured image card for explicit presentation or image-only leaves', async () => {
    const user = userEvent.setup();
    const withFeatured = [{
      label: 'About',
      href: '/about',
      children: [
        { label: 'Identity', href: '/about/identity', children: [{ label: 'History', href: '/about/history' }] },
        {
          label: 'Campus community',
          href: '/campus',
          description: 'Life on campus',
          presentation: 'featured',
          image: '/api/v1/site-context/media/11111111-1111-4111-8111-111111111111/?variant=display',
        },
      ],
    }];
    const { container } = render(<SiteNavigation label="Primary" dropdown items={withFeatured} />);
    await user.click(screen.getByRole('button', { name: 'Show About menu' }));
    expect(container.querySelector('[data-mega-card="featured"]')).toBeTruthy();
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      '/api/v1/site-context/media/11111111-1111-4111-8111-111111111111/?variant=display',
    );
    expect(screen.getByRole('heading', { name: 'Life on campus' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Learn more/i }).getAttribute('href')).toBe('/campus');
  });

  it('renders a CTA card for presentation=cta columns', async () => {
    const user = userEvent.setup();
    const withCta = [{
      label: 'Research',
      href: '/research',
      children: [
        { label: 'Institutes', href: '/research/institutes', children: [{ label: 'Labs', href: '/research/labs' }] },
        {
          label: 'Research and Innovation',
          href: '/research/about',
          description: 'Discover our research initiatives.',
          presentation: 'cta',
        },
      ],
    }];
    const { container } = render(<SiteNavigation label="Primary" dropdown items={withCta} />);
    await user.click(screen.getByRole('button', { name: 'Show Research menu' }));
    expect(container.querySelector('[data-mega-card="cta"]')).toBeTruthy();
    expect(screen.getByText('Discover our research initiatives.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Learn more/i }).getAttribute('href')).toBe('/research/about');
  });

  it('omits description copy when editors leave description blank', async () => {
    const user = userEvent.setup();
    render(<SiteNavigation label="Primary" dropdown items={mega} />);
    await user.click(screen.getByRole('button', { name: 'Show Academics menu' }));
    expect(screen.queryByText(/University identity/i)).toBeNull();
    expect(screen.queryByText(/Who we are/i)).toBeNull();
    expect(screen.queryByText(/Programmes, courses, and academic pathways/i)).toBeNull();
  });

  it('renders optional descriptions only when provided on nodes', async () => {
    const user = userEvent.setup();
    const withCopy = [{
      ...mega[0]!,
      description: 'Editor-authored panel intro.',
      children: [
        { label: 'Programmes', href: '/academics', description: 'Column note.', children: [
          { label: 'Undergraduate', href: '/academics/ug' },
        ]},
      ],
    }];
    render(<SiteNavigation label="Primary" dropdown items={withCopy} />);
    await user.click(screen.getByRole('button', { name: 'Show Academics menu' }));
    expect(screen.getByText('Editor-authored panel intro.')).toBeTruthy();
    expect(screen.getByText('Column note.')).toBeTruthy();
    expect(screen.queryByText('ACADEMICS')).toBeNull();
  });

  it('uses hover intent before opening and closes after leave delay', async () => {
    const user = userEvent.setup();
    render(<SiteNavigation label="Primary" dropdown items={[...mega, { label: 'News', href: '/posts' }]} />);
    const trigger = screen.getByRole('button', { name: 'Show Academics menu' });
    await user.hover(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('true'));
    await user.unhover(trigger);
    await waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('false'));
  });

  it('chunks flat mega menus with many leaves into columns', async () => {
    const user = userEvent.setup();
    const flat = [{
      label: 'Services',
      href: '/services',
      children: Array.from({ length: 8 }, (_, index) => ({ label: `Service ${index + 1}`, href: `/services/${index + 1}` })),
    }];
    render(<SiteNavigation label="Primary" dropdown items={flat} />);
    await user.click(screen.getByRole('button', { name: 'Show Services menu' }));
    const panel = screen.getByRole('region', { name: 'Services links' });
    expect(panel.getAttribute('data-mega')).toBe('true');
    expect(panel.getAttribute('data-mega-columns')).toBe('2');
    expect(getComputedStyle(panel).overflowX).toBe('clip');
    expect(screen.getByRole('link', { name: 'Service 1' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Service 8' })).toBeTruthy();
  });

  it('clips horizontal overflow on disclosure panels so scrollbars do not catch', async () => {
    const user = userEvent.setup();
    render(<SiteNavigation label="Primary" dropdown items={mega} />);
    await user.click(screen.getByRole('button', { name: 'Show Academics menu' }));
    const panel = screen.getByRole('region', { name: 'Academics links' });
    expect(getComputedStyle(panel).overflowX).toBe('clip');
    expect(getComputedStyle(panel).overflowY).toBe('auto');
  });
});
