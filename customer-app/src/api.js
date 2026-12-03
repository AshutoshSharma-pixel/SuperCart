import axios from 'axios';
import { signOut } from 'firebase/auth';
import { auth } from './firebase';

// Override with EXPO_PUBLIC_API_URL for a local or staging backend
export const API_URL = process.env.EXPO_PUBLIC_API_URL
    || 'https://supercart-backend-77807676789.asia-south1.run.app/api';

const api = axios.create({
    baseURL: API_URL,
    timeout: 10000
});

export const getAuthHeader = async (forceRefresh = false) => {
    const u = auth.currentUser;
    if (!u) return {};
    const token = await u.getIdToken(forceRefresh);
    return { Authorization: `Bearer ${token}` };
};

api.interceptors.request.use(async (config) => {
    try {
        const h = await getAuthHeader();
        config.headers = { ...(config.headers || {}), ...h };
    } catch (e) {
        // no token available; the server will answer 401
    }
    return config;
});

// On 401 refresh the Firebase token once and retry, then sign out.
api.interceptors.response.use(
    (res) => res,
    async (error) => {
        const original = error.config;
        if (error.response?.status === 401 && original && !original._retried) {
            original._retried = true;
            try {
                const h = await getAuthHeader(true);
                original.headers = { ...(original.headers || {}), ...h };
                return await api(original);
            } catch (e) {
                if (e.response?.status === 401) {
                    try { await signOut(auth); } catch (_) {}
                }
                return Promise.reject(e);
            }
        }
        return Promise.reject(error);
    }
);

export const startSession = async ({ shopId }) => api.post('/cart/start', { shopId });
export const addToCart = async (sessionId, barcode, quantity = 1) => api.post('/cart/add', { sessionId, barcode, quantity });
export const createOrder = async (sessionId) => api.post('/payment/create-order', { sessionId });
export const verifyPayment = async (data) => api.post('/payment/verify', data);
export const getCurrentSession = async () => api.get('/cart/current');
export const getSessionStatus = async (sessionId) => api.get(`/cart/${sessionId}`);

export default api;
