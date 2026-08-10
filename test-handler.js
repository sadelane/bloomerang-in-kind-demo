'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

process.env.BLOOMERANG_PRIVATE_KEY = 'test-key';
process.env.BLOOMERANG_FUND_ID = '12345';

const calls = [];
global.fetch = async (url, options) => {
  calls.push({ url, options, body: JSON.parse(options.body) });

  if (url.endsWith('/constituent/merge')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({ Id: 987 }),
      text: async () => ''
    };
  }

  if (url.endsWith('/transaction')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({ Id: 654 }),
      text: async () => ''
    };
  }

  throw new Error(`Unexpected URL: ${url}`);
};

const handler = require(path.join(__dirname, 'api', 'in-kind-gift.js'));

function createResponse() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    setHeader(key, value) {
      this.headers[key] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

(async () => {
  const req = {
    method: 'POST',
    body: {
      firstName: 'Test',
      lastName: 'Donor',
      email: 'test@example.com',
      phone: '613-555-0100',
      giftDate: '2026-08-04',
      description: 'Donated office chairs',
      giftType: 'Goods',
      marketValue: '$1,250.00',
      comment: 'Test submission',
      website: ''
    }
  };
  const res = createResponse();

  await handler(req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.transactionId, 654);
  assert.equal(calls.length, 2);

  const transaction = calls[1].body;
  assert.equal(transaction.Amount, 0);
  assert.equal(transaction.Method, 'InKind');
  assert.equal(transaction.InKindMarketValue, 1250);
  assert.equal(transaction.Designations[0].Amount, 0);
  assert.equal(transaction.Designations[0].FundId, 12345);

  console.log('All Vercel handler tests passed.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
