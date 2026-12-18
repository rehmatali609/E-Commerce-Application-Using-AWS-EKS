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
