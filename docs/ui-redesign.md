# Storefront UI/UX redesign

The web front end (`web/static`) was rebuilt with an off-white, navy and royal-blue
theme. It still uses AngularJS and calls exactly the same `/api/*` endpoints, so no
backend service, Helm value or smoke test had to change.

## What changed

| Area | Before | After |
|---|---|---|
| Home | Text page about the original demo | Hero, category cards, featured products with ratings, "8 microservices" band |
| Shop | Sidebar list of names | `/shop` grid with category chips, sort, "in stock only" filter, skeleton loading |
| Product | Image, raw text, quantity box | Two-column page, stock status, quantity stepper, Add to cart / Buy now, interactive star rating, related products |
| Cart | Plain table | Line items with images, +/- stepper, remove, order summary card, empty state |
| Checkout | Unstyled form | 4-step progress bar, country select, city autocomplete, live quote card, review page, success screen with order id |
| Account | Two raw tables | Tabbed sign in / register with validation, profile, KPIs and order history cards, sign out |
| New: System status (`/status`) | none | Live health check of every service through the ingress, latency, auto-refresh every 10 s |
| New: Architecture (`/about`) | none | Diagram of ALB, EKS, services and data stores, platform features, CI/CD pipeline |

## Round 2: bento layout and new illustrations
- The app sits in a rounded frame on a soft blue backdrop; the header has a pill search with a round search button, round icon buttons and an account pill.
- The home page is a bento grid: a large hero tile with a rotating featured-robot carousel (auto-advances, prev/next, dots), a category tile, a tall spotlight tile (top rated once ratings exist), a "more robots" tile, a reach stat tile and a live system-status tile that health-checks the services.
- Pill call-to-action buttons with a round arrow, rounder product cards with a corner arrow, and a product page laid out as tiles (image, details, buy box, at-a-glance specs, rating).
- All 11 product images were redrawn as original 3D-style illustrations. They are generated from `web/art/robots.js` (SVG sources in `web/art/svg/`), so they can be edited and regenerated.
- nginx now sends `Cache-Control: no-cache` for HTML templates, CSS and JS, and the CSS/JS links are versioned, so browsers pick up a new release straight away instead of showing a cached old design.

## UX fixes
- The session id and signed-in user are kept in `localStorage`, so refreshing the page no longer loses the cart.
- Registering now moves the anonymous cart to the new account (only login did before).
- Toast notifications for add to cart, rating, order placed and errors; the header cart shows item count and total.
- Responsive layout with a mobile menu; keyboard focus styles, skip link and reduced-motion support.
- AngularJS 1.8.3 is served from `web/static/lib` instead of a CDN, so the shop works without outside access.
- The original Instana branding was replaced with an original Robot Shop logo (`media/logo.svg`).

## Screenshots
Taken with Playwright against the real services (`docs/screenshots/ui/`), including a
full purchase as an anonymous shopper and as a registered user.
