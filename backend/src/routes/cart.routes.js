const router = require('express').Router();
const customerAuth = require('../middleware/customerAuth');
const checkSubscription = require('../middleware/subscription.middleware').checkSubscription;
const ctrl = require('../controllers/cart.controller');

const { validateStartSession, validateAddToCart, validateRemoveFromCart, validateUpdateQuantity } = require('../middleware/validators');

// Every cart route needs a verified customer. Sessions are only reachable by their owner.
router.use(customerAuth);

router.post('/start', checkSubscription, validateStartSession, ctrl.startSession);
router.get('/current', ctrl.getCurrentSession);
router.post('/add', validateAddToCart, ctrl.addToCart);
router.post('/remove', validateRemoveFromCart, ctrl.removeFromCart);
router.put('/quantity', validateUpdateQuantity, ctrl.updateQuantity);
router.put('/buyer', ctrl.setBuyer);
router.get('/:sessionId', ctrl.getCart);

module.exports = router;
