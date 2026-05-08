/**
 * server.js — Express Application Entry Point
 * ============================================
 * Starts the HTTP server, applies security middleware,
 * rate limiting, CORS, and mounts all API routes.
 *
 * To run locally:  npm run dev
 * To run in prod:  npm start
 */

require('dotenv').config();

const express     = require('express');
const cors        = require('cors');
const helmet      = require('helmet');
const rateLimit   = require('express-rate-limit');
const path        = require('path');

const registrationRoutes = require('./routes/registrations');

const app  = express();
const PORT = process.env.PORT || 4000;

// -----------------------------------------------
// SECURITY HEADERS (helmet)
// Adds X-Content-Type-Options, X-Frame-Options, etc.
// -----------------------------------------------
app.use(helmet());

// -----------------------------------------------
// CORS — only allow requests from your frontend domain
// Change ALLOWED_ORIGIN in .env to your Firebase URL
// -----------------------------------------------
app.use(cors({
  origin: process.env.ALLOWED_ORIGIN || 'http://localhost:5500',
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type']
}));

// -----------------------------------------------
// RATE LIMITING
// Prevents brute-force and spam submissions
// Max 10 API calls per IP per 15 minutes
// -----------------------------------------------
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many requests. Please wait and try again.' }
});
app.use('/api/', limiter);

// -----------------------------------------------
// BODY PARSERS
// JSON for most routes; raw buffer for Razorpay
// webhook (signature verification requires raw body)
// -----------------------------------------------
app.use('/api/webhook/razorpay', express.raw({ type: 'application/json' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// -----------------------------------------------
// ROUTES
// All API endpoints are prefixed with /api
// -----------------------------------------------
app.use('/api', registrationRoutes);

// -----------------------------------------------
// HEALTH CHECK
// GET /health → confirms server is running
// -----------------------------------------------
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// -----------------------------------------------
// 404 HANDLER
// -----------------------------------------------
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// -----------------------------------------------
// GLOBAL ERROR HANDLER
// -----------------------------------------------
app.use((err, req, res, next) => {
  console.error('Global error:', err.message);
  res.status(500).json({ success: false, message: 'Internal server error' });
});

// -----------------------------------------------
// START SERVER
// -----------------------------------------------
app.listen(PORT, () => {
  console.log(`\n✅  Mindset Workshop API running on http://localhost:${PORT}`);
  console.log(`   Health check: http://localhost:${PORT}/health\n`);
});
