import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Set EXPO_PUBLIC_API_URL at build time to point at another backend.
export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'https://supercart-backend-77807676789.asia-south1.run.app/api';

const api = axios.create({
    baseURL: API_URL,
    timeout: 15000
});

// AuthContext registers this so an expired or revoked session returns to the login screen.
let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

// Interceptor: attach guard token to all requests
api.interceptors.request.use(async (config) => {
    try {
        const token = await AsyncStorage.getItem('guard_token');
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
    } catch (e) {
    }
    return config;
});

api.interceptors.response.use(
    (res) => res,
    async (error) => {
        const isLogin = String(error.config?.url || '').includes('/guards/login');
        if (error.response?.status === 401 && !isLogin) {
            await AsyncStorage.multiRemove(['guard_token', 'guard_info']);
            if (onUnauthorized) onUnauthorized();
        }
        return Promise.reject(error);
    }
);

export const loginGuard = async (phone, password) => {
    const res = await api.post('/guards/login', { phone, password });
    return res.data;
};

export const verifyExit = async (exitToken) => {
    const res = await api.post('/guards/verify-exit', { exitToken });
    return res.data;
};

export const markMismatch = async (sessionId, note) => {
    const res = await api.post('/guards/mark-mismatch', { sessionId, note });
    return res.data;
};

export const getProfile = async () => {
    const res = await api.get('/guards/profile');
    return res.data;
};

export default api;
