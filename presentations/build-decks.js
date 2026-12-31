const pptxgen = require("pptxgenjs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const sharp = require("sharp");
const path = require("path");
const { applyTheme } = require("C:/Users/CTewodros/.claude/skills/synced/9b1a28dd-50db-8110-8000-08f180803fda_806421cd-ff74-4e57-a3e0-05faca11a8de/pptx/scripts/apply_theme.js");

const {
  HiOutlineBuildingLibrary,
  HiOutlineGlobeAlt,
  HiOutlineShieldCheck,
  HiOutlineCreditCard,
  HiOutlineCalendarDays,
  HiOutlineShoppingBag,
  HiOutlineUserGroup,
  HiOutlineAcademicCap,
  HiOutlineSparkles,
  HiOutlineNewspaper,
  HiOutlineBriefcase,
  HiOutlineDocumentText,
  HiOutlineLockClosed,
  HiOutlineServerStack,
  HiOutlineSquares2X2,
  HiOutlineMegaphone,
  HiOutlineChartBar,
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineCog6Tooth,
  HiOutlineLanguage,
  HiOutlinePhoto,
  HiOutlineClipboardDocumentCheck,
} = require("react-icons/hi2");

const THEME = {
  name: "University of Gondar",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "173B1B",
    lt1: "FFFFFF",
    dk2: "1C3320",
    lt2: "F4F7F2",
    accent1: "0A74FB",
    accent2: "FBD632",
    accent3: "173B1B",
    accent4: "3A96EA",
    accent5: "5C6B5E",
    accent6: "FAC632",
    hlink: "0A74FB",
    folHlink: "173B1B",
  },
};

const LOGO = path.join(__dirname, "uog-logo.png");

async function icon(Icon, color) {
  const svg = renderToStaticMarkup(React.createElement(Icon, { color: `#${color}`, size: 256 }));
  const buf = await sharp(Buffer.from(svg)).resize(256, 256).png().toBuffer();
  return "image/png;base64," + buf.toString("base64");
}

function shadow() {
  return { type: "outer", color: "173B1B", blur: 10, offset: 3, opacity: 0.08, angle: 90 };
}

function addLayouts(pres) {
  pres.defineSlideMaster({
    title: "DARK",
    background: { color: "173B1B" },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.7, y: 2.3, w: 11.8, h: 1.4, fontSize: 40, bold: true, color: "FFFFFF", margin: 0 }, text: "" } },
    ],
  });
  pres.defineSlideMaster({
    title: "SECTION",
    background: { color: "173B1B" },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.7, y: 2.8, w: 11.8, h: 1.2, fontSize: 40, bold: true, color: "FFFFFF", margin: 0 }, text: "" } },
    ],
  });
  pres.defineSlideMaster({
    title: "CONTENT",
    background: { color: "FFFFFF" },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.55, y: 0.26, w: 12.2, h: 0.72, fontSize: 32, bold: true, color: "173B1B", align: "left", margin: 0 }, text: "" } },
    ],
    slideNumber: { x: 12.15, y: 7.12, w: 0.7, h: 0.28, color: "5C6B5E", fontSize: 11, fontFace: "Calibri" },
  });
}

function footer(slide, label) {
  slide.addText(label, {
    x: 0.55, y: 7.12, w: 8.5, h: 0.28, fontSize: 11, color: "5C6B5E", margin: 0, isTextBox: true,
  });
}

function card(slide, x, y, w, h, fill) {
  slide.addShape("roundRect", {
    x, y, w, h, fill: { color: fill || "F4F7F2" }, rectRadius: 0.08, shadow: shadow(),
  });
}

