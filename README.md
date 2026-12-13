# Corbett Kosmos Capsule House: Booking App

A phone-first booking desk for a small team running two capsule rooms, **Shunya (○)** and **Ananta (∞)**. Team members log in with their mobile number, see a live availability calendar, hold dates for guests, record deposits, and share updates on WhatsApp. The owner confirms bookings, sets prices, and sees what each member has earned.

It installs on a phone like a native app, and it has **no server of its own**: the browser talks directly to Firebase, and security rules on Google's side decide who can do what.

![Firebase](https://img.shields.io/badge/Firebase-Auth%20%C2%B7%20Firestore%20%C2%B7%20Storage-orange)
![JavaScript](https://img.shields.io/badge/JavaScript-ES%20modules-yellow)
![PWA](https://img.shields.io/badge/PWA-installable-blueviolet)
![No build step](https://img.shields.io/badge/build-none-lightgrey)

---

## What it does

**For team members**
- Log in with a mobile number and an SMS code, and stay logged in on that phone
- See a live monthly calendar: free, on hold, or booked, for each capsule
- Hold dates for a guest, then record the deposit (amount, UPI/bank/cash, reference)
- See only their own bookings and their own earnings

**For the admin**
- See and manage every booking: verify deposits, confirm, or cancel with a reason
- Set prices: weekday and weekend rates, special-date prices in a tariff calendar, and per-night meal add-ons
- Add, edit, or switch off team members, with a room % and a meal % for each
- Open a payouts view with monthly revenue and each member's share
- Upload menus and property photos to share with guests on WhatsApp

**For everyone**
- Installs on Android and iPhone from the browser
- WhatsApp messages are prepared for each event (hold, deposit, confirmation, cancellation, rate change) and sent with one tap

---

## How it works

```
Phone (index.html + app.js)
   │   ├─ Firebase Authentication   phone number + SMS code
   │   ├─ Cloud Firestore           live data via onSnapshot listeners
   │   └─ Cloud Storage             menus and photos
   │
   └─ Security rules (firestore.rules, storage.rules)
        run on Google's servers: the real backend logic
```

The JavaScript in the browser is **not trusted**. Anyone can open DevTools, so every permission is enforced by the security rules, not by the UI.

### Preventing double bookings
Each capsule-night is its own lock document (`nights/{unit}_{YYYY-MM-DD}`). Creating a booking runs one **Firestore transaction** that reads every night it needs, fails if any is taken, and otherwise writes the booking and all its night locks together, all or nothing. If two people tap at the same moment, one succeeds and the other is told the dates were just taken. The rules re-check this on the server.

### Holds expire without a timer
A hold stores a `holdUntil` time. Both the app and the rules treat a hold past that time as free, so no scheduled job is needed. The next person can simply book those nights.

### Booking lifecycle
```
hold ──(deposit recorded)──► paid ──(admin verifies)──► confirmed
 │                                                          │
 └─ hold runs out → dates free again       admin can cancel ┴──► cancelled
```

### Pricing and payouts
- Each night's room price is a special-date price if one is set, otherwise the weekend rate on weekend nights, otherwise the weekday rate. The meal plan adds a fixed amount per night.
- A booking keeps the price it was made at.
- A member's payout is room revenue × room % plus meal revenue × meal %, counted in the month the guest checks in. The percentages are locked in when a booking is confirmed, so changing a share later doesn't alter past payouts.

### Privacy
Members can see which nights are free, on hold, or booked, but only the details of their own bookings. Confirming, cancelling, prices, and team management are admin-only, enforced on the server.

---

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Plain JavaScript (ES modules), HTML, CSS. No framework and no build step |
| Login | Firebase Authentication (phone number + SMS OTP) |
| Database | Cloud Firestore, with live listeners |
| Files | Firebase Storage |
| Security | Firestore and Storage security rules |
| App feel | Web app manifest and service worker (installable, network-first) |
| Hosting | Netlify or Firebase Hosting |

---

## Project structure

```
.
├── public/                    the app itself (this is what gets hosted)
│   ├── index.html             page shell and all CSS
│   ├── app.js                 all app logic and screens
│   ├── firebase-config.js     your Firebase project keys (the only file you edit)
│   ├── sw.js                  service worker
│   ├── manifest.webmanifest   install settings
│   └── icons/
├── firestore.rules            database security rules
├── storage.rules              file upload security rules
├── firebase.json              Firebase CLI config (optional)
├── firestore.indexes.json
└── SETUP.md                   full step-by-step setup guide
```

---

## Quick start

1. Create a Firebase project and upgrade it to the **Blaze** plan (needed for SMS login).
2. Turn on **Phone** sign-in, create **Firestore** and **Storage**, and publish the two rules files.
3. Register a Web app in Firebase and paste its config into `public/firebase-config.js`.
4. Host the `public/` folder (drag it onto Netlify, or use `firebase deploy`).
5. Add your site's address to Firebase **Authentication → Settings → Authorized domains**.
6. Open the site, log in, and choose **Make me the admin**. Do this right away.

The full walkthrough with every click is in **[SETUP.md](SETUP.md)**.

> **Using the Firebase config in a public repo:** the values in `firebase-config.js` identify your project but are not secrets. Your data is protected by the security rules. Even so, keep the repository **private** unless you want your project ID and rules visible. If you publish it, use placeholder values.

---

## Limitations

- Payments aren't processed in the app. Deposits are recorded by hand with a reference number, and an admin checks them.
- WhatsApp messages are tap-to-send (a `wa.me` link). They are prepared by the app but not sent automatically.
- Sending SMS codes costs a small amount per message after Firebase's free daily allowance.
- Hold expiry is evaluated when data is read, so an expired hold stays as a record until someone changes it.

---

## Built by

Vedaant, a first-year B.Tech student (CSE, Cyber Security) at VIT Vellore.
