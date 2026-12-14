import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parsePayment } from '../src/lib/detect/parser.ts';

test('Google Pay style: paid to merchant', () => {
  const p = parsePayment('Google Pay', 'You paid ₹249.00 to Swiggy');
  assert.equal(p.amount, 24900);
  assert.equal(p.type, 'expense');
  assert.equal(p.merchant, 'Swiggy');
  assert.equal(p.suggestedCategory, 'Food');
  assert.equal(p.suggestedAccount, 'UPI');
});

test('PhonePe style: money received from a person', () => {
  const p = parsePayment('PhonePe', 'Received ₹1,500 from Rahul Sharma');
  assert.equal(p.amount, 150000);
  assert.equal(p.type, 'income');
  assert.equal(p.merchant, 'Rahul Sharma');
  assert.equal(p.suggestedCategory, null);
});

test('bank SMS: debit with VPA and reference', () => {
  const p = parsePayment(
    'HDFCBK',
    'Rs.1,250.50 debited from a/c XX1234 on 05-12-26 to VPA zomato@icici (UPI Ref 123456789012)'
  );
  assert.equal(p.amount, 125050);
  assert.equal(p.type, 'expense');
  assert.equal(p.merchant, 'Zomato');
  assert.equal(p.suggestedCategory, 'Food');
});

test('bank SMS: credit', () => {
  const p = parsePayment('SBIINB', 'INR 25,000.00 credited to your a/c XX9876 on 01-12-26 by salary');
  assert.equal(p.amount, 2500000);
  assert.equal(p.type, 'income');
});

test('debit text that also mentions "credited to" the payee stays an expense', () => {
  const p = parsePayment('ICICI', 'Rs 500 debited from your account and credited to Amazon Pay');
  assert.equal(p.type, 'expense');
});

test('paise are rounded, not truncated', () => {
  assert.equal(parsePayment('GPay', 'You paid ₹19.99 to Metro').amount, 1999);
  assert.equal(parsePayment('GPay', 'You paid ₹0.29 to Shop').amount, 29);
});

test('things that are not completed payments are ignored', () => {
  assert.equal(parsePayment('Bank', 'Your OTP is 482913 for payment of Rs 500'), null);
  assert.equal(parsePayment('GPay', 'Payment of ₹300 to Zomato failed'), null);
  assert.equal(parsePayment('GPay', 'Rahul requested ₹200 from you'), null);
  assert.equal(parsePayment('Bank', 'Your credit card bill of Rs 4,300 is due on 10 Dec'), null);
  assert.equal(parsePayment('Bank', 'Get up to Rs 5,000 cashback. Offer valid till Sunday'), null);
  assert.equal(parsePayment('Bank', 'Hello, nothing to see here'), null);
  assert.equal(parsePayment('Bank', 'You have been debited'), null); // no amount
});

test('amount is required to be a positive number', () => {
  assert.equal(parsePayment('Bank', 'Rs 0 debited'), null);
});

test('does not mistake account references for merchants', () => {
  const p = parsePayment('Bank', 'Rs 100 debited from your account XX1234');
  assert.equal(p.merchant, null);
});

test('categories from the merchant name', () => {
  assert.equal(parsePayment('GPay', 'You paid ₹799 to Netflix').suggestedCategory, 'Subscriptions');
  assert.equal(parsePayment('GPay', 'You paid ₹120 to Uber India').suggestedCategory, 'Transport');
  assert.equal(parsePayment('GPay', 'You paid ₹2,000 to Apollo Pharmacy').suggestedCategory, 'Health');
  assert.equal(parsePayment('GPay', 'You paid ₹80 to Some Random Shop').suggestedCategory, null);
});
