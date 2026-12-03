const admin = require('firebase-admin');

// Verifying a Firebase ID token only needs the project id (public signing keys
// are fetched from Google), so no service account is required on Cloud Run.
function getApp() {
    if (admin.apps.length) return admin.app();
    return admin.initializeApp({
        projectId: process.env.FIREBASE_PROJECT_ID || 'supercart-customer-app'
    });
}

async function verifyIdToken(idToken) {
    return admin.auth(getApp()).verifyIdToken(idToken);
}

module.exports = { verifyIdToken };
