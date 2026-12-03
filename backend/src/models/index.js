const Sequelize = require('sequelize');
const db = require('../config/database');

const User = db.define('user', {
    firebaseUid: {
        type: Sequelize.STRING,
        allowNull: true,
        unique: true
    },
    phone: {
        type: Sequelize.STRING,
        allowNull: true,
        unique: true
    },
    trustScore: {
        type: Sequelize.INTEGER,
        defaultValue: 100
    },
    isFlagged: {
        type: Sequelize.BOOLEAN,
        defaultValue: false
    }
});

const Store = db.define('store', {
    gstin: { type: Sequelize.STRING(15), allowNull: true },
    legalName: { type: Sequelize.STRING, allowNull: true },
    invoiceFy: { type: Sequelize.STRING(4), allowNull: true },
    city: { type: Sequelize.STRING, allowNull: true },
    pincode: { type: Sequelize.STRING(6), allowNull: true },
    invoiceCounter: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
    name: {
        type: Sequelize.STRING,
        allowNull: false
    },
    location: {
        type: Sequelize.STRING
    },
    upiId: {
        type: Sequelize.STRING
    },
    shopId: {
        type: Sequelize.STRING,
        unique: true
    },
    passwordHash: {
        type: Sequelize.STRING
    },
    planTier: {
        type: Sequelize.ENUM('Starter', 'Growth', 'Enterprise'),
        defaultValue: 'Starter'
    },
    planExpiresAt: {
        type: Sequelize.DATE
    },
    gracePeriodEndsAt: {
        type: Sequelize.DATE
    },
    isLocked: {
        type: Sequelize.BOOLEAN,
        defaultValue: false
    },
    ownerName: {
        type: Sequelize.STRING,
        allowNull: true
    },
    ownerPhone: {
        type: Sequelize.STRING,
        allowNull: true
    },
    ownerEmail: {
        type: Sequelize.STRING,
        allowNull: true
    },
    shopAddress: {
        type: Sequelize.STRING,
        allowNull: true
    },
    otpCode: {
        type: Sequelize.STRING,
        allowNull: true
    },
    otpExpiresAt: {
        type: Sequelize.DATE,
        allowNull: true
    },
    razorpayKeyId: {
        type: Sequelize.STRING,
        allowNull: true
    },
    razorpayKeySecret: {
        type: Sequelize.TEXT,
        allowNull: true
    }
});

const Product = db.define('product', {
    category: { type: Sequelize.STRING, allowNull: true },
    brand: { type: Sequelize.STRING, allowNull: true },
    mrp: { type: Sequelize.FLOAT, allowNull: true },
    costPrice: { type: Sequelize.FLOAT, allowNull: true },
    hsnCode: { type: Sequelize.STRING(8), allowNull: true },
    gstRate: { type: Sequelize.FLOAT, allowNull: false, defaultValue: 0 },
    unit: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'pcs' },
    color: { type: Sequelize.STRING, allowNull: true },
    familyId: { type: Sequelize.INTEGER, allowNull: true },
    variantGroup: { type: Sequelize.STRING, allowNull: true },
    batchNumber: { type: Sequelize.STRING, allowNull: true },
    expiryDate: { type: Sequelize.DATEONLY, allowNull: true },
    barcode: {
        type: Sequelize.STRING,
        allowNull: false
    },
    name: {
        type: Sequelize.STRING,
        allowNull: false
    },
    size: {
        type: Sequelize.STRING,
        allowNull: true
    },
    price: {
        type: Sequelize.FLOAT,
        allowNull: false
    },
    storeId: {
        type: Sequelize.INTEGER,
        references: {
            model: Store,
            key: 'id'
        }
    },
    discountType: {
        type: Sequelize.ENUM('PERCENTAGE', 'FLAT'),
        allowNull: true,
        defaultValue: null
    },
    discountValue: {
        type: Sequelize.FLOAT,
        allowNull: true,
        defaultValue: null
    },
    discountExpiresAt: {
        type: Sequelize.DATE,
        allowNull: true,
        defaultValue: null
    },
    isDiscountActive: {
        type: Sequelize.BOOLEAN,
        defaultValue: false
    },
    stock: {
        type: Sequelize.INTEGER,
        defaultValue: 0,
        allowNull: false
    },
    lowStockThreshold: {
        type: Sequelize.INTEGER,
        defaultValue: 5,
        allowNull: false
    },
    isOutOfStock: {
        type: Sequelize.BOOLEAN,
        defaultValue: false
    },
    isActive: {
        type: Sequelize.BOOLEAN,
        defaultValue: true
    }
}, {
    indexes: [
        {
            unique: true,
            fields: ['barcode', 'storeId']
        }
    ]
});

