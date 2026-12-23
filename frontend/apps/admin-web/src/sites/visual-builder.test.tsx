import {fireEvent,render,screen,waitFor,within,act} from "@/test/render";
import userEvent from "@testing-library/user-event";
import {beforeEach,describe,it,expect,vi} from "vitest";
import type {SitePageRecord} from "@/app/sites/page-actions";
import type {ActionResult} from "@/organizations/contract";
import {starterLayout} from "./visual-builder-model";

const {load,save,push,replace,preview,transition,listTemplates,createTemplate,insertTemplate}=vi.hoisted(()=>({load:vi.fn(),save:vi.fn(),push:vi.fn(),replace:vi.fn(),preview:vi.fn(),transition:vi.fn(),listTemplates:vi.fn(),createTemplate:vi.fn(),insertTemplate:vi.fn()}));
const { readSiteTheme }=vi.hoisted(()=>({readSiteTheme:vi.fn(async()=>({ok:true,data:{data:{id:11,configuration:{presentation:{theme:"institutional"}}}}}))}));
vi.mock("@/app/sites/actions",()=>({getSite:readSiteTheme}));
vi.mock("@/app/sites/page-actions",()=>({
  getSiteVisualDraft:load,saveSiteVisualDraft:save,
  getSitePagePreview:preview,transitionSitePage:transition,
  listSiteSectionTemplates:listTemplates,createSiteSectionTemplate:createTemplate,insertSiteSectionTemplate:insertTemplate,
}));
vi.mock("next/navigation",()=>({useRouter:()=>({push,replace}),usePathname:()=>"/sites/11/admin/pages",useParams:()=>({pageId:"00000000-0000-4000-8000-000000000001"})}));
vi.mock("next/link",()=>({default:({children,href,...props}:React.ComponentProps<"a">)=><a href={href} {...props}>{children}</a>}));
vi.mock("@/sites/media-picker",()=>({MediaPickerDialog:()=>null}));
import {VisualBuilder} from "./visual-builder";
import VisualBuilderPage from "@/app/sites/[id]/admin/pages/[pageId]/builder/page";
import {SiteAdminFrame} from "./site-admin-frame";

const id="00000000-0000-4000-8000-000000000001";
const other="00000000-0000-4000-8000-000000000002";
const props={siteId:11,siteName:"Informatics",pageId:id,builderEnabled:true,permissions:["content.pages.view","content.pages.update"]};
function record(values:Partial<SitePageRecord>={}):SitePageRecord{return {
  id,site:11,title:"Admissions",slug:"admissions",path:"/admissions",parent:null,status:"DRAFT",visibility:"PUBLIC",locale:"en-us",is_homepage:false,created_by:7,
  updated_at:"2026-11-12T00:00:00Z",blocks:[],seo:{},metadata:{visual_layout:{schema_version:1,rows:[]}},etag:'"revision-1"',revision_number:1,available_actions:["submit"],...values,
};}
const fail=(status:number)=>({ok:false,error:{status,code:"api_error",message:"Request failed.",details:null,requestId:null}});
function heroLayout(showTitle:boolean, level:1|2){
  return {schema_version:1,settings:{show_title:showTitle},rows:[{id:"row",type:"section",ratios:[100],columns:[{id:"column",type:"column",children:[{id:"hero",type:"hero_image",props:{asset_id:"00000000-0000-4000-8000-000000000001",alt:"Campus",title:"Welcome",layout:"split",heading_level:level}}]}]}]};
}
beforeEach(()=>{vi.clearAllMocks();load.mockResolvedValue({ok:true,data:record()});save.mockResolvedValue({ok:true,data:record({etag:'"revision-2"',revision_number:2})});preview.mockResolvedValue({ok:true,data:{revision_id:1,revision_number:1,content_hash:"abc",status:"DRAFT",approval_id:null,reviewed_revision_id:null,approved_revision_id:null,page:{title:"Admissions",path:"/admissions",site:11,blocks:[],metadata:{},seo:{}},etag:'"preview-1"'}});transition.mockResolvedValue({ok:true,data:record({status:"IN_REVIEW",etag:'"revision-3"',revision_number:3,available_actions:["approve","reject"]})});listTemplates.mockResolvedValue({ok:true,data:[]});createTemplate.mockResolvedValue({ok:true,data:{id:"tmpl-1",site:11,name:"Band",status:"ACTIVE",schema_version:1,version:1,section:{id:"row",type:"section",ratios:[100],columns:[]},created_at:"2026-11-12T00:00:00Z",updated_at:"2026-11-12T00:00:00Z"}});insertTemplate.mockResolvedValue({ok:true,data:record({etag:'"revision-2"',revision_number:2})});});

