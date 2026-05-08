-- =====================================================
-- MASTER MINDSET WEBINAR — DATABASE SCHEMA
-- Platform: Supabase (PostgreSQL)
-- Run this once in Supabase SQL Editor
-- =====================================================

-- -----------------------------------------------
-- TABLE 1: student_registrations
-- Stores Student plan form submissions
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS student_registrations (
  id               BIGSERIAL PRIMARY KEY,
  full_name        TEXT        NOT NULL,
  email            TEXT        NOT NULL,
  phone            TEXT        NOT NULL,
  student_id_number TEXT       NOT NULL,
  student_id_photo_url TEXT,              -- Supabase Storage public URL
  payment_status   TEXT        NOT NULL DEFAULT 'pending',  -- pending | paid | failed
  transaction_id   TEXT,
  user_type        TEXT        NOT NULL DEFAULT 'student',
  registration_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Prevent duplicate submissions by same phone
  CONSTRAINT student_unique_phone UNIQUE (phone)
);

-- -----------------------------------------------
-- TABLE 2: moga_member_registrations
-- Stores MOGA Member plan form submissions
-- Includes coupon validation result
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS moga_member_registrations (
  id               BIGSERIAL PRIMARY KEY,
  full_name        TEXT        NOT NULL,
  email            TEXT        NOT NULL,
  phone            TEXT        NOT NULL,
  profession       TEXT,
  coupon_code      TEXT        NOT NULL,
  coupon_valid     BOOLEAN     NOT NULL DEFAULT FALSE,
  payment_status   TEXT        NOT NULL DEFAULT 'pending',  -- pending | paid | failed
  transaction_id   TEXT,
  user_type        TEXT        NOT NULL DEFAULT 'moga_member',
  registration_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Prevent duplicate phone registrations
  CONSTRAINT moga_unique_phone UNIQUE (phone)
);

-- -----------------------------------------------
-- TABLE 3: practitioner_registrations
-- Stores Eyecare Practitioner plan submissions
-- (These go directly to Razorpay; we capture webhook)
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS practitioner_registrations (
  id               BIGSERIAL PRIMARY KEY,
  full_name        TEXT,
  email            TEXT,
  phone            TEXT,
  payment_status   TEXT        NOT NULL DEFAULT 'pending',
  transaction_id   TEXT        UNIQUE,
  razorpay_order_id TEXT,
  user_type        TEXT        NOT NULL DEFAULT 'practitioner',
  registration_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------
-- TABLE 4: payment_webhooks (audit log)
-- Raw Razorpay webhook payloads for debugging
-- -----------------------------------------------
CREATE TABLE IF NOT EXISTS payment_webhooks (
  id          BIGSERIAL PRIMARY KEY,
  event_type  TEXT,
  payload     JSONB,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------
-- AUTO-UPDATE updated_at on row change
-- -----------------------------------------------
CREATE OR REPLACE FUNCTION update_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_student_updated
  BEFORE UPDATE ON student_registrations
  FOR EACH ROW EXECUTE FUNCTION update_timestamp();

CREATE TRIGGER trg_moga_updated
  BEFORE UPDATE ON moga_member_registrations
  FOR EACH ROW EXECUTE FUNCTION update_timestamp();

CREATE TRIGGER trg_practitioner_updated
  BEFORE UPDATE ON practitioner_registrations
  FOR EACH ROW EXECUTE FUNCTION update_timestamp();

-- -----------------------------------------------
-- Row Level Security (RLS) — backend-only access
-- Only the service role key (server) can read/write
-- -----------------------------------------------
ALTER TABLE student_registrations       ENABLE ROW LEVEL SECURITY;
ALTER TABLE moga_member_registrations   ENABLE ROW LEVEL SECURITY;
ALTER TABLE practitioner_registrations  ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_webhooks            ENABLE ROW LEVEL SECURITY;

-- Allow full access only via service role (your backend server key)
-- The anon key (frontend) gets NO direct DB access
CREATE POLICY "service_role_only_student"
  ON student_registrations FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "service_role_only_moga"
  ON moga_member_registrations FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "service_role_only_practitioner"
  ON practitioner_registrations FOR ALL
  USING (auth.role() = 'service_role');

CREATE POLICY "service_role_only_webhooks"
  ON payment_webhooks FOR ALL
  USING (auth.role() = 'service_role');
