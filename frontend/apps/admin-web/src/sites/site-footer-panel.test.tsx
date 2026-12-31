import {cleanup,render,screen,fireEvent} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {defaultSiteFooter} from '@uog/types';
import {SiteFooterPanel} from './site-footer-panel';
const actions=vi.hoisted(()=>({getSiteFooter:vi.fn(),updateSiteFooter:vi.fn(),publishSiteFooter:vi.fn(),restorePreviousSiteFooter:vi.fn()}));
vi.mock('@/app/sites/footer-actions',()=>actions);
vi.mock('./site-admin-frame',()=>({useSiteAdmin:()=>({site:{id:16,name:'Informatics'},enabledModuleCodes:['MENUS']})}));
vi.mock('./site-draft-guard',()=>({useSiteDraftGuard:vi.fn()}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const envelope={site:16,version:1,settings:defaultSiteFooter(),published_settings:defaultSiteFooter(),has_unpublished_changes:false,published_at:null,previous_available:false,columns:[],menu_items:[],site_origin:'http://coi.uog.local',branding:{name:'Informatics',theme:'institutional' as const,logo_asset_id:null}};
function open(extra:Record<string,unknown>={}){actions.getSiteFooter.mockResolvedValue({ok:true,data:{etag:'"v1"',data:{...envelope,...extra}}});render(<SiteFooterPanel/>);return screen.findByRole('textbox',{name:'Short description'});}
it('preserves unsaved text after a rejected concurrent save',async()=>{
 const input=await open();
 actions.updateSiteFooter.mockResolvedValue({ok:false,error:{status:412,message:'Conflict',code:'precondition_failed'}});
 fireEvent.change(input,{target:{value:'My unsaved introduction'}});
 fireEvent.click(screen.getByRole('button',{name:'Save draft'}));
 await screen.findByText(/Footer changed in another session/);
 expect((input as HTMLInputElement).value).toBe('My unsaved introduction');
 expect(actions.updateSiteFooter).toHaveBeenCalledWith(16,'"v1"',expect.objectContaining({description:'My unsaved introduction'}));
});
it('publishes the saved draft only, showing warnings returned by the lint',async()=>{
 await open();
 actions.publishSiteFooter.mockResolvedValue({ok:true,data:{etag:'"v2"',data:{...envelope,version:2,published_at:'2026-11-23T10:00:00Z',has_unpublished_changes:false,lint_warnings:[{path:'columns.1.heading',message:'More than one footer column is titled “Explore”.'}]}}});
 fireEvent.click(screen.getByRole('button',{name:'Publish footer'}));
 await screen.findByText(/Footer published\. Visitors now see these values/);
 expect(actions.publishSiteFooter).toHaveBeenCalledWith(16,'"v1"');
 expect(screen.getByText(/More than one footer column is titled/)).toBeTruthy();
});
it('replaces the featured, newsletter and support fields with button links and floating social controls',async()=>{
 await open();
 expect(screen.queryByText('Radio or featured link')).toBeNull();
 expect(screen.queryByText('Newsletter and support')).toBeNull();
 expect(screen.queryByLabelText('Featured label')).toBeNull();
 expect(screen.queryByLabelText('Newsletter signup URL')).toBeNull();
 expect(screen.getByRole('heading',{name:'Button links'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Add button link'}));
 fireEvent.change(screen.getByLabelText('Button 1 label'),{target:{value:'Apply now'}});
 fireEvent.change(screen.getByLabelText('Button 1 destination'),{target:{value:'/admissions'}});
 fireEvent.click(screen.getByRole('button',{name:'Add button link'}));
 fireEvent.change(screen.getByLabelText('Button 2 label'),{target:{value:'Campus radio'}});
 fireEvent.change(screen.getByLabelText('Button 2 destination'),{target:{value:'https://radio.example.org'}});
 expect(screen.getByRole('checkbox',{name:'Show the floating social media bar'})).toBeTruthy();
 fireEvent.mouseDown(screen.getByLabelText('Floating position'));
 fireEvent.click(screen.getByRole('option',{name:'Right edge'}));
 fireEvent.mouseDown(screen.getByLabelText('Floating height'));
 fireEvent.click(screen.getByRole('option',{name:'Bottom'}));
 actions.updateSiteFooter.mockResolvedValue({ok:true,data:{etag:'"v2"',data:{...envelope,version:2,settings:{...defaultSiteFooter(),cta_links:[{label:'Apply now',url:'/admissions'},{label:'Campus radio',url:'https://radio.example.org'}],social_float_side:'right',social_float_align:'bottom'}}}});
 fireEvent.click(screen.getByRole('button',{name:'Save draft'}));
 await screen.findByText(/Footer draft saved/);
 expect(actions.updateSiteFooter).toHaveBeenCalledWith(16,'"v1"',expect.objectContaining({
  cta_links:[{label:'Apply now',url:'/admissions'},{label:'Campus radio',url:'https://radio.example.org'}],
  social_float_side:'right',
  social_float_align:'bottom',
  highlight_label:'',
  newsletter_url:'',
  support_url:'',
 }));
});
it('keeps publish disabled while edits are unsaved and restores the previous publication into the draft',async()=>{
 await open({previous_available:true});
 actions.restorePreviousSiteFooter.mockResolvedValue({ok:true,data:{etag:'"v3"',data:{...envelope,version:3,previous_available:true,has_unpublished_changes:true}}});
 fireEvent.change(screen.getByRole('textbox',{name:'Short description'}),{target:{value:'Unsaved edit'}});
 expect((screen.getByRole('button',{name:'Publish footer'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:'Restore previous published footer'}));
 fireEvent.click(await screen.findByRole('button',{name:'Restore'}));
 await screen.findByText(/Previous published footer restored into the draft/);
 expect(actions.restorePreviousSiteFooter).toHaveBeenCalledWith(16,'"v1"');
});
