# University of Gondar management walkthrough

Local Main Site, 18 December 2026. Open [localhost](http://localhost/) in a signed-out browser. Use a separate signed-in window for [Main Site Pages](http://localhost/admin/sites/17/admin/pages). The demo lives in the local database and media store. A fresh checkout alone will not reproduce it.

## Suggested five-minute demonstration

1. Show the [desktop homepage](enhanced1440.png) and [phone layout](enhanced390.png). Switch slides using the arrow buttons, then open **About Us → President’s Message**. Show the [portrait and message](presidents-message.png), [history](our-history.png) and [board](uog-board-members.png).
2. Open [Academic units](http://localhost/academic-units) and [Administration](http://localhost/administration) to demonstrate nested navigation. College websites and service portals open their real external destinations and require internet access.
3. Open [University News](http://localhost/posts/categories/university-news) and the [Queen’s University story](http://localhost/posts/university-2026-05-06-2). The [archive](university-news.png) uses local publication dates. Original article dates and source links are in the articles.
4. In Site Administration, open the **University of Gondar** homepage in Visual Builder. Show the editable hero, news feed and President’s Message. Use preview and leave without saving to keep the demonstration unchanged.

## Scope and checks

Homepage revision 11 follows an Addis Ababa University–style section order (hero slider with info cards, impact numbers, quick links, campus life, photo grid, What’s New, academic community carousel, partners, initiatives, resources) filled with University of Gondar content from uog.edu.et. Amharic news was removed from the homepage. Events and announcements still link to the official calendar because the Main Site Events module is disabled. The statistics are a snapshot of the university homepage. Confirm them before an external presentation. The published footer now uses the official contact details and Facebook, LinkedIn, YouTube, Telegram and X destinations. The old newsletter link was removed because it pointed to the university homepage rather than a signup form. The previous footer is available through footer history.

Edge at 1440 and 390 pixels showed the section headings and all five profile links, with no horizontal overflow or failed image decodes after loading lazy images. External account ownership and service availability were not independently verified.

The [official university website](https://uog.edu.et/) supplied the navigation, article text and images. This is a CMS adaptation of the primary navigation with 52 source-based Pages, local directory Pages, five news articles and 20 images. The source includes conflicting historical presidential tenure labels. The local leadership page omits the outdated current-president label. Check institutional details with Communications before public release.

The demo excludes the full historical WordPress archive, embedded forms and plugin functionality. Ethics and Anti-Corruption and Collaborative Research Projects had empty source bodies. The STEM link returned a missing page. Those three links were omitted. The existing local footer contact and subscription settings were retained. External services and submissions were not tested.

All [65 distinct local primary navigation targets](navigation.json) returned HTTP 200 from their corresponding public APIs, including Site context for the root. Edge checks covered the homepage at 1440 and 390 pixels and desktop history, President, board, academic units, colleges, administration, research, services, contact, news archive and article detail routes. Four carousel tests passed.

## Restore the previous local presentation

The previous homepage and menus were retained. Review [previous assignments](previous-assignments.json) before restoring so later edits are preserved. In Main Site settings reassign the previous published homepage. In menu locations restore the recorded header, secondary and ordered footer menus and publish each location. The sidebar was unchanged. Restoring the navigation does not unpublish the demo articles or Pages. Unpublish those separately if the demo needs to be withdrawn.
