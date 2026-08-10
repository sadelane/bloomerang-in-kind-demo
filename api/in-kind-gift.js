'use strict';

/*
  Public Vercel-hosted form -> Vercel Function -> Bloomerang REST API v2

  Required Vercel environment variables:
    BLOOMERANG_PRIVATE_KEY
    BLOOMERANG_FUND_ID

  Optional:
    DEBUG_ERRORS=true  (only use temporarily while testing)
*/

const API_BASE = 'https://api.bloomerang.co/v2';
const MAX_BODY_BYTES = 32_000;

function sendJson(res, statusCode, body) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(statusCode).json(body);
}

function apiHeaders() {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-API-KEY': process.env.BLOOMERANG_PRIVATE_KEY
  };
}

function cleanText(value, maxLength) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function normalizeEmail(value) {
  return cleanText(value, 254).toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function parseCurrency(raw) {
  const value = cleanText(raw, 20);
  if (!value) return null;

  const cleaned = value.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return NaN;

  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) return NaN;
  return amount;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

async function readApiError(apiResponse) {
  const text = await apiResponse.text();
  if (!text) return `HTTP ${apiResponse.status}`;

  try {
    return JSON.stringify(JSON.parse(text));
  } catch (_) {
    return text.slice(0, 2000);
  }
}

async function bloomerangRequest(path, options = {}) {
  const apiResponse = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...apiHeaders(),
      ...(options.headers || {})
    }
  });

  if (!apiResponse.ok) {
    const detail = await readApiError(apiResponse);
    const error = new Error(`Bloomerang ${path} failed (${apiResponse.status}): ${detail}`);
    error.status = apiResponse.status;
    throw error;
  }

  if (apiResponse.status === 204) return {};
  return apiResponse.json();
}

async function mergeConstituent({ firstName, lastName, email, phone }) {
  const body = {
    Type: 'Individual',
    Status: 'Active',
    FirstName: firstName,
    LastName: lastName,
    PrimaryEmail: {
      Type: 'Home',
      Value: email,
      IsPrimary: true
    }
  };

  if (phone) {
    body.PrimaryPhone = {
      Type: 'Home',
      Number: phone,
      IsPrimary: true
    };
  }

  const constituent = await bloomerangRequest('/constituent/merge', {
    method: 'POST',
    body: JSON.stringify(body)
  });

  if (!constituent || !constituent.Id) {
    throw new Error('Bloomerang did not return a constituent ID.');
  }

  return constituent.Id;
}

async function createInKindTransaction({
  accountId,
  giftDate,
  description,
  giftType,
  marketValue,
  comment,
  fundId
}) {
  const amount = 0;

  const designation = {
    Amount: amount,
    Type: 'Donation',
    FundId: fundId,
    AcknowledgementStatus: 'No'
  };

  if (comment) designation.Note = comment;

  const body = {
    AccountId: accountId,
    Date: giftDate,
    Amount: amount,
    Method: 'InKind',
    InKindDescription: description,
    InKindType: giftType,
    Designations: [designation]
  };

  if (marketValue !== null) {
    body.InKindMarketValue = marketValue;
  }

  return bloomerangRequest('/transaction', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

function parseRequestBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  return {};
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  if (!process.env.BLOOMERANG_PRIVATE_KEY || !process.env.BLOOMERANG_FUND_ID) {
    console.error('Missing BLOOMERANG_PRIVATE_KEY or BLOOMERANG_FUND_ID.');
    return sendJson(res, 500, { error: 'The form is not configured yet.' });
  }

  const fundId = Number(process.env.BLOOMERANG_FUND_ID);
  if (!Number.isSafeInteger(fundId) || fundId <= 0) {
    console.error('BLOOMERANG_FUND_ID must be a positive integer.');
    return sendJson(res, 500, { error: 'The form is not configured yet.' });
  }

  let data;
  try {
    data = parseRequestBody(req);
  } catch (_) {
    return sendJson(res, 400, { error: 'Invalid request body.' });
  }

  const bodyBytes = Buffer.byteLength(JSON.stringify(data), 'utf8');
  if (bodyBytes > MAX_BODY_BYTES) {
    return sendJson(res, 413, { error: 'The submission is too large.' });
  }

  // Honeypot: return success so automated bots do not learn how to bypass it.
  if (cleanText(data.website, 200)) {
    return sendJson(res, 200, { success: true });
  }

  const firstName = cleanText(data.firstName, 100);
  const lastName = cleanText(data.lastName, 100);
  const email = normalizeEmail(data.email);
  const phone = cleanText(data.phone, 40);
  const giftDate = cleanText(data.giftDate, 10);
  const description = cleanText(data.description, 255);
  const giftType = cleanText(data.giftType, 20);
  const comment = cleanText(data.comment, 4000);
  const marketValue = parseCurrency(data.marketValue);

  if (!firstName || !lastName || !email || !giftDate || !description) {
    return sendJson(res, 400, {
      error: 'First name, last name, email, contribution date, and description are required.'
    });
  }

  if (!isValidEmail(email)) {
    return sendJson(res, 400, { error: 'Enter a valid email address.' });
  }

  if (!isValidDate(giftDate) || giftDate > todayUtc()) {
    return sendJson(res, 400, {
      error: 'Enter a valid contribution date that is not in the future.'
    });
  }

  if (!['Goods', 'Services'].includes(giftType)) {
    return sendJson(res, 400, { error: 'Gift type must be Goods or Services.' });
  }

  if (Number.isNaN(marketValue)) {
    return sendJson(res, 400, { error: 'Enter a valid estimated market value.' });
  }

  try {
    const accountId = await mergeConstituent({ firstName, lastName, email, phone });
    const transaction = await createInKindTransaction({
      accountId,
      giftDate,
      description,
      giftType,
      marketValue,
      comment,
      fundId
    });

    return sendJson(res, 200, {
      success: true,
      transactionId: transaction && transaction.Id ? transaction.Id : null
    });
  } catch (error) {
    console.error('In-kind gift submission failed:', error.message);

    const payload = {
      error: 'The gift could not be recorded. Please try again.'
    };
    if (process.env.DEBUG_ERRORS === 'true') payload.details = error.message;
    return sendJson(res, 502, payload);
  }
};

module.exports._test = {
  parseCurrency,
  isValidEmail,
  isValidDate,
  mergeConstituent,
  createInKindTransaction,
  parseRequestBody
};
