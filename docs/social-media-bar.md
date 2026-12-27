# Floating social media bar

Public pages show a floating bar on the left edge with links to the site's official social media
accounts. It comes from `SocialMediaBar` in `@uog/ui` (`frontend/packages/ui/src/social-share.tsx`).
The public chrome (`apps/public-web/src/public-menus.tsx`) renders it once for every public route.

## Where the links come from

The bar uses the same settings as the site footer, so admins manage them in one place:
**Site administration → Footer**.

- **Social links:** every platform with a link becomes a tile. The supported platforms are
  Facebook, X, LinkedIn, YouTube, Telegram, Instagram and TikTok, shown in that order.
- **Email:** if the footer has a contact email, an **Email us** tile opens the visitor's mail app.

Only `http:` and `https:` profile URLs are used. If a site has no social links or email, the bar
is not shown.

## Behaviour

- Profile links open in a new tab with `rel="noopener noreferrer"`. No third-party script,
  tracking pixel or SDK is loaded.
- A tab in the site's secondary colour collapses and expands the bar. The choice is remembered
  in `localStorage` (`uog.social.collapsed`). On screens narrower than 900 px the bar starts
  collapsed, so it never covers content.
- Accessibility:
  - The bar is a navigation landmark named "<Site> on social media".
  - Each tile has an accessible name, e.g. "University of Gondar on Facebook (opens in a new tab)".
  - The toggle uses `aria-expanded` and `aria-controls`.
  - Tooltips do not open on touch.
  - The slide-in animation respects `prefers-reduced-motion`.
  - The bar is hidden when printing.

## Tests

`frontend/packages/ui/src/social-share.test.tsx` covers:

- the platform order and the email tile
- dropping unsafe URLs, duplicate platforms and invalid emails
- rendering nothing when there are no links
- link attributes
- toggling and remembering the collapsed state
