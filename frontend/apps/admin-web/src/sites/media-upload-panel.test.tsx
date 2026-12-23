import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef } from "react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const { updateSiteMedia }=vi.hoisted(()=>({updateSiteMedia:vi.fn()}));
vi.mock("@/app/sites/media-actions",()=>({updateSiteMedia}));
import { MediaUploadPanel } from "./media-upload-panel";
const policy={image_max_bytes:20971520,pdf_max_bytes:52428800,document_max_bytes:52428800,text_max_bytes:5242880,extensions:[".png",".jpg",".jpeg",".webp",".txt",".pdf",".docx",".xlsx",".zip"],mime_types:["image/png","image/jpeg","image/webp","application/pdf","text/plain","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/zip"]};
const asset=(id:string,site=11)=>({id,site,display_name:"Campus",categories:[],original_filename:`${id}.png`,detected_mime:"image/png",content_type:"image/png",alt_text:"",status:"PENDING",processing_state:"PROCESSING"});
function Harness({siteId=11,accept=vi.fn(),documentsOnly=false}:{siteId?:number;accept?:(value:any)=>void;documentsOnly?:boolean}) {const ref=useRef<HTMLInputElement|null>(null);return <MediaUploadPanel key={siteId} siteId={siteId} policy={policy} inputRef={ref} onAccepted={accept} documentsOnly={documentsOnly} />;}
const choose=(files:File[])=>fireEvent.change(screen.getByLabelText("Upload media file"),{target:{files}});
beforeEach(()=>{vi.clearAllMocks();updateSiteMedia.mockImplementation(async(site:number,id:string,change:unknown)=>({ok:true,data:{...asset(id,site),...change as object}}));});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