// Full-workspace interaction tests drive a large tree through userEvent and
// routinely run close to the global 20 s limit on shared CI/dev containers.
describe("Visual Builder workspace",{timeout:60_000},()=>{
  it("uses the Site public theme for the canvas independently of admin chrome",async()=>{
    readSiteTheme.mockResolvedValueOnce({ok:true,data:{data:{id:11,configuration:{presentation:{theme:"high-contrast"}}}}});
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    const view=render(<VisualBuilder {...props}/>);
    await screen.findByRole("region",{name:"Live Page canvas"});
    await waitFor(()=>expect(getComputedStyle(view.container.querySelector("[data-builder-public-theme]")!).backgroundColor).toBe("rgb(0, 0, 0)"));
  });
  it("keeps the selected device layout width while fitting a narrow workspace",async()=>{
    const clientWidth=vi.spyOn(HTMLElement.prototype,"clientWidth","get").mockReturnValue(640);
    vi.stubGlobal("ResizeObserver",class { observe(){} disconnect(){} });
    try {
      load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
      const user=userEvent.setup();
      render(<VisualBuilder {...props}/>);
      const canvas=await screen.findByRole("region",{name:"Live Page canvas"});
      await waitFor(()=>expect(getComputedStyle(canvas).width).toBe("1280px"));
      expect(canvas.getAttribute("data-preview-scale")).toBe("0.5");
      await user.click(screen.getByRole("button",{name:"Mobile"}));
      await waitFor(()=>expect(getComputedStyle(canvas).width).toBe("390px"));
      expect(canvas.getAttribute("data-preview-scale")).toBe("1");
    } finally {
      clientWidth.mockRestore();
      vi.unstubAllGlobals();
    }
  });
  it("mounts the actual Page route inside Site Administration and guards disabled/view-only direct navigation",async()=>{
    const site={id:11,name:"Informatics",code:"CI",status:"ACTIVE" as const};
    const view=render(<SiteAdminFrame site={site} enabledModuleCodes={[]} permissions={props.permissions}><VisualBuilderPage/></SiteAdminFrame>);
    expect(screen.getByText("Visual Builder is not enabled for this Site.")).toBeTruthy();
    view.rerender(<SiteAdminFrame site={site} enabledModuleCodes={["PAGES"]} permissions={props.permissions}><VisualBuilderPage/></SiteAdminFrame>);
    expect(screen.getByText("Visual Builder is not enabled for this Site.")).toBeTruthy();
    view.rerender(<SiteAdminFrame site={site} enabledModuleCodes={["VISUAL_BUILDER"]} permissions={["content.pages.view"]}><VisualBuilderPage/></SiteAdminFrame>);
    expect(screen.getByText(/do not have permission to open Visual Builder/)).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
    view.rerender(<SiteAdminFrame site={site} enabledModuleCodes={["VISUAL_BUILDER"]} permissions={props.permissions}><VisualBuilderPage/></SiteAdminFrame>);
    expect(await screen.findByRole("heading",{name:"Admissions"})).toBeTruthy();
    expect(load).toHaveBeenCalledWith(11,id);
  });
  it("blocks unavailable, disabled, unauthorized and invalid direct contexts before loading a Page",()=>{
    const view=render(<VisualBuilder {...props} builderEnabled={null}/>);
    expect(screen.getByRole("status").textContent).toContain("availability");
    view.rerender(<VisualBuilder {...props} builderEnabled={false}/>);
    expect(screen.getByRole("alert").textContent).toContain("turned off");
    view.rerender(<VisualBuilder {...props} permissions={["content.pages.view"]}/>);
    expect(screen.getByRole("alert").textContent).toContain("do not have access");
    view.rerender(<VisualBuilder {...props} pageId="bad-id"/>);
    expect(screen.getByRole("alert").textContent).toContain("invalid");
    expect(load).not.toHaveBeenCalled();
  });
  it("renders loading, empty and initial keyboard focus with explicit Page and Site context",async()=>{
    render(<VisualBuilder {...props}/>);
    expect(screen.getByRole("status").textContent).toContain("Loading Visual Builder");
    expect(await screen.findByText("Start composing your Page")).toBeTruthy();
    const title=screen.getByRole("heading",{name:"Admissions"});
    await waitFor(()=>expect(document.activeElement).toBe(title));
    expect(screen.getByText("Informatics · Revision 1 · DRAFT")).toBeTruthy();
    expect((screen.getByRole("button",{name:"Save draft"}) as HTMLButtonElement).disabled).toBe(true);
  });
  it("searches the approved picker, supports arrow/Enter selection and restores invoking focus",async()=>{
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Add your first row"}));
    await user.click(screen.getByText("Row layout controls"));
    const trigger=screen.getByRole("button",{name:"Add widget to row 1 column 1"});
    await user.click(trigger);
    const dialog=await screen.findByRole("dialog",{name:/Choose a widget/});
    expect(within(dialog).getByRole("button",{name:/^All \([0-9]+\)$/})).toBeTruthy();
    await user.type(within(dialog).getByRole("textbox",{name:"Search widgets"}),"Slider");
    expect(within(dialog).getByRole("button",{name:"Media & sliders (2)"})).toBeTruthy();
    const image=within(dialog).getByRole("button",{name:/Image Slider Media & sliders/});
    image.focus();await user.keyboard("{ArrowRight}");
    expect(document.activeElement?.textContent).toContain("Layout Slider");
    await user.keyboard("{Enter}");
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(()=>expect(document.activeElement).toBe(trigger));
    await user.click(screen.getByRole("tab",{name:"Structure"}));
    const outline=screen.getByRole("navigation",{name:"Nested layout outline"});
    await user.click(within(outline).getByRole("button",{name:/Select Headline/}));
    expect((within(screen.getByRole("complementary",{name:"Widget inspector"})).getByRole("textbox",{name:"Text"}) as HTMLInputElement).value).toBe("Slide headline");
  });
  it("provides a meaningful empty palette search and Escape restores focus",async()=>{
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Add your first row"}));
    await user.click(screen.getByText("Row layout controls"));
    const trigger=screen.getByRole("button",{name:"Add widget to row 1 column 1"});await user.click(trigger);
    const dialog=await screen.findByRole("dialog",{name:/Choose a widget/});
    const search=within(dialog).getByRole("textbox",{name:"Search widgets"});
    fireEvent.change(search,{target:{value:"Statistics"}});
    expect(within(dialog).getByRole("button",{name:/Feature \/ Content Showcase/})).toBeTruthy();
    fireEvent.change(search,{target:{value:"not-a-widget"}});
    expect(within(dialog).getByText("No widgets match your search.")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(()=>expect(document.activeElement).toBe(trigger));
  });
  it("exposes Widgets and Structure docks with canvas viewport chrome",async()=>{
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await screen.findByRole("heading",{name:"Admissions"});
    expect(screen.getByRole("tab",{name:"Widgets",selected:true})).toBeTruthy();
    expect(screen.getByRole("group",{name:"Canvas viewport"})).toBeTruthy();
    expect(screen.getByRole("button",{name:"Desktop",pressed:true})).toBeTruthy();
    await user.click(screen.getByRole("button",{name:"Tablet"}));
    expect(screen.getByRole("button",{name:"Tablet",pressed:true})).toBeTruthy();
    await user.click(screen.getByRole("tab",{name:"Structure"}));
    expect(screen.getByRole("navigation",{name:"Nested layout outline"})).toBeTruthy();
    await user.click(screen.getByRole("tab",{name:"Widgets"}));
    expect(screen.getByRole("textbox",{name:"Search widgets"})).toBeTruthy();
  });
  it("saves the complete valid tree with the last loaded ETag and reports conflicts without losing edits",async()=>{
    save.mockResolvedValue(fail(409));const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Use sample starter"}));
    await user.click(screen.getByRole("button",{name:"Save draft"}));
    await waitFor(()=>expect(save).toHaveBeenCalledWith(11,id,'"revision-1"',expect.objectContaining({schema_version:1,rows:expect.any(Array)})));
    expect(await screen.findByText(/Someone saved a newer draft/)).toBeTruthy();
    expect(screen.getByText("Welcome to your Site")).toBeTruthy();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(screen.getByRole("button",{name:"Reload saved draft"})).toBeTruthy();
    expect(screen.getByRole("button",{name:"Use saved version"})).toBeTruthy();
  });
  it("keeps local edits on conflict and lets Reload refresh the ETag for reconciliation",async()=>{
    save.mockResolvedValueOnce(fail(409));
    load.mockResolvedValueOnce({ok:true,data:record()}).mockResolvedValueOnce({ok:true,data:record({etag:'"revision-9"',revision_number:9,metadata:{visual_layout:{schema_version:1,rows:[]}}})});
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Use sample starter"}));
    await user.click(screen.getByRole("button",{name:"Save draft"}));
    expect(await screen.findByRole("button",{name:"Reload saved draft"})).toBeTruthy();
    await user.click(screen.getByRole("button",{name:"Reload saved draft"}));
    expect(await screen.findByText(/Saved draft reloaded/)).toBeTruthy();
    expect(screen.getByText("Welcome to your Site")).toBeTruthy();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    save.mockResolvedValueOnce({ok:true,data:record({etag:'"revision-10"',revision_number:10,metadata:{visual_layout:starterLayout()}})});
    await user.click(screen.getByRole("button",{name:"Save draft"}));
    await waitFor(()=>expect(save).toHaveBeenLastCalledWith(11,id,'"revision-9"',expect.objectContaining({schema_version:1})));
  });
  it("warns before discarding unsaved edits when leaving the builder",async()=>{
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Use sample starter"}));
    await user.click(screen.getByRole("button",{name:"Back to Pages"}));
    const dialog=await screen.findByRole("dialog",{name:"Discard unsaved changes?"});
    expect(within(dialog).getByText("Discard unsaved visual draft changes?")).toBeTruthy();
    await user.click(within(dialog).getByRole("button",{name:"Cancel"}));
    expect(push).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button",{name:"Back to Pages"}));
    await user.click(within(await screen.findByRole("dialog",{name:"Discard unsaved changes?"})).getByRole("button",{name:"Discard"}));
    expect(push).toHaveBeenCalledWith(`/sites/11/admin/pages`);
  });
  it("never writes a published Page just to preview edits",async()=>{
    load.mockResolvedValue({ok:true,data:record({status:"PUBLISHED"})});
    const replace=vi.fn();
    const open=vi.spyOn(window,"open").mockReturnValue({opener:null,location:{replace},close:vi.fn()} as unknown as Window);
    vi.stubGlobal("BroadcastChannel",class {close(){}});
    try {
      const user=userEvent.setup();
      render(<VisualBuilder {...props}/>);
      await user.click(await screen.findByRole("button",{name:"Use sample starter"}));
      await user.click(screen.getByRole("button",{name:"Preview in new tab"}));
      expect(replace).toHaveBeenCalledWith(expect.stringContaining("&local="));
      expect(save).not.toHaveBeenCalled();
    } finally {open.mockRestore();vi.unstubAllGlobals();}
  });
  it('saves current edits and opens a revision-bound preview in a new tab',async()=>{
    const replace=vi.fn();
    const target={opener:null,location:{replace},close:vi.fn()};
    const openWindow=vi.spyOn(window,'open').mockReturnValue(target as unknown as Window);
    try {
      const user=userEvent.setup();render(<VisualBuilder {...props}/>);
      await user.click(await screen.findByRole('button',{name:'Use sample starter'}));
      await user.click(screen.getByRole('button',{name:'Preview in new tab'}));
      await waitFor(()=>expect(replace).toHaveBeenCalledWith(`/admin/sites/11/admin/pages/${id}/preview?revision=2`));
      expect(save).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(target.close).not.toHaveBeenCalled();
    } finally {openWindow.mockRestore();}
  });
  it('keeps the editor and closes the preview tab when saving conflicts',async()=>{
    const target={opener:null,location:{replace:vi.fn()},close:vi.fn()};
    const openWindow=vi.spyOn(window,'open').mockReturnValue(target as unknown as Window);
    save.mockResolvedValueOnce(fail(409));
    try {
      const user=userEvent.setup();render(<VisualBuilder {...props}/>);
      await user.click(await screen.findByRole('button',{name:'Use sample starter'}));
      await user.click(screen.getByRole('button',{name:'Preview in new tab'}));
      await waitFor(()=>expect(target.close).toHaveBeenCalled());
      expect(target.location.replace).not.toHaveBeenCalled();
      expect(screen.getByText('Unsaved changes')).toBeTruthy();
    } finally {openWindow.mockRestore();}
  });
  it("offers server-advertised workflow actions after a saved draft and reports authoritative status",async()=>{
    save.mockImplementation(async(_site:number,_id:string,_etag:string,tree:unknown)=>({ok:true,data:record({metadata:{visual_layout:tree},etag:'"revision-2"',revision_number:2,available_actions:["submit"]})}));
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Use sample starter"}));
    expect((screen.getByRole("button",{name:/Submit Admissions for review/}) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button",{name:"Save draft"}));
    expect(await screen.findByText(/Visual draft saved/)).toBeTruthy();
    await user.click(screen.getByRole("button",{name:/Submit Admissions for review/}));
    const dialog=await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button",{name:/Confirm|Submit/i}));
    expect(await screen.findByText(/Done. The page is now in review/)).toBeTruthy();
    expect(transition).toHaveBeenCalledWith(11,id,"submit","",'"revision-2"');
    expect(screen.getByText(/Revision 3 · IN_REVIEW/)).toBeTruthy();
    expect(screen.getByText("Review revision")).toBeTruthy();
  });
  it("returns to the live Page after publishing its working draft",async()=>{
    const livePageId="00000000-0000-4000-8000-000000000003";
    load.mockResolvedValue({ok:true,data:record({
      status:"APPROVED",
      metadata:{},
      draft_of:livePageId,
      available_actions:["publish"],
    })});
    transition.mockResolvedValue({ok:true,data:record({
      status:"ARCHIVED",
      metadata:{},
      draft_of:livePageId,
      available_actions:[],
    })});
    const user=userEvent.setup();
    render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Publish Admissions"}));
    const dialog=await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button",{name:"Confirm publish"}));
    await waitFor(()=>expect(replace).toHaveBeenCalledWith(
      `/sites/11/admin/pages/${livePageId}/builder`,
    ));
    expect(push).not.toHaveBeenCalled();
  });
  it("uses the canonical saved tree/revision and keeps local undo distinct from CMS history",async()=>{
    save.mockImplementation(async(_site:number,_id:string,_etag:string,tree:unknown)=>({ok:true,data:record({metadata:{visual_layout:tree},etag:'"revision-2"',revision_number:2})}));
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Use sample starter"}));
    await user.click(screen.getByText("Row layout controls"));
    await user.click(screen.getByRole("button",{name:"Move row 2 up"}));
    await user.click(screen.getByRole("button",{name:"Save draft"}));
    expect(await screen.findByText("Visual draft saved. The public revision is unchanged.")).toBeTruthy();
    expect(screen.getByText(/Revision 2/)).toBeTruthy();
    await user.click(screen.getByRole("button",{name:"Undo"}));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("undo and redo restore layout order and selection, and a divergent edit clears redo",async()=>{
    const user=userEvent.setup(),tree=starterLayout();load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:tree}})});
    const {container}=render(<VisualBuilder {...props}/>);
    const ids=tree.rows.map(row=>row.id);
    const order=()=>Array.from(container.querySelectorAll("[data-node-id]")).map(node=>node.getAttribute("data-node-id")).filter(id=>ids.includes(id!));
    await user.click(await screen.findByRole("tab",{name:"Structure"}));
    await user.click((await screen.findAllByRole("button",{name:/Select Headline/}))[0]!);
    expect((await screen.findByRole("textbox",{name:"Text"}) as HTMLInputElement).value).toBe("Welcome to your Site");
    fireEvent.click(screen.getByText("Row layout controls"));
    await waitFor(()=>expect(order()).toEqual(ids));
    fireEvent.click(screen.getByRole("button",{name:"Move row 2 up"}));
    await waitFor(()=>expect(order()).toEqual([ids[1],ids[0],...ids.slice(2)]));
    fireEvent.click(screen.getByRole("button",{name:"Undo"}));
    await waitFor(()=>expect(order()).toEqual(ids));
    expect((screen.getByRole("button",{name:"Redo"}) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button",{name:"Redo"}));
    await waitFor(()=>expect(order()).toEqual([ids[1],ids[0],...ids.slice(2)]));
    fireEvent.click(screen.getByRole("button",{name:"Undo"}));
    await waitFor(()=>expect(order()).toEqual(ids));
    fireEvent.click(screen.getAllByRole("button",{name:"Add row"})[0]!);
    expect((screen.getByRole("button",{name:"Redo"}) as HTMLButtonElement).disabled).toBe(true);
  });
  it("keeps Ctrl+Z for the builder outside inspector fields and clears history on Page switch",async()=>{
    const user=userEvent.setup();load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    const view=render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByText("Row layout controls"));
    await user.click(screen.getByRole("button",{name:"Move row 2 up"}));
    expect((screen.getByRole("button",{name:"Undo"}) as HTMLButtonElement).disabled).toBe(false);
    await user.click(await screen.findByRole("tab",{name:"Structure"}));
    await user.click((await screen.findAllByRole("button",{name:/Select Headline/}))[0]!);
    const field=screen.getByRole("textbox",{name:"Text"});
    await user.click(field);
    await user.keyboard("{Control>}z{/Control}");
    expect((screen.getByRole("button",{name:"Undo"}) as HTMLButtonElement).disabled).toBe(false);
    screen.getByRole("button",{name:"Undo"}).focus();
    await user.keyboard("{Control>}z{/Control}");
    expect((screen.getByRole("button",{name:"Undo"}) as HTMLButtonElement).disabled).toBe(true);
    load.mockResolvedValue({ok:true,data:record({site:22,id:other,title:"Medicine Page",metadata:{visual_layout:starterLayout()}})});
    view.rerender(<VisualBuilder {...props} siteId={22} siteName="Medicine" pageId={other}/>);
    expect(await screen.findByRole("heading",{level:2,name:"Medicine Page"})).toBeTruthy();
    expect((screen.getByRole("button",{name:"Undo"}) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button",{name:"Redo"}) as HTMLButtonElement).disabled).toBe(true);
  });
  it("ignores late Page results and clears selection, picker, focus mode and inspector on Site/Page changes",async()=>{
    const user=userEvent.setup();load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    const view=render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("tab",{name:"Structure"}));
    await user.click((await screen.findAllByRole("button",{name:/Select Headline/}))[0]!);
    expect(screen.getByRole("textbox",{name:"Text"})).toBeTruthy();
    await user.click(screen.getByRole("button",{name:"Focus mode"}));
    await user.click(screen.getByText("Row layout controls"));
    await user.click(screen.getByRole("button",{name:"Add widget to row 1 column 1"}));
    expect(await screen.findByRole("dialog",{name:/Choose a widget/})).toBeTruthy();
    let resolve!:(value:ActionResult<SitePageRecord>)=>void;
    load.mockImplementationOnce(()=>new Promise<ActionResult<SitePageRecord>>(done=>{resolve=done;}));
    view.rerender(<VisualBuilder {...props} pageId={other}/>);
    expect(screen.queryByRole("textbox",{name:"Text"})).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    load.mockResolvedValue({ok:true,data:record({site:22,id:other,title:"Medicine Page"})});
    view.rerender(<VisualBuilder {...props} siteId={22} siteName="Medicine" pageId={other}/>);
    expect(await screen.findByRole("heading",{name:"Medicine Page"})).toBeTruthy();
    await act(async()=>resolve({ok:true,data:record({id:other,title:"Late Informatics"})}));
    expect(screen.queryByText("Late Informatics")).toBeNull();
    expect(screen.queryByRole("textbox",{name:"Text"})).toBeNull();
    expect(screen.getByText(/Choose a widget on the canvas or in Structure/)).toBeTruthy();
    expect(screen.getByRole("button",{name:"Focus mode"})).toBeTruthy();
  });
  it("shows backend denial and retryable transport errors without exposing a former canvas",async()=>{
    load.mockResolvedValue(fail(403));const view=render(<VisualBuilder {...props}/>);
    expect(await screen.findByText(/not available for visual editing/)).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Retry"})).toBeNull();
    load.mockResolvedValue(fail(503));view.rerender(<VisualBuilder {...props} pageId={other}/>);
    fireEvent.click(await screen.findByRole("button",{name:"Retry"}));
    expect(load).toHaveBeenCalledWith(11,other);
  });
  it("edits a published Page in place in the Visual Builder",async()=>{
    load.mockResolvedValue({ok:true,data:record({status:"PUBLISHED",metadata:{visual_layout:starterLayout()}})});
    render(<VisualBuilder {...props}/>);
    expect(await screen.findByRole("button",{name:"Update live Page"})).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Open working draft"})).toBeNull();
  });
  it("keeps the canvas visible in focus mode and Escape returns to the full workspace",async()=>{
    const user=userEvent.setup();render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("button",{name:"Use sample starter"}));
    await user.click(screen.getByRole("button",{name:"Focus mode"}));
    expect(screen.queryByRole("navigation",{name:"Nested layout outline"})).toBeNull();
    expect(screen.queryByRole("tab",{name:"Widgets"})).toBeNull();
    expect(screen.getByRole("region",{name:"Live Page canvas"})).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("tab",{name:"Widgets"})).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button",{name:"Focus mode"}));
    await user.click(screen.getByRole("tab",{name:"Structure"}));
    expect(screen.getByRole("navigation",{name:"Nested layout outline"})).toBeTruthy();
  });
  it("shows selection chrome actions for the active canvas widget",async()=>{
    const user=userEvent.setup();load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("tab",{name:"Structure"}));
    await user.click((await screen.findAllByRole("button",{name:/Select Headline/}))[0]!);
    expect(screen.getByRole("button",{name:/Canvas delete Headline/})).toBeTruthy();
    expect(screen.getByRole("button",{name:/Canvas duplicate Headline/})).toBeTruthy();
    expect(screen.getByRole("button",{name:/Canvas move Headline up/})).toBeTruthy();
    expect(screen.getByRole("button",{name:/Canvas drag Headline/})).toBeTruthy();
  });
  it("exposes drag handles for Structure and row editor widget reordering",async()=>{
    const user=userEvent.setup();
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    render(<VisualBuilder {...props}/>);
    await screen.findByRole("region",{name:"Live Page canvas"});
    expect(screen.getAllByRole("button",{name:/Drag Headline/}).length).toBeGreaterThan(0);
    expect(screen.getByRole("button",{name:"Drag row 1"})).toBeTruthy();
    await user.click(screen.getByRole("tab",{name:"Structure"}));
    expect(screen.getAllByRole("button",{name:/Drag Headline/}).length).toBeGreaterThan(1);
    expect(screen.getByText(/Drag the handle to reorder|Drop palette widgets/)).toBeTruthy();
  });
  it("makes palette widgets draggable onto the canvas drop targets and shows the automatic page title",async()=>{
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    render(<VisualBuilder {...props}/>);
    const canvas=await screen.findByRole("region",{name:"Live Page canvas"});
    expect(screen.getByTestId("live-canvas-drop-frame")).toBeTruthy();
    expect(getComputedStyle(screen.getByRole("heading",{level:1,name:"Admissions"})).position).not.toBe("absolute");
    expect(screen.getAllByRole("heading",{level:1})).toHaveLength(1);
    const paletteCard=await screen.findByRole("button",{name:/Add Headline\. Drag onto the canvas/});
    expect(paletteCard.getAttribute("draggable")).toBe("true");
    expect(screen.getByText(/Drag onto the live canvas/)).toBeTruthy();
    const transfer={setData:vi.fn(),getData:(type:string)=>type==="text/plain"||type==="application/x-uog-visual-dnd"?"palette:button":"",effectAllowed:"none",dropEffect:"none",types:["text/plain"]};
    fireEvent.dragStart(paletteCard,{dataTransfer:transfer});
    fireEvent.dragOver(canvas,{dataTransfer:transfer});
    fireEvent.drop(canvas,{clientX:12,clientY:12,dataTransfer:transfer});
    await waitFor(()=>expect(screen.getByText(/Button added/i)).toBeTruthy());
  });
  it("blocks save and preview until the Page has exactly one visible H1",async()=>{
    const user=userEvent.setup();
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:heroLayout(true,1)}})});
    render(<VisualBuilder {...props}/>);
    await screen.findByRole("region",{name:"Live Page canvas"});
    await user.click(screen.getByRole("button",{name:"Page settings"}));
    expect(screen.getAllByText(/Page title is shown/i).length).toBeGreaterThan(0);
    expect((screen.getByRole("button",{name:"Save draft"}) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button",{name:"Preview in new tab"}) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button",{name:/Submit Admissions for review/}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.mouseDown(screen.getByRole("combobox",{name:"Content width"}));
    fireEvent.click(await screen.findByRole("option",{name:"Standard · 1120px"}));
    expect((screen.getByRole("button",{name:"Save draft"}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.mouseDown(screen.getByRole("combobox",{name:"Page title"}));
    fireEvent.click(await screen.findByRole("option",{name:"Hide title visually"}));
    await waitFor(()=>expect((screen.getByRole("button",{name:"Save draft"}) as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByRole("button",{name:"Preview in new tab"}) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/Page title is shown/i)).toBeNull();
    expect(screen.getAllByRole("heading",{level:1})).toHaveLength(1);
  });
  it("promotes the first hero to H1 when hiding a Page title",async()=>{
    const user=userEvent.setup();
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:heroLayout(true,2)}})});
    render(<VisualBuilder {...props}/>);
    await screen.findByRole("region",{name:"Live Page canvas"});
    await user.click(screen.getByRole("button",{name:"Page settings"}));
    fireEvent.mouseDown(screen.getByRole("combobox",{name:"Page title"}));
    fireEvent.click(await screen.findByRole("option",{name:"Hide title visually"}));
    await waitFor(()=>expect((screen.getByRole("button",{name:"Save draft"}) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getAllByRole("heading",{level:1})).toHaveLength(1);
    expect(screen.getByRole("heading",{name:"Welcome",level:1})).toBeTruthy();
  });
  it("defaults page width to Standard and warns only when bleed is enabled",async()=>{
    const user=userEvent.setup();
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    render(<VisualBuilder {...props}/>);
    await screen.findByRole("region",{name:"Live Page canvas"});
    await user.click(screen.getByRole("button",{name:"Page settings"}));
    const width=screen.getByRole("combobox",{name:"Content width"});
    expect(width.textContent).toContain("Standard · 1120px");
    expect(screen.getByText(/24 px safe gutter/)).toBeTruthy();
    fireEvent.mouseDown(width);
    fireEvent.click(await screen.findByRole("option",{name:"Full Width · 100%"}));
    const canvas=screen.getByRole("region",{name:"Live Page canvas"});
    expect(canvas.querySelector("[data-page-width]")?.getAttribute("data-page-width")).toBe("full");
    expect(canvas.querySelector("[data-page-gutter]")?.getAttribute("data-page-gutter")).toBe("24px");
    const bleed=screen.getByRole("switch",{name:/Edge-to-edge bleed/}) as HTMLInputElement;
    expect(bleed.checked).toBe(false);
    expect(screen.queryByText(/Bleed removes the 24 px safe gutter/)).toBeNull();
    await user.click(bleed);
    expect(await screen.findByText(/Bleed removes the 24 px safe gutter/)).toBeTruthy();
    expect((screen.getByRole("region",{name:"Live Page canvas"}).querySelector('[data-page-bleed="true"]'))).toBeTruthy();
  });
  it("requires explicit confirmation before hiding the global header and footer",async()=>{
    const user=userEvent.setup();
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    render(<VisualBuilder {...props}/>);
    await screen.findByRole("region",{name:"Live Page canvas"});
    await user.click(screen.getByRole("button",{name:"Page settings"}));
    await screen.findByRole("switch",{name:/Hide the global header and footer/});
    const toggle=()=>screen.getByRole("switch",{name:/Hide the global header and footer/}) as HTMLInputElement;
    expect(toggle().checked).toBe(false);
    await user.click(toggle());
    const dialog=await screen.findByRole("dialog",{name:"Hide the global header and footer?"});
    await user.click(within(dialog).getByRole("button",{name:"Keep header and footer"}));
    await waitFor(()=>expect(screen.queryByRole("dialog",{name:"Hide the global header and footer?"})).toBeNull());
    expect(toggle().checked).toBe(false);
    await user.click(toggle());
    await user.click(within(await screen.findByRole("dialog",{name:"Hide the global header and footer?"})).getByRole("button",{name:"Hide header and footer"}));
    await waitFor(()=>expect(toggle().checked).toBe(true));
    expect(screen.getByText(/Global header and footer are hidden on this Page/)).toBeTruthy();
    const canvas=screen.getByRole("region",{name:"Live Page canvas"});
    expect(canvas.querySelector('[data-page-chrome="none"]')).toBeTruthy();
    expect(within(canvas).getByRole("link",{name:/Site home/})).toBeTruthy();
  });
  it("accepts a palette drop on the empty canvas to create the first section",async()=>{
    render(<VisualBuilder {...props}/>);
    const empty=await screen.findByTestId("builder-empty-dropzone");
    const paletteCard=await screen.findByRole("button",{name:/Add Headline\. Drag onto the canvas/});
    const transfer={setData:vi.fn(),getData:()=>"palette:headline",effectAllowed:"none",dropEffect:"none",types:["text/plain"]};
    fireEvent.dragStart(paletteCard,{dataTransfer:transfer});
    fireEvent.drop(empty,{dataTransfer:transfer});
    await waitFor(()=>expect(screen.getByRole("region",{name:"Live Page canvas"})).toBeTruthy());
    expect(screen.getByText(/Headline added/i)).toBeTruthy();
  });
  it("sets a mobile spacing override, resets it to inherit, and keeps viewport chrome",async()=>{
    const user=userEvent.setup();
    load.mockResolvedValue({ok:true,data:record({metadata:{visual_layout:starterLayout()}})});
    render(<VisualBuilder {...props}/>);
    await user.click(await screen.findByRole("tab",{name:"Structure"}));
    await user.click(await screen.findByRole("button",{name:/Select Row 1/}));
    expect(await screen.findByText("Breakpoint overrides")).toBeTruthy();
    await user.click(await screen.findByLabelText("Mobile spacing"));
    await user.click(await screen.findByRole("option",{name:"Lg"}));
    await waitFor(()=>expect(screen.getByLabelText("Mobile spacing").textContent).toMatch(/Lg/i));
    await waitFor(()=>expect(screen.queryByRole("listbox")).toBeNull());
    await user.click(screen.getByLabelText("Mobile spacing"));
    await user.click(await screen.findByRole("option",{name:"Inherit"}));
    await waitFor(()=>expect(screen.getByLabelText("Mobile spacing").textContent).toMatch(/Inherit/i));
    await user.click(screen.getByRole("button",{name:"Mobile"}));
    expect(screen.getByRole("group",{name:"Canvas viewport"})).toBeTruthy();
  });
});

vi.mock("@/data/read-client", async()=>{const source0=await import("@/app/sites/page-actions");return {loadSitePages:(...args:unknown[])=>(source0.loadSitePages as (...values:unknown[])=>unknown)(...args.slice(0,2)),loadSitePageStatusCounts:(...args:unknown[])=>(source0.loadSitePageStatusCounts as (...values:unknown[])=>unknown)(...args.slice(0,1))};});