async function buildManagement(icons) {
  const pres = new pptxgen();
  pres.defineLayout({ name: "WIDE", width: 13.333, height: 7.5 });
  pres.layout = "WIDE";
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  pres.title = "University of Gondar Digital Platform — Management briefing";
  pres.author = "University of Gondar";
  pres.subject = "Management presentation of the university digital platform";
  addLayouts(pres);
  const C = pres.SchemeColor;

  pres.addSection({ title: "Opening" });
  {
    const s = pres.addSlide({ masterName: "DARK", sectionTitle: "Opening" });
    s.addImage({ path: LOGO, x: 0.7, y: 0.42, w: 1.15, h: 0.75 });
    s.addText("UNIVERSITY OF GONDAR", { x: 2.05, y: 0.58, w: 6, h: 0.4, fontSize: 14, color: "FBD632", margin: 0, isTextBox: true, charSpacing: 1.2 });
    s.addText("One university.\nOne digital platform.", { placeholder: "title" });
    s.addText("A management briefing on replacing 38 separate WordPress sites with one governed platform for publishing, payments, events, the university shop, academic visibility and AI assistance.", {
      x: 0.7, y: 4.0, w: 10.8, h: 1.1, fontSize: 18, color: "FFFFFF", margin: 0, isTextBox: true,
    });
    s.addText("Management briefing  ·  December 2026", { x: 0.7, y: 6.7, w: 8, h: 0.3, fontSize: 14, color: "FBD632", margin: 0, isTextBox: true });
    s.addNotes("Open by naming the decision: the university should stop standing up a new WordPress site and database whenever a college or office needs a website.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Opening" });
    s.addText("The decision in front of leadership", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const points = [
      ["Keep the current model", "Each new site is another WordPress install, another database, and another round of customization."],
      ["Adopt one platform", "A college, institute or office receives a site from an approved template. No new deployment is required."],
      ["What leadership gains", "One public identity, shared services, controlled publishing, and university services that WordPress does not provide."],
    ];
    points.forEach((item, i) => {
      const x = 0.55 + i * 4.15;
      card(s, x, 1.3, 3.95, 4.9);
      s.addText(String(i + 1).padStart(2, "0"), { x: x + 0.28, y: 1.55, w: 3.3, h: 0.55, fontSize: 28, bold: true, color: "0A74FB", margin: 0, isTextBox: true });
      s.addText(item[0], { x: x + 0.28, y: 2.25, w: 3.4, h: 1.1, fontSize: 22, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.28, y: 3.5, w: 3.4, h: 2.2, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Frame the meeting as a choice between continuing the WordPress fleet and adopting the shared platform.");
  }

  pres.addSection({ title: "Today" });
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Today" });
    s.addText("How the university publishes today", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const stats = [
      ["38", "Child sites, each on its own WordPress"],
      ["38", "Separate databases to back up and secure"],
      ["Each", "New site needs its own deployment"],
      ["CMS", "The current estate is mainly a content system"],
    ];
    stats.forEach((item, i) => {
      const x = 0.55 + (i % 4) * 3.15;
      card(s, x, 1.25, 3.0, 2.55, i === 3 ? "173B1B" : "F4F7F2");
      s.addText(item[0], { x: x + 0.18, y: 1.45, w: 2.64, h: 0.85, fontSize: 36, bold: true, color: i === 3 ? "FBD632" : "0A74FB", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.18, y: 2.4, w: 2.64, h: 1.1, fontSize: 15, color: i === 3 ? "FFFFFF" : "1C3320", margin: 0, isTextBox: true });
    });
    s.addText("A new college, research center or office website means a fresh WordPress deployment and custom work. Payments, events, staff profiles, courses, jobs and the university shop are not part of that shared system.", {
      x: 0.55, y: 4.15, w: 12.2, h: 1.3, fontSize: 18, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addNotes("The 38 figure is the current child-site estate described by the university. Do not invent cost figures.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Today" });
    s.addText("What the separate sites cost the university", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const rows = [
      [icons.server, "Operations", "Every site needs its own updates, plugins, backups and recovery. A fault on one site does not teach the next site anything."],
      [icons.shield, "Security", "Thirty-eight sign-in systems and plugin sets widen the places an attacker can enter. Access is hard to review in one place."],
      [icons.globe, "Public image", "Colleges drift in design, menus and quality. Visitors do not experience one University of Gondar."],
      [icons.chart, "Missed services", "Fees, events, staff discovery, courses, jobs and campus sales stay outside the websites students and partners actually visit."],
    ];
    rows.forEach((row, i) => {
      const y = 1.2 + i * 1.4;
      card(s, 0.55, y, 12.2, 1.25);
      s.addShape("ellipse", { x: 0.78, y: y + 0.32, w: 0.58, h: 0.58, fill: { color: "173B1B" } });
      s.addImage({ data: row[0], x: 0.9, y: y + 0.44, w: 0.34, h: 0.34 });
      s.addText(row[1], { x: 1.6, y: y + 0.18, w: 10.7, h: 0.38, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(row[2], { x: 1.6, y: y + 0.58, w: 10.7, h: 0.52, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Keep this slide about institutional cost, not server brands.");
  }

  pres.addSection({ title: "The platform" });
  {
    const s = pres.addSlide({ masterName: "SECTION", sectionTitle: "The platform" });
    s.addText("One platform for the whole university", { placeholder: "title" });
    s.addText("Publishing, services, identity and accountability in one university estate.", {
      x: 0.7, y: 4.2, w: 11.8, h: 0.5, fontSize: 18, color: "FBD632", align: "center", margin: 0, isTextBox: true,
    });
    s.addNotes("Section divider.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "The platform" });
    s.addText("What the platform is", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    s.addText("The University of Gondar Digital Platform is one administration console and one public delivery system. University Main, colleges, departments, research centers and offices are sites on that platform. Each site turns on only the services it needs.", {
      x: 0.55, y: 1.15, w: 12.2, h: 0.95, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    const tiles = [
      [icons.library, "Shared identity", "Staff sign in once. Roles decide what each person can do on a site."],
      [icons.squares, "Approved templates", "A new site starts from University Main, College, Research Center or another approved starting point."],
      [icons.news, "Publishing", "Pages, news, documents, menus, header and footer follow a review workflow."],
      [icons.card, "University services", "UoGPay, events, UoGGebeya, jobs, courses, staff and Who's Who sit beside the website."],
      [icons.spark, "Assistance", "Visitors and staff can ask the site assistant about that site's published information."],
      [icons.audit, "Accountability", "Changes and access decisions are recorded in a history that can be checked for alteration."],
    ];
    tiles.forEach((tile, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 2.3 + Math.floor(i / 3) * 2.25;
      card(s, x, y, 3.95, 2.08);
      s.addImage({ data: tile[0], x: x + 0.22, y: y + 0.22, w: 0.36, h: 0.36 });
      s.addText(tile[1], { x: x + 0.7, y: y + 0.24, w: 3.0, h: 0.36, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(tile[2], { x: x + 0.22, y: y + 0.78, w: 3.5, h: 1.1, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Describe the platform as the university's shared digital estate, not as a single website.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "The platform" });
    s.addText("One console for university management", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const consoleItems = [
      [icons.chartDark, "Dashboard", "Platform overview for the people who run the estate."],
      [icons.library, "Organizations", "University, colleges, institutes and offices, with the sites they own."],
      [icons.squares, "Sites and domains", "Each website keeps its own address, template and enabled services."],
      [icons.cog, "Modules", "A service is switched on for the university, then enabled only on the sites that will operate it."],
      [icons.users, "Access control", "People, roles and permissions decide who can edit, publish, verify or fulfil."],
      [icons.lockDark, "Settings and audit", "Mail, sign-in security and UoGPay are platform settings. The activity history sits beside them."],
    ];
    consoleItems.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addImage({ data: item[0], x: x + 0.22, y: y + 0.24, w: 0.34, h: 0.34 });
      s.addText(item[1], { x: x + 0.66, y: y + 0.24, w: 3.05, h: 0.38, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[2], { x: x + 0.22, y: y + 0.82, w: 3.5, h: 1.45, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Management is one console. A college does not receive a separate administration system.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "The platform" });
    s.addText("Why this matters to the university", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const gains = [
      [icons.spark, "Digitization", "Websites become working university services: pay a fee, register for an event, find a lecturer, read a programme, apply for a post."],
      [icons.cog, "Management", "Leadership sees sites, people, roles and activity from one console. A site administrator manages one site without a separate system."],
      [icons.megaphone, "Marketing", "News, events, staff expertise, courses and the campus shop give the university a consistent public face at home and abroad."],
      [icons.globeDark, "Visibility", "University Main can present eligible college events, staff and programmes, so the institution is discoverable as one university."],
      [icons.audit, "Governance", "Publishing, payments and access follow named roles. The activity history shows who changed what."],
      [icons.check, "Speed", "Opening the next site is an administrative act. It is no longer a software project."],
    ];
    gains.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addImage({ data: item[0], x: x + 0.22, y: y + 0.22, w: 0.34, h: 0.34 });
      s.addText(item[1], { x: x + 0.66, y: y + 0.22, w: 3.05, h: 0.38, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[2], { x: x + 0.22, y: y + 0.78, w: 3.5, h: 1.5, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Tie every gain back to a university purpose: service, reputation, control.");
  }

  pres.addSection({ title: "Publishing and visibility" });
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Publishing and visibility" });
    s.addText("Publishing that the university can govern", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const steps = ["Draft", "Review", "Approve", "Publish"];
    steps.forEach((step, i) => {
      const x = 0.55 + i * 3.15;
      s.addShape("roundRect", { x, y: 1.25, w: 2.85, h: 0.85, fill: { color: i === 3 ? "173B1B" : "0A74FB" }, rectRadius: 0.08 });
      s.addText(step, { x, y: 1.42, w: 2.85, h: 0.5, fontSize: 18, bold: true, color: "FFFFFF", align: "center", margin: 0, isTextBox: true });
    });
    const items = [
      ["Pages and news", "Editors prepare content. Reviewers and publishers release it. Earlier versions can be restored as a new draft."],
      ["Visual builder", "Homepages and pages are assembled from approved sections. University Main and college starters keep sites consistent."],
      ["Menus and appearance", "Each site controls its header, footer, menus, homepage and logo, within the university brand."],
      ["Media and documents", "Images, files and official documents are stored once, published deliberately, and kept off the public site until approved."],
    ];
    items.forEach((item, i) => {
      const x = 0.55 + (i % 2) * 6.35;
      const y = 2.4 + Math.floor(i / 2) * 2.15;
      card(s, x, y, 6.1, 1.98);
      s.addText(item[0], { x: x + 0.28, y: y + 0.22, w: 5.5, h: 0.4, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.28, y: y + 0.72, w: 5.5, h: 1.0, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Emphasize workflow. WordPress publishing is usually a single editor action.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Publishing and visibility" });
    s.addText("Visibility at home and abroad", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const cols = [
      ["One public university", "Visitors reach University Main and each college site by its own address. Eligible college events, staff, programmes and jobs can appear on the main university listing."],
      ["Academic discovery", "Programmes and courses have public directories, with outcomes, syllabus, prerequisites and the programmes that use each course. Vacancies can be searched and filtered."],
      ["People and reputation", "Staff directories and Who's Who profiles present leadership, scholars and distinguished members with a review before publication."],
      ["Public confidence", "The public calendar lists events. Receipts can be checked by QR code or verification code. Event pages do not expose participant contact details."],
    ];
    cols.forEach((item, i) => {
      const x = 0.55 + (i % 2) * 6.35;
      const y = 1.25 + Math.floor(i / 2) * 2.7;
      card(s, x, y, 6.1, 2.5);
      s.addText(item[0], { x: x + 0.28, y: y + 0.28, w: 5.5, h: 0.45, fontSize: 20, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.28, y: y + 0.9, w: 5.5, h: 1.3, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Global visibility means a coherent, searchable public university, not a claim of a separate overseas portal.");
  }

  pres.addSection({ title: "University services" });
  {
    const s = pres.addSlide({ masterName: "SECTION", sectionTitle: "University services" });
    s.addText("Services WordPress does not give the university", { placeholder: "title" });
    s.addText("Payments, events, the shop, academic records and AI assistance.", {
      x: 0.7, y: 4.55, w: 11.8, h: 0.45, fontSize: 18, color: "FBD632", align: "center", margin: 0, isTextBox: true,
    });
    s.addNotes("Section divider.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "University services" });
    s.addText("UoGPay brings university payments onto the website", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const pays = [
      ["Choose a service", "The payer selects a university service and enters the reference the office requires."],
      ["Pay the approved way", "Online payment or bank transfer. The amount comes from the university catalogue."],
      ["Confirm before paid", "A payment is marked paid only after the provider or the finance office confirms it."],
      ["Issue a receipt", "The receipt carries the university number, a QR code and a verification code."],
    ];
    pays.forEach((item, i) => {
      const x = 0.55 + i * 3.15;
      card(s, x, 1.25, 3.0, 3.15);
      s.addText(String(i + 1), { x: x + 0.2, y: 1.42, w: 2.6, h: 0.45, fontSize: 22, bold: true, color: "0A74FB", margin: 0, isTextBox: true });
      s.addText(item[0], { x: x + 0.2, y: 1.95, w: 2.6, h: 0.7, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: 2.7, w: 2.6, h: 1.4, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addText("Finance officers review transactions, verify bank transfers and use reports. Other university systems can start a payment and receive the result, and they do not set the price. The browser returning from a payment page never marks a fee as paid.", {
      x: 0.55, y: 4.65, w: 12.2, h: 1.15, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addNotes("Do not claim that every gateway is live in production. Describe the control model.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "University services" });
    s.addText("Events the university can run with confidence", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const events = [
      [icons.calendar, "Plan", "Categories, sessions, speakers, rooms, a public agenda and a calendar. A room clash can block publication."],
      [icons.users, "Register", "Optional registration with capacity, waitlist, invitations and a public form. No staff account is required for an attendee."],
      [icons.badge, "Attend", "Participant lists, printable badges, attendance and reports stay with the site that owns the event."],
      [icons.megaphone, "Inform", "Updates, galleries and resources keep participants and the public aligned after publication."],
    ];
    events.forEach((item, i) => {
      const y = 1.2 + i * 1.38;
      card(s, 0.55, y, 12.2, 1.24);
      s.addImage({ data: item[0], x: 0.8, y: y + 0.4, w: 0.4, h: 0.4 });
      s.addText(item[1], { x: 1.45, y: y + 0.16, w: 10.9, h: 0.36, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[2], { x: 1.45, y: y + 0.58, w: 10.9, h: 0.48, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Events are a site service with privacy controls, not a plugin.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "University services" });
    s.addText("UoGGebeya is the university shop", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    card(s, 0.55, 1.25, 7.5, 5.4);
    s.addText("What the shop sells", { x: 0.85, y: 1.5, w: 6.9, h: 0.4, fontSize: 20, bold: true, color: "173B1B", margin: 0, isTextBox: true });
    const shop = [
      "Campus products such as apparel, publications, images and videos",
      "Colour and size options, each with its own stock and preview",
      "A public catalogue, cart and checkout on the site",
      "Payment through UoGPay when that service is available",
      "Campus pickup or bank transfer when online payment is not used",
      "Digital downloads released only after the order is paid",
      "Orders, fulfillment and reports stay with the shop roles",
    ];
    shop.forEach((line, i) => {
      s.addText(line, { x: 0.85, y: 2.05 + i * 0.58, w: 6.9, h: 0.5, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    card(s, 8.3, 1.25, 4.45, 5.4, "173B1B");
    s.addText("Why it matters", { x: 8.6, y: 1.55, w: 3.9, h: 0.45, fontSize: 20, bold: true, color: "FBD632", margin: 0, isTextBox: true });
    s.addText("The shop gives the university a governed way to present and sell its own products. Stock is reserved when an order is placed and restored if payment fails. Shop staff cannot mark an order paid in place of the UoGPay confirmation.", {
      x: 8.6, y: 2.25, w: 3.9, h: 3.8, fontSize: 16, color: "FFFFFF", margin: 0, isTextBox: true,
    });
    s.addNotes("Gebeya is shipped and turned on per site. Do not say every site already sells.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "University services" });
    s.addText("People, study and opportunity", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const people = [
      [icons.users, "Staff profiles", "Public directories of staff, leadership, affiliations and research interests, scoped to the site and its organization."],
      [icons.library, "Who's Who", "Distinguished profiles move through application, review, approval and publication. Only published profiles appear in the public directory."],
      [icons.academic, "Course catalogue", "Programmes, curricula and courses are published for students and the public, including outcomes and approved resources."],
      [icons.briefcase, "Job notices", "Vacancies, categories and follow-up notices are published per site. The public can search and filter them."],
      [icons.doc, "Documents", "Policies, forms and publications are categorized, versioned and released through the same publishing discipline."],
      [icons.megaphone, "News and outreach", "Posts, events and social links give each site a channel for announcements without a separate marketing system."],
    ];
    people.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.8;
      card(s, x, y, 3.95, 2.6);
      s.addImage({ data: item[0], x: x + 0.22, y: y + 0.22, w: 0.36, h: 0.36 });
      s.addText(item[1], { x: x + 0.68, y: y + 0.24, w: 3.05, h: 0.36, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[2], { x: x + 0.22, y: y + 0.8, w: 3.5, h: 1.55, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Cover staff, Who's Who, courses, jobs, documents and news together as the public knowledge of the university.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "University services" });
    s.addText("AI assistance for visitors and staff", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    card(s, 0.55, 1.2, 6.1, 5.45);
    s.addText("Visitor Assistant", { x: 0.85, y: 1.4, w: 5.5, h: 0.4, fontSize: 20, bold: true, color: "173B1B", margin: 0, isTextBox: true });
    const visitor = [
      "Answers from that site's published pages, news, documents, staff, events, jobs and knowledge articles.",
      "Cites the source a visitor can open. If the site has no answer, it says so.",
      "Does not search the open web or open links found in site content.",
      "Offers starting questions such as upcoming events, latest news and staff.",
      "A visitor can mark an answer useful or not. The site can set the chatbot name.",
    ];
    visitor.forEach((line, i) => {
      s.addText(line, { x: 0.85, y: 1.95 + i * 0.85, w: 5.5, h: 0.78, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    card(s, 6.9, 1.2, 5.85, 5.45, "173B1B");
    s.addText("Administrative AI Agent", { x: 7.2, y: 1.4, w: 5.3, h: 0.4, fontSize: 20, bold: true, color: "FBD632", margin: 0, isTextBox: true });
    const adminAsk = [
      "Signed-in staff can ask about statistics, permissions and records their role allows them to see.",
      "Quick questions cover events, unpublished content and how to create a page.",
      "The assistant explains the steps. A person still reviews, approves and publishes.",
      "It does not save, submit, approve, delete or change a permission.",
      "A signed-in user can save a conversation and open it again later.",
    ];
    adminAsk.forEach((line, i) => {
      s.addText(line, { x: 7.2, y: 1.95 + i * 0.85, w: 5.25, h: 0.78, fontSize: 14, color: "FFFFFF", margin: 0, isTextBox: true });
    });
    s.addNotes("Stress the boundary: assistance, not autonomous administration.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "University services" });
    s.addText("How the university keeps the assistant useful", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const assist = [
      [icons.doc, "Site knowledge", "Each office can publish knowledge articles for its own site. Only published articles are used in public answers."],
      [icons.spark, "Site boundary", "The assistant answers from one site. University Main does not silently read another college's unpublished work."],
      [icons.chartDark, "Oversight", "Site administrators can see questions, failures, feedback and how the service is being used."],
      [icons.lockDark, "Provider control", "Platform administrators choose the model provider and agents. Keys are stored and are not shown again."],
      [icons.warn, "When the model is down", "The visitor still receives the retrieved site text, with a clear notice that the AI service is unavailable."],
      [icons.shieldDark, "A person stays responsible", "A request cannot make the assistant publish, approve or change access. Institutional workflow remains with staff."],
    ];
    assist.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addImage({ data: item[0], x: x + 0.22, y: y + 0.22, w: 0.34, h: 0.34 });
      s.addText(item[1], { x: x + 0.66, y: y + 0.22, w: 3.05, h: 0.4, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[2], { x: x + 0.22, y: y + 0.8, w: 3.5, h: 1.5, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Cover the knowledge base, oversight and the no-write rule. Do not promise a language other than English.");
  }

  pres.addSection({ title: "Governance" });
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Governance" });
    s.addText("Management, roles and accountability", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const roles = [
      ["Platform", "Opens sites, sets platform services, and reviews the whole activity history."],
      ["Organization", "Manages a college or office, its child units, sites and people."],
      ["Site", "Runs one website: content, modules, users and that site's audit history."],
      ["Specialist", "Editors, publishers, finance officers, event managers and shop roles do one job."],
    ];
    roles.forEach((item, i) => {
      const x = 0.55 + i * 3.15;
      card(s, x, 1.25, 3.0, 2.7);
      s.addText(item[0], { x: x + 0.2, y: 1.45, w: 2.6, h: 0.45, fontSize: 18, bold: true, color: "0A74FB", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: 2.05, w: 2.6, h: 1.6, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    card(s, 0.55, 4.2, 12.2, 2.4);
    s.addText("Staff sign in once, including with a University of Gondar Microsoft 365 account after that sign-in is configured. Platform settings cover mail, lockout, idle time and two-factor authentication. The activity history records changes and access decisions. Each record is sealed to the one before it. Site administrators see their own site. Platform administrators see the university.", {
      x: 0.85, y: 4.45, w: 11.6, h: 1.9, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addNotes("Governance is the management counterpart to the technical audit design.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Governance" });
    s.addText("What each part of the university gains", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const offices = [
      ["Leadership", "One public university, one console and a record of what changed across the sites."],
      ["Colleges and offices", "A site from a template, with only the services that office is ready to run."],
      ["Finance", "UoGPay services, bank-transfer verification, receipts and payment reports."],
      ["Academic offices", "Staff profiles, programmes, courses, jobs and documents under the same publishing rules."],
      ["Communications", "News, events, the public calendar and social links, without a separate marketing system."],
      ["Students and partners", "Find a person or programme, register, pay, buy, verify a receipt and ask the site assistant."],
    ];
    offices.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.22, y: y + 0.24, w: 3.5, h: 0.5, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.22, y: y + 0.9, w: 3.5, h: 1.35, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Tie the platform to the offices that will use it, not only to information technology.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Governance" });
    s.addText("WordPress sites and the university platform", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const table = [
      [
        { text: "Question", options: { fill: { color: "173B1B" }, color: "FFFFFF", bold: true } },
        { text: "Today", options: { fill: { color: "173B1B" }, color: "FFFFFF", bold: true } },
        { text: "Digital platform", options: { fill: { color: "173B1B" }, color: "FFFFFF", bold: true } },
      ],
      ["A new college site", "New WordPress deployment and customization", "Create the site from a template"],
      ["Databases", "One database for each site", "One shared university database"],
      ["Sign-in", "Separate accounts on each site", "One university sign-in and scoped roles"],
      ["Publishing", "Mostly pages and posts", "Workflow, builder, documents and shared modules"],
      ["Payments and shop", "Outside the website estate", "UoGPay and UoGGebeya on the site"],
      ["Events, staff, courses, jobs", "Custom work on each site", "Standard modules, enabled where needed"],
      ["Oversight", "Hard to review 38 systems together", "One console and a sealed activity history"],
    ];
    s.addTable(table, {
      x: 0.55, y: 1.2, w: 12.2, h: 5.5, colW: [3.1, 4.5, 4.6],
      border: [{ pt: 0, color: "FFFFFF" }, { pt: 0, color: "FFFFFF" }, { pt: 0.5, color: "E4EBE3" }, { pt: 0, color: "FFFFFF" }],
      fontFace: "Calibri", fontSize: 14, color: "1C3320", valign: "middle",
      align: "left",
    });
    s.addNotes("This comparison is the slide leadership will remember.");
  }

  pres.addSection({ title: "Decision" });
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Decision" });
    s.addText("A practical path for the university", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Management briefing");
    const path = [
      ["1", "Confirm the platform", "Agree that new sites are created on the platform, not as new WordPress deployments."],
      ["2", "Move University Main", "Establish the main public site, identity, domains and publishing workflow."],
      ["3", "Bring colleges across", "Create each child site from the college template and migrate approved content."],
      ["4", "Turn on services", "Enable events, staff, courses, jobs, UoGPay, the shop and the assistant where the office is ready."],
      ["5", "Retire the old installs", "Close a WordPress site only after its content, address and owners have moved."],
    ];
    path.forEach((item, i) => {
      const y = 1.15 + i * 1.08;
      s.addShape("ellipse", { x: 0.6, y: y + 0.08, w: 0.62, h: 0.62, fill: { color: "173B1B" } });
      s.addText(item[0], { x: 0.6, y: y + 0.18, w: 0.62, h: 0.42, fontSize: 16, bold: true, color: "FBD632", align: "center", margin: 0, isTextBox: true });
      s.addText(item[1], { x: 1.5, y, w: 10.9, h: 0.36, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[2], { x: 1.5, y: y + 0.38, w: 10.9, h: 0.4, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Present this as a migration path, not a date commitment.");
  }
  {
    const s = pres.addSlide({ masterName: "DARK", sectionTitle: "Decision" });
    s.addImage({ path: LOGO, x: 0.7, y: 0.5, w: 1.05, h: 0.68 });
    s.addText("The next site should be a decision,\nnot a deployment.", { placeholder: "title" });
    s.addText("One platform can carry the university's websites, payments, events, shop, academic visibility and assistance, under one identity and one record of what changed.", {
      x: 0.7, y: 4.15, w: 11.2, h: 1.2, fontSize: 18, color: "FFFFFF", margin: 0, isTextBox: true,
    });
    s.addText("University of Gondar Digital Platform", { x: 0.7, y: 6.6, w: 8, h: 0.3, fontSize: 14, color: "FBD632", margin: 0, isTextBox: true });
    s.addNotes("Close by asking leadership to stop new WordPress deployments and adopt the platform path.");
  }

  const file = path.join(__dirname, "UoG-Digital-Platform-Management.pptx");
  await pres.writeFile({ fileName: file });
  await applyTheme(file, THEME);
  return file;
}

async function buildTechnical(icons) {
  const pres = new pptxgen();
  pres.defineLayout({ name: "WIDE", width: 13.333, height: 7.5 });
  pres.layout = "WIDE";
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  pres.title = "University of Gondar Digital Platform — Technical briefing";
  pres.author = "University of Gondar";
  pres.subject = "Technical presentation of the university digital platform";
  addLayouts(pres);

  pres.addSection({ title: "Opening" });
  {
    const s = pres.addSlide({ masterName: "DARK", sectionTitle: "Opening" });
    s.addImage({ path: LOGO, x: 0.7, y: 0.42, w: 1.15, h: 0.75 });
    s.addText("TECHNICAL BRIEFING", { x: 2.05, y: 0.58, w: 6, h: 0.4, fontSize: 14, color: "FBD632", margin: 0, isTextBox: true, charSpacing: 1.2 });
    s.addText("How the university platform\nis built and operated", { placeholder: "title" });
    s.addText("Architecture, tenancy, modules, identity, payments, assistance and the controls that replace 38 separate WordPress deployments.", {
      x: 0.7, y: 4.15, w: 11, h: 0.9, fontSize: 18, color: "FFFFFF", margin: 0, isTextBox: true,
    });
    s.addText("Technical team  ·  December 2026", { x: 0.7, y: 6.7, w: 8, h: 0.3, fontSize: 14, color: "FBD632", margin: 0, isTextBox: true });
    s.addNotes("This deck is for engineers and operators. Management outcomes are in the companion deck.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Opening" });
    s.addText("The estate this platform replaces", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const cols = [
      ["Current WordPress model", ["38 child sites", "A WordPress install and database for each site", "A new deployment and customization for each new site", "Mostly CMS pages and posts", "Plugins and accounts differ by site"]],
      ["Platform model", ["One Django API and one PostgreSQL database", "Public and admin applications served through Nginx", "A site is a record, resolved by host name", "Modules enabled per site", "One identity realm and one audit history"]],
    ];
    cols.forEach((col, i) => {
      const x = 0.55 + i * 6.4;
      card(s, x, 1.2, 6.15, 5.4, i === 1 ? "173B1B" : "F4F7F2");
      s.addText(col[0], { x: x + 0.3, y: 1.42, w: 5.55, h: 0.5, fontSize: 20, bold: true, color: i === 1 ? "FBD632" : "173B1B", margin: 0, isTextBox: true });
      col[1].forEach((line, n) => {
        s.addText(line, { x: x + 0.3, y: 2.15 + n * 0.75, w: 5.55, h: 0.65, fontSize: 16, color: i === 1 ? "FFFFFF" : "1C3320", margin: 0, isTextBox: true });
      });
    });
    s.addNotes("State the operational contrast before the architecture.");
  }

  pres.addSection({ title: "Architecture" });
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Architecture" });
    s.addText("Runtime architecture", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const boxes = [
      ["Browser", "Public site and admin console"],
      ["Nginx", "Routes /, /admin and /api"],
      ["Next.js", "public-web and admin-web"],
      ["Django API", "REST, site context, workflows"],
      ["PostgreSQL", "Shared data and audit"],
      ["Keycloak", "OIDC identity"],
      ["Redis", "Cache and Celery broker"],
      ["MinIO", "Media and documents"],
    ];
    boxes.forEach((box, i) => {
      const x = 0.55 + (i % 4) * 3.15;
      const y = 1.25 + Math.floor(i / 4) * 2.15;
      card(s, x, y, 3.0, 1.95);
      s.addText(box[0], { x: x + 0.18, y: y + 0.28, w: 2.64, h: 0.45, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(box[1], { x: x + 0.18, y: y + 0.85, w: 2.64, h: 0.8, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addText("Celery workers and Beat run background work such as payment reconciliation. Docker Compose starts the stack, applies migrations and seeds the permission catalog.", {
      x: 0.55, y: 5.7, w: 12.2, h: 0.9, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addNotes("Walk the request from browser to data stores.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Architecture" });
    s.addText("A site is resolved from the request host", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const flow = [
      ["Host", "The public request arrives on a university or college host name."],
      ["Domain", "The platform maps that host to one site and rejects an unknown host."],
      ["Site context", "Public APIs return only that site's published configuration and modules."],
      ["Isolation", "A site id in a query string does not change the public site."],
    ];
    flow.forEach((item, i) => {
      const y = 1.2 + i * 1.35;
      s.addShape("roundRect", { x: 0.55, y, w: 2.3, h: 1.15, fill: { color: "173B1B" }, rectRadius: 0.08 });
      s.addText(item[0], { x: 0.7, y: y + 0.32, w: 2.0, h: 0.5, fontSize: 16, bold: true, color: "FFFFFF", align: "center", margin: 0, isTextBox: true });
      card(s, 3.1, y, 9.65, 1.15);
      s.addText(item[1], { x: 3.35, y: y + 0.3, w: 9.2, h: 0.55, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Host resolution is the tenancy boundary for public delivery.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Architecture" });
    s.addText("Organizations, sites and templates", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const items = [
      ["Organization tree", "University, colleges and units form the ownership tree. Sites belong to an organization unit."],
      ["Site record", "Code, name, language, status, domains and configuration live on the site. A domain maps one public host to that site."],
      ["Templates", "University Main, College, Research Center, Directorate, Administrative Unit and General Institutional Site are data, not code branches."],
      ["Provisioning", "Creating a site copies the template configuration and enables the Audit module. Other modules stay off until enabled."],
    ];
    items.forEach((item, i) => {
      const x = 0.55 + (i % 2) * 6.35;
      const y = 1.25 + Math.floor(i / 2) * 2.7;
      card(s, x, y, 6.1, 2.5);
      s.addText(item[0], { x: x + 0.28, y: y + 0.25, w: 5.5, h: 0.45, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.28, y: y + 0.85, w: 5.5, h: 1.35, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Provisioning is the technical replacement for a WordPress deployment.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Architecture" });
    s.addText("Modules are shipped once and enabled per site", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const modules = [
      "PAGES", "POSTS", "MENUS", "MEDIA", "VISUAL BUILDER",
      "DOCUMENTS", "EVENTS", "STAFF", "COURSES", "JOBS",
      "WHO'S WHO", "UOGPAY", "GEBEYA", "ASSISTANT", "AUDIT",
    ];
    modules.forEach((name, i) => {
      const x = 0.55 + (i % 5) * 2.5;
      const y = 1.2 + Math.floor(i / 5) * 1.15;
      s.addShape("roundRect", { x, y, w: 2.35, h: 0.95, fill: { color: name === "AUDIT" ? "173B1B" : "F4F7F2" }, rectRadius: 0.08 });
      s.addText(name, { x, y: y + 0.22, w: 2.35, h: 0.5, fontSize: 13, bold: true, color: name === "AUDIT" ? "FFFFFF" : "173B1B", align: "center", margin: 0, isTextBox: true });
    });
    s.addText("A module is usable only when it is implemented, globally enabled, and recorded as shipped. A site then enables it. Visual Builder requires Pages. Documents require Media. Audit is enabled for every site.", {
      x: 0.55, y: 4.85, w: 12.2, h: 1.5, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addNotes("List every shipped module so the technical audience sees the full catalog.");
  }

  pres.addSection({ title: "Identity and content" });
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Identity and content" });
    s.addText("Identity, roles and scope", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const bits = [
      [icons.lock, "Keycloak", "OIDC for the public site, the admin console and the API. Tokens do not grant application roles by themselves."],
      [icons.cog, "Database roles", "Permissions are evaluated from live assignments. Platform, organization and site scopes limit what a role can reach."],
      [icons.users, "Standard roles", "Platform administrator, organization administrator, site administrator, editor, reviewer, publisher, and specialist roles for events, payments, shop and Who's Who."],
      [icons.shieldDark, "Microsoft 365", "University accounts can sign in after the tenant application is configured. Personal Microsoft tenants are refused. Sign-in links an existing account."],
    ];
    bits.forEach((item, i) => {
      const y = 1.15 + i * 1.4;
      card(s, 0.55, y, 12.2, 1.26);
      s.addImage({ data: item[0], x: 0.8, y: y + 0.42, w: 0.38, h: 0.38 });
      s.addText(item[1], { x: 1.4, y: y + 0.14, w: 10.9, h: 0.34, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[2], { x: 1.4, y: y + 0.52, w: 10.9, h: 0.6, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Authorization is database-backed, not a WordPress capability copied per site.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Identity and content" });
    s.addText("CMS workflow, revisions and the visual builder", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const cms = [
      ["Content identity", "Pages, posts and later types share a site-owned record with a UUID. Status moves through draft, review, approval, publication, unpublish and archive."],
      ["Concurrency", "Updates use strong ETags. A stale save is rejected rather than overwriting another editor."],
      ["Revisions", "Published history is retained. Restore creates a new draft from an earlier revision."],
      ["Builder", "Visual Builder edits a page tree. Homepage templates for University Main, college and blank start a draft only after confirmation."],
      ["Chrome", "Header, footer, menus, menu locations, sidebars and appearance are site settings with their own publish steps."],
      ["Locales", "Sites carry a default language and enabled languages. Content stores a locale. This is not an automatic translation workflow."],
    ];
    cms.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.2, y: y + 0.2, w: 3.55, h: 0.45, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: y + 0.75, w: 3.55, h: 1.55, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Be precise: locale storage is not a translation product.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Identity and content" });
    s.addText("Media, documents and public chrome", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    card(s, 0.55, 1.25, 6.1, 5.35);
    s.addText("Files", { x: 0.85, y: 1.5, w: 5.5, h: 0.4, fontSize: 20, bold: true, color: "173B1B", margin: 0, isTextBox: true });
    s.addText("Uploads land in object storage. Media is site-scoped and can be referenced by pages and posts. Documents add categories, visibility, preview, publication and retention. A document stays private until it is published.", {
      x: 0.85, y: 2.15, w: 5.5, h: 2.4, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addText("Download and image routes check the site and the publication state before streaming a file.", {
      x: 0.85, y: 4.7, w: 5.5, h: 1.4, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    card(s, 6.9, 1.25, 5.85, 5.35);
    s.addText("Public presentation", { x: 7.2, y: 1.5, w: 5.3, h: 0.4, fontSize: 20, bold: true, color: "173B1B", margin: 0, isTextBox: true });
    s.addText("The public application renders the resolved site with the university logo fallback, header, footer and menus. A floating social bar uses the footer links for Facebook, X, LinkedIn, YouTube, Telegram, Instagram and TikTok.", {
      x: 7.2, y: 2.15, w: 5.3, h: 2.6, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addText("Institutional and high-contrast presets are the approved public themes.", {
      x: 7.2, y: 4.9, w: 5.3, h: 1.2, fontSize: 16, color: "1C3320", margin: 0, isTextBox: true,
    });
    s.addNotes("Do not claim custom header colour pickers; those remain a recommendation.");
  }

  pres.addSection({ title: "Modules" });
  {
    const s = pres.addSlide({ masterName: "SECTION", sectionTitle: "Modules" });
    s.addText("The service modules", { placeholder: "title" });
    s.addText("Shipped once. Enabled only on the sites that will operate them.", {
      x: 0.7, y: 4.2, w: 11.8, h: 0.45, fontSize: 18, color: "FBD632", align: "center", margin: 0, isTextBox: true,
    });
    s.addNotes("Section divider.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Modules" });
    s.addText("Staff, Who's Who and the course catalogue", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const blocks = [
      ["Staff directory", "Profiles, leadership, affiliations, credentials and research fields. Public lists are host-scoped. University Main may aggregate eligible sites and cannot write their records."],
      ["Who's Who", "Applications and staff-created profiles move through draft, review, approval and publication. Public applicants track a reference. Only published profiles are listed."],
      ["Course catalogue", "Programmes and courses publish outcomes, syllabus, ECTS, prerequisites and approved resources. Draft curricula stay off the public directory."],
    ];
    blocks.forEach((item, i) => {
      const y = 1.2 + i * 1.85;
      card(s, 0.55, y, 12.2, 1.7);
      s.addText(item[0], { x: 0.85, y: y + 0.2, w: 11.6, h: 0.4, fontSize: 18, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: 0.85, y: y + 0.7, w: 11.6, h: 0.75, fontSize: 15, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Aggregation is read-only. Say that explicitly.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Modules" });
    s.addText("Events and job notices", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    card(s, 0.55, 1.2, 6.15, 5.45);
    s.addText("Events", { x: 0.85, y: 1.42, w: 5.55, h: 0.4, fontSize: 20, bold: true, color: "173B1B", margin: 0, isTextBox: true });
    const ev = ["Settings, categories, sessions, calendar and room checks", "Speakers, people, gallery, resources and updates", "Registration with capacity, waitlist and invitations", "Badges, attendance and CSV export for administrators", "Public pages omit participant contact details", "Event managers see only the events assigned to them"];
    ev.forEach((line, i) => s.addText(line, { x: 0.85, y: 2.05 + i * 0.68, w: 5.55, h: 0.6, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true }));
    card(s, 6.95, 1.2, 5.8, 5.45);
    s.addText("Job notices", { x: 7.25, y: 1.42, w: 5.25, h: 0.4, fontSize: 20, bold: true, color: "173B1B", margin: 0, isTextBox: true });
    const jobs = ["Per-site activation and typed settings", "Public search, filters and A–Z browsing", "Vacancies, categories and attributes", "Attached documents with controlled download", "Follow-up notices on a vacancy", "Organization scope and main-site aggregation"];
    jobs.forEach((line, i) => s.addText(line, { x: 7.25, y: 2.05 + i * 0.68, w: 5.25, h: 0.6, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true }));
    s.addNotes("Events and jobs are full modules, not page templates.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Modules" });
    s.addText("UoGPay payment control", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const states = ["Pending", "Awaiting verification", "Paid", "Failed", "Expired", "Cancelled"];
    states.forEach((state, i) => {
      const x = 0.55 + i * 2.1;
      s.addShape("roundRect", { x, y: 1.2, w: 1.98, h: 0.7, fill: { color: state === "Paid" ? "173B1B" : "F4F7F2" }, rectRadius: 0.06 });
      s.addText(state, { x, y: 1.32, w: 1.98, h: 0.46, fontSize: 12, bold: true, color: state === "Paid" ? "FFFFFF" : "173B1B", align: "center", margin: 0, isTextBox: true });
    });
    const rules = [
      ["Idempotency", "A repeated create with the same access key returns the same payment. The server stores only a hash of that key."],
      ["Confirmation", "Paid needs a verified provider notice and server query, a reconciliation re-check, or finance verification of a transfer."],
      ["Return page", "The browser return uses a short-lived signed grant. Viewing or refreshing never starts a second checkout."],
      ["Receipt", "A paid order gets a locked receipt number, token and verification code. Public checks are throttled and mask the payer name."],
      ["Connected systems", "Another university system may start a payment. UoGPay owns the price, posts the result, and keeps test payments out of reports."],
      ["Gateways", "Telebirr, Chapa, SantimPay and bank transfer are installed. A mode change is refused while a checkout is open."],
    ];
    rules.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 2.15 + Math.floor(i / 3) * 2.3;
      card(s, x, y, 3.95, 2.12);
      s.addText(item[0], { x: x + 0.18, y: y + 0.14, w: 3.6, h: 0.34, fontSize: 15, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.18, y: y + 0.52, w: 3.6, h: 1.45, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Describe controls. Do not state that a particular gateway is live in production.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Modules" });
    s.addText("UoGGebeya checkout and stock", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const steps = [
      ["Catalogue", "Categories, products, variants, stock and preview images. The cart cannot exceed remaining stock."],
      ["Order", "Checkout creates the order and, when UoGPay is ready, a payment for the cart total in ETB."],
      ["Payment", "Online checkout opens the selected provider. Transfers follow the UoGPay instructions."],
      ["Settlement", "The order becomes paid only when UoGPay marks the payment paid. Failure restores stock."],
      ["Fulfillment", "Shop roles cover catalogue, orders, fulfillment, reports and read-only audit. Downloads go to the paid order holder."],
      ["Boundary", "The shop payment service is not listed on the public UoGPay catalogue. A recorded refund does not reverse the provider receipt."],
    ];
    steps.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.22, y: y + 0.22, w: 3.5, h: 0.4, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.22, y: y + 0.75, w: 3.5, h: 1.55, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Stock and payment confirmation are the two technical guarantees.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Modules" });
    s.addText("Assistant retrieval and isolation", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const rows = [
      ["Source set", "Published pages, posts, documents, staff, events, jobs and knowledge articles for one site. Counts only when asked."],
      ["Unpublished data", "Returned only when the signed-in user's current site permissions allow that read."],
      ["No outside knowledge", "The assistant does not search the web or open links found in site content. Missing facts are reported as not found on this site."],
      ["Two widgets", "Visitor Assistant on the public host. Administrative AI Agent in site and platform administration."],
      ["No silent writes", "The assistant does not save, submit, approve, publish, delete or change permissions."],
      ["Providers", "Several agents can be saved. One enabled agent with a key answers. Keys are stored encrypted and are not shown again."],
    ];
    rows.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.2, y: y + 0.2, w: 3.55, h: 0.4, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: y + 0.72, w: 3.55, h: 1.6, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Isolation and the no-write rule are the points to defend.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Modules" });
    s.addText("Assistant knowledge, answers and oversight", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const assistOps = [
      ["Knowledge base", "Site staff maintain categories and articles. Only published articles enter a public answer."],
      ["Retrieval", "Ranking uses word matches, synonyms, trigram similarity and site-scoped embeddings, then keeps the best passages."],
      ["Citations", "An answer can cite a public page, post, document, event, staff profile or job. Administration answers link to the matching screen."],
      ["Conversations", "A signed-in user can save, search, rename and reopen a conversation. Permissions are checked again before an earlier answer is shown."],
      ["Safety checks", "A reply that claims a write, or repeats unpublished text the caller cannot see, is replaced. Chat is rate limited."],
      ["Oversight", "Site analytics cover questions, duration, tokens, failures, fallbacks and feedback. Appearance sets the public name, colour and width."],
    ];
    assistOps.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.2, y: y + 0.2, w: 3.55, h: 0.4, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: y + 0.72, w: 3.55, h: 1.6, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("If the model is unavailable, the response says so and still shows the retrieved site text.");
  }

  pres.addSection({ title: "Controls and operations" });
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Controls and operations" });
    s.addText("Tamper-evident audit", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const audit = [
      ["Same transaction", "A business write and its audit event commit together. An audit failure rolls the change back."],
      ["Sanitized snapshots", "Domains pass allowlisted fields. The writer also redacts keys that look like passwords, tokens or secrets."],
      ["Hash chain", "Each event stores the previous hash and its own SHA-256 digest. A later edit or deletion breaks verification."],
      ["Two ledgers", "Change history and authorization decisions are sealed separately and checked from the Audit screen."],
      ["Read scope", "Platform administrators see the whole history. Site administrators see their site. Export is itself recorded."],
      ["Append only", "Application roles cannot update or delete audit rows. There is no purge workflow in this release."],
    ];
    audit.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.2, y: y + 0.2, w: 3.55, h: 0.4, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: y + 0.75, w: 3.55, h: 1.55, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Be honest: the chain detects alteration by the application role. It is not a defense against a schema owner who rewrites hashes.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Controls and operations" });
    s.addText("Platform settings and operations", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const ops = [
      ["Mail", "SMTP or Microsoft 365. Secrets are encrypted and never returned. A test message goes to the signed-in administrator."],
      ["Sign-in security", "Login attempt limits, lockout, session idle time, two-factor requirement and password reset are platform settings."],
      ["UoGPay settings", "Platform payment mode, gateway configuration and connected systems live under Settings."],
      ["Release", "Compose brings up the stack. The backend entrypoint migrates with the migration role, then seeds roles. Health checks cover readiness."],
      ["Background work", "Celery handles reconciliation and other deferred jobs. Cache and broker Redis instances are separate."],
      ["Observability", "Request identifiers correlate API calls. Public and admin applications are separate Next.js deployments behind Nginx."],
    ];
    ops.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.2, y: y + 0.2, w: 3.55, h: 0.4, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: y + 0.75, w: 3.55, h: 1.55, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Operators need settings, mail, jobs and release sequence.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Controls and operations" });
    s.addText("Security boundaries to keep", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const bounds = [
      ["Site scope", "Admin APIs take the site from the URL and check membership. Public APIs take the site from the host."],
      ["Secrets", "Gateway keys, mail secrets, assistant keys and payment access keys are not returned to browsers after storage."],
      ["Payments", "Client return, receipt links and shop status cannot mark an order paid."],
      ["Files", "Private previews require authentication. Public files require publication."],
      ["Assistant", "Answers stay on one site and cannot perform administrative writes."],
      ["Audit", "History is readable by permission and is not editable through the application."],
    ];
    bounds.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.2, y: y + 0.22, w: 3.55, h: 0.4, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: y + 0.78, w: 3.55, h: 1.5, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("These are the controls a reviewer should test during migration.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Controls and operations" });
    s.addText("Moving a WordPress site onto the platform", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const mig = [
      ["Inventory", "Record the host, owners, menus, pages, media and any custom plugin behaviour for that WordPress site."],
      ["Create", "Provision the site under the correct organization from the matching template, then assign its domain."],
      ["Map", "Move pages, posts, documents and media into the CMS workflow. Rebuild menus, header and footer."],
      ["Enable", "Turn on only the modules that site will operate, then load staff, courses, events or payments as required."],
      ["Verify", "Check host resolution, publishing, permissions, public routes and the site audit history."],
      ["Retire", "Keep the WordPress site until the new address, content and operators are accepted. Then remove the old install and database."],
    ];
    mig.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.22, y: y + 0.22, w: 3.5, h: 0.4, fontSize: 16, bold: true, color: "0A74FB", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.22, y: y + 0.75, w: 3.5, h: 1.55, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("Migration is per site. Do not imply an automatic WordPress importer unless one is built.");
  }
  {
    const s = pres.addSlide({ masterName: "CONTENT", sectionTitle: "Controls and operations" });
    s.addText("Boundaries of the current release", { placeholder: "title" });
    footer(s, "University of Gondar  ·  Technical briefing");
    const limits = [
      ["Not a WordPress clone", "Plugin compatibility is not a goal. Sites use the platform modules and templates."],
      ["No automatic translation", "Language fields exist. A translation workflow is not claimed."],
      ["Research portal", "A feasibility review exists for a research catalogue. It is not a shipped module."],
      ["Appearance", "Approved presets and site logo are in place. Free-form colour editing is not part of the current release."],
      ["Gateway readiness", "A gateway is usable only after its credentials, callback path and provider activation are complete."],
      ["Assistant language", "Answers are produced in English from the site sources."],
    ];
    limits.forEach((item, i) => {
      const x = 0.55 + (i % 3) * 4.15;
      const y = 1.2 + Math.floor(i / 3) * 2.75;
      card(s, x, y, 3.95, 2.55);
      s.addText(item[0], { x: x + 0.2, y: y + 0.22, w: 3.55, h: 0.55, fontSize: 16, bold: true, color: "173B1B", margin: 0, isTextBox: true });
      s.addText(item[1], { x: x + 0.2, y: y + 0.9, w: 3.55, h: 1.4, fontSize: 14, color: "1C3320", margin: 0, isTextBox: true });
    });
    s.addNotes("State limits so the technical team does not over-promise during rollout.");
  }
  {
    const s = pres.addSlide({ masterName: "DARK", sectionTitle: "Controls and operations" });
    s.addImage({ path: LOGO, x: 0.7, y: 0.5, w: 1.05, h: 0.68 });
    s.addText("One stack.\nThirty-eight sites become records.", { placeholder: "title" });
    s.addText("The engineering task is to operate one platform, migrate each WordPress site onto it, and enable services only where the owning office is ready.", {
      x: 0.7, y: 4.2, w: 11.2, h: 1.15, fontSize: 18, color: "FFFFFF", margin: 0, isTextBox: true,
    });
    s.addText("University of Gondar Digital Platform", { x: 0.7, y: 6.6, w: 8, h: 0.3, fontSize: 14, color: "FBD632", margin: 0, isTextBox: true });
    s.addNotes("Close on the operating model: sites are records, services are modules.");
  }

  const file = path.join(__dirname, "UoG-Digital-Platform-Technical.pptx");
  await pres.writeFile({ fileName: file });
  await applyTheme(file, THEME);
  return file;
}

async function main() {
  const icons = {
    library: await icon(HiOutlineBuildingLibrary, "173B1B"),
    globe: await icon(HiOutlineGlobeAlt, "FFFFFF"),
    shield: await icon(HiOutlineShieldCheck, "FFFFFF"),
    shieldDark: await icon(HiOutlineShieldCheck, "173B1B"),
    globeDark: await icon(HiOutlineGlobeAlt, "173B1B"),
    chartDark: await icon(HiOutlineChartBar, "173B1B"),
    lockDark: await icon(HiOutlineLockClosed, "173B1B"),
    card: await icon(HiOutlineCreditCard, "173B1B"),
    calendar: await icon(HiOutlineCalendarDays, "173B1B"),
    shop: await icon(HiOutlineShoppingBag, "173B1B"),
    users: await icon(HiOutlineUserGroup, "173B1B"),
    academic: await icon(HiOutlineAcademicCap, "173B1B"),
    spark: await icon(HiOutlineSparkles, "173B1B"),
    news: await icon(HiOutlineNewspaper, "173B1B"),
    briefcase: await icon(HiOutlineBriefcase, "173B1B"),
    doc: await icon(HiOutlineDocumentText, "173B1B"),
    lock: await icon(HiOutlineLockClosed, "173B1B"),
    server: await icon(HiOutlineServerStack, "FFFFFF"),
    squares: await icon(HiOutlineSquares2X2, "173B1B"),
    megaphone: await icon(HiOutlineMegaphone, "173B1B"),
    chart: await icon(HiOutlineChartBar, "FFFFFF"),
    check: await icon(HiOutlineCheckCircle, "173B1B"),
    warn: await icon(HiOutlineExclamationTriangle, "173B1B"),
    cog: await icon(HiOutlineCog6Tooth, "173B1B"),
    language: await icon(HiOutlineLanguage, "173B1B"),
    photo: await icon(HiOutlinePhoto, "173B1B"),
    audit: await icon(HiOutlineClipboardDocumentCheck, "173B1B"),
    badge: await icon(HiOutlineClipboardDocumentCheck, "173B1B"),
  };
  const management = await buildManagement(icons);
  const technical = await buildTechnical(icons);
  console.log(management);
  console.log(technical);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