describe("Media upload queue",()=>{
 it("accepts picker and drop uploads for DOCX/ZIP through the same Site upload flow",async()=>{
  const send=vi.spyOn(globalThis,"fetch").mockImplementation(async(input)=>new Response(JSON.stringify({...asset("document"),original_filename:new URL(String(input),"http://localhost").searchParams.get("filename")} ),{status:202}));
  render(<Harness documentsOnly/>);
  choose([new File(["word"],"report.docx",{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"})]);
  fireEvent.drop(screen.getByRole("button",{name:"Drop files to upload or click to browse"}),{dataTransfer:{files:[new File(["zip"],"bundle.zip",{type:"application/zip"})]}});
  fireEvent.click(screen.getByRole("button",{name:"Upload 2 files"}));
  await screen.findByText(/Upload finished/);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls.map(call=>new URL(String(call[0]),"http://localhost").searchParams.get("filename")).sort()).toEqual(["bundle.zip","report.docx"]);
  expect(updateSiteMedia).toHaveBeenCalledTimes(2);
 });

 it("drops multiple files and persists each file's name, categories and alt text",async()=>{
  const send=vi.spyOn(globalThis,"fetch");
  send.mockImplementation(async(input)=>new Response(JSON.stringify(asset(String(input).includes("first.png")?"one":"two")),{status:202}));
  const accept=vi.fn();render(<Harness accept={accept}/>);
  fireEvent.drop(screen.getByRole("button",{name:"Drop files to upload or click to browse"}),{dataTransfer:{files:[new File(["first"],"first.png",{type:"image/png"}),new File(["second"],"second.png",{type:"image/png"})]}});
  fireEvent.change(screen.getByLabelText("Media name for first.png"),{target:{value:"Campus festival"}});
  fireEvent.change(screen.getByLabelText("Categories for first.png"),{target:{value:"Campus, Events"}});
  fireEvent.change(screen.getByLabelText("Alt text for first.png"),{target:{value:"Students at the festival"}});
  fireEvent.click(screen.getByRole("button",{name:"Upload 2 files"}));
  await screen.findByText(/Upload finished/);
  expect(updateSiteMedia).toHaveBeenCalledWith(11,"one",{display_name:"Campus festival",categories:["Campus","Events"],alt_text:"Students at the festival"});
  expect(updateSiteMedia).toHaveBeenCalledWith(11,"two",{display_name:"second",categories:[],alt_text:""});
  expect(send).toHaveBeenCalledTimes(2);
  const keys=send.mock.calls.map(call=>(call[1]?.headers as Record<string,string>)["Idempotency-Key"]);
  expect(new Set(keys).size).toBe(2);
  expect(accept).toHaveBeenCalled();
  expect(screen.queryByRole("list",{name:"Upload queue"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Upload 0 files"})).toBeNull();
 });

 it("retries metadata without resending stored bytes",async()=>{
  const send=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(JSON.stringify(asset("one")),{status:202}));
  updateSiteMedia.mockResolvedValueOnce({ok:false,error:{status:503,message:"Unavailable"}});
  render(<Harness/>);choose([new File(["image"],"first.png",{type:"image/png"})]);
  fireEvent.click(screen.getByRole("button",{name:"Upload 1 file"}));
  await screen.findByText(/File uploaded, but its details could not be saved/);
  fireEvent.click(screen.getByRole("button",{name:"Retry saving details"}));
  await screen.findByText(/Upload finished/);
  expect(send).toHaveBeenCalledTimes(1);expect(updateSiteMedia).toHaveBeenCalledTimes(2);
 });

 it("keeps a failed selected document available and retries with the same upload identity",async()=>{
  const send=vi.spyOn(globalThis,"fetch").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(new Response(JSON.stringify({...asset("doc-1"),original_filename:"report.docx",detected_mime:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}),{status:202}));
  render(<Harness/>);choose([new File(["office"],"report.docx",{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"})]);
  expect(screen.getByText("report.docx")).toBeTruthy();expect(screen.getByText("6 B")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Upload 1 file"}));
  await screen.findByText("offline");
  fireEvent.click(screen.getByRole("button",{name:"Retry upload"}));
  await screen.findByText(/Upload finished/);
  expect(send).toHaveBeenCalledTimes(2);
  expect((send.mock.calls[0]?.[1]?.headers as Record<string,string>)["Idempotency-Key"]).toBe((send.mock.calls[1]?.[1]?.headers as Record<string,string>)["Idempotency-Key"]);
  expect(updateSiteMedia).toHaveBeenCalledWith(11,"doc-1",expect.objectContaining({display_name:"report"}));
 });

 it("rejects oversized and unsupported files before sending and keeps valid peers",async()=>{
  const send=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(JSON.stringify(asset("ok")),{status:202}));
  render(<Harness/>);
  const large=new File(["bytes"],"large.png",{type:"image/png"});Object.defineProperty(large,"size",{value:20971521});
  choose([large,new File(["executable"],"unsafe.exe",{type:"application/x-msdownload"}),new File(["image"],"good.png",{type:"image/png"})]);
  fireEvent.click(screen.getByRole("button",{name:"Upload 3 files"}));
  await screen.findByText(/Upload finished/);
  expect(await screen.findByText(/exceeds its/)).toBeTruthy();
  expect(screen.getByText(/Unsupported file type/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("listitem",{name:"Upload good.png"})).toBeNull();
  expect(screen.getByRole("listitem",{name:"Upload large.png"})).toBeTruthy();
 });

 it("bounds concurrent uploads to two and aborts pending requests on Site change",async()=>{
  const requests:{signal:AbortSignal;resolve:(value:Response)=>void}[]=[];
  const send=vi.spyOn(globalThis,"fetch").mockImplementation((_url,init)=>new Promise(resolve=>{requests.push({signal:init!.signal as AbortSignal,resolve});}));
  const accept=vi.fn();const view=render(<Harness accept={accept}/>);
  choose([1,2,3].map(i=>new File(["image"],`file${i}.png`,{type:"image/png"})));
  fireEvent.click(screen.getByRole("button",{name:"Upload 3 files"}));
  await waitFor(()=>expect(send).toHaveBeenCalledTimes(2));
  view.rerender(<Harness siteId={22} accept={accept}/>);
  expect(requests.every(r=>r.signal.aborted)).toBe(true);
  await act(async()=>{for(const request of requests)request.resolve(new Response(JSON.stringify(asset("old")),{status:202}));});
  expect(accept).not.toHaveBeenCalled();expect(updateSiteMedia).not.toHaveBeenCalled();
  expect(screen.queryByRole("list",{name:"Upload queue"})).toBeNull();
 });
});

it("releases local preview URLs and replaces unreadable local images with a safe placeholder", async()=>{
 const OriginalURL=URL; const create=vi.fn(()=>"blob:media-preview"); const revoke=vi.fn();
 vi.stubGlobal("URL",class extends OriginalURL {static createObjectURL=create;static revokeObjectURL=revoke;});
 const view=render(<Harness/>);choose([new File(["image"],"preview.png",{type:"image/png"})]);
 const preview=await screen.findByRole("img",{name:"Selected preview.png"});
 expect(preview.getAttribute("src")).toBe("blob:media-preview");
 fireEvent.error(preview);expect(screen.queryByRole("img",{name:"Selected preview.png"})).toBeNull();
 view.unmount();expect(revoke).toHaveBeenCalledWith("blob:media-preview");
});

vi.mock("@/data/read-client", async()=>{const source0=await import("@/app/sites/media-actions");return {listSiteMedia:(...args:unknown[])=>(source0.listSiteMedia as (...values:unknown[])=>unknown)(...args.slice(0,2))};});
