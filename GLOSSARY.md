# bouncyhouse

A single-location events-rental business (North West, South Africa) offering physical equipment and a staffed bar service, booked by guests with no account, and run by a small staff with role-based access.

## Language

### Customer-facing

**Customer**:
The person who submits a **Booking** or **Inquiry**, identified only by contact details — no login account.
_Avoid_: User, Account, Guest.

**Catalog Item**:
A type of thing bouncyhouse offers for booking — a physical equipment category (Jumping Castle, Mobile Fridge, Cabana Tent, Generator, Stretch Tent, Tables & Chairs, Themed Decorations) or the staffed **Bar Service**.
_Avoid_: Product, Service, Rental Item.

**Unit**:
A specific physical instance of a **Catalog Item** that bouncyhouse owns (e.g. one of two Jumping Castles), tracked individually so availability reflects actual stock, not just the category.
_Avoid_: Item, Asset, Stock.

**Bar Service**:
A staffed **Catalog Item** providing a bartender for an event; priced and scheduled like a **Unit**, but fulfilled by a person rather than equipment.
_Avoid_: Bartending, Staffing.

**Booking**:
A **Customer**'s request to reserve one or more **Units** and/or **Bar Service** sessions for a specific event date.
_Avoid_: Reservation, Order.

**Inquiry**:
A prospective **Customer**'s request for a consultation about their event, submitted before any **Catalog Item** is selected.
_Avoid_: Lead, Consultation Request.

**Delivery Zone**:
A named, flat-rate area within bouncyhouse's service area used to price delivery for a **Booking**.
_Avoid_: Service Area, Travel Zone.

**Price On Application (POA)**:
The fallback for a **Booking** whose delivery location falls outside the defined **Delivery Zone**s, quoted individually rather than at a fixed rate.
_Avoid_: Out of Area, Custom Quote.

**Promotion**:
A whole-number percentage off one or more **Catalog Item**s, set by **Admin**, that applies only while it is live: active, from its start (inclusive) until its end (exclusive). Where live **Promotion**s overlap on a **Catalog Item**, the largest percentage applies; they never stack.
_Avoid_: Sale, Special, Coupon, Discount Code.

**Effective Price**:
What a **Catalog Item** costs right now: its price less its best live **Promotion**, rounded to the cent. The database works it out, and each **Booking** item records the **Effective Price** at submission.
_Avoid_: Sale Price, Current Price.

**Review**:
A **Customer**'s feedback on a completed **Booking**, submitted without login and tied to that **Booking** (which is what makes it verified), held for **Content Writer** approval before it appears publicly.
_Avoid_: Testimonial, Rating, Verified Review.

### Staff & access

**Staff Account**:
A login identity for bouncyhouse's internal team, assigned one or more **Role**s.
_Avoid_: User, Staff Member.

**Role**:
One of three permission sets assigned to a **Staff Account** — **Admin**, **Content Writer**, or **Accounting** — determining what the account can access. Each Role has a name and a plain-language description in the Roles list; what it can access is set by the database's access rules, not by that list. Deactivating a Role in the list revokes it from every **Staff Account** holding it until it is reactivated; **Admin** cannot be deactivated.
_Avoid_: Permission, Group.

**Admin**:
The **Role** with full access to bookings, inventory, inquiries, staff and settings.
_Avoid_: Owner (Owner is the real person; Admin is the system role they hold).

**Content Writer**:
The **Role** limited to managing landing-page **Content** and approving **Review**s.
_Avoid_: Editor, Marketing.

**Accounting**:
The **Role** limited to **Quote**s, **Invoice**s and payment status.
_Avoid_: Finance, Bookkeeper.

**Content**:
Landing-page text and images managed by a **Content Writer**, stored separately from booking data.
_Avoid_: CMS, Page Content.

**Setting**:
A business-wide configuration value (e.g. the WhatsApp number) editable only by **Admin** — distinct from **Content**, which **Content Writer** manages, even where a Setting is displayed on the landing page.
_Avoid_: Config, Preference.

### Money

**Quote**:
A non-binding price estimate for a prospective **Booking**, issued before the **Customer** commits to a deposit.
_Avoid_: Estimate.

**Invoice**:
A request for payment tied to a **Booking** — for its deposit, its balance, or the full amount — managed by **Accounting**. It is unpaid until paid in full, then fixed: it cannot be edited or **Deactivate**d.
_Avoid_: Bill, Payment Request.

**Receipt**:
Proof of payment issued once money is received against an **Invoice**: one per **Invoice**, for its whole amount, recorded when **Accounting** marks it paid. Never changed, except that a **Manual Refund** is recorded on it.
_Avoid_: Payment Confirmation.

**Manual Refund**:
Money paid back to a **Customer** outside the system (by EFT or cash, say) and recorded on the **Receipt**: when, how much (up to what was paid) and an optional note. The system pays nothing out.
_Avoid_: Reversal, Chargeback, Void.

**Outstanding**:
What a **Booking** still owes on its unpaid **Invoice**s.
_Avoid_: Arrears, Due.

### Record keeping

**Deactivate**:
To retire a record so it stops counting and disappears from the public and from every **Role** except **Admin** and the **Role** that manages its table, while keeping it; those **Roles** can reactivate it. A record that has been deactivated is **Inactive**. Deactivating a **Role** held by a **Staff Account**, or the **Staff Account** itself, withdraws the access it gave.
_Avoid_: Delete, Remove, Archive, Soft delete.

**Inactive**:
The state of a record that has been **Deactivate**d.
_Avoid_: Deleted, Archived, Disabled.

**Events Log**:
The permanent, append-only record of every change to bouncyhouse's data: who made it (and which **Role**s they held at the time), what changed from what to what, and when. Changes made by the public are recorded with no actor. Only **Admin** can read it, and nobody can alter it.
_Avoid_: Audit Trail, History, Activity Log.
