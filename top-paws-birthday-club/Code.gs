/**
 * Top Paws Birthday Club
 *
 * Paste this into the Google Sheet's Apps Script editor (Extensions → Apps Script).
 *  - Sign-ups from the Birthday Club form on toppawspetsupply.com are saved to the
 *    "Members" tab, one row per dog, and Tammy gets an email about each one.
 *  - Every morning, anyone whose dog's birthday month has started and who hasn't
 *    had this year's coupon yet is emailed one. In practice that's the 1st of the
 *    month, plus anyone who joins (or is typed into the sheet) during the month.
 *
 * After pasting: run setup() once, then deploy as a web app. See SETUP.md.
 */

const SETTINGS = {
  storeName: 'Top Paws Pet Supply',
  // Gets sign-up alerts and a list of the coupons sent. Customer replies go here too.
  storeEmail: 'tammy@toppawsgrooming.com',
  storePhone: '(262) 878-9393',
  storeAddress: '1033 Main Street, Union Grove, WI 53182',
  website: 'https://toppawspetsupply.com',
  logoUrl: 'https://toppawspetsupply.com/logo.png',
  perk: 'a free pupcake and 10% off one purchase',
  timeZone: 'America/Chicago',
  // Must match birthdayToken in the website's STORE settings.
  siteToken: 'toppaws-bday',
  sheetName: 'Members',
};

const HEADERS = ['Signed up', 'Owner', 'Email', 'Phone', 'Dog', 'Birthday month', 'Birthday day',
  'Coupon code', 'Last coupon sent', 'Unsubscribed'];
const COL = { owner: 1, email: 2, dog: 4, month: 5, code: 7, lastSent: 8, unsubscribed: 9 }; // 0-based
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

/** Run once by hand: creates the Members tab and the daily coupon check. */
function setup() {
  getSheet_();
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'sendBirthdayCoupons')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendBirthdayCoupons').timeBased().everyDays(1).atHour(8)
    .inTimezone(SETTINGS.timeZone).create();
}

/** Receives a sign-up from the website's Birthday Club form. */
function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (data.token !== SETTINGS.siteToken) return json_({ ok: false, error: 'bad token' });
    if (data.botcheck) return json_({ ok: true });

    const owner = clean_(data.name, 100);
    const email = clean_(data.email, 200).toLowerCase();
    const phone = clean_(data.phone, 40);
    const dogs = (Array.isArray(data.dogs) ? data.dogs : []).slice(0, 6)
      .map(d => ({ name: clean_(d && d.name, 60), month: Number(d && d.month), day: Number(d && d.day) }))
      .filter(d => d.name && Number.isInteger(d.month) && d.month >= 0 && d.month <= 11 &&
        Number.isInteger(d.day) && d.day >= 1 && d.day <= 31);
    if (!owner || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !dogs.length) {
      return json_({ ok: false, error: 'missing fields' });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    const added = [];
    try {
      const sheet = getSheet_();
      dogs.forEach(d => {
        const code = couponCode_(d.name);
        sheet.appendRow([new Date(), owner, email, phone, d.name, MONTHS[d.month], d.day, code, '', '']);
        added.push(d.name + ' (' + MONTHS[d.month] + ' ' + d.day + ')');
      });
    } finally {
      lock.releaseLock();
    }

    MailApp.sendEmail({
      to: SETTINGS.storeEmail,
      subject: 'Birthday Club sign-up: ' + dogs.map(d => d.name).join(', '),
      body: 'New Birthday Club member from the website.\n\n' +
        'Owner: ' + owner + '\nEmail: ' + email + '\nPhone: ' + (phone || '-') + '\n' +
        'Dogs: ' + added.join(', ') + '\n\n' +
        'They\'re saved in the Birthday Club sheet. Coupons go out automatically.',
      name: SETTINGS.storeName + ' website',
      replyTo: email,
    });

    // If a dog's birthday month is already under way, send that coupon now.
    sendBirthdayCoupons();
    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err) });
  }
}

/**
 * Emails a coupon to every member whose dog's birthday is this month and who hasn't
 * had one yet this year. Runs every morning from the trigger setup() creates.
 */
function sendBirthdayCoupons() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = getSheet_();
    const rows = sheet.getDataRange().getValues();
    const now = new Date();
    const month = Number(Utilities.formatDate(now, SETTINGS.timeZone, 'M')) - 1;
    const year = Utilities.formatDate(now, SETTINGS.timeZone, 'yyyy');
    const sent = [], failed = [];

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const email = String(r[COL.email]).trim();
      const dog = String(r[COL.dog]).trim();
      if (!email || !dog) continue;
      if (String(r[COL.unsubscribed]).trim()) continue;
      if (monthIndex_(r[COL.month]) !== month) continue;
      if (String(r[COL.lastSent]).trim() === year) continue;
      if (MailApp.getRemainingDailyQuota() < 2) break; // the rest go out tomorrow

      let code = String(r[COL.code]).trim();
      if (!code) {
        code = couponCode_(dog);
        sheet.getRange(i + 1, COL.code + 1).setValue(code);
      }
      try {
        sendCoupon_(String(r[COL.owner]).trim(), email, dog, code, month, Number(year));
        sheet.getRange(i + 1, COL.lastSent + 1).setNumberFormat('@').setValue(year);
        sent.push(dog + ' — ' + email + ' — ' + code);
      } catch (err) {
        failed.push(dog + ' — ' + email + ': ' + err);
      }
    }

    if (sent.length || failed.length) {
      MailApp.sendEmail({
        to: SETTINGS.storeEmail,
        subject: 'Birthday coupons sent: ' + sent.length + (failed.length ? ' (' + failed.length + ' failed)' : ''),
        body: (sent.length ? 'Coupons emailed today (dog — email — code):\n' + sent.join('\n') + '\n\n' : '') +
          (failed.length ? 'Could not send:\n' + failed.join('\n') + '\n\n' : '') +
          'Each coupon is good for ' + SETTINGS.perk + ' through the end of ' + MONTHS[month] + '.',
        name: SETTINGS.storeName + ' website',
      });
    }
  } finally {
    lock.releaseLock();
  }
}

