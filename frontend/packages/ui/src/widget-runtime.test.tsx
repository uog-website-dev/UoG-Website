import {render,screen,act,fireEvent} from "@testing-library/react";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import userEvent from "@testing-library/user-event";
import type {WidgetNode,VisualLayout} from "@uog/types";
import {EMPTY_SITE} from "./public-site";
import {PublicSiteBrandingProvider} from "./site-branding";
import {VisualLayoutView} from "./visual-layout";
import {documentsCopy} from "@uog/types";
import {VisualPostProvider} from "./widget-runtime";

const page="00000000-0000-4000-8000-000000000001";
const asset="00000000-0000-4000-8000-000000000002";
const fetchMock=vi.fn();
function layout(widgets:WidgetNode[]):VisualLayout{return {schema_version:1,rows:[{id:"row",type:"section",ratios:[100],columns:[{id:"column",type:"column",children:widgets}]}]};}
function response(site:number,results:unknown[]){return {ok:true,status:200,json:async()=>({site,results})};}
const post={site:11,id:page,title:"Campus news",slug:"campus-news",excerpt:"Campus excerpt",featured_media:`sites/11/assets/${asset}`};
beforeEach(()=>{fetchMock.mockReset();vi.stubGlobal("fetch",fetchMock);});
afterEach(()=>vi.unstubAllGlobals());

