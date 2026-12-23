import {fireEvent,render,screen} from "@testing-library/react";
import {describe,expect,it} from "vitest";
import {resolveVideoSource,VideoShowcase} from "./video-showcase";

describe("resolveVideoSource",()=>{
  it("keeps raw ids and parses YouTube/Vimeo links",()=>{
    expect(resolveVideoSource("youtube","campusTour")).toEqual({provider:"youtube",videoId:"campusTour"});
    expect(resolveVideoSource("vimeo","https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({provider:"youtube",videoId:"dQw4w9WgXcQ"});
    expect(resolveVideoSource("youtube","https://youtu.be/dQw4w9WgXcQ?si=abc")).toEqual({provider:"youtube",videoId:"dQw4w9WgXcQ"});
    expect(resolveVideoSource("youtube","https://www.youtube.com/embed/dQw4w9WgXcQ")).toEqual({provider:"youtube",videoId:"dQw4w9WgXcQ"});
    expect(resolveVideoSource("youtube","https://vimeo.com/76979871")).toEqual({provider:"vimeo",videoId:"76979871"});
    expect(resolveVideoSource("youtube","https://player.vimeo.com/video/76979871")).toEqual({provider:"vimeo",videoId:"76979871"});
  });
});

describe("VideoShowcase",()=>{
  it("shows poster play control then loads an embed on play",()=>{
    const view=render(<VideoShowcase
      siteId={null}
      provider="youtube"
      video_id="campusTour"
      title="Scenes to remember from a year on the Farm"
      show_controls
      muted
      loop
    />);
    expect(screen.getByRole("heading",{name:/Scenes to remember/})).toBeTruthy();
    expect(view.container.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"Play campus footage"}));
    const frame=view.container.querySelector("iframe");
    expect(frame).toBeTruthy();
    expect(frame?.getAttribute("src")).toContain("youtube-nocookie.com/embed/campusTour");
    expect(frame?.getAttribute("src")).toContain("mute=1");
    fireEvent.click(screen.getByRole("button",{name:"Stop video"}));
    expect(view.container.querySelector("iframe")).toBeNull();
  });

  it("keeps autoplay stopped across rerenders even with host controls hidden",()=>{
    const props={siteId:null,provider:"vimeo" as const,video_id:"1234",title:"Tour",autoplay:true,show_controls:false};
    const view=render(<VideoShowcase {...props}/>);
    expect(screen.getByTitle("Tour").getAttribute("src")).toContain("controls=0");
    fireEvent.click(screen.getByRole("button",{name:"Stop video"}));
    view.rerender(<VideoShowcase {...props} title="Updated"/>);
    expect(view.container.querySelector("iframe")).toBeNull();
  });

  it("accepts a full YouTube URL and an external poster image",()=>{
    const view=render(<VideoShowcase
      siteId={null}
      provider="vimeo"
      video_id="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
      poster_url="https://cdn.example.com/campus.jpg"
      title="Campus footage"
      show_controls
    />);
    expect(view.container.querySelector('img[src="https://cdn.example.com/campus.jpg"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Play campus footage"}));
    expect(view.container.querySelector("iframe")?.getAttribute("src")).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });
});
