import {fireEvent,render,screen} from "@testing-library/react";
import {describe,expect,it} from "vitest";
import {CollapsibleWidget,FaqWidget} from "./collapsible-panels";

describe("Collapsible and FAQ widgets",()=>{
  it("updates defaults, clears disabled filters and enforces single mode",()=>{
    const items=[
      {id:"a",title:"One",text:"First",category:" Campus "},
      {id:"b",title:"Two",text:"Second",default_open:true,category:"Study"},
    ];
    const view=render(<FaqWidget items={items} search category_filter open_first/>);
    expect(screen.getAllByRole("button",{expanded:true})).toHaveLength(1);
    expect(screen.getByRole("button",{name:"Two",expanded:true})).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Campus"}));
    expect(screen.getByRole("button",{name:"One"})).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search questions"),{target:{value:"missing"}});
    expect(screen.getByRole("status")).toBeTruthy();
    view.rerender(<FaqWidget items={items} expand_mode="multiple" open_first/>);
    expect(screen.getAllByRole("button",{expanded:true})).toHaveLength(2);
  });

  it("toggles collapsible panels and keeps multiple open",()=>{
    render(<CollapsibleWidget expand_mode="multiple" open_first items={[
      {id:"a",title:"First",text:"Body A",default_open:true},
      {id:"b",title:"Second",text:"Body B"},
    ]}/>);
    expect(screen.getByText("Body A")).toBeTruthy();
    expect(screen.getByText("Body B").closest("[hidden]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:/Second/}));
    expect(screen.getByText("Body A")).toBeTruthy();
    expect(screen.getByText("Body B")).toBeTruthy();
  });

  it("renders FAQ search and single-open behaviour",()=>{
    render(<FaqWidget heading="FAQ" search expand_mode="single" open_first items={[
      {id:"q1",title:"How do I apply?",text:"Use the portal.",category:"Admissions"},
      {id:"q2",title:"Campus map",text:"See locations.",category:"Campus"},
    ]}/>);
    expect(screen.getByRole("heading",{name:"FAQ"})).toBeTruthy();
    expect(screen.getByText("Use the portal.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:/Campus map/}));
    expect(screen.getByText("See locations.")).toBeTruthy();
    expect(screen.getByText("Use the portal.").closest("[hidden]")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search questions"),{target:{value:"apply"}});
    expect(screen.getByRole("button",{name:/How do I apply/})).toBeTruthy();
    expect(screen.queryByRole("button",{name:/Campus map/})).toBeNull();
  });
});
