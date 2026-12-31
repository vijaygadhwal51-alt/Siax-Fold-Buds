const crypto = require('crypto');
const Razorpay = require('razorpay');

// Prices sirf server par trust hote hain (index.html ke PRODUCTS se match rakhein)
const PRICES = {
  'fold-alabaster': 1999, 'fold-gunmetal': 1999, 'fold-coffee': 1999,
  'hp-white': 2999, 'hp-black': 2999, 'hp-grey': 2999
};
const COUPONS = { SIAX100: 100 };
const clip = (v) => String(v || '').slice(0, 250);

async function createOrder(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { RAZORPAY_KEY_ID: key_id, RAZORPAY_KEY_SECRET: key_secret } = process.env;
  if (!key_id || !key_secret) return res.status(500).json({ error: 'Payment is not configured.' });

  const b = req.body || {};
  const items = Array.isArray(b.items) ? b.items : [];
  let rupees = 0;
  for (const i of items) {
    if (!i || !Object.hasOwn(PRICES, i.id) || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 10) {
      return res.status(400).json({ error: 'Invalid cart. Please refresh and try again.' });
    }
    rupees += PRICES[i.id] * i.qty;
  }
  if (Object.hasOwn(COUPONS, b.coupon)) rupees -= COUPONS[b.coupon];
  const amount = Math.round(rupees * 100);
  if (amount < 100) return res.status(400).json({ error: 'Amount must be at least ₹1.' });

  try {
    const order = await new Razorpay({ key_id, key_secret }).orders.create({
      amount,
      currency: 'INR',
      receipt: 'siax_' + Date.now(),
      notes: {
        name: clip(b.firstname), phone: clip(b.phone), email: clip(b.email),
        address: clip(b.address), city: clip(b.city), state: clip(b.state), pincode: clip(b.zipcode),
        items: clip(items.map((i) => i.id + ' x' + i.qty).join(', '))
      }
    });
    res.status(200).json({ order_id: order.id, amount: order.amount, currency: order.currency, key_id });
  } catch (err) {
    console.error('Razorpay order error:', err.statusCode, err.error && err.error.description);
    if (err.statusCode === 401) return res.status(401).json({ error: 'Payment authentication failed.' });
    res.status(500).json({ error: 'Unable to start payment. Please try again.' });
  }
}

async function verifyPayment(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return res.status(500).json({ error: 'Payment is not configured.' });

  const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = req.body || {};
  if (![oid, pid, sig].every((v) => typeof v === 'string' && v)) {
    return res.status(400).json({ success: false, error: 'Missing payment fields.' });
  }
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(oid + '|' + pid).digest('hex'));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(400).json({ success: false, error: 'Signature mismatch.' });
  }
  res.status(200).json({ success: true, order_id: oid, payment_id: pid });
}

// Signature aaye toh verify, warna naya order
module.exports = (req, res) =>
  (req.body && req.body.razorpay_signature ? verifyPayment : createOrder)(req, res);
