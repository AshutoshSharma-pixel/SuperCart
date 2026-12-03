const express = require('express');
const router = express.Router();
const billController = require('../controllers/bill.controller');

const optionalCustomerAuth = require('../middleware/optionalCustomerAuth');

router.get('/:sessionId', optionalCustomerAuth, billController.generateBill);

module.exports = router;
