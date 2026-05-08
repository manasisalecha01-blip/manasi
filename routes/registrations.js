/**
 * routes/registrations.js — API Route Handlers
 * ==============================================
 * Handles all form submissions and payment webhooks.
 *
 * Routes:
 *   POST /api/register/student       — Student ID form
 *   POST /api/register/moga-member   — MOGA Member form
 *   POST /api/webhook/razorpay       — Razorpay payment webhook
 *
 * Flow for each form:
 *   1. Validate input fields (server-side)
 *   2. Check for duplicate phone number
 *   3. (Student only) Upload ID photo to Supabase Storage
 *   4. Insert row into the correct DB table
 *   5. Return JSON success or error response
 */

const express   = require('express');
const multer    = require('multer');
const crypto    = require('crypto');
const supabase  = require('../db');

const router = express.Router();

// -----------------------------------------------
// MULTER — in-memory file storage for photo upload
// Max file size: 5 MB, images only
// -----------------------------------------------
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed'));
    }
    cb(null, true);
  }
});

// -----------------------------------------------
// HELPER: normalise a phone number to 10 digits
// Strips +91, spaces, dashes, etc.
// -----------------------------------------------
function normalisePhone(raw) {
  return String(raw).replace(/\D/g, '').replace(/^91/, '').slice(-10);
}

// -----------------------------------------------
// HELPER: send a standard error response
// -----------------------------------------------
function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