const StockLog = db.define('stock_log', {
    productId: {
        type: Sequelize.INTEGER,
        allowNull: false
    },
    storeId: {
        type: Sequelize.INTEGER,
        allowNull: false
    },
    type: {
        type: Sequelize.ENUM('RECEIVED', 'SOLD', 'ADJUSTED', 'RETURNED'),
        allowNull: false
    },
    quantity: {
        type: Sequelize.INTEGER,
        allowNull: false
    },
    stockBefore: {
        type: Sequelize.INTEGER,
        allowNull: false
    },
    stockAfter: {
        type: Sequelize.INTEGER,
        allowNull: false
    },
    note: {
        type: Sequelize.STRING,
        allowNull: true
    },
    sessionId: {
        type: Sequelize.INTEGER,
        allowNull: true
    }
});

const Session = db.define('session', {
    invoiceNumber: { type: Sequelize.STRING(16), allowNull: true },
    buyerGstin: { type: Sequelize.STRING(15), allowNull: true },
    buyerName: { type: Sequelize.STRING, allowNull: true },
    placeOfSupply: { type: Sequelize.STRING(2), allowNull: true },
    buyerAddress: { type: Sequelize.STRING, allowNull: true },
    buyerCity: { type: Sequelize.STRING, allowNull: true },
    buyerPincode: { type: Sequelize.STRING(6), allowNull: true },
    status: {
        type: Sequelize.ENUM('ACTIVE', 'PAID', 'USED', 'EXPIRED', 'FLAGGED'),
        defaultValue: 'ACTIVE'
    },
    totalAmount: {
        type: Sequelize.FLOAT,
        defaultValue: 0.0
    },
    expiresAt: {
        type: Sequelize.DATE,
        allowNull: true
    },
    exitToken: {
        type: Sequelize.TEXT
    },
    // Razorpay order created at checkout. While set, the cart is locked.
    razorpayOrderId: {
        type: Sequelize.STRING,
        allowNull: true
    },
    orderAmountPaise: {
        type: Sequelize.INTEGER,
        allowNull: true
    },
    razorpayPaymentId: {
        type: Sequelize.STRING,
        allowNull: true,
        unique: true
    },
    paidAt: {
        type: Sequelize.DATE,
        allowNull: true
    }
});

const CartItem = db.define('cart_item', {
    hsnSnapshot: { type: Sequelize.STRING(8), allowNull: true },
    gstRateSnapshot: { type: Sequelize.FLOAT, allowNull: false, defaultValue: 0 },
    quantity: {
        type: Sequelize.INTEGER,
        defaultValue: 1
    },
    priceSnapshot: {
        type: Sequelize.FLOAT,
        defaultValue: 0.0
    },
    finalPriceSnapshot: {
        type: Sequelize.FLOAT,
        defaultValue: 0.0
    },
    discountApplied: {
        type: Sequelize.BOOLEAN,
        defaultValue: false
    },
    discountType: {
        type: Sequelize.ENUM('PERCENTAGE', 'FLAT'),
        allowNull: true
    },
    discountValue: {
        type: Sequelize.FLOAT,
        allowNull: true
    },
    savings: {
        type: Sequelize.FLOAT,
        defaultValue: 0.0
    }
});

// Associations
User.hasMany(Session);
Session.belongsTo(User);

Store.hasMany(Product);
Product.belongsTo(Store);

Store.hasMany(Session);
Session.belongsTo(Store);

Session.belongsToMany(Product, { through: CartItem });
Product.belongsToMany(Session, { through: CartItem });

CartItem.belongsTo(Product);
Product.hasMany(CartItem);

CartItem.belongsTo(Session);
Session.hasMany(CartItem);

Product.hasMany(StockLog);
StockLog.belongsTo(Product);

Store.hasMany(StockLog);
StockLog.belongsTo(Store);

// One row per platform subscription payment (store owner paying SuperCart).
const SubscriptionPayment = db.define('subscription_payment', {
    storeId: { type: Sequelize.INTEGER, allowNull: false },
    planTier: { type: Sequelize.STRING, allowNull: false },
    amountPaise: { type: Sequelize.INTEGER, allowNull: false },
    razorpayOrderId: { type: Sequelize.STRING, allowNull: false, unique: true },
    razorpayPaymentId: { type: Sequelize.STRING, allowNull: true, unique: true },
    status: { type: Sequelize.STRING, allowNull: false, defaultValue: 'PENDING' },
    paidAt: { type: Sequelize.DATE, allowNull: true }
});
SubscriptionPayment.belongsTo(Store, { foreignKey: 'storeId' });