/** Run by hand to see what a coupon email looks like. It goes to storeEmail. */
function sendTestCoupon() {
  const month = Number(Utilities.formatDate(new Date(), SETTINGS.timeZone, 'M')) - 1;
  const year = Number(Utilities.formatDate(new Date(), SETTINGS.timeZone, 'yyyy'));
  sendCoupon_('Tammy', SETTINGS.storeEmail, 'Max', 'BDAY-MAX-1234', month, year);
}

function sendCoupon_(owner, email, dog, code, month, year) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  const until = MONTHS[month] + ' ' + lastDay + ', ' + year;
  const first = (owner || '').split(' ')[0];
  const d = esc_(dog);
  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#2b1f30">' +
    '<img src="' + SETTINGS.logoUrl + '" alt="Top Paws" width="160" style="display:block;margin:0 auto 12px">' +
    '<div style="background:#f4eff8;border-radius:16px;padding:24px;text-align:center">' +
    '<h1 style="color:#584060;font-size:26px;margin:0 0 8px">Happy birthday month, ' + d + '!</h1>' +
    '<p style="font-size:16px;margin:0 0 16px">' + (first ? 'Hi ' + esc_(first) + '! ' : '') +
    'To celebrate, ' + d + ' gets <b>' + esc_(SETTINGS.perk) + '</b> at ' + esc_(SETTINGS.storeName) + '.</p>' +
    '<div style="background:#ffffff;border:2px dashed #7a5590;border-radius:12px;padding:14px;margin:0 auto 12px;max-width:300px">' +
    '<div style="font-size:13px;color:#6c5f73">Birthday coupon code</div>' +
    '<div style="font-size:24px;font-weight:bold;color:#7a5590;letter-spacing:1px">' + esc_(code) + '</div>' +
    '<div style="font-size:13px;color:#6c5f73">Good through ' + until + '</div></div>' +
    '<p style="font-size:15px;margin:0">Show this email at the register. Bring ' + d +
    ' along to enjoy the pupcake at our Doggie Diner!</p></div>' +
    '<p style="font-size:13px;color:#6c5f73;text-align:center;margin-top:16px">' +
    esc_(SETTINGS.storeName) + ' · ' + esc_(SETTINGS.storeAddress) + ' · ' + esc_(SETTINGS.storePhone) + '<br>' +
    '<a href="' + SETTINGS.website + '" style="color:#7a5590">' + SETTINGS.website.replace('https://', '') + '</a><br>' +
    'You get this email because you joined our Birthday Club. Don\'t want birthday emails? Just reply and let us know.</p></div>';
  const text = 'Happy birthday month, ' + dog + '!\n\n' + dog + ' gets ' + SETTINGS.perk + ' at ' + SETTINGS.storeName +
    '.\nCoupon code: ' + code + ' (good through ' + until + ').\nShow this email at the register.\n\n' +
    SETTINGS.storeAddress + ' · ' + SETTINGS.storePhone + '\nDon\'t want birthday emails? Just reply and let us know.';
  MailApp.sendEmail({
    to: email,
    subject: 'Happy birthday month, ' + dog + '! A treat is waiting at Top Paws',
    body: text,
    htmlBody: html,
    name: SETTINGS.storeName,
    replyTo: SETTINGS.storeEmail,
  });
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SETTINGS.sheetName);
  if (!sheet) sheet = ss.insertSheet(SETTINGS.sheetName);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange(2, COL.lastSent + 1, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
  }
  return sheet;
}

/** Accepts a month name ("April", "apr") or number (4) typed into the sheet. */
function monthIndex_(value) {
  const s = String(value).trim().toLowerCase();
  if (/^\d+$/.test(s)) return Number(s) - 1;
  return MONTHS.findIndex(m => m.toLowerCase().startsWith(s.slice(0, 3)) && s.length >= 3);
}

function couponCode_(dog) {
  const letters = String(dog).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8) || 'PUP';
  return 'BDAY-' + letters + '-' + (1000 + Math.floor(Math.random() * 9000));
}

/** Trims input and stops the sheet treating it as a formula. */
function clean_(value, max) {
  const s = String(value == null ? '' : value).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function esc_(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
