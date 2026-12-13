# Corbett Kosmos Capsule House – Booking App (version 2)

> **Already running version 1?** Go straight to
> [Updating from version 1](#updating-from-version-1) at the end. It takes about
> 15 minutes, and your bookings, team and settings are kept.

## Setup guide (about 1 hour, done once, on a computer)

This folder is your own booking app. It does not need Claude. Members open a link,
log in with their mobile number and an SMS code, and can install it on their phone
like an app.

It runs on **Google Firebase** (login + live database) and any free web host.

### What's in the folder

| File / folder | What it is |
|---|---|
| `public/` | The app itself – this is the folder you upload |
| `public/firebase-config.js` | The only file you need to edit (step 4) |
| `firestore.rules` | Database security rules – you paste these into Firebase (step 3) |
| `storage.rules` | Upload security rules for menus and photos (step 3b) |
| `firebase.json`, `firestore.indexes.json` | Only needed if a developer uses the Firebase command line (Option B) |

### What it costs

* **Firebase:** login by SMS needs Firebase's pay-as-you-go plan ("Blaze"). Since
  September 2024 Google requires this for SMS codes. The first 10 SMS each day are
  free, after that a small charge per SMS (see firebase.google.com/pricing →
  Authentication → Phone). Members stay logged in, so codes are only sent when
  someone logs in on a new phone. The database use of a 2-capsule property stays
  inside the free allowance.
* **Hosting:** free (Netlify or Firebase Hosting).
* Set a **budget alert** (step 1) so you are emailed if anything ever costs more than
  you expect.

---

## Step 1 – Create the Firebase project

1. Go to **console.firebase.google.com** and sign in with your Google account.
2. Click **Create a project**. Name it e.g. `corbett-kosmos`. You can switch off
   Google Analytics. Click **Create**.
3. In the left menu, click the plan name at the bottom (**Spark**) → **Upgrade** →
   choose **Blaze (pay as you go)** and add a payment card.
4. When asked, set a **budget alert** (for example ₹500 a month).

## Step 2 – Switch on mobile-number login

1. Left menu → **Build → Authentication** → **Get started**.
2. Tab **Sign-in method** → **Add new provider** → **Phone** → switch **Enable** on → **Save**.
3. *(Optional, for testing without SMS)* In the same Phone panel, open
   **Phone numbers for testing** and add your number with a code such as `123456`.
   Remove it when you go live.

## Step 3 – Create the database and paste the security rules

1. Left menu → **Build → Firestore Database** → **Create database**.
2. Location: **asia-south1 (Mumbai)**. Click **Next**.
3. Choose **Start in production mode** → **Create**.
4. Open the **Rules** tab. Delete everything in the box.
5. Open the file `firestore.rules` from this folder in Notepad (Windows) or TextEdit
   (Mac), copy **all** of it, paste it into the box, and click **Publish**.

These rules are what keep members from seeing each other's bookings and stop
two people booking the same night – they run on Google's servers.

## Step 3b – Set up Storage (for menus and photos)

1. Left menu → **Build → Storage** → **Get started**.
2. Choose **Start in production mode**, and the same location as your database
   (asia-south1, Mumbai) if asked. Click **Done**.
3. Open the **Rules** tab. Delete everything in the box.
4. Open `storage.rules` from this folder in Notepad/TextEdit, copy **all** of it,
   paste it in, and click **Publish**.
5. Firebase will say the rules use Firestore and ask for permission
   ("Grant access" / "Allow"). Click it. This lets Storage check who is an admin.

Only admins can upload or delete; any team member can view. Each file also
gets a private web link, which is what members send to guests on WhatsApp.
Anyone who has that link can open that one file.

## Step 4 – Connect the app to your project

1. In Firebase, click the **gear icon → Project settings**.
2. Scroll to **Your apps** → click the **`</>`** (Web) icon. Nickname: `booking-app`.
   Leave "Firebase Hosting" unticked. Click **Register app**.
3. You'll see a block of code with `const firebaseConfig = { apiKey: "...", ... }`.
4. Open `public/firebase-config.js` in Notepad/TextEdit and replace each
   `PASTE_...` value with the matching value from that block (keep the quotes and
   commas). Save the file.

These values are not secret – it's normal for them to be in a web app. Your data
is protected by the rules from step 3.

## Step 5 – Put the app online

### Option A – Netlify (no technical skills needed)

1. Go to **app.netlify.com** and sign up free (you can use your Google account).
2. **Add new site → Deploy manually**.
3. Drag the **`public`** folder (not the whole project folder) onto the page.
4. After a few seconds you get a link such as `https://something.netlify.app`.
   Under **Site configuration → Change site name** you can make it e.g.
   `corbett-kosmos.netlify.app`.

### Option B – Firebase Hosting (for a developer)

```bash
npm install -g firebase-tools
firebase login
firebase use --add            # pick your project
firebase deploy --only hosting,firestore:rules
```
Your link will be `https://<project-id>.web.app`.

## Step 6 – Allow your link to send login codes

1. Firebase → **Authentication → Settings → Authorized domains** → **Add domain**.
2. Add your site address without `https://`, e.g. `corbett-kosmos.netlify.app`.
   (Firebase Hosting addresses are already allowed.)

## Step 7 – Become the admin (do this straight away)

1. Open your link on your phone.
2. Enter **your** mobile number → **Send OTP** → enter the code from the SMS.
3. The app shows **First-time setup**. Enter your name → **Make me the admin**.

Only the very first person can do this. After that, nobody else can make
themselves admin – only you can add people.

## Step 8 – Add your team

1. In the app: **Settings → Team → Add a team member** (name, mobile, share %).
2. Set your capsules' rates and booking rules in **Settings** and save.
3. Send members the link. They log in with their mobile number and the SMS code.

### Installing on phones

* **Android (Chrome):** open the link → tap **Install the app on this phone**
  (or menu ⋮ → **Install app** / **Add to Home screen**).
* **iPhone (Safari):** open the link → **Share** → **Add to Home Screen**.

It then opens full-screen from its own icon, like any app.

---

## Making changes later

| What you want to change | How |
|---|---|
| Prices, holidays, capsules, deposit %, hold time, alerts, team members | In the app → **Settings**. Takes effect for everyone immediately. |
| Menus and property photos | In the app → **Menu** / **Photos** tabs (admin sees an upload box). |
| Property name | `public/firebase-config.js` → `APP`, and `public/manifest.webmanifest` → `name`. Then re-upload. |
| Design or new features | Edit the files in `public/` (or ask Claude/a developer), then re-upload. |

**Re-uploading:** Netlify → your site → **Deploys** → drag the `public` folder onto
the page again. (Firebase Hosting: `firebase deploy --only hosting`.)
Everyone gets the new version the next time they open the app. Bookings and
settings are never affected by re-uploading – they live in Firebase.

If you ever change `firestore.rules`, paste it into Firebase → Firestore → Rules
again and click **Publish**.

---

## How the app works (for reference)

* **Login:** mobile number + SMS code (Firebase Authentication). Only numbers the
  admin has added (and not switched off) get in.
* **Double booking:** every capsule-night is a lock record. A booking takes all its
  nights in one all-or-nothing step, so if two members tap at the same moment, one
  succeeds and the other is told the dates were just taken.
* **Holds:** a hold lasts the hours set in Settings. If no deposit is recorded in
  time, the nights automatically become free again.
* **Privacy:** members see the calendar (free / on hold / booked) but only their
  own bookings and guest details. Admins see everything.
* **Cancellations, confirmations, prices, team:** admin only – enforced on the server.
* **Prices:** each night's room price is (1) a special date price from the tariff
  calendar if set, otherwise (2) the weekend rate on the nights you mark as
  weekend (Fri and Sat by default), otherwise (3) the weekday rate. The meal plan
  adds a fixed amount per night. A booking keeps the price it was made at.
* **Team share:** each member has a room % and a meal % (blank = the defaults in
  Settings → Rules & alerts). Their payout is room revenue × room % + meal revenue ×
  meal %, counted in the month the guest checks in. The % is locked onto a booking
  when it is confirmed, so changing someone's % later doesn't change past payouts.
* **Menus & photos:** uploaded by admins, viewed by everyone; photos are resized
  before upload to save data.
* **WhatsApp alerts:** after a hold, confirmation, cancellation, deposit or price
  change, the app prepares the message; one tap opens WhatsApp to your team group
  or each member.

### Troubleshooting

| Problem | Fix |
|---|---|
| "Almost there. Paste your Firebase settings…" | Step 4 wasn't saved, or the old file was uploaded. |
| "SMS login isn't switched on yet" | Step 1 – upgrade to the Blaze plan. |
| Code never arrives / "Security check failed" | Step 6 – add your site to Authorized domains. Some numbers on DND may get codes late; try again after a minute. |
| "Not on the team yet" | The admin must add that exact mobile number in Settings → Team. |
| A member was made admin but sees the member view | They log out and in again. |

### Data model (for developers)

* `config/main` – capsules, `prices.{unit}.weekday/weekend`, `weekendDays` (0=Sun…6=Sat), `meals.CP/MAP/AP` add-ons, deposit %, hold hours, `commissionPct` (room) and `mealCommissionPct` defaults, alert switches. Version 1 settings (`prices.{unit}.EP/CP/MAP/AP`) are converted automatically on first save.
* `tariff/{unit}` – `dates.{YYYY-MM-DD} = { p: price, l: label }` special nightly room prices
* `media/{id}` – kind (`menu`/`photo`), title, Storage path, download url, type, size
* `users/{+91XXXXXXXXXX}` – name, mobile, role (`admin`/`member`), active, roomPct, mealPct (blank = defaults)
* `bookings/{id}` – unit, checkIn, checkOut, nights, plan, pax, guest details, nightRates[], roomTotal, mealRate, mealTotal, total, minDeposit, roomPct/mealPct (locked at confirmation), deposit, status (`hold`/`paid`/`confirmed`/`cancelled`), memberId, holdUntil, payment and audit fields
* `nights/{unit}_{YYYY-MM-DD}` – bookingId, status, holdUntil (the double-booking lock; readable by all members, no guest data)

---

## Updating from version 1

Your bookings, team and settings stay as they are. Do these in order:

1. **Keep your settings file.** In your *old* app folder, copy
   `public/firebase-config.js` and paste it into the *new* `public` folder,
   replacing the one there. (This file holds your Firebase connection; the new
   one only has placeholders.)
2. **Update database rules.** Firebase → **Firestore Database → Rules** → replace
   everything with the new `firestore.rules` → **Publish**.
3. **Set up Storage** for menus and photos – follow **Step 3b** above.
4. **Upload the new app.** Netlify → your site → **Deploys** → drag the new
   `public` folder onto the page. (Developer: `firebase deploy`.)
5. **Open the app as admin → Settings → Rates & tariff.**
   * Your old prices were converted: weekday and weekend both start at your old
     "Room only" price, and the meal add-ons are the old differences
     (e.g. old Room + breakfast − Room only). Set your weekend rate, check the meal
     add-ons, and tap **Save standard rates**.
   * Mark special dates in the **Tariff calendar**.
6. **Settings → Rules & alerts:** set the default **meal share %**, then save.
   **Settings → Team:** set each member's room % and meal % if they differ from
   the defaults.
7. Members just reopen the app (or pull to refresh) to get the new version.

Bookings made in version 1 have no room/meal split, so their whole amount counts
as room revenue in payouts.
