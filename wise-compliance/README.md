# Wise Compliance Manager – Wise Trucking Solutions

A web app for tracking US and Canada trucking compliance. It covers companies, authority documents, drivers, trucks, trailers, permits, IFTA quarterly filings and renewals. It also sends **automatic expiry reminder emails** to you and to each client company.

---

## 1. Install (one time)

1. Install **Node.js 22.13 or newer** (the LTS version is fine; Node 24 and 26 also work) from https://nodejs.org.
2. Unzip this folder, for example to `C:\WiseCompliance`.
3. Open a terminal in that folder. On Windows, Shift + right-click inside the folder and choose "Open in Terminal". Then run:

   ```
   npm install
   npm start
   ```

   On Windows you can instead double-click **start.bat**. It installs everything the first time.
4. Open **http://localhost:3000** in your browser.
5. Sign in with the first login:
   - Email: `admin@wisetrucking.ca`
   - Password: `ChangeMe123!`

   Change the password straight away under **Settings**.

All data, including the database and uploaded documents, is saved in the `data` folder. **Back up that folder regularly.**

---

## 2. Turn on email reminders (to you AND your clients)

Go to **Email Reminders** in the menu.

### Step A – Email server settings
Use **Quick setup** to choose your email provider:

| Provider | Server | Port | SSL | Password to use |
|---|---|---|---|---|
| Gmail / Google Workspace | smtp.gmail.com | 465 | ✔ | An **App Password**. Turn on 2-Step Verification, then go to Google Account → Security → App passwords. |
| Outlook / Microsoft 365 | smtp.office365.com | 587 | ✘ | Your normal password. Your admin may need to turn on "Authenticated SMTP" for the mailbox. |
| Your own domain (GoDaddy, cPanel, etc.) | from your host | 465 or 587 | — | Your mailbox password |

Click **Save**, then **Send test**, and check your inbox and spam folder.

### Step B – Who gets reminders
- **Your email(s):** you get one daily summary that covers all clients.
- **Client emails:** each company profile has an **Email** field and an **Extra reminder emails** field. Every client gets its own email that lists only its own expiring items.
- **Responsible Person Email** on a document is CC'd on that client's reminder.

### How reminders work
- The app checks every day at your **Send time** (default 8:00 AM Toronto time).
- Each document has reminder days: 90, 60, 30, 15, 7, 3 and 1 day before the date. You can change them per document, or add custom days such as 120 or 45.
- Each reminder goes out **once**. Nobody gets the same email twice in a day.
- After a document expires, reminders repeat every 7 days until it is renewed. You can change this interval.
- If the computer was off at send time, the reminders go out as soon as the app is running again.
- Clicking **Renew** on a document records the renewal history and restarts the reminders for the new date.
- Every email sent, or any that failed, is listed in the **Sent reminder log**.

You can switch off reminders for a single client (untick it on the company profile) or for a single document (untick all its reminder days or "Also email the client").

---

## 3. Client portal (logins for your clients)

Each client company can have its own login, and a client can see **only their own company**.

**What clients can do**
- See their dashboard: what is expired, due soon, and so on.
- Upload renewed documents. **Renew** puts in the new date and file.
- Add or update documents, drivers, trucks and trailers.
- Mark a document as "Pending renewal" after they have applied.

**What clients cannot do:** delete anything, see other companies, or change settings, reminders or users.

**To give a client access:** open the company → **Overview** → **Client portal logins** → **+ Create client login**. The app makes a temporary password and can email the login details to the client. You can also manage all logins under **Settings → User logins**.

You get an email whenever a client changes something. Every change is also listed under **Recent client updates** on the dashboard and in each company's activity list. You can turn the emails off under Email Reminders.

**Important:** clients can only reach the app if it is online (see Option 2 below). Enter the web address under **Settings → App web address**. Login emails and reminder emails then include a button that opens the client's portal.

## 4. Put the app online with Render (about US$7.25/month)

Online, the app works on any phone or computer, clients can sign in, and reminders keep going out while your own computer is off.
Render's **free** plan blocks email, so the **Starter** instance (about US$7/month) plus a 1 GB disk (about US$0.25/month) is needed.

**A. Put the files on GitHub (free)**
1. Create an account at github.com.
2. Click **+** → **New repository**. Name it `wise-compliance`, choose **Private**, then click **Create repository**.
3. Click **uploading an existing file**.
4. Open the freshly extracted `wise-compliance` folder from the zip. **Select everything inside it** (Ctrl + A) and drag it into the GitHub page. Drag the files, not the folder itself, so that `render.yaml` and `server.js` sit at the top level. Do **not** upload a `data` or `node_modules` folder.
5. Click **Commit changes**.

