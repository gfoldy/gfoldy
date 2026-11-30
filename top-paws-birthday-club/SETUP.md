# Top Paws Birthday Club — setup

Birthday Club sign-ups from toppawspetsupply.com are saved in a Google Sheet. Every
morning the sheet's script emails a coupon to anyone whose dog's birthday month has
started (once per dog per year) and emails Tammy a list of who got one.

Coupon emails come from the store's Gmail account with the name "Top Paws Pet Supply".
Replies go to tammy@toppawsgrooming.com (`storeEmail` in `Code.gs`).

## One-time setup (about 10 minutes)

1. **Store Google account.** Create a free Gmail account for the store (for example
   toppawspetsupply@gmail.com) at accounts.google.com/signup. Tammy should keep the password.
2. **The sheet.** Signed in to that account, go to **sheets.new** and name the sheet
   **Top Paws Birthday Club**.
3. **The script.** In the sheet: **Extensions → Apps Script**. Delete the sample code, paste in
   all of `Code.gs`, and click **Save** (disk icon). Check the `SETTINGS` block at the top
   (store email, phone, perk).
4. **Run setup once.** In the function menu next to **Run**, pick **setup**, then click **Run**.
   Google asks for permission: **Review permissions** → pick the store account → **Advanced** →
   **Go to … (unsafe)** → **Allow**. This warning appears for every personal script; it is
   your own code. A **Members** tab appears in the sheet.
5. **Connect the website.** Click **Deploy → New deployment** → gear icon → **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**

   Click **Deploy** and copy the **Web app URL** (ends in `/exec`). Put it in
   `birthdaySheetUrl` in the website's `STORE` settings (`top-paws/index.html`) and upload
   the new `index.html` to Bluehost.
6. **Preview a coupon (optional).** Pick **sendTestCoupon** in the function menu and click
   **Run**. A sample coupon goes to `storeEmail`.

## Day to day

- **Sign-ups** appear in the **Members** tab (one row per dog) and Tammy gets an email for each.
- **Coupons** go out automatically at about 8 AM Central. Tammy gets a summary email listing
  each dog, owner email and coupon code, so the register can check codes.
- **Adding someone by hand** (for example, sign-ups that came in before this was set up):
  type a row in **Members** with Owner, Email, Dog, Birthday month (e.g. `April`) and day.
  Leave Coupon code and Last coupon sent blank; the script fills them in.
- **Unsubscribe:** type `yes` in the **Unsubscribed** column for that row.
- **Changing the perk** or store details: edit `SETTINGS` in Apps Script and save. If the
  perk changes, update `BIRTHDAY.perk` on the website too.
- **After editing the script**, keep the same web app URL with **Deploy → Manage deployments
  → Edit (pencil) → Version: New version → Deploy**.
