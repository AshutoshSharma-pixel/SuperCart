import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, StatusBar, Modal, TextInput, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCart } from './CartContext';
import api from './api';

export default function CartReviewScreen() {
    const { session, cart, total, proceedToPayment, refreshCart, loading, goBackToShopping } = useCart();

    const updateQuantity = async (productId, currentQty, delta) => {
        const newQty = currentQty + delta;
        try {
            if (newQty <= 0) {
                await api.post('/cart/remove', {
                    sessionId: session.id,
                    productId: productId
                });
            } else {
                await api.put('/cart/quantity', {
                    sessionId: session.id,
                    productId: productId,
                    quantity: newQty
                });
            }
            await refreshCart(session.id);
        } catch (error) {
            console.error('Update Quantity Error:', error);
            alert('Failed to update quantity');
        }
    };

    const itemCount = cart?.length || 0;

    // Business purchase: add a GSTIN so the bill becomes a B2B tax invoice (kept only for this cart).
    const [buyer, setBuyer] = useState(null);
    const [showBuyer, setShowBuyer] = useState(false);
    const [form, setForm] = useState({ gstin: '', name: '', address: '', city: '', pincode: '' });
    const [buyerError, setBuyerError] = useState('');
    const [savingBuyer, setSavingBuyer] = useState(false);

    const saveBuyer = async () => {
        setBuyerError('');
        setSavingBuyer(true);
        try {
            const { data } = await api.put('/cart/buyer', {
                gstin: form.gstin.trim().toUpperCase(), name: form.name.trim(),
                address: form.address.trim(), city: form.city.trim(), pincode: form.pincode.trim()
            });
            setBuyer(data);
            setShowBuyer(false);
        } catch (e) {
            setBuyerError(e?.response?.data?.error || 'Could not save GSTIN');
        } finally {
            setSavingBuyer(false);
        }
    };

    const clearBuyer = async () => {
        try {
            await api.put('/cart/buyer', { clear: true });
            setBuyer(null);
        } catch (e) {
            alert('Could not remove GSTIN');
        }
    };

    const renderItem = ({ item, index }) => (
        <View>
            <View style={styles.itemRow}>
                <View style={styles.itemInfo}>
                    <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
                    {item.size && (
                        <Text style={{ fontSize: 12, color: '#a3a3a3', marginTop: 2 }}>{item.size}</Text>
                    )}
                </View>
                
                <View style={styles.quantityControl}>
                    <TouchableOpacity 
                        style={styles.qtyBtn}
                        onPress={() => updateQuantity(item.cart_item?.productId, item.cart_item?.quantity, -1)}
                    >
                        <Text style={styles.qtyBtnText}>-</Text>
                    </TouchableOpacity>
                    
                    <Text style={styles.qtyValue}>{item.cart_item?.quantity}</Text>
                    
                    <TouchableOpacity 
                        style={styles.qtyBtn}
                        onPress={() => updateQuantity(item.cart_item?.productId, item.cart_item?.quantity, 1)}
                    >
                        <Text style={styles.qtyBtnText}>+</Text>
                    </TouchableOpacity>
                </View>

                <Text style={styles.itemPrice}>₹{item.cart_item?.finalPriceSnapshot || item.price}</Text>
            </View>
            {index < cart.length - 1 && <View style={styles.itemDivider} />}
        </View>
    );

    return (
        <SafeAreaView style={styles.container}>
            <StatusBar barStyle="light-content" />
            <View style={styles.header}>
                <View style={styles.headerRow}>
                    <View>
                        <Text style={styles.title}>CART REVIEW</Text>
                        <Text style={styles.subtitle}>{itemCount} ITEMS READY</Text>
                    </View>
                    {loading && <ActivityIndicator size="small" color="#FFFFFF" />}
                </View>
            </View>

            <FlatList
                data={cart}
                renderItem={renderItem}
                keyExtractor={item => (item.productId || item.id).toString()}
                contentContainerStyle={styles.listContent}
                ListFooterComponent={<View style={{ height: 200 }} />}
            />

            <View style={styles.footer}>
                <Text style={styles.totalLabel}>TOTAL AMOUNT</Text>
                <Text style={styles.totalAmount}>₹{total}</Text>

                {buyer ? (
                    <View style={styles.buyerRow}>
                        <Text style={styles.buyerText} numberOfLines={1}>GST invoice to {buyer.buyerName} ({buyer.buyerGstin})</Text>
                        <TouchableOpacity onPress={clearBuyer}><Text style={styles.buyerLink}>REMOVE</Text></TouchableOpacity>
                    </View>
                ) : (
                    <TouchableOpacity style={styles.buyerRow} onPress={() => setShowBuyer(true)} disabled={cart.length === 0}>
                        <Text style={styles.buyerLink}>BUYING FOR A BUSINESS? ADD GSTIN</Text>
                    </TouchableOpacity>
                )}

                <TouchableOpacity
                    style={styles.payButton}
                    onPress={proceedToPayment}
                    disabled={cart.length === 0 || loading}
                >
                    <Text style={styles.payButtonText}>PROCEED TO PAYMENT →</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.continueLink}
                    onPress={goBackToShopping}
                >
                    <Text style={styles.continueLinkText}>CONTINUE SHOPPING</Text>
                </TouchableOpacity>
            </View>

            <Modal visible={showBuyer} animationType="slide" transparent onRequestClose={() => setShowBuyer(false)}>
                <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
                    <View style={styles.modalCard}>
                        <ScrollView keyboardShouldPersistTaps="handled">
                            <Text style={styles.modalTitle}>GST INVOICE DETAILS</Text>
                            <Text style={styles.modalHint}>Your bill will show your GSTIN so you can claim input tax credit. Address is optional but needed if the shop must e-invoice.</Text>
                            <TextInput style={styles.input} placeholder="Buyer GSTIN (15 characters)" placeholderTextColor="#737373" autoCapitalize="characters" maxLength={15} value={form.gstin} onChangeText={t => setForm(f => ({ ...f, gstin: t }))} />
                            <TextInput style={styles.input} placeholder="Business name" placeholderTextColor="#737373" value={form.name} onChangeText={t => setForm(f => ({ ...f, name: t }))} />
                            <TextInput style={styles.input} placeholder="Address (optional)" placeholderTextColor="#737373" value={form.address} onChangeText={t => setForm(f => ({ ...f, address: t }))} />
                            <TextInput style={styles.input} placeholder="City (optional)" placeholderTextColor="#737373" value={form.city} onChangeText={t => setForm(f => ({ ...f, city: t }))} />
                            <TextInput style={styles.input} placeholder="Pincode (optional)" placeholderTextColor="#737373" keyboardType="number-pad" maxLength={6} value={form.pincode} onChangeText={t => setForm(f => ({ ...f, pincode: t }))} />
                            {!!buyerError && <Text style={styles.buyerError}>{buyerError}</Text>}
                            <TouchableOpacity style={styles.payButton} onPress={saveBuyer} disabled={savingBuyer || !form.gstin || !form.name}>
                                <Text style={styles.payButtonText}>{savingBuyer ? 'SAVING...' : 'SAVE'}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.continueLink} onPress={() => setShowBuyer(false)}>
                                <Text style={styles.continueLinkText}>CANCEL</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                </KeyboardAvoidingView>
            </Modal>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    buyerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
    buyerText: { color: '#d4d4d4', fontSize: 12, flex: 1, marginRight: 12 },
    buyerLink: { color: '#a3a3a3', fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
    buyerError: { color: '#f87171', fontSize: 13, marginBottom: 12 },
    modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.7)' },
    modalCard: { backgroundColor: '#171717', padding: 24, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '85%' },
    modalTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '900', letterSpacing: 1, marginBottom: 8 },
    modalHint: { color: '#a3a3a3', fontSize: 12, lineHeight: 18, marginBottom: 16 },
    input: { backgroundColor: '#262626', color: '#FFFFFF', borderRadius: 10, paddingHorizontal: 14, height: 48, marginBottom: 10, fontSize: 15 },
    container: {
        flex: 1,
        backgroundColor: '#000000',
    },
    header: {
        paddingHorizontal: 24,
        paddingTop: 20,
        paddingBottom: 24,
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-end',
    },
    title: {
        fontSize: 52,
        fontWeight: '900',
        color: '#FFFFFF',
        letterSpacing: -0.05 * 52,
        textTransform: 'uppercase',
    },
    subtitle: {
        fontSize: 10,
        color: '#a3a3a3',
        textTransform: 'uppercase',
        letterSpacing: 0.2 * 10,
        fontWeight: '500',
        marginTop: 8,
    },
    listContent: {
        paddingHorizontal: 24,
        backgroundColor: '#000000',
    },
    itemRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 16,
    },
    itemInfo: {
        flex: 1,
    },
    itemName: {
        fontSize: 18,
        fontWeight: '800',
        color: '#FFFFFF',
    },
    itemPrice: {
        fontSize: 18,
        fontWeight: '900',
        color: '#FFFFFF',
        marginLeft: 16,
    },
    itemDivider: {
        height: 1,
        backgroundColor: '#262626',
    },
    quantityControl: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    qtyBtn: {
        width: 32,
        height: 32,
        backgroundColor: '#262626',
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
    },
    qtyBtnText: {
        fontSize: 16,
        color: '#FFFFFF',
        fontWeight: '900',
    },
    qtyValue: {
        fontSize: 16,
        fontWeight: '900',
        color: '#FFFFFF',
        marginHorizontal: 14,
        minWidth: 24,
        textAlign: 'center',
    },
    footer: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: 'rgba(23, 23, 23, 0.92)',
        paddingHorizontal: 24,
        paddingTop: 24,
        paddingBottom: 40,
    },
    totalLabel: {
        fontSize: 9,
        color: '#a3a3a3',
        textTransform: 'uppercase',
        letterSpacing: 0.3 * 9,
        fontWeight: '700',
        marginBottom: 4,
    },
    totalAmount: {
        fontSize: 48,
        fontWeight: '900',
        color: '#FFFFFF',
        letterSpacing: -0.05 * 48,
        marginBottom: 20,
    },
    payButton: {
        backgroundColor: '#FFFFFF',
        height: 56,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    payButtonText: {
        color: '#000000',
        fontSize: 15,
        fontWeight: '900',
        textTransform: 'uppercase',
        letterSpacing: 0.2 * 15,
    },
    continueLink: {
        alignItems: 'center',
        paddingVertical: 8,
    },
    continueLinkText: {
        color: '#a3a3a3',
        fontSize: 12,
        fontWeight: '500',
        textTransform: 'uppercase',
        letterSpacing: 0.2 * 12,
    },
});