**B. Create the app on Render**
1. Go to render.com → **Get Started** → **Sign up with GitHub**, and allow access to the `wise-compliance` repository.
2. Click **New** → **Blueprint** → choose `wise-compliance` → **Connect**.
3. Render asks for two values:
   - `ADMIN_EMAIL`: your email, which becomes your first login online
   - `ADMIN_PASSWORD`: a strong password
4. Click **Apply** (add a payment card when asked). Wait 2–3 minutes until it shows **Live**.
5. Your app is now at an address like `https://wise-compliance.onrender.com`, shown at the top of the service page.

**C. Move your data from your computer**
1. On your computer app: **Settings** → **Download backup**.
2. On the online app, sign in with ADMIN_EMAIL / ADMIN_PASSWORD → **Settings** → **Restore from backup…** → choose the backup .zip.
3. When it reloads, sign in with **the login you used on your computer**. The backup brings its own logins and email settings.

**D. Finish**
- **Settings → App web address:** paste your online address so login and reminder emails link to it.
- **Email Reminders:** check your Gmail settings and click **Send test**.
- From now on, use the **online** app only, and close the one on your computer so reminders aren't sent twice.
- Optional: use your own address such as `compliance.wisetrucking.ca`. Go to Render → your service → **Settings → Custom Domains**, then add the record Render shows at your domain provider.

**Updating later:** upload the changed files to the same GitHub repository and Render updates the app automatically. Your data on the Render disk is kept.
**Backups:** download a backup from Settings now and then and keep it somewhere safe.

## 5. If you run it on your own computer: the app must be running to send emails

Reminders are sent by the app itself, so it has to be running.

**Option 1 – Office computer that stays on (simplest)**
Keep `start.bat` running. To start it automatically with Windows, put a shortcut to `start.bat` in the Startup folder (press Win + R, type `shell:startup`).
Other computers on the office network can open `http://<that-computer's-IP>:3000`.

**Option 2 – Online server (access from anywhere, including clients and phones)**
Deploy the folder to a small VPS, for example DigitalOcean or Lightsail (about $6/month), or to Render or Railway **with a persistent disk** mounted for the `data` folder.

```
npm install
PORT=3000 DATA_DIR=/var/data npm start
```

Use a process manager such as `pm2 start server.js --name wise` so it restarts automatically. Put it behind HTTPS (for example Caddy or Nginx with Let's Encrypt).

### Optional environment variables
| Variable | Purpose |
|---|---|
| `PORT` | Web port (default 3000). If port 3000 is busy, use **start-port-3050.bat** and open http://localhost:3050 |
| `DATA_DIR` | Where the database and uploads are stored (default `./data`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The first login, created on first start only |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `FROM_EMAIL`, `ADMIN_EMAILS` | Pre-fill the email settings on first start |

---

## 6. What's included

- **Dashboard:** totals, expired / 7 / 30 / 60 / 90-day counts and pending renewals. Every number opens the matching filtered records. Also shows an expiry chart, compliance status per company, urgent items, upcoming expiries, pending applications and recently renewed documents. You can filter by company, country, category, period and status.
- **Companies:** the full profile (USDOT, MC, CVOR, CRA BN, EIN, SCAC, IRP, IFTA, CBSA, CARM, insurance, contact), a company logo, activate/deactivate, and an automatic ID (WTS-0001).
- **Authority & Documents:** USDOT, MCS-150, MC, BOC-3, UCR, CVOR, IRP, IFTA, CBSA, CARM, bonded status, insurance and more. You can also add custom document types.
- **Date types:** Fixed Expiry, Next Review, Renewal / Filing Due, or No Expiry. The app never makes up a date.
- **Drivers, Trucks, Trailers:** a separate database for each company. Each driver, truck or trailer can have unlimited documents, with PDF, JPG and PNG uploads.
- **Permits & Tax:** IFTA licence, decals and Q1–Q4 filings (filing status, submission date, confirmation number, payment status), UCR, KYU, NM, Oregon, NY HUT, oversize/overweight, IRP and provincial permits, plus custom permits.
- **Expiry Tracker:** Expired, Urgent, Due Soon, Upcoming, Future, Valid, Pending Renewal, No Expiry and Not Applicable, each in its own colour.
- **Renewals:** mark an item as pending, then renew it with the new date and file. The full history is kept.
- **CSV export** of any filtered list, which opens in Excel.
- **User logins:** Administrator, or Compliance staff (staff cannot change settings).
