import React, { createContext, useState, useContext, useEffect } from 'react';
import api, { startSession, addToCart, createOrder, verifyPayment, getCurrentSession, getAuthHeader, API_URL } from './api';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useAuth } from './AuthContext';

const CartContext = createContext({});

export const CartProvider = ({ children }) => {
    const { user } = useAuth();
    const [session, setSession] = useState(null);
    const [cart, setCart] = useState([]);
    const [total, setTotal] = useState(0);
    const [exitToken, setExitToken] = useState(null);
    const [loading, setLoading] = useState(false);
    const [isShopping, setIsShopping] = useState(false);
    const [isReviewing, setIsReviewing] = useState(false);
    const [isPaymentActive, setIsPaymentActive] = useState(false);

    // Helper: Timeout Wrapper (5s)
    const withTimeout = (promise, ms = 5000) => {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                reject(new Error('Request timed out. Check network.'));
            }, ms);
            promise
                .then(value => {
                    clearTimeout(timer);
                    resolve(value);
                })
                .catch(reason => {
                    clearTimeout(timer);
                    reject(reason);
                });
        });
    };

    const normalizeItems = (rawItems = []) => rawItems.map(item => ({
        id: item.productId || item.id,
        name: item.name,
        price: item.originalPrice || item.price,
        cart_item: {
            quantity: item.quantity || item.cart_item?.quantity,
            finalPriceSnapshot: item.finalPrice || item.cart_item?.finalPriceSnapshot,
            priceSnapshot: item.originalPrice || item.cart_item?.priceSnapshot,
            discountApplied: item.discountApplied || item.cart_item?.discountApplied || false,
            savings: item.totalSavings || item.cart_item?.savings || 0,
            productId: item.productId || item.id
        }
    }));

    // Recover an unfinished session (app restart or crash) from the server.
    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await getCurrentSession();
                if (cancelled || !res.data?.session) return;
                const { session: s, items, totalAmount, exitToken: tok } = res.data;
                setSession(s);
                setCart(normalizeItems(items));
                setTotal(totalAmount);
                if (s.status === 'PAID' && tok) {
                    setExitToken(tok);
                } else {
                    setIsShopping(true);
                }
            } catch (e) {
                // offline or no session: stay on the scanner
            }
        })();
        return () => { cancelled = true; };
    }, [user?.uid]);

    const refreshCart = async (sessionId) => {
        try {
            setLoading(true);
            const res = await withTimeout(api.get(`/cart/${sessionId}`));
            if (res.data) {
                setSession({ ...session, ...res.data });
                const normalizedItems = normalizeItems(res.data.products || res.data.items || []);
                setCart(normalizedItems);
                setTotal(res.data.totalAmount);
            }
            return true;
        } catch (e) {

            return false;
        } finally {
            setLoading(false);
        }
    };

    const initSession = async (shopId) => {
        try {
            setLoading(true);
            const res = await withTimeout(startSession({ shopId }));
            // Backend returns session object including products if resuming?
            // For MVP, simplistic handling:
            setSession(res.data);
            if (res.data.products) {
                setCart(res.data.products);
                setTotal(res.data.totalAmount);
            }
            return true;
        } catch (e) {

            if (e.message && e.message.includes('Network Error')) {
                alert(`Network Error.\n\nCheck if phone is on same Wi-Fi as PC.\nURL: ${API_URL}`);
            } else {
                alert('Session Failed: ' + (e.message || JSON.stringify(e)));
            }
            return false;
        } finally {
            setLoading(false);
        }
    };

    const addItem = async (barcode) => {
        try {
            setLoading(true);
            const res = await withTimeout(addToCart(session.id, barcode, 1));
            // API returns updated Session with products populated
            setSession(res.data);
            setCart(res.data.products || []);
            setTotal(res.data.totalAmount);
            return true;
        } catch (e) {

            if (e.response?.status === 404) {
                alert(`Product not found!\nBarcode: ${barcode}\n\nThis product is not in the store database.`);
            } else {
                alert('Add Item Failed: ' + (e.message || 'Unknown'));
            }
            return false;
        } finally {
            setLoading(false);
        }
    };

    const initiateCheckout = async () => {
        try {
            setLoading(true);
            const res = await withTimeout(createOrder(session.id));
            if (res.data.success) {
                return {
                    key: res.data.key,
                    amount: res.data.amount,
                    currency: res.data.currency,
                    name: 'SuperCart Store',
                    description: 'Checkout',
                    order_id: res.data.orderId,
                    prefill: {
                        ...(user?.email ? { email: user.email } : {}),
                        ...(user?.phoneNumber ? { contact: user.phoneNumber } : {})
                    },
                    theme: { color: '#10B981' }
                };
            }
        } catch (e) {

            alert('Checkout Init Failed: ' + (e.message || 'Unknown'));
            return null;
        } finally {
            setLoading(false);
        }
    };

    const verifyCheckout = async (paymentData) => {
        try {
            setLoading(true);
            const data = {
                sessionId: session.id,
                razorpay_order_id: paymentData.razorpay_order_id,
                razorpay_payment_id: paymentData.razorpay_payment_id,
                razorpay_signature: paymentData.razorpay_signature
            };

            // verify is idempotent server-side, so retry on network trouble instead of failing a paid order
            let res = null;
            let lastErr = null;
            for (let attempt = 0; attempt < 3 && !res; attempt++) {
                try {
                    res = await withTimeout(verifyPayment(data), 15000);
                } catch (err) {
                    lastErr = err;
                    if (err.response && err.response.status < 500) break;
                    await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
                }
            }
            if (!res) throw lastErr || new Error('verify failed');

            if (res.data.success) {
                setExitToken(res.data.exitToken);
                setSession({ ...session, status: 'PAID' });
                setIsPaymentActive(false);
                return true;
            }
            return false;
        } catch (e) {
            alert('We could not confirm your payment yet. If money was deducted, reopen the app: your exit pass will be restored automatically.');
            return false;
        } finally {
            setLoading(false);
        }
    };

    const cancelPayment = () => {
        setIsPaymentActive(false);
        setIsReviewing(true);
    };

    const startShopping = () => {
        setIsShopping(true);
    };

    const proceedToReview = () => {
        setIsReviewing(true);
    };

    const proceedToPayment = () => {
        setIsPaymentActive(true);
    };

    const resetSession = () => {
        setSession(null);
        setCart([]);
        setTotal(0);
        setExitToken(null);
        setIsShopping(false);
        setIsReviewing(false);
        setIsPaymentActive(false);
    };

    const goBackToShopping = () => {
        setIsReviewing(false);
        setIsShopping(true);
    };

    const downloadBill = async () => {
        if (!session) return;
        try {
            const url = `${API_URL}/bill/${session.id}`;
            const headers = await getAuthHeader();
            
            const isAvailable = await Sharing.isAvailableAsync();
            if (!isAvailable) {
                alert('Sharing is not available on this device');
                return;
            }

            alert('Downloading bill...');

            const cacheDir = FileSystem.cacheDirectory;
            const fileUri = cacheDir + `bill_${session.id}.pdf`;

            const downloadRes = await FileSystem.downloadAsync(url, fileUri, { headers });
            


            if (downloadRes.status === 200) {
                await Sharing.shareAsync(downloadRes.uri, {
                    mimeType: 'application/pdf',
                    dialogTitle: 'Your SuperCart Bill'
                });
            } else {
                alert('Failed to download bill. Status: ' + downloadRes.status);
            }
        } catch (error) {
            console.error('Download Bill Error:', error);
            alert('Error: ' + error.message);
        }
    };

    return (
        <CartContext.Provider value={{
            session, cart, total, exitToken, loading, isShopping, isReviewing, isPaymentActive,
            initSession, addItem, initiateCheckout, verifyCheckout, startShopping, proceedToReview, proceedToPayment, resetSession, cancelPayment, downloadBill, refreshCart, goBackToShopping
        }}>
            {children}
        </CartContext.Provider>
    );
};

export const useCart = () => useContext(CartContext);
