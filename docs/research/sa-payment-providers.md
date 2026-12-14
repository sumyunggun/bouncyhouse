# SA payment providers for deposit/balance collection

Research for GitHub issue #3. Scope: which South African payment provider(s) bouncyhouse
should use to collect booking deposits and balances online, paid by a guest (no login) via
an "Invoice", settling to a South African bank account. Scale: ~5-50 bookings/month.

All fee figures below are **excluding 15% VAT** unless stated otherwise, quoted directly
from each provider's own pricing/docs pages (or their own support articles) on 2026-12-14.
Published rates change — re-check the linked pages before relying on exact numbers.

## Providers compared

### PayFast

- **ZAR support**: Native SA gateway, ZAR only.
- **Card + EFT**: Visa/Mastercard/cheque cards, Instant EFT, Capitec Pay, debit cards (rate
  not published separately).
- **Fees** ([payfast.io/fees](https://payfast.io/fees)):
  - Card (credit/cheque): **3.2% + R2.00** per transaction.
  - Instant EFT: **2.0%**, minimum R2.00.
  - Refunds: R2.00 each.
  - No monthly or setup fee — "only pay for transactions made".
  - Custom pricing available above ~R50,000/month average over 3 months.
- **Payouts**: Funds clear after a 48-hour bank clearing hold, then standard payout lands
  in your SA bank account within 2 working days, for a flat **R8.70** fee regardless of
  payout value. A paid "Immediate Payout" option exists (0.8%, min R14) but one 2025
  HelloPeter review reports it sometimes sitting pending for days — not fully reliable.
  ([payfast.io/features/immediate-payout](https://payfast.io/features/immediate-payout/),
  [PayFast Kayako support article](https://payfast.kayako.com/article/87-setting-up-automated-payouts))
- **PCI burden**: PayFast states it is a **PCI DSS Level 1 Service Provider**. Using its
  hosted "Onsite Payments"/Pay Now flow keeps card data off bouncyhouse's servers, so
  bouncyhouse would only need the lightest PCI self-assessment (SAQ A).
- **Integration**: Pay Now buttons, redirect/hosted "Custom Integration", and an "Onsite
  Payments" embedded checkout. Payment confirmation arrives via **ITN (Instant Transaction
  Notification)** — an old-style form-urlencoded webhook POST, not JSON. This is well suited
  to a public Supabase Edge Function (deployed with `--no-verify-jwt` since PayFast can't
  send a Supabase JWT), but there's no official TypeScript/Deno SDK — the ITN signature
  validation logic (MD5 hash + optional server IP whitelist check) has to be ported by hand
  from PayFast's PHP reference implementation. No official Angular SDK; integration is just
  a redirect + webhook. ([dj-payfast ITN docs, for the field/validation shape](https://dj-payfast.readthedocs.io/en/latest/webhooks.html))

### Yoco

- **ZAR support**: Native SA gateway, ZAR only. Accepts foreign-issued cards (settled in rand).
- **Card + EFT**: Visa/Mastercard/Amex, Apple Pay/Google Pay; Diners Club not supported.
  EFT is supported specifically through **Yoco Invoices**, not the general card checkout.
- **Fees** ([yoco.com/za/pricing](https://www.yoco.com/za/pricing/)), "Online payments" table:
  - Local debit/credit card, Core plan, up to R50k/month: **2.95% + R2.00**.
  - Local debit/credit card, Pro plan: **2.80% + R2.00**.
  - International cards/Amex: **3.50% + R2.00** (Core).
  - Buy-now-pay-later: 5.25% + R5.00.
  - Core plan: R0/month. Pro plan: R499/month (adds free Fast Payouts, lower rates).
  - Custom pricing above R200k/month.
- **Payouts**: Standard payout 1-2 business days, free. "Fast Payouts" (by 8am next day):
  free on Pro, 0.75% (min R7.50) on Core. "Instant Payouts" (minutes): 1.00-1.50% (min
  R10-R15). So on the free tier, a same-day/near-instant payout costs extra; Pro's R499/month
  buys free fast payouts.
- **PCI burden**: Checkout API is a hosted payment page — "card details never touch your
  server" per Yoco's own page — again pushing bouncyhouse toward SAQ A. No explicit PCI DSS
  certification claim found on the public pricing/product page.
- **Integration**: No-code options fit bouncyhouse's model well — **Yoco Invoices**
  (numbered, VAT-compliant, sent by WhatsApp/SMS/email, payable by card or EFT) and
  **Payment Links**/**Payment Page** (reusable link or QR code) need no custom checkout at
  all. For a more integrated flow there's a **Checkout API** for custom sites. Plugins exist
  for Shopify/WooCommerce/Wix but not a generic webhook doc was found on the fetched pages —
  confirm webhook/notification mechanics in Yoco's developer docs before committing.

### Paystack

- **ZAR support**: Pan-African gateway (Nigeria-first) with a dedicated South Africa
  product; settles in ZAR.
- **Card + EFT**: Local/international Visa/Mastercard/Amex, and EFT.
- **Fees** (Paystack's own ZA pricing page, via search-indexed copy, and
  [support.paystack.com transaction-charges article](https://support.paystack.com/hc/en-us/articles/360009881920)):
  - Local card: **2.9% + R1.00** (the R1 fixed fee is waived under R10 transactions).
  - EFT: **2.0%**.
  - International card: **3.1% + R1.00**.
  - No monthly fee mentioned.
- **Payouts**: Paystack's own support article and payout-schedule table put **South Africa
  at T+2 (2 working days)** on the automatic schedule — grouped with Kenya and USD, slower
  than Paystack's African T+1 norm. Manual payout scheduling is available after ≥1 month of
  transaction history and compliance review.
  ([support.paystack.com payout schedule](https://support.paystack.com/hc/en-us/articles/360012149479-When-will-I-receive-my-payouts))
- **PCI burden**: Hosted checkout (redirect to a Paystack-controlled page, or an "Inline"
  JS popup) — card data doesn't transit bouncyhouse's server, consistent with SAQ A.
- **Integration**: Good modern developer experience. Initialize a transaction server-side →
  get back an authorization URL → redirect or open inline. **Webhooks** are well documented:
  signed with a dashboard-issued secret, a Webhook Endpoints API to manage endpoints, and a
  Webhook Events API to list/resend missed events (max 100/request) — notably more tooling
  around webhook reliability than PayFast offers. Retries run every 3 minutes for the first
  4 attempts, then hourly for up to 72 hours.
  ([paystack.com/docs/v2/developer-tools/integration/webhooks](https://paystack.com/docs/v2/raw/developer-tools/integration/webhooks.md))
  No official Angular SDK, but it's a plain REST API + webhook, which fits a Supabase Edge
  Function receiver just as well as PayFast's ITN does, with less custom signature-parsing
  code since it's JSON + HMAC rather than PayFast's form-encoded/MD5 scheme.

### Peach Payments

- **ZAR support**: SA-headquartered gateway, ZAR native, also covers Kenya/Mauritius methods.
- **Card + EFT**: Very broad method list — local/international Visa/Mastercard/Amex, Diners
  Club, **Pay by Bank (EFT)**, Capitec Pay, Apple/Google/Samsung Pay, PayPal, and several
  BNPL options (Payflex, PayJustNow, Happy Pay, Float, Zeropay).
- **Fees** ([peachpayments.com/pricing](https://peachpayments.com/pricing), Growth plan):
  - Local card (3-D Secure): **2.95% + R1.50**.
  - International card: **3.50% + R1.50**.
  - Local card, non-3DS/recurring: **3.50% + R1.50**.
  - Pay by Bank (EFT, incl. Capitec Pay): **1.50% + R1.50** — the cheapest EFT rate of the
    four providers.
  - Apple/Google/Samsung Pay: 2.95% + R1.50.
  - BNPL options: 4.75-6.10%, several with extra fixed/monthly fees (e.g. PayJustNow adds a
    R199/month fee).
  - Growth plan: no setup fee, no monthly account fee. Tokenisation (saved cards):
    R200/month on either plan. Enterprise plan adds an R300/month account fee for custom
    volume pricing.
- **Payouts**: Daily, free settlement, landing in the SA bank account the next business day
  (Friday/weekend transactions settle Monday) — the fastest clear "next business day"
  commitment of the four. Growth plan settlement only starts after 2 weeks of trading
  history; Enterprise settles daily from day one.
- **PCI burden**: Offers a **Checkout API** (hosted/redirect) and a **Copy&Pay widget**
  (embeddable, still Peach-hosted fields) — both keep card data off bouncyhouse's own
  servers (SAQ A-level burden). A PCI DSS 4.x resource is linked from their site but the
  specific merchant-side compliance split wasn't stated on the pricing page itself — would
  need a follow-up with Peach's sales/docs team.
- **Integration**: The most enterprise-flavoured of the four — Checkout API, Copy&Pay
  widget, server-to-server API, a separate payout product, mobile SDKs for iOS/Android, and
  e-commerce plugins (Shopify, WooCommerce, Magento, etc.). No Angular-specific SDK; a web
  app would use the Checkout API/Copy&Pay widget directly. This breadth is aimed at
  businesses needing many payment methods (BNPL, multi-currency, mobile money) — more
  surface area than bouncyhouse's deposit/balance use case needs.

### Stripe (checked because it's the default elsewhere)

Stripe's own global-availability listing shows South Africa, but tagged **"Extended
network"** rather than a standard signup country, and the entry **links through to
Paystack** rather than Stripe's normal onboarding. Stripe's Global Payouts product lists
South Africa only as a *payout recipient* country (for cross-border payouts sent in ZAR by
wire from elsewhere), not as a country where a business can register as a standard Stripe
merchant with direct SA payouts. In short: **Stripe does not support direct, SA-registered
merchant accounts** — consistent with its long-standing position of not supporting ZA-based
business payouts. Not viable for bouncyhouse. (Stripe's own `stripe.com/global` availability
page, confirmed live 2026-12-14; no official Stripe support article was found stating a
direct SA merchant payout path.)

## Comparison table

| | PayFast | Yoco | Paystack | Peach Payments |
|---|---|---|---|---|
| ZAR native | Yes | Yes | Yes | Yes |
| Card fee | 3.2% + R2 | 2.95% + R2 (Core) | 2.9% + R1 | 2.95% + R1.50 (3DS) |
| EFT fee | 2.0% (min R2) | via Invoices only, rate n/a | 2.0% | **1.50% + R1.50** |
| Monthly fee | R0 | R0 (Core) / R499 (Pro) | R0 | R0 (Growth) |
| Payout speed | T+2 days, R8.70 flat fee | T+1-2 days free; faster costs extra | T+2 days | **T+1 (next business day), free** |
| PCI burden | SAQ A (hosted) | SAQ A (hosted) | SAQ A (hosted) | SAQ A (hosted/widget) |
| No-code invoice/link option | Pay Now buttons only | **Yoco Invoices + Payment Links (built for this)** | Hosted checkout link | Payment links available |
| Webhook quality | ITN, form-encoded, MD5, no official TS SDK | Not clearly documented on public pages | **JSON + HMAC, endpoint/event management API, documented retries** | Checkout API callbacks; broad but more complex |
| Best fit for bouncyhouse's narrow need | Good, SA-standard | Good, closest to the Invoice workflow | Good, best webhook tooling | Overkill — built for many payment methods |

## Recommendation

**Primary: PayFast.** It's the long-established, most widely recognised SA gateway — SA
guests trust it on sight, which matters for a no-login guest checkout where any hint of an
unfamiliar payment page increases drop-off. Fees (3.2%+R2 card / 2% EFT) are mid-pack, it's
a certified PCI DSS Level 1 provider so a hosted Pay Now redirect keeps bouncyhouse's PCI
scope to self-assessment only, and the ITN webhook — while old-fashioned (form-encoded, MD5
signature) — is simple enough to implement once in a Supabase Edge Function and never touch
again at this volume (5-50 bookings/month). The R8.70 flat payout fee and T+2 timing are
fine for a business invoicing deposits/balances rather than running instant cashflow-critical
payouts.

**Runner-up: Yoco**, specifically for its **Yoco Invoices** product, which maps almost
exactly onto bouncyhouse's existing "Invoice" concept — numbered, VAT-compliant, sent by
WhatsApp/SMS/email with a payment link, payable by card or EFT, no custom checkout UI to
build at all. If bouncyhouse wants to ship fastest with the least custom integration code
(at the cost of giving up some UI control, since the guest leaves to a Yoco-hosted
invoice/payment page), Yoco Invoices could even replace PayFast's custom Pay Now integration
entirely. Core plan has no monthly fee and comparable card rates; the trade-off is slower or
fee-bearing fast payouts on the free tier and less-documented webhook mechanics for tying
payment status back into bouncyhouse's own Invoice records.

**Not recommended:**
- **Paystack** — competitive fees and the best-documented webhook/retry tooling of the
  four, but it's a Nigeria-first brand with lower existing trust/recognition among SA
  consumers, and T+2 payouts offer no advantage over PayFast.
- **Peach Payments** — SA-based and has the cheapest EFT rate (1.5%+R1.50) and fastest
  payout commitment (T+1), making it worth a second look if EFT volume turns out to
  dominate or faster cashflow becomes important. But its product surface (BNPL options,
  multi-currency, mobile SDKs, server-to-server API) is built for much larger/more complex
  merchants than a 5-50-booking/month events-rental business; it's more integration
  surface than bouncyhouse needs today.
- **Stripe** — does not support direct South African merchant accounts; its own
  availability page routes South Africa to Paystack instead. Not usable as a direct
  integration.

## Sources

- PayFast fees: https://payfast.io/fees
- PayFast Immediate Payout: https://payfast.io/features/immediate-payout/
- PayFast payout support article: https://payfast.kayako.com/article/87-setting-up-automated-payouts
- PayFast ITN/webhook shape (third-party reference implementation): https://dj-payfast.readthedocs.io/en/latest/webhooks.html
- Yoco pricing: https://www.yoco.com/za/pricing/
- Yoco online payments product page: https://www.yoco.com/za/online-payments/
- Paystack transaction charges support article: https://support.paystack.com/hc/en-us/articles/360009881920
- Paystack payout schedule support article: https://support.paystack.com/hc/en-us/articles/360012149479-When-will-I-receive-my-payouts
- Paystack webhooks docs: https://paystack.com/docs/v2/raw/developer-tools/integration/webhooks.md
- Peach Payments pricing: https://peachpayments.com/pricing
- Stripe global availability page: https://stripe.com/global
