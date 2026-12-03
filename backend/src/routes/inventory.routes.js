const router = require('express').Router();
const storeAuth = require('../middleware/storeAuth');
const { checkSubscription } = require('../middleware/subscription.middleware');
const suppliers = require('../controllers/supplier.controller');
const families = require('../controllers/family.controller');
const purchases = require('../controllers/purchase.controller');
const exportsCtrl = require('../controllers/export.controller');
const reports = require('../controllers/report.controller');

router.use(storeAuth, checkSubscription);

router.get('/families', families.list);
router.post('/families', families.create);
router.get('/families/:id', families.get);
router.put('/families/:id', families.update);
router.delete('/families/:id', families.remove);
router.post('/families/:id/variants', families.addVariant);

router.get('/suppliers', suppliers.list);
router.post('/suppliers', suppliers.create);
router.put('/suppliers/:id', suppliers.update);
router.delete('/suppliers/:id', suppliers.remove);

router.get('/purchases', purchases.list);
router.post('/purchases', purchases.create);
router.get('/purchases/:id', purchases.get);
router.put('/purchases/:id', purchases.update);
router.post('/purchases/:id/receive', purchases.receive);

router.get('/einvoice', exportsCtrl.einvoice);
router.get('/tally', exportsCtrl.tally);
router.get('/reports/sales', reports.sales);
router.get('/reports/gst', reports.gst);
router.get('/reports/stock-valuation', reports.stockValuation);
router.get('/reports/expiry', reports.expiry);

module.exports = router;