describe("Configured widget runtime",()=>{
  it("shows localized loading, failure recovery, and document cards across narrow viewports",async()=>{
    const docLayout=layout([{id:"documents",type:"document_list",props:{categories:[],limit:3,display:"grid",sort:"newest",title:"Official documents"}}]);
    fetchMock.mockRejectedValueOnce(new Error("network failure"));
    fetchMock.mockResolvedValueOnce(response(11,[{id:"doc-1",title:"Policy",description:"Published policy",file_type:"application/pdf",download_url:"/api/v1/site-context/documents/doc-1/file/",require_login_to_download:true}]));
    render(<PublicSiteBrandingProvider site={{...EMPTY_SITE,id:11,languages:["am"]}}><VisualLayoutView siteId={11} pageTitle="Home" viewportWidth={390} layout={docLayout}/></PublicSiteBrandingProvider>);
    expect(await screen.findByText(documentsCopy("am").loadError)).toBeTruthy();
    expect(fetchMock.mock.calls[0]![0]).not.toContain("document_categories=");
    await userEvent.click(screen.getByRole("button",{name:documentsCopy("am").retry}));
    expect((await screen.findByRole("link",{name:/ለማውረድ ይግቡ/})).getAttribute("href")).toBe("/api/v1/site-context/documents/doc-1/file/");
    expect(screen.getByText("Published policy")).toBeTruthy();
  });
  it("localizes the empty Documents state",async()=>{
    fetchMock.mockResolvedValue(response(11,[]));
    render(<PublicSiteBrandingProvider site={{...EMPTY_SITE,id:11,languages:["am"]}}><VisualLayoutView siteId={11} pageTitle="Home" layout={layout([{id:"documents",type:"document_list",props:{categories:[],limit:5,display:"list",sort:"title"}}])}/></PublicSiteBrandingProvider>);
    expect(await screen.findByText(documentsCopy("am").empty)).toBeTruthy();
  });
  it("loads Site title and logo once with same-Site identity data",async()=>{
    fetchMock.mockResolvedValue(response(11,[{name:"Informatics",logo_asset_id:asset,logo_url:"/api/v1/site-context/identity/logo/"}]));
    render(<VisualLayoutView siteId={11} pageTitle="Home" layout={layout([{id:"title",type:"site_title",props:{}},{id:"logo",type:"site_logo",props:{}}])}/>);
    expect(await screen.findByText("Informatics")).toBeTruthy();
    expect(screen.getByRole("img",{name:"Informatics"}).getAttribute("src")).toBe("/api/v1/site-context/identity/logo/");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("renders safe placeholders in catalogue previews without fetching host Site data",()=>{
    render(<VisualLayoutView siteId={null} pageTitle="Home" layout={layout([
      {id:"logo",type:"site_logo",props:{}},{id:"title",type:"site_title",props:{}},
      {id:"menu",type:"menu",props:{menu_code:"header"}},{id:"news",type:"loop_grid",props:{source:"posts",limit:3}},
    ])}/>);
    expect(screen.getByRole("img",{name:"Site logo placeholder"})).toBeTruthy();
    expect(screen.getByText("Site title placeholder")).toBeTruthy();
    expect(screen.getByText(/Site navigation placeholder/)).toBeTruthy();
    expect(screen.getByText(/Site news preview/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("ignores stale identity responses when the active Site changes",async()=>{
    let resolve!:(value:unknown)=>void;
    fetchMock.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
    const tree=layout([{id:"title",type:"site_title",props:{}}]);
    const view=render(<VisualLayoutView siteId={11} pageTitle="A" layout={tree}/>);
    fetchMock.mockResolvedValue(response(22,[{name:"Medicine"}]));
    view.rerender(<VisualLayoutView siteId={22} pageTitle="B" layout={tree}/>);
    expect(await screen.findByText("Medicine")).toBeTruthy();
    await act(async()=>resolve(response(11,[{name:"Late Informatics"}])));
    expect(screen.queryByText("Late Informatics")).toBeNull();
  });
  it("filters the published Loop Grid using the active taxonomy selection",async()=>{
    fetchMock.mockImplementation(async(url:string)=>{
      const query=new URL(url,"http://localhost").searchParams;
      if(query.get("source")==="taxonomy")return response(11,[{id:"news",name:"News",slug:"news"}]);
      return response(11,query.get("category")==="news"?[{...post,title:"Filtered news"}]:[post]);
    });
    const user=userEvent.setup();
    render(<VisualLayoutView siteId={11} pageTitle="Home" layout={layout([
      {id:"filter",type:"taxonomy_filter",props:{taxonomy_code:"categories",limit:10}},
      {id:"grid",type:"loop_grid",props:{source:"posts",limit:5}},
    ])}/>);
    expect(await screen.findByRole("heading",{name:"Campus news"})).toBeTruthy();
    await user.selectOptions(screen.getByRole("combobox",{name:"Filter by category"}),"news");
    expect(await screen.findByRole("heading",{name:"Filtered news"})).toBeTruthy();
    expect(screen.queryByRole("heading",{name:"Campus news"})).toBeNull();
    expect(screen.getByRole("img",{name:"Filtered news"}).getAttribute("src")).toContain(`/api/v1/site-context/media/${asset}/`);
  });
  it("renders upcoming Event cards from the approved Loop Grid source",async()=>{
    fetchMock.mockResolvedValueOnce(response(11,[{
      id:"evt-1",site:11,title:"Open day",slug:"open-day",summary:"Campus tour",
      starts_at:"2030-06-01T08:00:00Z",venue:"Hall A",href:"/events/open-day",
    }]));
    render(<VisualLayoutView siteId={11} pageTitle="Home" layout={layout([{id:"events",type:"loop_grid",props:{source:"events",limit:3,presentation:"featured"}}])}/>);
    expect((await screen.findByRole("link",{name:"Open day"})).getAttribute("href")).toBe("/events/open-day");
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain("source=events");
  });
  it("renders Job Notice cards from the approved Loop Grid jobs source",async()=>{
    fetchMock.mockResolvedValueOnce(response(11,[{
      id:"job-1",site:11,title:"Research Fellow",slug:"research-fellow",summary:"Open role",
      organization_name:"School of Computing",closes_at:"2030-06-01T08:00:00Z",
      href:"/jobs/research-fellow",is_featured:true,is_accepting_applications:true,
      cta:{type:"HOW_TO_APPLY",label:"How to Apply",external_url:null},
    }]));
    render(<VisualLayoutView siteId={11} pageTitle="Home" layout={layout([{id:"jobs",type:"loop_grid",props:{source:"jobs",limit:3,presentation:"list",featured:true}}])}/>);
    expect((await screen.findByRole("link",{name:"Research Fellow"})).getAttribute("href")).toBe("/jobs/research-fellow");
    const requested=String(fetchMock.mock.calls.at(-1)![0]);
    expect(requested).toContain("source=jobs");
    expect(requested).toContain("featured=true");
  });
  it("shows an explicit empty state when this Site has no published news",async()=>{
    fetchMock.mockResolvedValue(response(11,[]));
    render(<VisualLayoutView siteId={11} pageTitle="Home" layout={layout([{id:"news",type:"loop_grid",props:{source:"posts",limit:3}}])}/>);
    expect(await screen.findByText("No published posts match these filters.")).toBeTruthy();
  });
  it("fails closed on foreign Site news and uses approved fallback artwork for unavailable logo media",async()=>{
    fetchMock.mockImplementation(async(url:string)=>url.includes("source=identity")
      ? response(11,[{name:"Informatics",logo_asset_id:asset,logo_url:"/api/v1/site-context/identity/logo/"}])
      : response(22,[{...post,site:22,title:"Foreign secret"}]));
    render(<VisualLayoutView siteId={11} pageTitle="Home" layout={layout([
      {id:"logo",type:"site_logo",props:{}},{id:"news",type:"loop_grid",props:{source:"posts",limit:3}},
    ])}/>);
    expect(await screen.findByRole("img",{name:"Informatics"})).toBeTruthy();
    expect(await screen.findByText("Content does not belong to the active Site.")).toBeTruthy();
    const logo=screen.getByRole("img",{name:"Informatics"});
    await act(async()=>{fireEvent.error(logo);});
    expect(screen.getByRole("img",{name:"Informatics logo fallback"})).toBeTruthy();
    expect(screen.queryByText("Foreign secret")).toBeNull();
  });
  it("switches Post fields and hides a foreign Post",()=>{
    const tree=layout([{id:"title",type:"post_title",props:{}},{id:"excerpt",type:"post_excerpt",props:{}},{id:"image",type:"featured_image",props:{}}]);
    const view=render(<VisualPostProvider siteId={11} post={post}><VisualLayoutView siteId={11} pageTitle="Template" layout={tree}/></VisualPostProvider>);
    expect(screen.getByRole("heading",{name:"Campus news"})).toBeTruthy();
    view.rerender(<VisualPostProvider siteId={11} post={{...post,title:"Second Post",excerpt:"Second excerpt"}}><VisualLayoutView siteId={11} pageTitle="Template" layout={tree}/></VisualPostProvider>);
    expect(screen.getByRole("heading",{name:"Second Post"})).toBeTruthy();
    expect(screen.getByText("Second excerpt")).toBeTruthy();
    expect(screen.queryByText("Campus excerpt")).toBeNull();
    view.rerender(<VisualPostProvider siteId={11} post={{...post,site:22,title:"Foreign secret"}}><VisualLayoutView siteId={11} pageTitle="Template" layout={tree}/></VisualPostProvider>);
    expect(screen.queryByText("Foreign secret")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });
  it("loads private Post preview choices through the scoped proxy",async()=>{
    fetchMock.mockResolvedValue(response(11,[post]));
    const user=userEvent.setup();
    render(<VisualLayoutView siteId={11} pageId={page} preview mediaBase="/admin/sites/11/media" pageTitle="Template" layout={layout([{id:"title",type:"post_title",props:{}}])}/>);
    await user.selectOptions(await screen.findByRole("combobox",{name:"Preview Post context"}),post.id);
    expect(screen.getByRole("heading",{name:"Campus news"})).toBeTruthy();
    expect(fetchMock.mock.calls[0]![0]).toContain(`/admin/sites/11/pages/${page}/widget-data?`);
  });
  it("validates contact fields and correlates an unchanged retry",async()=>{
    fetchMock.mockRejectedValueOnce(new Error("Network interruption"));
    fetchMock.mockResolvedValue({status:202});
    const user=userEvent.setup();
    render(<VisualLayoutView siteId={11} pageId={page} pageTitle="Contact" layout={layout([{id:"contact",type:"contact_form",props:{form_code:"contact.v1",submit_label:"Send message"}}])}/>);
    await user.click(screen.getByRole("button",{name:"Send message"}));
    expect(screen.getByText("Enter your name.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    await user.type(screen.getByRole("textbox",{name:/Name/}),"Visitor");
    await user.type(screen.getByRole("textbox",{name:/Email/}),"visitor@example.org");
    await user.type(screen.getByRole("textbox",{name:/Message/}),"A question");
    await user.click(screen.getByRole("button",{name:"Send message"}));
    expect(await screen.findByText("Network interruption")).toBeTruthy();
    await user.click(screen.getByRole("button",{name:"Send message"}));
    expect(await screen.findByText("Your message has been received.")).toBeTruthy();
    const first=JSON.parse(fetchMock.mock.calls[0]![1].body);
    const retry=JSON.parse(fetchMock.mock.calls[1]![1].body);
    expect(first.request_id).toBe(retry.request_id);
    expect(first.email).toBe("visitor@example.org");
    expect(first.site).toBeUndefined();
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/v1/site-context/contact/${page}/contact.v1/`);
  });
  it("disables contact submission in private preview",()=>{
    render(<VisualLayoutView siteId={11} pageId={page} preview mediaBase="/admin/sites/11/media" pageTitle="Contact" layout={layout([{id:"contact",type:"contact_form",props:{form_code:"contact",submit_label:"Send"}}])}/>);
    expect((screen.getByRole("button",{name:"Send"}) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});


it("revalidates dynamic identity on the same Site after a branding update and retries its logo", async()=>{
  const tree=layout([{id:"title",type:"site_title",props:{}},{id:"logo",type:"site_logo",props:{}}]);
  const first={...EMPTY_SITE,id:11,displayName:"Old title",logoUrl:"/api/v1/site-context/identity/logo/",brandingRevision:"a".repeat(64)};
  const view=(site:typeof first)=><PublicSiteBrandingProvider site={site}><VisualLayoutView siteId={11} pageTitle="Home" layout={tree}/></PublicSiteBrandingProvider>;
  fetchMock.mockResolvedValue(response(11,[{name:"Old title",logo_url:first.logoUrl,logo_asset_id:asset}]));
  const {rerender}=render(view(first));
  await screen.findByText("Old title");
  fireEvent.error(screen.getByRole("img",{name:"Old title"}));
  expect(screen.getByRole("img",{name:/logo fallback/})).toBeTruthy();
  const next={...first,displayName:"New title",brandingRevision:"b".repeat(64)};
  fetchMock.mockResolvedValue(response(11,[{name:"New title",logo_url:first.logoUrl,logo_asset_id:page}]));
  rerender(view(next));
  await screen.findByText("New title");
  expect(screen.queryByText("Old title")).toBeNull();
  expect(screen.getByRole("img",{name:"New title"}).getAttribute("src")).toContain(`?v=${next.brandingRevision}`);
});

it("shares a Site-scoped published Post for standalone Page bindings",async()=>{
  fetchMock.mockResolvedValueOnce(response(11,[post]));
  const tree=layout([{id:"title",type:"post_title",props:{}},{id:"excerpt",type:"post_excerpt",props:{}}]);
  const view=render(<VisualLayoutView siteId={11} pageTitle="Showcase" layout={tree}/>);
  expect(await screen.findByText("Campus excerpt")).toBeTruthy();
  expect(screen.getByRole("heading",{name:"Campus news"})).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fetchMock.mockResolvedValueOnce(response(12,[post]));
  await act(async()=>view.rerender(<VisualLayoutView siteId={12} pageTitle="Other" layout={tree}/>));
  expect(screen.queryByText("Campus excerpt")).toBeNull();
});