// Guard Model
const Guard = db.define('guard', {
    name: { type: Sequelize.STRING, allowNull: false },
    phone: { type: Sequelize.STRING, allowNull: false, unique: true },
    passwordHash: { type: Sequelize.STRING, allowNull: false },
    storeId: { type: Sequelize.INTEGER, allowNull: false },
    isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
    shiftScans: { type: Sequelize.INTEGER, defaultValue: 0 },
    lastLoginAt: { type: Sequelize.DATE, allowNull: true }
});

Guard.belongsTo(Store, { foreignKey: 'storeId' });
Store.hasMany(Guard, { foreignKey: 'storeId' });


// Suppliers and purchase orders (stock coming in)
const Supplier = db.define('supplier', {
    storeId: { type: Sequelize.INTEGER, allowNull: false },
    name: { type: Sequelize.STRING, allowNull: false },
    phone: { type: Sequelize.STRING, allowNull: true },
    email: { type: Sequelize.STRING, allowNull: true },
    gstin: { type: Sequelize.STRING(15), allowNull: true },
    address: { type: Sequelize.TEXT, allowNull: true },
    notes: { type: Sequelize.TEXT, allowNull: true },
    isActive: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true }
});
Supplier.belongsTo(Store, { foreignKey: 'storeId' });

const PurchaseOrder = db.define('purchase_order', {
    storeId: { type: Sequelize.INTEGER, allowNull: false },
    supplierId: { type: Sequelize.INTEGER, allowNull: true },
    poNumber: { type: Sequelize.STRING, allowNull: false },
    status: { type: Sequelize.STRING, allowNull: false, defaultValue: 'DRAFT' }, // DRAFT, ORDERED, RECEIVED, CANCELLED
    supplierInvoiceNo: { type: Sequelize.STRING, allowNull: true },
    notes: { type: Sequelize.TEXT, allowNull: true },
    orderedAt: { type: Sequelize.DATE, allowNull: true },
    receivedAt: { type: Sequelize.DATE, allowNull: true }
});
PurchaseOrder.belongsTo(Store, { foreignKey: 'storeId' });
PurchaseOrder.belongsTo(Supplier, { foreignKey: 'supplierId' });

const PurchaseOrderItem = db.define('purchase_order_item', {
    purchaseOrderId: { type: Sequelize.INTEGER, allowNull: false },
    productId: { type: Sequelize.INTEGER, allowNull: false },
    quantity: { type: Sequelize.INTEGER, allowNull: false },
    costPrice: { type: Sequelize.FLOAT, allowNull: false, defaultValue: 0 },
    batchNumber: { type: Sequelize.STRING, allowNull: true },
    expiryDate: { type: Sequelize.DATEONLY, allowNull: true }
});
PurchaseOrder.hasMany(PurchaseOrderItem, { foreignKey: 'purchaseOrderId', as: 'items' });
PurchaseOrderItem.belongsTo(PurchaseOrder, { foreignKey: 'purchaseOrderId' });
PurchaseOrderItem.belongsTo(Product, { foreignKey: 'productId' });

// One row per received lot. Sales draw from the earliest expiry first (FEFO).
// Stock not covered by any batch (product.stock minus the batch total) is treated as unbatched.
const ProductBatch = db.define('product_batch', {
    productId: { type: Sequelize.INTEGER, allowNull: false },
    storeId: { type: Sequelize.INTEGER, allowNull: false },
    batchNumber: { type: Sequelize.STRING, allowNull: true },
    expiryDate: { type: Sequelize.DATEONLY, allowNull: true },
    quantity: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
    costPrice: { type: Sequelize.FLOAT, allowNull: true },
    receivedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.NOW }
});
Product.hasMany(ProductBatch, { foreignKey: 'productId', as: 'batches' });
ProductBatch.belongsTo(Product, { foreignKey: 'productId' });

// A product family groups real variants (size x colour); each variant is a normal Product row
// with its own barcode, price and stock, so scanning and billing stay unchanged.
const ProductFamily = db.define('product_family', {
    storeId: { type: Sequelize.INTEGER, allowNull: false },
    name: { type: Sequelize.STRING, allowNull: false },
    brand: { type: Sequelize.STRING, allowNull: true },
    category: { type: Sequelize.STRING, allowNull: true },
    hsnCode: { type: Sequelize.STRING(8), allowNull: true },
    gstRate: { type: Sequelize.FLOAT, allowNull: false, defaultValue: 0 },
    unit: { type: Sequelize.STRING, allowNull: false, defaultValue: 'pcs' },
    description: { type: Sequelize.TEXT, allowNull: true }
});
Product.belongsTo(ProductFamily, { foreignKey: 'familyId', as: 'family' });
ProductFamily.hasMany(Product, { foreignKey: 'familyId', as: 'variants' });

module.exports = { ProductFamily, ProductBatch, User, Store, Product, Session, CartItem, StockLog, Guard, SubscriptionPayment, Supplier, PurchaseOrder, PurchaseOrderItem };
