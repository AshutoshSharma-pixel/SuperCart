export interface Store {
    id: number
    shopId: string
    name: string
    location: string
    upiId: string | null
    planTier: string | null
    planExpiresAt: string | null
    gracePeriodEndsAt: string | null
    isLocked: boolean
}
export interface Product {
    id: number
    barcode: string
    name: string
    size?: string | null;
    price: string
    stock: number
    quantity?: number
    lowStockThreshold: number
    isOutOfStock: boolean
    discountType: 'PERCENTAGE' | 'FLAT' | null
    discountValue: number | null
    isDiscountActive: boolean
    discountExpiresAt: string | null
    category?: string | null
    brand?: string | null
    mrp?: number | null
    costPrice?: number | null
    hsnCode?: string | null
    gstRate?: number
    unit?: string
    color?: string | null
    variantGroup?: string | null
    batchNumber?: string | null
    expiryDate?: string | null
}
export interface StockLog {
    id: number
    productId: number
    productName: string
    type: 'received' | 'sold' | 'adjustment'
    quantity: number
    reason: string | null
    createdAt: string
}
export interface Transaction {
    id: number
    sessionId: string
    amount: number
    status: 'paid' | 'used' | 'pending' | 'flagged'
    itemCount: number
    createdAt: string
}
