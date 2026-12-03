const express = require('express');
const router = express.Router();
const storeController = require('../controllers/store.controller');

const storeAuth = require('../middleware/storeAuth');
const profile = require('../controllers/storeProfile.controller');

router.get('/profile/me', storeAuth, profile.getProfile);
router.put('/profile/me', storeAuth, profile.updateProfile);

router.get('/:id', storeController.getStore);

module.exports = router;