// =====================================================
// ROUTE 1 — Student Registration
// POST /api/register/student
// Accepts multipart/form-data (because of photo upload)
// =====================================================
router.post(
  '/register/student',
  upload.single('studentIDPhoto'),
  async (req, res) => {
    try {
      const { fullName, email, phone, studentIdNumber } = req.body;

      // --- Validation ---
      if (!fullName || !fullName.trim()) return fail(res, 400, 'Full name is required');
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'Valid email is required');
      if (!phone) return fail(res, 400, 'Phone number is required');
      if (!studentIdNumber) return fail(res, 400, 'Student ID number is required');
      if (!req.file) return fail(res, 400, 'Student ID photo is required');

      const normPhone = normalisePhone(phone);
      if (normPhone.length !== 10) return fail(res, 400, 'Enter a valid 10-digit phone number');

      // --- Duplicate check ---
      const { data: existing } = await supabase
        .from('student_registrations')
        .select('id')
        .eq('phone', normPhone)
        .maybeSingle();

      if (existing) {
        return fail(res, 409, 'This phone number is already registered. Contact support if this is an error.');
      }

      // --- Upload ID photo to Supabase Storage ---
      const ext      = req.file.originalname.split('.').pop();
      const fileName = `student-ids/${Date.now()}-${normPhone}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from(process.env.SUPABASE_STORAGE_BUCKET)
        .upload(fileName, req.file.buffer, {
          contentType: req.file.mimetype,
          upsert: false
        });

      if (uploadError) {
        console.error('Storage upload error:', uploadError);
        return fail(res, 500, 'Failed to upload student ID photo. Please try again.');
      }

      // Build the private URL (admin can retrieve via signed URL later)
      const photoUrl = `${process.env.SUPABASE_URL}/storage/v1/object/private/${process.env.SUPABASE_STORAGE_BUCKET}/${fileName}`;

      // --- Insert into DB ---
      const { data, error } = await supabase
        .from('student_registrations')
        .insert({
          full_name:          fullName.trim(),
          email:              email.trim().toLowerCase(),
          phone:              normPhone,
          student_id_number:  studentIdNumber.trim(),
          student_id_photo_url: photoUrl,
          payment_status:     'pending',
          user_type:          'student'
        })
        .select('id')
        .single();

      if (error) {
        console.error('DB insert error (student):', error);
        return fail(res, 500, 'Registration failed. Please try again.');
      }

      return res.status(201).json({
        success: true,
        message: 'Student registration received! You will be redirected to payment.',
        registrationId: data.id,
        // Frontend uses this to redirect to Razorpay
        paymentUrl: 'https://rzp.io/l/student-payment'
      });

    } catch (err) {
      console.error('Unexpected error (student route):', err);
      return fail(res, 500, 'Server error. Please try again.');
    }
  }
);

// =====================================================
// ROUTE 2 — MOGA Member Registration
// POST /api/register/moga-member
// JSON body
// =====================================================
router.post('/register/moga-member', express.json(), async (req, res) => {
  try {
    const { fullName, email, phone, profession, couponCode } = req.body;

    // --- Validation ---
    if (!fullName || !fullName.trim()) return fail(res, 400, 'Full name is required');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'Valid email is required');
    if (!phone) return fail(res, 400, 'Phone number is required');
    if (!couponCode) return fail(res, 400, 'Coupon code is required');

    const normPhone  = normalisePhone(phone);
    if (normPhone.length !== 10) return fail(res, 400, 'Enter a valid 10-digit phone number');

    const couponUpper = couponCode.trim().toUpperCase();

    // --- Server-side coupon + phone validation ---
    // (Valid member list is kept server-side, not in browser JS)
    const VALID_COUPON         = process.env.VALID_COUPON || 'MOGA15';
    const VALID_MEMBER_NUMBERS = require('../validMembers');

    const couponValid =
      couponUpper === VALID_COUPON &&
      VALID_MEMBER_NUMBERS.includes(normPhone);

    if (!couponValid) {
      return fail(res, 403, 'Invalid member number or coupon code. Please check and try again.');
    }

    // --- Duplicate check ---
    const { data: existing } = await supabase
      .from('moga_member_registrations')
      .select('id')
      .eq('phone', normPhone)
      .maybeSingle();

    if (existing) {
      return fail(res, 409, 'This phone number is already registered.');
    }

    // --- Insert into DB ---
    const { data, error } = await supabase
      .from('moga_member_registrations')
      .insert({
        full_name:      fullName.trim(),
        email:          email.trim().toLowerCase(),
        phone:          normPhone,
        profession:     profession ? profession.trim() : null,
        coupon_code:    couponUpper,
        coupon_valid:   true,
        payment_status: 'pending',
        user_type:      'moga_member'
      })
      .select('id')
      .single();

    if (error) {
      console.error('DB insert error (moga):', error);
      return fail(res, 500, 'Registration failed. Please try again.');
    }

    return res.status(201).json({
      success: true,
      message: 'MOGA Member registration successful! Redirecting to payment.',
      registrationId: data.id,
      paymentUrl: 'https://rzp.io/l/member-payment'
    });

  } catch (err) {
    console.error('Unexpected error (moga route):', err);
    return fail(res, 500, 'Server error. Please try again.');
  }
});

// =====================================================
// ROUTE 3 — Razorpay Webhook
// POST /api/webhook/razorpay
// Called by Razorpay after successful payment
// Verifies signature, then updates payment_status to 'paid'
// =====================================================
router.post('/webhook/razorpay', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const secret    = process.env.RAZORPAY_WEBHOOK_SECRET;

    // --- Signature verification ---
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(req.body)
      .digest('hex');

    if (signature !== expectedSig) {
      console.warn('⚠️  Invalid Razorpay webhook signature');
      return res.status(400).json({ success: false });
    }

    const payload = JSON.parse(req.body.toString());
    const event   = payload.event;

    // --- Log raw webhook ---
    await supabase.from('payment_webhooks').insert({
      event_type: event,
      payload:    payload
    });

    // --- Handle payment captured ---
    if (event === 'payment.captured') {
      const payment       = payload.payload.payment.entity;
      const transactionId = payment.id;
      const amount        = payment.amount / 100; // paise → rupees
      const phone         = payment.contact ? normalisePhone(payment.contact) : null;

      // Determine which table to update based on amount
      // Student: ₹1,100 | MOGA Member: ~₹2,974 (3499 - 15%) | Practitioner: ₹3,499
      let table;
      if (amount <= 1200)      table = 'student_registrations';
      else if (amount <= 3000) table = 'moga_member_registrations';
      else                     table = 'practitioner_registrations';

      // Update by phone if available, else by transaction_id match
      if (phone) {
        await supabase
          .from(table)
          .update({ payment_status: 'paid', transaction_id: transactionId })
          .eq('phone', phone);
      }

      // Always upsert into practitioner table as fallback for direct Razorpay links
      if (table === 'practitioner_registrations') {
        await supabase
          .from('practitioner_registrations')
          .upsert({
            phone:          phone,
            email:          payment.email || null,
            transaction_id: transactionId,
            payment_status: 'paid',
            user_type:      'practitioner'
          }, { onConflict: 'transaction_id' });
      }
    }

    return res.status(200).json({ success: true });

  } catch (err) {
    console.error('Webhook processing error:', err);
    return res.status(500).json({ success: false });
  }
});

module.exports = router;
