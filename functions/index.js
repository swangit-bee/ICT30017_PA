const functions = require('firebase-functions');
const admin = require('firebase-admin');
const sgMail = require('@sendgrid/mail');
const crypto = require('crypto');

admin.initializeApp();

// Configure SendGrid API Key via functions config or env var
const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY || functions.config().sendgrid && functions.config().sendgrid.key;
const SENDGRID_FROM = process.env.SENDGRID_FROM || functions.config().sendgrid && functions.config().sendgrid.from;
if (SENDGRID_API_KEY) sgMail.setApiKey(SENDGRID_API_KEY);

function generateStrongPassword(length = 12) {
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const digits = '0123456789';
  const symbols = '!@#$%^&*()-_=+[]{};:,.<>?';
  const all = upper + lower + digits + symbols;
  // Ensure at least one of each
  const pick = (chars) => chars[Math.floor(crypto.randomInt(0, chars.length))];
  let pw = pick(upper) + pick(lower) + pick(digits) + pick(symbols);
  while (pw.length < length) pw += pick(all);
  // Shuffle
  pw = pw.split('').sort(() => 0.5 - Math.random()).join('');
  return pw;
}

/**
 * Callable function to generate a temporary password for a staff member,
 * update Firebase Auth password, set temp_password_flag in Realtime DB,
 * and send an email (SendGrid).
 *
 * Requirements before deploy:
 * - Set SendGrid API key and sender email in functions config or env:
 *   `firebase functions:config:set sendgrid.key="<API_KEY>" sendgrid.from="no-reply@yourdomain.com"`
 * - Ensure only admin users call this function by using custom claims (context.auth.token.admin === true)
 */
exports.generateTempPassword = functions.https.onCall(async (data, context) => {
  // Authentication + Authorization check
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Request must be authenticated.');
  }
  const isAdmin = context.auth.token && context.auth.token.admin === true;
  if (!isAdmin) {
    throw new functions.https.HttpsError('permission-denied', 'Only admins may generate temporary passwords.');
  }

  const staffId = data && data.staffId;
  const keepPending = data && typeof data.keepPending !== 'undefined' ? Boolean(data.keepPending) : true;
  if (!staffId) {
    throw new functions.https.HttpsError('invalid-argument', 'Parameter "staffId" is required.');
  }

  const dbRef = admin.database().ref(`staff/${staffId}`);
  const snap = await dbRef.once('value');
  const staff = snap.val();
  if (!staff || !staff.email) {
    throw new functions.https.HttpsError('not-found', 'Staff record or email not found.');
  }
  const email = staff.email;

  // Generate a strong temporary password
  const tempPassword = generateStrongPassword(12);

  try {
    // Ensure user exists in Auth; create if missing
    let userRecord;
    try {
      userRecord = await admin.auth().getUserByEmail(email);
    } catch (err) {
      if (err.code && err.code === 'auth/user-not-found') {
        userRecord = await admin.auth().createUser({ email, emailVerified: false, password: tempPassword });
      } else {
        throw err;
      }
    }

    // Update password
    await admin.auth().updateUser(userRecord.uid, { password: tempPassword });

    // Update Realtime DB flags
    const updates = { temp_password_flag: true };
    if (keepPending) updates.status = 'pending';
    await dbRef.update(updates);

    // Send email via SendGrid if configured
    if (SENDGRID_API_KEY && SENDGRID_FROM) {
      const msg = {
        to: email,
        from: SENDGRID_FROM,
        subject: 'Your temporary M Coffee staff password',
        text: `Hello ${staff.fullName || ''},\n\nA temporary password has been generated for your M Coffee staff account. Please sign in and set a new permanent password immediately.\n\nTemporary password: ${tempPassword}\n\nFor security, this password will only be valid until you change it. If you did not request this, contact your administrator.\n\nThanks,\nM Coffee Admin`,
        html: `<p>Hello ${staff.fullName || ''},</p>
               <p>A temporary password has been generated for your <strong>M Coffee</strong> staff account. Please sign in and set a new permanent password immediately.</p>
               <p><strong>Temporary password:</strong> <code>${tempPassword}</code></p>
               <p>For security, this password will only be valid until you change it. If you did not request this, contact your administrator.</p>
               <p>Thanks,<br/>M Coffee Admin</p>`
      };
      await sgMail.send(msg);
    }

    // Return success (do not return password unless necessary). We will not include the password in the response for security.
    return { success: true };
  } catch (err) {
    console.error('generateTempPassword error:', err);
    throw new functions.https.HttpsError('internal', 'Failed to generate temporary password.');
  }
});
